#!/usr/bin/env python3
"""Build the JGP valuation history from every version of the CGM "Szpital" parametrisation.

Source: https://jgp.cgmpolska.pl/doc/index.html (section "Szpital", SZP) lists the versions with
publication dates and months in force. For each version the group index page
(/doc/<version>/jgp/index.html) has one table with all JGP groups: main points (hospitalisation),
points per day above the threshold, the threshold in days, the name and (from ~44.5) the product code.
One page per version is enough: no group subpages are read (other valuation variants are out of scope).

Versions 8.5-24.5 are listed but return 404; the oldest working version is 25.5 (in force from XI 2010).
Version 56.5 shows only "* ...pkt." in the index: for such a version the main points are read from every
group subpage ("<n> pkt. dla hosp. zwykłej"), cached in data/wyceny/cgm/<version>/<code>.html (~580 pages).

The point value changed in 2017 (about 52 zl -> 1 zl). Raw points are kept; every version has a
"scale" (1 = old points, 2 = new points). Old points are small integers (e.g. 139), so one global factor
creates false changes of up to ~1% from rounding alone. Every group present in the last old-scale version
and the first new-scale version with points therefore gets its own link factor (new / old): its old
points are chain-linked to the new scale and the scale step is not a change. Groups without both values
use "scaleFactor", the median of the link factors. Real valuation changes made at the same time as the
scale change cannot be separated (version 56.5 has no points in the index).

Cache: data/wyceny/cgm/index.html and data/wyceny/cgm/<version>.html (--fetch downloads again).
Output: public/data/valuations/history.json.gz (format v1):
  {"version": 1, "source": ..., "scaleFactor": f,
   "versions": [[version, published "YYYY-MM-DD", start "YYYY-MM" | null, scale, hasPoints 0/1], ...],
   "groups": [[code, name, product | null], ...],
   "points": [[p | null per version], ...],        # one row per group, same order as "groups"
   "daily": [[...]], "afterDays": [[...]],
   "flags": [[0..7 per version]],                 # 1 = more valuation variants ("...pkt."), 2 = correction coefficient ("*"), 4 = "0 pkt." (no points)
   "scaleLink": [factor | null per group]}        # own link factor at the scale change; null = use scaleFactor

Usage:
  python3 scripts/build_valuation_versions.py [--fetch] [--report]
"""
from __future__ import annotations

import argparse
import html
import re
import statistics
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from build_hospitalizations import ROOT, write_json_gz

BASE_URL = "https://jgp.cgmpolska.pl/doc"
CACHE = ROOT / "data" / "wyceny" / "cgm"
OUTPUT = ROOT / "public" / "data" / "valuations" / "history.json.gz"
USER_AGENT = "funduszdanych-build/1.0 (public data, rate-limited)"
DELAY_SECONDS = 1.5
MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]

GROUP_LINK = re.compile(r'<a href="\.\./jgp/([^"/]+)\.html"')
# Bez spacji: w 25.5–26.5 komórka ma kilka liczb (warianty wyceny), pierwsza to stawka główna.
NUMBER = r"\d+(?:,\d+)?"


def fetch(url: str) -> bytes | None:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            time.sleep(2 ** (attempt + 2))
        except urllib.error.URLError:
            time.sleep(2 ** (attempt + 2))
    raise SystemExit(f"Nie udało się pobrać {url}")


def decode(raw: bytes) -> str:
    head = raw[:2000].decode("ascii", "ignore").lower()
    match = re.search(r"charset=([\w-]+)", head)
    encoding = match.group(1) if match else "iso-8859-2"
    return raw.decode(encoding, "replace")


def cached_page(name: str, url: str, refresh: bool) -> str | None:
    path = CACHE / f"{name}.html"
    missing = CACHE / f"{name}.404"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not refresh:
        if path.exists():
            return path.read_text(encoding="utf-8")
        if missing.exists():
            return None
    raw = fetch(url)
    time.sleep(DELAY_SECONDS)
    if raw is None:
        missing.write_text("", encoding="utf-8")
        return None
    text = decode(raw)
    path.write_text(text, encoding="utf-8")
    return text


