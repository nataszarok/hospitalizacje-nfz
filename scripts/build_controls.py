#!/usr/bin/env python3
"""Kontrole NFZ: dane raportu /kontrole i zakładki „Kontrole” na karcie szpitala.

Źródło: NFZ, „Szczegółowe informacje o wynikach kontroli przeprowadzonych przez Departament Kontroli” (BIP NFZ),
plik data/kontrole/szczegolowe_informacje_o_wynikach_kontroli_<wydanie>.xlsx (najnowsze wydanie w katalogu). Dwa arkusze:
  - „Układ z zarządzenia 122-2022-DK” — kontrole zakończone od 2019 r.: REGON, daty, ocena, nieprawidłowości, kwota skutków;
  - „Układ z zarządzenia 15-2020-DK” — starszy układ (głównie kontrole zakończone w 2021–2022 r.): opis w wolnym tekście,
    bez REGON i bez kolumny kwot. Te kontrole liczymy w liczbie kontroli (ocena z opisu, gdy się da), bez kwot; szpital — po nazwie
    i mieście w opisie podmiotu. Termin ma różne zapisy dat („2021-12-20 2022-01-31”, „16.03.2022”, „5 sierpnia 2021 r.”: `old_dates`).
    Kontrola obecna w obu arkuszach zostaje tylko z nowego układu.

1) public/data/controls/controls.json.gz (raport /kontrole, pobiera przeglądarka; czyta src/lib/controlsReport.ts), format v3:
   słowniki (wydziały, przedmiot, ocena, rodzaj świadczeń, rodzaje nieprawidłowości, szpitale PSZ) i wiersze krotek:
   [numer, wydział, początek | null, koniec, nazwa | null, miasto | null, przedmiot, ocena | null, kwota zł | null,
    rodzaj świadczeń, maska rodzajów nieprawidłowości, indeks szpitala | null, układ 0 nowy / 1 stary].
   Osoby uprawnione do wystawiania recept (bez REGON) — bez imienia i nazwiska (nazwa = null).
   Szpital: REGON → świadczeniodawca „OW|NIP” z wykazu NFZ (data/nfz_swiadczeniodawcy_2025.csv), NIP z hospitalizacjami
   (indeks placówek facilities/). Szpital spoza sieci PSZ: z hospitalizacjami w roku `hospYear`, poziom `OUTSIDE_PSZ`
   (ostatni w `levels`).
   Kontrola bez REGON z wykazu (także cały stary układ) → szpital, gdy opis podmiotu zawiera nazwę szpitala
   (bez formy prawnej, co najmniej 15 liter) i jego miasto (`HospitalMatcher`). Jeden NIP = jeden szpital: klucz karty,
   gdy jest, inaczej pierwszy klucz z indeksu placówek. Słownik szpitali obejmuje całą sieć PSZ, także szpitale bez kontroli
   (raport liczy szpitale sieci, których NFZ nie kontrolował w latach rejestru), i szpitale spoza sieci z kontrolą.
   „places”: punkty mapy miast kontroli poradni specjalistycznych (AOS) spoza słownika cities-map.json.gz:
   [MIASTO wielkimi literami, x, y] w rzucie mapy województw (miasta Wikidata jak build_cities_map.py; wieś — bez punktu). Szpital ma liczbę hospitalizacji w najnowszym roku
   plików hospitalizacji (`hospYear`, suma placówek z tym NIP, metoda sim; pliki facilities/).
   „checks”: kontrole szpitali z REGON z wykazu, których zakres wymienia grupy JGP albo kody zakresów umowy, ze szacunkiem
   kwoty rozliczonej w tych kodach w okresie objętym kontrolą (jak „estimate” niżej):
   [indeks wiersza, podstawa 0 grupy JGP / 1 zakresy umowy, kwota zł, hospitalizacje | null, pierwszy rok, ostatni rok,
    okres niepełny 0/1 (lata bez kwot w zestawieniu)]. Bez zestawienia świadczeń — bez „checks”.

2) build-data/hospitals/controls.json.gz (karty szpitali; czyta build, src/lib/hospitalControls.ts), format v1:
   {"hospitals": {"OW|NIP": {"nfz": [[rok, zł, pełny rok 0/1]], "controls": [kontrola, ...]}}}.
   Kontrola: numer, wydział, daty, ocena, temat, zakres, nieprawidłowości, zalecenia, kwota, okresy objęte kontrolą
   i szacunek kwoty, którą szpital rozliczył z NFZ w tym, co sprawdzano, w okresie objętym kontrolą („estimate”):
     - zakres wymienia grupy JGP → rozliczenia tych grup (rok objęty w części: udział miesięcy według hospitalizacji
       z pliku grupy build-data/jgp/<KOD>.json.gz);
     - zakres wymienia kody zakresów umowy (03.4450.060.02) → rozliczenia tych zakresów (rok w części: udział miesięcy);
     - nic z tego → wszystkie rozliczenia świadczeniodawcy (rok w części: udział miesięcy).
   Kwoty z zestawienia świadczeń NFZ (data/zestawienie_swiadczen_2019_2026.csv, roczne, od 2019 r.; ostatni rok niepełny).
   Okres sprzed 2019 r. nie ma kwot: szacunek obejmuje wtedy tylko lata z danymi („missingYears”).
   Na razie tylko szpitale z PILOT_HOSPITALS (próba); --all liczy wszystkie szpitale z kartą.

Bez pliku źródłowego skrypt zostawia pliki z repozytorium.

Użycie:
  python3 scripts/build_controls.py [--source PLIK.xlsx] [--all]
"""
from __future__ import annotations

