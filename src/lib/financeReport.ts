/**
 * Raport finansów szpitali (`/finanse`): sprawozdania finansowe z KRS (RDF) szpitali sieci PSZ.
 * Plik `public/data/finance/hospitals.json.gz` buduje `scripts/build_finance_report.py`. Każdy rok liczymy osobno:
 * zestawienie za rok obejmuje szpitale, które złożyły sprawozdanie za ten rok. Porównania r/r: tylko szpitale z oboma latami.
 */

/** Pola w pliku (kolejność kolumn jak `FIELDS` w `build_finance_report.py`). */
export const FINANCE_FIELDS = [
  "przychody_netto", "pozostale_przychody_operacyjne", "przychody_finansowe",
  "koszty_operacyjne", "pozostale_koszty_operacyjne", "koszty_finansowe", "wynik_netto",
  "amortyzacja", "materialy_energia", "uslugi_obce", "podatki_oplaty", "wynagrodzenia", "ubezpieczenia_swiadczenia",
  "pozostale_koszty_rodzajowe", "wartosc_towarow",
  "aktywa", "aktywa_obrotowe", "fundusz_wlasny", "zobowiazania_dlugoterminowe", "zobowiazania_krotkoterminowe",
  "zobowiazania_dostawy_uslugi", "zapasy",
] as const;
export type FinanceField = (typeof FINANCE_FIELDS)[number];

/** Szpital w pliku: NIP, nazwa, MIASTO, poziom PSZ (indeks), forma, OW NFZ z kartą szpitala, lata, lata z szacunkiem B.V/B.VI. */
export type FinanceHospitalTuple = [string, string, string, number, string, string[], Record<string, (number | null)[]>, string[]];
export interface FinanceReportFile {
  version: 1;
  fields: string[];
  levels: string[];
  years: string[];
  latest: string;
  hospitals: FinanceHospitalTuple[];
}

/** Rok szpitala: pola sprawozdania i wartości pochodne. `null` = brak pozycji albo brak mianownika. */
export interface FinanceYear {
  values: Record<FinanceField, number | null>;
  /** Przychody: z leczenia (w sprawozdaniu: przychody netto ze sprzedaży; głównie umowy z NFZ), pozostałe operacyjne i finansowe. */
  revenue: number | null;
  /** Wynagrodzenia i ubezpieczenia z innymi świadczeniami (B.V + B.VI). */
  staff: number | null;
  /** Zobowiązania długo- i krótkoterminowe (bez rezerw). */
  debt: number | null;
  /** Wynik netto / przychody. */
  margin: number | null;
  /** Kadra i usługi obce w kosztach operacyjnych: wynagrodzenia, ubezpieczenia i usługi obce / koszty operacyjne. */
  staffShare: number | null;
  debtToRevenue: number | null;
  /** Płynność bieżąca: aktywa obrotowe / zobowiązania krótkoterminowe. */
  liquidity: number | null;
  /** Płynność szybka: aktywa obrotowe bez zapasów / zobowiązania krótkoterminowe. */
  quickLiquidity: number | null;
  /** Luka płynności (zł): o ile zobowiązania krótkoterminowe przewyższają aktywa obrotowe; 0, gdy płynność ≥ 1. */
  liquidityGap: number | null;
  /** Pozostałe koszty operacyjne według rodzaju (bez kadry, usług obcych, materiałów i amortyzacji). */
  otherCosts: number | null;
  /** B.V i B.VI to szacunek (nota podaje je jedną kwotą). */
  estimated: boolean;
}

export interface FinanceHospital {
  nip: string;
  name: string;
  /** Miasto siedziby wielkimi literami (klucz mapy miast). */
  city: string;
  level: string;
  form: string;
  /** OW NFZ, w których szpital ma kartę (link do karty: pierwszy). */
  regions: string[];
  years: Record<string, FinanceYear>;
}

export interface FinanceReport {
  levels: string[];
  years: string[];
  latest: string;
  hospitals: FinanceHospital[];
}

