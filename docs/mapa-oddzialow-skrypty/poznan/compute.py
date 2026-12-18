"""Prototyp „adresy + siatka 500 m”: Poznań, powiat poznański i powiaty ościenne, kardiologia (4100).

Wejście (katalog roboczy z argumentu):
- buildings.csv — budynki OSM (buildings.py),
- sites.json — adresy oddziałów, łóżka, hospitalizacje 2025, profil krajowy pacjentów (sites.py),
- z repo: PRG gminy i powiaty (data/maps/gminy/), ludność gmin według płci i wieku (population.json.gz),
  model krajowy do porównania (population.json.gz + travel-times.json.gz, miasta z hospitalizacjami 4100 w 2025).

Kroki:
1. Ludność: kwadrat 1 km ze spisu 2021 (Eurostat) dzielimy na komórki 500 m według budynków mieszkalnych OSM
   (powierzchnia × kondygnacje; liczba mieszkań, gdy jest; budynek bez typu z małą wagą), potem gminę skalujemy
   do GUS BDL 2025. Zapisujemy też wariant „same budynki” (bez spisu) do porównania.
2. Pacjenci: ludność komórki × wskaźnik gminy (struktura płci i wieku gminy × krajowy wskaźnik 4100 w 8 grupach).
3. OSRM (graf z build_travel_times.py): czas i km najszybszej trasy ze środka budynków komórki do każdego adresu.
4. Zapis: dla komórki K najbliższych adresów (indeks, min × 10, km × 10) — tak wyglądałby plik krajowy.
5. Model krajowy dla porównania: średni czas gminy z obecnych plików (skupiska 12 km, miasto = punkt).

Użycie: python3 compute.py <katalog roboczy>   (Docker z OSRM, ok. 2–3 min)
"""
import base64, csv, gzip, json, math, struct, subprocess, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
D = Path(sys.argv[1])
# Regiony: rdzeń (miasto i jego powiat) + powiaty ościenne (wspólna granica w PRG). Powiat może należeć do dwóch regionów.
REGIONS = {
    "Poznań": (["3064", "3021"], ["3028", "3011", "3026", "3025", "3030", "3003", "3024", "3015", "3005", "3016"]),
    "Bydgoszcz": (["0461", "0403"], ["0413", "0410", "0419", "0416", "0407", "0414", "0415", "0463", "0404"]),  # 0463 Toruń: enklawa w pow. toruńskim
    "Piła": (["3019"], ["3028", "0413", "0410", "3002", "3217", "3031", "3001"]),
}
CORE = sorted({k for core, _ in REGIONS.values() for k in core})
AREA = {k for core, nb in REGIONS.values() for k in core + nb}
PEAK_DIR = ROOT / "data/routing/osrm-peak"  # graf „szczyt” (build_peak_graph.sh); bez niego tylko czasy bez korków
STEP = 500.0
K = 12  # najbliższe adresy zapisane dla komórki
KX = 111320 * math.cos(math.radians(52.4)); KY = 110540
RES = {"apartments": 4, "residential": 3, "house": 1.5, "detached": 1.5, "semidetached_house": 1.5, "terrace": 2,
       "bungalow": 1, "dormitory": 4, "farm": 1.5}
YES_WEIGHT = 0.5      # building=yes: kondygnacje × 0,25 (część to garaże, magazyny…)
FLAT_M2 = 55          # gdy budynek ma liczbę mieszkań: mieszkanie ≈ 55 m² powierzchni

def inside(x, y, ring):
    c = False; j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]; xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c
def in_poly(x, y, mp): return any(inside(x, y, p[0]) and not any(inside(x, y, h) for h in p[1:]) for p in mp)
def polys(f): return f["geometry"]["coordinates"] if f["geometry"]["type"] == "MultiPolygon" else [f["geometry"]["coordinates"]]

gm_feat = [f for f in json.load(open(ROOT / "data/maps/gminy/prg-gminy.geojson"))["features"] if f["properties"]["kod"][:4] in AREA]
pw_feat = [f for f in json.load(open(ROOT / "data/maps/gminy/prg-powiaty.geojson"))["features"] if f["properties"]["kod"] in AREA]
gm_feat.sort(key=lambda f: f["properties"]["kod"]); pw_feat.sort(key=lambda f: f["properties"]["kod"])
P = json.load(gzip.open(ROOT / "public/data/access/population.json.gz"))
pop_rows = {g[1]: g for g in P["gminy"]}
geoms = [polys(f) for f in gm_feat]
bbs = [(min(p[0] for q in g for p in q[0]), max(p[0] for q in g for p in q[0]), min(p[1] for q in g for p in q[0]), max(p[1] for q in g for p in q[0])) for g in geoms]
lon0 = min(b[0] for b in bbs); lat0 = min(b[2] for b in bbs); lon1 = max(b[1] for b in bbs); lat1 = max(b[3] for b in bbs)
def which(x, y):
    for k, b in enumerate(bbs):
        if b[0] <= x <= b[1] and b[2] <= y <= b[3] and in_poly(x, y, geoms[k]): return k
    return -1