def text_of(fragment: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def number(value: str) -> float | int:
    value = float(re.sub(r"\s", "", value).replace(",", "."))
    return int(value) if value.is_integer() else value


def parse_catalog(page: str) -> list[dict]:
    """Versions of the SZP series, newest first: version, published date, first month in force."""
    start = page.find('name="SZP"')
    end = page.find("<a name=", start + 20)
    section = page[start:end if end > 0 else None]
    versions = []
    for row in re.findall(r"<tr>(.*?)</tr>", section, re.S):
        link = re.search(r'href="\./([\d.]+)/jgp/index\.html"', row)
        if not link:
            continue
        cells = re.findall(r"<td([^>]*)>(.*?)</td>", row, re.S)
        published = text_of(cells[0][1]).rstrip("r") if cells else ""
        day = re.fullmatch(r"(\d{2})\.(\d{2})\.(\d{4})", published)
        year = next((text_of(body).rstrip("r") for _, body in cells if re.fullmatch(r"\d{4}r", text_of(body))), None)
        month_cells = [(attrs, text_of(body)) for attrs, body in cells if text_of(body) in MONTHS]
        months = [index + 1 for index, (attrs, _) in enumerate(month_cells) if "notavailable" not in attrs]
        versions.append({
            "version": link.group(1),
            "published": f"{day.group(3)}-{day.group(2)}-{day.group(1)}" if day else None,
            "start": f"{year}-{min(months):02d}" if year and months else None,
        })
    return versions


def parse_index(page: str) -> dict[str, dict]:
    """Groups from one index page (both layouts: 25.5-26.5 plain table, 27.5+ table with "pkt.")."""
    groups: dict[str, dict] = {}
    links = list(GROUP_LINK.finditer(page))
    for position, link in enumerate(links):
        code = link.group(1)
        segment = page[link.start(): links[position + 1].start() if position + 1 < len(links) else len(page)]
        name_cell = re.search(r'class="(?:borderLRB|left)"[^>]*>(.*?)</td>', segment, re.S)
        name_html = name_cell.group(1) if name_cell else ""
        product = re.search(r"5\.51\.01\.\d{7}", name_html)
        name = text_of(re.sub(r'<span class="date">.*?</span>', "", name_html, flags=re.S)).rstrip(" *")
        body = text_of(segment[: name_cell.start()] if name_cell else segment)
        body = re.sub(r"^\S+\s*(?:ICD\s*(?:9|10)(?:\s*/\s*(?:9|10))?\s*)?", "", body)  # kod grupy i plakietka kierunku algorytmu (ICD9, ICD10, ICD9/10)
        points = re.match(rf"({NUMBER})\s*(\*)?\s*(\.\.\.)?", body)
        daily = re.search(rf"\+\s*({NUMBER})\s*za dzie", body)
        after = re.search(r"po\s+(\d+)\s+dni", body)
        flags = 0
        if points and points.group(3):
            flags |= 1
        if points and points.group(2):
            flags |= 2
        value = number(points.group(1)) if points else None
        if value == 0:  # „0 * pkt.”: grupa bez wyceny punktowej w tej wersji (np. N09, N11 w 105.5)
            value, flags = None, flags | 4
        groups[code] = {
            "name": name,
            "product": product.group() if product else None,
            "points": value,
            "daily": number(daily.group(1)) if daily else None,
            "after": int(after.group(1)) if after else None,
            "flags": flags,
        }
    return groups


SUBPAGE_POINTS = re.compile(rf"({NUMBER})\s*\*?\s*pkt\.\s*dla hosp\. zwyk", re.I)


def fill_from_subpages(version: str, table: dict[str, dict], refresh: bool) -> None:
    """Main points from group subpages, for an index page without them."""
    missing = []
    for code, group in table.items():
        page = cached_page(f"{version}/{code}", f"{BASE_URL}/{version}/jgp/{code}.html", refresh)
        match = SUBPAGE_POINTS.search(text_of(page)) if page else None
        if match:
            group["points"] = number(match.group(1))
        else:
            missing.append(code)
    print(f"{version}: stawki z podstron dla {len(table) - len(missing)} grup, bez stawki zwykłej: {len(missing)} "
          f"{missing[:10]}", file=sys.stderr)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--fetch", action="store_true", help="pobierz ponownie listę wersji i strony indeksów")
    parser.add_argument("--report", action="store_true", help="wypisz liczbę grup i zmian w każdej wersji")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()

    catalog_page = cached_page("index", f"{BASE_URL}/index.html", args.fetch)
    if catalog_page is None:
        raise SystemExit("Brak listy wersji CGM")
    catalog = list(reversed(parse_catalog(catalog_page)))  # od najstarszej

    versions, tables = [], []
    for entry in catalog:
        page = cached_page(entry["version"], f"{BASE_URL}/{entry['version']}/jgp/index.html", args.fetch)
        if page is None:
            print(f"{entry['version']}: brak strony (404)", file=sys.stderr)
            continue
        table = parse_index(page)
        if not table:
            raise SystemExit(f"{entry['version']}: nie rozpoznano tabeli grup")
        if all(group["points"] is None for group in table.values()):
            fill_from_subpages(entry["version"], table, args.fetch)
        versions.append(entry)
        tables.append(table)

    # Skala punktu: duży skok mediany ilorazu wobec ostatniej wersji z punktami (2017: ok. 52 zł → 1 zł).
    # Wersja bez stawek głównych w indeksie (56.5: tylko „* ...pkt.”) nie wyznacza skali.
    scale, scale_factor, previous = 1, None, None
    for index, entry in enumerate(versions):
        entry["hasPoints"] = any(group["points"] is not None for group in tables[index].values())
        if not entry["hasPoints"]:
            print(f"{entry['version']}: indeks bez stawek głównych", file=sys.stderr)
        if previous is not None and entry["hasPoints"]:
            ratios = [tables[index][code]["points"] / tables[previous][code]["points"]
                      for code in tables[index].keys() & tables[previous].keys()
                      if tables[index][code]["points"] and tables[previous][code]["points"]]
            ratio = statistics.median(ratios) if ratios else 1
            if ratio > 10:
                if scale_factor is not None:
                    raise SystemExit(f"{entry['version']}: druga zmiana skali punktu")
                scale, scale_factor = 2, ratio
                print(f"Zmiana skali punktu w wersji {entry['version']}: mediana ilorazu {ratio:.3f} "
                      f"({len(ratios)} grup)", file=sys.stderr)
        if entry["hasPoints"]:
            previous = index
        entry["scale"] = scale

    codes = sorted({code for table in tables for code in table})

    # Przelicznik skali dla każdej grupy: ostatnia wersja starej skali i pierwsza nowej, obie ze stawkami.
    with_points = [index for index, entry in enumerate(versions) if entry["hasPoints"]]
    last_old = max((index for index in with_points if versions[index]["scale"] == 1), default=None)
    first_new = min((index for index in with_points if versions[index]["scale"] == 2), default=None)
    links = {}
    if scale_factor is not None:
        for code in codes:
            old = tables[last_old].get(code, {}).get("points")
            new = tables[first_new].get(code, {}).get("points")
            if old and new:
                links[code] = round(new / old, 4)
        scale_factor = statistics.median(links.values())
        # Przelicznik daleko od mediany (ponad 10% i ponad błąd zaokrąglenia starych punktów) to prawdziwa zmiana
        # wyceny w kroku zmiany skali, np. E50 ×125. Taka grupa dostaje medianę: zmiana zostaje widoczna.
        repriced = []
        for code, link in list(links.items()):
            old = tables[last_old][code]["points"]
            if abs(link / scale_factor - 1) > max(0.10, 0.5 / old + 0.005):
                repriced.append(f"{code} {link / scale_factor - 1:+.0%}")
                del links[code]
        print(f"Zmiana wyceny w kroku zmiany skali (przelicznik = mediana): {len(repriced)} grup: {', '.join(repriced)}",
              file=sys.stderr)
    latest = {code: next(table[code] for table in reversed(tables) if code in table) for code in codes}

    def matrix(field: str) -> list[list]:
        return [[table[code][field] if code in table else None for table in tables] for code in codes]

    payload = {
        "version": 1,
        "source": f"{BASE_URL}/index.html (Szpital, SZP)",
        "scaleFactor": round(scale_factor, 4) if scale_factor else None,
        "versions": [[v["version"], v["published"], v["start"], v["scale"], int(v["hasPoints"])] for v in versions],
        "groups": [[code, latest[code]["name"], latest[code]["product"]] for code in codes],
        "points": matrix("points"),
        "daily": matrix("daily"),
        "afterDays": matrix("after"),
        "flags": matrix("flags"),
        "scaleLink": [links.get(code) for code in codes],
    }
    size = write_json_gz(args.output, payload)
    print(f"{args.output.relative_to(ROOT)}: {len(versions)} wersji, {len(codes)} grup, {size / 1024:.0f} KB")
    if links:
        deviations = sorted(abs(link / scale_factor - 1) for link in links.values())
        print(f"Przelicznik skali: mediana {scale_factor:.3f}, własny dla {len(links)} grup; "
              f"odchylenie od mediany ≤ 0,5%: {sum(d <= .005 for d in deviations) / len(deviations):.0%}, "
              f"> 10%: {sum(d > .1 for d in deviations)} grup")

    if args.report:
        for index, entry in enumerate(versions):
            table = tables[index]
            previous = tables[index - 1] if index else {}
            both = table.keys() & previous.keys()
            changed = sum(1 for code in both if table[code]["points"] != previous[code]["points"])
            print(f"{entry['version']:>6} {entry['start'] or '-':>8} grup {len(table):>4} "
                  f"zmian {changed:>4} nowych {len(table.keys() - previous.keys()):>4} "
                  f"usuniętych {len(previous.keys() - table.keys()):>4}")


if __name__ == "__main__":
    main()
