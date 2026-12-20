#!/usr/bin/env python3
"""Dane artykułu „Nowe kontrole NFZ” (/artykuly/<slug>): kontrole dodane w nowym wydaniu rejestru wyników kontroli NFZ.

Źródło: NFZ, „Szczegółowe informacje o wynikach kontroli przeprowadzonych przez Departament Kontroli” (BIP NFZ),
arkusz „Układ z zarządzenia 122-2022-DK”. Skrypt porównuje dwa kolejne wydania pliku po numerze postępowania kontrolnego.

Zapisuje build-data/articles/<OUT_NAME>.json.gz (czyta tylko build, nie trafia do dist/):
  - "editions": liczba kontroli w starym i nowym wydaniu, suma skutków finansowych w nowym (zł);
  - "controls": kolumny + wiersze (krotki) kontroli z nowego wydania, których nie ma w starym:
    numer, nazwa, miejscowość, REGON, wydział kontroli, początek, koniec, ocena, temat, nieprawidłowości, kwota (zł),
    wcześniejsze kontrole tego samego REGON (liczba, suma zł, data ostatniej),
    okres objęty kontrolą (z opisu zakresu przedmiotowego; kilka okresów → od najwcześniejszego do najpóźniejszego),
    rozliczenia NFZ grup JGP wymienionych w zakresie kontroli (patrz niżej) albo null,
    świadczeniodawcy „OW|NIP” o tym REGON, którzy najlepiej pasują do miejsc udzielania świadczeń (link do karty szpitala);
  - "groups": dla każdej grupy podobnych kontroli (wzorzec w GROUP_PATTERNS) wcześniejsze kontrole w rejestrze
    o pasującym temacie lub zakresie: liczba, suma zł, liczba ocen negatywnych.
Kontrole osób uprawnionych do wystawiania recept (bez REGON) zapisujemy bez imienia i nazwiska (nazwa = null).

Rozliczenia JGP: gdy zakres kontroli wymienia grupy JGP hospitalizacji, które mają kartę na portalu
(build-data/jgp/<KOD>.json.gz), skrypt sumuje kwoty rozliczone przez NFZ temu świadczeniodawcy w tych grupach
w okresie objętym kontrolą (valuePln z pliku grupy; źródło: zestawienie świadczeń NFZ). Pliki grup mają kwoty
roczne: rok objęty kontrolą w części dzielimy według liczby hospitalizacji w miesiącach okresu (wtedy "estimated").
Każda grupa: kod, kwota za okres (zł), hospitalizacje w okresie, lata [rok, kwota całego roku] (do linku na kartę grupy).
Świadczeniodawcę („OW|NIP”) ustalamy po REGON z wykazu świadczeniodawców NFZ (data/nfz_swiadczeniodawcy_2025.csv).
Jeden REGON bywa w kilku OW (np. sieć przychodni). Wybieramy kandydatów, którzy najlepiej pasują do kontroli (`match_score`):
numer kontrolowanej umowy w umowach NFZ kandydata (cache data/nfz_umowy/) albo adres z pola „Adresy miejsc udzielania
świadczeń” (bez nich — adres podmiotu): kod pocztowy, miejscowość, ulica. Adresy kandydata: wykaz NFZ, budynki z RPWDL
(build-data/hospitals/structure.json.gz) i miejscowość z plików hospitalizacji. Bez dopasowania — pusta lista (bez linku).

Grupy, krótkie nazwy, powody i podsumowania są w src/components/articles/controlUpdate.ts (tekst redakcyjny).
Bez plików źródłowych skrypt zostawia plik z repozytorium.

Użycie:
  python3 scripts/articles/build_control_update.py [--old PLIK_8.xlsx] [--new PLIK_9.xlsx]
"""
from __future__ import annotations

import argparse
import gzip
import json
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
JGP_DIR = ROOT / "build-data" / "jgp"
PROVIDERS = ROOT / "data" / "nfz_swiadczeniodawcy_2025.csv"
CONTRACTS_DIR = ROOT / "data" / "nfz_umowy"
STRUCTURE = ROOT / "build-data" / "hospitals" / "structure.json.gz"
YEAR_FILES = ROOT / "public" / "data" / "hospitalizations"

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
C_PLACES = "Adresy miejsc udzielania świadczeń"
C_CONTRACTS = "Numery kontrolowanych umów"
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
                   "historyCount", "historyAmount", "historyLast", "studyFrom", "studyTo", "jgp", "providers"]

MONTHS = {name: i + 1 for i, name in enumerate(
    "stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia".split())}
