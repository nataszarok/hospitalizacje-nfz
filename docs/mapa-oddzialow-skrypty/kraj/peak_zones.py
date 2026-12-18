"""Strefy szczytu dla grafu OSRM „szczyt” (car-peak.lua): miasta (TomTom Traffic Index) i odcinki dróg krajowych (GDDKiA GPR).

Wynik: data/routing/osrm-peak/peak-zones.geojson (osrm-extract --location-dependent-data) i peak-dw.lua (drogi wojewódzkie).
Właściwości stref:
- pk_city — mnożnik czasu przejazdu w szczycie R dla miasta (główne ulice: prędkość / R, osiedlowe: / (1 + (R − 1) / 2)),
- pk_ring — to samo dla pierścienia 15 km wokół 10 miast z TomTom (dojazdy; R pierścienia = 1 + (R − 1) / 2),
- gpr_v, gpr_ref — natężenie w godzinie szczytu w jednym kierunku (poj./h) i numer drogi odcinka GPR (bufor 60 m).

Dane (bezpłatne):
1. TomTom Traffic Index 2025 (dane za 2024 r., informacja prasowa TomTom: geoforum.pl/upload2/files/250108_tomtom_traffic_index_2025.pdf):
   poziom zatłoczenia (średnio 24/7, % dodatkowego czasu) dla 10 miast. Szczyt poranny w Warszawie 72,3% przy średniej 51,3%
   (strona TomTom, edycja 2026) → szczyt ≈ średnia × 1,41. R = 1 + poziom × 1,41.
2. Inne miasta: R według ludności (Wikidata, GUS): 1,10 przy 5 tys. → 1,45 przy 200 tys. (logarytmicznie), założenie.
3. GDDKiA, Generalny Pomiar Ruchu 2020/21 (shapefile odcinków z SDRR, gov.pl/web/gddkia/generalny-pomiar-ruchu-20202021):
   godzina szczytu = 9% SDRR, kierunek obciążony 55%. Profil liczy przepustowość z pasów OSM i funkcję BPR.

4. Drogi wojewódzkie: GPR 2020/21, tabela SDRR (XLS, czyta python-calamine; xlrd nie czyta tego pliku). Tabela nie ma przebiegu
   odcinków, więc każda droga (numer 100–999, w OSM `ref`) dostaje średnią SDRR odcinków ważoną długością, bez przejść przez miasta
   (te liczy strefa miasta). Wynik: peak-dw.lua — natężenie w godzinie szczytu na kierunek według numeru drogi.

Granice gmin miejskich: PRG (data/maps/gminy/prg-gminy.geojson); miasta w gminach miejsko-wiejskich: koło wokół punktu Wikidata
(promień 0,5 + 0,9 × √(ludność / 10 tys.) km, najwyżej 4 km).

Użycie (venv z shapely, pyproj, pyshp, python-calamine): python -I peak_zones.py <katalog repo>
"""
import csv, glob, gzip, json, math, re, sys
from pathlib import Path

import shapefile
from pyproj import Transformer
from shapely.geometry import Point, mapping, shape
from shapely.ops import transform, unary_union

ROOT = Path(sys.argv[1])
OUT = ROOT / "data/routing/osrm-peak/peak-zones.geojson"
RUSH = 72.3 / 51.3  # szczyt poranny / średnia 24/7 (Warszawa, TomTom)
TOMTOM = {"Łódź": 48, "Kraków": 41, "Poznań": 40, "Wrocław": 39, "Lublin": 38, "Bydgoszcz": 38, "Szczecin": 38,
          "Gdańsk": 35, "Gdynia": 35, "Sopot": 35, "Warszawa": 34, "Białystok": 31}
K_PEAK, K_DIR = 0.09, 0.55

def r_pop(pop):
    t = math.log(max(pop, 5000) / 5000) / math.log(200000 / 5000)
    return round(1.10 + 0.35 * min(1.0, t), 3)

to_m = Transformer.from_crs(4326, 2180, always_xy=True).transform
to_ll = Transformer.from_crs(2180, 4326, always_xy=True).transform
feats = []
def add(geom_m, props, tol=40):
    g = transform(to_ll, geom_m.simplify(tol))
    if not g.is_empty: feats.append({"type": "Feature", "properties": props, "geometry": mapping(g)})

