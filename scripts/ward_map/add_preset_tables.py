"""Dojazd dla nowego pytania makiety bez przeliczania pytań, które już są → data/routing/ward-map/tables/<pytanie>.js.

Wejście: <kat>/ward_mock_<pytanie>.json (../ward_mock_data.py z 3. argumentem), <kat>/hospitals.json (hospitals.py),
data/routing/ward-map/tables/baza.js (komórki i adresy z mock_tables.py).
Adresy pytania: te same reguły co mock_tables.py (krok 1). Adres, który jest już w baza.js (te same współrzędne), zachowuje numer;
nowe adresy trafiają na koniec listy baza.js, więc pliki innych pytań się nie zmieniają.
Punkt komórki: środek komórki (baza.js nie ma środka zabudowy z cells.json, którego używał mock_tables.py). Różnica czasu:
zwykle poniżej 1–2 min w komórkach 2 km, zero w komórkach 500 m w miastach.

Użycie: python3 -I add_preset_tables.py <kat> <pytanie>   (Docker; ok. 15 min)
"""
import base64, gzip, json, math, struct, subprocess, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
D = Path(sys.argv[1]); PID = sys.argv[2]; OUT = ROOT / "data/routing/ward-map/tables"
K = 3; RADIUS = 150000; IMG = "ghcr.io/project-osrm/osrm-backend:v6.0.0"
log = lambda *a: print(*a, file=sys.stderr, flush=True)

M = json.load(open(D / f"ward_mock_{PID}.json")); H = json.load(open(D / "hospitals.json"))
pr = M["presets"][PID]
txt = (OUT / "baza.js").read_text(encoding="utf-8"); BZ = json.loads(txt[txt.index("=") + 1:].strip().rstrip(";"))

# Komórki baza.js: <HHBHI e, n, rozmiar, gmina, ludność>, rzut LAEA (ETRS89-LAEA), punkt = środek komórki
A, E2 = 6378137.0, 0.0066943800229; EE = math.sqrt(E2)
def qf(phi): s = math.sin(phi); return (1 - E2) * (s / (1 - E2 * s * s) - 1 / (2 * EE) * math.log((1 - EE * s) / (1 + EE * s)))
PHI0, LAM0 = math.radians(52), math.radians(10); QP = qf(math.pi / 2); B1 = math.asin(qf(PHI0) / QP); RQ = A * math.sqrt(QP / 2)
DD = A * math.cos(PHI0) / (math.sqrt(1 - E2 * math.sin(PHI0) ** 2) * RQ * math.cos(B1)); SB1, CB1 = math.sin(B1), math.cos(B1)
def inv(E, N):
    x, y = E - 4321000, N - 3210000; rho = math.hypot(x / DD, DD * y); C = 2 * math.asin(rho / (2 * RQ))
    bp = math.asin(math.cos(C) * math.sin(B1) + DD * y * math.sin(C) * math.cos(B1) / rho)
    lam = LAM0 + math.atan2(x * math.sin(C), DD * rho * math.cos(B1) * math.cos(C) - DD * DD * y * math.sin(B1) * math.sin(C))
    e4, e6 = E2 * E2, E2 ** 3
    phi = bp + (E2 / 3 + 31 * e4 / 180 + 517 * e6 / 5040) * math.sin(2 * bp) + (23 * e4 / 360 + 251 * e6 / 3780) * math.sin(4 * bp) + (761 * e6 / 45360) * math.sin(6 * bp)
    return math.degrees(lam), math.degrees(phi)
def laea(lon, lat):
    beta = math.asin(qf(math.radians(lat)) / QP); dl = math.radians(lon) - LAM0
    sb, cb, cl = math.sin(beta), math.cos(beta), math.cos(dl); B = RQ * math.sqrt(2 / (1 + SB1 * sb + CB1 * cb * cl))
    return 4321000 + B * DD * cb * math.sin(dl), 3210000 + (B / DD) * (CB1 * sb - SB1 * cb * cl)
