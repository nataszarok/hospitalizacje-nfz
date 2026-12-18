"""Budynki z OSM w prostokącie: środek, powierzchnia (m²), typ, liczba kondygnacji, liczba mieszkań → CSV.

Użycie: python buildings.py poland.osm.pbf wynik.csv [lon0 lon1 lat0 lat1]   (pyosmium; ok. 4 min dla mapy Polski)
"""
import csv, math, sys, time
import osmium
LON0, LON1, LAT0, LAT1 = (float(v) for v in sys.argv[3:7]) if len(sys.argv) > 6 else (16.55, 17.40, 52.20, 52.65)
KX = 111320 * math.cos(math.radians(52.4)); KY = 110540
class H(osmium.SimpleHandler):
    def __init__(self, out):
        super().__init__(); self.w = csv.writer(out); self.n = 0
    def way(self, w):
        b = w.tags.get("building")
        if not b or not w.is_closed(): return
        try:
            pts = [(n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError:
            return
        x0, y0 = pts[0]
        if not (LON0 <= x0 <= LON1 and LAT0 <= y0 <= LAT1): return
        a = 0.0; cx = cy = 0.0
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            a += (x1 * KX) * (y2 * KY) - (x2 * KX) * (y1 * KY)
        area = abs(a) / 2
        cx = sum(p[0] for p in pts[:-1]) / (len(pts) - 1); cy = sum(p[1] for p in pts[:-1]) / (len(pts) - 1)
        self.w.writerow([f"{cx:.6f}", f"{cy:.6f}", round(area), b, w.tags.get("building:levels", ""), w.tags.get("building:flats", "")])
        self.n += 1
t = time.time()
with open(sys.argv[2], "w", newline="") as out:
    h = H(out); h.apply_file(sys.argv[1], locations=True, idx="flex_mem")
print("budynków", h.n, f"{time.time() - t:.0f} s")
