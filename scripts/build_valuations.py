#!/usr/bin/env python3
"""Build the JGP valuation catalog for the browser: public/data/wyceny_jgp_<rok>.json.gz.

Source: data/wyceny_jgp_<rok>.xlsx, sheet "Katalog grup" (NFZ JGP catalog: points per group).
Only the columns read by the UI are kept; rows are tuples in the order of "fields":
  {"version": 2, "year": "2025", "source": ..., "fields": [...], "rows": [[...], ...]}
Group names are not stored (the UI takes them from the hospitalization data).

Valuation changes since --history-from (default 2017): the xlsx is the catalog from the start of the year, older
and later versions come from the CGM parametrisation of the NFZ "Szpital" catalog (https://jgp.cgmpolska.pl/doc,
public). The CGM list of versions (index.html, section SZP) gives the first month each version is in force; each
version's index page gives the main points (hospitalisation) of every group. Version 56.5 has no points in its index:
they are read from the group subpages (data/wyceny/cgm/56.5/<code>.html). The step where the point value changed
(2017: about 52 zl -> 1 zl, median ratio of points > 10) is not a change and is skipped. The CGM version in force in
January of the catalog year must match the xlsx for every common group.
A group with other main points than in the previous version, or a group new in a version, gets one row:
  "changes": {"fields": ["kod_jgp", "od", "pkt_hospitalizacja", "pkt_przed"], "source": ...,
              "rows": [["A66", "2025-07-01", 4059, 945], ["A05", "2025-07-01", 25096, null], ...]}
"od" is the first day of the first month in force (CGM gives months, not days).
Cache: data/wyceny/cgm/index.html, <version>.html and 56.5/<code>.html (--fetch downloads index pages again).

Usage:
  python3 scripts/build_valuations.py --year 2025 [--history-from 2017] [--fetch]
"""
from __future__ import annotations

import argparse
import html
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

import openpyxl

from build_hospitalizations import ROOT, write_json_gz

SHEET = "Katalog grup"
# Kolumna w arkuszu → pole w pliku (kolejność = kolejność w krotce).
COLUMNS = [
    ("Kod grupy", "kod_jgp"),
    ("Kod produktu", "kod_produktu"),
    ("Wartość punktowa - hospitalizacja", "pkt_hospitalizacja"),
    ("Wartość punktowa - hospitalizacja planowa", "pkt_hospitalizacja_planowa"),
    ('Wartość punktowa - "leczenie jednego dnia"', "pkt_jeden_dzien"),
    ("Liczba dni pobytu finansowana grupą - typ umowy hospitalizacja", "dni_finansowane_grupa"),
    ("Wartość punktowa hospitalizacji dzień przyjęcia = dzień wypisu - typ umowy hospitalizacja/hospitalizacja planowa", "pkt_przyjecie_wypis_ten_sam_dzien"),
    ("Wartość punktowa hospitalizacji 1-dniowej - typ umowy hospitalizacja/hospitalizacja planowa", "pkt_hospitalizacja_1_dniowa"),
    ("Wartość punktowa hospitalizacji 2-dniowej - typ umowy hospitalizacja/hospitalizacja planowa", "pkt_hospitalizacja_2_dniowa"),
    ("Wartość punktowa osobodnia ponad ryczałt finansowany grupą - typ umowy hospitalizacja", "pkt_osobodzien_ponad_ryczalt"),
]


def number(value):
    if value is None or value == "":
        return None
    value = float(value)
    return int(value) if value.is_integer() else value


CGM_BASE = "https://jgp.cgmpolska.pl/doc"
CGM_CACHE = ROOT / "data" / "wyceny" / "cgm"
USER_AGENT = "funduszdanych-build/1.0 (public data)"
MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]
GROUP_LINK = re.compile(r'<a href="\.\./jgp/([^"/]+)\.html"')
NAME_CELL = re.compile(r'class="(?:borderLRB|left)"[^>]*>')
# Pierwsza liczba za kodem grupy to stawka główna (hospitalizacja); „0 pkt.” = grupa bez wyceny punktowej.
POINTS = re.compile(r"^(\d+(?:,\d+)?)")
SUBPAGE_POINTS = re.compile(r"(\d+(?:,\d+)?)\s*\*?\s*pkt\.\s*dla hosp\. zwyk", re.I)
# Zmiana wartości punktu (2017): mediana ilorazu stawek dwóch kolejnych wersji powyżej tej wartości.
SCALE_STEP = 10


