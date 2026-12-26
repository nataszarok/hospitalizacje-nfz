"""Dane makiety mapy oddziałów (docs/mapa-oddzialow.html): 2025, <5 = 1 (metoda konserwatywna, jak na stronie; od 3.12.2026, wcześniej 2)."""
import csv, gzip, json, math, sys, collections
from pathlib import Path

ROOT = Path(sys.argv[1])
OUT = Path(sys.argv[2])
sys.path.insert(0, str(ROOT / "scripts"))
from build_regions_map import OW_BY_NAME, normalize, polygons  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parent))
from full_hospitals import full_hospitals, ordinary, registered_wards  # noqa: E402

jgp = {r["KOD_PRODUKTU_JEDNOSTKOWEGO"]: r["KOD_JGP"] for r in csv.DictReader(open(ROOT / "data/kody_produktu_jgp.csv", encoding="utf-8-sig"))}
names = json.load(gzip.open(ROOT / "build-data/hospitals/structure.json.gz"))["names"]
fac = json.load(open(ROOT / "public/data/hospitalizations/facilities/index.json"))["facilities"]
prov_name = {f"{ow}|{nip}": (name, city) for ow, nip, name, city in fac}
regions = json.load(gzip.open(ROOT / "public/data/regions-map.json.gz"))
cities = {c[0]: (c[2], c[3]) for c in json.load(gzip.open(ROOT / "public/data/cities-map.json.gz"))["cities"]}

