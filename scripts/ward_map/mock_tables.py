"""Dane makiety mapy oddziałów (docs/mapa-oddzialow.html) w nowej metodzie: adresy szpitali, siatka, spis, korki.

Wejście (katalog roboczy): ward_mock.json (../ward_mock_data.py), hospitals.json (hospitals.py), cells.json (cells.py).
Kroki:
1. Adres placówki dla pytania: adresy podmiotu (OW × NIP) w RPWDL z oddziałami pytania — kody oddziału (pytanie o oddział)
   albo oddziały, na których rozliczono świadczenia (pytanie o JGP). Brak takiego adresu: największy adres szpitalny podmiotu
   w OW; brak podmiotu w RPWDL: punkt miasta (oznaczony). Wolumen podmiotu dzielony między adresy według łóżek.
2. OSRM bez korków i w szczycie (data/routing/osrm, data/routing/osrm-peak): komórki × adresy w promieniu 150 km
   (i co najmniej kilka najbliższych adresów każdego pytania), dla komórki i pytania K = 3 najbliższe adresy.
3. Wynik w data/routing/ward-map/tables/: baza.js (komórki, gminy, granice, adresy) i <pytanie>.js (adresy pytania, tablica najbliższych).

Użycie: python3 -I mock_tables.py <kat>   (Docker; ok. 20–30 min)
"""
import base64, gzip, json, math, struct, subprocess, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
D = Path(sys.argv[1]); OUT = ROOT / "data/routing/ward-map/tables"; OUT.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(ROOT / "scripts"))
from build_access_population import simplify_ring  # noqa: E402
K = 3; RADIUS = 150000; IMG = "ghcr.io/project-osrm/osrm-backend:v6.0.0"
log = lambda *a: print(*a, file=sys.stderr, flush=True)

M = json.load(open(D / "ward_mock.json")); H = json.load(open(D / "hospitals.json")); C = json.load(open(D / "cells.json"))
P = json.load(gzip.open(ROOT / "public/data/access/population.json.gz")); prow = {g[1]: g for g in P["gminy"]}

# Punkty miast (zapas dla podmiotów bez adresu w RPWDL): odwrotność rzutu cities-map
from build_regions_map import LAT0, project_regions  # noqa: E402
_, to_box, _ = project_regions(json.load(open(ROOT / "data/maps/wojewodztwa-min.geojson"))["features"])
x0_, y0_ = to_box(0, 0); x1_, _ = to_box(1, 0); sc_ = x1_ - x0_
city_ll = {c[0]: ((c[2] - x0_) / sc_ / math.cos(LAT0), -((c[3] - y0_) / sc_)) for c in json.load(gzip.open(ROOT / "public/data/cities-map.json.gz"))["cities"]}

by_prov = defaultdict(list)
for i, h in enumerate(H):
    if "lon" in h: by_prov[(h["ow"], h["nip"])].append(i)

# 1. Adresy pytań
places = []; place_of = {}
def place(lon, lat, label, hosp_i):
    key = (round(lon, 5), round(lat, 5))
    if key not in place_of: place_of[key] = len(places); places.append([lon, lat, label, hosp_i])
    return place_of[key]
presets_out = {}; stats = defaultdict(int)
for pid, pr in M["presets"].items():
    MIN = 1  # bez progu (od 3.12.2026; wcześniej 12 przy grupach świadczeń i „poza”)
    sites = []  # [wiersz pytania, miejsce, udział wolumenu, rodzaj: 0 adres oddziału, 1 adres szpitala, 2 punkt miasta, łóżka oddziału pod adresem (RPWDL; 0 = brak)]
    for ri, r in enumerate(pr["rows"]):
        vol = (r[3] + r[4]) if pr["jLabel"] else (r[5] or r[4])  # pytanie o oddział: szpital bez oddziału — typowe świadczenia poza nim
        if vol < MIN: continue
        ow, nip = M["providers"][r[0]][3].split("|"); ow = int(ow)
        # pytanie o oddział: adres oddziału; szpital bez oddziału (typowe świadczenia poza nim): adres z tymi świadczeniami
        want = set(r[7]) if pr["jLabel"] else (set(pr["oWards"]) if r[5] > 0 else set(r[7]))
        cand = by_prov.get((ow, nip), [])
        match = [(i, sum(b for w, b in H[i]["wards"].items() if w in want)) for i in cand]
        match = [(i, b) for i, b in match if b > 0]
        if match:
            tot = sum(b for _, b in match)
            for i, b in match: sites.append([ri, place(H[i]["lon"], H[i]["lat"], H[i]["address"], i), round(b / tot, 3), 0, int(b)])
            stats[pid + ":adres"] += 1
        elif cand:
            i = max(cand, key=lambda i: sum(H[i]["wards"].values()))
            sites.append([ri, place(H[i]["lon"], H[i]["lat"], H[i]["address"], i), 1.0, 1, 0]); stats[pid + ":szpital"] += 1
        else:
            city = M["providers"][r[0]][1]
            if city in city_ll:
                lon, lat = city_ll[city]; sites.append([ri, place(lon, lat, city.title(), -1), 1.0, 2, 0]); stats[pid + ":miasto"] += 1
            else:
                stats[pid + ":brak"] += 1
    presets_out[pid] = sites
