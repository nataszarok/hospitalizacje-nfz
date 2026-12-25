"""Dojazd do dalszych oddziałów (symulacja zamknięcia, gdy zamknięte są wszystkie K = 3 najbliższe adresy komórki)
→ data/routing/ward-map/far.npz; do strony pakuje go scripts/build_ward_map.py (wards/far.bin.gz).

Punkty startu: siatka G × G km (G = 3). Punkt = zaludniona komórka najbliżej środka ciężkości ludności oczka (nie środek oczka,
który bywa w lesie). Cel: każdy adres z baza.js (wszystkie pytania). Trasy: OSRM bez korków (data/routing/osrm) i w szczycie
(data/routing/osrm-peak), te same grafy co tabele pytań. Komórka bierze czas ze swojego oczka z korektą o różnicę, którą znamy
dokładnie dla jej 3 najbliższych adresów (src/lib/wardMap.ts, `farNearest`).

Kontrola (`--check`): 600 losowych komórek (waga: ludność) i prawdziwe trasy do wszystkich adresów; po zamknięciu 3 najbliższych
porównuje czas do czwartego adresu z czasem z siatki i z dawnym przybliżeniem (linia prosta × 1,3 przy 60 km/h).

Użycie: python3 scripts/ward_map/far_table.py [--check]   (Docker; ok. 3 min, kontrola ok. 1 min; wymaga numpy)
"""
import base64, json, math, subprocess, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "data/routing/ward-map"
OUT = SRC / "far.npz"
G = 3; CHUNK = 100; WORKERS = 6; IMG = "ghcr.io/project-osrm/osrm-backend:v6.0.0"
PORTS = {5071: "osrm", 5072: "osrm-peak"}
CELL = np.dtype([("e", "<u2"), ("n", "<u2"), ("s", "u1"), ("g", "<u2"), ("p", "<u4")])

# Rzut LAEA (ETRS89-LAEA, EPSG:3035) → stopnie, jak w add_preset_tables.py.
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


def read_base():
    text = (SRC / "tables/baza.js").read_text(encoding="utf-8")
    base = json.loads(text[text.index("=") + 1:].strip().rstrip(";"))
    cells = np.frombuffer(base64.b64decode(base["cells"]), dtype=CELL)
    size = cells["s"].astype(float) * 500
    return base["places"], cells, (cells["e"] + 0.5) * size, (cells["n"] + 0.5) * size