# 1. Miasta: gminy miejskie (PRG) + ludność z pliku dostępności
pop = {g[1]: g[3] for g in json.load(gzip.open(ROOT / "public/data/access/population.json.gz"))["gminy"]}
gm = json.load(open(ROOT / "data/maps/gminy/prg-gminy.geojson"))["features"]
cities, big = [], []
for f in gm:
    kod, name = f["properties"]["kod"], f["properties"]["nazwa"]
    if not kod.endswith("1"): continue
    geom = transform(to_m, shape(f["geometry"])).buffer(0)
    R = round(1 + TOMTOM[name] / 100 * RUSH, 3) if name in TOMTOM else r_pop(pop.get(kod, 5000))
    cities.append(geom); add(geom, {"pk_city": R, "name": name})
    if name in TOMTOM: big.append((geom, R))
city_union = unary_union(cities)

# 2. Miasta w gminach miejsko-wiejskich: koło wokół punktu (Wikidata), poza gminami miejskimi
seen = set(); n_town = 0
for row in csv.DictReader(open(ROOT / "data/maps/miasta-wikidata.csv")):
    m = re.match(r"Point\(([\d.\-]+) ([\d.\-]+)\)", row["coord"] or "")
    if not m or row["name"] in seen or not row["pop"]: continue
    seen.add(row["name"]); p = transform(to_m, Point(float(m.group(1)), float(m.group(2)))); n = float(row["pop"])
    if city_union.contains(p): continue
    r = min(4000, 500 + 900 * math.sqrt(n / 10000))
    add(p.buffer(r, 16), {"pk_city": r_pop(n), "name": row["name"]}, tol=60); n_town += 1

# 3. Pierścień 15 km wokół 10 miast z TomTom (dojazdy, poza innymi miastami)
for geom, R in big:
    ring = geom.buffer(15000).difference(city_union)
    add(ring, {"pk_ring": round(1 + (R - 1) / 2, 3)}, tol=150)

# 4. Odcinki GPR: bufor 60 m wokół osi, natężenie w godzinie szczytu na kierunek
shp = glob.glob(str(ROOT / "data/traffic/gpr/shp/*/*.shp"))[0]
r = shapefile.Reader(shp, encoding="utf-8", encodingErrors="replace")
n_gpr = 0
for sr in r.iterShapeRecords():
    rec = sr.record; sdrr = float(rec["SDRR"] or 0)
    if not sdrr or not sr.shape.points: continue
    ref = re.sub(r"[a-z]+$", "", str(rec["NRDROGI"]).strip())
    line = shape(sr.shape.__geo_interface__)  # EPSG:2180 (PUWG 1992)
    add(line.buffer(60, 4), {"gpr_v": round(sdrr * K_PEAK * K_DIR), "gpr_ref": ref}, tol=20); n_gpr += 1

# 5. Drogi wojewódzkie: średnia SDRR drogi (ważona długością, bez przejść przez miasta)
from python_calamine import CalamineWorkbook
rows = CalamineWorkbook.from_path(str(ROOT / "data/traffic/gpr/dw_sdrr.xls")).get_sheet_by_index(0).to_python()
agg = {}
for r in rows[8:]:
    nr, km, name, sdrr = str(r[1]).strip(), r[4], str(r[5]).upper(), r[6]
    if not nr.isdigit() or not isinstance(sdrr, (int, float)) or not isinstance(km, (int, float)) or "PRZEJ" in name: continue
    a = agg.setdefault(nr, [0.0, 0.0]); a[0] += sdrr * km; a[1] += km
dw = {nr: round(v / k * K_PEAK * K_DIR) for nr, (v, k) in agg.items() if k > 0}
(OUT.parent / "peak-dw.lua").write_text("-- GPR 2020/21, drogi wojewódzkie: pojazdy w godzinie szczytu na kierunek (peak_zones.py)\nreturn {\n" +
    "\n".join(f'  ["{k}"] = {v},' for k, v in sorted(dw.items())) + "\n}\n")
print(f"drogi wojewódzkie: {len(dw)}, mediana V = {sorted(dw.values())[len(dw) // 2]} poj./h")

OUT.write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False))
print(f"miasta PRG: {len(cities)}, miasta Wikidata: {n_town}, pierścienie: {len(big)}, odcinki GPR: {n_gpr} → {OUT} ({OUT.stat().st_size / 1e6:.1f} MB)")
