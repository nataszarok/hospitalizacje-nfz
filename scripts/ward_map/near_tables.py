"""Tabele najbliższych adresów wszystkich pytań od nowa po zmianie listy placówek (np. reguły full_hospitals.py), w jednym przebiegu.

Działa, gdy nowe pytania są podzbiorem starych: adresy placówek (sites) bierze ze starych tabel, nowych adresów nie szuka
(nowa placówka: add_preset_tables.py). Nowe pytanie o świadczenia (np. zakres neurochirurgii) bierze adresy tych samych szpitali
z tabeli oddziału, na którym szpital rozlicza najwięcej tych świadczeń, a gdy takiej nie ma — z dowolnej tabeli. Czas, który stara tabela już zna, zostaje; brakujące trasy liczy OSRM od środka komórki.
Kandydaci dla paczki komórek: po CANDIDATES najbliższych adresów każdej listy z siatki 3 km (far.npz).

Zapisuje counts.json i tables/<pytanie>.js; poprzednie pliki kopiuje do data/routing/ward-map/previous/.
Użycie: python3 scripts/ward_map/near_tables.py <nowe counts z ward_counts.py>   (Docker; wymaga numpy), potem scripts/build_ward_map.py
"""
import base64, json, shutil, sys, time, urllib.request, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from far_table import PORTS, SRC, inv, read_base, start  # noqa: E402

K = 3; CHUNK = 200; CANDIDATES = 8; WORKERS = 6
NEAR = np.dtype([("place", "<u2"), ("free", "u1"), ("peak", "u1"), ("km", "u1")])


def read_table(pid):
    text = (SRC / f"tables/{pid}.js").read_text(encoding="utf-8")
    return json.loads(text[text.index("{", text.index("] = ")):].strip().rstrip(";"))


def remap_sites(old, new, pid, table):
    """Adresy starej tabeli przypisane do wierszy nowego pytania (po kluczu placówki): [wiersz, adres w baza.js, udział, rodzaj, łóżka]."""
    row_of = {new["providers"][r[0]][3]: i for i, r in enumerate(new["presets"][pid]["rows"])}
    key_of = [old["providers"][r[0]][3] for r in old["presets"][pid]["rows"]]
    sites = [[row_of[key_of[s[0]]], table["places"][s[1]], *s[2:]] for s in table["sites"] if key_of[s[0]] in row_of]
    assert not set(row_of) - set(key_of), f"{pid}: placówki spoza starej tabeli — użyj add_preset_tables.py"
    lost = [new["providers"][new["presets"][pid]["rows"][i][0]][:2] for i in set(range(len(row_of))) - {s[0] for s in sites}]
    if lost: print(f"{pid}: bez adresu także w starej tabeli (nie ma ich na mapie): {lost}")
    return sites


def borrow_sites(old, new, pid, tables):
    """Adresy nowego pytania z tabel innych pytań (ta sama placówka); wynik jak remap_sites."""
    by_code = {code: q for q, p in old["presets"].items() if not p.get("jLabel") and not p.get("variant") for code in p["oWards"]}
    index = {}
    for q, table in tables.items():
        rows = old["presets"][q]["rows"]
        for s in table["sites"]: index.setdefault((q, old["providers"][rows[s[0]][0]][3]), []).append([table["places"][s[1]], *s[2:]])
    sites, lost = [], []
    for i, r in enumerate(new["presets"][pid]["rows"]):
        key = new["providers"][r[0]][3]
        order = ([by_code[c] for c in new["presets"][pid]["oWards"] if r[3] > 0 and c in by_code] + [by_code[c] for c, _ in r[6] if c in by_code] + list(tables))
        found = next((index[q, key] for q in order if (q, key) in index), None)
        if found: sites += [[i, *s] for s in found]
        else: lost.append(new["providers"][r[0]][:2])
    if lost: print(f"{pid}: bez adresu w żadnej tabeli (nie ma ich na mapie): {lost}")
    return sites


def has_ward(preset, row):
    """Lista „near” (z oddziałem) albo „nearOff”: w pytaniu o świadczenia liczy się rozliczenie na oddziale."""
    return (row[3] if preset["jLabel"] else row[5]) > 0


def nearest(times, columns):
    """Dla każdej komórki numery K kolumn z najkrótszym czasem (rosnąco)."""
    return np.array(columns)[np.argsort(times[:, columns], 1, kind="stable")[:, :K]]


