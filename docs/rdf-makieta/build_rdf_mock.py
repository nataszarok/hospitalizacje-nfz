"""Mockup of the hospital card tab „Finanse” from RDF KRS statements: docs/karta-szpitala-finanse-rdf.html.

    python docs/rdf-makieta/build_rdf_mock.py

Inputs (all must exist; the script stops instead of skipping something):
  data/rdf/finanse_rdf.json, data/rdf/kontrole.json   ← build_rdf_finance.py (stops when kontrole.json has errors)
  data/rdf/index.csv                                  ← rdf_import.py (files, document kinds)
  data/rdf/pilotaz_krs.csv, batche_pobierania.csv     hospital lists (name, city, PSZ level, legal form)
  data/rdf/szpitale_lista.csv                         ← build_rdf_hospital_list.py (entities outside the batch lists)
  docs/rdf-makieta/szablon.html                       page; {{KEY}} fields are filled here, a field left over is an error
  scripts/rdf_nazwy.csv                               names and cities corrected by hand (krs, nazwa, miasto); also read by the app data
  docs/rdf-makieta/uwagi.csv                          notes written by hand (krs, uwaga)
  docs/rdf-makieta/dzialalnosc.csv                    facts read by hand from activity reports (one row per company)
Notes that follow from the data (thousands of złoty, small entity, old year, KRS missing in the header, two versions,
known errors from rdf_wyjatki.csv) are written by this script, so they never go stale.
"""
from __future__ import annotations

import csv
import html
import json
import re
import sys
from collections import Counter
from pathlib import Path

# Mockup only (docs/, not part of the app); shared helpers stay in scripts/.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from rdf_names import NAME_FIXES, read_csv, pretty, short_form  # noqa: F401  (używane też przez build_rdf_design.py jako mock.*)

ROOT = Path(__file__).resolve().parents[2]
RDF = ROOT / "data" / "rdf"
HERE = Path(__file__).resolve().parent
OUT = ROOT / "docs" / "karta-szpitala-finanse-rdf.html"
LEVELS = ["I stopnia", "II stopnia", "III stopnia", "onkologiczny / pulmonologiczny", "pediatryczny", "ogólnopolski",
          "poza PSZ"]
SHOWN_CHECKS = ("bilans", "rzis")  # wyjątki pokazywane na karcie (v64 dotyczy tylko porównania z innym plikiem)

def plural(n: int, one: str, few: str, many: str) -> str:
    if n == 1:
        return one
    return few if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else many


def entity_info() -> tuple[dict[str, dict], dict[str, str]]:
    """KRS -> nazwa, miasto, poziom, forma, grupa; najpierw listy batchy, potem pełna lista szpitali."""
    info: dict[str, dict] = {}
    groups: dict[str, str] = {}
    for row in read_csv(RDF / "pilotaz_krs.csv"):
        info[row["krs"]] = {**row, "grupa": "pilotaż"}
        groups[row["krs"]] = "pilotaż"
    for row in read_csv(RDF / "batche_pobierania.csv"):
        info.setdefault(row["krs"], {**row, "grupa": f"batch {row['batch']}"})
        groups.setdefault(row["krs"], row["batch"])
    for row in read_csv(RDF / "szpitale_lista.csv"):
        if row["krs"] and row["krs"] not in info:
            info[row["krs"]] = {**row, "poziom_psz": row["poziom_psz"] or "poza PSZ", "grupa": "spoza batchy"}
    return info, groups


