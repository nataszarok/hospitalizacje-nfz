"""Czas dojazdu samochodem (bez korków) z miast ze szpitalem do punktów ludności — model drogowy z OpenStreetMap.

Model (przybliżenie OSRM, bez Dockera):
- drogi: motorway … unclassified (+ łączniki); bez residential/service/track,
- prędkość: domyślna dla klasy, obniżona do 90% `maxspeed` (np. przejazd przez miejscowość),
- graf nieskierowany (jezdnie autostrad są osobnymi drogami w OSM), tylko największa spójna część,
- dojazd z punktu do najbliższego węzła drogi lokalnej: odległość w linii prostej przy 30 km/h.

Wynik: times.npy (miasta × punkty, minuty, float32) i meta.json (miasta, węzły, statystyki).
Użycie: python road_times.py <ROOT> <powiaty.json> <pbf> <out_dir>
"""
import json, math, sys, time, gzip
from pathlib import Path
import numpy as np
import osmium
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra, connected_components
from scipy.spatial import cKDTree

ROOT, PW_PATH, PBF, OUT = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
OUT.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(ROOT / "scripts"))
from build_regions_map import project_regions, polygons, LAT0  # noqa: E402

SPEED = {"motorway": 110, "motorway_link": 60, "trunk": 90, "trunk_link": 50, "primary": 65, "primary_link": 45,
         "secondary": 55, "secondary_link": 40, "tertiary": 45, "tertiary_link": 35, "unclassified": 40}
HIGH = {"motorway", "motorway_link", "trunk", "trunk_link"}
ACCESS_KMH = 30.0
LIMIT_MIN = 300.0

def speed_of(tags, hw):
    v = SPEED[hw]
    ms = tags.get("maxspeed")
    if ms:
        try:
            m = float(ms.split()[0]); v = min(v, 0.9 * m) if m >= 20 else v
        except ValueError:
            if ms.startswith("PL:urban"): v = min(v, 45)
    return v

class Ways(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.refs, self.lons, self.lats, self.offsets, self.speed, self.high = [], [], [], [0], [], []
    def way(self, w):
        hw = w.tags.get("highway")
        if hw not in SPEED: return
        if w.tags.get("access") in ("no", "private") or w.tags.get("motor_vehicle") in ("no", "private"): return
        try:
            pts = [(n.ref, n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError:
            pts = [(n.ref, n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(pts) < 2: return
        for r, lo, la in pts: self.refs.append(r); self.lons.append(lo); self.lats.append(la)
        self.offsets.append(len(self.refs)); self.speed.append(speed_of(w.tags, hw)); self.high.append(hw in HIGH)

t0 = time.time()
h = Ways(); h.apply_file(PBF, locations=True, idx="flex_mem")
refs = np.array(h.refs, dtype=np.int64); lons = np.array(h.lons); lats = np.array(h.lats)
offsets = np.array(h.offsets); speeds = np.array(h.speed); high = np.array(h.high)
print(f"drogi: {len(speeds)} odcinków, {len(refs)} punktów, {time.time() - t0:.0f} s", flush=True)

# Węzły grafu: skrzyżowania (punkt w kilku drogach) i końce dróg.
uniq, inv, counts = np.unique(refs, return_inverse=True, return_counts=True)
is_end = np.zeros(len(refs), bool); is_end[offsets[:-1]] = True; is_end[offsets[1:] - 1] = True
keep_u = counts > 1
keep_u[inv[is_end]] = True
node_of_u = np.full(len(uniq), -1); node_of_u[keep_u] = np.arange(keep_u.sum())
n_nodes = int(keep_u.sum())
node_lon = np.zeros(n_nodes); node_lat = np.zeros(n_nodes); node_local = np.zeros(n_nodes, bool)

# Długości odcinków (km) między kolejnymi punktami tej samej drogi
k = 111.32 * math.cos(math.radians(52))
seg = np.hypot(np.diff(lons) * k, np.diff(lats) * 110.57)
src, dst, wt = [], [], []
for wi in range(len(speeds)):
    a, b = offsets[wi], offsets[wi + 1]; v = speeds[wi]
    acc = 0.0; start = node_of_u[inv[a]]
    nid = start; node_lon[nid] = lons[a]; node_lat[nid] = lats[a]
    if not high[wi]: node_local[nid] = True
    for p in range(a + 1, b):
        acc += seg[p - 1]
        nid = node_of_u[inv[p]]
        if nid >= 0:
            node_lon[nid] = lons[p]; node_lat[nid] = lats[p]
            if not high[wi]: node_local[nid] = True
            if nid != start: src.append(start); dst.append(nid); wt.append(acc / v * 60)
            start = nid; acc = 0.0
print(f"graf: {n_nodes} węzłów, {len(wt)} krawędzi, {time.time() - t0:.0f} s", flush=True)
g = coo_matrix((np.array(wt), (np.array(src), np.array(dst))), shape=(n_nodes, n_nodes)).tocsr()
g = g.minimum(g.T) + (g - g.T).multiply(g.T == 0) if False else (g + g.T).tocsr()  # nieskierowany (suma; duplikaty rzadkie)
ncomp, label = connected_components(g, directed=False)
main = np.bincount(label).argmax(); in_main = label == main
print(f"spójne części: {ncomp}, największa: {in_main.sum()} węzłów", flush=True)

# Rzut mapy (jak build_regions_map) i odwrotność: jednostki mapy → lon/lat
voiv = json.load(open(ROOT / "data/maps/wojewodztwa-min.geojson"))["features"]
_, transform, _ = project_regions(voiv)
x0, y0 = transform(0, 0); x1, _ = transform(1, 0); scale = x1 - x0
def unproj(x, y):
    return (np.asarray(x) - x0) / scale / math.cos(LAT0), -((np.asarray(y) - y0) / scale)

PW = json.load(open(PW_PATH)); pts = np.array(PW["points"], dtype=float).reshape(-1, 4)
plon, plat = unproj(pts[:, 0], pts[:, 1])
cities = json.load(gzip.open(ROOT / "public/data/cities-map.json.gz"))["cities"]
cname = [c[0] for c in cities]; clon, clat = unproj([c[2] for c in cities], [c[3] for c in cities])

snap_ok = in_main & node_local
idx = np.flatnonzero(snap_ok)
tree = cKDTree(np.c_[node_lon[idx] * k, node_lat[idx] * 110.57])
def snap(lo, la):
    d, j = tree.query(np.c_[lo * k, la * 110.57]); return idx[j], d / ACCESS_KMH * 60
p_node, p_acc = snap(plon, plat); c_node, c_acc = snap(clon, clat)
print(f"dojazd do drogi: punkty mediana {np.median(p_acc):.1f} min, maks. {p_acc.max():.0f} min; miasta maks. {c_acc.max():.1f} min", flush=True)

times = np.full((len(cities), len(pts)), np.inf, dtype=np.float32)
B = 16
for s in range(0, len(cities), B):
    d = dijkstra(g, directed=False, indices=c_node[s:s + B], limit=LIMIT_MIN)
    times[s:s + B] = d[:, p_node] + p_acc[None, :] + c_acc[s:s + B, None]
    print(f"  miasta {s + B}/{len(cities)} ({time.time() - t0:.0f} s)", flush=True)
np.save(OUT / "times.npy", times)
json.dump(dict(cities=cname, cityLonLat=np.c_[clon, clat].round(5).tolist(), nodes=n_nodes, edges=len(wt)), open(OUT / "meta.json", "w"), ensure_ascii=False)
print("gotowe", time.time() - t0)
