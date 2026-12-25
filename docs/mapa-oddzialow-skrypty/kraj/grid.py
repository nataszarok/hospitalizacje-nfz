"""Budynki mieszkalne OSM dla Polski → komórki 500 m w siatce EPSG:3035 (zgodnej ze spisem 2021: kwadrat 1 km = 4 komórki).

Waga budynku jak w prototypie (poznan/compute.py): powierzchnia × kondygnacje (opis albo typ: blok 4, dom 1,5),
mieszkania × 55 m² gdy jest liczba mieszkań, building=yes z wagą 0,5. Wynik: E500, N500, waga, lon i lat środka budynków (ważone).

Użycie: python -I grid.py poland.osm.pbf wynik.csv   (pyosmium; ok. 20 min)
"""
import csv, math, sys, time
import osmium

RES = {"apartments": 4, "residential": 3, "house": 1.5, "detached": 1.5, "semidetached_house": 1.5, "terrace": 2,
       "bungalow": 1, "dormitory": 4, "farm": 1.5}
A, E2 = 6378137.0, 0.0066943800229; EE = math.sqrt(E2)
def q(phi):
    s = math.sin(phi); return (1 - E2) * (s / (1 - E2 * s * s) - 1 / (2 * EE) * math.log((1 - EE * s) / (1 + EE * s)))
PHI0, LAM0 = math.radians(52), math.radians(10); QP = q(math.pi / 2)
B1 = math.asin(q(PHI0) / QP); RQ = A * math.sqrt(QP / 2)
DD = A * math.cos(PHI0) / (math.sqrt(1 - E2 * math.sin(PHI0) ** 2) * RQ * math.cos(B1))
SB1, CB1 = math.sin(B1), math.cos(B1)
def laea(lon, lat):
    beta = math.asin(q(math.radians(lat)) / QP); dl = math.radians(lon) - LAM0
    sb, cb, cl = math.sin(beta), math.cos(beta), math.cos(dl)
    B = RQ * math.sqrt(2 / (1 + SB1 * sb + CB1 * cb * cl))
    return 4321000 + B * DD * cb * math.sin(dl), 3210000 + (B / DD) * (CB1 * sb - SB1 * cb * cl)

KX = 111320 * math.cos(math.radians(52)); KY = 110540
cells = {}
class H(osmium.SimpleHandler):
    n = 0
    def way(self, w):
        b = w.tags.get("building")
        if not b or not w.is_closed(): return
        if b in RES: levels, factor = RES[b], 1.0
        elif b == "yes": levels, factor = 2, 0.25
        else: return
        try: pts = [(n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError: return
        kx = 111320 * math.cos(math.radians(pts[0][1]))
        a = 0.0
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]): a += x1 * y2 - x2 * y1
        area = abs(a) / 2 * kx * KY
        if area < 25 or area > 50000: return
        lv = w.tags.get("building:levels")
        try:
            if lv: levels = max(1.0, min(30.0, float(lv.replace(",", "."))))
        except ValueError: pass
        wt = area * levels * factor
        fl = w.tags.get("building:flats")
        try:
            if fl and b in RES: wt = max(wt, float(fl) * 55)
        except ValueError: pass
        cx = sum(p[0] for p in pts[:-1]) / (len(pts) - 1); cy = sum(p[1] for p in pts[:-1]) / (len(pts) - 1)
        E, N = laea(cx, cy); key = (int(E // 500), int(N // 500))
        c = cells.get(key)
        if c is None: cells[key] = [wt, wt * cx, wt * cy]
        else: c[0] += wt; c[1] += wt * cx; c[2] += wt * cy
        self.n += 1
t = time.time(); h = H(); h.apply_file(sys.argv[1], locations=True, idx="flex_mem")
with open(sys.argv[2], "w", newline="") as out:
    wr = csv.writer(out); wr.writerow(["E500", "N500", "w", "lon", "lat"])
    for (e, n), (wt, sx, sy) in cells.items(): wr.writerow([e, n, round(wt, 1), f"{sx / wt:.6f}", f"{sy / wt:.6f}"])
print(f"budynki {h.n}, komórek {len(cells)}, {time.time() - t:.0f} s")