def grid_points(cells, E, N):
    """Oczka siatki: numer oczka komórki (kolejność: wschód, potem północ) i komórka, która jest punktem startu oczka."""
    key = (E // (G * 1000)).astype(int) * 10000 + (N // (G * 1000)).astype(int)
    keys, square = np.unique(key, return_inverse=True)
    weight = np.maximum(cells["p"], 0.01).astype(float); total = np.bincount(square, weight)
    distance = np.hypot(E - (np.bincount(square, E * weight) / total)[square], N - (np.bincount(square, N * weight) / total)[square])
    order = np.lexsort((distance, square)); squares = square[order]
    return keys, square, order[np.r_[True, squares[1:] != squares[:-1]]]


def start(port):
    name = f"osrm-far-{port}"; subprocess.run(["docker", "rm", "-f", name], capture_output=True)
    subprocess.run(["docker", "run", "-d", "--rm", "--name", name, "-p", f"{port}:5000", "-v", f"{(ROOT / 'data/routing' / PORTS[port]).resolve()}:/data", IMG,
                    "osrm-routed", "--algorithm", "mld", "--max-table-size", "100000", "/data/poland.osrm"], check=True, capture_output=True)
    for _ in range(240):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/nearest/v1/driving/19.0,52.0", timeout=5); return name
        except OSError: time.sleep(1)
    raise SystemExit("OSRM nie wstał")


def route(points, places):
    """Trasy punkty × adresy: [min bez korków, min w szczycie, km]; brak trasy = duża liczba."""
    targets = ";".join(f"{p[0]:.5f},{p[1]:.5f}" for p in places)
    out = np.zeros((3, len(points), len(places)), np.float32)
    numbers = lambda rows: np.array([[9e7 if v is None else v for v in row] for row in rows], np.float32)

    def ask(port, chunk, annotations):
        n = len(chunk)
        url = (f"http://127.0.0.1:{port}/table/v1/driving/{';'.join(f'{lon:.5f},{lat:.5f}' for lon, lat in chunk)};{targets}"
               f"?sources={';'.join(map(str, range(n)))}&destinations={';'.join(str(n + i) for i in range(len(places)))}&annotations={annotations}")
        return json.load(urllib.request.urlopen(url, timeout=900))

    def job(i):
        chunk = points[i:i + CHUNK]; free = ask(5071, chunk, "duration,distance"); peak = ask(5072, chunk, "duration")
        out[0, i:i + CHUNK] = numbers(free["durations"]) / 60; out[1, i:i + CHUNK] = numbers(peak["durations"]) / 60
        out[2, i:i + CHUNK] = numbers(free["distances"]) / 1000

    began = time.time()
    with ThreadPoolExecutor(WORKERS) as pool: list(pool.map(job, range(0, len(points), CHUNK)))
    print(f"{len(points)} punktów × {len(places)} adresów: {time.time() - began:.0f} s", flush=True)
    return out


def check(places, cells, E, N):
    """Błąd czasu po zamknięciu 3 najbliższych adresów, na losowych komórkach, wobec prawdziwej trasy."""
    far = np.load(OUT); rng = np.random.default_rng(1); sample = np.sort(rng.choice(len(cells), 600, replace=False, p=cells["p"] / cells["p"].sum()))
    truth = route([inv(E[i], N[i]) for i in sample], places)[0]; grid = far["minutes"][far["square"][sample]].astype(float)
    r = np.arange(len(sample))
    for path in sorted((SRC / "tables").glob("*.js")):
        if path.stem in ("baza", "kregoslup"): continue
        text = path.read_text(encoding="utf-8"); table = json.loads(text[text.index("{", text.index("] = ")):].strip().rstrip(";"))
        near = np.frombuffer(base64.b64decode(table["near"]), np.uint8).reshape(-1, 5)
        used = np.array(table["places"])[np.unique((near[:, 0].astype(int) + near[:, 1].astype(int) * 256)[near[:, 2] < 255])]
        T, D = truth[:, used], grid[:, used]; order = np.argsort(T, 1); closed = order[:, :3]
        shift = np.median(np.take_along_axis(T, closed, 1) - np.take_along_axis(D, closed, 1), 1)
        open_ = D.copy(); np.put_along_axis(open_, closed, 9e9, 1)
        error = np.maximum(open_.min(1) + shift, T[r, closed[:, 2]]) - T[r, order[:, 3]]
        print(f"{path.stem:20s} błąd średni {np.abs(error).mean():.2f} min, 95% komórek do {np.percentile(np.abs(error), 95):.1f} min, odchylenie {error.mean():+.2f}")


def main():
    places, cells, E, N = read_base()
    with ThreadPoolExecutor(2) as pool: names = list(pool.map(start, PORTS))
    try:
        if "--check" in sys.argv: return check(places, cells, E, N)
        keys, square, first = grid_points(cells, E, N)
        table = route([inv(E[i], N[i]) for i in first], places)
        capped = np.minimum(np.rint(table), 65535).astype(np.uint16)
        np.savez_compressed(OUT, keys=keys, square=square, minutes=capped[0], peak=capped[1], km=capped[2])
        print(f"{OUT.name}: {OUT.stat().st_size / 1e6:.1f} MB")
    finally:
        for name in names: subprocess.run(["docker", "stop", name], capture_output=True)


if __name__ == "__main__":
    main()
