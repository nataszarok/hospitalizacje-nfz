"""Łączy liczby pytań mapy oddziałów (ward_counts.py → JSON) z plikiem data/routing/ward-map/counts.json.

Tabele dojazdu (data/routing/ward-map/tables/<pytanie>.js) wskazują numery wierszy pytania, więc pytania, które już są,
nie mogą zmienić kolejności wierszy bez ponownego przeliczenia dojazdu.

Użycie:
  python3 merge_counts.py ward_counts_<pytania>.json            # zastąp całość
  python3 merge_counts.py ward_counts_<pytania>.json --merge    # dodaj albo zastąp wybrane pytania (potem add_preset_tables.py)
  python3 merge_counts.py ward_counts_<pytania>.json --update   # nowe liczby, stara kolejność wierszy (bez nowego dojazdu)
Wynik czyta scripts/build_ward_map.py.
"""
import json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]; OUT = ROOT / "data/routing/ward-map/counts.json"
data = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
if "--update" in sys.argv:
    # Wiersze w starej kolejności, numery placówek ze starej listy; wiersz, którego nie ma w nowych danych, zostaje z zerami.
    base = json.loads(OUT.read_text(encoding="utf-8"))
    idx = {p[3]: n for n, p in enumerate(base["providers"])}
    for p in data["providers"]:
        if p[3] not in idx: idx[p[3]] = len(base["providers"]); base["providers"].append(p)
    for pid, pr in data["presets"].items():
        if pid not in base["presets"]: continue
        old = base["presets"][pid]; new = {data["providers"][r[0]][3]: r for r in pr["rows"]}
        rows = []
        for r in old["rows"]:
            nr = new.pop(base["providers"][r[0]][3], None)
            rows.append([r[0]] + nr[1:] if nr else [r[0], r[1], r[2], 0, 0, 0, [], r[7], 0])
        for key, nr in new.items(): rows.append([idx[key]] + nr[1:])  # nowe wiersze na końcu (bez adresów w tabelach dojazdu)
        base["presets"][pid] = {**pr, "rows": rows}
        print(pid, "wierszy", len(old["rows"]), "→", len(rows))
    base["wardNames"].update(data["wardNames"])
    data = base
elif "--merge" in sys.argv:
    base = json.loads(OUT.read_text(encoding="utf-8"))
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
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(OUT, len(data["presets"]), "pytań,", len(data["providers"]), "placówek")
