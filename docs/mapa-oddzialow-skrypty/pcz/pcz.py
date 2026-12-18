"""Analiza PCZ, krok 2: czy szpital mógłby zostać powiatowym centrum zdrowia (Dz.U. 2026 poz. 1246, § 3 ust. 1) → docs/pcz-dane.js.

Dla każdego miejsca z SOR albo izbą przyjęć (IP) finansowaną przez NFZ (sites.py) pytamy: gdyby to miejsce zamieniło SOR/IP na PCZ,
czy spełni warunki rozporządzenia?
  warunek 1 (powiat): w powiecie nie ma innego miejsca z SOR albo IP (NFZ);
  warunek 2 (30 km): najbliższe inne miejsce z SOR albo IP jest dalej niż 30 km „ciągiem dróg publicznych”.
Odległość: OSRM, graf najkrótszej drogi (data/routing/osrm-dist, pcz/build_dist_graph.sh — trasa minimalizuje km).
Dla porównania: km najszybszej trasy i czas bez korków (data/routing/osrm) oraz linia prosta (jak w artykule Menedżera Zdrowia).

Ludność: komórki 500 m / 1 km z docs/mapa-oddzialow-dane/baza.js (spis 2021 + budynki, GUS 2025), punkt = środek komórki.
Dla każdej komórki 3 najbliższe miejsca SOR/IP według czasu bez korków. Obszar miejsca = komórki, dla których jest najbliższe;
„po zamianie” = drugie najbliższe miejsce.

Użycie: python3 -I pcz.py   (Docker; ok. 20 min)
"""
import base64, json, math, re, struct, subprocess, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
IMG = "ghcr.io/project-osrm/osrm-backend:v6.0.0"
log = lambda *a: print(*a, file=sys.stderr, flush=True)
S = [s for s in json.load(open(ROOT / "data/routing/pcz/sites.json")) if s["nfz"] and "lon" in s]
log("miejsca SOR/IP (NFZ, ze współrzędnymi):", len(S))

# Komórki ludności z baza.js (format jak kraj/mock_tables.py: <HHBHI e, n, rozmiar, gmina, ludność>)
txt = (ROOT / "docs/mapa-oddzialow-dane/baza.js").read_text(encoding="utf-8")
BZ = json.loads(txt[txt.index("=") + 1:].strip().rstrip(";"))
raw = base64.b64decode(BZ["cells"]); NC = BZ["nCells"]
A, E2 = 6378137.0, 0.0066943800229; EE = math.sqrt(E2)
def qf(phi): s = math.sin(phi); return (1 - E2) * (s / (1 - E2 * s * s) - 1 / (2 * EE) * math.log((1 - EE * s) / (1 + EE * s)))
PHI0, LAM0 = math.radians(52), math.radians(10); QP = qf(math.pi / 2); B1 = math.asin(qf(PHI0) / QP); RQ = A * math.sqrt(QP / 2)
DD = A * math.cos(PHI0) / (math.sqrt(1 - E2 * math.sin(PHI0) ** 2) * RQ * math.cos(B1))
def inv(E, N):
    x, y = E - 4321000, N - 3210000; rho = math.hypot(x / DD, DD * y); C = 2 * math.asin(rho / (2 * RQ))
    bp = math.asin(math.cos(C) * math.sin(B1) + DD * y * math.sin(C) * math.cos(B1) / rho)
    lam = LAM0 + math.atan2(x * math.sin(C), DD * rho * math.cos(B1) * math.cos(C) - DD * DD * y * math.sin(B1) * math.sin(C))
    e4, e6 = E2 * E2, E2 ** 3
    phi = bp + (E2 / 3 + 31 * e4 / 180 + 517 * e6 / 5040) * math.sin(2 * bp) + (23 * e4 / 360 + 251 * e6 / 3780) * math.sin(4 * bp) + (761 * e6 / 45360) * math.sin(6 * bp)
    return math.degrees(lam), math.degrees(phi)
cells = []
for i in range(NC):
    e, n, s, gm, pop = struct.unpack_from("<HHBHI", raw, i * 11)
    lon, lat = inv(e * 500 * s + 250 * s, n * 500 * s + 250 * s); cells.append((lon, lat, gm, pop))
GM = BZ["gminy"]; PWK = [p[0] for p in BZ["powiaty"]]

def start(osrm_dir, port):
    name = f"osrm-pcz-{port}"; subprocess.run(["docker", "rm", "-f", name], capture_output=True)
    subprocess.run(["docker", "run", "-d", "--rm", "--name", name, "-p", f"{port}:5000", "-v", f"{osrm_dir}:/data", IMG,
                    "osrm-routed", "--algorithm", "mld", "--max-table-size", "100000", "/data/poland.osrm"], check=True, capture_output=True)
    for _ in range(240):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/nearest/v1/driving/19.0,52.0", timeout=5); return name
        except OSError: time.sleep(2)
    raise SystemExit("OSRM nie wstał")
def table(port, src, dst, ann="duration,distance"):
    coords = ";".join(f"{a:.5f},{b:.5f}" for a, b in src + dst)
    url = (f"http://127.0.0.1:{port}/table/v1/driving/{coords}?sources={';'.join(map(str, range(len(src))))}"
           f"&destinations={';'.join(str(len(src) + i) for i in range(len(dst)))}&annotations={ann}")
    return json.load(urllib.request.urlopen(url, timeout=900))
