#!/usr/bin/env python3
"""Find pairs of JGP groups between which hospitals moved patients (sudden rise in one group, drop in another).

Writes build-data/jgp/shifts.json.gz (read only by the Next build: tooltips of the valuation markers on /jgp/[kod]):
  fields  ["od", "wzrost", "spadek", "przeniesione", "szpitale", "warunki"]
  rows    month of the change ("YYYY-MM-01"), group that rose, group that fell, hospitalizations moved
          in the 6 months after the change (sum over hospitals of min(rise, drop)), number of hospitals
          with both movements (at least 10 hospitalizations each), groups of the pair whose grouping
          conditions changed in the CGM catalog version that starts in that month ("warunki", [] = none)

Only pairs confirmed in the same hospitals are kept ("certain" pairs, no matching on timing alone):
  1. Level change of a monthly series at month i = the weaker of two comparisons with the same sign:
     6 months from i versus the 6 months before i, and versus the same 6 months a year earlier
     (the second one removes seasonal waves, e.g. viral infections in winter). Different signs = 0.
  2. Rise: national change >= 300 hospitalizations and >= 50% of the 6 months before.
     Drop: national change <= -300 and at least 40% of the 6 months before.
  3. Rise and drop in the same month; at least 3 hospitals with a rise in one group and a drop in the
     other (>= 10 each); the moved hospitalizations cover at least half of the national rise and half
     of the national drop.
  4. Consecutive months of one pair = one event (the month with the most moved hospitalizations),
     moved to the month of a valuation change of either group if it is at most 2 months away.

Conditions ("warunki"): the "Parametry dla grupy JGP" table of the group page in the CGM grouper documentation
(jgp.cgmpolska.pl, cache data/wyceny/cgm/<version>/<KOD>.html, shared with build_valuations.py), in the version in force
in the month of the change versus the month before. Only groups present in both versions; a new or withdrawn group is
already visible from the valuation changes. The page shows the condition rows (diagnoses, procedure lists, age, counts);
a change inside a referenced list (e.g. ICD-9 codes of list N25) without a change of the table is not detected.

Input: build-data/jgp/<KOD>.json.gz (build_jgp_pages.py) and the valuation changes from
public/data/wyceny_jgp_2025.json.gz (build_valuations.py). Run after both:
  python3 scripts/build_jgp_shifts.py
"""
from __future__ import annotations

import collections
import gzip
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_valuations as cgm  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
JGP_DIR = ROOT / "build-data" / "jgp"
VALUATIONS = ROOT / "public" / "data" / "wyceny_jgp_2025.json.gz"
OUTPUT = JGP_DIR / "shifts.json.gz"

WINDOW = 6
MIN_CHANGE = 300
RISE_SHARE = 0.5
DROP_SHARE = 0.4
MIN_HOSPITALS = 3
MIN_HOSPITAL_CHANGE = 10
COVER_SHARE = 0.5
SNAP_MONTHS = 2


def load_series() -> tuple[str, int, dict[str, dict[str, list[float]]]]:
    index = json.loads((JGP_DIR / "index.json").read_text(encoding="utf-8"))
    first_year = int(index["years"][0])
    months = len(index["years"]) * 12
    series: dict[str, dict[str, list[float]]] = {}
    for code in index["groups"]:
        with gzip.open(JGP_DIR / f"{code}.json.gz", "rt", encoding="utf-8") as handle:
            data = json.load(handle)
        rows = data["rows"]
        offset = (int(data["years"][0]) - first_year) * 12
        per_provider: dict[str, list[float]] = collections.defaultdict(lambda: [0.0] * months)
        for provider, month, count in zip(rows["provider"], rows["month"], rows["hospitalizations"]):
            at = offset + month
            if 0 <= at < months:
                per_provider[data["providers"][provider]][at] += count
        series[code] = dict(per_provider)
    return str(first_year), months, series


def window(values: list[float], at: int, start: int, end: int) -> float:
    return sum(values[max(0, at + start):max(0, at + end)])


def level_change(values: list[float], at: int) -> float:
    after = window(values, at, 0, WINDOW)
    against_before = after - window(values, at, -WINDOW, 0)
    against_year = after - window(values, at - 12, 0, WINDOW)
    if against_before > 0 and against_year > 0:
        return min(against_before, against_year)
    if against_before < 0 and against_year < 0:
        return max(against_before, against_year)
    return 0.0


def valuation_months() -> dict[str, set[int]]:
    with gzip.open(VALUATIONS, "rt", encoding="utf-8") as handle:
        changes = json.load(handle).get("changes", {"rows": []})["rows"]
    months: dict[str, set[int]] = collections.defaultdict(set)
    for code, start, *_ in changes:
        year, month = map(int, start[:7].split("-"))
        months[code].add(year * 12 + month - 1)
    return months


