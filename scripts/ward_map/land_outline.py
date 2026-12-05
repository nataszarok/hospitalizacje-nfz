"""Kontur lądu Polski: suma województw PRG (bez morza terytorialnego, które ma warstwa A00_Granice_panstwa).

Wejście: data/maps/gminy/prg-wojewodztwa-pelne.geojson (WFS PRG A01, bez uproszczenia; fetch_prg z SIMPLIFY_DEG = 0).
Krawędź wspólna dwóch województw występuje dwa razy (topologia PRG) i się znosi; zostają krawędzie zewnętrzne,
które łączymy w pierścienie i upraszczamy (Douglas–Peucker). Wynik: data/maps/gminy/prg-lad.geojson.
"""
import json, sys
from collections import defaultdict
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from build_access_population import simplify_ring  # noqa: E402
g = json.load(open(ROOT / "data/maps/gminy/prg-wojewodztwa-pelne.geojson"))
cnt = defaultdict(int)
segs = []
for f in g["features"]:
    for poly in f["geometry"]["coordinates"]:
        for ring in poly:
            pts = [(round(x, 5), round(y, 5)) for x, y in ring]
            for a, b in zip(pts, pts[1:]):
                if a == b: continue
                k = (a, b) if a < b else (b, a); cnt[k] += 1; segs.append((a, b))
outer = [(a, b) for a, b in segs if cnt[(a, b) if a < b else (b, a)] == 1]
nxt = defaultdict(list)
for a, b in outer: nxt[a].append(b)
used = set(); rings = []
for a, b in outer:
    if (a, b) in used: continue
    ring = [a]; cur, nb = a, b
    while (cur, nb) not in used:
        used.add((cur, nb)); ring.append(nb); cur = nb
        cand = [x for x in nxt[cur] if (cur, x) not in used]
        if not cand: break
        nb = cand[0]
    if len(ring) > 20: rings.append(ring)
rings.sort(key=len, reverse=True)
out = [[simplify_ring(r, 0.001)] for r in rings[:3]]
print("pierścienie:", len(rings), "największe:", [len(r) for r in rings[:5]], "po uproszczeniu:", [len(p[0]) for p in out])
json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"nazwa": "Polska (ląd)"},
           "geometry": {"type": "MultiPolygon", "coordinates": out}}]}, open(ROOT / "data/maps/gminy/prg-lad.geojson", "w"))