const sumOrNull = (...values: (number | null)[]) => values.some((v) => v !== null) ? values.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
export const ratioOrNull = (a: number | null, b: number | null) => a === null || b === null || b === 0 ? null : a / b;

/** Wartości pochodne roku z pól sprawozdania. */
export function deriveFinanceYear(values: Record<FinanceField, number | null>, estimated = false): FinanceYear {
  const v = values;
  const staff = v.wynagrodzenia === null ? null : sumOrNull(v.wynagrodzenia, v.ubezpieczenia_swiadczenia);
  const revenue = sumOrNull(v.przychody_netto, v.pozostale_przychody_operacyjne, v.przychody_finansowe);
  const debt = sumOrNull(v.zobowiazania_dlugoterminowe, v.zobowiazania_krotkoterminowe);
  const costs = v.koszty_operacyjne;
  const liquidity = ratioOrNull(v.aktywa_obrotowe, v.zobowiazania_krotkoterminowe);
  return {
    values,
    revenue,
    staff,
    debt,
    margin: ratioOrNull(v.wynik_netto, revenue),
    staffShare: staff === null ? null : ratioOrNull(sumOrNull(staff, v.uslugi_obce), costs),
    debtToRevenue: ratioOrNull(debt, revenue),
    liquidity,
    quickLiquidity: v.aktywa_obrotowe === null || v.zapasy === null ? null : ratioOrNull(v.aktywa_obrotowe - v.zapasy, v.zobowiazania_krotkoterminowe),
    liquidityGap: v.aktywa_obrotowe === null || v.zobowiazania_krotkoterminowe === null ? null
      : Math.max(0, v.zobowiazania_krotkoterminowe - v.aktywa_obrotowe),
    otherCosts: costs === null || staff === null ? null
      : Math.max(0, costs - staff - (v.uslugi_obce ?? 0) - (v.materialy_energia ?? 0) - (v.amortyzacja ?? 0)),
    estimated,
  };
}

/** Odtwarza szpitale z krotek pliku. Pola spoza `FINANCE_FIELDS` pomija, brakujące pola = `null`. */
export function decodeFinanceReport(file: FinanceReportFile): FinanceReport {
  if (file.version !== 1) throw new Error("Nieznana wersja pliku finansów.");
  const index = FINANCE_FIELDS.map((field) => file.fields.indexOf(field));
  const hospitals = file.hospitals.map(([nip, name, city, level, form, regions, years, estimated]) => ({
    nip, name, city, level: file.levels[level] ?? "", form, regions,
    years: Object.fromEntries(Object.entries(years).map(([year, row]) => [year, deriveFinanceYear(
      Object.fromEntries(FINANCE_FIELDS.map((field, i) => [field, index[i] < 0 ? null : row[index[i]] ?? null])) as Record<FinanceField, number | null>,
      estimated.includes(year),
    )])),
  }));
  return { levels: file.levels, years: file.years, latest: file.latest, hospitals };
}

export const total = <T,>(list: T[], value: (item: T) => number | null) => list.reduce((a, item) => a + (value(item) ?? 0), 0);

