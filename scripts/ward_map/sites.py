"""Adresy oddziałów kardiologii (RPWDL, kod 4100) w pobliżu obszaru, współrzędne (geokoder GUGiK) i wolumen NFZ 2025.

- miejsce = podmiot (NIP) × adres komórki; łóżka = suma komórek 4100 pod tym adresem,
- hospitalizacje 2025 na oddziałach 4100 (pliki NFZ, <5 = 2) dzielone między adresy podmiotu według łóżek,
- profil krajowy pacjentów 4100: płeć × 4 grupy wieku (do trybu „pacjenci”),
- cache geokodera: geocode-cache.json obok wyniku (GUGiK, 1 zapytanie / s; zapas: Nominatim OSM).

- podmiot z hospitalizacjami 4100 w województwie bez komórki 4100 w RPWDL (np. kardiologia zarejestrowana pod innym kodem):
  adres jego komórki z największą liczbą łóżek w tym województwie, oznaczony "fallback".

Użycie: python3 sites.py <katalog wyniku> lon0 lon1 lat0 lat1   albo   python3 sites.py <katalog wyniku> PL   (cały kraj)
"""
import csv, json, sys, time, urllib.parse, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1])
ALL = sys.argv[2] == "PL"
LON0, LON1, LAT0, LAT1 = (14.0, 24.2, 49.0, 55.0) if ALL else map(float, sys.argv[2:6])
VOIV = {"30", "02", "04", "08", "32", "10", "22", "28", "14"}  # wielkopolskie, kujawsko-pomorskie i sąsiednie (lista do sprawdzenia przy innym obszarze)
AGES = ["0-17", "18-44", "45-64", "65 i wiecej"]

pod = {r["ID Księgi"]: r for r in csv.DictReader(open(ROOT / "data/rpwdl/podmioty.csv", encoding="utf-8"), delimiter=";")}
sites = {}; any_ward = defaultdict(lambda: defaultdict(int))  # (OW, NIP) → adres → łóżka (dowolny oddział, do zapasu)
for r in csv.DictReader(open(ROOT / "data/rpwdl/komorki.csv", encoding="utf-8"), delimiter=";"):
    if r["Data zakończenia działalności komórki"] != "NULL" or not (ALL or r["Teryt"][:2] in VOIV): continue
    if r["kodResortVIII"] != "4100":
        p = pod.get(r["ID Księgi"])
        if p and r["kodResortVIII"][:1] == "4":
            any_ward[(int(r["Teryt"][:2]) // 2, p["NIP"])][(r["Miejscowość"].strip(), r["Ulica"].strip(), r["Budynek"].strip().rstrip("."), r["Teryt"])] += int(r["Liczba łóżek ogółem"] or 0)
        continue
    p = pod.get(r["ID Księgi"]); nip = p["NIP"] if p else ""
    key = (nip, r["Miejscowość"].strip(), r["Ulica"].strip(), r["Budynek"].strip().rstrip("."))
    s = sites.setdefault(key, {"nip": nip, "owner": p["Nazwa"] if p else "?", "city": key[1], "street": key[2], "no": key[3],
                               "teryt": r["Teryt"], "beds": 0, "units": []})
    s["beds"] += int(r["Liczba łóżek ogółem"] or 0); s["units"].append(r["Nazwa komórki"].strip())

cache_path = OUT / "geocode-cache.json"
cache = json.loads(cache_path.read_text()) if cache_path.exists() else {}
def nominatim(city, street, no):
    """Zapas: Nominatim (OpenStreetMap, ODbL), gdy w PRG brak punktu adresowego. Najwyżej 1 zapytanie / s."""
    for qq in dict.fromkeys([f"{street} {no}, {city}", f"{street} {no.split('/')[0]}, {city}"]):
        u = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"q": qq, "format": "json", "countrycodes": "pl", "limit": 1})
        try:
            r = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "geo-client/1.0"}), timeout=30))
        except (ValueError, OSError):
            r = []
        time.sleep(1.5)
        if r and city.lower() in r[0]["display_name"].lower():
            return [float(r[0]["lon"]), float(r[0]["lat"]), 0.9, "osm", r[0]["display_name"][:60]]
    return None

