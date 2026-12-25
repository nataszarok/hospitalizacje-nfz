"""Adresy wszystkich szpitali z RPWDL: podmiot (NIP) × OW × adres, oddziały (kody VIII 4xxx) i łóżka, współrzędne.

Miejsce = adres komórek z łóżkami (kod 4xxx, czynne). Współrzędne: geokoder GUGiK, zapas Nominatim (wspólne funkcje
z ../poznan/sites.py przez import), cache geocode-cache.json w katalogu wyniku.
Kontrola: punkt musi leżeć w powiecie z TERYT komórki; inaczej zapis bez współrzędnych (lista w logu).

Użycie: python3 hospitals.py <katalog wyniku>
"""
import csv, json, re, sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(sys.argv[1])
sys.argv = [sys.argv[0], str(OUT), "PL"]  # sites.py czyta argumenty przy imporcie
sys.path.insert(0, str(ROOT / "docs/mapa-oddzialow-skrypty/poznan"))
import importlib.util
spec = importlib.util.spec_from_file_location("geo", ROOT / "docs/mapa-oddzialow-skrypty/poznan/sites.py")

# Funkcje geokodera skopiowane z sites.py bez uruchamiania jego części głównej
src = (ROOT / "docs/mapa-oddzialow-skrypty/poznan/sites.py").read_text(encoding="utf-8")
head = src[:src.index("# Wolumen 2025")]
ns = {"__file__": str(ROOT / "docs/mapa-oddzialow-skrypty/poznan/sites.py")}
exec(compile(head.replace("for r in csv.DictReader(open(ROOT / \"data/rpwdl/komorki.csv\"", "for r in [] or csv.DictReader(open(ROOT / \"data/rpwdl/komorki.csv\"", 1), "sites_head", "exec"), ns)
geocode = ns["geocode"]

pod = {r["ID Księgi"]: r for r in csv.DictReader(open(ROOT / "data/rpwdl/podmioty.csv", encoding="utf-8"), delimiter=";")}
places = {}
for r in csv.DictReader(open(ROOT / "data/rpwdl/komorki.csv", encoding="utf-8"), delimiter=";"):
    if r["Data zakończenia działalności komórki"] != "NULL" or r["kodResortVIII"][:1] != "4": continue
    beds = int(r["Liczba łóżek ogółem"] or 0)
    if beds <= 0: continue
    p = pod.get(r["ID Księgi"]); nip = p["NIP"] if p else ""
    key = (nip, int(r["Teryt"][:2]) // 2, r["Miejscowość"].strip(), r["Ulica"].strip(), r["Budynek"].strip().rstrip("."))
    h = places.setdefault(key, {"nip": nip, "ow": key[1], "owner": p["Nazwa"] if p else "?", "city": key[2], "street": key[3], "no": key[4],
                                "teryt": r["Teryt"], "wards": defaultdict(int)})
    h["wards"][r["kodResortVIII"]] += beds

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
    return any(inside(x, y, p[0]) for p in ps)

BIG = ("Warszawa", "Kraków", "Łódź", "Wrocław", "Poznań")
def norm(h):
    """RPWDL: ulica „NULL” we wsi bez ulic; dzielnica w nazwie miasta (Wrocław-Fabryczna, Poznań-Nowe Miasto)."""
    street = "" if h["street"].upper() == "NULL" else h["street"]
    city = next((b for b in BIG if h["city"].startswith(b + "-")), h["city"])
    no = re.sub(r"\s*WEJŚCIE.*$", "", h["no"], flags=re.I).strip(" -—") or ""
    return city, street, no
out, bad = [], []
for n, h in enumerate(places.values()):
    h["city"], h["street"], h["no"] = norm(h)
    g = geocode(h["city"], h["street"], h["no"]) if h["no"] or h["street"] else None
    if g and in_powiat(h["teryt"][:4], g[0], g[1]):
        h["lon"], h["lat"] = g[0], g[1]
    else:
        bad.append(h)
    h["wards"] = dict(h["wards"]); h["address"] = f"{h['street']} {h['no']}, {h['city']}".strip(", ")
    out.append(h)
    if n % 200 == 0: print(f"  {n}/{len(places)}", flush=True)
json.dump(out, open(OUT / "hospitals.json", "w"), ensure_ascii=False)
print(f"adresów szpitalnych: {len(out)}, bez współrzędnych albo poza powiatem: {len(bad)}")
for h in bad: print("  brak:", h["teryt"][:4], h["address"], "|", h["owner"][:50])
