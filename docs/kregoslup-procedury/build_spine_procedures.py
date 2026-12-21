#!/usr/bin/env python3
"""Procedury ICD-9 grup kręgosłupa we wszystkich wersjach CGM „Szpital” (analiza do makiety, poza aplikacją).

Dla każdej wersji (lista z build_valuation_versions.py) i każdej grupy kręgosłupa czyta stronę grupy
(/doc/<wersja>/jgp/<KOD>.html): wiersze warunków (lista kierunkowa ICD-9, listy wymaganych procedur,
lista rozpoznań, wiek, pakiet onkologiczny). Zawartość list procedur bierze z atrybutu title linku
(stare wersje) albo ze strony listy (/doc/<wersja>/icd9Lists/<LISTA>.html). Cache jak w skrypcie wycen:
data/wyceny/cgm/<wersja>/<KOD>.html i data/wyceny/cgm/<wersja>/icd9Lists/<LISTA>.html.

Wynik: docs/wyceny-kregoslup-dane.js (window.SPINE = {...}).
"""
from __future__ import annotations

import gzip
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import build_valuation_versions as b  # noqa: E402

SPINE = re.compile(r"^(H5\d|H56[CD]|HK\w+|A04|A2[2-7]|PZH08)$")
ROW = re.compile(r'<tr>\s*<td valign="center">ICD-?9</td>(.*?)(?=<tr>\s*<td valign="center">ICD|</table>\s*<br|\Z)', re.S)
TAG = re.compile(r'<a\s[^>]*href="\.\./(icd9Lists|icd10Lists)/([^"]+)\.html"[^>]*>', re.S)


class _Link:
    """Link do listy: rodzaj, nazwa, title (stare wersje: kody listy w title)."""
    def __init__(self, m):
        self.m = m
        title = re.search(r'title="([^"]*)"', m.group(0))
        self.groups_ = (m.group(1), m.group(2), title.group(1) if title else "")
    def group(self, i):
        return self.groups_[i - 1]


class LINK:  # noqa: N801 — zgodność z wywołaniami findall/search
    @staticmethod
    def findall(text):
        return [_Link(m).groups_ for m in TAG.finditer(text)]
    @staticmethod
    def search(text):
        m = TAG.search(text)
        return _Link(m) if m else None
LIST_ROW = re.compile(r"<tr[^>]*>\s*<td[^>]*>\s*(?:<a[^>]*>)?\s*([0-9]{2}\.[0-9A-Za-z]*|[0-9]{2})\s*(?:</a>)?\s*</td>\s*<td[^>]*>\s*(\d+)?\s*</td>\s*<td[^>]*>(.*?)</td>", re.S)
CODE = re.compile(r"^\d{2}(\.\w+)?$")
NEW_ROW = re.compile(r'href="\.\./icd9/([0-9][^"/]*)\.html"[^>]*>[^<]*</a>\s*</td>\s*<td[^>]*>\s*<span class="opis">(.*?)</span>', re.S)