BIRTH = {"N01", "N02", "N03", "N09", "N11", "N13"}
GYN = {c for c in set(jgp.values()) if c.startswith("M")}
# Grupy pacjentów jak w population.json.gz: płeć × wiek (pliki hospitalizacji: PLEC_PACJENTA, GRUPA_WIEKOWA_PACJENTA)
AGES = ["0-17", "18-44", "45-64", "65 i wiecej"]
def group_of(sex, age): return (0 if sex == "M" else 4) + AGES.index(age)
PRESETS = {
    "ozw": dict(label="Zawał (OZW) poza kardiologią", ward_label="Kardiologia",
                O=lambda w: w.startswith("410"), skip=("4101", "4107"), J={"E10", "E11", "E12G", "E15", "E16", "E17G"}, J_label="Ostry zespół wieńcowy (E10–E17G)", rel="poza"),
    "neurochirurgia": dict(label="Gdzie jest neurochirurgia", ward_label="Neurochirurgia",
                           O=lambda w: w == "4570", skip=("4571",), J=None, J_label=None, rel="na"),
    # Zakresy neurochirurgii (grudzień 2026). Kręgosłup z H55 (zabiegi przezskórne, głównie termolezja; decyzja
    # autora z 26.12.2026), bez stymulatorów A04, HK11 (jedna grupa obejmuje rdzeń, mózg i nerwy). Mózg: zabiegi wewnątrzczaszkowe, stymulacja mózgu
    # i wewnątrznaczyniowe leczenie krwotocznych chorób naczyń mózgu.
    "neurochirurgia_kregoslup": dict(label="Gdzie wykonuje się zabiegi na kręgosłupie", ward_label="Neurochirurgia", O=lambda w: w == "4570", skip=("4571",),
                                     J={"H51", "H52", "H53", "H55", "A22", "A23", "A24", "A27"}, J_label="Zabiegi na kręgosłupie", rel="na"),
    "neurochirurgia_mozg": dict(label="Gdzie operuje się mózg", ward_label="Neurochirurgia", O=lambda w: w == "4570", skip=("4571",),
                                J={"A01", "A02", "A03", "A05", "A11", "A11O", "A12", "A13", "A14", "Q31", "Q32", "Q33"}, J_label="Zabiegi na mózgu", rel="na"),
    "kardiologia": dict(label="Gdzie jest kardiologia", ward_label="Kardiologia",
                        O=lambda w: w.startswith("410"), skip=("4101", "4107"), J=None, J_label=None, rel="na"),
    "laryngologia": dict(label="Gdzie jest laryngologia", ward_label="Laryngologia",
                         O=lambda w: w in ("4610", "4611"), J=None, J_label=None, rel="na"),
    "porody": dict(label="Gdzie są porody", ward_label="Położnictwo",
                   O=lambda w: w in ("4450", "4456", "4458"), J=BIRTH, J_label="Porody (N01–N03, N09, N11, N13)", rel="all"),
    "ginekologia": dict(label="Gdzie jest ginekologia", ward_label="Ginekologia",
                        O=lambda w: w in ("4450", "4452", "4460"), J=GYN, J_label="Ginekologia (JGP M)", rel="all"),
    "ortopedia": dict(label="Gdzie jest chirurgia urazowo-ortopedyczna", ward_label="Chirurgia urazowo-ortopedyczna",
                      O=lambda w: w in ("4580", "4581"), J=None, J_label=None, rel="na"),
    # Endoprotezy rozliczane w osobnych zakresach umów, poza ryczałtem: 991 — „finansowane odrębnie w PSZ”, 230 i 231 — szpitale spoza
    # tego trybu. Bez zakresu 999.17 (endoprotezy sprawozdawane w ryczałcie, głównie bark i łokieć). „contracts” zawęża J do kodów umów.
    "ortopedia_endoprotezy": dict(label="Gdzie wszczepia się endoprotezy", ward_label="Chirurgia urazowo-ortopedyczna", O=lambda w: w in ("4580", "4581"),
                                  J={"H01", "H02", "H09", "H10", "H11", "H13", "H14", "H15", "H16", "H17", "H18", "H19"}, J_label="Endoprotezy nielimitowane", rel="na",
                                  contracts={f"03.{w}.{k}.02" for w in ("4580", "4581") for k in ("991", "230", "231")}),
    # Grupa A (oddziały podstawowe, ponad 150 szpitali w RPWDL), grudzień 2026
    "interna": dict(label="Gdzie są choroby wewnętrzne", ward_label="Choroby wewnętrzne", O=lambda w: w == "4000", J=None, J_label=None, rel="na"),
    "chirurgia": dict(label="Gdzie jest chirurgia ogólna", ward_label="Chirurgia ogólna", O=lambda w: w == "4500", skip=("4501",), J=None, J_label=None, rel="na"),
    "pediatria": dict(label="Gdzie jest pediatria", ward_label="Pediatria", O=lambda w: w == "4401", J=None, J_label=None, rel="na"),
    "neonatologia": dict(label="Gdzie jest neonatologia", ward_label="Neonatologia", O=lambda w: w == "4421", J=None, J_label=None, rel="na"),
    "neurologia": dict(label="Gdzie jest neurologia", ward_label="Neurologia", O=lambda w: w == "4220", skip=("4221",), J=None, J_label=None, rel="na"),
    "urologia": dict(label="Gdzie jest urologia", ward_label="Urologia", O=lambda w: w == "4640", skip=("4641",), J=None, J_label=None, rel="na"),
    "okulistyka": dict(label="Gdzie jest okulistyka", ward_label="Okulistyka", O=lambda w: w in ("4600", "4601"), J=None, J_label=None, rel="na"),
    # Warianty oddziału (drugie pole panelu, `variant`) według wieku pacjenta, nie kodu oddziału (grudzień 2026):
    # oddział = kod dla dorosłych albo dla dzieci; „age” zawęża hospitalizacje do pacjentów 18+ albo 0–17; typowe świadczenia (tJ)
    # bierze z całego oddziału („base”). Wariant dla dzieci: r[8] = 2, gdy szpital ma oddział dla dzieci („kids_ward”) — kolor kropki.
    # Wariant dla dzieci tylko tam, gdzie oddziały dla dorosłych leczą dużo dzieci (2025: laryngologia 41%, okulistyka 27%,
    # ortopedia 20%); w chirurgii, neurologii i kardiologii ≤ 2%, więc wariant byłby mapą oddziałów dla dzieci.
    "ortopedia_dorosli": dict(label="Gdzie leczy się dorosłych: chirurgia urazowo-ortopedyczna", ward_label="Chirurgia urazowo-ortopedyczna",
                              variant="Dla dorosłych (18+)", O=lambda w: w in ("4580", "4581"), J=None, J_label=None, rel="na", age="adult", base="ortopedia"),
    "ortopedia_dzieci": dict(label="Gdzie leczy się dzieci: chirurgia urazowo-ortopedyczna", ward_label="Chirurgia urazowo-ortopedyczna",
                             variant="Dla dzieci (0–17)", O=lambda w: w in ("4580", "4581"), J=None, J_label=None, rel="na", age="kid", base="ortopedia", kids_ward=("4581",)),
    "laryngologia_dzieci": dict(label="Gdzie leczy się dzieci: laryngologia", ward_label="Laryngologia",
                                variant="Dla dzieci (0–17)", O=lambda w: w in ("4610", "4611"), J=None, J_label=None, rel="na", age="kid", base="laryngologia", kids_ward=("4611",)),
    "okulistyka_dzieci": dict(label="Gdzie leczy się dzieci: okulistyka", ward_label="Okulistyka",
                              variant="Dla dzieci (0–17)", O=lambda w: w in ("4600", "4601"), J=None, J_label=None, rel="na", age="kid", base="okulistyka", kids_ward=("4601",)),
}
# Opcjonalnie tylko wybrane pytania (3. argument, np. „ortopedia”): wynik dołącza pack_mock.py --merge do danych w makiecie,
# bez zmiany numerów placówek i wierszy pytań, które już są (pliki data/routing/ward-map/tables/<pytanie>.js wskazują wiersze).
# Liczymy zawsze wszystkie pytania (warianty biorą typowe świadczenia z całego oddziału), zapisujemy tylko wybrane.
SELECT = set(sys.argv[3].split(",")) if len(sys.argv) > 3 else set(PRESETS)
def in_scope(p, contract, code): return code in p["J"] and (not p.get("contracts") or contract in p["contracts"])
def age_ok(p, kid): return p.get("age") is None or (p["age"] == "kid") == kid
# „skip”: oddziały dla dzieci w pytaniach bez wariantu dla dzieci (kardiologia, neurologia, chirurgia…). Ich hospitalizacji
# nie liczymy ani na oddziale, ani poza nim (typowe świadczenia), więc szpital dziecięcy nie jest „najbliższym oddziałem”
# dla dorosłych i nie przejmuje ich w symulacji zamknięcia (grudzień 2026; wcześniej kod 4101 liczył się jak kardiologia).
def skipped(p, w): return w in p.get("skip", ())

