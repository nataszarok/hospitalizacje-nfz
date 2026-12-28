#!/usr/bin/env python3
"""Estimate how a provider's hospitalizations split between cities: build-data/hospitals/city-shares.json.

One provider (OW NFZ + NIP) can run wards in several cities of one voivodeship. The NFZ files do not say in which
city a patient was treated, so the map puts the whole provider in one city (scripts/miasta_placowek.csv) and its tooltip
shows this estimate. Only rows with KILKA_MIAST = „tak” are written.

Rule for the city of every provider: the city of its wards in RPWDL (the largest estimated share in the newest year), not the
company seat from the NFZ register. The seat stays when RPWDL has no wards of the provider in the voivodeship or when the
largest city leads by no more than 10 percentage points. The script calculates all providers and prints those that break the
rule or have several cities but are not in the list: check them and add them to miasta_placowek.csv.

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
FACILITIES = ROOT / "public" / "data" / "hospitalizations" / "facilities" / "index.json"
RPWDL = ROOT / "data" / "rpwdl"
# Oddział dzienny ma w rejestrze własny kod, a w umowie z NFZ kod zwykłego oddziału (dzienny oddział okulistyczny → okulistyka).
# Oddziały płucne mają w rejestrze dwa kody na to samo (4270 i 4272), także w jednym szpitalu.
WARD_CODES = {"4670": "4600", "4272": "4270"}
CLOSE = 10  # punkty procentowe
# Placówki sprawdzone ręcznie: miasto zostaje mimo innego wyniku.
CHECKED = {
    "05|7311968084": "ten sam adres, inna nazwa miejscowości (Kolonia Wola Zaradzyńska / Ksawerów)",
    "07|5222595396": "ten sam adres, inna nazwa miejscowości (Nadarzyn / Kajetany)",
    "15|9680665587": "ten sam adres, inna nazwa miejscowości (Godziesze Małe / Wolica)",
    "09|8133714748": "świadczenia z gastroenterologii, a jedyny taki oddział był w Rzeszowie",
}
DISTRICT = re.compile(r"^(WARSZAWA|POZNAŃ|KRAKÓW|ŁÓDŹ|WROCŁAW)[ -].*")
YEARS = [int(year) for year in ALL_YEARS.split(",")]
# Oddział: specjalność (kod resortowy VIII), miasto, łóżka (None = brak liczby), od, do.
Ward = tuple[str, str, "int | None", date, date]


def rows(name: str):
    with (RPWDL / f"{name}.csv").open(encoding="utf-8-sig", newline="") as fh:
        yield from csv.DictReader(fh, delimiter=";")


def day(value: str, default: date) -> date:
    return default if value in ("NULL", "") else date.fromisoformat(value[:10])


def town(name: str) -> str:
    """Miejscowość wielkimi literami, bez dzielnicy („Poznań-Jeżyce” → „POZNAŃ”)."""
    return DISTRICT.sub(r"\1", name.strip().upper())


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
            out[key].append((WARD_CODES.get(code, code), town(row["Miejscowość"]), beds or None,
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
            out[(key, WARD_CODES.get(specialty, specialty))] += value
    return dict(out)


def report(shares: dict[str, dict[str, list]], listed: set[str]) -> None:
    """Placówki spoza listy, które łamią zasadę miasta albo mają kilka miast."""
    for ow, nip, name, city in json.loads(FACILITIES.read_text(encoding="utf-8"))["facilities"]:
        key, by_year = f"{ow}|{nip}", shares.get(f"{ow}|{nip}")
        if not by_year or key in listed or key in CHECKED:
            continue
        latest = by_year[max(by_year)]
        lead = latest[0][1] - dict(map(tuple, latest)).get(town(city), 0)
        if any(len(cities) > 1 for cities in by_year.values()) or (latest[0][0] != town(city) and lead > CLOSE):
            print(f"DO SPRAWDZENIA {key} {name}: na mapie {city}, RPWDL {latest}")


def main() -> None:
    with CITY_OVERRIDES.open(encoding="utf-8", newline="") as fh:
        listed = {f"{row['OW_NFZ']}|{row['NIP']}": row["KILKA_MIAST"] == "tak" for row in csv.DictReader(fh)}
    keys = {f"{ow}|{nip}" for ow, nip, *_ in json.loads(FACILITIES.read_text(encoding="utf-8"))["facilities"]}
    wards = load_wards(keys)
    shares: dict[str, dict[str, list]] = {key: {} for key in sorted(wards)}
    with ProcessPoolExecutor(3) as pool:
        for year, specialties in zip(YEARS, pool.map(year_specialties, YEARS, [set(wards)] * len(YEARS))):
            totals: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
            for (key, specialty), value in specialties.items():
                weights = city_weights(wards[key], specialty, year)
                for city, weight in weights.items():
                    totals[key][city] += value * weight / sum(weights.values())
            for key, cities in sorted(totals.items()):
                shares[key][str(year)] = percents(cities)
    missing = [key for key, many in listed.items() if many and not shares.get(key)]
    if missing:
        raise SystemExit(f"brak oddziałów w RPWDL: {', '.join(missing)}")
    written = {key: by_year for key, by_year in shares.items() if listed.get(key)}
    OUTPUT.write_text(json.dumps({"version": 1, "shares": written}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"city-shares: {len(written)} placówek z oddziałami w kilku miastach")
    report(shares, set(listed))


if __name__ == "__main__":
    main()