log("adresy pytań:", dict(stats), "miejsc:", len(places))

# 2. OSRM
LAEA = None
A, E2 = 6378137.0, 0.0066943800229; EE = math.sqrt(E2)
def q(phi):
    s = math.sin(phi); return (1 - E2) * (s / (1 - E2 * s * s) - 1 / (2 * EE) * math.log((1 - EE * s) / (1 + EE * s)))
PHI0, LAM0 = math.radians(52), math.radians(10); QP = q(math.pi / 2); B1 = math.asin(q(PHI0) / QP); RQ = A * math.sqrt(QP / 2)
DD = A * math.cos(PHI0) / (math.sqrt(1 - E2 * math.sin(PHI0) ** 2) * RQ * math.cos(B1)); SB1, CB1 = math.sin(B1), math.cos(B1)
def laea(lon, lat):
    beta = math.asin(q(math.radians(lat)) / QP); dl = math.radians(lon) - LAM0
    sb, cb, cl = math.sin(beta), math.cos(beta), math.cos(dl); B = RQ * math.sqrt(2 / (1 + SB1 * sb + CB1 * cb * cl))
    return 4321000 + B * DD * cb * math.sin(dl), 3210000 + (B / DD) * (CB1 * sb - SB1 * cb * cl)
pxy = [laea(p[0], p[1]) for p in places]
cells = C["cells"]
pset = {pid: sorted({s[1] for s in sites}) for pid, sites in presets_out.items()}
# Pytania o oddział z typowymi świadczeniami: dwie listy najbliższych — adresy z oddziałem (near) i szpitale bez oddziału (nearOff),
# żeby szpitale bez oddziału nie wypychały oddziałów z listy 3 najbliższych. Klucz tabeli: pid albo pid + ":off".
for pid, pr in M["presets"].items():
    if "tJ" not in pr: continue
    sites = presets_out[pid]; rows_ = pr["rows"]
    pset[pid] = sorted({s[1] for s in sites if rows_[s[0]][5] > 0})
    pset[pid + ":off"] = sorted({s[1] for s in sites if rows_[s[0]][5] == 0})
def start(osrm_dir, port):
    name = f"osrm-mock-{port}"; subprocess.run(["docker", "rm", "-f", name], capture_output=True)
    subprocess.run(["docker", "run", "-d", "--rm", "--name", name, "-p", f"{port}:5000", "-v", f"{osrm_dir}:/data", IMG,
                    "osrm-routed", "--algorithm", "mld", "--max-table-size", "100000", "/data/poland.osrm"], check=True, capture_output=True)
    for _ in range(240):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/nearest/v1/driving/19.0,52.0", timeout=5); return name
        except OSError: time.sleep(2)
    raise SystemExit("OSRM nie wstał")
def ask(port, ch, dj):
    coords = ";".join(f"{c[5]:.5f},{c[6]:.5f}" for c in ch) + ";" + ";".join(f"{places[j][0]:.5f},{places[j][1]:.5f}" for j in dj)
    url = (f"http://127.0.0.1:{port}/table/v1/driving/{coords}?sources={';'.join(map(str, range(len(ch))))}"
           f"&destinations={';'.join(str(len(ch) + i) for i in range(len(dj)))}&annotations=duration,distance")
    return json.load(urllib.request.urlopen(url, timeout=900))
