"""Mapa OSM dla grafu „szczyt”: wszystkie węzły, drogi (highway, prom) bez brakujących węzłów, zakazy skrętu.

Strefy szczytu (osrm-extract --location-dependent-data) wymagają położenia każdej drogi. Wycinek Polski ma kilka dróg
z węzłami spoza pliku: OSRM kończy się wtedy błędem „location for one or more nodes not found in node location index”.
Skrypt odrzuca te drogi (kilka w kraju, na granicy) i zostawia tylko obiekty, których używa profil samochodowy.

Kroki: 1) położenie węzłów w drogach (indeks w pamięci; brakujący węzeł = pusty punkt), 2) zapis: węzły, drogi z kompletem
położeń (locations_on_ways), relacje `type=restriction`. osrm-extract czyta położenie z dróg (--disable-location-cache):
bez indeksu węzłów mieści się w 8 GB Dockera.

Użycie (venv z pyosmium ≥ 4): python -I add_locations.py <wejście.osm.pbf> <wyjście.osm.pbf>   (ok. 10 min)
"""
import sys

import osmium

src, dst = sys.argv[1], sys.argv[2]
tmp = dst.replace(".osm.pbf", "-full.osm.pbf")
idx = osmium.index.create_map("flex_mem"); loc = osmium.NodeLocationsForWays(idx); loc.ignore_errors()
full = osmium.WriteHandler(osmium.io.File(tmp, "pbf,locations_on_ways=true")); osmium.apply(osmium.io.Reader(src), loc, full); full.close()
n = bad = 0
with osmium.SimpleWriter(osmium.io.File(dst, "pbf,locations_on_ways=true"), overwrite=True) as writer:
    for obj in osmium.FileProcessor(tmp):
        if obj.is_node(): writer.add_node(obj)
        elif obj.is_way():
            if "highway" in obj.tags or obj.tags.get("route") == "ferry":
                if all(r.location.valid() for r in obj.nodes): writer.add_way(obj); n += 1
                else: bad += 1
        elif obj.tags.get("type") == "restriction": writer.add_relation(obj)
print(f"zapisano {dst}: {n} dróg, odrzucone (brak węzłów): {bad}; plik pośredni {tmp} można usunąć")
