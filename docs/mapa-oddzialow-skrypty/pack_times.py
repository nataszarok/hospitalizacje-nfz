"""Pakuje macierz czasów do makiety: miasta z makiety × skupiska punktów ludności, minuty w uint8 (base64).

Skupisko = punkty jednego powiatu w komórce ~CELL_KM (czas = średnia ważona ludnością).
Użycie: python pack_times.py <scratch>
"""
import base64, json, sys
from pathlib import Path
import numpy as np

S = Path(sys.argv[1]); CELL_KM = 12.0
meta = json.load(open(S / "roads/meta.json")); times = np.load(S / "roads/times.npy")
PW = json.load(open(S / "powiaty.json")); M = json.load(open(S / "ward_mock.json"))
pts = np.array(PW["points"], dtype=float).reshape(-1, 4)
needed = sorted({M["providers"][r[0]][1] for p in M["presets"].values() for r in p["rows"]})
cidx = {n: i for i, n in enumerate(meta["cities"])}
missing = [c for c in needed if c not in cidx]
cities = [c for c in needed if c in cidx]
step = CELL_KM / PW["kmPerUnit"]
keys = [(int(p[3]), int(p[0] // step), int(p[1] // step)) for p in pts]
okeys = {k: i for i, k in enumerate(dict.fromkeys(keys))}
po = np.array([okeys[k] for k in keys])
n_o = len(okeys)
sub = times[[cidx[c] for c in cities]]  # miasta × punkty
sub = np.where(np.isfinite(sub), sub, 255.0)
w = pts[:, 2]
agg = np.zeros((n_o, len(cities)))
wsum = np.bincount(po, weights=w, minlength=n_o)
for ci in range(len(cities)):
    agg[:, ci] = np.bincount(po, weights=sub[ci] * w, minlength=n_o) / np.maximum(wsum, 1)
# Skupiska bez ludności (wagi 0): zwykła średnia
zero = wsum == 0
if zero.any():
    for ci in range(len(cities)):
        agg[zero, ci] = (np.bincount(po, weights=sub[ci], minlength=n_o) / np.bincount(po, minlength=n_o))[zero]
mat = np.clip(np.round(agg), 0, 255).astype(np.uint8)
out = dict(cities=cities, origins=n_o, pointOrigin=po.tolist(), minutes=base64.b64encode(mat.tobytes()).decode())
(S / "times_pack.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
print("miasta", len(cities), "brak w macierzy", missing, "skupiska", n_o, "bajty", (S / "times_pack.json").stat().st_size)
