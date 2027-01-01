"""RPWDL records of providers (data/rpwdl_facility_profiles_all.json.gz) with two corrections used by every script:

  - scripts/rpwdl_uzupelnienie.csv: a provider whose establishments were closed in the register before the snapshot. The profile file
    has no active establishment for it (and can hold buildings from another city). The record is built again from the raw register
    (data/rpwdl/*.csv): cells of the listed establishments (ID_ZOZ) active on the day STAN_NA. NOTKA is shown on the hospital card.
    A row without ID_ZOZ only adds the note (the profile is correct, e.g. another operator took the hospital over later).
  - scripts/karty_polaczone.csv: providers shown on one card (merged_cards.py). The record of the card gets the locations of its
    branches; a cell listed under both providers counts once. Records of the branches stay unchanged (comparison of hospitals).

Used by build_rpwdl_summary_profiles.py and build_hospital_structure.py.
"""
from __future__ import annotations

import csv
import gzip
import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Iterable

from merged_cards import merged_cards

SUPPLEMENT = Path(__file__).resolve().parent / "rpwdl_uzupelnienie.csv"
# Oddział szpitalny modelu porównań = komórka tej kategorii; pojemności „specjalne” liczymy z kolumn łóżek.
WARD_CATEGORY = "hospital_4xxx"
SPECIAL_BEDS = {
    "icu": "Liczba łóżek intensywnej terapii",
    "cardiac_intensive_monitoring": "Liczba łóżek intensywnego nadzoru kardiologicznego",
}
ICU_CODES = "426"
STROKE_CODE = "4222"


def record_key(record: dict[str, Any]) -> str:
    return f"{str(record['oz_nfz']).zfill(2)}|{record['nip']}"


def _rows(path: Path) -> Iterable[dict[str, str]]:
    with path.open(encoding="utf-8-sig") as handle:
        for row in csv.DictReader(handle, delimiter=";"):
            yield {key: "" if value in (None, "NULL") else value.strip() for key, value in row.items() if key}


def _active(row: dict[str, str], day: str) -> bool:
    start, end = row["Data rozpoczęcia działalności komórki"], row["Data zakończenia działalności komórki"]
    paused, resumed = row["Początek okresu zawieszenia"], row["Koniec okresu zawieszenia"]
    return start <= day and (not end or end >= day) and not (paused and paused <= day and (not resumed or resumed >= day))


def _capacity(cells: list[dict[str, Any]]) -> dict[str, int]:
    total: Counter[str] = Counter()
    for cell in cells:
        total.update(cell.get("capacity") or {})
    return {name: value for name, value in total.items() if value}


def _location(location: dict[str, Any], cells: list[dict[str, Any]]) -> dict[str, Any]:
    """Lokalizacja z podaną listą komórek: sumy łóżek i kategorii liczone od nowa."""
    return {**location, "cells": cells, "cell_count": len(cells), "capacity": _capacity(cells),
            "category_counts": dict(Counter(str(cell.get("category") or "") for cell in cells))}


def _aggregate(cells: list[dict[str, Any]], locations: list[dict[str, Any]]) -> dict[str, Any]:
    beds: Counter[str] = Counter()
    for cell in cells:
        beds[str(cell.get("category") or "")] += (cell.get("capacity") or {}).get("Liczba łóżek ogółem", 0)
    return {
        "cell_count": len(cells), "capacity": _capacity(cells),
        "category_counts": dict(Counter(str(cell.get("category") or "") for cell in cells)),
        "category_beds": {category: value for category, value in beds.items() if value},
        "cities": sorted({(location.get("primary_address") or {}).get("city") or "" for location in locations} - {""}),
    }