import argparse
import gzip
from functools import lru_cache
import json
import re
from pathlib import Path

import pandas as pd

from build_hospitalizations import write_json_gz
from build_hospital_payment import provider_keys

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SOURCE_DIR = DATA / "kontrole"
REPORT_OUT = ROOT / "public" / "data" / "controls" / "controls.json.gz"
CARDS_OUT = ROOT / "build-data" / "hospitals" / "controls.json.gz"
PROVIDERS = DATA / "nfz_swiadczeniodawcy_2025.csv"
SETTLEMENTS = DATA / "zestawienie_swiadczen_2019_2026.csv"
PSZ = ROOT / "public" / "data" / "psz.json.gz"
CARDS = ROOT / "build-data" / "hospitals" / "index.json"
JGP_DIR = ROOT / "build-data" / "jgp"
FACILITIES = ROOT / "public" / "data" / "hospitalizations" / "facilities" / "index.json"
CITIES = ROOT / "public" / "data" / "cities-map.json.gz"
TOWNS = DATA / "maps" / "miasta-wikidata.csv"
REGIONS = DATA / "maps" / "wojewodztwa-min.geojson"

# Poziom szpitala z hospitalizacjami spoza sieci PSZ (dopisany na końcu słownika poziomów).
OUTSIDE_PSZ = "poza siecią PSZ"

# Próba zakładki „Kontrole”: Szpital Wojewódzki im. M. Kopernika w Koszalinie.
PILOT_HOSPITALS = ["16|6691044410"]

NEW_SHEET = "Układ z zarządzenia 122-2022-DK"
OLD_SHEET = "Układ z zarządzenia 15-2020-DK"
HEADER_ROW = 3

C_UNIT = "Jednostka organizacyjna NFZ przeprowadzająca kontrolę"
C_NUM = "Numer postępowania kontrolnego"
C_START = "Data rozpoczęcia kontroli"
C_END = "Data zakończenia kontroli"
C_NAME = "Nazwa podmiotu kontrolowanego"
C_ADDRESS = "Adres podmiotu kontrolowanego"
C_REGON = "REGON podmiotu kontrolowanego"
C_TOPIC = "Temat kontroli"
C_SCOPE = "Zakres przedmiotowy kontroli"
C_GRADE = "Ocena ogólna"
C_FINDINGS = "Stwierdzone nieprawidłowości"
C_AMOUNT = "Skutki finansowe kontroli"
C_RECOMMENDATIONS = "Zalecenia pokontrolne"
C_SUBJECT = "Przedmiot kontroli"
O_TERM = "Termin przeprowadzenia kontroli"
O_ENTITY = "Podmiot kontrolowany: nazwa i adres"
O_TOPIC = "Temat kontroli, okres objęty kontrolą"
O_RESULT = "Informacja dotycząca ustaleń z kontroli"

SUBJECTS = ["świadczenia", "ordynacja", "apteki"]
GRADES = ["negatywna", "pozytywna z nieprawidłowościami", "pozytywna", "bez wydania oceny"]

# Rodzaj świadczeń z tematu i zakresu (pierwszy pasujący wzorzec); apteki i ordynacja mają własny rodzaj.
KINDS: list[tuple[str, str]] = [
    ("apteki", r"$^"),
    ("recepty", r"$^"),
    ("leczenie szpitalne", r"szpitaln|hospitalizac|JGP|oddzia[lł]"),
    ("ambulatoryjna opieka specjalistyczna", r"ambulatoryjn[aej]+ opiek[aiy] specjalistyczn"),
    ("podstawowa opieka zdrowotna", r"podstawow[aej]+ opiek[aiy] zdrowotn|\bPOZ\b|nocn[aej]+ i świąteczn"),
    ("leczenie stomatologiczne", r"stomatolog"),
    ("rehabilitacja", r"rehabilitac"),
    ("psychiatria i uzależnienia", r"psychiatr|uzależnie"),
    ("opieka długoterminowa i paliatywna", r"pielęgnacyjn|opiekuńcz|długoterminow|paliatywn|hospic"),
    ("wyroby medyczne", r"wyrob(?:y|ów) medyczn|zaopatrzeni"),
    ("ratownictwo i transport", r"ratownictw|transport"),
    ("inne", r""),
]