# „01.01.2023”, „1.01.2023”, „1 stycznia 2023”.
DATE = r"(\d{1,2})(?:\.(\d{1,2})\.|\s+([a-ząćęłńóśźż]+)\s+)(\d{4})"
PERIOD = re.compile(r"[Oo]kres objęty kontrolą:?\s*(?:od\s*)?" + DATE + r"\s*r?\.?\s*(?:do|-|–)\s*" + DATE)
# Grupy JGP po słowie „JGP” do końca opisu obszaru (np. „w grupach JGP N22, N23, N24 w ramach próby”).
JGP_SPAN = re.compile(r"JGP\s*:?\s*(.{0,200}?)(?:w ramach próby|\. Okres|, w ramach|$)")
JGP_CODE = re.compile(r"\b([A-Z]\d{2}[A-Z]?)\b")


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


def _date(day_: str, month: str | None, month_name: str | None, year: str) -> str:
    return f"{year}-{int(month) if month else MONTHS[month_name]:02d}-{int(day_):02d}"


def study_period(scope) -> tuple[str, str] | tuple[None, None]:
    """Okres objęty kontrolą z opisu zakresu; kilka obszarów z różnymi okresami → od najwcześniejszego do najpóźniejszego."""
    periods = [(_date(*m.groups()[:4]), _date(*m.groups()[4:])) for m in PERIOD.finditer(re.sub(r"\s+", " ", str(scope)))]
    if not periods:
        return None, None
    return min(start for start, _ in periods), max(end for _, end in periods)


def jgp_codes(scope) -> list[str]:
    """Grupy JGP hospitalizacji z opisu zakresu, które mają plik grupy (kartę na portalu)."""
    codes: list[str] = []
    for span in JGP_SPAN.finditer(re.sub(r"\s+", " ", str(scope))):
        for code in JGP_CODE.findall(span.group(1)):
            if code not in codes and (JGP_DIR / f"{code}.json.gz").exists():
                codes.append(code)
    return codes


def _norm(text) -> str:
    return re.sub(r"[^a-ząćęłńóśźż0-9]+", " ", str(text).lower()).strip()


def addresses(text) -> list[tuple[str, str, str]]:
    """„35-068 Rzeszów, Jabłońskiego 2/4; …” → [(kod bez myślnika, miejscowość, ulica)]; „nie dotyczy” → []."""
    found = []
    for part in re.split(r"[;\n]+", str(text)):
        match = re.match(r"\s*(\d{2})-?(\d{3})\s+([^,]+),?\s*(.*)", part)
        if match:
            found.append((match.group(1) + match.group(2), _norm(match.group(3)), _norm(match.group(4))))
    return found


def read_address_book() -> dict[str, list[tuple[str | None, str, str | None]]]:
    """Świadczeniodawca „OW|NIP” → znane adresy (kod, miejscowość, ulica; brakujące pole = None)."""
    book: dict[str, list] = {}
    if PROVIDERS.exists():
        frame = pd.read_csv(PROVIDERS, dtype=str)
        for ow, nip, code, town, street in zip(frame["oddzial_nfz"], frame["nip"], frame["kod_pocztowy"], frame["miejscowosc"], frame["ulica"]):
            book.setdefault(f"{ow}|{nip}", []).append((str(code), _norm(town), _norm(re.sub(r"^UL\.\s*", "", str(street)))))
    if STRUCTURE.exists():
        with gzip.open(STRUCTURE, "rt", encoding="utf-8") as handle:
            for key, hospital in json.load(handle)["hospitals"].items():
                for street, town in hospital.get("addr", []):
                    book.setdefault(key, []).append((None, _norm(town), _norm(street)))
    for path in sorted(YEAR_FILES.glob("[0-9][0-9][0-9][0-9].json.gz")):
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            for ow, nip, _name, town in json.load(handle)["facilities"]:
                book.setdefault(f"{ow}|{nip}", []).append((None, _norm(town), None))
    return book


def contract_codes(provider: str) -> set[str]:
    """Numery umów NFZ świadczeniodawcy z cache API „Umowy” (tylko szpitale pobrane przez nfz_contracts.py)."""
    path = CONTRACTS_DIR / f"{provider.replace('|', '_')}.json"
    if not path.exists():
        return set()
    data = json.loads(path.read_text(encoding="utf-8"))
    return {contract["code"] for contracts in data.get("years", {}).values() for contract in contracts}


def match_score(provider: str, places: list[tuple[str, str, str]], contracts: set[str], book: dict) -> int:
    """Zgodność kandydata z kontrolą: umowa 10, kod pocztowy 3, miejscowość 2, ulica 1 (najlepszy adres)."""
    if contracts & contract_codes(provider):
        return 10
    best = 0
    for code, town, street in places:
        for code2, town2, street2 in book.get(provider, []):
            score = (3 if code2 == code else 0) + (2 if town2 and (town2 in town or town in town2) else 0) \
                + (1 if street2 and street and (street2 in street or street in street2) else 0)
            best = max(best, score)
    return best


