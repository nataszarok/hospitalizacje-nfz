"""Hospital card, tab "Finanse": annual financial statements (RDF KRS) of hospitals with a card.

    python3 scripts/build_hospital_statement.py          # pilot hospitals only (PILOT_NIPS)
    python3 scripts/build_hospital_statement.py --all    # every hospital with a card and a statement

Inputs:
  data/rdf/finanse_rdf.json       statements, one entity per NIP (local RDF pipeline: build_rdf_finance.py)
  build-data/hospitals/index.json hospital cards (build_hospital_index.py): only NIPs with a card are written

Output: build-data/hospitals/statements.json.gz, version 1 (read at build time by src/lib/hospitalStatement.ts):
  {"version": 1, "fields": [...], "hospitals": {nip: [krs, variant, {year: [value per field]}, [estimated years]]}}
variant: "porownawczy" or "kalkulacyjny" (profit and loss account). Values are whole złoty; null = no item.
Without the local RDF pipeline the script keeps the file from the previous run.
"""
from __future__ import annotations

import argparse
import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FINANCE = ROOT / "data" / "rdf" / "finanse_rdf.json"
CARDS = ROOT / "build-data" / "hospitals" / "index.json"
OUT = ROOT / "build-data" / "hospitals" / "statements.json.gz"

# Pilotaż zakładki: Szpital Wojewódzki w Koszalinie. Po akceptacji wzoru: --all (i usuń pilotaż).
PILOT_NIPS = {"6691044410"}

# Pola czytane przez zakładkę (kolejność = kolumny w pliku). Dopisz pole tutaj i w STATEMENT_FIELDS (src/lib/hospitalStatement.ts).
FIELDS = [
    "przychody_netto", "pozostale_przychody_operacyjne", "przychody_finansowe",
    "koszty_operacyjne", "pozostale_koszty_operacyjne", "koszty_finansowe", "wynik_netto",
    "amortyzacja", "materialy_energia", "uslugi_obce", "podatki_oplaty", "wynagrodzenia", "ubezpieczenia_swiadczenia",
    "pozostale_koszty_rodzajowe", "wartosc_towarow",
    "aktywa", "aktywa_obrotowe", "fundusz_wlasny", "zobowiazania_dlugoterminowe", "zobowiazania_krotkoterminowe",
    "zobowiazania_dostawy_uslugi",
    "srodki_pieniezne", "naleznosci_krotkoterminowe", "rezerwy", "wynik_lat_ubieglych", "rozliczenia_miedzyokresowe",
    "kredyty_pozyczki", "inne_zobowiazania_finansowe", "zobowiazania_publicznoprawne", "zobowiazania_wynagrodzenia",
    "wynik_sprzedazy", "wynik_operacyjny", "odsetki",
]


def build(finance: dict, card_nips: set[str], only: set[str] | None) -> dict:
    missing = [f for f in FIELDS if f not in finance["fields"]]
    if missing:
        raise SystemExit(f"finanse_rdf.json nie ma pól: {', '.join(missing)}")
    hospitals = {}
    for entity in finance["entities"]:
        nip = entity["nip"]
        if nip not in card_nips or (only is not None and nip not in only) or not entity["lata"]:
            continue
        years = {year: [None if row.get(f) is None else round(row[f]) for f in FIELDS] for year, row in sorted(entity["lata"].items())}
        estimated = sorted(year for year, row in entity["lata"].items() if row.get("szacowane"))
        hospitals[nip] = [entity["krs"], entity.get("rzis") or "", years, estimated]
    return {"version": 1, "fields": FIELDS, "hospitals": dict(sorted(hospitals.items()))}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--all", action="store_true", help="wszystkie szpitale z kartą, nie tylko pilotaż")
    args = parser.parse_args()
    if not FINANCE.exists():
        print(f"Brak {FINANCE.relative_to(ROOT)}: zostawiam {OUT.relative_to(ROOT)}.")
        return
    finance = json.loads(FINANCE.read_text(encoding="utf-8"))
    cards = json.loads(CARDS.read_text(encoding="utf-8"))
    card_nips = {key.split("|")[1] for key, _slug, _kind in cards["pages"]}
    data = build(finance, card_nips, None if args.all else PILOT_NIPS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUT, "wt", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{OUT.relative_to(ROOT)}: szpitale: {len(data['hospitals'])}, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
