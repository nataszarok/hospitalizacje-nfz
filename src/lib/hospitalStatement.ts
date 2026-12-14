/**
 * Zakładka „Finanse” karty szpitala: roczne sprawozdanie finansowe podmiotu (NIP) z Repozytorium Dokumentów Finansowych KRS.
 * Plik `build-data/hospitals/statements.json.gz` buduje `scripts/build_hospital_statement.py`; kartę liczy build.
 * Pola wspólne z raportem `/finanse` i ich wartości pochodne liczy `deriveFinanceYear` (`financeReport.ts`).
 */
import { deriveFinanceYear, FINANCE_FIELDS, ratioOrNull, type FinanceField, type FinanceYear } from "@/lib/financeReport";

/** Pola w pliku (kolejność kolumn jak `FIELDS` w `build_hospital_statement.py`): pola raportu i szczegóły bilansu. */
export const STATEMENT_FIELDS = [
  ...FINANCE_FIELDS,
  "srodki_pieniezne", "naleznosci_krotkoterminowe", "rezerwy", "wynik_lat_ubieglych", "rozliczenia_miedzyokresowe",
  "kredyty_pozyczki", "inne_zobowiazania_finansowe", "zobowiazania_publicznoprawne", "zobowiazania_wynagrodzenia",
  "wynik_sprzedazy", "wynik_operacyjny", "odsetki",
] as const;
export type StatementField = (typeof STATEMENT_FIELDS)[number];

/** Szpital w pliku: KRS, wariant rachunku zysków i strat, lata (wartości w kolejności pól), lata z szacunkiem B.V/B.VI. */
export type StatementTuple = [krs: string, variant: string, years: Record<string, (number | null)[]>, estimated: string[]];
export interface StatementFile { version: 1; fields: string[]; hospitals: Record<string, StatementTuple> }

/** Rok sprawozdania: wartości pochodne raportu i pola bilansu spoza raportu. */
export interface StatementYear extends FinanceYear {
  all: Record<StatementField, number | null>;
  /** Koszty ogółem: operacyjne, pozostałe operacyjne i finansowe. */
  costs: number | null;
  /** Zobowiązania i rezerwy / aktywa. */
  debtToAssets: number | null;
  /** Zobowiązania wobec dostawców / koszty operacyjne × 365. */
  supplierDays: number | null;
}

export interface HospitalStatement {
  krs: string;
  /** Rachunek zysków i strat: „porownawczy” (koszty według rodzaju) albo „kalkulacyjny” (według funkcji). */
  variant: string;
  /** Lata rosnąco. */
  years: string[];
  byYear: Record<string, StatementYear>;
}

const sumOrNull = (...values: (number | null)[]) => values.some((v) => v !== null) ? values.reduce<number>((a, v) => a + (v ?? 0), 0) : null;

export function deriveStatementYear(all: Record<StatementField, number | null>, estimated = false): StatementYear {
  const base = deriveFinanceYear(Object.fromEntries(FINANCE_FIELDS.map((f) => [f, all[f]])) as Record<FinanceField, number | null>, estimated);
  const supplier = ratioOrNull(all.zobowiazania_dostawy_uslugi, all.koszty_operacyjne);
  return {
    ...base,
    all,
    costs: sumOrNull(all.koszty_operacyjne, all.pozostale_koszty_operacyjne, all.koszty_finansowe),
    debtToAssets: ratioOrNull(sumOrNull(base.debt, all.rezerwy), all.aktywa),
    supplierDays: supplier === null ? null : supplier * 365,
  };
}

/** Sprawozdanie szpitala (po NIP) albo `null`, gdy pliku nie ma albo szpital nie ma w nim danych. */
export function hospitalStatement(file: StatementFile | null, nip: string): HospitalStatement | null {
  const row = file?.hospitals[nip];
  if (!file || !row) return null;
  if (file.version !== 1) throw new Error("Nieznana wersja pliku sprawozdań.");
  const [krs, variant, years, estimated] = row;
  const index = STATEMENT_FIELDS.map((field) => file.fields.indexOf(field));
  const list = Object.keys(years).sort();
  if (!list.length) return null;
  return {
    krs, variant, years: list,
    byYear: Object.fromEntries(list.map((year) => [year, deriveStatementYear(
      Object.fromEntries(STATEMENT_FIELDS.map((field, i) => [field, index[i] < 0 ? null : years[year][index[i]] ?? null])) as Record<StatementField, number | null>,
      estimated.includes(year),
    )])),
  };
}

/** Pozycja wykresu: klucz, nazwa i wartość roku. */
export interface StatementPart { key: string; label: string; get: (y: StatementYear) => number | null }

