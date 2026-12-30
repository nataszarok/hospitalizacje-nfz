#!/usr/bin/env python3
"""Build the hospital network list (PSZ) for the browser: public/data/psz.json.gz.

Source: data/PSZ_Polska_<rok>_z_NIP.xlsx, sheet "PSZ Polska" (NFZ lists of the hospital network,
"system podstawowego szpitalnego zabezpieczenia", with the NIP of each provider).
Levels are given per voivodeship: a company with hospitals in several NFZ branches has its own level in each ("regional").
"rows" has one row per NIP for data of the whole company (finance report). Several facilities: the first level in LEVELS order.
Levels the sheet has wrong are corrected in scripts/psz_poziomy_uzupelnienie.csv.
  {"version": 2, "listDate": "2026-07-22", "levels": [...], "rows": [["6151794076", 0], ...], "regional": [["01|6151794076", 0], ...]}

Usage:
  python3 scripts/build_psz.py
"""
from __future__ import annotations

import argparse
import csv
import re
from pathlib import Path

import openpyxl

from build_hospitalizations import ROOT, write_json_gz

FIXES = ROOT / "scripts" / "psz_poziomy_uzupelnienie.csv"
OW_BY_REGION = {name: f"{i:02d}" for i, name in enumerate((
    "dolnośląskie", "kujawsko-pomorskie", "lubelskie", "lubuskie", "łódzkie", "małopolskie", "mazowieckie", "opolskie",
    "podkarpackie", "podlaskie", "pomorskie", "śląskie", "świętokrzyskie", "warmińsko-mazurskie", "wielkopolskie", "zachodniopomorskie"), 1)}
SHEET = "PSZ Polska"
LEVELS = ["I stopnia", "II stopnia", "III stopnia", "onkologiczny / pulmonologiczny", "pediatryczny", "ogólnopolski"]


def iso_date(value) -> str | None:
    """Data wykazu jako RRRR-MM-DD (arkusz ma daty w formatach RRRR-MM-DD i DD.MM.RRRR)."""
    text = str(value or "").strip()[:10]
    if match := re.fullmatch(r"(\d{2})\.(\d{2})\.(\d{4})", text):
        return f"{match[3]}-{match[2]}-{match[1]}"
    return text if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text) else None


def level_fixes() -> dict[str, int]:
    """Levels read wrongly from the NFZ lists (missed table headings), by "OW|NIP": scripts/psz_poziomy_uzupelnienie.csv."""
    with FIXES.open(encoding="utf-8") as handle:
        return {f"{row['OW_NFZ'].zfill(2)}|{row['NIP']}": LEVELS.index(row["POZIOM"]) for row in csv.DictReader(handle)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", type=Path, default=ROOT / "data" / "PSZ_Polska_2026_z_NIP.xlsx")
    parser.add_argument("--output", type=Path, default=ROOT / "public" / "data" / "psz.json.gz")
    args = parser.parse_args()

    sheet = openpyxl.load_workbook(args.input, read_only=True)[SHEET]
    rows = sheet.iter_rows(values_only=True)
    header = list(next(rows))
    nip_col, level_col, date_col = header.index("NIP"), header.index("Poziom PSZ"), header.index("Data wykazu")
    region_col = header.index("Województwo")
    regional: dict[str, int] = {}
    dates: set[str] = set()
    for row in rows:
        nip = re.sub(r"\D", "", str(row[nip_col] or ""))
        level = str(row[level_col] or "").strip()
        if len(nip) != 10 or level not in LEVELS:
            raise SystemExit(f"Invalid PSZ row: NIP={row[nip_col]!r}, level={row[level_col]!r}")
        key = f"{OW_BY_REGION[str(row[region_col]).strip()]}|{nip}"
        regional[key] = min(regional.get(key, len(LEVELS)), LEVELS.index(level))
        if date := iso_date(row[date_col]):
            dates.add(date)
    regional.update(level_fixes())
    levels: dict[str, int] = {}
    for key, level in regional.items():
        nip = key.split("|")[1]
        levels[nip] = min(levels.get(nip, len(LEVELS)), level)
    payload = {"version": 2, "listDate": max(dates) if dates else None, "levels": LEVELS, "rows": sorted([nip, level] for nip, level in levels.items()),
               "regional": sorted([key, level] for key, level in regional.items())}
    write_json_gz(args.output, payload)
    print(f"PSZ: {len(levels)} providers (NIP) -> {args.output}")


if __name__ == "__main__":
    main()