def _facility(locations: list[dict[str, Any]]) -> dict[str, Any]:
    """Część szpitalna rekordu: oddziały według kodu, dziedziny medycyny i łóżka specjalne (pola czytane przez `_build_record`)."""
    cells = [cell for location in locations for cell in location["cells"]]
    wards = [cell for cell in cells if cell["category"] == WARD_CATEGORY]
    raw_types: dict[str, dict[str, Any]] = {}
    fields: dict[str, dict[str, Any]] = {}
    for cell in wards:
        ward = raw_types.setdefault(cell["viii"], {"beds": 0, "names": []})
        ward["beds"] += cell["capacity"].get("Liczba łóżek ogółem", 0)
        if cell["name"] not in ward["names"]:
            ward["names"].append(cell["name"])
        for service in cell["services"]:
            field = fields.setdefault(service["x"], {"x": service["x"], "name": service["field"], "source_viii": []})
            if cell["viii"] not in field["source_viii"]:
                field["source_viii"].append(cell["viii"])
    special: dict[str, dict[str, Any]] = {}
    for name, column in SPECIAL_BEDS.items():
        beds = sum(cell["capacity"].get(column, 0) for cell in cells)
        special[name] = {"present": beds > 0, "beds": beds}
    special["icu"]["present"] |= any(cell["viii"].startswith(ICU_CODES) for cell in cells)
    special["stroke_unit"] = {"present": any(cell["viii"] == STROKE_CODE for cell in cells)}
    main = max(locations, key=lambda location: location["capacity"].get("Liczba łóżek ogółem", 0))
    return {"primary_address": main["primary_address"], "core_capacity": {"raw_types": raw_types}, "special_capabilities": special,
            "hospital_x_codes_core": sorted(fields), "hospital_medical_fields_core": [fields[code] for code in sorted(fields)]}


def _core_aggregate(facilities: list[dict[str, Any]]) -> dict[str, int]:
    types = {code: 0 for facility in facilities for code in (facility.get("core_capacity") or {}).get("raw_types") or {}}
    beds = sum(int(raw.get("beds") or 0) for facility in facilities for raw in ((facility.get("core_capacity") or {}).get("raw_types") or {}).values())
    return {"core_type_count_raw": len(types), "core_beds_total": beds}


