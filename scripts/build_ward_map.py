"""Dane strony /szpitale/mapa (mapa oddziałów) → public/data/wards/.

Wejście (data/, poza repo; skrypty liczące w scripts/ward_map/):
- data/routing/ward-map/counts.json — pytania i placówki z plików NFZ 2025 (ward_map/ward_counts.py → merge_counts.py);
- data/routing/ward-map/tables/baza.js — komórki ludności, gminy, powiaty, adresy (ward_map/mock_tables.py);
- data/maps/gminy/prg-lad-brzeg.geojson — kontur lądu bez morskich wód wewnętrznych (ward_map/coast_outline.py);
- data/maps/gminy/prg-wojewodztwa-pelne.geojson — granice województw (białe linie na mapie, jak mapa katalogu /szpitale);
- data/routing/ward-map/tables/<pytanie>.js — adresy pytania i K najbliższych adresów każdej komórki
  (ward_map/mock_tables.py, ward_map/add_preset_tables.py; OSRM 6.0 w Dockerze).

Wynik (gzip):
- wards/base.json.gz: komórki (base64: <HHBHI> e, n, rozmiar, gmina, ludność), gminy, powiaty, kontur, adresy;
- wards/questions.json.gz: pytania (etykiety, warianty, typowe JGP, profil pacjentów, wiersze placówek), placówki, nazwy oddziałów;
- wards/<pytanie>.json.gz: adresy pytania (sites) i najbliższe adresy komórek (base64: <HBBB> adres, min bez korków,
  min w szczycie, km; osobno szpitale z oddziałem `near` i bez oddziału `nearOff`).

Wiersz placówki: [placówka, na oddziale, poza oddziałem, wszystkie hosp. oddziału, top oddziały [[kod, hosp.]], znacznik]
(znacznik: 1 = porody szacowane z programu KOC, 2 = szpital z oddziałem dla dzieci w wariancie dla dzieci).
Adres pytania (site): [wiersz, adres w base.places, udział wolumenu placówki, rodzaj (0 adres RPWDL, 1 adres szpitala, 2 punkt miasta),
łóżka oddziału pod adresem z RPWDL (0 = brak danych; symulacja „dokąd pojadą”)].

Użycie: python3 scripts/build_ward_map.py
"""
import base64, gzip, json, struct, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from build_access_population import simplify_ring  # noqa: E402
SRC = ROOT / "data/routing/ward-map"
OUT = ROOT / "public/data/wards"
VERSION = 1


def read_js(path: Path):
    """Obiekt JSON z pliku `window.X = {...};` albo `window.X[...] = {...};`."""
    text = path.read_text(encoding="utf-8")
    start = text.index("{", text.index("= ") if "] = " not in text else text.index("] = "))
    return json.loads(text[start:text.rstrip().rstrip(";").rstrip().rindex("}") + 1])


def variant_slug(pid: str) -> str:
    """Wariant w adresie strony (`wariant=`): końcówka adresu pytania, np. `ortopedia_dzieci` → `dzieci`."""
    suffix = pid.rsplit("_", 1)[-1]
    assert suffix in ("dorosli", "dzieci"), f"{pid}: nieznany wariant"
    return suffix


def encode_geometry(geometry: dict, tol: float = 0.0) -> list:
    """Geometria jak w baza.js: wielokąty → pierścienie, punkt × 1e4, potem różnice kolejnych punktów (`tol`: uproszczenie)."""
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    out = []
    for polygon in polygons:
        rings = []
        for ring in polygon:
            ring = simplify_ring([tuple(p) for p in ring], tol) if tol else ring
            q = [(round(x * 1e4), round(y * 1e4)) for x, y in ring]
            enc = [q[0][0], q[0][1]]
            for (a, b), (c, d) in zip(q, q[1:]): enc += [c - a, d - b]
            rings.append(enc)
        out.append(rings)
    return out


def read_geojson(name: str) -> list:
    return json.loads((ROOT / "data/maps/gminy" / name).read_text(encoding="utf-8"))["features"]