/** Koszty według rodzaju (wariant porównawczy). Kontrakty lekarzy i pielęgniarek są zwykle w usługach obcych. */
export const COST_ITEMS: StatementPart[] = [
  { key: "wynagrodzenia", label: "Wynagrodzenia", get: (y) => y.all.wynagrodzenia },
  { key: "ubezpieczenia", label: "Składki i świadczenia dla pracowników", get: (y) => y.all.ubezpieczenia_swiadczenia },
  { key: "uslugi_obce", label: "Usługi obce (w tym kontrakty)", get: (y) => y.all.uslugi_obce },
  { key: "materialy", label: "Materiały i energia (w tym leki)", get: (y) => y.all.materialy_energia },
  { key: "amortyzacja", label: "Amortyzacja", get: (y) => y.all.amortyzacja },
  { key: "pozostale", label: "Podatki, towary i pozostałe", get: (y) => sumOrNull(y.all.podatki_oplaty, y.all.pozostale_koszty_rodzajowe, y.all.wartosc_towarow) },
];

/** Zobowiązania według tytułu; „Pozostałe” = zobowiązania razem minus wymienione (np. inwestycyjne, leasing). */
export const DEBT_ITEMS: StatementPart[] = [
  { key: "kredyty", label: "Kredyty i pożyczki", get: (y) => y.all.kredyty_pozyczki },
  { key: "dostawcy", label: "Dostawcy (leki, usługi)", get: (y) => y.all.zobowiazania_dostawy_uslugi },
  { key: "publiczne", label: "ZUS i podatki", get: (y) => y.all.zobowiazania_publicznoprawne },
  { key: "wynagrodzenia", label: "Wynagrodzenia", get: (y) => y.all.zobowiazania_wynagrodzenia },
  { key: "pozostale", label: "Pozostałe", get: (y) => y.debt === null ? null : Math.max(0, y.debt - (y.all.kredyty_pozyczki ?? 0) - (y.all.zobowiazania_dostawy_uslugi ?? 0)
    - (y.all.zobowiazania_publicznoprawne ?? 0) - (y.all.zobowiazania_wynagrodzenia ?? 0)) },
];

/** Zmiana pozycji między latami: pozycje bez wartości w obu latach znikają; największa zmiana (wartość bezwzględna) pierwsza w `biggest`. */
export function itemChanges(items: StatementPart[], now: StatementYear, prev: StatementYear | null) {
  const rows = items.map((item) => {
    const a = item.get(now), b = prev ? item.get(prev) : null;
    return { ...item, now: a, prev: b, delta: a !== null && b !== null ? a - b : null };
  }).filter((r) => r.now || r.prev);
  const biggest = [...rows].filter((r) => r.delta !== null).sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!))[0] ?? null;
  return { rows, biggest };
}

/** Miary „na tle innych”: wartość roku, format i opis. `higherIsWorse` mówi, w którą stronę od mediany jest gorzej. */
export const COMPARE_METRICS = [
  { key: "margin", label: "Marża netto", short: "Marża", sub: "wynik netto / przychody", get: (y: FinanceYear) => y.margin, kind: "percent", higherIsWorse: false },
  { key: "staffShare", label: "Kadra w kosztach", short: "Kadra", sub: "wynagrodzenia, składki i usługi obce / koszty operacyjne", get: (y: FinanceYear) => y.staffShare, kind: "percent", higherIsWorse: true },
  { key: "debtToRevenue", label: "Zobowiązania do przychodów", short: "Zobowiązania", sub: "ile rocznych przychodów", get: (y: FinanceYear) => y.debtToRevenue, kind: "percent", higherIsWorse: true },
  { key: "liquidity", label: "Płynność bieżąca", short: "Płynność bieżąca", sub: "aktywa obrotowe / zobowiązania krótkoterminowe", get: (y: FinanceYear) => y.liquidity, kind: "ratio", higherIsWorse: false },
  { key: "quickLiquidity", label: "Płynność szybka", short: "Płynność szybka", sub: "aktywa obrotowe bez zapasów / zobowiązania krótkoterminowe", get: (y: FinanceYear) => y.quickLiquidity, kind: "ratio", higherIsWorse: false },
  { key: "supplierDays", label: "Dług wobec dostawców", short: "Dostawcy", sub: "w dniach kosztów operacyjnych", get: (y: FinanceYear) => {
    const r = ratioOrNull(y.values.zobowiazania_dostawy_uslugi, y.values.koszty_operacyjne);
    return r === null ? null : r * 365;
  }, kind: "days", higherIsWorse: true },
] as const;
