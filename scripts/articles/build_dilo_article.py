#!/usr/bin/env python3
"""Dane artykułu „Ile kart DiLO wystawia Twoja przychodnia?” (/artykuly/karty-dilo-poz).

Źródło: Centrala NFZ, zestawienie „Dane_DiLO_2025” (skoroszyt XML), stan na 11.12.2026. Arkusze:
  - „Punkt 1”: świadczeniodawcy z umową POZ w roku (nazwa, REGON, miasto);
  - „Punkt 2”: liczba pacjentów na listach aktywnych lekarzy POZ w grudniu;
  - „Punkt 3”: liczba kart DiLO wystawionych w POZ w roku; wartości poniżej 5 to „<5”.
Plik leży w data/dilo/ (poza repo). Bez niego skrypt zostawia plik z repozytorium.

Zapisuje public/data/articles/dilo-poz.json.gz (czyta go build i przeglądarka placówek w artykule):
  - "regions": nazwy oddziałów wojewódzkich NFZ;
  - "rows": krotki [oddział (indeks), kod świadczeniodawcy, nazwa, miasto, pacjenci, karty jawne, wpisy „<5”].
    pacjenci = null: świadczeniodawca jest tylko w arkuszu kart; karty jawne = null: jest tylko w arkuszu list.
Klucz: oddział + kod. Kod powtarza się w „Punkt 3”, gdy placówka zmieniła nazwę w ciągu roku: karty sumujemy.

Użycie: python3 scripts/articles/build_dilo_article.py [--source PLIK.xml]
"""
from __future__ import annotations

import argparse
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_hospitalizations import ROOT, write_json_gz

SOURCE = ROOT / "data" / "dilo" / "Dane_DiLO_2025.xml"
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


def build(sheets: dict[str, list[list[str | None]]]) -> dict:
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
        rows.append([
            regions.index(key[0]), key[1], name, city,
            int(listed[5]) if listed else None,
            card["known"] if card else None, card["masked"] if card else 0,
        ])
    return {"version": 1, "year": YEAR, "asOf": AS_OF, "regions": regions, "rows": rows}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=SOURCE)
    args = parser.parse_args()
    if not args.source.exists():
        print(f"Brak {args.source}: zostaje {OUT.relative_to(ROOT)} z repozytorium.")
        return
    payload = build(read_sheets(args.source))
    size = write_json_gz(OUT, payload)
    print(f"{OUT.relative_to(ROOT)}: {len(payload['rows'])} świadczeniodawców, {size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
