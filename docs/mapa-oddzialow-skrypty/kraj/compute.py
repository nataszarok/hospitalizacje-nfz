"""Model krajowy „adresy + siatka + korki”: kardiologia (4100) dla całej Polski.

Wejście:
- <kat>/cells_osm.csv — budynki OSM w komórkach 500 m EPSG:3035 (grid.py),
- <kat>/sites.json — adresy oddziałów 4100 z RPWDL, współrzędne, łóżka, hospitalizacje NFZ 2025 (poznan/sites.py … PL),
- data/maps/census2021/pl-1km.csv — spis 2021 w kwadratach 1 km (poznan/census.py),
- PRG gminy (data/maps/gminy/prg-gminy.geojson), ludność gmin GUS BDL 2025 (public/data/access/population.json.gz),
- grafy OSRM: data/routing/osrm (bez korków) i data/routing/osrm-peak (szczyt, poznan/build_peak_graph.sh).

Kroki:
1. Gmina komórki: rastrowanie granic gmin PRG (linia środka wiersza × krawędzie wielokąta) w siatce 500 m.
2. Ludność: kwadrat spisu dzielony na komórki według budynków, gmina skalowana do BDL 2025.
3. Rozdzielczość: 500 m w miastach ≥ 50 tys. i gminach z nimi sąsiadujących; 1 km poza nimi (4 komórki → 1).
4. OSRM bez korków i w szczycie: komórki × adresy w promieniu ok. 150 km; zapis K najbliższych (bez korków).
5. Model krajowy dla porównania: średni czas gminy z obecnych plików (skupiska 12 km, miasto siedziby).
6. Wynik: docs/mapa-kraj/woj-XX.js (dane województwa w formacie prototypu) i docs/mapa-kraj/index.js (przegląd kraju).

Użycie: python3 -I compute.py <kat>   (Docker; ok. 30–60 min)
"""
import base64, csv, gzip, json, math, struct, subprocess, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
D = Path(sys.argv[1]); OUT = ROOT / "docs" / "mapa-kraj"; OUT.mkdir(exist_ok=True)
K = 8
BIG = 50000
IMG = "ghcr.io/project-osrm/osrm-backend:v6.0.0"
WOJ = {"02": "dolnośląskie", "04": "kujawsko-pomorskie", "06": "lubelskie", "08": "lubuskie", "10": "łódzkie", "12": "małopolskie",
       "14": "mazowieckie", "16": "opolskie", "18": "podkarpackie", "20": "podlaskie", "22": "pomorskie", "24": "śląskie",
       "26": "świętokrzyskie", "28": "warmińsko-mazurskie", "30": "wielkopolskie", "32": "zachodniopomorskie"}

A, E2 = 6378137.0, 0.0066943800229; EE = math.sqrt(E2)
def q(phi):
    s = math.sin(phi); return (1 - E2) * (s / (1 - E2 * s * s) - 1 / (2 * EE) * math.log((1 - EE * s) / (1 + EE * s)))
PHI0, LAM0 = math.radians(52), math.radians(10); QP = q(math.pi / 2)
B1 = math.asin(q(PHI0) / QP); RQ = A * math.sqrt(QP / 2)
DD = A * math.cos(PHI0) / (math.sqrt(1 - E2 * math.sin(PHI0) ** 2) * RQ * math.cos(B1)); SB1, CB1 = math.sin(B1), math.cos(B1)
def laea(lon, lat):
    beta = math.asin(q(math.radians(lat)) / QP); dl = math.radians(lon) - LAM0
    sb, cb, cl = math.sin(beta), math.cos(beta), math.cos(dl)
    B = RQ * math.sqrt(2 / (1 + SB1 * sb + CB1 * cb * cl))
    return 4321000 + B * DD * cb * math.sin(dl), 3210000 + (B / DD) * (CB1 * sb - SB1 * cb * cl)
def polys(f): return f["geometry"]["coordinates"] if f["geometry"]["type"] == "MultiPolygon" else [f["geometry"]["coordinates"]]
log = lambda *a: print(*a, file=sys.stderr, flush=True)