def auto_notes(entity: dict, checks: dict, latest: str) -> list[str]:
    """Uwagi do danych dla czytelnika karty. latest: najnowszy rok w danych wszystkich podmiotów."""
    krs, years = entity["krs"], sorted(entity["lata"], key=int)
    rows = entity["lata"].values()
    notes = []
    if any(r.get("w_tysiacach") for r in rows):
        notes.append("Sprawozdanie w tysiącach złotych: kwoty przeliczone na złote.")
    if any(r.get("jednostka_mala") for r in rows):
        notes.append("Sprawozdanie według wzoru dla jednostki małej: uproszczony rachunek zysków i strat, bez wyniku "
                     "operacyjnego (policzony: C + D − E).")
    if any(r.get("skonsolidowane") for r in rows):
        notes.append("Część danych pochodzi ze sprawozdania skonsolidowanego grupy kapitałowej, nie samej spółki.")
    if any(r.get("z_pdf") for r in rows):
        pdf_years = sorted((y for y, r in entity["lata"].items() if r.get("z_pdf")), key=int)
        notes.append(f"Sprawozdanie za {', '.join(pdf_years)} r. jest w KRS tylko jako PDF: kwoty odczytane z dokumentu "
                     "i sprawdzone ręcznie.")
    estimated = sorted((y for y, r in entity["lata"].items() if r.get("szacowane")), key=int)
    if estimated:
        own = [e for e in checks.get("szacunki", []) if e["krs"] == krs and e.get("zrodlo")]
        share = f"{own[0]['udzial_b_vi'] * 100:.1f}".replace(".", ",") if own else ""
        how = (f"podział według udziału składek ZUS z dokumentów szpitala ({share}% na B.VI)" if own
               else "podział według mediany szpitali podobnej wielkości (ok. 16–17% na B.VI)")
        notes.append(f"Wynagrodzenia (B.V) i ubezpieczenia (B.VI) za {', '.join(estimated)} r. to szacunek: informacja "
                     f"dodatkowa podaje je jedną kwotą, {how}.")
    if int(years[-1]) < int(latest):
        notes.append(f"Najnowsze sprawozdanie w RDF jest za {years[-1]} r.: dane za lata {years[0]}–{years[-1]}.")
    for item in checks["ostrzezenia"] + checks["wyjatki"]:
        if item["krs"] != krs:
            continue
        if item["kontrola"] == "naglowek":
            found = item["opis"].split(": ", 1)[1]
            notes.append("W nagłówku sprawozdania nie ma numeru KRS. Podmiot rozpoznany po NIP." if found == "(brak)"
                         else f"W sprawozdaniu wpisano błędny KRS ({found}). Podmiot rozpoznany po NIP.")
        elif item["kontrola"] == "okres":
            notes.append(f"Błędny okres w nagłówku sprawozdania za {item['rok']} ({item['opis'][6:]}). Rok przyjęto z daty końca okresu.")
        elif item["kontrola"] == "duplikat":
            notes.append(f"W RDF są dwie wersje sprawozdania za {item['rok']} r. Karta pokazuje nowszą.")
        elif item["kontrola"] in SHOWN_CHECKS and "wyjatek" in item:
            notes.append(item["wyjatek"])
    return notes


def li(items: list[str]) -> str:
    return "\n".join(f"        <li>{text}</li>" for text in items)