def geocode(city, street, no):
    q = f"{city}, {street} {no}" if street else f"{city} {no}"
    if cache.get(q) is None:
        no2 = no.replace("-", "/").replace(" ", "")
        st2 = street.title() if street.isupper() else street
        variants = [q, f"{city}, {st2} {no2}", f"{city}, {st2} {no2.split('/')[0]}", f"{city}, {st2.split()[-1] if st2 else ''} {no2.split('/')[0]}".replace(", ", " ", 1 if not st2 else 0)]
        for qq in dict.fromkeys(variants):
            u = "https://services.gugik.gov.pl/uug/?" + urllib.parse.urlencode({"request": "GetAddress", "address": qq, "srid": "4326"})
            try:
                r = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "geo-client"}), timeout=30))
            except (ValueError, OSError):
                r = {}  # geokoder zwraca czasem pustą odpowiedź (np. adres bez ulicy)
            time.sleep(1)
            res = [v for v in (r.get("results") or {}).values()]
            if res and float(res[0]["accuracy"]) >= 0.7:
                cache[q] = [float(res[0]["x"]), float(res[0]["y"]), float(res[0]["accuracy"]), res[0]["street"], res[0]["number"]]; break
        else:
            cache[q] = nominatim(city, st2, no2)
        cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=0))
    return cache[q]

# Wolumen 2025 według (OW NFZ, NIP) i profil krajowy; OW = kod województwa TERYT / 2
vol = defaultdict(int); profile = [0] * 8
with open(ROOT / "data/hospitalizacje_2025.csv", encoding="utf-8") as f:
    rd = csv.reader(f, delimiter=";"); next(rd)
    for row in rd:
        if ".4100." not in row[4]: continue
        h = 2 if row[11] == "<5" else int(row[11])
        vol[(int(row[2]), row[3])] += h; profile[(0 if row[8] == "M" else 4) + AGES.index(row[9])] += h

# Zapas: wolumen (OW, NIP) bez komórki 4100 w tym województwie → największy adres szpitalny podmiotu w tym OW
have = {(int(s["teryt"][:2]) // 2, s["nip"]) for s in sites.values()}
for (ow, nip), v in vol.items():
    if (ow, nip) in have or not any_ward.get((ow, nip)): continue
    (city, street, no, teryt), _ = max(any_ward[(ow, nip)].items(), key=lambda x: x[1])
    owner = next((p["Nazwa"] for p in pod.values() if p["NIP"] == nip), "?")
    sites[(nip, city, street, no)] = {"nip": nip, "owner": owner, "city": city, "street": street, "no": no, "teryt": teryt,
                                      "beds": 1, "units": ["(brak komórki 4100 w RPWDL — adres szpitala)"], "fallback": True}
out, missing = [], []
for s in sites.values():
    g = geocode(s["city"], s["street"], s["no"])
    if not g: missing.append(s); continue
    s["lon"], s["lat"], s["acc"] = g[0], g[1], g[2]
    if LON0 <= s["lon"] <= LON1 and LAT0 <= s["lat"] <= LAT1: out.append(s)
# Podmiot z kilkoma adresami w województwie (np. sieć ośrodków): wolumen OW dzielimy według łóżek wszystkich jego adresów 4100 w tym województwie.
beds_by = defaultdict(int)
for s in sites.values(): beds_by[(int(s["teryt"][:2]) // 2, s["nip"])] += s["beds"]
for s in out:
    k = (int(s["teryt"][:2]) // 2, s["nip"])
    s["hosp"] = round(vol.get(k, 0) * s["beds"] / beds_by[k]) if beds_by[k] else 0
    s["address"] = f"{s['street']} {s['no']}, {s['city']}".strip()
out.sort(key=lambda s: (s["city"] != "Poznań", s["city"], s["street"]))
json.dump({"sites": out, "profile": profile}, open(OUT / "sites.json", "w"), ensure_ascii=False, indent=1)
print(f"adresów 4100 w województwach: {len(sites)}, bez współrzędnych: {len(missing)}, w obszarze: {len(out)}, bez hospitalizacji 2025: {sum(1 for s in out if not s['hosp'])}")
for s in missing: print("  brak:", s["city"], s["street"], s["no"])