# --- gminy i ludność ---
gfeat = sorted(json.load(open(ROOT / "data/maps/gminy/prg-gminy.geojson"))["features"], key=lambda f: f["properties"]["kod"])
pfeat = sorted(json.load(open(ROOT / "data/maps/gminy/prg-powiaty.geojson"))["features"], key=lambda f: f["properties"]["kod"])
P = json.load(gzip.open(ROOT / "public/data/access/population.json.gz")); prow = {g[1]: g for g in P["gminy"]}
gm_kod = [f["properties"]["kod"] for f in gfeat]; gm_pop = [prow[k][3] for k in gm_kod]
gm_laea = [[[[laea(x, y) for x, y in ring] for ring in poly] for poly in polys(f)] for f in gfeat]
pw_kod = [f["properties"]["kod"] for f in pfeat]; pw_idx = {k: i for i, k in enumerate(pw_kod)}

# 1. Rastrowanie gmin: komórka 500 m → gmina (środek komórki)
t0 = time.time(); owner = {}
for k, mp in enumerate(gm_laea):
    edges = [(x1, y1, x2, y2) for poly in mp for ring in poly for (x1, y1), (x2, y2) in zip(ring, ring[1:]) if y1 != y2]
    ys = [y for poly in mp for ring in poly for _, y in ring]
    for n in range(int(min(ys) // 500), int(max(ys) // 500) + 1):
        yc = (n + 0.5) * 500
        xs = sorted(x1 + (yc - y1) * (x2 - x1) / (y2 - y1) for x1, y1, x2, y2 in edges if (y1 > yc) != (y2 > yc))
        for a, b in zip(xs[::2], xs[1::2]):
            for e in range(math.ceil(a / 500 - 0.5), math.floor(b / 500 - 0.5) + 1): owner[(e, n)] = k
log(f"rastrowanie gmin: {len(owner)} komórek, {time.time() - t0:.0f} s")

# 2. Ludność komórek 500 m
cells = {}
for r in csv.DictReader(open(D / "cells_osm.csv")):
    cells[(int(r["E500"]), int(r["N500"]))] = [float(r["w"]), float(r["lon"]), float(r["lat"])]
def gm_of(key, lon, lat):
    k = owner.get(key)
    if k is not None: return k
    E, N = laea(lon, lat)  # komórka na granicy: gmina środka budynków albo sąsiedniej komórki
    for de in (0, -1, 1):
        for dn in (0, -1, 1):
            k = owner.get((int(E // 500) + de, int(N // 500) + dn))
            if k is not None: return k
    return -1
census = {}
for r in csv.DictReader(open(ROOT / "data/maps/census2021/pl-1km.csv")): census[(int(r["E"]) // 1000, int(r["N"]) // 1000)] = float(r["T"])
w_sq = defaultdict(float)
for (e, n), c in cells.items(): w_sq[(e // 2, n // 2)] += c[0]
rows = []  # [e, n, gmina, ludność_spis, w, lon, lat]
lost = 0
for (e, n), (w, lon, lat) in cells.items():
    k = gm_of((e, n), lon, lat)
    if k < 0: lost += 1; continue
    rows.append([e, n, k, census.get((e // 2, n // 2), 0.0) * w / w_sq[(e // 2, n // 2)], w, lon, lat])
by_gm = defaultdict(float); w_gm = defaultdict(float)
for r in rows: by_gm[r[2]] += r[3]; w_gm[r[2]] += r[4]
for r in rows:
    k = r[2]; r[3] = r[3] * gm_pop[k] / by_gm[k] if by_gm[k] > 0 else gm_pop[k] * r[4] / w_gm[k]
missing_gm = [gm_kod[k] for k in range(len(gm_kod)) if k not in w_gm]
log(f"komórki 500 m z budynkami: {len(rows)} (poza gminami: {lost}); gminy bez budynków: {missing_gm}")

# 3. Rozdzielczość: 500 m w miastach ≥ 50 tys. i gminach z nimi sąsiadujących, 1 km poza nimi
def vkeys(mp): return {(round(x), round(y)) for poly in mp for ring in poly for x, y in ring[::2]}
big = [k for k, kod in enumerate(gm_kod) if kod[-1] == "1" and gm_pop[k] >= BIG]
fine = set(big)
bigv = {k: vkeys(gm_laea[k]) for k in big}
for k in range(len(gm_kod)):
    if k in fine: continue
    vs = vkeys(gm_laea[k])
    if any(len(vs & bv) > 2 for bv in bigv.values()): fine.add(k)
merged = {}
for e, n, k, pop, w, lon, lat in rows:
    key = (e, n, k, 1) if k in fine else (e // 2, n // 2, k, 2)
    m = merged.setdefault(key, [0.0, 0.0, 0.0, 0.0])
    m[0] += pop; m[1] += w; m[2] += lon * w; m[3] += lat * w
final = []
for (e, n, k, size), (pop, w, sx, sy) in merged.items(): final.append([e, n, k, size, pop, sx / w, sy / w])
lostp = defaultdict(float); keptp = defaultdict(float)
for c in final: (lostp if c[4] < 3 else keptp)[c[2]] += c[4]
final = [c for c in final if c[4] >= 3]
for c in final: c[4] *= (keptp[c[2]] + lostp[c[2]]) / keptp[c[2]]
final.sort(key=lambda c: (c[2], c[1], c[0]))
log(f"komórki: {len(final)} (500 m w {len(fine)} gminach: {len(big)} miast ≥ 50 tys. + sąsiednie), ludność {sum(c[4] for c in final):,.0f} / GUS {sum(gm_pop):,}")

# 4. OSRM
S = json.load(open(D / "sites.json")); sites = S["sites"]; profile = S["profile"]
site_xy = [laea(s["lon"], s["lat"]) for s in sites]
def table(osrm_dir, port):
    name = f"osrm-kraj-{port}"
    subprocess.run(["docker", "rm", "-f", name], capture_output=True)
    subprocess.run(["docker", "run", "-d", "--rm", "--name", name, "-p", f"{port}:5000", "-v", f"{osrm_dir}:/data", IMG,
                    "osrm-routed", "--algorithm", "mld", "--max-table-size", "100000", "/data/poland.osrm"], check=True, capture_output=True)
    res = {}
    try:
        for _ in range(180):
            try: urllib.request.urlopen(f"http://127.0.0.1:{port}/nearest/v1/driving/19.0,52.0", timeout=5); break
            except OSError: time.sleep(2)
        CH = 250; t0 = time.time()
        for st in range(0, len(final), CH):
            ch = final[st:st + CH]
            xs = [c[0] * 500 * c[3] for c in ch]; ys = [c[1] * 500 * c[3] for c in ch]
            x0, x1, y0, y1 = min(xs) - 150000, max(xs) + 150000, min(ys) - 150000, max(ys) + 150000
            dj = [j for j, (x, y) in enumerate(site_xy) if x0 <= x <= x1 and y0 <= y <= y1]
            if len(dj) < K + 4:  # mało adresów w promieniu: weź najbliższe w linii prostej
                cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
                dj = sorted(range(len(sites)), key=lambda j: (site_xy[j][0] - cx) ** 2 + (site_xy[j][1] - cy) ** 2)[:K + 8]
            coords = ";".join(f"{c[5]:.6f},{c[6]:.6f}" for c in ch) + ";" + ";".join(f"{sites[j]['lon']:.6f},{sites[j]['lat']:.6f}" for j in dj)
            url = (f"http://127.0.0.1:{port}/table/v1/driving/{coords}?sources={';'.join(map(str, range(len(ch))))}"
                   f"&destinations={';'.join(str(len(ch) + i) for i in range(len(dj)))}&annotations=duration,distance")
            r = json.load(urllib.request.urlopen(url, timeout=900))
            for i in range(len(ch)): res[st + i] = (dj, r["durations"][i], r["distances"][i])
            if (st // CH) % 100 == 0: log(f"  {osrm_dir.name}: {st + len(ch)}/{len(final)} ({time.time() - t0:.0f} s)")
    finally:
        subprocess.run(["docker", "stop", name], capture_output=True)
    return res
free = table(ROOT / "data/routing/osrm", 5061)
peak = table(ROOT / "data/routing/osrm-peak", 5062)
near = []  # komórka → [(adres, min, km, min szczyt)] K najbliższych bez korków
for i in range(len(final)):
    dj, dt, dd = free[i]; pj, pt, _ = peak[i]; pmap = dict(zip(pj, pt))
    order = sorted(range(len(dj)), key=lambda q_: dt[q_] if dt[q_] is not None else 1e12)[:K]
    near.append([(dj[q_], (dt[q_] or 6e5) / 60, (dd[q_] or 9e6) / 1000, (pmap.get(dj[q_]) or 6e5) / 60) for q_ in order])

# 5. Model krajowy (obecny) — średni czas gminy
fac = json.load(open(ROOT / "public/data/hospitalizations/facilities/index.json"))["facilities"]
city_of = defaultdict(set)
for ow, nip, name, city in fac: city_of[nip].add(city)
open_cities = {c for s in sites if s["hosp"] for c in city_of[s["nip"]]}
TT = json.load(gzip.open(ROOT / "public/data/access/travel-times.json.gz")); nc = len(TT["cities"])
idx = [i for i, c in enumerate(TT["cities"]) if c in open_cities]
old = defaultdict(lambda: [0.0, 0.0])
for kc, c in enumerate(P["cells"]):
    t = min(TT["minutes"][kc * nc + i] for i in idx); a = old[P["gminy"][c[3]][1]]; a[0] += t * c[2]; a[1] += c[2]
old_mean = [round(old[k][0] / old[k][1], 1) if old[k][1] else None for k in gm_kod]

# Wskaźnik pacjentów gminy (płeć × wiek, krajowy wskaźnik 4100)
nat = [sum(g[4][i] for g in P["gminy"]) for i in range(8)]; rate = [profile[i] / nat[i] for i in range(8)]
gm_rate = [sum(prow[k][4][i] * rate[i] for i in range(8)) / max(1, prow[k][3]) for k in gm_kod]

# 6. Pliki województw (format prototypu: jednostka mapy = 500 m, y w dół) i przegląd kraju
zero = {j for j, s in enumerate(sites) if not s["hosp"]}
def best(lst, peak_=False):
    c = [(x[3] if peak_ else x[1]) for x in lst if x[0] not in zero]
    return min(c) if c else None
def path(mp, ox, oy, scale, every):
    d = ""
    for poly in mp:
        for ring in poly:
            pts = ring[::every] + [ring[-1]]
            d += "M" + "L".join(f"{(x - ox) / scale:.1f} {(oy - y) / scale:.1f}" for x, y in pts) + "Z"
    return d
summary_p = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0])  # powiat: ludność, Σ czas, Σ szczyt, Σ stary, >30 min, >30 min szczyt
for i, c in enumerate(final):
    k = c[2]; p = pw_idx[gm_kod[k][:4]]; f = best(near[i]); pk = best(near[i], True)
    if f is None: continue
    a = summary_p[p]; a[0] += c[4]; a[1] += f * c[4]; a[2] += pk * c[4]; a[3] += (old_mean[k] or 0) * c[4]; a[4] += c[4] * (f > 30); a[5] += c[4] * (pk > 30)
for woj, wname in WOJ.items():
    ci = [i for i, c in enumerate(final) if gm_kod[c[2]][:2] == woj]
    gk = sorted({final[i][2] for i in ci}); gl = {k: n for n, k in enumerate(gk)}
    pk_ = sorted({pw_idx[gm_kod[k][:4]] for k in gk}); pl = {p: n for n, p in enumerate(pk_)}
    used = sorted({x[0] for i in ci for x in near[i]}); sl = {j: n for n, j in enumerate(used)}
    assert len(used) < 256, (woj, len(used))
    pts = [xy for k in gk for poly in gm_laea[k] for ring in poly for xy in ring]
    ox = math.floor(min(x for x, _ in pts) / 1000) * 1000 - 3000; oy = math.ceil(max(y for _, y in pts) / 1000) * 1000 + 3000  # całe km: komórki mają całkowite współrzędne
    W = int((max(x for x, _ in pts) - ox) / 500) + 8; H = int((oy - min(y for _, y in pts)) / 500) + 8
    buf = bytearray()
    for i in ci:
        lst = near[i]
        for x in lst: buf += struct.pack("<BHHH", sl[x[0]], min(65535, round(x[1] * 10)), min(65535, round(x[2] * 10)), min(65535, round(x[3] * 10)))
        for _ in range(K - len(lst)): buf += struct.pack("<BHHH", sl[lst[0][0]], 65535, 65535, 65535)
    cells_out = []
    for i in ci:
        c = final[i]; s = c[3]; x = (c[0] * 500 * s - ox) / 500; y = (oy - (c[1] + 1) * 500 * s) / 500
        cells_out.append([round(x), round(y), gl[c[2]], round(c[4]), round(c[4]), s])  # [x, y, gmina, ludność, ludność (bez wariantu OSM), rozmiar 1 = 500 m, 2 = 1 km]
    pfe = {f["properties"]["kod"]: f for f in pfeat}
    def ppath(p): return path([[[laea(x, y) for x, y in ring] for ring in poly] for poly in polys(pfe[pw_kod[p]])], ox, oy, 500, 3)
    data = {"W": W, "H": H, "step": 500, "K": K, "woj": woj, "name": wname, "peak": True, "calib": {"source": "Eurostat Census 2021 GRID 1 km (V3)"},
            "core": [pw_kod[p] for p in pk_ if pw_kod[p][2] in "6"],
            "regions": {wname: {"core": [], "powiaty": list(range(len(pk_)))}},
            "powiaty": [[pw_kod[p], pfe[pw_kod[p]]["properties"]["nazwa"].replace("powiat ", ""), ppath(p)] for p in pk_],
            "gminy": [[gm_kod[k], gfeat[k]["properties"]["nazwa"], pl[pw_idx[gm_kod[k][:4]]], gm_pop[k], round(gm_rate[k] * 1000, 3), old_mean[k] if old_mean[k] is not None else 0,
                       path(gm_laea[k], ox, oy, 500, 4)] for k in gk],
            "sites": [{key: sites[j][key] for key in ("owner", "address", "city", "beds", "hosp", "nip")} | {"fallback": bool(sites[j].get("fallback")),
                      "xy": [round((site_xy[j][0] - ox) / 500, 1), round((oy - site_xy[j][1]) / 500, 1)]} for j in used],
            "cells": cells_out, "near": base64.b64encode(bytes(buf)).decode(),
            "kthMin": [round(min(near[i][-1][1] for i in ci), 1)], "noOsm": True}
    (OUT / f"woj-{woj}.js").write_text(f"window.WOJ = window.WOJ || {{}};\nwindow.WOJ[{json.dumps(woj)}] = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    log(f"woj {woj} {wname}: {len(ci)} komórek, {len(used)} adresów, {(OUT / f'woj-{woj}.js').stat().st_size / 1e6:.1f} MB")
# Przegląd kraju: powiaty (ścieżki w km EPSG:3035) i średnie
allpts = [laea(x, y) for f in pfeat for poly in polys(f) for x, y in poly[0][::5]]
ox = min(x for x, _ in allpts) - 5000; oy = max(y for _, y in allpts) + 5000
index = {"woj": WOJ, "W": int((max(x for x, _ in allpts) - ox) / 1000) + 10, "H": int((oy - min(y for _, y in allpts)) / 1000) + 10,
         "powiaty": [[pw_kod[p], f["properties"]["nazwa"].replace("powiat ", ""),
                      path([[[laea(x, y) for x, y in ring] for ring in poly] for poly in polys(f)], ox, oy, 1000, 4),
                      round(summary_p[p][0]), *(round(summary_p[p][q_] / summary_p[p][0], 1) if summary_p[p][0] else None for q_ in (1, 2, 3)),
                      round(summary_p[p][4] / summary_p[p][0] * 100, 1) if summary_p[p][0] else None, round(summary_p[p][5] / summary_p[p][0] * 100, 1) if summary_p[p][0] else None]
                     for p, f in enumerate(pfeat)],
         "sites": [[round((x - ox) / 1000, 1), round((oy - y) / 1000, 1), bool(sites[j]["hosp"]), sites[j]["city"]] for j, (x, y) in enumerate(site_xy)],
         "stats": {"cells": len(final), "sites": len(sites), "sitesNfz": len(sites) - len(zero), "fallback": sum(1 for s in sites if s.get("fallback")),
                   "fineGminy": len(fine), "bigCities": len(big), "K": K}}
(OUT / "index.js").write_text("window.KRAJ = " + json.dumps(index, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
log(f"index.js {(OUT / 'index.js').stat().st_size / 1e6:.1f} MB")