def straight(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[1], a[0], b[1], b[0]))
    return 6371 * 2 * math.asin(math.sqrt(math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2))

pts = [(s["lon"], s["lat"]) for s in S]
names = [start(ROOT / "data/routing/osrm-dist", 5091), start(ROOT / "data/routing/osrm", 5092)]
try:
    # 1. Miejsce × miejsce: najkrótsza droga (km), najszybsza trasa (min, km)
    short = table(5091, pts, pts, "distance")["distances"]
    fast = table(5092, pts, pts)
    log("macierz miejsc gotowa")
    # 2. Komórki × miejsca: 3 najbliższe według czasu bez korków
    near = [None] * NC; CH = 250; t0 = time.time()
    for st in range(0, NC, CH):
        ch = cells[st:st + CH]; src = [(c[0], c[1]) for c in ch]
        lo0, lo1 = min(c[0] for c in ch) - 1.6, max(c[0] for c in ch) + 1.6; la0, la1 = min(c[1] for c in ch) - 1.0, max(c[1] for c in ch) + 1.0
        dj = [j for j, p in enumerate(pts) if lo0 <= p[0] <= lo1 and la0 <= p[1] <= la1] or list(range(len(pts)))
        r = table(5092, src, [pts[j] for j in dj], "duration")["durations"]
        for i in range(len(ch)):
            row = sorted((v, dj[k]) for k, v in enumerate(r[i]) if v is not None)[:3]
            near[st + i] = [(j, v / 60) for v, j in row]
        if (st // CH) % 100 == 0: log(f"  komórki {st + len(ch)}/{NC} ({time.time() - t0:.0f} s)")
finally:
    for n in names: subprocess.run(["docker", "stop", n], capture_output=True)

# 3. Ocena każdego miejsca
by_pw = defaultdict(list)
for j, s in enumerate(S): by_pw[s["powiat"]].append(j)
pw_pop = defaultdict(int)
for c in cells: pw_pop[PWK[GM[c[2]][2]]] += c[3]
catch = defaultdict(lambda: {"pop": 0, "b": 0.0, "a": 0.0, "far": 0, "to": defaultdict(int)})
for i, lst in enumerate(near):
    if not lst: continue
    pop = cells[i][3]; j0, t0_ = lst[0]; c = catch[j0]; c["pop"] += pop; c["b"] += t0_ * pop
    if len(lst) > 1: j1, t1 = lst[1]; c["a"] += t1 * pop; c["to"][j1] += pop; c["far"] += pop if t1 > 45 else 0
    else: c["a"] += t0_ * pop
rows = []
for j, s in enumerate(S):
    others = [k for k in range(len(S)) if k != j]
    same_pw = [k for k in by_pw[s["powiat"]] if k != j]
    kn = min(others, key=lambda k: short[j][k] if short[j][k] is not None else 1e12)
    ks = min(others, key=lambda k: straight(pts[j], pts[k]))
    km_short = short[j][kn] / 1000; c = catch[j]
    top_to = sorted(c["to"].items(), key=lambda t: -t[1])[:1]
    rows.append({
        "i": j, "name": s["name"], "addr": s["address"], "pw": s["powiat"], "ow": s["ow"], "lon": s["lon"], "lat": s["lat"],
        "sor": s["sor"], "ip": s["ip"], "psz": s["psz"], "vol": s["vol"], "beds": s["beds"],
        "pwOthers": [S[k]["name"] + " · " + S[k]["address"] for k in same_pw][:4], "pwN": len(same_pw),
        "near": {"name": S[kn]["name"], "addr": S[kn]["address"], "i": kn, "kmShort": round(km_short, 1),
                 "kmFast": round(fast["distances"][j][kn] / 1000, 1), "min": round(fast["durations"][j][kn] / 60, 1),
                 "kmLine": round(straight(pts[j], pts[kn]), 1)},
        "nearLine": {"name": S[ks]["name"], "km": round(straight(pts[j], pts[ks]), 1)},
        "ok1": not same_pw, "ok2": km_short > 30,
        "pop": c["pop"], "tB": round(c["b"] / c["pop"], 1) if c["pop"] else None, "tA": round(c["a"] / c["pop"], 1) if c["pop"] else None,
        "far45": c["far"], "to": S[top_to[0][0]]["name"] + " · " + S[top_to[0][0]]["address"] if top_to else None, "pwPop": pw_pop.get(s["powiat"], 0),
    })
meta = {"sites": len(S), "date": time.strftime("%Y-%m-%d"), "rule": "Dz.U. 2026 poz. 1246, § 3 ust. 1",
        "ok": sum(r["ok1"] and r["ok2"] for r in rows), "only1": sum((not r["ok1"]) and r["ok2"] for r in rows),
        "only2": sum(r["ok1"] and not r["ok2"] for r in rows), "both": sum((not r["ok1"]) and (not r["ok2"]) for r in rows)}
(ROOT / "docs/pcz-dane.js").write_text("window.PCZ = " + json.dumps({"meta": meta, "rows": rows}, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
log("wynik:", meta)
