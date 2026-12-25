"""Powiaty do makiety mapy oddziałów: granice w rzucie mapy, ludność i punkty ludności.

Model ludności: miasta z Wikidata (punkt = ludność miasta) + reszta ludności powiatu rozłożona równo
na punktach siatki co GRID_KM w granicach powiatu. Przeglądarka liczy dla każdego punktu odległość
do najbliższej placówki (linia prosta) i średnią ważoną ludnością w powiecie.
"""
import csv, json, math, sys, collections
from pathlib import Path

ROOT = Path(sys.argv[1]); OUT = Path(sys.argv[2])
sys.path.insert(0, str(ROOT / "scripts"))
from build_regions_map import OW_BY_NAME, normalize, polygons, project_regions, LAT0  # noqa: E402

GRID_KM = 6.0
voiv = json.load(open(ROOT / "data/maps/wojewodztwa-min.geojson"))["features"]
projected, transform, height = project_regions(voiv)
km_per_unit = None

def proj(lon, lat):
    return transform(lon * math.cos(LAT0), -lat)

# km na jednostkę mapy: odległość dwóch punktów 1° szerokości
(x1, y1), (x2, y2) = proj(19, 52), proj(19, 53)
km_per_unit = 110.57 / math.hypot(x2 - x1, y2 - y1)

def inside(x, y, ring):
    c = False; n = len(ring)
    for i in range(n):
        xa, ya = ring[i]; xb, yb = ring[i - 1]
        if (ya > y) != (yb > y) and x < (xb - xa) * (y - ya) / (yb - ya) + xa: c = not c
    return c

def in_rings(x, y, rings):  # pierwszy pierścień = obrys, kolejne = dziury
    return inside(x, y, rings[0]) and not any(inside(x, y, h) for h in rings[1:])

voiv_rings = []
for feat in voiv:
    code = OW_BY_NAME[normalize(feat["properties"]["nazwa"])]
    for poly in polygons(feat["geometry"]):
        voiv_rings.append((code, feat["properties"]["nazwa"], [[proj(lon, lat) for lon, lat in ring] for ring in poly]))

# Ludność powiatów (Wikidata), najnowsza wartość; nazwy zmienione po 2021 r. i miasta bez etykiety „powiat”
pop = {}
for r in csv.DictReader(open(ROOT / "data/maps/powiaty/powiaty-wikidata.csv", encoding="utf-8")):
    if not r["pop"]: continue
    k = (r["name"].removeprefix("powiat "), r["wojName"].removeprefix("województwo "))
    d = r["date"] or "0"
    if k not in pop or d > pop[k][1]: pop[k] = (float(r["pop"]), d)
ALIAS = {"jeleniogórski": "karkonoski"}
MANUAL = {"Jaworzno": 86812, "Żory": 61793}  # miasta-wikidata.csv, 2024 / 2023

def simplify(ring, tol=1.2):
    out = [ring[0]]
    for p in ring[1:]:
        if math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) >= tol: out.append(p)
    return out if len(out) >= 4 else ring

def rel_path(ring):
    """Ścieżka SVG z przesunięciami całkowitymi (jak regions-map)."""
    pts = [(round(x), round(y)) for x, y in ring]
    out = [f"M{pts[0][0]} {pts[0][1]}l"]; px, py = pts[0]; parts = []
    for x, y in pts[1:]:
        if (x, y) == (px, py): continue
        parts.append(f"{x - px} {y - py}"); px, py = x, y
    return out[0] + " ".join(parts).replace(" -", "-") + "z"

powiaty, points = [], []
geo = json.load(open(ROOT / "data/maps/powiaty/powiaty-min.geojson"))
pow_polys = []
for feat in geo["features"]:
    name = feat["properties"]["nazwa"].removeprefix("powiat ")
    polys = [[[proj(lon, lat) for lon, lat in ring] for ring in poly] for poly in polygons(feat["geometry"])]
    # województwo: punkt wewnątrz największego pierścienia
    ring = max((p[0] for p in polys), key=len)
    cx = sum(p[0] for p in ring) / len(ring); cy = sum(p[1] for p in ring) / len(ring)
    code = next((c for c, _, rings in voiv_rings if in_rings(cx, cy, rings)), None)
    if code is None:  # środek poza wielokątem (powiat wklęsły): najbliższy wierzchołek województwa
        code = min(voiv_rings, key=lambda v: min(math.hypot(px - cx, py - cy) for px, py in v[2][0]))[0]
    woj = next(nm for c, nm, _ in voiv_rings if c == code)
    key = (ALIAS.get(name, name), woj)
    people = MANUAL.get(name) or (pop.get(key) or (None,))[0]
    if people is None:  # miasto na prawach powiatu: P131 w Wikidata wskazuje powiat, nie województwo
        same = sorted((v for (n, w), v in pop.items() if n == key[0] and n[0].isupper()), key=lambda v: v[1])
        people = same[-1][0] if same else None
    if people is None: raise SystemExit(f"brak ludności: {name} ({woj})")
    path = "".join(rel_path(simplify(r, 2.0)) for p in polys for r in p)
    powiaty.append([("m. " + name) if name[0].isupper() else name, code, int(people), path])
    pow_polys.append(polys)