raw = base64.b64decode(BZ["cells"]); cells = []
for i in range(BZ["nCells"]):
    e, n, s, gm, pop = struct.unpack_from("<HHBHI", raw, i * 11)
    E, N = e * 500 * s + 250 * s, n * 500 * s + 250 * s; lon, lat = inv(E, N); cells.append((E, N, lon, lat))

# 1. Adresy pytania (jak mock_tables.py)
places = BZ["places"]; place_of = {(p[0], p[1]): n for n, p in enumerate(places)}; n0 = len(places)
def place(lon, lat, label, owner):
    key = (round(lon, 5), round(lat, 5))
    if key not in place_of: place_of[key] = len(places); places.append([key[0], key[1], label, owner])
    return place_of[key]
# Punkty miast (podmiot bez adresu szpitalnego z współrzędnymi): odwrotność rzutu cities-map, jak w mock_tables.py
sys.path.insert(0, str(ROOT / "scripts"))
from build_regions_map import LAT0, project_regions  # noqa: E402
_, to_box, _ = project_regions(json.load(open(ROOT / "data/maps/wojewodztwa-min.geojson"))["features"])
x0_, y0_ = to_box(0, 0); x1_, _ = to_box(1, 0); sc_ = x1_ - x0_
city_ll = {c[0]: ((c[2] - x0_) / sc_ / math.cos(LAT0), -((c[3] - y0_) / sc_)) for c in json.load(gzip.open(ROOT / "public/data/cities-map.json.gz"))["cities"]}
by_prov = defaultdict(list)
for i, h in enumerate(H):
    if "lon" in h: by_prov[(h["ow"], h["nip"])].append(i)
sites = []; stats = defaultdict(int)
for ri, r in enumerate(pr["rows"]):
    vol = (r[3] + r[4]) if pr["jLabel"] else (r[5] or r[4])
    if vol < 1: continue  # bez progu: każda placówka z hospitalizacjami (od 3.12.2026)
    ow, nip = M["providers"][r[0]][3].split("|"); ow = int(ow)
    want = set(r[7]) if pr["jLabel"] else (set(pr["oWards"]) if r[5] > 0 else set(r[7]))
    cand = by_prov.get((ow, nip), [])
    match = [(i, sum(b for w, b in H[i]["wards"].items() if w in want)) for i in cand]; match = [(i, b) for i, b in match if b > 0]
    if match:
        tot = sum(b for _, b in match)
        for i, b in match: sites.append([ri, place(H[i]["lon"], H[i]["lat"], H[i]["address"], H[i]["owner"]), round(b / tot, 3), 0, int(b)])
        stats["adres"] += 1
    elif cand:
        i = max(cand, key=lambda i: sum(H[i]["wards"].values()))
        sites.append([ri, place(H[i]["lon"], H[i]["lat"], H[i]["address"], H[i]["owner"]), 1.0, 1, 0]); stats["szpital"] += 1
    elif M["providers"][r[0]][1] in city_ll:
        city = M["providers"][r[0]][1]; lon, lat = city_ll[city]
        sites.append([ri, place(lon, lat, city.title(), ""), 1.0, 2, 0]); stats["miasto"] += 1
    else: stats["brak"] += 1
log("adresy pytania:", dict(stats), "nowych adresów w baza.js:", len(places) - n0)

# 2. OSRM: bez korków (data/routing/osrm) i szczyt (data/routing/osrm-peak); dwie listy: z oddziałem i bez (typowe świadczenia)
rows_ = pr["rows"]
pset = {PID: sorted({s[1] for s in sites if rows_[s[0]][5] > 0 or pr["jLabel"]})}
if "tJ" in pr: pset[PID + ":off"] = sorted({s[1] for s in sites if rows_[s[0]][5] == 0})
alls = sorted({j for js in pset.values() for j in js}); pxy = {j: laea(places[j][0], places[j][1]) for j in alls}
def start(osrm_dir, port):
    name = f"osrm-mock-{port}"; subprocess.run(["docker", "rm", "-f", name], capture_output=True)
    subprocess.run(["docker", "run", "-d", "--rm", "--name", name, "-p", f"{port}:5000", "-v", f"{osrm_dir}:/data", IMG,
                    "osrm-routed", "--algorithm", "mld", "--max-table-size", "100000", "/data/poland.osrm"], check=True, capture_output=True)
    for _ in range(240):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/nearest/v1/driving/19.0,52.0", timeout=5); return name
        except OSError: time.sleep(2)
    raise SystemExit("OSRM nie wstał")
