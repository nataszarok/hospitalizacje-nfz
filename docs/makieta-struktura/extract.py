import gzip, json, sys, importlib.util
from collections import Counter
spec = importlib.util.spec_from_file_location("rp", "scripts/build_rpwdl_summary_profiles.py"); rp = importlib.util.module_from_spec(spec); spec.loader.exec_module(rp)
S = sys.argv[1]
src = json.load(gzip.open("data/rpwdl_facility_profiles_all.json.gz"))
recs = src["records"] if isinstance(src, dict) and "records" in src else src
summary = {f"{r['oz_nfz']}|{r['nip']}": r for r in json.load(gzip.open("public/data/rpwdl_summary_profiles.json.gz"))["records"]}
locations = json.load(gzip.open("build-data/hospitals/rpwdl-locations.json.gz"))["locations"]
names = json.load(open("build-data/hospitals/ward-names.json"))["names"]
EXTRA = {"4180": "Oddział medycyny paliatywnej", "4730": "Oddział psychiatryczny o podstawowym zabezpieczeniu", "4732": "Oddział psychiatrii sądowej o wzmocnionym zabezpieczeniu",
         "6500": "Oddział uzdrowiskowy", "5170": "Zakład opiekuńczo-leczniczy", "2184": "Hospicjum stacjonarne", "4900": "Izba przyjęć", "4902": "SOR", "4910": "Blok operacyjny",
         "4700": "Oddział psychiatryczny", "4300": "Oddział rehabilitacyjny", "4306": "Oddział rehabilitacji neurologicznej",
         "4308": "Oddział rehabilitacji kardiologicznej", "4310": "Oddział rehabilitacji pulmonologicznej"}
import re
def site_name(cell):
    """Pełna nazwa placówki z rejestru: jednostka (np. „Szpital w Kłodzku”), a bez niej zakład („Uniwersyteckie Centrum Kliniczne – Szpital”).
    „Opiekuńczo - Leczniczy” → „Opiekuńczo-Leczniczy” (przymiotnik złożony), inne „ - ” → półpauza."""
    name = re.sub(r"\s+", " ", (cell.get("unit_name") or cell.get("zoz_name") or "").strip())
    name = re.sub(r"(\w*o) - (\w)", r"\1-\2", name)
    return name.replace(" - ", " – ").replace("Kudowie Zdroju", "Kudowie-Zdroju")

# Sposób zapłaty oddziałów (jak `wardPaymentByYear` w src/lib/hospitalPage.ts): hospitalizacje w ostatnim roku pliku według
# kodu oddziału z kodu zakresu (03.4450.260.02 → 4450): [w ryczałcie, za wykonanie].
payments = json.load(gzip.open("build-data/hospitals/payment.json.gz"))["hospitals"]
def ward_payment(key):
    f = payments.get(key)
    if not f: return None, {}
    y = len(f["years"]) - 1
    out = {}
    for yi, si, paid, value in f["hosp"]:
        if yi != y: continue
        ward = f["scopes"][si][0][3:7]
        out.setdefault(ward, [0, 0])[paid] += value
    return f["years"][y], out

# Sposób zapłaty komórek spoza grup JGP i poradni: pozycje umów NFZ z roku `CONTRACT_YEAR` (cache API „Umowy”),
# dopasowane po kodzie: człon SSSS kodu produktu TT.SSSS.PPP.WW = kod resortowy komórki albo kod ze słownika
# `docs/makieta-struktura/slownik-kodow-rpwdl-nfz.csv` (NFZ łączy rodzaje komórek w jeden zakres i ma własne kody).
import csv, os
CONTRACT_YEAR = "2025"
DICT = {r["KOD_RPWDL"]: (r["KOD_NFZ"], r["WARIANT_NFZ"]) for r in csv.DictReader(open("docs/makieta-struktura/slownik-kodow-rpwdl-nfz.csv", encoding="utf-8"))}
PSZ_LUMP = re.compile(r"^03\.0000\.0\d\d\.17$")

