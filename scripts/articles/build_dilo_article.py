#!/usr/bin/env python3
"""Dane artykułu „Ile kart DiLO wystawia Twoja przychodnia?” (/artykuly/karty-dilo-poz).

Źródło: Centrala NFZ, zestawienie „Dane_DiLO_2025” (skoroszyt XML), stan na 11.12.2026. Arkusze:
  - „Punkt 1”: świadczeniodawcy z umową POZ w roku (nazwa, REGON, miasto);
  - „Punkt 2”: liczba pacjentów na listach aktywnych lekarzy POZ w grudniu;
  - „Punkt 3”: liczba kart DiLO wystawionych w POZ w roku; wartości poniżej 5 to „<5”.
Powiat siedziby: rejestr RPWDL (data/rpwdl/, po REGON i miejscowości, potem po samej miejscowości w województwie),
na końcu gmina o tej samej nazwie. Nazwy powiatów i gmin: PRG GUGiK (data/maps/gminy/).
Pliki leżą w data/ (poza repo). Bez nich skrypt zostawia plik z repozytorium.

Zapisuje public/data/articles/dilo-poz.json.gz (czyta go build i przeglądarka placówek w artykule):
  - "regions": nazwy oddziałów wojewódzkich NFZ;
  - "counties": nazwy powiatów (bez słowa „powiat”; miasto na prawach powiatu ma nazwę miasta);
  - "rows": krotki [oddział (indeks), kod świadczeniodawcy, nazwa, miasto, pacjenci, karty jawne, wpisy „<5”, powiat (indeks)].
    powiat = null: siedziba poza województwem oddziału (sieci przychodni) albo miejscowość, której nie da się przypisać.
    pacjenci = null: świadczeniodawca jest tylko w arkuszu kart; karty jawne = null: jest tylko w arkuszu list.
Klucz: oddział + kod. Kod powtarza się w „Punkt 3”, gdy placówka zmieniła nazwę w ciągu roku: karty sumujemy.

Użycie: python3 scripts/articles/build_dilo_article.py [--source PLIK.xml]
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_hospitalizations import ROOT, write_json_gz

SOURCE = ROOT / "data" / "dilo" / "Dane_DiLO_2025.xml"
RPWDL = ROOT / "data" / "rpwdl"
COUNTIES = ROOT / "data" / "maps" / "gminy" / "prg-powiaty.geojson"
COMMUNES = ROOT / "data" / "maps" / "gminy" / "prg-gminy.geojson"
OUT = ROOT / "public" / "data" / "articles" / "dilo-poz.json.gz"
YEAR = 2025
AS_OF = "2026-12-11"
NS = "{urn:schemas-microsoft-com:office:spreadsheet}"
MASKED = "<5"


def read_sheets(path: Path) -> dict[str, list[list[str | None]]]:
    """Arkusze skoroszytu XML jako listy wierszy; `ss:Index` oznacza pominięte puste komórki."""
    sheets = {}
    for sheet in ET.parse(path).iter(f"{NS}Worksheet"):
        rows = []
        for row in sheet.iter(f"{NS}Row"):
            cells: list[str | None] = []
            for cell in row.iter(f"{NS}Cell"):
                index = cell.get(f"{NS}Index")
                if index:
                    cells += [None] * (int(index) - 1 - len(cells))
                data = cell.find(f"{NS}Data")
                cells.append(None if data is None else "".join(data.itertext()))
            rows.append(cells)
        sheets[sheet.get(f"{NS}Name")] = rows
    return sheets


def text(value: str | None) -> str:
    return " ".join((value or "").split())


# Kod TERYT województwa = kolejność alfabetyczna × 2.
PROVINCES = ["Dolnośląskie", "Kujawsko-pomorskie", "Lubelskie", "Lubuskie", "Łódzkie", "Małopolskie", "Mazowieckie", "Opolskie",
             "Podkarpackie", "Podlaskie", "Pomorskie", "Śląskie", "Świętokrzyskie", "Warmińsko-mazurskie", "Wielkopolskie", "Zachodniopomorskie"]
TERYT = {name: f"{2 * i:02d}" for i, name in enumerate(PROVINCES, 1)}
# Miejscowość bez REGON w rejestrze dostaje powiat, gdy wskazuje na niego co najmniej tyle wpisów RPWDL (reszta to pomyłki rejestru).
TOWN_SHARE = 0.9
# „WROCŁAW-KRZYKI”, „WARSZAWA OCHOTA”: szukamy miasta. Dzielnice Warszawy bywają też bez nazwy miasta.
DISTRICT = re.compile(r"^(WARSZAWA|KRAKÓW|ŁÓDŹ|WROCŁAW|POZNAŃ) .+$")
WARSAW_DISTRICTS = {"MOKOTÓW", "PRAGA POŁUDNIE", "PRAGA PÓŁNOC", "ŚRÓDMIEŚCIE", "OCHOTA", "WOLA", "ŻOLIBORZ", "BIELANY", "BEMOWO", "URSYNÓW", "TARGÓWEK"}


def place(value: str | None) -> str:
    return DISTRICT.sub(r"\1", " ".join((value or "").replace("-", " ").upper().split()))


class CountyFinder:
    """Powiat (4 cyfry TERYT) siedziby świadczeniodawcy na podstawie rejestru RPWDL."""

    def __init__(self) -> None:
        self.by_regon: dict[str, set[tuple[str, str]]] = defaultdict(set)
        self.by_town: dict[tuple[str, str], Counter] = defaultdict(Counter)
        for file, column in (("podmioty", "REGON"), ("zaklady", "Regon"), ("jednostki", "Regon")):
            with open(RPWDL / f"{file}.csv", encoding="utf-8-sig", newline="") as handle:
                for row in csv.DictReader(handle, delimiter=";"):
                    teryt, town = row["Teryt"], place(row["Miejscowość"])
                    if re.match(r"\d{6}", teryt):
                        self.by_regon[row[column][:9]].add((town, teryt[:4]))
                        self.by_town[teryt[:2], town][teryt[:4]] += 1

        self.by_commune: dict[tuple[str, str], set[str]] = defaultdict(set)
        for feature in json.loads(COMMUNES.read_text())["features"]:
            code = feature["properties"]["kod"]
            self.by_commune[code[:2], place(feature["properties"]["nazwa"])].add(code[:4])

    def find(self, region: str, regon: str | None, town: str) -> str | None:
        province, town = TERYT[region], place(town)
        if region == "Mazowieckie" and town in WARSAW_DISTRICTS:
            town = "WARSZAWA"
        sites = [site for site in self.by_regon[(regon or "").zfill(9)] if site[1][:2] == province]
        for counties in ({code for name, code in sites if name == town}, {code for _, code in sites} if not self.by_town[province, town] else set()):
            if len(counties) == 1:
                return counties.pop()
        votes = self.by_town[province, town]
        if votes:
            code, count = votes.most_common(1)[0]
            if count >= TOWN_SHARE * sum(votes.values()):
                return code
        communes = self.by_commune[province, town]
        return next(iter(communes)) if len(communes) == 1 else None


def build(sheets: dict[str, list[list[str | None]]]) -> dict:
    finder = CountyFinder()
    names = {f["properties"]["kod"]: f["properties"]["nazwa"].removeprefix("powiat ") for f in json.loads(COUNTIES.read_text())["features"]}
    found: list[str | None] = []
    contracts = {(r[0], r[1]): r for r in sheets["Punkt 1"][1:]}
    lists = {}
    for row in sheets["Punkt 2"][1:]:
        key = (row[0], row[1])
        if key in lists:
            raise SystemExit(f"Powtórzony kod w arkuszu list: {key}")
        lists[key] = row
    cards: dict[tuple, dict] = {}
    for region, code, name, value in sheets["Punkt 3"][1:]:
        entry = cards.setdefault((region, code), {"name": name, "known": 0, "masked": 0})
        if value == MASKED:
            entry["masked"] += 1
        else:
            entry["known"] += int(value)
    regions = sorted({key[0] for key in lists | cards})
    rows = []
    for key in sorted(lists | cards):
        listed, card, contract = lists.get(key), cards.get(key), contracts.get(key)
        name = text(listed[2] if listed else None) or text(contract[2] if contract else None) or text(card["name"] if card else None)
        city = text(listed[4] if listed else None) or text(contract[4] if contract else None)
        found.append(finder.find(key[0], (listed or contract or [None] * 4)[3], city))
        if found[-1] is None:
            print(f"Bez powiatu: {key[0]} {key[1]} {city} ({name})")
        rows.append([
            regions.index(key[0]), key[1], name, city,
            int(listed[5]) if listed else None,
            card["known"] if card else None, card["masked"] if card else 0,
        ])
    counties = sorted({code for code in found if code})
    for row, code in zip(rows, found):
        row.append(counties.index(code) if code else None)
    return {"version": 2, "year": YEAR, "asOf": AS_OF, "regions": regions, "counties": [names[code] for code in counties], "rows": rows}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=SOURCE)
    args = parser.parse_args()
    missing = [path for path in (args.source, RPWDL / "podmioty.csv", COUNTIES) if not path.exists()]
    if missing:
        print(f"Brak {missing[0]}: zostaje {OUT.relative_to(ROOT)} z repozytorium.")
        return
    payload = build(read_sheets(args.source))
    size = write_json_gz(OUT, payload)
    print(f"{OUT.relative_to(ROOT)}: {len(payload['rows'])} świadczeniodawców, {size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