# Rodzaje nieprawidłowości (bit maski = pozycja). Jeden punkt może pasować do kilku rodzajów.
FINDING_KINDS: list[tuple[str, str]] = [
    ("rozliczanie świadczeń", r"kwalifik|sprawozda|wykazani[ea]|rozlicz|art\. 58|niezasadn|nienależn|potwierdzenia w dokumentacji"),
    ("personel, sprzęt i warunki", r"personel|sprzęt|warunk|wyposażeni|harmonogram"),
    ("dostępność dla pacjentów", r"dostępnoś|rejestracji|czasie wskazanym|miejscu wskazanym|kolejk|oczekując"),
    ("dokumentacja medyczna", r"dokumentac"),
    ("recepty i refundacja", r"recept|refundac|ordynac|wskazań|otaksowa|wydani[ea] (?:produktu|leku|większej)|leku recepturowego"),
    ("zalecenia z wcześniejszej kontroli", r"zaleceń pokontrolnych"),
]
NO_FINDINGS = re.compile(r"^(?:brak nieprawidłowości|nie stwierdzono)", re.I)

MONTHS = {name: i + 1 for i, name in enumerate(
    "stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia".split())}
# „01.01.2023”, „1.01.2023”, „1 stycznia 2023”.
DATE = r"(\d{1,2})(?:\.(\d{1,2})\.|\s+([a-ząćęłńóśźż]+)\s+)(\d{4})"
PERIOD = re.compile(DATE + r"\s*(?:r\.?)?\s*(?:do|-|–)\s*" + DATE)
JGP_SPAN = re.compile(r"JGP\s*:?\s*(.{0,240}?)(?:w ramach próby|okres|, w ramach|$)", re.I)
JGP_CODE = re.compile(r"\b([A-Z]\d{2}[A-Z]?)\b")
SCOPE_CODE = re.compile(r"\b(\d{2}\.\d{4}\.\d{3}\.\d{2})\b")


def text(value) -> str:
    return "" if pd.isna(value) else re.sub(r"[ \t]+", " ", str(value)).strip()


def day(value) -> str | None:
    if pd.isna(value):
        return None
    return pd.to_datetime(value).strftime("%Y-%m-%d")


def city(address: str) -> str | None:
    """„09-300 Żuromin, Szpitalna 56” → „Żuromin”; adres ukryty („[adres]*”) → None."""
    match = re.search(r"\d{2}-\d{3}\s+([A-ZĄĆĘŁŃÓŚŹŻ][^,.\d*]+)", str(address))
    return match.group(1).strip().title() if match else None


def has_regon(value) -> bool:
    return bool(re.fullmatch(r"\d{9}(\d{5})?", str(value).strip()))


def points(value, pattern: str) -> list[str]:
    parts = [part.strip(" .;\n\t") for part in re.split(pattern, text(value))]
    return [part for part in parts if part and part != "nan"]


def findings(value) -> list[str]:
    """„Stwierdzone nieprawidłowości”: punkty „- …” albo oddzielone średnikiem."""
    return points(value, r"(?:^|\s)-\s|;\s*")


def recommendations(value) -> list[str]:
    """„Zalecenia pokontrolne”: punkty „1. …”."""
    return points(value, r"(?:^|\s|\.)\d{1,2}\.\s?(?=[A-ZĄĆĘŁŃÓŚŹŻ])")


def finding_mask(items: list[str]) -> int:
    mask = 0
    for item in items:
        if NO_FINDINGS.match(item):
            continue
        for bit, (_, pattern) in enumerate(FINDING_KINDS):
            if re.search(pattern, item, re.I):
                mask |= 1 << bit
    return mask


def kind(subject: str, topic: str) -> int:
    if subject == "apteki":
        return 0
    if subject == "ordynacja":
        return 1
    for index, (_, pattern) in enumerate(KINDS[2:], start=2):
        if re.search(pattern, topic, re.I):
            return index
    return len(KINDS) - 1


def _date(day_: str, month: str | None, month_name: str | None, year: str) -> str | None:
    number = int(month) if month else MONTHS.get((month_name or "").lower())
    if not number or not 1 <= number <= 12:
        return None
    return f"{year}-{number:02d}-{int(day_):02d}"


def periods(scope: str) -> list[tuple[str, str]]:
    """Okresy objęte kontrolą („od 01.01.2023 r. do 31.08.2023 r.”) w kolejności z opisu, bez powtórzeń."""
    out: list[tuple[str, str]] = []
    for match in PERIOD.finditer(re.sub(r"\s+", " ", scope)):
        start, end = _date(*match.groups()[:4]), _date(*match.groups()[4:])
        if start and end and start <= end and (start, end) not in out:
            out.append((start, end))
    return out


def jgp_positions(scope: str) -> list[tuple[int, str]]:
    """Grupy JGP hospitalizacji z opisu (pozycja w tekście, kod), które mają plik grupy (kartę na portalu)."""
    out: list[tuple[int, str]] = []
    for span in JGP_SPAN.finditer(scope):
        for match in JGP_CODE.finditer(span.group(1)):
            code = match.group(1)
            if code not in [c for _, c in out] and (JGP_DIR / f"{code}.json.gz").exists():
                out.append((span.start(1) + match.start(1), code))
    return out


