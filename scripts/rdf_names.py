"""Hospital names and legal forms from registers (KRS, RDF), shared by the finance report and the RDF mockups.

pretty(): a register name (CAPITALS, full legal forms) in the form used on the site; short_form(): SP ZOZ / spółka / instytut.
Name and city corrections written by hand: scripts/rdf_makieta/nazwy.csv (krs, nazwa, miasto), read by name_fixes().
"""
from __future__ import annotations

import csv
import re
from pathlib import Path

NAME_FIXES = Path(__file__).resolve().parent / "rdf_makieta" / "nazwy.csv"

KEEP_UPPER = {"SP", "ZOZ", "SPZOZ", "ZZOZ", "SPZZOZ", "SPZPZOZ", "USK", "UM", "PUM", "WUM", "II", "III", "IV", "S.A.",
              "MSWIA", "SZPZOZ", "PCK", "EMC", "ICZ"}
LOWER = {"w", "i", "im.", "z", "nr", "na", "dla", "we", "o.o.", "sp.", "prof.", "dr", "dr.", "ks.", "św.", "pod",
         "wezwaniem", "sp.k.", "med.", "gen.", "dra", "hab.", "nad", "imienia", "sierżanta", "upadłości",
         "restrukturyzacji", "likwidacji"}


def read_csv(path: Path) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def pretty(name: str) -> str:
    """Nazwa z rejestru (WIELKIE LITERY, pełne formy prawne) w formie do karty."""
    name = re.sub(r"\s+", " ", name.replace('"', "")).strip()
    name = re.sub(r"\b(IM|DR|PROF|ŚW|GEN)\.(?=\w)", r"\1. ", name, flags=re.I)  # „IM.DR” -> „IM. DR”
    name = re.sub(r"(?<=\s)([A-ZĄĆĘŁŃÓŚŹŻ])\.(?=[A-ZĄĆĘŁŃÓŚŹŻ][^\W\d]{2})", r"\1. ", name)  # inicjał imienia: „J.DIETLA” -> „J. DIETLA”
    name = re.sub(r"(?<=[SC]KO|ZKO|ZNO)\s+-\s+(?=\w)", "-", name, flags=re.I)  # „KUJAWSKO - POMORSKIE”, „GINEKOLOGICZNO - POŁOŻNICZY” -> bez spacji
    name = re.sub(r"(?<=[^\W\d]),(?=[^\W\d])", ", ", name)  # „GERIATRII,REUMATOLOGII” -> „GERIATRII, REUMATOLOGII”
    name = re.sub(r"\s*-\s*(?=SPÓŁKA )", " ", name, flags=re.I)  # „BRZEZINACH-SPÓŁKA” -> „BRZEZINACH SPÓŁKA”
    for long, short in (
        (r"SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ", "SP ZOZ"),
        (r"SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ", "sp. z o.o."),
        (r"SPÓŁKA AKCYJNA", "S.A."),
        (r"SPÓŁKA KOMANDYTOWA", "sp.k."),
        (r"SAMODZIELNY PUBLICZNY ZESPÓŁ ZAKŁADÓW OPIEKI ZDROWOTNEJ", "SPZZOZ"),
        (r"SAMODZIELNY PUBLICZNY ZESPÓŁ OPIEKI ZDROWOTNEJ", "SPZOZ"),
        (r"SAMODZIELNY ZESPÓŁ PUBLICZNYCH ZAKŁADÓW OPIEKI ZDROWOTNEJ", "SZPZOZ"),
        (r"UNIWERSYTETU MEDYCZNEGO", "UM"),
        (r"^SP ZOZ (?=UNIWERSYTECKI)", ""),
        (r"\s*-\s*SP ZOZ|-SP ZOZ", " SP ZOZ"),
        (r"MINISTERSTWA SPRAW WEWNĘTRZNYCH I ADMINISTRACJI", "MSWiA"),
    ):
        name = re.sub(long, short, name, flags=re.I)
    out = []
    for i, word in enumerate(name.split(" ")):
        if re.fullmatch(r"(\w\.){2,}\w+", word):  # skrótowiec z kropkami: „G.V.M.CARINT” zostaje bez zmian
            out.append(word.upper())
        elif word.upper() in KEEP_UPPER:
            out.append("MSWiA" if word.upper() == "MSWIA" else word.upper())
        elif i and out[-1].lower() == "nr" and re.fullmatch(r"[IVX]+", word, flags=re.I):  # „NR I” -> „nr I”
            out.append(word.upper())
        elif word.lower() in LOWER and i:
            out.append(word.lower())
        else:
            out.append("-".join(part[:1].upper() + part[1:].lower() for part in word.split("-")))
    return re.sub(r"\s+-\s+(?=sp\. z o\.o\.)", " ", " ".join(out).replace("Sp. z o.o.", "sp. z o.o."))  # „Olecku - sp. z o.o.”


def short_form(form: str) -> str:
    form = form.lower()
    if "samodzieln" in form or form == "sp zoz":
        return "SP ZOZ"
    if "instytut" in form:
        return "instytut"
    if "spółka" in form:
        return "spółka"
    return form or "—"


def name_fixes(path: Path = NAME_FIXES) -> dict[str, dict]:
    """KRS -> poprawiona nazwa i miasto (puste pole = bez poprawki)."""
    return {row["krs"]: row for row in read_csv(path)} if path.exists() else {}