def contract_items(key):
    path = f"data/nfz_umowy/{key.replace('|', '_')}.json"
    if not os.path.exists(path): return []
    items = {}
    for a in json.load(open(path))["years"].get(CONTRACT_YEAR, []):
        psz = any(PSZ_LUMP.match(p[0]) for p in a["plans"])
        for code, name, units, price, *_ in a["plans"]:
            e = items.setdefault((a["code"], code), dict(code=code, name=name, units=0, amount=0, psz=psz, type=a["type"], typeName=a["name"]))
            e["units"] += units; e["amount"] += price
    return list(items.values())

def mln(v): return f"{v / 1e6:,.2f} mln zł".replace(",", " ").replace(".", ",") if v >= 1e6 else f"{v / 1e3:,.0f} tys. zł".replace(",", " ")

def contract_pay(code, items, clinic=False):
    """[etykieta, rodzaj plakietki, opis do dymku] albo None (blok operacyjny — nie jest świadczeniem z osobną zapłatą)."""
    target, variant = DICT.get(code, (code, ""))
    hits = [i for i in items if i["code"][3:7] == target and (not variant or i["code"][8:11] == variant)]
    hits = [i for i in hits if i["code"][:2] != "00"]
    # Pododdział bez własnego zakresu (np. 4106 intensywny nadzór kardiologiczny): zakres o tych samych 3 pierwszych cyfrach,
    # jak `wardPaymentStatus` w src/lib/hospitalPage.ts.
    if not hits and not clinic and 4000 <= int(target) < 4900:
        hits = [i for i in items if i["code"][3:6] == target[:3] and i["code"][:2] != "00"]
    if not hits:
        return ["brak w umowach NFZ", "none", f"Umowy z NFZ na {CONTRACT_YEAR} r. nie wymieniają tego oddziału ani poradni (kod {code}{f', w umowach {target}' if target != code else ''}). Może być finansowany w ramach innego świadczenia (np. opieki kompleksowej) albo nie mieć umowy z NFZ."]
    paid = [i for i in hits if i["amount"] > 0]
    detail = "; ".join(f"{i['typeName']} ({'umowa sieci szpitali' if i['psz'] else 'osobna umowa'}): {i['code']} {i['name'][:60].lower()} — {mln(i['amount']) if i['amount'] else '0 zł'}" for i in sorted(hits, key=lambda i: -i["amount"])[:3])
    # Część zakresów w ryczałcie sieci (bez kwoty), część z osobną kwotą — np. OIT: zakres główny w ryczałcie,
    # świadczenia dla osób poniżej 18 lat z kwotą.
    lump = [i for i in hits if i["psz"] and not i["amount"]]
    if paid and lump and not clinic:
        return ["ryczałt + osobna kwota", "mixed", f"Część zakresów w ryczałcie sieci, część z osobną kwotą w planie umowy. {detail}"]
    if not paid:
        if clinic or not all(i["psz"] for i in hits):
            return ["w umowie, bez kwoty", "none", f"Umowa wymienia ten zakres bez kwoty w planie — sposób zapłaty niepotwierdzony. {detail}"]
        return ["ryczałt sieci", "lump", f"Zakres w umowie sieci szpitali bez osobnej kwoty = w ryczałcie. {detail}"]
    # Stawka dobowa: plan na 365 jednostek (dni) albo „ryczałt dobowy” w nazwie (SOR, izba przyjęć).
    if any(round(i["units"]) == 365 or "DOBOW" in i["name"].upper() for i in paid):
        return ["stawka dobowa", "other", f"NFZ płaci stałą kwotę za każdy dzień gotowości. {detail}"]
    if any(i["type"] == "18" and "CZP" in i["name"].upper() for i in paid):
        return ["program pilotażowy CZP", "other", f"Centrum Zdrowia Psychicznego (program pilotażowy NFZ). {detail}"]
    if clinic:
        return ["za porady, do limitu", "other", f"NFZ płaci za porady (punkty) do kwoty w planie umowy. {detail}"]
    return ["osobna kwota", "other", f"Poza ryczałtem sieci: zakres z własną kwotą w planie umowy (w umowie sieci albo w osobnej umowie); NFZ płaci za wykonane świadczenia do tej kwoty. {detail}"]

