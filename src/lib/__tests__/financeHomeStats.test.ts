import { describe, expect, it } from "vitest";
import { buildFinanceHomeStats } from "@/lib/financeHomeStats";
import type { FinanceHospital, FinanceReport } from "@/lib/financeReport";

// Rok szpitala: tylko pola czytane przez `historyByYear` i `costRevenuePace`.
const year = (net: number, revenue: number, costs: number) => ({
  revenue, debt: revenue / 2, liquidity: 1, staff: costs / 2,
  values: { wynik_netto: net, przychody_netto: revenue, koszty_operacyjne: costs },
});
const hospital = (nip: string, years: Record<string, ReturnType<typeof year>>) => ({ nip, years }) as unknown as FinanceHospital;

describe("buildFinanceHomeStats", () => {
  it("wynik i zobowiązania razem w latach, liczba sprawozdań i odsetek ze stratą", () => {
    const report = { years: ["2024", "2025"], levels: [], hospitals: [
      hospital("1", { "2024": year(-10, 100, 110), "2025": year(-20, 110, 130) }),
      hospital("2", { "2024": year(5, 100, 95), "2025": year(4, 110, 104) }),
    ] } as unknown as FinanceReport;
    const stats = buildFinanceHomeStats(report)!;
    expect(stats.years).toEqual([
      { year: "2024", net: -5, debt: 100, count: 2, lossShare: 0.5 },
      { year: "2025", net: -16, debt: 110, count: 2, lossShare: 0.5 },
    ]);
  });

  it("bez dwóch lat: brak sekcji (null)", () => {
    const report = { years: ["2025"], levels: [], hospitals: [hospital("1", { "2025": year(1, 10, 9) })] } as unknown as FinanceReport;
    expect(buildFinanceHomeStats(report)).toBeNull();
  });
});
