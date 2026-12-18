/**
 * Finanse szpitali w latach (raport `/finanse`, strona główna): zmiany wyniku, zadłużenia i płynności w kolejnych latach sprawozdań.
 * Każde porównanie lat liczy tę samą grupę szpitali („panel”): szpital wchodzi tylko wtedy, gdy ma sprawozdanie za każdy rok
 * zakresu. Bez tego zmiana sumy mieszałaby zmianę finansów ze zmianą liczby sprawozdań.
 */
import { median, ratioOrNull, total, type FinanceHospital, type FinanceYear } from "./financeReport";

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

/**
 * Zestawienie w kolejnych latach. Rok liczy szpitale z listy, które mają sprawozdanie za ten rok: dla panelu to te same
 * szpitale w każdym roku, dla wszystkich szpitali liczba w roku może się zmieniać (`count`).
 */
export function historyByYear(hospitals: FinanceHospital[], years: string[]): FinanceHistoryYear[] {
  return years.map((year) => {
    const rows = hospitals.flatMap((h) => h.years[year] ? [h.years[year]] : []);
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

/**
 * Poziom sieci w latach: liczba szpitali (z co najmniej jednym rokiem), szpitale ze sprawozdaniem w roku (`counts`),
 * szpitale ze stratą i ich odsetek w każdym roku (kolejność jak `years`).
 */
export interface LevelLosses { level: string; count: number; counts: number[]; losses: number[]; shares: number[] }

/**
 * Odsetek szpitali ze stratą netto w kolejnych latach według poziomu sieci (poziomy bez szpitali pominięte).
 * Rok liczy szpitale ze sprawozdaniem za ten rok; dla panelu to te same szpitale w każdym roku.
 */
export function lossSharesByLevel(hospitals: FinanceHospital[], years: string[], levels: string[]): LevelLosses[] {
  return levels.map((level) => lossShares(hospitals.filter((h) => h.level === level), years, level)).filter((l) => l.count > 0);
}

/** Odsetek szpitali ze stratą netto w latach dla jednej grupy (np. wszystkie poziomy razem). */
export function lossShares(hospitals: FinanceHospital[], years: string[], level: string): LevelLosses {
  const rows = hospitals.filter((h) => years.some((y) => h.years[y]));
  const counts = years.map((y) => rows.filter((h) => h.years[y]).length);
  const losses = years.map((y) => rows.filter((h) => h.years[y] && isLoss(h.years[y])).length);
  return { level, count: rows.length, counts, losses, shares: losses.map((n, i) => counts[i] ? n / counts[i] : 0) };
}

/**
 * Zmiana sumy od `from` do `to` w szpitalach ze sprawozdaniem za oba lata: zmiana nie miesza zmiany finansów
 * ze zmianą liczby sprawozdań, także gdy słupki lat liczą wszystkie szpitale.
 */
export function changeBetween(hospitals: FinanceHospital[], from: string, to: string, value: (year: FinanceYear) => number | null) {
  const group = hospitals.filter((h) => h.years[from] && h.years[to]);
  const before = total(group, (h) => value(h.years[from])), now = total(group, (h) => value(h.years[to]));
  return { count: group.length, before, now, change: ratioOrNull(now - before, before) };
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