def n(v): return 1 if v == "<5" else int(v)  # „<5” = 1: metoda konserwatywna portalu (zaniża; pełne liczby ma zestawienie świadczeń NFZ)

# placówka × oddział × (J preset?) → hosp
data = {k: collections.defaultdict(lambda: collections.defaultdict(int)) for k in PRESETS}  # preset -> prov -> ward -> J hosp
oall = {k: collections.defaultdict(int) for k in PRESETS}
profile_by = {k: collections.defaultdict(lambda: [0] * 8) for k in PRESETS}  # preset -> prov -> płeć × wiek

owards = {k: set() for k in PRESETS}; owards_by = {k: collections.defaultdict(set) for k in PRESETS}  # hospitalizacje kraju według płci i wieku (miara „wolumenu” pytania)
# Pytania o oddział: „typowe świadczenia oddziału” = grupy JGP, które w kraju w ≥ 60% rozliczono na tym oddziale (≥ 200 hospitalizacji).
# Pozwalają pokazać szpitale, które rozliczają te świadczenia poza oddziałem (np. neurochirurgię na ortopedii). Pole „Gdzie rozliczone”.
TYP_SHARE, TYP_MIN = 0.6, 200
REGISTRY = registered_wards(ROOT); FULL = full_hospitals(jgp, REGISTRY, ROOT)
regular = {k: set() for k in PRESETS}  # szpitale z oddziałem pytania: kod w RPWDL z łóżkami albo zwykła hospitalizacja (full_hospitals.py)
agg = collections.Counter(); code_tot = collections.Counter(); code_on = {k: collections.Counter() for k in PRESETS}
with open(ROOT / "data/hospitalizacje_2025.csv", encoding="utf-8") as f:
    r = csv.reader(f, delimiter=";"); next(r)
    for row in r:
        w = row[4].split(".")[1] if "." in row[4] else "?"
        key = f"{row[2]}|{row[3]}"; code = jgp.get(row[5]); h = n(row[11]); kid = row[9] == "0-17"
        if code: agg[(key, w, code, kid)] += h; code_tot[code] += h
        for pid, p in PRESETS.items():
            if not age_ok(p, kid) or skipped(p, w): continue
            if p["O"](w):
                if w in REGISTRY.get(key, ()) or ordinary(row[4]) or pid == "porody": regular[pid].add(key)  # porodówka działa całą dobę, także z umową planową
                oall[pid][key] += h; owards[pid].add(w); owards_by[pid][key].add(w)
                if code and not p["J"]: code_on[pid][code] += h
            if p["J"] and in_scope(p, row[4], code): data[pid][key][w] += h
            if in_scope(p, row[4], code) if p["J"] else p["O"](w): profile_by[pid][key][group_of(row[8], row[9])] += h

