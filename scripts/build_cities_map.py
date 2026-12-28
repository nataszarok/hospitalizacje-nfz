#!/usr/bin/env python3
"""Build city points for the explorer map: public/data/cities-map.json.gz.

Source: Wikidata (CC0) — Polish towns (instance of a subclass of city Q515 or town Q3957) with a SIMC code,
coordinates and population (latest statement by date). The query result is cached in
data/maps/miasta-wikidata.csv (outside the repo); --fetch runs the query again.

Seats that match no town (mostly villages, e.g. Rudna Mała near Rzeszów) are looked up in a second query: any Polish
settlement with a SIMC code whose Polish label is the seat name. That result is cached in
data/maps/miejscowosci-wikidata.json and fetched again when a seat name is not in the cache. When a voivodeship has
more than one settlement of that name, the one with the largest population is used.

Only towns that are the seat city of at least one provider in public/data/hospitalizations/<year>.json.gz
are written. Villages without a population in Wikidata, or whose name is in one voivodeship more than once, are added by
hand in scripts/miejscowosci_mapa.csv (the same columns; coordinates from Wikidata or pl.wikipedia, population from gmina
reports). An empty population there means that no current number exists: the point has null and the page shows no rate.
Coordinates use the same projection and box as regions-map.json.gz (build_regions_map.py), so a point can be drawn on the
voivodeship map without a map library.

Output:
  {"version": 1, "source": ..., "viewBox": [w, h],
   "cities": [[NAZWA (wielkie litery, jak w danych NFZ), OW NFZ, x, y, ludność albo null, rok ludności], ...]}

Usage:
  python3 scripts/build_cities_map.py [--fetch]
"""
from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

from build_hospitalizations import ROOT, write_json_gz
from build_regions_map import WIDTH, lonlat, project_regions

SOURCE_NOTE = "Wikidata (CC0): miasta, współrzędne i ludność"
EXTRA_PLACES = ROOT / "scripts" / "miejscowosci_mapa.csv"
SPARQL_URL = "https://query.wikidata.org/sparql"
QUERY = """
SELECT DISTINCT ?item ?name ?pop ?popDate ?coord WHERE {
  # Miasto (Q515) albo miasteczko (Q3957, np. Drezdenko) z kodem SIMC.
  { ?item wdt:P31/wdt:P279* wd:Q515 } UNION { ?item wdt:P31/wdt:P279* wd:Q3957 }
  ?item wdt:P4046 ?simc ; wdt:P17 wd:Q36 ; wdt:P625 ?coord .
  # Nazwa polska albo wielojęzyczna („mul”): część miast ma już tylko etykietę „mul”.
  OPTIONAL { ?item rdfs:label ?pl FILTER(lang(?pl) = "pl") }
  OPTIONAL { ?item rdfs:label ?mul FILTER(lang(?mul) = "mul") }
  BIND(COALESCE(?pl, ?mul) AS ?name)
  FILTER(BOUND(?name))
  OPTIONAL { ?item p:P1082 ?ps . ?ps ps:P1082 ?pop . OPTIONAL { ?ps pq:P585 ?popDate } }
}
"""

# Miejscowości (zwykle wsie) o nazwach siedzib bez dopasowania w pierwszym zapytaniu: każda z kodem SIMC.
SETTLEMENTS_QUERY = """
SELECT ?item ?name ?pop ?popDate ?coord WHERE {
  VALUES ?name { %s }
  ?item rdfs:label ?name ; wdt:P4046 ?simc ; wdt:P17 wd:Q36 ; wdt:P625 ?coord .
  OPTIONAL { ?item p:P1082 ?ps . ?ps ps:P1082 ?pop . OPTIONAL { ?ps pq:P585 ?popDate } }
}
"""
# Krótkie słowa w nazwach miejscowości zapisujemy małą literą („Nowe Miasto nad Pilicą”).
LOWER_WORDS = {"nad", "pod", "przy", "na", "w", "k.", "koło"}


def sparql_csv(query: str) -> str:
    url = f"{SPARQL_URL}?{urllib.parse.urlencode({'query': query})}"
    request = urllib.request.Request(url, headers={"Accept": "text/csv", "User-Agent": "funduszdanych-build/1.0 (scripts/build_cities_map.py)"})
    with urllib.request.urlopen(request, timeout=180) as response:
        return response.read().decode("utf-8")


def fetch(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(sparql_csv(QUERY), encoding="utf-8")


def label(name: str) -> str:
    """Nazwa z danych NFZ (wielkie litery) → etykieta Wikidata: „GOCZAŁKOWICE-ZDRÓJ” → „Goczałkowice-Zdrój”."""
    words = []
    for i, word in enumerate(name.lower().split()):
        words.append(word if i and word in LOWER_WORDS else "-".join(part[:1].upper() + part[1:] for part in word.split("-")))
    return " ".join(words)


def settlements(path: Path, names: list[str], refetch: bool) -> list[dict]:
    """Wiersze Wikidata dla miejscowości o podanych nazwach; cache z listą nazw, nowa nazwa = nowe zapytanie."""
    cached = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"names": [], "rows": []}
    if names and (refetch or not set(names) <= set(cached["names"])):
        values = " ".join(f'"{label(name)}"@pl' for name in names)
        rows = list(csv.DictReader(io.StringIO(sparql_csv(SETTLEMENTS_QUERY % values))))
        cached = {"names": sorted(set(names)), "rows": rows}
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(cached, ensure_ascii=False, indent=0), encoding="utf-8")
    wanted = {label(name) for name in names}
    return [row for row in cached["rows"] if row["name"] in wanted]


