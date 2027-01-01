"""RPWDL records for the app: data/rpwdl_profiles.json.gz (build_rpwdl_profiles.py) with providers shown on one card joined.

scripts/karty_polaczone.csv (merged_cards.py): the record of the card gets the locations of its branches; a cell listed under
both providers counts once. Records of the branches stay unchanged (comparison of hospitals).

Used by build_rpwdl_summary_profiles.py and build_hospital_structure.py.
"""
from __future__ import annotations

import gzip
import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from merged_cards import merged_cards

SOURCE = Path(__file__).resolve().parents[1] / "data" / "rpwdl_profiles.json.gz"


def record_key(record: dict[str, Any]) -> str:
    return f"{str(record['oz_nfz']).zfill(2)}|{record['nip']}"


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


def _core_aggregate(facilities: list[dict[str, Any]]) -> dict[str, int]:
    types = {code: 0 for facility in facilities for code in (facility.get("core_capacity") or {}).get("raw_types") or {}}
    beds = sum(int(raw.get("beds") or 0) for facility in facilities for raw in ((facility.get("core_capacity") or {}).get("raw_types") or {}).values())
    return {"core_type_count_raw": len(types), "core_beds_total": beds}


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


def load_source(path: Path = SOURCE) -> dict[str, Any]:
    """Profile RPWDL, w których karta łącząca kilku świadczeniodawców ma lokalizacje wszystkich części."""
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        source = json.load(handle)
    records = {record_key(record): record for record in source["records"]}
    parts: dict[str, list[str]] = defaultdict(list)
    for part, card in merged_cards().items():
        parts[card].append(part)
    for card, keys in parts.items():
        records[card] = merge_records(records[card], [records[key] for key in keys if key in records])
    return {**source, "records": list(records.values())}