export function median(values: (number | null)[]): number | null {
  const sorted = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function previousYear(years: string[], year: string): string | null {
  const i = years.indexOf(year);
  return i > 0 ? years[i - 1] : null;
}

/** Szpital z rokiem (wiersz zestawienia). */
export interface FinanceRow { hospital: FinanceHospital; year: FinanceYear }
export const rowsForYear = (hospitals: FinanceHospital[], year: string): FinanceRow[] =>
  hospitals.flatMap((hospital) => hospital.years[year] ? [{ hospital, year: hospital.years[year] }] : []);

/** Części struktury kosztów (kolejność = kolejność w słupku). */
export const COST_PARTS = [
  { key: "staff", label: "Wynagrodzenia i ubezpieczenia" },
  { key: "uslugi_obce", label: "Usługi obce (w tym kontrakty lekarzy)" },
  { key: "materialy_energia", label: "Materiały i energia (w tym leki)" },
  { key: "amortyzacja", label: "Amortyzacja" },
  { key: "otherCosts", label: "Pozostałe" },
] as const;
export type CostPartKey = (typeof COST_PARTS)[number]["key"];

function costPart(year: FinanceYear, key: CostPartKey): number | null {
  return key === "staff" ? year.staff : key === "otherCosts" ? year.otherCosts : year.values[key];
}

/** Struktura kosztów grupy: sumy części u szpitali z podziałem kosztów według rodzaju i przychody tych samych szpitali. */
export function costStructure(rows: FinanceRow[]) {
  const withSplit = rows.filter((r) => r.year.staff !== null);
  const parts = COST_PARTS.map((part) => ({ ...part, value: total(withSplit, (r) => costPart(r.year, part.key)) }));
  return { count: withSplit.length, parts, total: parts.reduce((a, p) => a + p.value, 0), revenue: total(withSplit, (r) => r.year.revenue) };
}

/** Pozycje kosztów według rodzaju w porównaniu r/r. */
export const GROWTH_PARTS = [
  { key: "wynagrodzenia", label: "Wynagrodzenia" },
  { key: "ubezpieczenia_swiadczenia", label: "Ubezpieczenia społeczne i inne świadczenia" },
  { key: "uslugi_obce", label: "Usługi obce (w tym kontrakty lekarzy)" },
  { key: "materialy_energia", label: "Materiały i energia (w tym leki)" },
  { key: "amortyzacja", label: "Amortyzacja" },
  { key: "podatki_oplaty", label: "Podatki i opłaty" },
  { key: "pozostale_koszty_rodzajowe", label: "Pozostałe koszty rodzajowe" },
  { key: "wartosc_towarow", label: "Wartość sprzedanych towarów" },
] as const satisfies readonly { key: FinanceField; label: string }[];

/**
 * Wzrost kosztów r/r: te same szpitale, oba lata z podziałem kosztów według rodzaju (bez tego nie wiadomo, które pozycje rosły).
 * Pozycje od największego przyrostu w złotych.
 */
export function costGrowth(hospitals: FinanceHospital[], year: string, prev: string) {
  const group = hospitals.filter((h) => h.years[year]?.staff != null && h.years[prev]?.staff != null);
  const sum = (field: FinanceField, y: string) => total(group, (h) => h.years[y].values[field]);
  const parts = GROWTH_PARTS.map((part) => {
    const now = sum(part.key, year), before = sum(part.key, prev);
    return { ...part, now, before, delta: now - before, change: ratioOrNull(now - before, before) };
  }).filter((p) => p.now || p.before).sort((a, b) => b.delta - a.delta);
  const costNow = sum("koszty_operacyjne", year), costBefore = sum("koszty_operacyjne", prev);
  const revenue = (y: string) => total(group, (h) => h.years[y].values.przychody_netto);
  return { count: group.length, parts, costNow, costBefore, costDelta: costNow - costBefore, revenueChange: ratioOrNull(revenue(year) - revenue(prev), revenue(prev)) };
}

/**
 * Tempo kosztów i przychodów rok do roku: dla każdej pary kolejnych lat zmiana kosztów operacyjnych i przychodów ze
 * sprzedaży (te same szpitale w obu latach, jak `costGrowth`) i różnica temp `gap` (przychody − koszty; ujemna = koszty
 * rosną szybciej). Pokazuje dynamikę, której nie widać w zmianie od pierwszego do ostatniego roku.
 */
export function costRevenuePace(hospitals: FinanceHospital[], years: string[]) {
  return years.slice(1).flatMap((year, i) => {
    const g = costGrowth(hospitals, year, years[i]);
    const cost = ratioOrNull(g.costDelta, g.costBefore);
    if (!g.count || cost === null || g.revenueChange === null) return [];
    return [{ from: years[i], year, count: g.count, cost, revenue: g.revenueChange, gap: g.revenueChange - cost }];
  });
}
export type CostRevenuePace = ReturnType<typeof costRevenuePace>[number];

/** Krok wykresu wodospadowego: przyrost pozycji od skumulowanej sumy `from` do `to`. */
export interface WaterfallStep { key: string; label: string; delta: number; from: number; to: number }

/**
 * Wodospad przyrostu kosztów: kolejne pozycje (w podanej kolejności) dokładają swój przyrost do sumy od zera.
 * Różnica między przyrostem kosztów operacyjnych razem a sumą pozycji (np. zmiana stanu produktów) idzie do kroku
 * „Pozostałe zmiany” (`restLabel`), gdy przekracza 0,5% przyrostu razem — wtedy ostatni krok kończy się dokładnie na `totalDelta`.
 */
export function waterfallSteps(parts: { key: string; label: string; delta: number }[], totalDelta: number, restLabel = "Pozostałe zmiany kosztów operacyjnych"): WaterfallStep[] {
  const steps: WaterfallStep[] = [];
  let sum = 0;
  for (const part of parts) {
    steps.push({ key: part.key, label: part.label, delta: part.delta, from: sum, to: sum + part.delta });
    sum += part.delta;
  }
  const rest = totalDelta - sum;
  if (Math.abs(rest) > 0.005 * Math.abs(totalDelta)) steps.push({ key: "rest", label: restLabel, delta: rest, from: sum, to: totalDelta });
  return steps;
}

/** Przedział wartości: od (włącznie) do (wyłącznie). `level`: stopień skali od 0 (najgorzej) do 4. */
export interface FinanceBucket { from: number; to: number; label: string; level: number }

/** Płynność bieżąca: pięć przedziałów, stopień 0 = najgorzej (najciemniej na mapie i wykresach). */
export const LIQUIDITY_BUCKETS: FinanceBucket[] = [
  { from: -Infinity, to: 0.5, label: "poniżej 0,5", level: 0 },
  { from: 0.5, to: 1, label: "0,5–1", level: 1 },
  { from: 1, to: 1.5, label: "1–1,5", level: 2 },
  { from: 1.5, to: 2, label: "1,5–2", level: 3 },
  { from: 2, to: Infinity, label: "2 i więcej", level: 4 },
];
/** Zobowiązania / przychody: stopień 0 = najgorzej. */
export const DEBT_BUCKETS: FinanceBucket[] = [
  { from: 1, to: Infinity, label: "ponad roczne przychody", level: 0 },
  { from: 0.6, to: 1, label: "60–100% przychodów", level: 1 },
  { from: 0.4, to: 0.6, label: "40–60%", level: 2 },
  { from: 0.2, to: 0.4, label: "20–40%", level: 3 },
  { from: -Infinity, to: 0.2, label: "do 20%", level: 4 },
];
export const bucketOf = (buckets: FinanceBucket[], value: number | null) =>
  value === null || !Number.isFinite(value) ? null : buckets.find((b) => value >= b.from && value < b.to) ?? null;

/** Szpitale w przedziałach (kolejność przedziałów jak w liście); w przedziale od najmniejszej wartości. */
export function bucketRows(rows: FinanceRow[], buckets: FinanceBucket[], value: (row: FinanceRow) => number | null) {
  const out = buckets.map((bucket) => ({ bucket, rows: [] as { row: FinanceRow; value: number }[] }));
  for (const row of rows) {
    const v = value(row);
    const b = bucketOf(buckets, v);
    if (b) out[buckets.indexOf(b)].rows.push({ row, value: v! });
  }
  out.forEach((b) => b.rows.sort((x, y) => x.value - y.value));
  const n = out.reduce((a, b) => a + b.rows.length, 0);
  return { buckets: out, count: n };
}

/**
 * Promień kropki na mapie płynności (jednostki mapy o szerokości 1000): im niższa płynność bieżąca, tym większa kropka.
 * Najpierw położenie płynności na skali log2 między `best` (i wyżej: 0) a `worst` (i niżej: 1), potem potęga `power`:
 * skala wypukła — przy dobrej płynności promień prawie się nie zmienia, przy najniższej rośnie najszybciej, więc wyróżniają
 * się szpitale najmniej płynne. Bez płynności — najmniejsza kropka.
 */
// `min` 4: najmniejsza kropka (płynność 2 i więcej — wszystkie tej samej wielkości) nadal widoczna i łatwa do wskazania.
export const LIQUIDITY_DOT_RADIUS = { min: 4, max: 16, best: 2, worst: 0.125, power: 2.5 } as const;
/** Zakres skali promienia: `best` — płynność najmniejszej kropki, `worst` — największej. */
export interface LiquidityRange { best: number; worst: number }
export function liquidityDotRadius(liquidity: number | null, range: LiquidityRange = LIQUIDITY_DOT_RADIUS): number {
  const { min, max, power } = LIQUIDITY_DOT_RADIUS;
  const { best, worst } = range;
  if (liquidity === null || !Number.isFinite(liquidity)) return min;
  const clamped = Math.min(best, Math.max(worst, liquidity));
  const t = Math.log2(best / clamped) / Math.log2(best / worst);
  return min + (max - min) * t ** power;
}

/**
 * Zakres skali promienia z danych: najwyższa (`best`) i najniższa (`worst`) płynność bieżąca szpitali we wszystkich latach.
 * Mapa z suwakiem lat ma wtedy jedną skalę: ta sama płynność to ta sama kropka w każdym roku. Bez danych — stała skala.
 */
export function liquidityRange(hospitals: FinanceHospital[]): LiquidityRange {
  const values = hospitals.flatMap((h) => Object.values(h.years).map((y) => y.liquidity))
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
  if (values.length < 2) return LIQUIDITY_DOT_RADIUS;
  const best = Math.max(...values), worst = Math.min(...values);
  return best > worst ? { best, worst } : LIQUIDITY_DOT_RADIUS;
}

/** Udział kadry w roku szpitala (np. `staffShare`); `null` = brak podziału kosztów albo mianownika. */
export type StaffShareGetter = (year: FinanceYear) => number | null;

/**
 * Płynność a udział kadry: szpitale ułożone od najniższego udziału kadry i podzielone na ćwiartki. Grupy: najtańsza
 * ćwiartka (0–25%), środkowa połowa (25–75%) i najdroższa ćwiartka (75–100%); w każdej mediana płynności i odsetek
 * szpitali z płynnością poniżej 1. Skrajne ćwiartki porównują szpitale wyraźnie różne, środek je rozdziela.
 * `share`: miara udziału (domyślnie w kosztach).
 */
export function liquidityByStaffShare(rows: FinanceRow[], share: StaffShareGetter = (y) => y.staffShare) {
  const points = rows.flatMap((row) => {
    const value = share(row.year);
    return value !== null && Number.isFinite(value) && row.year.liquidity !== null && row.year.liquidity > 0 ? [{ row, value }] : [];
  }).sort((a, b) => a.value - b.value);
  const n = points.length;
  if (n < 3) return { count: n, groups: [] };
  const cuts = [0, Math.max(1, Math.round(n / 4)), Math.min(n - 1, Math.round((3 * n) / 4)), n];
  const groups = [0, 1, 2].map((i) => {
    const group = points.slice(cuts[i], cuts[i + 1]);
    return {
      from: group[0].value, to: group.at(-1)!.value, count: group.length,
      liquidity: median(group.map((p) => p.row.year.liquidity)),
      below1: group.filter((p) => p.row.year.liquidity! < 1).length / group.length,
    };
  });
  return { count: n, groups };
}

/**
 * Co zawierają usługi obce (RZiS B.III). Sprawozdanie podaje je jedną kwotą, więc miara „kadra i usługi obce” obejmuje też
 * usługi, które kadrą nie są. Wspólny tekst objaśnień „?” raportu, tabeli i karty szpitala.
 */
export const OUTSIDE_SERVICES_NOTE = "Usługi obce: kontrakty lekarzy i pielęgniarek, usługi zamiast własnego personelu (sprzątanie, kuchnia, pranie, ochrona, transport), badania zlecone innym podmiotom, a także remonty, serwis aparatury, IT i najem. Sprawozdanie podaje je jedną kwotą, bez podziału.";

/**
 * Miara kosztów pracy: kadra i usługi obce albo same wynagrodzenia i składki. `noun`: podpis miary w tekście
 * („udział kadry i usług obcych”), `amount`: kwota w zł.
 */
export const STAFF_MEASURES = [
  { key: "kadra", label: "Z usługami obcymi", noun: "kadra i usługi obce", genitive: "kadry i usług obcych",
    long: "wynagrodzenia, składki i usługi obce (w tym kontrakty)",
    amount: (y: FinanceYear) => y.staff === null ? null : y.staff + (y.values.uslugi_obce ?? 0) },
  { key: "etaty", label: "Same wynagrodzenia", noun: "wynagrodzenia i składki", genitive: "wynagrodzeń i składek",
    long: "wynagrodzenia i składki (bez usług obcych)", amount: (y: FinanceYear) => y.staff },
] as const;
export type StaffMeasure = (typeof STAFF_MEASURES)[number];

/**
 * Podstawa udziału kadry: koszty działalności operacyjnej albo przychody (z leczenia, pozostałe operacyjne i finansowe,
 * jak `revenue`). Od przychodów udział pokazuje, jaką część wpływów szpitala pochłania kadra; ponad 100% = kadra kosztuje
 * więcej, niż szpital ma przychodów.
 */
export const STAFF_BASES = [
  { key: "koszty", label: "Od kosztów", of: "kosztów operacyjnych", in: "w kosztach operacyjnych", short: "w kosztach",
    get: (y: FinanceYear) => y.values.koszty_operacyjne },
  { key: "przychody", label: "Od przychodów", of: "przychodów", in: "w przychodach", short: "w przychodach",
    get: (y: FinanceYear) => y.revenue },
] as const;
export type StaffBase = (typeof STAFF_BASES)[number];

/**
 * Domyślna podstawa udziału pozycji kosztów w sekcjach „Na co szpital(e) wydaje pieniądze?”: przychody, jak w zwykłej
 * analizie kosztów firmy (koszt jako odsetek przychodów). Przełącznik pozwala liczyć od kosztów operacyjnych.
 */
export const COST_SHARE_DEFAULT_BASE = STAFF_BASES.findIndex((b) => b.key === "przychody");

/** Mianownik udziału pozycji w `costStructure`: suma pozycji (od kosztów) albo przychody tych samych szpitali (od przychodów). */
export const structureBaseTotal = (structure: { total: number; revenue: number }, base: StaffBase) =>
  base.key === "przychody" ? structure.revenue : structure.total;

/** Udział kadry według miary i podstawy. Miara „z kontraktami” od kosztów = `staffShare`. */
export const staffShareOf = (measure: StaffMeasure, base: StaffBase): StaffShareGetter =>
  (y) => ratioOrNull(measure.amount(y), base.get(y));

const sortedQuantile = (sorted: number[], q: number) => {
  const i = (sorted.length - 1) * q, lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
};

/**
 * Rozkład udziału kadry (`share`, np. `staffShareOf(miara, podstawa)`): wszystkie szpitale (mediana, kwartyle, ile powyżej `high`)
 * i grupy poziomu sieci w kolejności `levels` (bez pustych). Szpitale bez podziału kosztów według rodzaju pomija.
 */
export function staffDistribution(rows: FinanceRow[], levels: string[], share: StaffShareGetter, high = 0.8) {
  const points = rows.flatMap((row) => {
    const value = share(row.year);
    return value !== null && Number.isFinite(value) ? [{ row, value }] : [];
  });
  const sorted = points.map((p) => p.value).sort((a, b) => a - b);
  const stats = sorted.length ? { median: sortedQuantile(sorted, 0.5), q1: sortedQuantile(sorted, 0.25), q3: sortedQuantile(sorted, 0.75) } : null;
  const groups = levels.map((level) => {
    const inLevel = points.filter((p) => p.row.hospital.level === level);
    return { level, points: inLevel, median: median(inLevel.map((p) => p.value)) };
  }).filter((g) => g.points.length);
  return { points, stats, above: sorted.filter((v) => v >= high).length, groups };
}