# Profil pacjentów (wagi mieszkańców i „pacjentów rocznie”): tylko hospitalizacje, które mapa liczy — bez ośrodków jednego dnia.
profile = {pid: [sum(v[g] for k, v in profile_by[pid].items() if k in FULL and (p["J"] or k in regular[pid])) for g in range(8)] for pid, p in PRESETS.items()}

TYP = {}
for pid, p in PRESETS.items():
    if p["J"]: continue
    if p.get("base"): continue
    TYP[pid] = {c for c, v in code_on[pid].items() if v >= TYP_MIN and v / code_tot[c] >= TYP_SHARE}
for pid, p in PRESETS.items():
    if p.get("base"): TYP[pid] = TYP[p["base"]]
for (key, w, code, kid), h in agg.items():
    for pid, typ in TYP.items():
        if code in typ and age_ok(PRESETS[pid], kid) and not skipped(PRESETS[pid], w): data[pid][key][w] += h
print("typowe świadczenia:", {pid: len(t) for pid, t in TYP.items()})

# Porody w programie KOC (koordynowana opieka nad kobietą w ciąży): NFZ płaci za ciążę, poród i noworodka zakresem
# „świadczenia kontraktowane odrębnie” 11.1450.x00.02, więc te porody NIE trafiają do danych o hospitalizacjach (brak grup N).
# Reguła: podmiot z planem KOC w umowie na 2025 (API NFZ „Umowy”, cache data/nfz_umowy/) i z oddziałem położniczym w RPWDL
# (4450, 4456, 4458) — porody = łóżka położnicze × mediana porodów na łóżko w szpitalach z grupami N. Oznaczenie: r[8] = 1.
# Szpitale z oddziałem noworodkowym bez porodów (np. dziecięce) nie są porodówkami i nie trafiają na mapę.
KOC_CODES = ("11.1450.000.02", "11.1450.100.02")
pod = {r["ID Księgi"]: r["NIP"] for r in csv.DictReader(open(ROOT / "data/rpwdl/podmioty.csv", encoding="utf-8"), delimiter=";")}
mat_beds = collections.defaultdict(int)
for r in csv.DictReader(open(ROOT / "data/rpwdl/komorki.csv", encoding="utf-8"), delimiter=";"):
    if r["kodResortVIII"] in ("4450", "4456", "4458") and r["Data zakończenia działalności komórki"] == "NULL":
        mat_beds[f"{int(r['Teryt'][:2]) // 2:02d}|{pod.get(r['ID Księgi'], '')}"] += int(r["Liczba łóżek ogółem"] or 0)
