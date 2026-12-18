"""Składa docs/mapa-oddzialow-poznan.html z template.html i region.json (compute.py).

Kolejność (katalog roboczy poza repo, np. scratchpad):
  1. python buildings.py data/routing/osrm/poland.osm.pbf <kat>/buildings.csv 15.75 18.05 51.88 53.12   (pyosmium)
  2. python3 sites.py <kat> 14.6 19.2 51.2 53.8
  3. python3 compute.py <kat>   (Docker z OSRM)
  4. python3 pack.py <kat>
"""
import json, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
data = (Path(sys.argv[1]) / "region.json").read_text(encoding="utf-8").replace("</", "<\\/")
html = (HERE / "template.html").read_text(encoding="utf-8").replace("__DATA__", data)
out = ROOT / "docs" / "mapa-oddzialow-poznan.html"
out.write_text(html, encoding="utf-8")
print(out, f"{len(html) / 1024:.0f} KiB")