def text_of(fragment: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def parse_group(page: str) -> list[dict]:
    """Wiersze warunków grupy: lista kierunkowa i ograniczenia."""
    start = page.find("Parametry dla grup")
    end = page.find("Rozk", start)
    body = page[start:end if end > 0 else len(page)]
    rows = []
    for match in ROW.finditer(body):
        chunk = match.group(1)
        links = [(kind, name, title) for kind, name, title in LINK.findall(chunk)]
        if not links:
            continue
        direction = links[0]
        restrictions = []
        for cell in re.findall(r'<td align="left"[^>]*>(.*?)</td>', chunk, re.S):
            text = text_of(cell)
            item = LINK.search(cell)
            count = re.search(r"w ilości:\s*(\d+)", text)
            if item and item.group(1) == "icd9Lists" and not text.startswith("ogr. na procedurę kier"):
                restrictions.append({"proc": item.group(2), "count": int(count.group(1)) if count else 1})
            elif item and item.group(1) == "icd10Lists":
                restrictions.append({"icd10": item.group(2)})
            elif text and not text.startswith("ogr. na procedurę kier"):
                restrictions.append({"text": re.sub(r"\s*\d{2}\.\d{4}\.\d{3}\.\d{2}.*", "", text)[:120]})
        rows.append({"dir": direction[1], "dirTitle": direction[2], "restrictions": restrictions,
                     "titles": {name: title for kind, name, title in links if kind == "icd9Lists" and title}})
    return rows


def parse_list(page: str) -> dict[str, str]:
    """Strona listy ICD-9: kod → nazwa."""
    out = {}
    # Układ od 27.5: <a href="../icd9/KOD.html">KOD</a></td><td><span class="opis">nazwa</span>
    for code, name in NEW_ROW.findall(page):
        out[code] = text_of(name)
    if out:
        return out
    for code, _rank, name in LIST_ROW.findall(page):
        if CODE.match(code):
            out[code] = text_of(name)
    if not out:  # układ bez tabeli: „kod ranga nazwa” w tekście
        text = text_of(page[page.find("Kod Ranga Nazwa"):])
        for code, name in re.findall(r"(\d{2}\.\w+)\s+\d+\s+(.*?)(?=\s\d{2}\.\w+\s+\d+\s|$)", text):
            out[code] = name
    return out


# Listy, których strona w CGM zwraca 404 (link z grupy prowadzi do pustego adresu). Skład ze stron procedur
# (/doc/<wersja>/icd9/<KOD>.html, pole „Listy:”), sprawdzony w 102.5 i 105.5. Uwaga: „HK11a” (mała litera)
# to inna lista (stymulator stały, HK11), więc nie zastępujemy nią „HK11A”.
LIST_SUPPLEMENT = {"HK11A": {"03.931": "Wprowadzenie albo wymiana neurostymulatora rdzenia kręgowego - stymulacja czasowa",
                             "04.921": "Wszczepienie/ wymiana stymulatora nerwu obwodowego - stymulacja czasowa"}}


def list_page(version: str, name: str) -> str | None:
    """Strona listy ICD-9. Serwer rozróżnia wielkość liter, dysk macOS nie: nazwa z małą literą ma osobny plik cache."""
    cache = name if name == name.upper() else f"{name}__lc"
    return b.cached_page(f"{version}/icd9Lists/{cache}", f"{b.BASE_URL}/{version}/icd9Lists/{name}.html", False)


def main() -> None:
    history = json.load(gzip.open(ROOT / "public/data/valuations/history.json.gz"))
    versions = history["versions"]
    codes = [g[0] for g in history["groups"]]
    names = {g[0]: g[1] for g in history["groups"]}
    out_versions, rules, lists, proc_names = [], {}, {}, {}
    for j, (version, published, start, _scale, _has) in enumerate(versions):
        present = [c for i, c in enumerate(codes) if SPINE.match(c) and (history["points"][i][j] is not None or history["flags"][i][j])]
        out_versions.append([version, start or published[:7]])
        rules[version], lists[version] = {}, {}
        needed = set()
        for code in present:
            page = b.cached_page(f"{version}/{code}", f"{b.BASE_URL}/{version}/jgp/{code}.html", False)
            if not page:
                print(f"{version} {code}: brak strony grupy", file=sys.stderr)
                continue
            rows = parse_group(page)
            rules[version][code] = [{"dir": r["dir"], "restrictions": r["restrictions"]} for r in rows]
            for r in rows:
                for name, title in r["titles"].items():
                    items = [t for t in title.split() if CODE.match(t)]
                    if items:
                        lists[version][name] = sorted(set(items))
                for name in [r["dir"]] + [x["proc"] for x in r["restrictions"] if "proc" in x]:
                    if name != "Brak" and name not in lists[version]:
                        needed.add(name)
        for name in sorted(needed):
            page = list_page(version, name)
            parsed = parse_list(page or "") or dict(LIST_SUPPLEMENT.get(name, {}) if page is None else {})
            lists[version][name] = sorted(parsed)
            for code, label in parsed.items():
                proc_names[code] = label  # wersje rosnąco: zostaje najnowsza pisownia
            if not parsed:
                print(f"{version} lista {name}: pusta albo brak strony", file=sys.stderr)
        print(f"{version}: {len(present)} grup, {len(lists[version])} list", file=sys.stderr)
    # Nazwy procedur z list ze starych wersji (tylko title z kodami): uzupełnij z jednej strony listy.
    missing = sorted({c for v in lists.values() for codes_ in v.values() for c in codes_} - set(proc_names))
    for version in reversed([v[0] for v in out_versions]):
        if not missing:
            break
        for name, items in lists[version].items():
            if set(items) & set(missing):
                page = list_page(version, name)
                for code, label in parse_list(page or "").items():
                    proc_names.setdefault(code, label)
                missing = [c for c in missing if c not in proc_names]
    group_names = {c: names[c] for c in codes if SPINE.match(c)}
    payload = {"versions": out_versions, "groups": group_names, "rules": rules, "lists": lists,
               "procNames": dict(sorted(proc_names.items())), "missingNames": missing}
    out = ROOT / "docs" / "wyceny-kregoslup-dane.js"
    out.write_text("window.SPINE = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{out}: {out.stat().st_size // 1024} KB, procedur z nazwą {len(proc_names)}, bez nazwy {len(missing)}", file=sys.stderr)


if __name__ == "__main__":
    main()