def koc_2025(key):
    ow, nip = key.split("|"); path = ROOT / f"data/nfz_umowy/{ow}_{nip}.json"
    if not path.exists(): return 0.0
    years = json.loads(path.read_text(encoding="utf-8")).get("years", {})
    return sum(pl[3] or 0 for c in years.get("2025", []) for pl in c.get("plans", []) if pl[0] in KOC_CODES)
births = {k: sum(v.values()) for k, v in data["porody"].items()} if "porody" in PRESETS else {}
per_bed = sorted(births[k] / mat_beds[k] for k in births if births[k] > 0 and mat_beds.get(k, 0) > 0) or [0]
PER_BED = per_bed[len(per_bed) // 2]
KOC = set(); koc_zl = 0.0
for k, beds in (mat_beds.items() if "porody" in PRESETS else []):
    if beds <= 0 or births.get(k, 0) > 0 or k not in prov_name: continue
    zl = koc_2025(k)
    if zl > 0:
        data["porody"][k]["4450"] += round(beds * PER_BED); oall["porody"][k] = max(oall["porody"].get(k, 0), round(beds * PER_BED)); KOC.add(k); regular["porody"].add(k); koc_zl += zl
print(f"porody KOC: {len(KOC)} szpitali z planem KOC 2025 i oddziałem położniczym, bez grup N; "
      f"szacunek {sum(sum(data['porody'][k].values()) for k in KOC):,} porodów (mediana {PER_BED:.1f} porodu na łóżko); plan KOC {koc_zl / 1e6:.0f} mln zł")

def ward_name(w):
    nm = names.get(w) or names.get(w[:3] + "0")
    return (nm or f"kod {w}").replace("Oddział ", "").replace("oddział ", "")

# Powierzchnia województw (km²)
geo = json.load(open(ROOT / "data/maps/wojewodztwa-min.geojson"))
area = {}
for feat in geo["features"]:
    code = OW_BY_NAME[normalize(feat["properties"]["nazwa"])]; a = 0
    for poly in polygons(feat["geometry"]):
        ring = poly[0]; s = 0
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            k = 111.32 * math.cos(math.radians(52))
            s += (x1 * k) * (y2 * 110.57) - (x2 * k) * (y1 * 110.57)
        a += abs(s) / 2
    area[code] = round(a)

def pack(items):
    """items: [key, city, r] → {key: (x, y)}; kropki miasta wokół punktu, potem rozsunięcie."""
    by_city = collections.defaultdict(list)
    for key, city, rad in items: by_city[city].append((key, rad))
    pos = {}
    for city, lst in by_city.items():
        cx, cy = cities[city]
        lst.sort(key=lambda t: -t[1]); placed = []
        for key, rad in lst:
            if not placed: x, y = cx, cy
            else:
                best = None
                for step in range(1, 400):
                    ang = step * 2.39996; dist = 1.2 * math.sqrt(step) * 2.2
                    x, y = cx + dist * math.cos(ang), cy + dist * math.sin(ang)
                    if all(math.hypot(x - px, y - py) >= rad + pr + 0.8 for px, py, pr in placed): best = (x, y); break
                x, y = best or (cx, cy)
            placed.append((x, y, rad)); pos[key] = [x, y, rad]
    keys = list(pos)
    for _ in range(60):
        moved = False
        for i in range(len(keys)):
            a = pos[keys[i]]
            for j in range(i + 1, len(keys)):
                b = pos[keys[j]]; dx, dy = b[0] - a[0], b[1] - a[1]; d = math.hypot(dx, dy) or 0.01
                need = a[2] + b[2] + 0.8
                if d < need:
                    push = (need - d) / 2; ux, uy = dx / d, dy / d
                    a[0] -= ux * push; a[1] -= uy * push; b[0] += ux * push; b[1] += uy * push; moved = True
        if not moved: break
    return {k: (round(v[0], 1), round(v[1], 1)) for k, v in pos.items()}

providers, pindex, missing = [], {}, collections.Counter()
out_presets = {}
for pid, p in PRESETS.items():
    if pid not in SELECT: continue
    rows = []
    keys = set(oall[pid]) | set(data[pid])
    vals = {}
    for key in keys:
        if key not in prov_name or key not in FULL: continue  # tylko szpitale z oddziałem (full_hospitals.py)
        wards = data[pid].get(key, {})
        on = sum(h for w, h in wards.items() if p["O"](w)); off = sum(h for w, h in wards.items() if not p["O"](w))
        oa = oall[pid][key]
        # Tylko zabiegi planowe albo jednego dnia i brak oddziału w rejestrze: to nie jest oddział, świadczenia liczą się jak w szpitalu bez oddziału.
        if key not in regular[pid]: on, off, oa = 0, on + off, 0
        total = on + off if p["J"] else oa + off
        if total <= 0: continue
        vals[key] = (on, off, oa, wards)
    mx = max((v[0] + v[1]) if p["J"] else max(v[2], 1) for v in vals.values())
    items = []
    for key, v in vals.items():
        city = prov_name[key][1]
        if city not in cities: missing[pid] += 1  # bez punktu miasta: makieta na adresach i tak go pokaże (adres z RPWDL)
        tot = (v[0] + v[1]) if p["J"] else (v[2] or v[1])
        items.append((key, city, 2.2 + 11 * math.sqrt(tot / mx)))
    pos = pack([it for it in items if it[1] in cities]); pos.update({k: (None, None) for k, c, _ in items if c not in cities})
    national = collections.Counter()
    for key, (on, off, oa, wards) in vals.items():
        for w, h in wards.items(): national[w] += h
    for key, xy in pos.items():
        if key not in pindex:
            pindex[key] = len(providers); nm, city = prov_name[key]; providers.append([nm, city, key.split("|")[0], key])
        on, off, oa, wards = vals[key]
        top = sorted(wards.items(), key=lambda t: -t[1])[:3]
        # r[7]: wszystkie oddziały z hospitalizacjami pytania (do wyboru adresu w RPWDL)
        rows.append([pindex[key], xy[0], xy[1], on, off, oa, [[w, h] for w, h in top], sorted(wards), 1 if pid == "porody" and key in KOC else 2 if set(p.get("kids_ward", ())) & owards_by[pid][key] else 0])
    nat_tot = sum(national.values())
    nat = [[ward_name(w), h, bool(p["O"](w))] for w, h in national.most_common(6)]
    out_presets[pid] = dict(label=p["label"], wardLabel=p["ward_label"], jLabel=p["J_label"], rel=p["rel"], rows=rows,
                            national=nat, nationalTotal=nat_tot, missing=missing[pid], profile=profile[pid],
                            oWards=sorted(owards[pid]), **({"J": sorted(p["J"])} if p["J"] else {}),
                            **({"contracts": sorted(p["contracts"])} if p.get("contracts") else {}),
                            **({"variant": p["variant"]} if p.get("variant") else {}),
                            **({"kidsWard": list(p["kids_ward"])} if p.get("kids_ward") else {}),
                            **({"tJ": sorted(TYP[pid])} if TYP.get(pid) else {}))  # bez typowych świadczeń: bez pola „Gdzie rozliczone”

wards_used = sorted({w for pr in out_presets.values() for row in pr["rows"] for w, _ in row[6]})
OUT.write_text(json.dumps(dict(
    viewBox=regions["viewBox"], regions=[[r[0], r[1], r[2]] for r in regions["regions"]], area=area,
    providers=providers, wardNames={w: ward_name(w) for w in wards_used}, presets=out_presets,
), ensure_ascii=False, separators=(",", ":")))
print(OUT.stat().st_size, {k: (len(v["rows"]), v["missing"], v["nationalTotal"]) for k, v in out_presets.items()})