out = []
for key, label in [("11|9570730409", "Uniwersyteckie Centrum Kliniczne, Gdańsk"), ("11|5551783839", "Szpital Specjalistyczny im. J.K. Łukowicza, Chojnice"), ("01|8831598671", "Zespół Opieki Zdrowotnej w Kłodzku")]:
    ow, nip = key.split("|")
    rec = next(r for r in recs if str(r["nip"]) == nip and str(r["oz_nfz"]).zfill(2) == ow)
    summ = summary[key]
    groups = rp._physical_locations(rec["registry_facilities"])
    rows = []; clinics = []
    for g in groups:
        a = g["address"]
        addr = " ".join(x for x in (a.get("street"), a.get("building")) if x).replace("Aleja ", "Al. ").replace("Mariana Smoluchowskiego", "Smoluchowskiego")
        city = a.get("city", "")
    for loc in rec["registry_facilities"]:
        a = loc.get("primary_address") or {}
        k = rp._address_key(a)
        g = next(g for g in groups if rp._address_key(g["address"]) == k)
        ga = g["address"]
        addr = " ".join(x for x in (ga.get("street"), ga.get("building")) if x).replace("Aleja ", "Al. ").replace("Mariana Smoluchowskiego", "Smoluchowskiego")
        for c in loc["cells"]:
            cap = c.get("capacity") or {}
            b = cap.get("Liczba łóżek ogółem") or 0
            if not b: continue
            rows.append(dict(addr=addr, city=ga.get("city", ""), site=site_name(c), cat=c.get("category"), code=str(c.get("viii")), name=c.get("name"), beds=b, icu=cap.get("Liczba łóżek intensywnej terapii") or 0,
                             fields=sorted({s["field"] for s in c.get("services", []) if s.get("field")})))
        # Poradnie AOS (kategoria outpatient_1xxx, ta sama co liczba poradni w profilu): nazwa, rodzaj, dziedziny, adres.
        for c in loc["cells"]:
            if c.get("category") != "outpatient_1xxx": continue
            clinics.append(dict(name=c.get("name"), kind=c.get("specialty"), code=str(c.get("viii")), addr=addr, city=ga.get("city", ""), site=site_name(c),
                                fields=sorted({s["field"] for s in c.get("services", []) if s.get("field")})))
    core = sorted({w["code"] for w in summ["core"]["wards"]})
    point_names = {}
    for loc in rec["registry_facilities"]:
        g = next(g for g in groups if rp._address_key(g["address"]) == rp._address_key(loc.get("primary_address") or {}))
        label_addr = rp._location_row(g)[0]
        names_here = Counter(site_name(c) for c in loc["cells"] if site_name(c))
        point_names.setdefault(label_addr, Counter()).update(names_here)
    point_names = {a: [n for n, _ in c.most_common(2)] for a, c in point_names.items()}
    items = contract_items(key)
    for r in rows:
        r["pay"] = None if r["cat"] == "operating_block" else contract_pay(r["code"], items)
    clinicPay = {c["code"]: contract_pay(c["code"], items, clinic=True) for c in clinics}
    codes = {r["code"] for r in rows}
    out.append(dict(
        key=key, label=label, rows=rows, clinics=sorted(clinics, key=lambda c: (c["name"] or "").lower()), core=core, coreBeds=summ["core"]["beds"],
        names={c: names.get(c) or EXTRA.get(c) for c in codes},
        points=[[l[0], l[2], point_names.get(l[0], [])] for l in locations[key] if not l[1]],
        clinicPay=clinicPay, contractYear=CONTRACT_YEAR,
        paymentYear=ward_payment(key)[0], payment=ward_payment(key)[1],
        outpatient=summ["outpatient"], registry={k: summ["registry"][k] for k in ("location_count", "city_count", "total_beds")},
    ))
    today = [r for r in rows if r["code"] in core and r["cat"] == "hospital_4xxx"]
    print(key, "rows", len(rows), "sum", sum(r["beds"] for r in rows), "total", summ["registry"]["total_beds"], "core", summ["core"]["beds"], "today", sum(r["beds"] for r in today), "cats", dict(Counter(r["cat"] for r in rows)), "locs", len(groups), "missing names", [c for c in codes if not (names.get(c) or EXTRA.get(c))])
json.dump(out, open(f"{S}/hospitals.json", "w"), ensure_ascii=False)
