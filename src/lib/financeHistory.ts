/**
 * Finanse szpitali w latach (raport `/finanse/w-latach`): zmiany wyniku, kosztów, zadłużenia i płynności w kolejnych latach sprawozdań.
 * Każde porównanie lat liczy tę samą grupę szpitali („panel”): szpital wchodzi tylko wtedy, gdy ma sprawozdanie za każdy rok
 * zakresu. Bez tego zmiana sumy mieszałaby zmianę finansów ze zmianą liczby sprawozdań.
 */
import { median, ratioOrNull, total, type FinanceField, type FinanceHospital, type FinanceYear } from "./financeReport";

/** Lata od `from` do `to` (włącznie) spośród lat raportu. */
export const yearsBetween = (years: string[], from: string, to: string) => years.filter((y) => y >= from && y <= to);

/** Szpitale ze sprawozdaniem za każdy z lat (panel). */
export const panelHospitals = (hospitals: FinanceHospital[], years: string[]) =>
  hospitals.filter((h) => years.every((y) => h.years[y]));

const isLoss = (y: FinanceYear) => (y.values.wynik_netto ?? 0) < 0;

/** Rok panelu: liczba szpitali ze stratą, sumy (wynik, przychody, koszty, zobowiązania) i płynność. */
export interface FinanceHistoryYear {
  year: string;
  count: number;
  losses: number;
  lossShare: number;
  net: number;
  revenue: number;
  costs: number;
  debt: number;
  /** Zobowiązania razem / przychody razem. */
  debtToRevenue: number | null;
  liquidityMedian: number | null;
  /** Szpitale z płynnością bieżącą poniżej 1. */
  below1: number;
}

/** Zestawienie panelu w kolejnych latach (te same szpitale w każdym roku). */
export function historyByYear(panel: FinanceHospital[], years: string[]): FinanceHistoryYear[] {
  return years.map((year) => {
    const rows = panel.map((h) => h.years[year]);
    const losses = rows.filter(isLoss).length;
    const revenue = total(rows, (r) => r.revenue);
    const debt = total(rows, (r) => r.debt);
    return {
      year, count: rows.length, losses, lossShare: rows.length ? losses / rows.length : 0,
      net: total(rows, (r) => r.values.wynik_netto),
      revenue, costs: total(rows, (r) => r.values.koszty_operacyjne), debt, debtToRevenue: ratioOrNull(debt, revenue),
      liquidityMedian: median(rows.map((r) => r.liquidity)),
      below1: rows.filter((r) => r.liquidity !== null && r.liquidity < 1).length,
    };
  });
}

/** Poziom sieci w latach: liczba szpitali panelu, szpitale ze stratą i ich odsetek w każdym roku (kolejność jak `years`). */
export interface LevelLosses { level: string; count: number; losses: number[]; shares: number[] }

/** Odsetek szpitali ze stratą netto według poziomu sieci w kolejnych latach (te same szpitale w każdym roku; poziomy bez szpitali pominięte). */
export function lossSharesByLevel(panel: FinanceHospital[], years: string[], levels: string[]): LevelLosses[] {
  return levels.map((level) => {
    const rows = panel.filter((h) => h.level === level);
    const losses = years.map((y) => rows.filter((h) => isLoss(h.years[y])).length);
    return { level, count: rows.length, losses, shares: losses.map((n) => rows.length ? n / rows.length : 0) };
  }).filter((l) => l.count > 0);
}

/** Pozycje porównania „co rosło najszybciej”: przychody, koszty, ich części i zobowiązania. */
export const HISTORY_GROWTH_PARTS = [
  { key: "przychody_netto", label: "Przychody ze sprzedaży", kind: "revenue" },
  { key: "koszty_operacyjne", label: "Koszty operacyjne razem", kind: "cost" },
  { key: "staff", label: "Wynagrodzenia i ubezpieczenia", kind: "cost" },
  { key: "uslugi_obce", label: "Usługi obce (w tym kontrakty lekarzy)", kind: "cost" },
  { key: "materialy_energia", label: "Materiały i energia (w tym leki)", kind: "cost" },
  { key: "debt", label: "Zobowiązania", kind: "debt" },
] as const;
export type HistoryGrowthKey = (typeof HISTORY_GROWTH_PARTS)[number]["key"];

function growthValue(year: FinanceYear, key: HistoryGrowthKey): number | null {
  return key === "staff" ? year.staff : key === "debt" ? year.debt : year.values[key as FinanceField];
}

/**
 * Zmiana pozycji od `from` do `to` w szpitalach z podziałem kosztów według rodzaju w obu latach
 * (bez podziału nie wiadomo, ile kosztuje kadra). Kolejność jak `HISTORY_GROWTH_PARTS`.
 */
export function growthBetween(hospitals: FinanceHospital[], from: string, to: string) {
  const group = hospitals.filter((h) => h.years[from]?.staff != null && h.years[to]?.staff != null);
  const parts = HISTORY_GROWTH_PARTS.map((part) => {
    const before = total(group, (h) => growthValue(h.years[from], part.key));
    const now = total(group, (h) => growthValue(h.years[to], part.key));
    return { ...part, before, now, change: ratioOrNull(now - before, before) };
  });
  return { count: group.length, parts };
}

/** Szpital panelu: liczba lat ze stratą i wynik netto razem w latach zakresu. */
export interface LossRecord { hospital: FinanceHospital; lossYears: number; net: number }

/**
 * Ile lat ze stratą: grupy od `years.length` lat (najgorzej) do zera. W grupie szpitale od największej łącznej straty.
 */
export function lossYearGroups(panel: FinanceHospital[], years: string[]) {
  const records: LossRecord[] = panel.map((hospital) => ({
    hospital,
    lossYears: years.filter((y) => isLoss(hospital.years[y])).length,
    net: total(years, (y) => hospital.years[y].values.wynik_netto),
  }));
  return Array.from({ length: years.length + 1 }, (_, i) => years.length - i).map((lossYears) => ({
    lossYears,
    records: records.filter((r) => r.lossYears === lossYears).sort((a, b) => a.net - b.net),
  }));
}

/**
 * Płynność na początku i na końcu zakresu: ile szpitali spadło poniżej 1, ile wróciło powyżej 1.
 * Tylko szpitale z płynnością w obu latach.
 */
export function liquidityMoves(panel: FinanceHospital[], from: string, to: string) {
  const both = panel.filter((h) => h.years[from].liquidity !== null && h.years[to].liquidity !== null);
  const below = (h: FinanceHospital, y: string) => h.years[y].liquidity! < 1;
  return {
    count: both.length,
    fell: both.filter((h) => !below(h, from) && below(h, to)),
    recovered: both.filter((h) => below(h, from) && !below(h, to)),
    stayed: both.filter((h) => below(h, from) && below(h, to)),
  };
}