def towns(rows) -> dict[str, dict]:
    """Miasto → nazwa, współrzędne i najnowsza ludność (wpis z najpóźniejszą datą; bez daty = najstarszy)."""
    out: dict[str, dict] = {}
    for row in rows:
        town = out.setdefault(row["item"], {"name": row["name"], "coord": row["coord"], "pop": None, "date": ""})
        if row["pop"] and (town["pop"] is None or (row["popDate"] or "") > town["date"]):
            town["pop"], town["date"] = int(float(row["pop"])), row["popDate"] or ""
    return out


def inside(point: tuple[float, float], ring: list[tuple[float, float]]) -> bool:
    """Punkt w wielokącie (promień w prawo)."""
    x, y = point
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def seat_cities() -> dict[str, set[str]]:
    """Miasta siedzib świadczeniodawców ze wszystkich lat → OW NFZ, w których rozliczają."""
    out: dict[str, set[str]] = defaultdict(set)
    for file in sorted((ROOT / "public" / "data" / "hospitalizations").glob("[0-9]*.json.gz")):
        for ow, _nip, _name, city in json.load(gzip.open(file))["facilities"]:
            out[city.strip().upper()].add(ow)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=ROOT / "data" / "maps" / "miasta-wikidata.csv")
    parser.add_argument("--settlements", type=Path, default=ROOT / "data" / "maps" / "miejscowosci-wikidata.json")
    parser.add_argument("--regions", type=Path, default=ROOT / "data" / "maps" / "wojewodztwa-min.geojson")
    parser.add_argument("--output", type=Path, default=ROOT / "public" / "data" / "cities-map.json.gz")
    parser.add_argument("--fetch", action="store_true", help="pobierz miasta z Wikidata ponownie")
    args = parser.parse_args()

    if args.fetch or not args.source.exists():
        fetch(args.source)
    projected, to_box, height = project_regions(json.loads(args.regions.read_text(encoding="utf-8"))["features"])

    def places(rows, need_population: bool = True) -> dict[str, list[tuple[str, float, float, int | None, str]]]:
        """Nazwa wielkimi literami → miejscowości (OW, x, y, ludność, rok). Województwo z położenia (punkt w granicach)."""
        out: dict[str, list[tuple[str, float, float, int | None, str]]] = defaultdict(list)
        for town in towns(rows).values():
            if need_population and town["pop"] is None:
                continue
            lon, lat = (float(v) for v in town["coord"].removeprefix("Point(").removesuffix(")").split())
            point = lonlat(lon, lat)
            ow = next((code for code, _, rings in projected if any(inside(point, ring) for ring in rings)), None)
            if ow:
                x, y = to_box(*point)
                out[town["name"].upper()].append((ow, x, y, town["pop"], town["date"][:4]))
        return out

    def match(by_name, name: str, ows: set[str], town: bool):
        # Miasto: dzielnica w nazwie siedziby („WARSZAWA PRAGA-PÓŁNOC”, „POZNAŃ-WILDA”) — punkt miasta.
        candidates = by_name.get(name) or (next((by_name[part] for part in (name.split(" ")[0], name.split("-")[0]) if part in by_name and part != name), []) if town else [])
        # Miejscowość o tej nazwie w województwie świadczeniodawcy (kilka — największa). Miasto jedyne w kraju — także poza nim;
        # wieś nie: wiele wsi nie ma w Wikidata ludności, więc jedyna wieś z ludnością bywa inną wsią (Ameryka).
        matched = [c for c in candidates if c[0] in ows] or (candidates if town and len(candidates) == 1 else [])
        return max(matched, key=lambda c: c[3] or 0) if matched else None

    seats = seat_cities()
    by_name = places(csv.DictReader(args.source.open(encoding="utf-8")))
    # Punkty wpisane ręcznie mają pierwszeństwo przed drugim zapytaniem (kilka wsi o tej nazwie w województwie).
    by_hand = places(csv.DictReader(EXTRA_PLACES.open(encoding="utf-8")), need_population=False)
    found = {name: match(by_name, name, ows, True) or match(by_hand, name, ows, False) for name, ows in seats.items()}
    # Siedziby bez miasta (głównie wsie): drugie zapytanie, tylko pełna nazwa (bez szukania dzielnicy).
    unmatched = sorted(name for name, hit in found.items() if hit is None and name != "BRAK DANYCH")
    villages = places(settlements(args.settlements, unmatched, args.fetch))
    for name in unmatched:
        found[name] = match(villages, name, seats[name], False)

    cities, missing = [], []
    for name, hit in sorted(found.items()):
        if hit is None:
            missing.append(name)
            continue
        ow, x, y, pop, year = hit
        cities.append([name, ow, round(x, 1), round(y, 1), pop, year])

    payload = {"version": 1, "source": SOURCE_NOTE, "viewBox": [WIDTH, height], "cities": cities}
    size = write_json_gz(args.output, payload)
    print(f"cities-map: {len(cities)} miast, bez dopasowania {len(missing)}, {size / 1024:.1f} KiB")
    if missing:
        print("bez dopasowania (brak w Wikidata, bez ludności albo inna nazwa):", ", ".join(missing[:40]), "…" if len(missing) > 40 else "")


if __name__ == "__main__":
    main()