def areas(scope: str) -> list[dict]:
    """Obszary kontroli do szacunku: grupy JGP z ich okresem objętym kontrolą.

    Grupa dostaje okresy zapisane po niej, a przed następną grupą („- JGP H52 …, okres: od … do …, - JGP H55 …, okres: …”).
    Grupa bez takiego okresu dostaje okresy całego opisu. Grupy z tymi samymi okresami tworzą jeden obszar.
    Bez grup JGP: jeden obszar z kodami zakresów (bez kodów = cała umowa) i okresami całego opisu."""
    flat = re.sub(r"\s+", " ", scope)
    every = periods(flat)
    codes = jgp_positions(flat)
    if not codes:
        return [{"scopes": sorted(set(SCOPE_CODE.findall(flat))), "periods": every}]
    found = [(m.start(), p) for m in PERIOD.finditer(flat) for p in periods(m.group(0))]
    merged: dict[tuple, list[str]] = {}
    for i, (position, code) in enumerate(codes):
        until = next((pos for pos, other in codes[i + 1:] if pos > position), len(flat))
        # Kody wymienione razem („N22, N23, N24”) nie mają własnego okresu: dostają okresy całego opisu.
        own = [p for pos, p in found if position < pos < until]
        key = tuple(dict.fromkeys(own or every))
        merged.setdefault(key, []).append(code)
    return [{"jgp": group, "periods": list(key)} for key, group in merged.items()]


def read_new(path: Path) -> pd.DataFrame:
    frame = pd.read_excel(path, sheet_name=NEW_SHEET, header=HEADER_ROW, dtype=str)
    frame[C_AMOUNT] = pd.to_numeric(frame[C_AMOUNT], errors="coerce")
    return frame[frame[C_NUM].notna()]


def read_old(path: Path, known: set[str]) -> pd.DataFrame:
    frame = pd.read_excel(path, sheet_name=OLD_SHEET, header=HEADER_ROW, dtype=str)
    frame = frame[frame[C_NUM].notna()]
    return frame[~frame[C_NUM].str.strip().isin(known)]


def old_grade(result: str) -> int | None:
    if re.search(r"negatywn", result, re.I):
        return 0
    if re.search(r"pozytywn\w*.{0,40}nieprawidłow|z nieprawidłowościami", result, re.I):
        return 1
    if re.search(r"pozytywn", result, re.I):
        return 2
    return None


OLD_DATE = re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[.-](\d{1,2})[.-](\d{4})|(\d{1,2})\s+([a-ząćęłńóśźż]+)\s+(\d{4})", re.I)


def old_dates(term: str) -> list[str]:
    """Daty z terminu kontroli w kolejności: „2021-12-20 2022-01-31”, „16.03.2022 – 10.05.2022”, „od 5 sierpnia 2021 r.do …”."""
    out: list[str] = []
    for iso_y, iso_m, iso_d, d, m, y, word_d, word_m, word_y in OLD_DATE.findall(term):
        if iso_y:
            y, m, d = iso_y, iso_m, iso_d
        elif word_y:
            if word_m.lower() not in MONTHS:
                continue
            y, m, d = word_y, str(MONTHS[word_m.lower()]), word_d
        if 2015 <= int(y) <= 2035 and 1 <= int(m) <= 12 and 1 <= int(d) <= 31:
            out.append(f"{y}-{int(m):02d}-{int(d):02d}")
    return out


def old_end(term: str) -> str | None:
    """Najpóźniejsza data terminu (opis bywa w odwrotnej kolejności)."""
    dates = old_dates(term)
    return max(dates) if dates else None


def old_start(term: str) -> str | None:
    dates = old_dates(term)
    return min(dates) if len(dates) > 1 else None


def unit_name(value) -> str:
    return re.sub(r"^Departament Kontroli,?\s*", "", text(value))


def read_providers() -> dict[str, str]:
    """REGON (bez zer wiodących) → świadczeniodawca „OW|NIP” z wykazu NFZ."""
    frame = pd.read_csv(PROVIDERS, dtype=str, encoding="utf-8-sig")
    return {str(regon).strip().lstrip("0"): f"{str(ow).zfill(2)}|{str(nip).strip()}"
            for regon, ow, nip in zip(frame["regon"], frame["oddzial_nfz"], frame["nip"])
            if isinstance(regon, str) and regon.strip() and isinstance(nip, str)}


def load_psz() -> tuple[list[str], dict[str, int]]:
    with gzip.open(PSZ, "rt", encoding="utf-8") as handle:
        psz = json.load(handle)
    return psz["levels"], {nip: level for nip, level in psz["rows"]}


LEGAL_FORM = re.compile(r"\s(sp\.|spół|spol|spó?lka|s\.a\.|z o\.o)", re.I)


SAINT = re.compile(r"\b(?:św|sw|świętego|świętej)\b\.?", re.I)


def letters(value: str) -> str:
    """Same litery, małe: opis podmiotu w rejestrze często nie ma spacji między nazwą a adresem.
    Bez „św.” w patronie: rejestr pisze „im. Jana Pawła II”, wykaz „im. św. Jana Pawła II”."""
    return re.sub(r"[^a-ząćęłńóśźż]", "", SAINT.sub("", str(value).lower()))