def write_gz(path: Path, data) -> int:
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    path.write_bytes(gzip.compress(raw, 9, mtime=0))
    return path.stat().st_size


def main():
    counts = json.loads((SRC / "counts.json").read_text(encoding="utf-8"))
    base = read_js(SRC / "tables/baza.js")
    n_cells = base["nCells"]
    assert len(base64.b64decode(base["cells"])) == n_cells * 11, "komórki: zła długość"
    OUT.mkdir(parents=True, exist_ok=True)

    size = write_gz(OUT / "base.json.gz", {
        "version": VERSION, "source": base["source"], "nCells": n_cells, "cells": base["cells"],
        "gminy": base["gminy"], "powiaty": base["powiaty"], "country": encode_geometry(read_geojson("prg-lad-brzeg.geojson")[0]["geometry"]),
        # Województwa w kolejności kodu TERYT: tylko granice (linie), uproszczone do ok. 200 m.
        "regions": [encode_geometry(f["geometry"], 0.002) for f in sorted(read_geojson("prg-wojewodztwa-pelne.geojson"), key=lambda f: f["properties"]["kod"])], "places": base["places"],
    })
    print(f"base.json.gz {size / 1e6:.2f} MB, komórek {n_cells}, adresów {len(base['places'])}")

    # Oddział (pole „Oddział” w panelu) = etykieta; adres strony: slug pytania o cały oddział tej etykiety.
    presets = counts["presets"]
    ward_slug = {}
    for pid, p in presets.items():
        if not p.get("variant") and not p.get("jLabel"): ward_slug[p["wardLabel"]] = pid
    for pid, p in presets.items(): ward_slug.setdefault(p["wardLabel"], pid)

    questions = {}
    for pid, p in presets.items():
        table = read_js(SRC / f"tables/{pid}.js")
        rows = [[r[0], r[3], r[4], r[5], r[6], r[8]] for r in p["rows"]]
        sites = [[s[0], s[1], s[2], s[3], s[4]] for s in table["sites"]]
        assert all(s[0] < len(rows) for s in sites), f"{pid}: adres wskazuje brakujący wiersz"
        assert all(lp < len(table["places"]) for _, lp, *_ in sites), f"{pid}: zły adres lokalny"
        assert all(g < len(base["places"]) for g in table["places"]), f"{pid}: adres spoza base.places"
        for key in ("near", "nearOff"):
            if key in table: assert len(base64.b64decode(table[key])) == n_cells * table["K"] * 5, f"{pid}: {key} zła długość"
        size = write_gz(OUT / f"{pid}.json.gz", {"version": VERSION, "K": table["K"], "places": table["places"], "sites": sites,
                                                  "near": table["near"], **({"nearOff": table["nearOff"]} if "nearOff" in table else {})})
        variant = p.get("variant")
        questions[pid] = {
            "label": p["label"], "ward": ward_slug[p["wardLabel"]], "wardLabel": p["wardLabel"],
            **({"variant": variant, "variantSlug": variant_slug(pid)} if variant else {}),
            **({"jLabel": p["jLabel"]} if p.get("jLabel") else {}),
            "rel": "na" if p["rel"] == "na" else "all",  # „Gdzie rozliczone”: na oddziale albo wszystkie (bez „poza”)
            **({"tJ": p["tJ"]} if p.get("tJ") else {}), **({"kidsWard": p["kidsWard"]} if p.get("kidsWard") else {}),
            "profile": p["profile"], "rows": rows,
        }
        print(f"{pid}.json.gz {size / 1e6:.2f} MB, wierszy {len(rows)}, adresów {len(sites)}")

    size = write_gz(OUT / "questions.json.gz", {
        "version": VERSION, "year": 2025, "providers": [[p[0], p[1], p[2], p[3]] for p in counts["providers"]],
        "wardNames": counts["wardNames"], "questions": questions,
    })
    print(f"questions.json.gz {size / 1e6:.2f} MB, pytań {len(questions)}, placówek {len(counts['providers'])}")


if __name__ == "__main__":
    sys.exit(main())