def registry_record(base: dict[str, Any], zoz_ids: set[str], day: str, categories: dict[str, str], registry: Path) -> dict[str, Any]:
    """Rekord świadczeniodawcy z surowego rejestru: komórki zakładów `zoz_ids` czynne w dniu `day`. `categories`: kod części VIII → kategoria."""
    rows = [row for row in _rows(registry / "komorki.csv") if row["ID ZOZ"] in zoz_ids and _active(row, day)]
    if not rows:
        raise SystemExit(f"rpwdl_uzupelnienie.csv, {record_key(base)}: brak czynnych komórek zakładów {', '.join(sorted(zoz_ids))} w dniu {day}")
    zoz = {row["ID ZOZ"]: row["Nazwa"] for row in _rows(registry / "zaklady.csv") if row["ID ZOZ"] in zoz_ids}
    units = {row["ID Jednostki"]: row["Nazwa"] for row in _rows(registry / "jednostki.csv") if row["ID ZOZ"] in zoz_ids}
    cell_ids = {row["ID Komórki"] for row in rows}
    services: dict[str, list[dict[str, str]]] = defaultdict(list)
    for row in _rows(registry / "swiadczenia.csv"):
        if row["ID Komórki"] in cell_ids:
            services[row["ID Komórki"]].append({"ix": row["Kod resortowy cz. IX"], "function": row["Funkcja Ochrony Zdrowia"],
                                                "x": row["Kod resortowy cz. X"], "field": row["Dziedzina medyczna"]})
    capacity_columns = [name for name in rows[0] if name.startswith("Liczba ")]
    by_address: dict[tuple[str, ...], list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        code = row["kodResortVIII"]
        by_address[(row["Miejscowość"], row["Ulica"], row["Budynek"])].append({
            "cell_id": row["ID Komórki"], "zoz_id": row["ID ZOZ"], "zoz_name": zoz.get(row["ID ZOZ"]), "unit_id": row["ID Jednostki"],
            "unit_name": units.get(row["ID Jednostki"]), "name": row["Nazwa komórki"], "specialty": row["Specjalność komórki"], "viii": code,
            "category": categories.get(code, "other"), "services": services[row["ID Komórki"]],
            "capacity": {name: int(row[name]) for name in capacity_columns if int(row[name] or 0)},
        })
    locations = [
        _location({"registry_facility_id": f"{record_key(base)}-{i}", "primary_address": {"city": city, "street": street, "building": building}}, cells)
        for i, ((city, street, building), cells) in enumerate(sorted(by_address.items()))
    ]
    facilities = [_facility(locations)]
    return {**base, "facilities": facilities, "registry_facilities": locations, "registry_unassigned_cells": [], "geography_mode": "registry_supplement",
            "registry_aggregate": _aggregate([cell for location in locations for cell in location["cells"]], locations), "aggregate": _core_aggregate(facilities)}


def merge_records(card: dict[str, Any], parts: list[dict[str, Any]]) -> dict[str, Any]:
    """Rekord karty z lokalizacjami jej części. Komórka zapisana u obu świadczeniodawców (ten sam `cell_id`) liczy się raz."""
    seen: set[str] = set()
    locations, unassigned = [], []
    for record in (card, *parts):
        for location in record.get("registry_facilities") or []:
            cells = [cell for cell in location.get("cells") or [] if str(cell["cell_id"]) not in seen]
            seen.update(str(cell["cell_id"]) for cell in cells)
            if cells:
                locations.append(_location(location, cells))
        extra = [cell for cell in record.get("registry_unassigned_cells") or [] if str(cell["cell_id"]) not in seen]
        seen.update(str(cell["cell_id"]) for cell in extra)
        unassigned.extend(extra)
    facilities = [facility for record in (card, *parts) for facility in record.get("facilities") or []]
    cells = [cell for location in locations for cell in location["cells"]] + unassigned
    return {**card, "facilities": facilities, "registry_facilities": locations, "registry_unassigned_cells": unassigned,
            "registry_aggregate": _aggregate(cells, locations), "aggregate": _core_aggregate(facilities)}


def cell_categories(records: list[dict[str, Any]]) -> dict[str, str]:
    """Kod części VIII → najczęstsza kategoria komórek w pliku profili."""
    counts: dict[str, Counter[str]] = defaultdict(Counter)
    for record in records:
        for location in record.get("registry_facilities") or []:
            for cell in location.get("cells") or []:
                counts[str(cell.get("viii") or "")][str(cell.get("category") or "")] += 1
    return {code: counter.most_common(1)[0][0] for code, counter in counts.items()}


def load_source(path: Path) -> dict[str, Any]:
    """Plik profili RPWDL z poprawionymi rekordami. Rekord z `source_city_fallback` bez uzupełnienia przerywa skrypt: ma budynki z innego miasta."""
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as handle:
        source = json.load(handle)
    records = {record_key(record): record for record in source["records"]}
    categories = cell_categories(source["records"])
    with SUPPLEMENT.open(encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            key = row["KLUCZ"].strip()
            if not row["ID_ZOZ"].strip():
                # Sama notka (np. nowy operator szpitala po latach danych): profil rejestru jest poprawny.
                records[key] = {**records[key], "register_note": row["NOTKA"].strip()}
                continue
            fixed = registry_record(records[key], set(row["ID_ZOZ"].split("|")), row["STAN_NA"], categories, path.parent / "rpwdl")
            records[key] = {**fixed, "register_date": row["STAN_NA"], "register_note": row["NOTKA"].strip()}
    wrong = [key for key, record in records.items() if record.get("geography_mode") == "source_city_fallback"]
    if wrong:
        raise SystemExit(f"Profil RPWDL z budynkami z innego miasta: {', '.join(wrong)} — dopisz do scripts/rpwdl_uzupelnienie.csv")
    parts: dict[str, list[str]] = defaultdict(list)
    for part, card in merged_cards().items():
        parts[card].append(part)
    for card, keys in parts.items():
        records[card] = merge_records(records[card], [records[key] for key in keys if key in records])
    return {**source, "records": list(records.values())}