names = [start(ROOT / "data/routing/osrm", 5071), start(ROOT / "data/routing/osrm-peak", 5072)]
near = {pid: [None] * len(cells) for pid in pset}
try:
    CH = 250; t0 = time.time()
    for st in range(0, len(cells), CH):
        ch = cells[st:st + CH]
        xs = [c[0] * 500 * c[2] for c in ch]; ys = [c[1] * 500 * c[2] for c in ch]; cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
        dj = {j for j, (x, y) in enumerate(pxy) if min(xs) - RADIUS <= x <= max(xs) + RADIUS and min(ys) - RADIUS <= y <= max(ys) + RADIUS}
        for pid, js in pset.items():  # rzadkie oddziały: co najmniej K + 3 najbliższe adresy pytania
            if len(dj & set(js)) < K + 3: dj |= set(sorted(js, key=lambda j: (pxy[j][0] - cx) ** 2 + (pxy[j][1] - cy) ** 2)[:K + 3])
        dj = sorted(dj); col = {j: i for i, j in enumerate(dj)}
        f = ask(5071, ch, dj); pk = ask(5072, ch, dj)
        for pid, js in pset.items():
            cols = [col[j] for j in js if j in col]
            for i in range(len(ch)):
                rt = f["durations"][i]
                best = sorted(cols, key=lambda c_: rt[c_] if rt[c_] is not None else 1e12)[:K]
                near[pid][st + i] = [(dj[c_], (rt[c_] or 9e5) / 60, (f["distances"][i][c_] or 9e6) / 1000, (pk["durations"][i][c_] or 9e5) / 60) for c_ in best]
        if (st // CH) % 50 == 0: log(f"  {st + len(ch)}/{len(cells)} ({time.time() - t0:.0f} s, adresów w zapytaniu {len(dj)})")
finally:
    for n in names: subprocess.run(["docker", "stop", n], capture_output=True)

# 3. Pliki
def enc_ring(ring, tol):
    pts = simplify_ring(ring, tol) if len(ring) > 8 else ring
    q_ = [(round(x * 1e4), round(y * 1e4)) for x, y in pts]
    out = [q_[0][0], q_[0][1]]
    for (a, b), (c, d) in zip(q_, q_[1:]): out += [c - a, d - b]
    return out
def geom(f, tol): g = f["geometry"]; ps = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]; return [[enc_ring(r, tol) for r in p] for p in ps]
gfe = {f["properties"]["kod"]: f for f in json.load(open(ROOT / "data/maps/gminy/prg-gminy.geojson"))["features"]}
pfe = sorted(json.load(open(ROOT / "data/maps/gminy/prg-powiaty.geojson"))["features"], key=lambda f: f["properties"]["kod"])
pw_idx = {f["properties"]["kod"]: i for i, f in enumerate(pfe)}
buf = bytearray()
for c in cells: buf += struct.pack("<HHBHI", c[0], c[1], c[2], c[3], round(c[4]))
baza = {"version": 1, "coarse": C["coarse"],
        "gminy": [[k, gfe[k]["properties"]["nazwa"], pw_idx[k[:4]], prow[k][3], prow[k][4], geom(gfe[k], 0.004)] for k in C["gminy"]],
        "powiaty": [[f["properties"]["kod"], f["properties"]["nazwa"].replace("powiat ", ""), geom(f, 0.003)] for f in pfe],
        "cells": base64.b64encode(bytes(buf)).decode(), "nCells": len(cells),
        # kontur lądu Polski (suma województw PRG, bez morza terytorialnego; kraj/land_outline.py) — maska poza krajem
        "panstwo": geom(json.load(open(ROOT / "data/maps/gminy/prg-lad.geojson"))["features"][0], 0.001),
        "places": [[round(p[0], 5), round(p[1], 5), p[2], (H[p[3]]["owner"] if p[3] >= 0 else "")] for p in places],
        "source": "Komórki: spis 2021 (Eurostat) + budynki OSM, GUS BDL 2025; czasy: OSRM 6.0 (OpenStreetMap, ODbL), bez korków i szczyt (szacunek)"}
(OUT / "baza.js").write_text("window.MAPA_BAZA = " + json.dumps(baza, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
log(f"baza.js {(OUT / 'baza.js').stat().st_size / 1e6:.1f} MB")
def pack_near(key, loc):
    nb = bytearray()
    for lst in near[key]:
        for j, fm, km, pm in lst: nb += struct.pack("<HBBB", loc[j], min(255, round(fm)), min(255, round(pm)), min(255, round(km)))
        for _ in range(K - len(lst)): nb += struct.pack("<HBBB", 0, 255, 255, 255)
    return base64.b64encode(bytes(nb)).decode()
for pid, sites in presets_out.items():
    allp = sorted({s[1] for s in sites}); loc = {j: n for n, j in enumerate(allp)}
    data = {"K": K, "places": allp, "sites": [[ri, loc[pl], share, kind, beds] for ri, pl, share, kind, beds in sites], "near": pack_near(pid, loc)}
    if pid + ":off" in pset: data["nearOff"] = pack_near(pid + ":off", loc)
    (OUT / f"{pid}.js").write_text(f"window.MAPA_PYTANIA = window.MAPA_PYTANIA || {{}};\nwindow.MAPA_PYTANIA[{json.dumps(pid)}] = " +
                                   json.dumps(data, separators=(",", ":")) + ";\n", encoding="utf-8")
    log(f"{pid}.js {(OUT / f'{pid}.js').stat().st_size / 1e6:.1f} MB, adresów {len(pset[pid])}")
