import { historyByYear } from "@/lib/financeHistory";
import type { FinanceReport } from "@/lib/financeReport";

/** Rok w kartach finansów na stronie głównej: wynik netto i zobowiązania razem, liczba szpitali, odsetek ze stratą. */
export interface FinanceHomeYear { year: string; net: number; debt: number; count: number; lossShare: number }

/** Liczby finansów szpitali na stronę główną: tylko to, co pokazują dwie karty (bez listy szpitali). */
export interface FinanceHomeStats { years: FinanceHomeYear[] }

/**
 * Dane kart finansów na stronie głównej, liczone podczas budowania z `finance/hospitals.json.gz` (przeglądarka nie pobiera
 * pliku raportu). Ta sama funkcja co raport (`historyByYear`), więc liczby są zgodne z raportem.
 * Mniej niż dwa lata: `null` (strona główna nie pokazuje sekcji).
 */
export function buildFinanceHomeStats(report: FinanceReport): FinanceHomeStats | null {
  const years = historyByYear(report.hospitals, report.years).filter((y) => y.count > 0)
    .map(({ year, net, debt, count, lossShare }) => ({ year, net, debt, count, lossShare }));
  return years.length < 2 ? null : { years };
}
