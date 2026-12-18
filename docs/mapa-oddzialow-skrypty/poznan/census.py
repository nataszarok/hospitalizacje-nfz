"""Siatka 1 km ze spisu 2021 (Eurostat Census GRID 2021, CC BY 4.0) → data/maps/census2021/pl-1km.csv (E, N, T).

Archiwum: https://gisco-services.ec.europa.eu/census/2021/Eurostat_Census-GRID_2021_V3.zip (ok. 540 MB, cała UE),
pobrane do data/maps/census2021/. Skrypt czyta CSV albo GeoPackage z archiwum (bez rozpakowania na dysk, gdy CSV)
i zostawia tylko kwadraty Polski: identyfikator GRD_ID „CRS3035RES1000mN<N>E<E>” = lewy dolny róg w EPSG:3035.

Użycie: python3 -I census.py <katalog repo>
"""
import csv, io, re, sqlite3, sys, tempfile, zipfile
from pathlib import Path

ROOT = Path(sys.argv[1])
SRC = ROOT / "data/maps/census2021/Eurostat_Census-GRID_2021_V3.zip"
OUT = ROOT / "data/maps/census2021/pl-1km.csv"
GRD = re.compile(r"N(\d+)E(\d+)")

def rows_csv(zf, name):
    with zf.open(name) as fh:
        for row in csv.DictReader(io.TextIOWrapper(fh, encoding="utf-8-sig")):
            yield row

def rows_gpkg(zf, name):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "grid.gpkg"
        with zf.open(name) as src, open(path, "wb") as dst:
            while chunk := src.read(1 << 24): dst.write(chunk)
        con = sqlite3.connect(path)
        table = [t for (t,) in con.execute("select table_name from gpkg_contents where data_type='features'")][0]
        cols = [c[1] for c in con.execute(f'pragma table_info("{table}")')]
        for rec in con.execute(f'select * from "{table}"'):
            yield dict(zip(cols, rec))

with zipfile.ZipFile(SRC) as zf:
    names = zf.namelist(); print("archiwum:", names)
    csvs = [n for n in names if n.lower().endswith(".csv")]; gpkgs = [n for n in names if n.lower().endswith(".gpkg")]
    rows = rows_csv(zf, csvs[0]) if csvs else rows_gpkg(zf, gpkgs[0])
    n = 0; total = 0.0; first = None
    with open(OUT, "w", newline="") as out:
        w = csv.writer(out); w.writerow(["E", "N", "T"])
        for row in rows:
            first = first or list(row.keys())
            country = str(row.get("CNTR_ID") or row.get("CNTR_CODE") or "")
            if "PL" not in country: continue
            m = GRD.search(str(row.get("GRD_ID") or row.get("GRD_NEWID") or ""))
            t = row.get("T") or row.get("POPULATION") or 0
            try: t = float(t)
            except (TypeError, ValueError): t = 0.0
            if not m or t <= 0: continue
            w.writerow([m.group(2), m.group(1), int(t)]); n += 1; total += t
print("kolumny:", first)
print(f"Polska: {n} kwadratów z ludnością, {total:,.0f} osób → {OUT}")