class HospitalMatcher:
    """Szpital (placówka z hospitalizacjami) po nazwie i mieście w opisie podmiotu (kontrola bez REGON z wykazu NFZ)."""

    def __init__(self, facilities: list[list[str]]):
        self.candidates: list[tuple[str, str, str]] = []
        for _ow, nip, name, town in facilities:
            core = letters(LEGAL_FORM.split(name)[0])
            # Miasto bez dwóch ostatnich liter: opis ma formę odmienioną („w Koszalinie”, „w Międzychodzie”).
            stem = letters(town)[:-2] if len(letters(town)) > 5 else letters(town)
            if len(core) >= 15:
                self.candidates.append((nip, core, stem))

    def nip(self, entity: str) -> str | None:
        text_ = letters(entity)
        found = {nip for nip, core, stem in self.candidates if core in text_ and stem in text_}
        return found.pop() if len(found) == 1 else None


def hospitalizations_by_nip() -> tuple[str, dict[str, int]]:
    """Najnowszy rok plików placówek i hospitalizacje (metoda sim) według NIP w tym roku."""
    index = json.loads(FACILITIES.read_text(encoding="utf-8"))
    year = len(index["years"]) - 1
    out: dict[str, int] = {}
    for path in sorted(FACILITIES.parent.glob("*.json.gz")):
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            rows = json.load(handle)["rows"]
        for facility, y, count in zip(rows["facility"], rows["year"], rows["hSim"]):
            if y == year:
                nip = index["facilities"][facility][1]
                out[nip] = out.get(nip, 0) + count
    return index["years"][year], out


def build_report(new: pd.DataFrame, old: pd.DataFrame, regon_key: dict[str, str]) -> tuple[dict, dict[str, list], list]:
    """Plik raportu, kontrole szpitali („OW|NIP” → wiersze arkusza) do kart i kontrole szpitali do szacunku („checks”)."""
    levels, psz_level = load_psz()
    cards = [key for key, _slug, _kind in json.loads(CARDS.read_text(encoding="utf-8"))["pages"]]
    facility_rows = json.loads(FACILITIES.read_text(encoding="utf-8"))["facilities"]
    # Nazwa i miasto szpitala jak na karcie (indeks placówek), inaczej z rejestru kontroli.
    facilities = {f"{ow}|{nip}": (name.strip(), city) for ow, nip, name, city in facility_rows}
    # Jeden NIP = jeden szpital: klucz karty, inaczej pierwszy klucz placówki.
    canonical: dict[str, str] = {}
    for key in [*cards, *facilities]:
        canonical.setdefault(key.split("|")[1], key)
    card_set = set(cards)
    matcher = HospitalMatcher(facility_rows)
    outside = len(levels)
    units: list[str] = []
    hospitals: list[list] = []
    hospital_index: dict[str, int] = {}
    by_hospital: dict[str, list] = {}
    pending: list[tuple[str, str, object]] = []
    hosp_year, hosp = hospitalizations_by_nip()

    def hospital_of(nip: str | None, name: str = "", town: str | None = None) -> int | None:
        # Spoza sieci PSZ: tylko świadczeniodawca z hospitalizacjami w roku `hosp_year` (inaczej przychodnia, dializy…).
        if not nip or nip not in canonical or (nip not in psz_level and not hosp.get(nip)):
            return None
        key = canonical[nip]
        if key not in hospital_index:
            hospital_index[key] = len(hospitals)
            name_, town_ = facilities.get(key, (name, town))
            hospitals.append([key, name_, town_, psz_level.get(nip, outside), int(key in card_set), hosp.get(nip, 0)])
        return hospital_index[key]

    def unit(value) -> int:
        name = unit_name(value)
        if name not in units:
            units.append(name)
        return units.index(name)

    rows: list[list] = []
    for _, row in new.iterrows():
        regon = str(row[C_REGON]).strip()
        named = has_regon(regon)
        key = regon_key.get(regon.lstrip("0")) if named else None
        subject = text(row[C_SUBJECT])
        nip = key.split("|")[1] if key else matcher.nip(f"{text(row[C_NAME])} {text(row[C_ADDRESS])}")
        hospital = hospital_of(nip, text(row[C_NAME]), city(row[C_ADDRESS]))
        if key:
            by_hospital.setdefault(key, []).append(row)
            if hospital is not None:
                pending.append((text(row[C_NUM]), key, row))
        items = findings(row[C_FINDINGS])
        amount = row[C_AMOUNT]
        rows.append([
            text(row[C_NUM]), unit(row[C_UNIT]), day(row[C_START]), day(row[C_END]),
            text(row[C_NAME]) if named else None, city(row[C_ADDRESS]),
            SUBJECTS.index(subject) if subject in SUBJECTS else 0,
            GRADES.index(text(row[C_GRADE])) if text(row[C_GRADE]) in GRADES else None,
            None if pd.isna(amount) else round(float(amount), 2),
            kind(subject, f"{text(row[C_TOPIC])} {text(row[C_SCOPE])}"),
            finding_mask(items), hospital, 0,
        ])
    for _, row in old.iterrows():
        end = old_end(text(row[O_TERM]))
        if not end:
            continue
        subject = text(row[C_SUBJECT])
        entity = text(row[O_ENTITY])
        rows.append([
            text(row[C_NUM]), unit(row[C_UNIT]), old_start(text(row[O_TERM])), end,
            None, city(entity),
            SUBJECTS.index(subject) if subject in SUBJECTS else 0,
            old_grade(text(row[O_RESULT])), None,
            kind(subject, text(row[O_TOPIC])), finding_mask([text(row[O_RESULT])]) if old_grade(text(row[O_RESULT])) != 2 else 0,
            hospital_of(matcher.nip(entity)), 1,
        ])
    # Szpitale sieci bez kontroli w rejestrze (na końcu słownika, bez wierszy).
    for nip in sorted(psz_level):
        hospital_of(nip)
    rows.sort(key=lambda r: (r[3] or "", r[0]), reverse=True)
    report = {
        "version": 3,
        "hospYear": hosp_year,
        "columns": ["id", "unit", "start", "end", "name", "city", "subject", "grade", "amount", "kind", "findings", "hospital", "layout"],
        "units": units, "subjects": SUBJECTS, "grades": GRADES,
        "kinds": [name for name, _ in KINDS], "findingKinds": [name for name, _ in FINDING_KINDS],
        "levels": [*levels, OUTSIDE_PSZ],
        "hospitals": {"columns": ["key", "name", "city", "level", "card", "hosp"], "rows": hospitals},
        "rows": rows,
    }
    return report, by_hospital, pending


