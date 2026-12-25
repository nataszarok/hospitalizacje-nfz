"""Wstawia dane makiety (ward_mock_data.py → JSON) do <script id="mock-data"> w docs/mapa-oddzialow.html.

Dane dojazdu leżą obok w docs/mapa-oddzialow-dane/ (kraj/mock_tables.py). Użycie: python3 pack_mock.py ward_mock.json
Dołączenie nowego pytania do danych, które już są: python3 pack_mock.py ward_mock_<pytanie>.json --merge
(ward_mock_data.py z 3. argumentem). Placówki nowego pytania dostają numery z listy w makiecie albo nowe numery na jej końcu,
więc pytania, które już są, i ich pliki dojazdu się nie zmieniają.
"""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]; page = ROOT / "docs/mapa-oddzialow.html"
html = page.read_text(encoding="utf-8"); tag = '<script id="mock-data" type="application/json">'
i = html.index(tag) + len(tag); j = html.index("</script>", i)
data = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
if "--update" in sys.argv:
    # Nowe liczby dla pytań, które już są (np. po zmianie szacunku „<5”): wiersze w starej kolejności (pliki dojazdu wskazują
    # numery wierszy), numery placówek ze starej listy; wiersz, którego nie ma w nowych danych, zostaje z zerami.
    base = json.loads(html[i:j].replace("<\\/", "</"))
    idx = {p[3]: n for n, p in enumerate(base["providers"])}
    for n, p in enumerate(data["providers"]):
        if p[3] not in idx: idx[p[3]] = len(base["providers"]); base["providers"].append(p)
    for pid, pr in data["presets"].items():
        if pid not in base["presets"]: continue
        old = base["presets"][pid]; new = {data["providers"][r[0]][3]: r for r in pr["rows"]}
        rows = []
        for r in old["rows"]:
            nr = new.pop(base["providers"][r[0]][3], None)
            rows.append([r[0]] + nr[1:] if nr else [r[0], r[1], r[2], 0, 0, 0, [], r[7], 0])
        for key, nr in new.items(): rows.append([idx[key]] + nr[1:])  # nowe wiersze na końcu (bez adresów w plikach dojazdu)
        base["presets"][pid] = {**pr, "rows": rows}
        print(pid, "wierszy", len(old["rows"]), "→", len(rows))
    base["wardNames"].update(data["wardNames"])
    data = base
elif "--merge" in sys.argv:
    base = json.loads(html[i:j].replace("<\\/", "</"))
    idx = {p[3]: n for n, p in enumerate(base["providers"])}
    remap = {}
    for n, p in enumerate(data["providers"]):
        if p[3] not in idx: idx[p[3]] = len(base["providers"]); base["providers"].append(p)
        remap[n] = idx[p[3]]
    for pid, pr in data["presets"].items():
        for r in pr["rows"]: r[0] = remap[r[0]]
        base["presets"][pid] = pr
    base["wardNames"].update(data["wardNames"])
    data = base
page.write_text(html[:i] + json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + html[j:], encoding="utf-8")
print(page, len(data["presets"]), "pytań,", len(data["providers"]), "placówek")
