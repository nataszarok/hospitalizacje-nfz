"""Pełnoprawny szpital i zwykły oddział: wspólna reguła mapy oddziałów (czyta ją ward_counts.py).

Umowę NFZ na leczenie szpitalne mają też kliniki planowe i ośrodki jednego dnia. Dla pacjenta to nie jest „najbliższy oddział”,
więc na mapie zostają tylko szpitale, które w danym OW NFZ:
- mają zwykłą hospitalizację i są w sieci szpitali (PSZ), albo
- mają zwykłą hospitalizację i co najmniej MIN_URGENT przyjęć nagłych (np. ośrodki kardiologii inwazyjnej z dyżurem), albo
- przyjmują porody (co najmniej MIN_BIRTHS w roku): porodówka działa całą dobę, także z umową „planową”.

Zwykła hospitalizacja: zakres umowy, którego nazwa w umowach NFZ nie mówi „hospitalizacja planowa” ani „zespół chirurgii jednego
dnia”. Decyduje nazwa, nie końcówka kodu: 131 w okulistyce to zabiegi planowe, a w chirurgii zwykła hospitalizacja.
Szpital, który ma w danej specjalizacji tylko zakresy planowe albo jednego dnia, liczy się jak szpital bez oddziału.
"""
import csv, gzip, json, re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLANNED_NAME = re.compile(r"HOSPITALIZACJA PLANOWA|CHIRURGII JEDNEGO DNIA")
PLANNED_SUFFIX = {"031", "032", "071", "931", "932"}  # zapas: zakres, którego nie ma w pobranych umowach
CODE = re.compile(r"03\.\d{4}\.\d{3}\.\d\d")
BIRTH = {"N01", "N02", "N03", "N09", "N11", "N13"}
URGENT = {"2", "3"}  # KOD_TRYBU_PRZYJECIA: zespół ratownictwa medycznego, inne przypadki nagłe
MIN_URGENT = 0.05
MIN_BIRTHS = 50


def read_scope_names(root: Path = ROOT) -> dict:
    """Kod zakresu umowy → nazwa, z cache umów NFZ (data/nfz_umowy/, scripts/nfz_contracts.py)."""
    names = {}

    def walk(node):
        values = list(node.values()) if isinstance(node, dict) else node if isinstance(node, list) else []
        texts = [v for v in values if isinstance(v, str)]
        code = next((v for v in texts if CODE.fullmatch(v)), None)
        if code: names.setdefault(code, max((v for v in texts if v != code), key=len, default="").upper())
        for value in values: walk(value)

    for path in sorted((root / "data/nfz_umowy").glob("*.json")): walk(json.loads(path.read_text(encoding="utf-8")))
    assert names, "brak umów w data/nfz_umowy — uruchom scripts/build_nfz_contracts.py --fetch"
    return names


SCOPE_NAMES = read_scope_names()


def ordinary(contract_code: str) -> bool:
    """Zakres umowy (np. 03.4610.030.02) to zwykła hospitalizacja."""
    parts = contract_code.split(".")
    if len(parts) < 3: return False
    name = SCOPE_NAMES.get(contract_code)
    return not PLANNED_NAME.search(name) if name else parts[2] not in PLANNED_SUFFIX


def is_full(in_psz: bool, total: int, ordinary_count: int, urgent: int, births: int) -> bool:
    return births >= MIN_BIRTHS or (ordinary_count > 0 and (in_psz or urgent / total >= MIN_URGENT))


def full_hospitals(jgp: dict, root: Path = ROOT, source: str = "data/hospitalizacje_2025.csv") -> set:
    """Klucze `OW|NIP` pełnoprawnych szpitali („<5” = 1, jak na całej mapie). `jgp`: kod produktu → grupa JGP."""
    psz = {row[0] for row in json.load(gzip.open(root / "public/data/psz.json.gz"))["rows"]}
    acc = defaultdict(Counter)
    with open(root / source, encoding="utf-8") as f:
        rows = csv.reader(f, delimiter=";"); header = next(rows); product = header.index("KOD_PRODUKTU_JEDNOSTKOWEGO")
        for r in rows:
            n = 1 if r[11] == "<5" else int(r[11]); a = acc[f"{r[2]}|{r[3]}"]
            a["total"] += n
            if ordinary(r[4]): a["ordinary"] += n
            if r[6] in URGENT: a["urgent"] += n
            if jgp.get(r[product]) in BIRTH: a["births"] += n
    return {key for key, a in acc.items() if is_full(key.split("|")[1] in psz, a["total"], a["ordinary"], a["urgent"], a["births"])}