# --- Szacunek kwot NFZ do kart szpitali ---------------------------------------------------------------------------

def read_settlements(keys: list[str]) -> tuple[pd.DataFrame, int]:
    """Rozliczenia świadczeniodawców z `keys` (rok, zakres, kod JGP, zł) i ostatni rok w pliku (niepełny)."""
    frame = pd.read_csv(SETTLEMENTS, sep=";", dtype=str, usecols=[
        "Rok", "Oddzial_wojewodzki_NFZ", "Kod_swiadczeniodawcy", "Kod_zakresu", "Nazwa_zakresu",
        "Kod_produktu_jednostkowego", "Nazwa_produktu_jednostkowego", "Wartosc_jednostek_rozliczonych",
    ])
    last = int(frame["Rok"].max())
    frame["key"] = provider_keys(frame, keys)
    frame = frame[frame["key"].notna()].copy()
    frame["year"] = frame["Rok"].astype(int)
    frame["value"] = pd.to_numeric(frame["Wartosc_jednostek_rozliczonych"].str.replace(",", ".", regex=False), errors="coerce").fillna(0)
    frame["jgp"] = frame["Nazwa_produktu_jednostkowego"].str.split().str[0].where(frame["Kod_produktu_jednostkowego"].str.startswith("5.51.01"))
    return frame, last


@lru_cache(maxsize=64)
def jgp_file(code: str) -> dict | None:
    path = JGP_DIR / f"{code}.json.gz"
    if not path.exists():
        return None
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        return json.load(handle)


