"""Składa makietę docs/karta-szpitala-oddzialy.html z szablonu i danych.

Z katalogu repo:
  python3 docs/makieta-struktura/extract.py docs/makieta-struktura   # dane → hospitals.json
  python3 docs/makieta-struktura/gen.py                             # szablon + dane → makieta
"""
import json
from pathlib import Path

HERE = Path(__file__).parent
SHORT = {
    "11|9570730409": 'UCK Gdańsk<span class="extra"> · 1210 łóżek</span>',
    "11|5551783839": 'Chojnice<span class="extra"> · 331 łóżek</span>',
    "01|8831598671": 'Kłodzko<span class="extra"> · 587 łóżek</span>',
}
hospitals = json.loads((HERE / "hospitals.json").read_text(encoding="utf-8"))
for h in hospitals:
    h["short"] = SHORT[h["key"]]
html = (HERE / "template2.html").read_text(encoding="utf-8").replace("__DATA__", json.dumps(hospitals, ensure_ascii=False))
(HERE.parent / "karta-szpitala-oddzialy.html").write_text(html, encoding="utf-8")
print("docs/karta-szpitala-oddzialy.html")