def which_powiat(x, y):
    for i, polys in enumerate(pow_polys):
        for rings in polys:
            xs = [p[0] for p in rings[0]]; ys = [p[1] for p in rings[0]]
            if min(xs) <= x <= max(xs) and min(ys) <= y <= max(ys) and in_rings(x, y, rings): return i
    return None

# Miasta (Wikidata): najnowsza ludność
towns = {}
for r in csv.DictReader(open(ROOT / "data/maps/miasta-wikidata.csv", encoding="utf-8")):
    if not r["pop"] or not r["coord"]: continue
    d = r["popDate"] or "0"
    if r["item"] not in towns or d > towns[r["item"]][0]:
        lon, lat = (float(v) for v in r["coord"].removeprefix("Point(").removesuffix(")").split())
        towns[r["item"]] = (d, float(r["pop"]), lon, lat)
town_pop = collections.defaultdict(float); town_pts = []
for d, p, lon, lat in towns.values():
    x, y = proj(lon, lat); i = which_powiat(x, y)
    if i is None: continue
    town_pop[i] += p; town_pts.append((x, y, p, i))

# Siatka w każdym powiecie
step = GRID_KM / km_per_unit
grid = collections.defaultdict(list)
for i, polys in enumerate(pow_polys):
    for rings in polys:
        xs = [p[0] for p in rings[0]]; ys = [p[1] for p in rings[0]]
        x0 = math.floor(min(xs) / step) * step; y0 = math.floor(min(ys) / step) * step
        y = y0
        while y <= max(ys):
            x = x0
            while x <= max(xs):
                if in_rings(x, y, rings): grid[i].append((x, y))
                x += step
            y += step
for i, polys in enumerate(pow_polys):
    if not grid[i]:
        ring = max((p[0] for p in polys), key=len)
        grid[i].append((sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)))
    # Miasta mają więcej mieszkańców niż powiat (np. dane z różnych lat): skala do ludności powiatu.
    total = powiaty[i][2]; towns_here = town_pop[i]
    scale = min(1.0, total / towns_here) if towns_here else 1.0
    rural = max(0.0, total - towns_here * scale)
    for x, y in grid[i]: points.append([round(x), round(y), round(rural / len(grid[i])), i])
    for x, y, p, j in town_pts:
        if j == i: points.append([round(x), round(y), round(p * scale), i])

# Jednostka oceny: powiat ziemski razem z miastem na prawach powiatu, które leży w jego obrysie
# (np. powiat suwalski + Suwałki). Miasto bez otaczającego powiatu (np. Gdynia, Sopot) jest osobną jednostką.
def centroid(polys):
    ring = max((p[0] for p in polys), key=len)
    return sum(q[0] for q in ring) / len(ring), sum(q[1] for q in ring) / len(ring)

unit = list(range(len(powiaty)))
# Siedziba powiatu ziemskiego (Wikidata P36): miasto na prawach powiatu łączymy z powiatem, którego jest siedzibą.
seat_of = {}
for r in csv.DictReader(open(ROOT / "data/maps/powiaty/powiaty-siedziby.csv", encoding="utf-8")):
    seat_of.setdefault(r["seatName"], []).append(r["name"].removeprefix("powiat "))
REV_ALIAS = {v: k for k, v in ALIAS.items()}
for i, row in enumerate(powiaty):
    if not row[0].startswith("m. "): continue
    lands = [REV_ALIAS.get(n, n) for n in seat_of.get(row[0][3:], [])]
    host = [j for j, other in enumerate(powiaty) if other[0] in lands and other[1] == row[1]]
    if host: unit[i] = host[0]
for i, row in enumerate(powiaty): row.append(unit[i])
merged = [(powiaty[i][0], powiaty[unit[i]][0]) for i in range(len(powiaty)) if unit[i] != i]
print("połączone:", len(merged), merged[:8])
print("osobne miasta:", [r[0] for i, r in enumerate(powiaty) if r[0].startswith("m. ") and unit[i] == i])

flat = [v for p in points if p[2] > 0 for v in p]
OUT.write_text(json.dumps(dict(kmPerUnit=round(km_per_unit, 4), gridKm=GRID_KM, powiaty=powiaty, points=flat), ensure_ascii=False, separators=(",", ":")))
print(OUT.stat().st_size, len(powiaty), len(flat) // 4, "osób:", sum(p[2] for p in points), "km/j:", km_per_unit, "miasta:", len(town_pts))
