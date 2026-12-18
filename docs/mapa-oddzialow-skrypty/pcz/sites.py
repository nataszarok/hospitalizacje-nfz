"""Analiza PCZ, krok 1: miejsca SOR i izb przyjęć (IP) w Polsce → data/routing/pcz/sites.json.

Rozporządzenie MZ z 21.09.2026 (Dz.U. 2026 poz. 1246), § 3 ust. 1: PCZ może działać, gdy (1) w powiecie nie ma SOR ani IP
„w ramach świadczeń gwarantowanych z zakresu leczenia szpitalnego” i (2) najbliższy SOR albo IP jest dalej niż 30 km „ciągiem
dróg publicznych”.

Źródła (bezpłatne):
- RPWDL, komórki czynne: 4900 izba przyjęć, 4902 SOR, 4903 SOR dla dzieci (data/rpwdl/komorki.csv, podmioty.csv → NIP);
- „w ramach leczenia szpitalnego” (NFZ): podmiot (OW × NIP) ma hospitalizacje w pliku NFZ 2025 (data/hospitalizacje_2025.csv);
  OW = kod województwa TERYT / 2. IP podmiotu bez hospitalizacji NFZ (np. szpital prywatny bez umowy) nie blokuje PCZ;
- sieć szpitali PSZ (public/data/psz.json.gz: NIP, poziom);
- współrzędne adresu: geokoder GUGiK (zapas Nominatim), te same funkcje co kraj/hospitals.py; cache w data/routing/pcz/.
  Kontrola: punkt musi leżeć w powiecie z TERYT komórki.

Miejsce = podmiot × adres (miasto, ulica, numer). Jedno miejsce może mieć SOR i IP.
Użycie: python3 -I sites.py   (pierwsze uruchomienie ok. 30 min — geokoder 1 zapytanie / s)
"""
import csv, gzip, json, re, sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "data/routing/pcz"; OUT.mkdir(parents=True, exist_ok=True)
sys.argv = [sys.argv[0], str(OUT), "PL"]
src = (ROOT / "docs/mapa-oddzialow-skrypty/poznan/sites.py").read_text(encoding="utf-8")
head = src[:src.index("# Wolumen 2025")]
ns = {"__file__": str(ROOT / "docs/mapa-oddzialow-skrypty/poznan/sites.py")}
exec(compile(head.replace("for r in csv.DictReader(open(ROOT / \"data/rpwdl/komorki.csv\"", "for r in [] or csv.DictReader(open(ROOT / \"data/rpwdl/komorki.csv\"", 1), "sites_head", "exec"), ns)
geocode = ns["geocode"]

# Podmioty z hospitalizacjami NFZ 2025 (leczenie szpitalne) i ich wolumen
vol = defaultdict(int)
with open(ROOT / "data/hospitalizacje_2025.csv", encoding="utf-8") as f:
    rd = csv.reader(f, delimiter=";"); next(rd)
    for row in rd: vol[f"{row[2]}|{row[3]}"] += 2 if row[11] == "<5" else int(row[11])
psz = json.load(gzip.open(ROOT / "public/data/psz.json.gz")); PSZ = {nip: lvl for nip, lvl in psz["rows"]}; LEVELS = psz["levels"]
fac = json.load(open(ROOT / "public/data/hospitalizations/facilities/index.json"))["facilities"]
prov_name = {f"{ow}|{nip}": name for ow, nip, name, city in fac}

pod = {r["ID Księgi"]: r for r in csv.DictReader(open(ROOT / "data/rpwdl/podmioty.csv", encoding="utf-8"), delimiter=";")}
KIND = {"4900": "ip", "4902": "sor", "4903": "sor"}
places = {}; beds = defaultdict(int)
for r in csv.DictReader(open(ROOT / "data/rpwdl/komorki.csv", encoding="utf-8"), delimiter=";"):
    if r["Data zakończenia działalności komórki"] != "NULL" or not r["Teryt"][:2].isdigit(): continue
    p = pod.get(r["ID Księgi"]); nip = p["NIP"] if p else ""; ow = int(r["Teryt"][:2]) // 2
    key = (nip, ow, r["Miejscowość"].strip(), r["Ulica"].strip(), r["Budynek"].strip().rstrip("."))
    if r["kodResortVIII"][:1] == "4": beds[key] += int(r["Liczba łóżek ogółem"] or 0)
    k = KIND.get(r["kodResortVIII"])
    if not k: continue
    h = places.setdefault(key, {"nip": nip, "ow": f"{ow:02d}", "owner": p["Nazwa"] if p else "?", "teryt": r["Teryt"], "city": key[2], "street": key[3], "no": key[4], "sor": 0, "ip": 0})
    h[k] = 1

# Adresy, których geokoder nie znajduje (RPWDL bez ulicy, wieś bez ulic): poprawiony adres (pcz/adresy_uzupelnienie.csv)
FIX = {(r["POWIAT"], r["ADRES_RPWDL"]): (r["MIASTO"], r["ULICA"], r["NUMER"]) for r in csv.DictReader(open(Path(__file__).with_name("adresy_uzupelnienie.csv"), encoding="utf-8"), delimiter=";")}
BIG = ("Warszawa", "Kraków", "Łódź", "Wrocław", "Poznań")
pw = {f["properties"]["kod"]: f for f in json.load(open(ROOT / "data/maps/gminy/prg-powiaty.geojson"))["features"]}
def inside(x, y, ring):
    c = False; j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]; xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c
def in_powiat(kod, x, y):
    f = pw.get(kod)
    if not f: return True
    g = f["geometry"]; ps = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    return any(inside(x, y, q[0]) for q in ps)

out, bad = [], []
for n, (key, h) in enumerate(places.items()):
    street = "" if h["street"].upper() == "NULL" else h["street"]
    city = next((b for b in BIG if h["city"].startswith(b + "-")), h["city"])
    no = re.sub(r"\s*WEJŚCIE.*$", "", h["no"], flags=re.I).strip(" -—") or ""
    g = geocode(city, street, no) if no or street else None
    fx = FIX.get((h["teryt"][:4], f"{street} {no}, {city}".strip(", ")))
    if fx and not (g and in_powiat(h["teryt"][:4], g[0], g[1])): g = geocode(*fx) if (fx[1] or fx[2]) else geocode(fx[0], "", "")
    pk = f"{h['ow']}|{h['nip']}"
    h.update(address=f"{street} {no}, {city}".strip(", "), powiat=h["teryt"][:4], key=pk, nfz=1 if vol.get(pk, 0) > 0 else 0,
             vol=vol.get(pk, 0), beds=beds[key], name=prov_name.get(pk, h["owner"]),
             psz=LEVELS[PSZ[h["nip"]]] if h["nip"] in PSZ else None)
    if g and in_powiat(h["powiat"], g[0], g[1]): h["lon"], h["lat"] = round(g[0], 5), round(g[1], 5)
    else: bad.append(h)
    out.append(h)
    if n % 100 == 0: print(f"  {n}/{len(places)}", flush=True)
json.dump(out, open(OUT / "sites.json", "w"), ensure_ascii=False)
print(f"miejsc SOR/IP: {len(out)} (NFZ: {sum(h['nfz'] for h in out)}, SOR: {sum(h['sor'] for h in out)}, PSZ: {sum(1 for h in out if h['psz'])}); "
      f"bez współrzędnych: {len(bad)}")
for h in bad: print("  brak:", h["powiat"], h["address"], "|", h["owner"][:50], "| NFZ" if h["nfz"] else "")