def month_weights(code: str, key: str) -> dict[int, list[float]]:
    """Rok → hospitalizacje świadczeniodawcy w grupie w 12 miesiącach (plik grupy JGP)."""
    data = jgp_file(code)
    if data is None:
        return {}
    if key not in data["providers"]:
        return {}
    index = data["providers"].index(key)
    out: dict[int, list[float]] = {}
    rows = data["rows"]
    for provider, month, count in zip(rows["provider"], rows["month"], rows["hospitalizations"]):
        if provider == index:
            year = int(data["years"][month // 12])
            out.setdefault(year, [0.0] * 12)[month % 12] += count
    return out


def covered_months(periods_: list[tuple[str, str]]) -> dict[int, set[int]]:
    """Rok → miesiące (1–12) objęte którymkolwiek okresem. Miesiąc liczy się, gdy okres obejmuje choć jego część."""
    out: dict[int, set[int]] = {}
    for start, end in periods_:
        y, m = int(start[:4]), int(start[5:7])
        while (y, m) <= (int(end[:4]), int(end[5:7])):
            out.setdefault(y, set()).add(m)
            m += 1
            if m > 12:
                y, m = y + 1, 1
    return out


def scope_name(scope: str, code: str, fallback: dict[str, str]) -> str:
    """Nazwa zakresu umowy z opisu kontroli („położnictwo i ginekologia … (kod zakresu: 03.4450.060.02)”), inaczej z zestawienia."""
    match = re.search(r"([^,;:()\n]+?)\s*\(kod(?: zakresu)?\s*:\s*" + re.escape(code) + r"\)", scope)
    name = match.group(1).strip(" -–") if match else ""
    # Nazwa z przecinkami („… - N01, N02, N20 (kod zakresu: …)”) daje sam koniec listy: wtedy nazwa z zestawienia.
    if len(name) < 12:
        name = fallback.get(code, "").lower()
    return re.sub(r"\s+", " ", name) or code


def estimate(area: dict, part: pd.DataFrame, key: str, last_year: int, scope_names: dict[str, str], scope: str) -> dict | None:
    """Szacunek: ile świadczeniodawca rozliczył z NFZ w obszarze kontroli w okresie objętym kontrolą."""
    if not area["periods"]:
        return None
    months = covered_months(area["periods"])
    if "jgp" in area:
        basis, codes = "jgp", area["jgp"]
        rows = part[part["jgp"].isin(codes)]
        names = codes
        weights = [month_weights(code, key) for code in codes]
    elif area["scopes"]:
        basis, codes = "zakres", area["scopes"]
        rows = part[part["Kod_zakresu"].isin(codes)]
        names = [scope_name(scope, code, scope_names) for code in codes]
        weights = []
    else:
        basis, codes, rows, names, weights = "umowa", [], part, [], []
    by_year = rows.groupby("year")["value"].sum()
    value, stays, years, missing, partial = 0.0, 0.0, [], [], False
    for year in sorted(months):
        chosen = months[year]
        if year not in by_year.index or year >= last_year:
            missing.append(year)
            continue
        full = float(by_year[year])
        # Udział miesięcy: według hospitalizacji w grupach (gdy są), inaczej równo.
        monthly = [sum(w.get(year, [0.0] * 12)[m] for w in weights) for m in range(12)] if weights else []
        share = (sum(monthly[m - 1] for m in chosen) / sum(monthly)) if monthly and sum(monthly) else len(chosen) / 12
        if monthly:
            stays += sum(monthly[m - 1] for m in chosen)
        if len(chosen) < 12:
            partial = True
        value += full * share
        years.append([year, round(full), sorted(chosen)])
    if not years:
        return {"basis": basis, "codes": codes, "names": names, "value": None, "hospitalizations": None, "years": [],
                "missingYears": missing, "estimated": False}
    return {"basis": basis, "codes": codes, "names": names, "value": round(value),
            "hospitalizations": round(stays) if weights else None, "years": years, "missingYears": missing, "estimated": partial}


def build_cards(by_hospital: dict[str, list], keys: list[str]) -> dict:
    keys = [key for key in keys if key in by_hospital]
    settlements, last_year = read_settlements(keys)
    scope_names = settlements.drop_duplicates("Kod_zakresu").set_index("Kod_zakresu")["Nazwa_zakresu"].str.strip().to_dict()
    out: dict[str, dict] = {}
    for key in keys:
        part = settlements[settlements["key"] == key]
        totals = part.groupby("year")["value"].sum()
        controls = []
        for row in sorted(by_hospital[key], key=lambda r: day(r[C_END]) or "", reverse=True):
            scope = text(row[C_SCOPE])
            area_list = areas(scope)
            estimates = [e for e in (estimate(area, part, key, last_year, scope_names, scope) for area in area_list) if e]
            amount = row[C_AMOUNT]
            controls.append({
                "id": text(row[C_NUM]), "unit": unit_name(row[C_UNIT]), "start": day(row[C_START]), "end": day(row[C_END]),
                "grade": text(row[C_GRADE]), "subject": text(row[C_SUBJECT]), "topic": text(row[C_TOPIC]).rstrip("."),
                "scope": scope, "findings": findings(row[C_FINDINGS]), "recommendations": recommendations(row[C_RECOMMENDATIONS]),
                "amount": None if pd.isna(amount) else round(float(amount), 2),
                "periods": [list(p) for area in area_list for p in area["periods"] if p],
                "estimates": estimates,
            })
        out[key] = {
            "nfz": [[int(year), round(float(value)), int(year < last_year)] for year, value in totals.items()],
            "controls": controls,
        }
    return {"version": 1, "source": "NFZ, Departament Kontroli; zestawienie świadczeń NFZ", "hospitals": out}


def build_checks(report: dict, pending: list, settlements: pd.DataFrame, last_year: int, scope_names: dict[str, str]) -> list[list]:
    """Wiersze „checks”: kontrole szpitali z kodami (grupy JGP albo zakresy umowy) i szacunek kwoty w tych kodach."""
    index = {row[0]: i for i, row in enumerate(report["rows"])}
    parts = dict(tuple(settlements.groupby("key")))
    out: list[list] = []
    for id_, key, row in pending:
        scope = text(row[C_SCOPE])
        found = [e for e in (estimate(area, parts.get(key, settlements.iloc[:0]), key, last_year, scope_names, scope)
                             for area in areas(scope)) if e]
        # Tylko kontrole z kodami: cała umowa nie mówi, ile szpital rozliczył w tym, co sprawdzano.
        if not found or any(e["basis"] == "umowa" for e in found):
            continue
        priced = [e for e in found if e["value"] is not None]
        if not priced:
            continue
        years = [y for e in priced for y, _value, _months in e["years"]]
        stays = [e["hospitalizations"] for e in priced if e["hospitalizations"] is not None]
        out.append([
            index[id_], 0 if all(e["basis"] == "jgp" for e in found) else 1, sum(e["value"] for e in priced),
            sum(stays) if stays and len(stays) == len(priced) else None, min(years), max(years),
            int(len(priced) < len(found) or any(e["missingYears"] for e in priced)),
        ])
    return sorted(out)


def clinic_places(report: dict) -> list[list]:
    """Punkty miast kontroli poradni specjalistycznych (AOS, podmiot bez szpitala) spoza słownika cities-map.json.gz.

    Miasto z Wikidata (cache build_cities_map.py) o tej nazwie: w województwie wydziału kontroli (numer rzymski wydziału =
    kod OW NFZ), inaczej jedyne o tej nazwie w kraju. Bez cache albo granic województw — bez punktów."""
    if not TOWNS.exists() or not REGIONS.exists():
        return []
    from build_cities_map import inside, towns
    from build_regions_map import lonlat, project_regions

    with gzip.open(CITIES, "rt", encoding="utf-8") as handle:
        known = {row[0] for row in json.load(handle)["cities"]}
    aos, columns = report["kinds"].index("ambulatoryjna opieka specjalistyczna"), report["columns"]
    col = {name: i for i, name in enumerate(columns)}
    wanted: dict[str, set[str]] = {}
    for row in report["rows"]:
        if row[col["kind"]] == aos and row[col["hospital"]] is None and row[col["name"]] and row[col["city"]]:
            name = row[col["city"]].upper()
            if name not in known:
                wanted.setdefault(name, set()).add(unit_ow(report["units"][row[col["unit"]]]))
    if not wanted:
        return []
    projected, to_box, _height = project_regions(json.loads(REGIONS.read_text(encoding="utf-8"))["features"])
    found: dict[str, list[tuple[str, float, float]]] = {}
    for town in towns(TOWNS).values():
        name = town["name"].upper()
        if name not in wanted:
            continue
        lon, lat = (float(v) for v in town["coord"].removeprefix("Point(").removesuffix(")").split())
        point = lonlat(lon, lat)
        ow = next((code for code, _, rings in projected if any(inside(point, ring) for ring in rings)), None)
        if ow:
            found.setdefault(name, []).append((ow, *to_box(*point)))
    out = []
    for name, ows in sorted(wanted.items()):
        candidates = found.get(name, [])
        matched = [c for c in candidates if c[0] in ows] or (candidates if len(candidates) == 1 else [])
        if matched:
            out.append([name, round(matched[0][1], 1), round(matched[0][2], 1)])
    return out


ROMAN = {"I": 1, "V": 5, "X": 10}


def unit_ow(unit: str) -> str:
    """„Terenowy Wydział Kontroli XI w Gdańsku” → „11” (numer wydziału = kod OW NFZ); bez numeru — „”."""
    match = re.search(r"\b([IVX]+)\b", unit)
    if not match:
        return ""
    values = [ROMAN[c] for c in match.group(1)]
    return f"{sum(-v if i + 1 < len(values) and v < values[i + 1] else v for i, v in enumerate(values)):02d}"


def latest_source() -> Path | None:
    files = sorted(SOURCE_DIR.glob("szczegolowe_informacje_o_wynikach_kontroli_*.xlsx"),
                   key=lambda p: int(re.search(r"_(\d+)\.xlsx$", p.name).group(1)) if re.search(r"_(\d+)\.xlsx$", p.name) else 0)
    return files[-1] if files else None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=None, help="wydanie rejestru kontroli (xlsx)")
    parser.add_argument("--all", action="store_true", help="zakładka „Kontrole” dla wszystkich szpitali z kartą, nie tylko próby")
    args = parser.parse_args()
    source = args.source or latest_source()
    if not source or not source.exists():
        print(f"Brak pliku kontroli w {SOURCE_DIR.relative_to(ROOT)} — zostawiam pliki z repozytorium")
        return
    new = read_new(source)
    old = read_old(source, set(new[C_NUM].str.strip()))
    regon_key = read_providers()
    report, by_hospital, pending = build_report(new, old, regon_key)
    report["edition"] = source.stem.rsplit("_", 1)[-1]
    report["places"] = clinic_places(report)
    if SETTLEMENTS.exists():
        settlements, last_year = read_settlements(sorted({key for _id, key, _row in pending}))
        scope_names = settlements.drop_duplicates("Kod_zakresu").set_index("Kod_zakresu")["Nazwa_zakresu"].str.strip().to_dict()
        report["checks"] = build_checks(report, pending, settlements, last_year, scope_names)
    size = write_json_gz(REPORT_OUT, report)
    print(f"{REPORT_OUT.relative_to(ROOT)}: {len(report['rows'])} kontroli, {len(report['hospitals']['rows'])} szpitali, "
          f"{len(report['places'])} miast poradni spoza słownika, "
          f"{len(report.get('checks', []))} z szacunkiem, {size / 1024:.0f} KB")
    if not SETTLEMENTS.exists():
        print(f"Brak {SETTLEMENTS.name} — zostawiam {CARDS_OUT.relative_to(ROOT)}")
        return
    cards = [key for key, _slug, _kind in json.loads(CARDS.read_text(encoding="utf-8"))["pages"]]
    keys = cards if args.all else [key for key in PILOT_HOSPITALS if key in cards]
    data = build_cards(by_hospital, keys)
    size = write_json_gz(CARDS_OUT, data)
    print(f"{CARDS_OUT.relative_to(ROOT)}: {len(data['hospitals'])} szpitali, {size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
