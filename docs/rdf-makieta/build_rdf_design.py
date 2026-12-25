"""Design mockup of the planned pages „Finanse – raport” (/finanse) and the hospital finance card (/finanse/<NIP>).

    python docs/rdf-makieta/build_rdf_design.py      # -> docs/finanse-projekt.html (design only, not part of the app)

Data: data/rdf/finanse_rdf.json (statements), kontrole.json, raport_placowek.csv (rdf_raport.py), szpitale_lista.csv and
build-data/hospitals/index.json (hospital cards, voivodeship from the NFZ branch code). Template: docs/rdf-makieta/projekt.html.
Rules from the user: a hospital card shows its newest year (also when it is older than the newest year in the data);
summaries are counted separately for each year. The report offers only the years that cover at least half of the hospitals.
The report and the cards cover only the PSZ hospital network. A company can run several PSZ facilities (data/PSZ_Polska_<rok>_z_NIP.xlsx:
one row per facility); its statement covers all of them, so coverage is shown both per facility and per entity (NIP).
"""
from __future__ import annotations

import gzip
import json
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_rdf_mock as mock  # noqa: E402  (nazwy, poziomy, uwagi do danych)

ROOT = Path(__file__).resolve().parents[2]
RDF = ROOT / "data" / "rdf"
TEMPLATE = Path(__file__).resolve().parent / "projekt.html"
OUT = ROOT / "docs" / "finanse-projekt.html"
REPORT_YEAR_SHARE = 0.5  # rok w raporcie: co najmniej połowa szpitali ma sprawozdanie
REGIONS = {"01": "dolnośląskie", "02": "kujawsko-pomorskie", "03": "lubelskie", "04": "lubuskie", "05": "łódzkie",
           "06": "małopolskie", "07": "mazowieckie", "08": "opolskie", "09": "podkarpackie", "10": "podlaskie",
           "11": "pomorskie", "12": "śląskie", "13": "świętokrzyskie", "14": "warmińsko-mazurskie", "15": "wielkopolskie",
           "16": "zachodniopomorskie"}
PSZ_FILE = ROOT / "data" / "PSZ_Polska_2026_z_NIP.xlsx"
DROP = ("zrodlo", "z_roku", "skonsolidowane", "w_tysiacach", "jednostka_mala")


def psz_facilities() -> list[list[str]]:
    """Placówki sieci PSZ: [NIP, poziom] dla każdego wiersza wykazu (spółka może mieć kilka placówek)."""
    import openpyxl

    sheet = openpyxl.load_workbook(PSZ_FILE, read_only=True)["PSZ Polska"]
    rows = sheet.iter_rows(values_only=True)
    header = list(next(rows))
    nip, level = header.index("NIP"), header.index("Poziom PSZ")
    return [[str(row[nip]).strip(), row[level]] for row in rows if row[nip]]


def map_layers() -> tuple[dict, dict[str, list[tuple[str, float, float]]]]:
    """Mapa jak w katalogu /szpitale: kontury województw (regions-map) i punkty miast (cities-map, ten sam rzut).
    Zwraca dane mapy do makiety i słownik nazwa miasta (wielkie litery) -> [(OW NFZ, x, y)]."""
    data = ROOT / "public" / "data"
    regions = json.loads(gzip.open(data / "regions-map.json.gz").read())
    cities = json.loads(gzip.open(data / "cities-map.json.gz").read())
    points: dict[str, list[tuple[str, float, float]]] = defaultdict(list)
    for name, ow, x, y, *_rest in cities["cities"]:
        points[name.upper()].append((ow, x, y))
    return {"vb": cities["viewBox"], "r": [[r[1], r[2]] for r in regions["regions"]]}, points


def city_point(city: str, regions: list[str], points: dict) -> list[float] | None:
    """Punkt miasta siedziby szpitala; przy tej samej nazwie w kilku województwach wybiera województwo z kart szpitala."""
    found = points.get(city.upper(), [])
    match = [p for p in found if p[0] in regions] or (found if len(found) == 1 else [])
    return [match[0][1], match[0][2]] if match else None