def find_shifts() -> list[list]:
    first_year, months, series = load_series()
    base = int(first_year) * 12
    national = {code: [sum(values[t] for values in providers.values()) for t in range(months)] for code, providers in series.items()}
    found = []
    # Pełne okno po zmianie i rok wcześniej w danych.
    for at in range(12, months - WINDOW + 1):
        rises, drops = [], []
        for code, values in national.items():
            change = level_change(values, at)
            before = window(values, at, -WINDOW, 0)
            if change >= MIN_CHANGE and change >= RISE_SHARE * max(before, 1):
                rises.append((code, change))
            if change <= -MIN_CHANGE and -change >= DROP_SHARE * before:
                drops.append((code, change))
        for up, rise in rises:
            for down, drop in drops:
                moved, hospitals = 0.0, 0
                for provider in series[up].keys() & series[down].keys():
                    gain = level_change(series[up][provider], at)
                    loss = level_change(series[down][provider], at)
                    if gain > 0 and loss < 0:
                        moved += min(gain, -loss)
                        hospitals += min(gain, -loss) >= MIN_HOSPITAL_CHANGE
                if hospitals >= MIN_HOSPITALS and moved >= COVER_SHARE * rise and moved >= COVER_SHARE * -drop:
                    found.append((base + at, up, down, moved, hospitals))
    return found


def to_events(found: list[tuple]) -> list[list]:
    valuations = valuation_months()
    by_pair: dict[tuple[str, str], list[tuple]] = collections.defaultdict(list)
    for item in found:
        by_pair[(item[1], item[2])].append(item)
    events: dict[tuple[int, str, str], tuple] = {}
    for (up, down), items in by_pair.items():
        items.sort()
        runs = [[items[0]]]
        for item in items[1:]:
            if item[0] - runs[-1][-1][0] <= 1:
                runs[-1].append(item)
            else:
                runs.append([item])
        for run in runs:
            month, _, _, moved, hospitals = max(run, key=lambda item: item[3])
            near = sorted(valuations[up] | valuations[down], key=lambda candidate: abs(candidate - month))
            if near and abs(near[0] - month) <= SNAP_MONTHS:
                month = near[0]
            key = (month, up, down)
            if key not in events or events[key][3] < moved:
                events[key] = (month, up, down, moved, hospitals)
    rows = [[f"{month // 12}-{month % 12 + 1:02d}-01", up, down, round(moved), hospitals] for month, up, down, moved, hospitals in events.values()]
    return sorted(rows, key=lambda row: (row[0], -row[3]))


def group_conditions(version: str, code: str) -> str | None:
    """Tabela warunków grupy w wersji CGM jako tekst (bez stawek i wykresów); `None` — grupy nie ma w tej wersji."""
    page = cgm.cgm_page(f"{version}/{code}", f"{cgm.CGM_BASE}/{version}/jgp/{code}.html", False)
    if page is None:
        return None
    text = cgm.text_of(re.sub(r"<(script|style)\b.*?</\1>", " ", page, flags=re.S))
    start = text.find("Parametry dla grupy JGP")
    if start < 0:
        return None
    end = text.find("Rozkład realnego czasu", start)
    return text[start:end if end > 0 else None]


def version_at(versions: list[tuple[str, str]], month: str) -> str | None:
    """Wersja CGM obowiązująca w miesiącu „RRRR-MM” (ostatnia, która zaczęła obowiązywać najpóźniej w tym miesiącu)."""
    current = None
    for version, start in versions:
        if start <= month:
            current = version
    return current


def changed_conditions(rows: list[list]) -> None:
    """Dopisuje do każdej pary grupy, których warunki zmieniła wersja katalogu zaczynająca obowiązywać w miesiącu zmiany."""
    index = cgm.cgm_page("index", f"{cgm.CGM_BASE}/index.html", False)
    versions = cgm.cgm_versions(index) if index else []
    for row in rows:
        month = row[0][:7]
        after, before = version_at(versions, month), version_at(versions, cgm.month_before(month))
        changed = []
        if after and before and after != before:
            for code in (row[1], row[2]):
                old, new = group_conditions(before, code), group_conditions(after, code)
                if old is not None and new is not None and old != new:
                    changed.append(code)
        row.append(changed)


def main() -> None:
    rows = to_events(find_shifts())
    changed_conditions(rows)
    payload = {"version": 1, "fields": ["od", "wzrost", "spadek", "przeniesione", "szpitale", "warunki"], "rows": rows}
    with gzip.open(OUTPUT, "wt", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    redefined = sum(1 for row in rows if row[-1])
    print(f"{len(rows)} group shifts confirmed in hospitals ({redefined} with changed conditions) -> {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