def ask(port, ch, dj):
    coords = ";".join(f"{c[2]:.5f},{c[3]:.5f}" for c in ch) + ";" + ";".join(f"{places[j][0]:.5f},{places[j][1]:.5f}" for j in dj)
    url = (f"http://127.0.0.1:{port}/table/v1/driving/{coords}?sources={';'.join(map(str, range(len(ch))))}"
           f"&destinations={';'.join(str(len(ch) + i) for i in range(len(dj)))}&annotations=duration,distance")
    return json.load(urllib.request.urlopen(url, timeout=900))
names = [start(ROOT / "data/routing/osrm", 5071), start(ROOT / "data/routing/osrm-peak", 5072)]
near = {k: [None] * len(cells) for k in pset}
try:
    CH = 250; t0 = time.time()
    for st in range(0, len(cells), CH):
        ch = cells[st:st + CH]; xs = [c[0] for c in ch]; ys = [c[1] for c in ch]; cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
        dj = {j for j in alls if min(xs) - RADIUS <= pxy[j][0] <= max(xs) + RADIUS and min(ys) - RADIUS <= pxy[j][1] <= max(ys) + RADIUS}
        for js in pset.values():
            if len(dj & set(js)) < K + 3: dj |= set(sorted(js, key=lambda j: (pxy[j][0] - cx) ** 2 + (pxy[j][1] - cy) ** 2)[:K + 3])
        dj = sorted(dj); col = {j: i for i, j in enumerate(dj)}
        f = ask(5071, ch, dj); pk = ask(5072, ch, dj)
        for key, js in pset.items():
            cols = [col[j] for j in js if j in col]
            for i in range(len(ch)):
                rt = f["durations"][i]
                best = sorted(cols, key=lambda c_: rt[c_] if rt[c_] is not None else 1e12)[:K]
                near[key][st + i] = [(dj[c_], (rt[c_] or 9e5) / 60, (f["distances"][i][c_] or 9e6) / 1000, (pk["durations"][i][c_] or 9e5) / 60) for c_ in best]
        if (st // CH) % 100 == 0: log(f"  {st + len(ch)}/{len(cells)} ({time.time() - t0:.0f} s, adresów w zapytaniu {len(dj)})")
finally:
    for n in names: subprocess.run(["docker", "stop", n], capture_output=True)

# 3. Pliki: <pytanie>.js i baza.js (tylko dopisane adresy)
allp = sorted({s[1] for s in sites}); loc = {j: n for n, j in enumerate(allp)}
def pack_near(key):
    nb = bytearray()
    for lst in near[key]:
        for j, fm, km, pm in lst: nb += struct.pack("<HBBB", loc[j], min(255, round(fm)), min(255, round(pm)), min(255, round(km)))
        for _ in range(K - len(lst)): nb += struct.pack("<HBBB", 0, 255, 255, 255)
    return base64.b64encode(bytes(nb)).decode()
data = {"K": K, "places": allp, "sites": [[ri, loc[pl], share, kind, beds] for ri, pl, share, kind, beds in sites], "near": pack_near(PID)}
if PID + ":off" in pset: data["nearOff"] = pack_near(PID + ":off")
(OUT / f"{PID}.js").write_text(f"window.MAPA_PYTANIA = window.MAPA_PYTANIA || {{}};\nwindow.MAPA_PYTANIA[{json.dumps(PID)}] = " +
                               json.dumps(data, separators=(",", ":")) + ";\n", encoding="utf-8")
if len(places) > n0:
    BZ["places"] = places
    (OUT / "baza.js").write_text("window.MAPA_BAZA = " + json.dumps(BZ, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
log(f"{PID}.js {(OUT / f'{PID}.js').stat().st_size / 1e6:.1f} MB, adresów {len(allp)}; baza.js: adresów {len(places)} (było {n0})")