# 1. Budynki → komórki
w_cell = defaultdict(float); xy_cell = defaultdict(lambda: [0.0, 0.0]); w_gm = defaultdict(float); kinds = defaultdict(float); used = 0
last = -1
for lon, lat, area, b, lv, fl in csv.reader(open(D / "buildings.csv")):
    lon = float(lon); lat = float(lat); area = float(area)
    if area < 25 or area > 50000 or not (lon0 <= lon <= lon1 and lat0 <= lat <= lat1): continue
    if b in RES: levels = RES[b]; factor = 1.0
    elif b == "yes": levels = 2; factor = YES_WEIGHT / 2
    else: continue
    try:
        if lv: levels = max(1.0, min(30.0, float(lv.replace(",", "."))))
    except ValueError: pass
    w = area * levels * factor
    try:
        if fl and b in RES: w = max(w, float(fl) * FLAT_M2)
    except ValueError: pass
    # gmina: najpierw ta sama co poprzedni budynek (budynki są w pliku blisko siebie)
    k = last if last >= 0 and bbs[last][0] <= lon <= bbs[last][1] and bbs[last][2] <= lat <= bbs[last][3] and in_poly(lon, lat, geoms[last]) else which(lon, lat)
    if k < 0: continue
    last = k
    key = (k, int((lon - lon0) * KX // STEP), int((lat - lat0) * KY // STEP))
    w_cell[key] += w; xy_cell[key][0] += lon * w; xy_cell[key][1] += lat * w; w_gm[k] += w; kinds[b] += w; used += 1
gm_pop = [pop_rows[f["properties"]["kod"]][3] for f in gm_feat]
# Punkt startu = środek budynków komórki (ważony), nie środek kwadratu: środek kwadratu trafia czasem w las albo na drogę gruntową.
# Komórka: [ix, iy, gmina, ludność (spis), lon, lat, ludność (same budynki OSM)]
cells = [[ix, iy, k, 0.0, xy_cell[(k, ix, iy)][0] / w, xy_cell[(k, ix, iy)][1] / w, gm_pop[k] * w / w_gm[k]] for (k, ix, iy), w in w_cell.items()]

def laea(lon, lat):
    """WGS84 → ETRS89-LAEA (EPSG:3035), wzory Snydera dla elipsoidy GRS80."""
    a, e2 = 6378137.0, 0.0066943800229; e = math.sqrt(e2)
    def q(phi):
        s_ = math.sin(phi); return (1 - e2) * (s_ / (1 - e2 * s_ * s_) - 1 / (2 * e) * math.log((1 - e * s_) / (1 + e * s_)))
    phi0, lam0 = math.radians(52), math.radians(10); qp = q(math.pi / 2)
    b1 = math.asin(q(phi0) / qp); Rq = a * math.sqrt(qp / 2)
    Dd = a * math.cos(phi0) / (math.sqrt(1 - e2 * math.sin(phi0) ** 2) * Rq * math.cos(b1))
    phi, lam = math.radians(lat), math.radians(lon); beta = math.asin(q(phi) / qp)
    B = Rq * math.sqrt(2 / (1 + math.sin(b1) * math.sin(beta) + math.cos(b1) * math.cos(beta) * math.cos(lam - lam0)))
    x = B * Dd * math.cos(beta) * math.sin(lam - lam0)
    y = (B / Dd) * (math.cos(b1) * math.sin(beta) - math.sin(b1) * math.cos(beta) * math.cos(lam - lam0))
    return 4321000 + x, 3210000 + y

# Kalibracja spisem: ludność kwadratu 1 km (spis 2021, Eurostat) dzielimy na komórki 500 m według budynków,
# potem każdą gminę skalujemy do ludności GUS BDL 2025. Bez pliku spisu: same budynki.
CENSUS = ROOT / "data/maps/census2021/pl-1km.csv"
CALIB = None
if CENSUS.exists():
    census = {}
    for row in csv.DictReader(open(CENSUS)):
        census[(int(row["E"]) // 1000, int(row["N"]) // 1000)] = float(row["T"])
    sq_of = []; w_sq = defaultdict(float)
    for c in cells:
        E, N = laea(c[4], c[5]); sq = (int(E // 1000), int(N // 1000)); sq_of.append(sq)
        w_sq[sq] += w_cell[(c[2], c[0], c[1])]
    for c, sq in zip(cells, sq_of):
        c[3] = census.get(sq, 0.0) * w_cell[(c[2], c[0], c[1])] / w_sq[sq]
    # kwadraty spisu z ludnością, w których OSM nie ma budynku mieszkalnego (ta ludność wraca przez skalowanie gminy)
    lon_lo, lat_lo = laea(lon0, lat0); lon_hi, lat_hi = laea(lon1, lat1)
    unmatched = sum(v for (e, n), v in census.items() if (e, n) not in w_sq and min(lon_lo, lon_hi) / 1000 <= e <= max(lon_lo, lon_hi) / 1000 and min(lat_lo, lat_hi) / 1000 <= n <= max(lat_lo, lat_hi) / 1000)
    by_gm = defaultdict(float)
    for c in cells: by_gm[c[2]] += c[3]
    fallback = [k for k in range(len(gm_feat)) if by_gm[k] <= 0]
    for c in cells:
        c[3] = c[3] * gm_pop[c[2]] / by_gm[c[2]] if by_gm[c[2]] > 0 else c[6]
    ratios = sorted(gm_pop[k] / by_gm[k] for k in by_gm if by_gm[k] > 0)
    CALIB = {"source": "Eurostat Census 2021 GRID 1 km (V3)", "census_total": round(sum(by_gm.values())), "unmatched_bbox": round(unmatched),
             "gm_ratio_p10_p50_p90": [round(ratios[int(q * (len(ratios) - 1))], 3) for q in (0.1, 0.5, 0.9)], "fallback_gminy": len(fallback)}
    print("kalibracja spisem:", CALIB, file=sys.stderr)
else:
    for c in cells: c[3] = c[6]
def merge_small(i):
    lost = defaultdict(float)
    for c in cells:
        if c[i] < 3: lost[c[2]] += c[i]
    kept = defaultdict(float)
    for c in cells:
        if c[i] >= 3: kept[c[2]] += c[i]
    for c in cells:
        if c[i] < 3: c[i] = 0.0
        elif kept[c[2]]: c[i] *= (kept[c[2]] + lost[c[2]]) / kept[c[2]]
# komórki z mniej niż 3 osobami: ich ludność wraca do pozostałych komórek gminy, żeby suma = GUS
merge_small(3); merge_small(6)
cells = [c for c in cells if c[3] >= 3 or c[6] >= 3]
cells.sort(key=lambda c: (c[2], c[1], c[0]))
missing_gm = [gm_feat[k]["properties"]["nazwa"] for k in range(len(gm_feat)) if k not in w_gm]
print(f"budynki {used}, komórek {len(cells)}, ludność {sum(c[3] for c in cells):,.0f} / same budynki {sum(c[6] for c in cells):,.0f} (GUS {sum(gm_pop):,}), gminy bez budynków: {missing_gm}", file=sys.stderr)

# 2. Wskaźnik pacjentów gminy
S = json.load(open(D / "sites.json")); sites = S["sites"]; profile = S["profile"]
nat = [sum(g[4][i] for g in P["gminy"]) for i in range(8)]
rate = [profile[i] / nat[i] for i in range(8)]
gm_rate = [sum(pop_rows[f["properties"]["kod"]][4][i] * rate[i] for i in range(8)) / max(1, pop_rows[f["properties"]["kod"]][3]) for f in gm_feat]

# 3. OSRM: graf bez korków i (jeśli jest) graf „szczyt”
IMG = "ghcr.io/project-osrm/osrm-backend:v6.0.0"
def table(osrm_dir, port):
    name = f"osrm-proto-{port}"
    subprocess.run(["docker", "rm", "-f", name], capture_output=True)
    subprocess.run(["docker", "run", "-d", "--rm", "--name", name, "-p", f"{port}:5000", "-v", f"{osrm_dir}:/data", IMG,
                    "osrm-routed", "--algorithm", "mld", "--max-table-size", "100000", "/data/poland.osrm"], check=True, capture_output=True)
    dur, dist = [], []
    try:
        for _ in range(180):
            try: urllib.request.urlopen(f"http://127.0.0.1:{port}/nearest/v1/driving/16.9,52.4", timeout=5); break
            except OSError: time.sleep(2)
        dest = ";".join(f"{s['lon']:.6f},{s['lat']:.6f}" for s in sites)
        CH = 300; t0 = time.time()
        for st in range(0, len(cells), CH):
            ch = cells[st:st + CH]
            coords = ";".join(f"{c[4]:.6f},{c[5]:.6f}" for c in ch) + ";" + dest
            url = (f"http://127.0.0.1:{port}/table/v1/driving/{coords}?sources={';'.join(map(str, range(len(ch))))}"
                   f"&destinations={';'.join(str(len(ch) + j) for j in range(len(sites)))}&annotations=duration,distance")
            r = json.load(urllib.request.urlopen(url, timeout=600))
            dur += r["durations"]; dist += r["distances"]
        print(f"OSRM {osrm_dir.name}: {len(cells)} × {len(sites)} w {time.time() - t0:.0f} s", file=sys.stderr)
    finally:
        subprocess.run(["docker", "stop", name], capture_output=True)
    return dur, dist
dur, dist = table(ROOT / "data/routing/osrm", 5057)
has_peak = (PEAK_DIR / "poland.osrm.mldgr").exists()
peak = table(PEAK_DIR, 5058)[0] if has_peak else dur

# 4. K najbliższych adresów (czas bez korków) na komórkę, bajty: indeks u8, min×10 u16, km×10 u16, min w szczycie×10 u16
buf = bytearray(); kth = []
for row_t, row_d, row_p in zip(dur, dist, peak):
    order = sorted(range(len(sites)), key=lambda j: row_t[j] if row_t[j] is not None else 1e9)[:K]
    kth.append(row_t[order[-1]] / 60)
    for j in order:
        buf += struct.pack("<BHHH", j, min(65535, round(row_t[j] / 6)), min(65535, round(row_d[j] / 100)), min(65535, round((row_p[j] or 6e5) / 6)))
kth.sort()

# 5. Model krajowy: średni czas gminy do najbliższego miasta z kardiologią (4100, ≥ 1 hospitalizacja w 2025)
fac = json.load(open(ROOT / "public/data/hospitalizations/facilities/index.json"))["facilities"]
city_of_nip = defaultdict(set)
for ow, nip, name, city in fac: city_of_nip[nip].add(city)
vol_nips = set()
with open(ROOT / "data/hospitalizacje_2025.csv", encoding="utf-8") as f:
    rd = csv.reader(f, delimiter=";"); next(rd)
    for row in rd:
        if ".4100." in row[4]: vol_nips.add(row[3])
open_cities = {c for nip in vol_nips for c in city_of_nip[nip]}
TT = json.load(gzip.open(ROOT / "public/data/access/travel-times.json.gz")); n = len(TT["cities"])
idx = [i for i, c in enumerate(TT["cities"]) if c in open_cities]
gidx = {g[1]: i for i, g in enumerate(P["gminy"])}
old = {}
for kc, c in enumerate(P["cells"]):
    teryt = P["gminy"][c[3]][1]
    if teryt[:4] not in AREA: continue
    t = min(TT["minutes"][kc * n + i] for i in idx)
    a = old.setdefault(teryt, [0.0, 0.0]); a[0] += t * c[2]; a[1] += c[2]
old_mean = [round(old[f["properties"]["kod"]][0] / old[f["properties"]["kod"]][1], 1) for f in gm_feat]

# Rzut do mapy: jednostka = 500 m, y w dół
H = int((lat1 - lat0) * KY / STEP) + 2; W = int((lon1 - lon0) * KX / STEP) + 2
def proj(lon, lat): return (round((lon - lon0) * KX / STEP, 1), round(H - (lat - lat0) * KY / STEP, 1))
def path(g, every=2):
    d = ""
    for poly in g:
        for ring in poly:
            pts = [proj(*p) for p in ring[::every]] + [proj(*ring[-1])]
            d += "M" + "L".join(f"{x:g} {y:g}" for x, y in pts) + "Z"
    return d
powiaty = [[f["properties"]["kod"], f["properties"]["nazwa"].replace("powiat ", ""), path(polys(f), 2)] for f in pw_feat]
gminy = [[f["properties"]["kod"], f["properties"]["nazwa"], [p[0] for p in powiaty].index(f["properties"]["kod"][:4]), gm_pop[k], round(gm_rate[k] * 1000, 3), old_mean[k], path(geoms[k], 3)]
         for k, f in enumerate(gm_feat)]
regions = {name: {"core": core, "powiaty": [[p[0] for p in powiaty].index(k) for k in core + nb]} for name, (core, nb) in REGIONS.items()}
out = {"W": W, "H": H, "step": STEP, "K": K, "core": CORE, "regions": regions, "peak": has_peak, "calib": CALIB, "powiaty": powiaty, "gminy": gminy,
       "sites": [{k: s[k] for k in ("owner", "address", "city", "beds", "hosp", "units", "nip")} | {"xy": proj(s["lon"], s["lat"])} for s in sites],
       "cells": [[c[0], H - c[1] - 1, c[2], round(c[3]), round(c[6])] for c in cells], "near": base64.b64encode(bytes(buf)).decode(),
       "kthMin": [round(kth[int(q * (len(kth) - 1))], 1) for q in (0, 0.5, 0.9, 0.99, 1)],
       "profile": profile, "natGroups": nat, "oldCities": sorted(open_cities & set(TT["cities"]))}
(D / "region.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"zapisano {len(cells)} komórek, {len(sites)} adresów, {len(gminy)} gmin, {len(powiaty)} powiatów; "
      f"czas do {K}. adresu: min/med/p90/p99/max {out['kthMin']}", file=sys.stderr)
