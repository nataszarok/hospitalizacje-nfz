#!/usr/bin/env python3
"""Dane artykułu „Nowe kontrole NFZ” (/artykuly/<slug>): kontrole dodane w nowym wydaniu rejestru wyników kontroli NFZ.

Źródło: NFZ, „Szczegółowe informacje o wynikach kontroli przeprowadzonych przez Departament Kontroli” (BIP NFZ),
arkusz „Układ z zarządzenia 122-2022-DK”. Skrypt porównuje dwa kolejne wydania pliku po numerze postępowania kontrolnego.

Zapisuje build-data/articles/<OUT_NAME>.json.gz (czyta tylko build, nie trafia do dist/):
  - "editions": liczba kontroli w starym i nowym wydaniu, suma skutków finansowych w nowym (zł);
  - "controls": kolumny + wiersze (krotki) kontroli z nowego wydania, których nie ma w starym:
    numer, nazwa, miejscowość, REGON, wydział kontroli, początek, koniec, ocena, temat, nieprawidłowości, kwota (zł),
    wcześniejsze kontrole tego samego REGON (liczba, suma zł, data ostatniej);
  - "groups": dla każdej grupy podobnych kontroli (wzorzec w GROUP_PATTERNS) wcześniejsze kontrole w rejestrze
    o pasującym temacie lub zakresie: liczba, suma zł, liczba ocen negatywnych.
Kontrole osób uprawnionych do wystawiania recept (bez REGON) zapisujemy bez imienia i nazwiska (nazwa = null).

Grupy, krótkie nazwy, powody i podsumowania są w src/components/articles/controlUpdate.ts (tekst redakcyjny).
Bez plików źródłowych skrypt zostawia plik z repozytorium.

Użycie:
  python3 scripts/articles/build_control_update.py [--old PLIK_8.xlsx] [--new PLIK_9.xlsx]
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import pandas as pd

# Skrypty artykułów są w scripts/articles/; wspólne moduły danych w scripts/.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_hospitalizations import ROOT, write_json_gz

SOURCE_DIR = ROOT.parent / "kontrole_nfz_dane"
OLD = SOURCE_DIR / "szczegolowe_informacje_o_wynikach_kontroli_8.xlsx"
NEW = SOURCE_DIR / "szczegolowe_informacje_o_wynikach_kontroli_9.xlsx"
OUT_NAME = "kontrole-nfz-2026-12"
OUT = ROOT / "build-data" / "articles" / f"{OUT_NAME}.json.gz"
SHEET = "Układ z zarządzenia 122-2022-DK"
HEADER_ROW = 3

C_NUM = "Numer postępowania kontrolnego"
C_NAME = "Nazwa podmiotu kontrolowanego"
C_ADDRESS = "Adres podmiotu kontrolowanego"
C_REGON = "REGON podmiotu kontrolowanego"
C_UNIT = "Jednostka organizacyjna NFZ przeprowadzająca kontrolę"
C_START = "Data rozpoczęcia kontroli"
C_END = "Data zakończenia kontroli"
C_GRADE = "Ocena ogólna"
C_TOPIC = "Temat kontroli"
C_SCOPE = "Zakres przedmiotowy kontroli"
C_FINDINGS = "Stwierdzone nieprawidłowości"
C_AMOUNT = "Skutki finansowe kontroli"

# Wcześniejsze podobne kontrole: wzorzec w temacie i zakresie przedmiotowym (dopasowanie przybliżone, opis w artykule).
GROUP_PATTERNS = {
    "pobyty": r"odrębnych pobytów",
    "psz": r"podstawowego szpitalnego zabezpieczenia.*(?:grup[a-y]* JGP|grupie JGP|oddziale ratunkowym)",
    "zasoby": r"(?:personelu udzielającego świadczeń|wymogów i wyposażenia)",
    "zabiegi": r"Z107|Z108|83\.039|49\.29",
    "neuro": r"ambulatoryjna opieka specjalistyczna.{0,80}neurologii",
    "aos": r"endokrynologii|alergologii|cytologiczn",
    "glp1": r"Dulaglut|Semaglut|Ozempic",
    "opioidy": r"Oxycod|środki odurzające",
    "receptura": r"leki recepturowe|leków recepturowych",
    "silnie": r"bardzo silnie działające",
    "personel_apt": r"dwóch różnych|ewidencji (?:personelu|zatrudnionych)",
}

CONTROL_COLUMNS = ["id", "name", "city", "regon", "unit", "start", "end", "grade", "topic", "findings", "amount",
                   "historyCount", "historyAmount", "historyLast"]


def read(path: Path) -> pd.DataFrame:
    frame = pd.read_excel(path, sheet_name=SHEET, header=HEADER_ROW)
    frame[C_AMOUNT] = pd.to_numeric(frame[C_AMOUNT], errors="coerce").fillna(0.0)
    return frame


def day(value) -> str:
    return pd.to_datetime(value).strftime("%Y-%m-%d")


def city(address: str) -> str | None:
    """„09-300 Żuromin, Szpitalna 56” → „Żuromin”; adres ukryty („[adres]*”) → None."""
    match = re.match(r"\s*\d{2}-\d{3}\s+([^,]+)", str(address))
    return match.group(1).strip() if match else None


def findings(text) -> list[str]:
    """Pole „Stwierdzone nieprawidłowości”: punkty „- …” jako lista (jedno zdanie bez myślnika = jeden punkt)."""
    parts = [part.strip(" .\n\t") for part in re.split(r"(?:^|\s)-\s", str(text))]
    return [part for part in parts if part and part != "nan"]


def has_regon(value) -> bool:
    return bool(re.fullmatch(r"\d{9}(\d{5})?", str(value).strip()))


def build(old: pd.DataFrame, new: pd.DataFrame) -> dict:
    added = new[~new[C_NUM].isin(old[C_NUM])]
    earlier = new[new[C_NUM].isin(old[C_NUM])]
    if (missing := set(old[C_NUM]) - set(new[C_NUM])):
        print(f"Uwaga: {len(missing)} kontroli zniknęło z nowego wydania", file=sys.stderr)
    text = earlier[C_TOPIC].astype(str) + " " + earlier[C_SCOPE].astype(str)
    regons = earlier[C_REGON].astype(str).str.strip()

    rows = []
    for _, row in added.sort_values(C_AMOUNT, ascending=False).iterrows():
        regon = str(row[C_REGON]).strip()
        history = earlier[regons == regon] if has_regon(regon) else earlier.iloc[0:0]
        rows.append([
            row[C_NUM],
            # Osoba uprawniona (lekarz) nie ma REGON: bez imienia i nazwiska.
            str(row[C_NAME]).strip() if has_regon(regon) else None,
            city(row[C_ADDRESS]),
            regon if has_regon(regon) else None,
            str(row[C_UNIT]).replace("Departament Kontroli, ", "").strip(),
            day(row[C_START]), day(row[C_END]),
            str(row[C_GRADE]).strip(),
            re.sub(r"\s+", " ", str(row[C_TOPIC])).strip().rstrip("."),
            findings(row[C_FINDINGS]),
            round(float(row[C_AMOUNT]), 2),
            int(len(history)),
            round(float(history[C_AMOUNT].sum()), 2),
            day(history[C_END].max()) if len(history) else None,
        ])

    groups = {}
    for group, pattern in GROUP_PATTERNS.items():
        match = earlier[text.str.contains(pattern, regex=True, na=False)]
        groups[group] = [int(len(match)), round(float(match[C_AMOUNT].sum())), int((match[C_GRADE] == "negatywna").sum())]

    return {
        "editions": {"before": int(len(old)), "after": int(len(new)), "amountAfter": round(float(new[C_AMOUNT].sum()))},
        "controls": {"columns": CONTROL_COLUMNS, "rows": rows},
        "groups": {"columns": ["count", "amount", "negative"], "rows": groups},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--old", type=Path, default=OLD, help="starsze wydanie rejestru (xlsx)")
    parser.add_argument("--new", type=Path, default=NEW, help="nowsze wydanie rejestru (xlsx)")
    args = parser.parse_args()
    if not args.old.exists() or not args.new.exists():
        print(f"Brak plików źródłowych ({args.old.name}, {args.new.name}) — zostawiam {OUT.relative_to(ROOT)}")
        return
    data = build(read(args.old), read(args.new))
    write_json_gz(OUT, data)
    print(f"{OUT.relative_to(ROOT)}: {len(data['controls']['rows'])} nowych kontroli")


if __name__ == "__main__":
    main()
