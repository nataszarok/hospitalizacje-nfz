#!/usr/bin/env python3
"""Estimate how a provider's hospitalizations split between cities: build-data/hospitals/city-shares.json.

One provider (OW NFZ + NIP) can run wards in several cities of one voivodeship. The NFZ files do not say in which
city a patient was treated, so the map puts the whole provider in one city (scripts/miasta_placowek.csv) and its tooltip
shows this estimate. Only rows with KILKA_MIAST = „tak” are calculated.

Method, for each year and ward specialty (4 digits of KOD_PRODUKTU_KONTRAKTOWEGO, e.g. 4100 = kardiologia):
hospitalizations (<5 = 1) are divided in proportion to the beds (or day places) of that specialty in each city, weighted by the part of
the year in which the ward was open (RPWDL, closed wards included). If one of the wards has no bed count, every ward counts
as 1. A year without such a ward in the register takes the nearest year that has one (a provider that took over
wards has them in RPWDL only from the takeover); then the first 3 digits of the code, then any ward.

Run it again after a change of the list or of the register (not a part of `npm run generate:data`):
  python3 scripts/build_city_shares.py

Output: {"version": 1, "shares": {"OW|NIP": {rok: [[MIASTO, %], ...]}}}   # od największego udziału, suma 100
"""
from __future__ import annotations

import csv
import json
import re
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from pathlib import Path

from build_hospitalizations import ALL_YEARS, CITY_OVERRIDES, ROOT, iter_frames, source_path

OUTPUT = ROOT / "build-data" / "hospitals" / "city-shares.json"
RPWDL = ROOT / "data" / "rpwdl"
# Oddział dzienny ma w rejestrze własny kod, a w umowie z NFZ kod zwykłego oddziału (dzienny oddział okulistyczny → okulistyka).
DAY_WARD_CODES = {"4670": "4600"}
YEARS = [int(year) for year in ALL_YEARS.split(",")]
# Oddział: specjalność (kod resortowy VIII), miasto, łóżka (None = brak liczby), od, do.
Ward = tuple[str, str, "int | None", date, date]


def rows(name: str):
    with (RPWDL / f"{name}.csv").open(encoding="utf-8-sig", newline="") as fh:
        yield from csv.DictReader(fh, delimiter=";")


def day(value: str, default: date) -> date:
    return default if value in ("NULL", "") else date.fromisoformat(value[:10])


def load_wards(keys: set[str]) -> dict[str, list[Ward]]:
    nips = {row["ID Księgi"]: re.sub(r"\D", "", row["NIP"]) for row in rows("podmioty")}
    out: dict[str, list[Ward]] = defaultdict(list)
    for row in rows("komorki"):
        teryt, code = row["Teryt"], row["kodResortVIII"][:4]
        if not teryt[:2].isdigit() or not code.startswith("4"):
            continue
        key = f"{int(teryt[:2]) // 2:02d}|{nips.get(row['ID Księgi'])}"
        # Kody 49xx to izba przyjęć, blok operacyjny i inne komórki bez własnych hospitalizacji.
        if key in keys and not code.startswith("49"):
            beds = max(int(row[column]) if row[column].isdigit() else 0 for column in ("Liczba łóżek ogółem", "Liczba miejsc pobytu dziennego"))
            out[key].append((DAY_WARD_CODES.get(code, code), row["Miejscowość"].strip().upper(), beds or None,
                             day(row["Data rozpoczęcia działalności komórki"], date(1990, 1, 1)),
                             day(row["Data zakończenia działalności komórki"], date(2100, 1, 1))))
    return out


def open_part(start: date, end: date, year: int) -> float:
    """Część roku, w której oddział działał (0–1)."""
    return max(0, (min(end, date(year, 12, 31)) - max(start, date(year, 1, 1))).days + 1) / 365


def city_weights(wards: list[Ward], specialty: str, year: int) -> dict[str, float]:
    for digits in (4, 3, 1):
        for near in sorted(YEARS, key=lambda y: (abs(y - year), -y)):
            active = [(city, beds, part) for code, city, beds, start, end in wards
                      if code[:digits] == specialty[:digits] and (part := open_part(start, end, near)) > 0]
            if not active:
                continue
            by_unit = any(beds is None for _, beds, _ in active)
            out: dict[str, float] = defaultdict(float)
            for city, beds, part in active:
                out[city] += (1 if by_unit else beds) * part
            return out
    return {}


def percents(totals: dict[str, float]) -> list[list]:
    """Udziały w całych procentach o sumie 100 (metoda największych reszt), od największego; bez 0%."""
    total = sum(totals.values())
    exact = {city: value / total * 100 for city, value in totals.items()}
    out = {city: int(value) for city, value in exact.items()}
    for city in sorted(exact, key=lambda c: (out[c] - exact[c], c))[:100 - sum(out.values())]:
        out[city] += 1
    return [[city, value] for city, value in sorted(out.items(), key=lambda item: (-item[1], item[0])) if value]


def year_specialties(year: int, keys: set[str]) -> dict[tuple[str, str], float]:
    out: dict[tuple[str, str], float] = defaultdict(float)
    for frame, _ in iter_frames(source_path(ROOT / "data", str(year)), str(year)):
        frame = frame.assign(key=frame["ow"] + "|" + frame["nip"], specialty=frame["scope"].str[3:7])
        frame = frame[frame["key"].isin(keys)]
        for (key, specialty), value in frame.groupby(["key", "specialty"])["h_min"].sum().items():
            out[(key, specialty)] += value
    return dict(out)


def main() -> None:
    with CITY_OVERRIDES.open(encoding="utf-8", newline="") as fh:
        keys = {f"{row['OW_NFZ']}|{row['NIP']}" for row in csv.DictReader(fh) if row["KILKA_MIAST"] == "tak"}
    wards = load_wards(keys)
    shares: dict[str, dict[str, list]] = {key: {} for key in sorted(keys)}
    with ProcessPoolExecutor(3) as pool:
        for year, specialties in zip(YEARS, pool.map(year_specialties, YEARS, [keys] * len(YEARS))):
            totals: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
            for (key, specialty), value in specialties.items():
                weights = city_weights(wards[key], specialty, year)
                if not weights:
                    raise SystemExit(f"{key}: brak oddziałów w RPWDL")
                for city, weight in weights.items():
                    totals[key][city] += value * weight / sum(weights.values())
            for key, cities in sorted(totals.items()):
                shares[key][str(year)] = percents(cities)
    OUTPUT.write_text(json.dumps({"version": 1, "shares": shares}, ensure_ascii=False, indent=1), encoding="utf-8")
    for key, by_year in shares.items():
        print(key, *(f"{year}: " + ", ".join(f"{city} {value}%" for city, value in cities) for year, cities in by_year.items()), sep="\n  ")


if __name__ == "__main__":
    main()
