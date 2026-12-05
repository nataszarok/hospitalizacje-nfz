"""Kontur lądu Polski bez morskich wód wewnętrznych (Zatoka Gdańska i Pucka, Zalew Szczeciński i Wiślany).

Województwa i gminy PRG obejmują morskie wody wewnętrzne, więc kontur z `land_outline.py` (data/maps/gminy/prg-lad.geojson)
pokazuje zatoki jak ląd. Wycinamy je linią brzegu z OpenStreetMap (natural=coastline, ODbL; ląd po lewej stronie linii):
1. linie brzegu z data/routing/poland-latest.osm.pbf (ten sam plik co OSRM);
2. kontur PRG i linie brzegu dzielą obszar na części (shapely polygonize);
3. część po prawej stronie najbliższej linii brzegu to woda — odejmujemy ją od konturu.
Wynik: data/maps/gminy/prg-lad-brzeg.geojson. Czyta go build_ward_map.py (kontur kraju i maska mapy oddziałów).

Wymaga: pip install shapely osmium. Użycie: python3 scripts/ward_map/coast_outline.py  (ok. 2–4 min, czyta cały plik PBF)
"""
import json
import sys
from pathlib import Path

import osmium
from shapely import STRtree
from shapely.geometry import LineString, MultiPolygon, Point, mapping, shape
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parents[2]
PBF = ROOT / "data/routing/poland-latest.osm.pbf"
LAND = ROOT / "data/maps/gminy/prg-lad.geojson"
OUT = ROOT / "data/maps/gminy/prg-lad-brzeg.geojson"
# Tylko wybrzeże Bałtyku (plik PBF Polski ma też kawałki brzegu sąsiadów).
BBOX = (13.9, 53.3, 20.0, 55.0)


def coastlines() -> list[LineString]:
    lines = []
    processor = osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.KeyFilter("natural"))
    for obj in processor:
        if obj.is_way() and obj.tags.get("natural") == "coastline":
            try:
                pts = [(n.lon, n.lat) for n in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if len(pts) > 1 and any(BBOX[0] <= x <= BBOX[2] and BBOX[1] <= y <= BBOX[3] for x, y in pts):
                lines.append(LineString(pts))
    return lines


def is_water(point: Point, segments: list[LineString], tree: STRtree) -> bool:
    """Punkt po prawej stronie najbliższego odcinka linii brzegu (OSM: ląd po lewej) = woda."""
    seg = segments[tree.nearest(point)]
    (x1, y1), (x2, y2) = seg.coords
    return (x2 - x1) * (point.y - y1) - (y2 - y1) * (point.x - x1) < 0


def main():
    land = shape(json.load(open(LAND))["features"][0]["geometry"])
    lines = coastlines()
    print(f"linie brzegu: {len(lines)}", file=sys.stderr)
    segments = [LineString([a, b]) for line in lines for a, b in zip(line.coords, line.coords[1:])]
    tree = STRtree(segments)
    coast = unary_union(lines)
    faces = [f for f in polygonize(unary_union([land.boundary, coast.intersection(land)])) if land.contains(f.representative_point())]
    water = [f for f in faces if f.distance(coast) < 1e-9 and is_water(f.representative_point(), segments, tree)]
    print(f"części: {len(faces)}, woda: {len(water)}, pole wody: {sum(w.area for w in water):.4f}°²", file=sys.stderr)
    result = land.difference(unary_union(water)).buffer(0)
    polys = list(result.geoms) if isinstance(result, MultiPolygon) else [result]
    # Wyspy i drobne kawałki poniżej ok. 0,2 km² pomijamy (mapa w skali kraju).
    polys = sorted((p for p in polys if p.area > 2.5e-5), key=lambda p: -p.area)
    out = MultiPolygon(polys).simplify(0.0003, preserve_topology=True)
    json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"nazwa": "Polska (ląd bez morskich wód wewnętrznych)"},
               "geometry": mapping(out)}]}, open(OUT, "w"))
    print(f"zapisano {OUT.relative_to(ROOT)}: {len(polys)} wielokątów", file=sys.stderr)


if __name__ == "__main__":
    main()
