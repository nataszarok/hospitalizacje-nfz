"""Komórki ludności dla całej Polski (wspólne dla makiety mapy oddziałów): <kat>/cells.json.

Te same kroki co compute.py (1–3): rastrowanie gmin PRG, spis 2021 + budynki OSM, skalowanie do GUS BDL 2025;
rozdzielczość: 500 m w miastach ≥ 50 tys. i gminach sąsiednich, poza nimi kwadrat COARSE × 500 m (domyślnie 2 km).
Komórka: [E, N, rozmiar (w 500 m), gmina, ludność, lon, lat]; E, N = lewy dolny róg w jednostkach 500 m × rozmiar.

Użycie: python3 -I cells.py <kat> [COARSE=4]
"""
import base64, csv, gzip, json, math, struct, subprocess, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
D = Path(sys.argv[1]); COARSE = int(sys.argv[2]) if len(sys.argv) > 2 else 4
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
    key = (e, n, k, 1) if k in fine else (e // COARSE, n // COARSE, k, COARSE)
    m = merged.setdefault(key, [0.0, 0.0, 0.0, 0.0])
    m[0] += pop; m[1] += w; m[2] += lon * w; m[3] += lat * w
final = []
for (e, n, k, size), (pop, w, sx, sy) in merged.items(): final.append([e, n, k, size, pop, sx / w, sy / w])
lostp = defaultdict(float); keptp = defaultdict(float)
for c in final: (lostp if c[4] < 3 else keptp)[c[2]] += c[4]
final = [c for c in final if c[4] >= 3]
for c in final: c[4] *= (keptp[c[2]] + lostp[c[2]]) / keptp[c[2]]
final.sort(key=lambda c: (c[2], c[1], c[0]))
log(f"komórki: {len(final)} (poza: {COARSE * 500} m; 500 m w {len(fine)} gminach: {len(big)} miast ≥ 50 tys. + sąsiednie), ludność {sum(c[4] for c in final):,.0f} / GUS {sum(gm_pop):,}")


json.dump({"coarse": COARSE, "gminy": gm_kod, "fine": sorted(fine),
           "cells": [[e, n, size, k, round(pop, 1), round(lon, 5), round(lat, 5)] for e, n, k, size, pop, lon, lat in final]},
          open(D / "cells.json", "w"), separators=(",", ":"))
log("zapisano", D / "cells.json")
