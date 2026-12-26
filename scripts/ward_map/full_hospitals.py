"""Szpital i oddział na mapie oddziałów: wspólna reguła (czyta ją ward_counts.py). Własność i sieć szpitali (PSZ) nie decydują.

Oddział rozpoznajemy po kodzie. Placówka ma oddział, gdy NFZ zapłacił jej za hospitalizacje na nim i spełnia jeden z warunków:
- rejestr RPWDL ma w tym OW oddział o tym samym kodzie z łóżkami, czynny w roku danych (leczenie jednego dnia ma w rejestrze
  osobny kod 4670, więc sam ośrodek jednego dnia nie przechodzi), albo
- umowa obejmuje zwykłą hospitalizację: nazwa zakresu nie mówi „hospitalizacja planowa” ani „zespół chirurgii jednego dnia”.
  Decyduje nazwa, nie końcówka kodu: 131 w okulistyce to zabiegi planowe, a w chirurgii zwykła hospitalizacja.
W innym przypadku liczy się jak placówka bez oddziału.

Na mapie są placówki, które mają co najmniej jeden oddział z rejestru (jak wyżej, dowolna specjalizacja). Gdy rejestr nie ma
pasującego oddziału (inny NIP albo kod), zostają szpitale ze zwykłą hospitalizacją, które są w PSZ albo mają co najmniej
MIN_URGENT przyjęć nagłych, oraz porodówki (co najmniej MIN_BIRTHS porodów w roku).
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
ONE_DAY_WARDS = {"4670", "4671"}  # RPWDL: oddział leczenia jednego dnia
YEAR_START = "2025-01-01"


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


def registered_wards(root: Path = ROOT) -> dict:
    """`OW|NIP` → kody oddziałów z łóżkami w RPWDL, czynnych w roku danych albo później (bez oddziałów jednego dnia)."""
    rows = lambda name: csv.DictReader(open(root / f"data/rpwdl/{name}.csv", encoding="utf-8"), delimiter=";")
    nip = {r["ID Księgi"]: r["NIP"] for r in rows("podmioty")}; wards = defaultdict(set)
    for r in rows("komorki"):
        code, end, beds = r["kodResortVIII"], r["Data zakończenia działalności komórki"], r["Liczba łóżek ogółem"]
        if not code.startswith("4") or code in ONE_DAY_WARDS or (end != "NULL" and end < YEAR_START): continue
        if beds.isdigit() and int(beds) > 0 and r["Teryt"][:2].isdigit(): wards[f"{int(r['Teryt'][:2]) // 2:02d}|{nip.get(r['ID Księgi'], '')}"].add(code)
    return wards


def is_full(registered: bool, in_psz: bool, total: int, ordinary_count: int, urgent: int, births: int) -> bool:
    return registered or births >= MIN_BIRTHS or (ordinary_count > 0 and (in_psz or urgent / total >= MIN_URGENT))


def full_hospitals(jgp: dict, registry: dict, root: Path = ROOT, source: str = "data/hospitalizacje_2025.csv") -> set:
    """Klucze `OW|NIP` szpitali na mapie („<5” = 1, jak na całej mapie). `jgp`: kod produktu → grupa JGP, `registry`: registered_wards()."""
    psz = {row[0] for row in json.load(gzip.open(root / "public/data/psz.json.gz"))["rows"]}
    acc = defaultdict(Counter); paid = defaultdict(set)
    with open(root / source, encoding="utf-8") as f:
        rows = csv.reader(f, delimiter=";"); header = next(rows); product = header.index("KOD_PRODUKTU_JEDNOSTKOWEGO")
        for r in rows:
            n = 1 if r[11] == "<5" else int(r[11]); key = f"{r[2]}|{r[3]}"; a = acc[key]
            a["total"] += n
            if "." in r[4]: paid[key].add(r[4].split(".")[1])
            if ordinary(r[4]): a["ordinary"] += n
            if r[6] in URGENT: a["urgent"] += n
            if jgp.get(r[product]) in BIRTH: a["births"] += n
    return {key for key, a in acc.items()
            if is_full(bool(registry.get(key, set()) & paid[key]), key.split("|")[1] in psz, a["total"], a["ordinary"], a["urgent"], a["births"])}