def main() -> int:
    fin = json.loads((RDF / "finanse_rdf.json").read_text(encoding="utf-8"))
    checks = json.loads((RDF / "kontrole.json").read_text(encoding="utf-8"))
    if checks["bledy"]:
        print("kontrole.json ma błędy: najpierw build_rdf_finance.py bez błędów.", file=sys.stderr)
        return 1
    info, _ = mock.entity_info()
    names = {row["krs"]: row for row in mock.read_csv(mock.NAME_FIXES)}
    report = defaultdict(list)
    for row in mock.read_csv(RDF / "raport_placowek.csv"):
        report[row["krs"]].append(row)
    cards = defaultdict(list)
    for key, slug, _kind in json.loads((ROOT / "build-data" / "hospitals" / "index.json").read_text(encoding="utf-8"))["pages"]:
        cards[key.split("|")[1]].append(slug)
    facilities = psz_facilities()
    psz = {nip for nip, _level in facilities}

    map_data, points = map_layers()
    keys = fin["fields"]
    latest = max(y for e in fin["entities"] for y in e["lata"])
    hospitals = []
    for entity in fin["entities"]:
        if entity["nip"] not in psz:  # raport i karty: tylko sieć PSZ
            continue
        krs, base = entity["krs"], info.get(entity["krs"], {})
        fixed = names.get(krs, {})
        slugs = sorted(cards.get(entity["nip"], []))
        regions = sorted({REGIONS[s.split("-")[1]] for s in slugs})
        notes = mock.auto_notes(entity, checks, latest)
        # Dla czytelnika: braki i niejasności z raportu, których nie ma już w uwagach automatycznych.
        for row in report.get(krs, []):
            if row["typ"] in ("dzialalnosc", "przypisanie", "dane", "v64"):
                notes.append(row["opis"].split(". Znany błąd dokumentu")[0] + (f" ({row['rok']})" if row["rok"] else ""))
            if row["typ"] == "karta" and row["waga"] == "niejasność":
                notes.append(f"Sprawozdanie dotyczy całej spółki, która ma {len(slugs)} karty szpitala w różnych oddziałach NFZ.")
        city = fixed.get("miasto") or base.get("miasto") or ""
        hospitals.append({
            "nip": entity["nip"], "krs": krs,
            "xy": city_point(city, sorted({s.split("-")[1] for s in slugs}), points),
            "n": fixed.get("nazwa") or mock.pretty(base.get("nazwa") or entity["nazwa"]),
            "m": fixed.get("miasto") or (base.get("miasto") or "").title().replace(" Nad ", " nad "),
            "w": ", ".join(regions),
            "p": base.get("poziom_psz") or "poza PSZ",
            "f": mock.short_form(base.get("forma", "")),
            "c": slugs,
            "u": notes,
            "l": {y: [None if row.get(k) is None else round(row[k]) for k in keys] for y, row in entity["lata"].items()},
        })
    hospitals.sort(key=lambda h: h["n"])
    per_year = Counter(y for h in hospitals for y in h["l"])
    report_years = sorted(y for y, n in per_year.items() if n >= REPORT_YEAR_SHARE * len(hospitals))
    # Zakres: liczba podmiotów (NIP) i placówek sieci PSZ według poziomu; "pl": [NIP, poziom] każdej placówki.
    levels = {r["nip"]: r["poziom_psz"] for r in mock.read_csv(RDF / "szpitale_lista.csv")}
    coverage = Counter(levels.get(nip) or level for nip in psz for level in [next(lv for n, lv in facilities if n == nip)])
    data = {"k": keys, "h": hospitals, "lata": report_years, "cel": coverage, "pl": facilities, "stan": date.today().isoformat(),
            "najnowszy": latest, "mapa": map_data}
    html = TEMPLATE.read_text(encoding="utf-8").replace(
        "{{DANE}}", json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
    if "{{" in html:
        print("W szablonie zostały pola {{…}}.", file=sys.stderr)
        return 1
    OUT.write_text(html, encoding="utf-8")
    print(f"{len(hospitals)} podmiotów, lata raportu: {', '.join(report_years)}, {len(html) // 1024} KB -> {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