def matching_providers(candidates: list[str], row, book: dict) -> list[str]:
    """Kandydaci REGON z najwyższą zgodnością (co najmniej miejscowość); bez dopasowania — []."""
    places = addresses(row[C_PLACES]) or addresses(row[C_ADDRESS])
    contracts = {code.strip() for code in re.split(r"[;\s]+", str(row.get(C_CONTRACTS, ""))) if code.strip()}
    scores = {provider: match_score(provider, places, contracts, book) for provider in candidates}
    best = max(scores.values(), default=0)
    return [provider for provider in candidates if best >= 2 and scores[provider] == best]


def read_providers() -> dict[str, list[str]]:
    """REGON (bez zer wiodących) → świadczeniodawcy „OW|NIP” z wykazu NFZ (jeden REGON bywa w kilku OW albo pod kilkoma NIP)."""
    if not PROVIDERS.exists():
        return {}
    frame = pd.read_csv(PROVIDERS, dtype=str)
    providers: dict[str, list[str]] = {}
    for regon, ow, nip in zip(frame["regon"], frame["oddzial_nfz"], frame["nip"]):
        if isinstance(regon, str) and regon.strip() and f"{ow}|{nip}" not in providers.get(regon.lstrip("0"), []):
            providers.setdefault(regon.lstrip("0"), []).append(f"{ow}|{nip}")
    return providers


def jgp_settlements(codes: list[str], provider: str, start: str, end: str) -> dict | None:
    """Kwoty NFZ (zł) i hospitalizacje świadczeniodawcy w grupach JGP w okresie objętym kontrolą (miesiące RRRR-MM)."""
    first, last = start[:7], end[:7]
    groups, estimated = [], False
    for code in codes:
        with gzip.open(JGP_DIR / f"{code}.json.gz", "rt", encoding="utf-8") as handle:
            data = json.load(handle)
        if provider not in data["providers"]:
            continue
        index = data["providers"].index(provider)
        monthly: dict[int, int] = {}
        rows = data["rows"]
        for row_provider, month, count in zip(rows["provider"], rows["month"], rows["hospitalizations"]):
            if row_provider == index:
                monthly[month] = monthly.get(month, 0) + count
        value, stays, years = 0.0, 0, []
        for year_index, year in enumerate(data["years"]):
            months = [year_index * 12 + m for m in range(12) if first <= f"{year}-{m + 1:02d}" <= last]
            if not months:
                continue
            year_value = dict(data.get("valuePln", {}).get("providers", {}).get(year, [])).get(provider)
            year_stays = sum(monthly.get(year_index * 12 + m, 0) for m in range(12))
            period_stays = sum(monthly.get(m, 0) for m in months)
            stays += period_stays
            if year_value is None:
                continue
            years.append([year, round(year_value)])
            if len(months) < 12:
                estimated = True
                value += year_value * (period_stays / year_stays if year_stays else len(months) / 12)
            else:
                value += year_value
        if years:
            groups.append({"code": code, "valuePln": round(value), "hospitalizations": stays, "years": years})
    if not groups:
        return None
    return {"provider": provider, "groups": groups, "estimated": estimated}


def build(old: pd.DataFrame, new: pd.DataFrame) -> dict:
    added = new[~new[C_NUM].isin(old[C_NUM])]
    earlier = new[new[C_NUM].isin(old[C_NUM])]
    if (missing := set(old[C_NUM]) - set(new[C_NUM])):
        print(f"Uwaga: {len(missing)} kontroli zniknęło z nowego wydania", file=sys.stderr)
    text = earlier[C_TOPIC].astype(str) + " " + earlier[C_SCOPE].astype(str)
    regons = earlier[C_REGON].astype(str).str.strip()
    providers = read_providers()
    book = read_address_book()

    rows = []
    for _, row in added.sort_values(C_AMOUNT, ascending=False).iterrows():
        regon = str(row[C_REGON]).strip()
        history = earlier[regons == regon] if has_regon(regon) else earlier.iloc[0:0]
        study_from, study_to = study_period(row[C_SCOPE])
        codes = jgp_codes(row[C_SCOPE]) if has_regon(regon) else []
        candidates = providers.get(regon.lstrip("0"), []) if has_regon(regon) else []
        if codes and not candidates:
            print(f"Uwaga: {row[C_NUM]} — brak REGON {regon} w wykazie świadczeniodawców", file=sys.stderr)
        matched = matching_providers(candidates, row, book)
        if len(candidates) > 1 or (candidates and not matched):
            print(f"{row[C_NUM]}: REGON {regon} — kandydaci {candidates}, wybrani {matched}", file=sys.stderr)
        # Rozliczenia JGP: pierwszy kandydat (najpierw pasujący do kontroli), który ma rozliczenia w tych grupach.
        ordered = matched + [provider for provider in candidates if provider not in matched]
        settlements = next((found for provider in ordered
                            if codes and study_from and (found := jgp_settlements(codes, provider, study_from, study_to))), None)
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
            study_from, study_to,
            settlements,
            matched,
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
