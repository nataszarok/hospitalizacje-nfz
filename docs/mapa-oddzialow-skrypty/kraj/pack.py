"""Kopiuje szablon strony krajowej do docs/mapa-oddzialow-kraj.html (dane: docs/mapa-kraj/*.js z compute.py).

Kolejność: grid.py → ../poznan/census.py → ../poznan/sites.py <kat> PL → compute.py <kat> → pack.py
"""
from pathlib import Path
HERE = Path(__file__).resolve().parent
out = HERE.parents[1] / "mapa-oddzialow-kraj.html"
out.write_text((HERE / "template.html").read_text(encoding="utf-8"), encoding="utf-8")
print(out)