def main():
    old = json.loads((SRC / "counts.json").read_text(encoding="utf-8")); new = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    places, cells, E, N = read_base(); far = np.load(SRC / "far.npz"); grid, square = far["minutes"], far["square"]
    order = np.argsort(square, kind="stable")
    tables, sites, sets, known = {}, {}, {}, []
    source = {pid: read_table(pid) for pid in old["presets"]}
    for pid, preset in new["presets"].items():
        tables[pid] = table = source.get(pid, {}); rows = preset["rows"]
        # Zakres świadczeń z nowymi placówkami (np. po dopisaniu grupy JGP): adresy jak w nowym pytaniu.
        old_keys = {old["providers"][r[0]][3] for r in old["presets"][pid]["rows"]} if table else set()
        grown = bool(preset["jLabel"]) and not {new["providers"][r[0]][3] for r in rows} <= old_keys
        sites[pid] = remap_sites(old, new, pid, table) if table and not grown else borrow_sites(old, new, pid, source)
        sets[pid, "near"] = sorted({s[1] for s in sites[pid] if has_ward(preset, rows[s[0]])})
        off = sorted({s[1] for s in sites[pid] if not has_ward(preset, rows[s[0]])})
        if off: sets[pid, "nearOff"] = off
        for key in ("near", "nearOff"):
            if key in table: known.append((np.array(table["places"]), np.frombuffer(base64.b64decode(table[key]), NEAR).reshape(-1, K)))
    top = {name: np.array(js)[np.argpartition(grid[:, js], min(CANDIDATES, len(js)) - 1, 1)[:, :CANDIDATES]] for name, js in sets.items()}
    out = {name: np.zeros((len(cells), K), NEAR) for name in sets}

    def ask(port, points, targets, annotations):
        n = len(points)
        url = (f"http://127.0.0.1:{port}/table/v1/driving/" + ";".join(f"{lon:.5f},{lat:.5f}" for lon, lat in points) + ";"
               + ";".join(f"{places[j][0]:.5f},{places[j][1]:.5f}" for j in targets)
               + f"?sources={';'.join(map(str, range(n)))}&destinations={';'.join(str(n + i) for i in range(len(targets)))}&annotations={annotations}")
        return json.load(urllib.request.urlopen(url, timeout=900))

    number = lambda rows: np.array([[9e7 if v is None else v for v in row] for row in rows])

    def job(i):
        cell = order[i:i + CHUNK]; squares = np.unique(square[cell])
        targets = np.unique(np.concatenate([t[squares].ravel() for t in top.values()])); column = {j: c for c, j in enumerate(targets.tolist())}
        points = [inv(E[c], N[c]) for c in cell]
        free = ask(5071, points, targets, "duration,distance"); peak = ask(5072, points, targets, "duration")
        value = np.stack([number(free["durations"]) / 60, number(peak["durations"]) / 60, number(free["distances"]) / 1000])
        for index, near in known:
            part = near[cell]; r, k = np.nonzero(part["free"] < 255); entry = part[r, k]
            c = np.array([column.get(j, -1) for j in index[entry["place"]].tolist()], int); ok = c >= 0
            for plane, field in enumerate(("free", "peak", "km")): value[plane, r[ok], c[ok]] = entry[field][ok]
        rounded = np.minimum(np.rint(value), 255).astype(np.uint8); here = np.arange(len(cell))[:, None]
        for name, js in sets.items():
            best = nearest(value[0], [column[j] for j in js if j in column]); block = np.zeros(best.shape, NEAR)
            block["place"] = targets[best]
            for plane, field in enumerate(("free", "peak", "km")): block[field] = rounded[plane][here, best]
            out[name][cell] = block

    with ThreadPoolExecutor(2) as pool: names = list(pool.map(start, PORTS))
    try:
        began = time.time(); starts = range(0, len(order), CHUNK)
        with ThreadPoolExecutor(WORKERS) as pool:
            for done, _ in enumerate(pool.map(job, starts), 1):
                if done % 100 == 0: print(f"{done}/{len(starts)} paczek, {time.time() - began:.0f} s", flush=True)
    finally:
        for name in names: subprocess.run(["docker", "stop", name], capture_output=True)

    backup = SRC / "previous"; backup.mkdir(exist_ok=True)
    for path in [SRC / "counts.json", *(SRC / f"tables/{pid}.js" for pid in source)]: shutil.copy2(path, backup / path.name)
    for pid in tables:
        used = sorted({s[1] for s in sites[pid]}); local = np.zeros(len(places), "<u2"); local[used] = range(len(used))
        table = {"K": K, "places": used, "sites": [[s[0], int(local[s[1]]), *s[2:]] for s in sites[pid]]}
        for key in ("near", "nearOff"):
            if (pid, key) not in out: continue
            near = out[pid, key]; change = "nowa lista"
            if key in tables[pid]:
                before = np.frombuffer(base64.b64decode(tables[pid][key]), NEAR).reshape(-1, K)
                change = f"komórek z innym czasem do najbliższego {(near['free'][:, 0] != before['free'][:, 0]).mean():.1%}"
            print(f"{pid} {key}: adresów {len(sets[pid, key])}, {change}")
            near["place"] = local[near["place"]]; table[key] = base64.b64encode(near.tobytes()).decode()
        (SRC / f"tables/{pid}.js").write_text(f"window.MAPA_PYTANIA = window.MAPA_PYTANIA || {{}};\nwindow.MAPA_PYTANIA[{json.dumps(pid)}] = "
                                              + json.dumps(table, separators=(",", ":")) + ";\n", encoding="utf-8")
    shutil.copy2(sys.argv[1], SRC / "counts.json")


if __name__ == "__main__":
    main()
