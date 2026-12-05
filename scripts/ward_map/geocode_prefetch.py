"""Szybkie wstępne geokodowanie adresów szpitali w GUGiK (4 zapytania naraz) do cache, bez Nominatim.

Potem hospitals.py czyta cache i pyta Nominatim tylko o adresy bez wyniku w PRG.
Użycie: python3 geocode_prefetch.py <katalog z geocode-cache.json>
"""
import csv, json, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]; OUT = Path(sys.argv[1]); cp = OUT / "geocode-cache.json"
cache = json.loads(cp.read_text()) if cp.exists() else {}
todo = set()
for r in csv.DictReader(open(ROOT / "data/rpwdl/komorki.csv", encoding="utf-8"), delimiter=";"):
    if r["Data zakończenia działalności komórki"] != "NULL" or r["kodResortVIII"][:1] != "4" or int(r["Liczba łóżek ogółem"] or 0) <= 0: continue
    city, street, no = r["Miejscowość"].strip(), r["Ulica"].strip(), r["Budynek"].strip().rstrip(".")
    q = f"{city}, {street} {no}" if street else f"{city} {no}"
    if cache.get(q) is None: todo.add((q, city, street, no))
print("do geokodowania:", len(todo), flush=True)
def one(item):
    q, city, street, no = item
    no2 = no.replace("-", "/").replace(" ", ""); st2 = street.title() if street.isupper() else street
    for qq in dict.fromkeys([q, f"{city}, {st2} {no2}", f"{city}, {st2} {no2.split('/')[0]}", f"{city}, {st2.split()[-1] if st2 else ''} {no2.split('/')[0]}"]):
        u = "https://services.gugik.gov.pl/uug/?" + urllib.parse.urlencode({"request": "GetAddress", "address": qq, "srid": "4326"})
        try: r = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "geo-client"}), timeout=30))
        except (ValueError, OSError): r = {}
        res = list((r.get("results") or {}).values())
        if res and float(res[0]["accuracy"]) >= 0.7: return q, [float(res[0]["x"]), float(res[0]["y"]), float(res[0]["accuracy"]), res[0]["street"], res[0]["number"]]
        time.sleep(0.3)
    return q, None
t0 = time.time(); found = 0
with ThreadPoolExecutor(4) as ex:
    for n, (q, g) in enumerate(ex.map(one, sorted(todo))):
        if g: cache[q] = g; found += 1
        if n % 100 == 0:
            cp.write_text(json.dumps(cache, ensure_ascii=False, indent=0)); print(f"  {n}/{len(todo)} ({time.time() - t0:.0f} s, z wynikiem {found})", flush=True)
cp.write_text(json.dumps(cache, ensure_ascii=False, indent=0))
print(f"gotowe: {found}/{len(todo)} z wynikiem, {time.time() - t0:.0f} s")
