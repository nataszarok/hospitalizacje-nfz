"""Finance report data for /finanse: hospitals of the PSZ network with figures from annual financial statements (RDF KRS).

    python3 scripts/build_finance_report.py

Inputs:
  data/rdf/finanse_rdf.json       statements, one entity per NIP (local RDF pipeline: rdf_build/build_rdf_finance.py, not in the repo)
  data/rdf/szpitale_lista.csv     name, city and legal form of each entity (rdf_build/build_rdf_hospital_list.py)
  scripts/rdf_nazwy.csv           names and cities corrected by hand (rdf_names.name_fixes)
  public/data/psz.json.gz         PSZ network: NIP and level (build_psz.py); the report covers only this network
  build-data/hospitals/index.json hospital cards: the report links a hospital to its card (build_hospital_index.py)
  public/data/hospitalizations/facilities/index.json  city of each provider, the same as on every other map (build_facility_years.py)

City: a statement covers the whole company, so it has one dot. When all providers of the NIP are in one city, it is that city
(with the corrections of scripts/miasta_placowek.csv). A company with hospitals in several cities, or without
hospitalizations, stays in its registered seat (szpitale_lista.csv, rdf_nazwy.csv).

Output: public/data/finance/hospitals.json.gz, version 1 (read by src/lib/financeReport.ts):
  {"version": 1, "fields": [...], "levels": [...], "years": [report years], "latest": "2025",
   "hospitals": [[nip, name, CITY, level index, form, [OW codes with a card], {year: [value per field]}, [estimated years]]]}
Values are whole złoty; null = no item in the statement. City in capitals, as in cities-map.json.gz (the map key).
A report year has statements of at least half of the hospitals; a hospital keeps all its years (its newest year is shown
when the report year is missing).
"""
from __future__ import annotations

import csv
import gzip
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rdf_names import name_fixes, pretty, short_form  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
FINANCE = ROOT / "data" / "rdf" / "finanse_rdf.json"
HOSPITAL_LIST = ROOT / "data" / "rdf" / "szpitale_lista.csv"
PSZ = ROOT / "public" / "data" / "psz.json.gz"
CARDS = ROOT / "build-data" / "hospitals" / "index.json"
FACILITIES = ROOT / "public" / "data" / "hospitalizations" / "facilities" / "index.json"
OUT = ROOT / "public" / "data" / "finance" / "hospitals.json.gz"

# Pola czytane przez raport (kolejność = kolumny w pliku). Dopisz pole tutaj i w FINANCE_FIELDS (src/lib/financeReport.ts).
FIELDS = [
    "przychody_netto", "pozostale_przychody_operacyjne", "przychody_finansowe",
    "koszty_operacyjne", "pozostale_koszty_operacyjne", "koszty_finansowe", "wynik_netto",
    "amortyzacja", "materialy_energia", "uslugi_obce", "podatki_oplaty", "wynagrodzenia", "ubezpieczenia_swiadczenia",
    "pozostale_koszty_rodzajowe", "wartosc_towarow",
    "aktywa", "aktywa_obrotowe", "fundusz_wlasny", "zobowiazania_dlugoterminowe", "zobowiazania_krotkoterminowe",
    "zobowiazania_dostawy_uslugi", "zapasy",
]
REPORT_YEAR_SHARE = 0.5


def build(finance: dict, hospital_list: list[dict], psz: dict, cards: list, fixes: dict[str, dict], facilities: list) -> dict:
    missing = [f for f in FIELDS if f not in finance["fields"]]
    if missing:
        raise SystemExit(f"finanse_rdf.json nie ma pól: {', '.join(missing)}")
    levels = psz["levels"]
    level_of = dict(psz["rows"])
    listed = {row["nip"]: row for row in hospital_list}
    card_regions: dict[str, list[str]] = {}
    for key, _slug, _kind in cards:
        ow, nip = key.split("|")
        card_regions.setdefault(nip, []).append(ow)
    treatment_cities: dict[str, set[str]] = {}
    for _ow, nip, _name, city in facilities:
        treatment_cities.setdefault(nip, set()).add(city)
    hospitals = []
    for entity in finance["entities"]:
        nip = entity["nip"]
        if nip not in level_of or not entity["lata"]:
            continue
        base = listed.get(nip, {})
        fix = fixes.get(entity["krs"], {})
        name = fix.get("nazwa") or pretty(base.get("nazwa") or entity["nazwa"])
        seat = (fix.get("miasto") or base.get("miasto") or "").strip().upper()
        cities = treatment_cities.get(nip, set())
        city = next(iter(cities)) if len(cities) == 1 else seat
        years = {year: [None if row.get(f) is None else round(row[f]) for f in FIELDS] for year, row in sorted(entity["lata"].items())}
        estimated = sorted(year for year, row in entity["lata"].items() if row.get("szacowane"))
        hospitals.append([nip, name, city, level_of[nip], short_form(base.get("forma", "")), sorted(card_regions.get(nip, [])),
                          years, estimated])
    hospitals.sort(key=lambda h: h[1])
    per_year = Counter(year for h in hospitals for year in h[6])
    report_years = sorted(year for year, n in per_year.items() if n >= REPORT_YEAR_SHARE * len(hospitals))
    if not report_years:
        raise SystemExit("Żaden rok nie ma sprawozdań co najmniej połowy szpitali.")
    return {"version": 1, "fields": FIELDS, "levels": levels, "years": report_years, "latest": report_years[-1],
            "hospitals": hospitals}


def main() -> int:
    # Dane RDF są lokalne (data/ w .gitignore): bez nich skrypt zostawia plik z repo, jak przy tabeli dojazdów.
    if not FINANCE.exists() or not HOSPITAL_LIST.exists():
        print(f"Brak lokalnych danych RDF ({FINANCE.relative_to(ROOT)}): zostaje {OUT.relative_to(ROOT)} z repo.")
        return 0 if OUT.exists() else 1
    for path in (PSZ, CARDS, FACILITIES):
        if not path.exists():
            print(f"Brak pliku: {path.relative_to(ROOT)}", file=sys.stderr)
            return 1
    finance = json.loads(FINANCE.read_text(encoding="utf-8"))
    with HOSPITAL_LIST.open(encoding="utf-8", newline="") as handle:
        hospital_list = list(csv.DictReader(handle))
    psz = json.loads(gzip.decompress(PSZ.read_bytes()))
    cards = json.loads(CARDS.read_text(encoding="utf-8"))["pages"]
    facilities = json.loads(FACILITIES.read_text(encoding="utf-8"))["facilities"]
    data = build(finance, hospital_list, psz, cards, name_fixes(), facilities)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    OUT.write_bytes(gzip.compress(payload, mtime=0))
    print(f"{len(data['hospitals'])} szpitali PSZ, lata raportu: {', '.join(data['years'])}, "
          f"{OUT.stat().st_size / 1024:.0f} KiB -> {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