def main() -> int:
    fin = json.loads((RDF / "finanse_rdf.json").read_text(encoding="utf-8"))
    checks = json.loads((RDF / "kontrole.json").read_text(encoding="utf-8"))
    if checks["bledy"]:
        print(f"kontrole.json ma {len(checks['bledy'])} błędów: najpierw build_rdf_finance.py bez błędów.", file=sys.stderr)
        return 1
    index = read_csv(RDF / "index.csv")
    info, groups = entity_info()
    names = {row["krs"]: row for row in read_csv(NAME_FIXES)}
    manual = {row["krs"]: row["uwaga"] for row in read_csv(HERE / "uwagi.csv")}
    activity_rows = read_csv(HERE / "dzialalnosc.csv")

    problems, hospitals = [], []
    latest_year = max(y for e in fin["entities"] for y in e["lata"])
    for entity in fin["entities"]:
        krs = entity["krs"]
        base = info.get(krs)
        if not base:
            problems.append(f"{krs} {entity['nazwa'][:60]}: nie ma go na żadnej liście (pilotaż, batche, szpitale_lista.csv)")
            continue
        level = base.get("poziom_psz") or "poza PSZ"
        if level not in LEVELS:
            problems.append(f"{krs}: nieznany poziom PSZ „{level}”")
        latest = max(entity["lata"], key=int)
        src = entity["lata"][latest]["zrodlo"]
        folder = str(Path(src).parent)
        files = [{"r": r["rodzaj"], "p": r["plik"], "d": r.get("dokument", "")} for r in index
                 if r["plik"].startswith(folder + "/") and r["rodzaj"] in ("sprawozdanie_xml", "zalacznik", "pdf", "xades")]
        meta = next(r for r in index if r["plik"] == src)
        fixed = names.get(krs, {})
        notes = auto_notes(entity, checks, latest_year) + ([manual[krs]] if krs in manual else [])
        hospitals.append({
            "nip": entity["nip"], "krs": krs,
            "nazwa": fixed.get("nazwa") or pretty(base["nazwa"]),
            "pelna": entity["nazwa"],
            "miasto": fixed.get("miasto") or base["miasto"].title().replace(" Nad ", " nad "),
            "poziom": level,
            "forma": short_form(base.get("forma", "")),
            "grupa": base["grupa"],
            "rzis": entity["rzis"],
            "sporzadzono": meta["data_sporzadzenia"],
            "skonsolidowane": any(r.get("skonsolidowane") for r in entity["lata"].values()),
            "w_tysiacach": any(r.get("w_tysiacach") for r in entity["lata"].values()),
            "uwaga": " ".join(notes),
            "pliki": files,
            "lata": {y: {k: v for k, v in row.items() if k not in ("zrodlo", "z_roku", "skonsolidowane", "w_tysiacach", "jednostka_mala", "z_pdf")}
                     for y, row in entity["lata"].items()},
        })
    unknown = set(manual) | set(names) | {row["krs"] for row in activity_rows}
    unknown -= {h["krs"] for h in hospitals} | {row["krs"] for row in read_csv(RDF / "batche_pobierania.csv")}
    if unknown:
        problems.append(f"KRS z plików rdf_nazwy.csv i docs/rdf-makieta/*.csv, których nie ma w danych ani na listach: {', '.join(sorted(unknown))}")
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1

    keys = sorted({k for h in hospitals for row in h["lata"].values() for k in row})
    for h in hospitals:  # lata jako tablice w kolejności keys (bez powtarzania nazw pól)
        h["lata"] = {y: [row.get(k) for k in keys] for y, row in h["lata"].items()}

    n = len(hospitals)
    by_krs = {h["krs"]: h for h in hospitals}
    imported = {g for krs, g in groups.items() if any(r["krs"] == krs for r in index)}
    batch_numbers = sorted(int(g) for g in imported if g != "pilotaż")
    outside = sum(1 for h in hospitals if h["poziom"] == "poza PSZ")
    pilot = sum(1 for h in hospitals if h["grupa"] == "pilotaż")
    fields = {
        "N_PODMIOTOW": str(n),
        "TYTUL": f"Finanse szpitala ze sprawozdań KRS: makieta ({n} {plural(n, 'podmiot', 'podmioty', 'podmiotów')})",
        "ZAKRES": (f"Pilotaż ({pilot} szpitali) i batche {batch_numbers[0]}–{batch_numbers[-1]}: razem {n} "
                   f"{plural(n, 'podmiot', 'podmioty', 'podmiotów')}"
                   + (f", w tym {outside} spoza sieci PSZ." if outside else ".")),
    }

    # Działa: liczby z kontroli.
    c, schemas = checks["liczby"], Counter()
    for code, count in checks["wzory"].items():
        schemas["skonsolidowane" if "Skonsolidowana" in code else "jednostka mała" if "Mala" in code else "jednostka inna"] += count
    expected = {(w["krs"], w["kontrola"]): w for w in checks["wyjatki"]}
    def label(krs: str) -> str:
        """Nazwa do tekstu: z danych makiety, a dla podmiotu bez XML z listy szpitali (z miastem)."""
        if krs in by_krs:
            return by_krs[krs]["nazwa"]
        base = info.get(krs)
        return f"{names.get(krs, {}).get('nazwa') or pretty(base['nazwa'])} ({base['miasto'].title()})" if base else krs
    balance_doc = [f"{label(w['krs'])} {w['rok']}" for w in checks["wyjatki"] if w["kontrola"] == "bilans"]
    rzis_doc = [f"{label(w['krs'])} {w['rok']}" for w in checks["wyjatki"] if w["kontrola"] == "rzis"]
    v64_doc = [label(w["krs"]) for w in checks["wyjatki"] if w["kontrola"] == "v64"]
    v64_open = [label(w["krs"]) for w in checks["ostrzezenia"] if w["kontrola"] == "v64"]
    works = [
        f"{c['sprawozdania']} sprawozdań XML od {n} podmiotów. Wzory MF: "
        + ", ".join(f"{k} ({v})" for k, v in schemas.most_common()) + ".",
        f"Bilans się bilansuje w {c['bilans_zgodny']} z {c['lata']} lat (aktywa = pasywa)."
        + (f" Różnice są w samych dokumentach: {', '.join(balance_doc)}." if balance_doc else ""),
        "Sumy rachunku zysków i strat (koszty według rodzaju, wynik ze sprzedaży, operacyjny, brutto) zgadzają się"
        + (f" poza błędami w samych dokumentach: {', '.join(rzis_doc)}." if rzis_doc else " we wszystkich latach."),
        f"Wynik netto 2025 zgadza się z plikiem v64 w {c['v64_zgodne']} z {c['v64_porownane']} podmiotów (różnica do 0,15 mln zł)."
        + (f" Różnice wyjaśnione: {', '.join(v64_doc)}." if v64_doc else "")
        + (f" Do sprawdzenia: {', '.join(v64_open)}." if v64_open else ""),
        "Każdy przebieg porównuje dane z poprzednim i wypisuje zmienione wartości (<code>data/rdf/kontrole.json</code>).",
        "Pliki źródłowe (ZIP, XML, podpisy, załączniki PDF) są zapisane w <code>data/rdf/pobrane/&lt;KRS&gt;/&lt;rok&gt;/</code>.",
    ]

    # Ograniczenia: usterki dokumentów i braki.
    warn = Counter(w["kontrola"] for w in checks["ostrzezenia"])
    decoded = [r["plik"] for r in index if r["plik"].endswith(".tresc.xml")]
    count = lambda k: f"{k} {plural(k, 'sprawozdanie', 'sprawozdania', 'sprawozdań')}"  # noqa: E731
    cms, xades = sum(".sig." in p.lower() for p in decoded), sum("xades" in p.lower() for p in decoded)
    quirks = [f"{cms} {plural(cms, 'podpis', 'podpisy', 'podpisów')} CMS (.xml.sig)",
              f"{xades} {plural(xades, 'podpis', 'podpisy', 'podpisów')} XAdES z treścią w base64",
              f"{count(sum(1 for h in hospitals if h['w_tysiacach']))} w tysiącach złotych",
              f"{count(warn['naglowek'])} z błędnym albo pustym KRS w nagłówku",
              f"{count(warn['okres'])} z błędnym okresem",
              f"{warn['duplikat']} {plural(warn['duplikat'], 'podmiot', 'podmioty', 'podmiotów')} z dwiema różnymi wersjami za ten sam rok"]
    listed = [row for row in read_csv(RDF / "pilotaz_krs.csv") + read_csv(RDF / "batche_pobierania.csv")
              if groups.get(row["krs"]) in imported]
    pdf_kinds = {(r["krs"], r.get("dokument")) for r in index if r["rodzaj"] == "pdf"}
    missing = [row for row in listed if row["krs"] not in by_krs]
    only_pdf = [label(r["krs"]) for r in missing if (r["krs"], "sprawozdanie_finansowe") in pdf_kinds]
    nothing = [label(r["krs"]) for r in missing if (r["krs"], "sprawozdanie_finansowe") not in pdf_kinds]
    spans = Counter(f"{min(h['lata'], key=int)}–{max(h['lata'], key=int)}" for h in hospitals)
    limits = [
        "Sprawozdania mają usterki, które importer obsługuje: " + ", ".join(quirks) + ".",
        f"{len(missing)} z {len(listed)} szpitali z pobranych batchy nie ma danych XML."
        + (f" Tylko PDF: {', '.join(only_pdf)}." if only_pdf else "")
        + (f" Nic: {', '.join(nothing)}." if nothing else ""),
        "Lata danych: " + ", ".join(f"{span} ({count})" for span, count in spans.most_common()) + ".",
        f"{sum(1 for h in hospitals if h['rzis'] == 'kalkulacyjny')} z {n} podmiotów ma rachunek zysków i strat w wariancie "
        "kalkulacyjnym. Nie ma w nim kosztów według rodzaju, więc brak kosztów osobowych. Te dane są tylko w notach PDF.",
    ]
    fields["DZIALA"], fields["OGRANICZENIA"] = li(works), li(limits)

    # Sprawozdania z działalności: rozpoznane po treści (index.csv, kolumna dokument) i odczytane ręcznie.
    with_report = {r["krs"] for r in index if r.get("dokument") == "sprawozdanie_z_dzialalnosci" and r["krs"]}
    read = {row["krs"] for row in activity_rows}
    waiting = sorted(label(krs) for krs in with_report - read)
    fields["DZ_WSTEP"] = (f"Sprawozdanie z działalności jest w paczkach {len(with_report)} spółek (rozpoznane po treści PDF). "
                          f"To PDF bez wspólnego wzoru. Tabela pokazuje odczyt dla {len(read & with_report)} z nich"
                          + (f"; czeka na odczyt {len(waiting)}: {', '.join(waiting)}." if waiting else "."))
    esc = html.escape
    fields["DZ_WIERSZE"] = "\n".join(
        f'<tr><td>{esc(r["spolka"])}</td><td class="num">{esc(r["udzial_nfz"])}</td><td>{esc(r["zatrudnienie"])}</td>'
        f'<td class="p2">{esc(r["nadwykonania"])}</td><td class="p3">{esc(r["zdarzenia"])}</td></tr>' for r in activity_rows)

    data = json.dumps({"fields": fin["fields"], "k": keys, "h": hospitals}, ensure_ascii=False, separators=(",", ":"))
    fields["DANE"] = data.replace("</", "<\\/")  # tekst w <script> nie może zamknąć znacznika
    page = (HERE / "szablon.html").read_text(encoding="utf-8")
    used: set[str] = set()
    page = re.sub(r"\{\{(\w+)\}\}", lambda m: used.add(m.group(1)) or fields.get(m.group(1), m.group(0)), page)
    left = re.findall(r"\{\{\w+\}\}", page)
    if left or set(fields) - used:
        print(f"Szablon i builder się rozjechały. Pola bez wartości: {left}; wartości bez pola: {set(fields) - used}",
              file=sys.stderr)
        return 1
    OUT.write_text(page, encoding="utf-8")
    print(f"{n} podmiotów, {OUT.stat().st_size // 1024} KB -> {OUT.relative_to(ROOT)}")
    print(f"Sprawozdania z działalności: {len(with_report)} spółek, odczytane {len(read & with_report)}, czeka {len(waiting)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