def cgm_page(name: str, url: str, refresh: bool) -> str | None:
    """Strona CGM z cache `data/wyceny/cgm/<name>.html`; `None`, gdy strony nie ma (404, plik `<name>.404`)."""
    path, missing = CGM_CACHE / f"{name}.html", CGM_CACHE / f"{name}.404"
    if not refresh:
        if path.exists():
            return path.read_text(encoding="utf-8")
        if missing.exists():
            return None
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        missing.parent.mkdir(parents=True, exist_ok=True)
        missing.write_text("", encoding="utf-8")
        return None
    finally:
        time.sleep(1.5)
    charset = re.search(rb"charset=([\w-]+)", raw[:2000])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(raw.decode(charset.group(1).decode() if charset else "iso-8859-2", "replace"), encoding="utf-8")
    return path.read_text(encoding="utf-8")


def text_of(fragment: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def cgm_versions(page: str) -> list[tuple[str, str]]:
    """Wersje serii „Szpital” (SZP) od najstarszej: (wersja, pierwszy miesiąc obowiązywania „RRRR-MM”)."""
    start = page.find('name="SZP"')
    end = page.find("<a name=", start + 20)
    versions = []
    for row in re.findall(r"<tr>(.*?)</tr>", page[start:end if end > 0 else None], re.S):
        link = re.search(r'href="\./([\d.]+)/jgp/index\.html"', row)
        if not link:
            continue
        cells = re.findall(r"<td([^>]*)>(.*?)</td>", row, re.S)
        year = next((text_of(body).rstrip("r") for _, body in cells if re.fullmatch(r"\d{4}r", text_of(body))), None)
        months = [i + 1 for i, (attrs, _) in enumerate((attrs, body) for attrs, body in cells if text_of(body) in MONTHS)
                  if "notavailable" not in attrs]
        if year and months:
            versions.append((link.group(1), f"{year}-{min(months):02d}"))
    return list(reversed(versions))


def cgm_points(page: str) -> dict[str, int | float]:
    """Stawka główna każdej grupy ze strony indeksu wersji CGM (grupa bez stawki: brak klucza)."""
    points: dict[str, int | float] = {}
    links = list(GROUP_LINK.finditer(page))
    for i, link in enumerate(links):
        segment = page[link.start(): links[i + 1].start() if i + 1 < len(links) else len(page)]
        cell = NAME_CELL.search(segment)
        body = re.sub(r"^\S+\s*(?:ICD\s*(?:9|10)\s*)?", "", text_of(segment[: cell.start()] if cell else segment))
        match = POINTS.match(body)
        value = number(match.group(1).replace(",", ".")) if match else None
        if value:
            points[link.group(1)] = value
    return points


def version_points(version: str, refresh: bool) -> dict[str, int | float]:
    """Stawki wersji: z indeksu, a gdy indeks ich nie ma (56.5) — z podstron grup."""
    page = cgm_page(version, f"{CGM_BASE}/{version}/jgp/index.html", refresh)
    if page is None:
        return {}
    points = cgm_points(page)
    if points:
        return points
    for code in dict.fromkeys(GROUP_LINK.findall(page)):
        sub = cgm_page(f"{version}/{code}", f"{CGM_BASE}/{version}/jgp/{code}.html", False)
        match = SUBPAGE_POINTS.search(text_of(sub)) if sub else None
        if match and (value := number(match.group(1).replace(",", "."))):
            points[code] = value
    return points


def version_groups(version: str) -> set[str]:
    """Grupy wersji: wszystkie linki do grup na stronie indeksu (także grupy bez stawki głównej)."""
    page = cgm_page(version, f"{CGM_BASE}/{version}/jgp/index.html", False)
    return set(GROUP_LINK.findall(page)) if page else set()


def month_before(month: str) -> str:
    year, number_ = map(int, month.split("-"))
    return f"{year - 1}-12" if number_ == 1 else f"{year}-{number_ - 1:02d}"


def group_periods(tables: list[tuple], history_from: str) -> dict[str, list[list]]:
    """Miesiące, w których grupa jest w katalogu: [od, do] („RRRR-MM”, `do` null = do dziś), od stycznia `history_from`.
    Zapisujemy tylko grupy, których nie było przez cały okres (nowe, wycofane, z przerwą)."""
    start_month = f"{history_from}-01"
    spans: dict[str, list[list]] = {}
    for i, (version, start, _) in enumerate(tables):
        end = month_before(tables[i + 1][1]) if i + 1 < len(tables) else None
        if end is not None and end < start_month:
            continue
        begin = max(start, start_month)
        for code in version_groups(version):
            items = spans.setdefault(code, [])
            if items and items[-1][1] is not None and items[-1][1] == month_before(begin):
                items[-1][1] = end
            else:
                items.append([begin, end])
    return {code: items for code, items in sorted(spans.items()) if items != [[start_month, None]]}


def valuation_changes(rows: list[list], year: str, history_from: str, refresh: bool) -> dict:
    """Zmiany stawki głównej od stycznia `history_from` do końca roku katalogu, z wersji CGM."""
    index = cgm_page("index", f"{CGM_BASE}/index.html", refresh)
    if index is None:
        raise SystemExit("Brak listy wersji CGM")
    versions = [(v, start) for v, start in cgm_versions(index) if start <= f"{year}-12"]
    first = next(i for i, (_, start) in enumerate(versions) if start >= f"{history_from}-01")
    versions = versions[max(first - 1, 0):]  # wersja obowiązująca przed okresem jest punktem odniesienia
    tables = [(v, start, version_points(v, refresh)) for v, start in versions]
    tables = [entry for entry in tables if entry[2]]

    # Wersja obowiązująca w styczniu roku katalogu = katalog xlsx (ta sama stawka dla każdej wspólnej grupy).
    current = {row[0]: row[2] for row in rows}
    january = [points for _, start, points in tables if start <= f"{year}-01"][-1]
    mismatch = [code for code, value in january.items() if code in current and current[code] != value]
    if mismatch:
        raise SystemExit(f"CGM ze stycznia {year} różni się od katalogu xlsx: {mismatch[:10]}")

    changes: dict[tuple[str, str], list] = {}
    scale = None
    for (_, _, before), (version, start, after) in zip(tables, tables[1:]):
        ratios = sorted(after[code] / before[code] for code in after.keys() & before.keys())
        if ratios and ratios[len(ratios) // 2] > SCALE_STEP:
            print(f"{version} ({start}): zmiana wartości punktu (mediana {ratios[len(ratios) // 2]:.2f}), krok pominięty")
            # Stawki w starej skali tuż przed zmianą: karta roku zmiany podaje je z dopiskiem o wartości punktu.
            scale = {"od": f"{start}-01", "przed": {code: before[code] for code in sorted(before)}}
            continue
        count = 0
        for code, value in sorted(after.items()):
            if before.get(code) != value:
                # Ten sam miesiąc w dwóch wersjach: zostaje późniejsza (stawka przed zmianą z pierwszej).
                previous = changes.get((code, start), [None, None, None, before.get(code)])[3]
                changes[(code, start)] = [code, f"{start}-01", value, previous]
                count += 1
        print(f"{version} ({start}): {count} grup ze zmianą")
    rows_out = sorted((row for row in changes.values() if row[2] != row[3]), key=lambda row: (row[1], row[0]))
    return {
        "fields": ["kod_jgp", "od", "pkt_hospitalizacja", "pkt_przed"],
        "source": f"{CGM_BASE}/index.html (Szpital, SZP): {tables[0][0]}–{tables[-1][0]}",
        "rows": rows_out,
        "periods": group_periods(tables, history_from),
        "scale": scale,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--year", default="2025")
    parser.add_argument("--data-dir", type=Path, default=ROOT / "data")
    parser.add_argument("--output-dir", type=Path, default=ROOT / "public" / "data")
    parser.add_argument("--history-from", default="2017", help="pierwszy rok zmian wycen (dane hospitalizacji od 2017)")
    parser.add_argument("--fetch", action="store_true", help="pobierz ponownie listę wersji i strony indeksów CGM")
    args = parser.parse_args()

    source = args.data_dir / f"wyceny_jgp_{args.year}.xlsx"
    sheet = openpyxl.load_workbook(source, read_only=True, data_only=True)[SHEET]
    rows_iter = sheet.iter_rows(values_only=True)
    header = [str(cell).strip() if cell is not None else "" for cell in next(rows_iter)]
    try:
        positions = [header.index(column) for column, _ in COLUMNS]
    except ValueError as error:
        raise SystemExit(f"{source.name}: brak kolumny {error}") from error

    rows = []
    for raw in rows_iter:
        code = raw[positions[0]]
        if not code:
            continue
        rows.append([str(code).strip(), str(raw[positions[1]]).strip(), *[number(raw[i]) for i in positions[2:]]])
    codes = [row[0] for row in rows]
    if len(codes) != len(set(codes)):
        raise SystemExit(f"{source.name}: powtórzone kody grup")

    payload = {
        "version": 2,
        "year": args.year,
        "source": f"{source.name} / {SHEET}",
        "fields": [field for _, field in COLUMNS],
        "rows": rows,
    }
    payload["changes"] = valuation_changes(rows, args.year, args.history_from, args.fetch)
    size = write_json_gz(args.output_dir / f"wyceny_jgp_{args.year}.json.gz", payload)
    print(f"wyceny {args.year}: {len(rows)} grup, {size / 1024:.1f} KiB")


if __name__ == "__main__":
    main()
