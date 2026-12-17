import { describe, expect, it } from "vitest";
import { growthBetween, historyByYear, liquidityMoves, lossSharesByLevel, lossYearGroups, panelHospitals, yearsBetween } from "@/lib/financeHistory";
import { decodeFinanceReport, FINANCE_FIELDS, type FinanceField } from "@/lib/financeReport";

type Values = Partial<Record<FinanceField, number>>;
const row = (v: Values) => FINANCE_FIELDS.map((f) => v[f] ?? null);
const base: Values = { przychody_netto: 100, koszty_operacyjne: 100, wynagrodzenia: 40, ubezpieczenia_swiadczenia: 10, uslugi_obce: 20, materialy_energia: 20, aktywa_obrotowe: 30, zobowiazania_krotkoterminowe: 20 };
const YEARS = ["2022", "2023", "2024"];
const report = decodeFinanceReport({
  version: 1, fields: [...FINANCE_FIELDS], levels: ["I"], years: YEARS, latest: "2024",
  hospitals: [
    // A: strata co roku, płynność spada poniżej 1.
    ["1", "A", "X", 0, "", [], { "2022": row({ ...base, wynik_netto: -5 }), "2023": row({ ...base, wynik_netto: -10 }), "2024": row({ ...base, wynik_netto: -20, przychody_netto: 120, koszty_operacyjne: 140, wynagrodzenia: 60, zobowiazania_krotkoterminowe: 60 }) }, []],
    // B: zysk co roku, płynność wraca powyżej 1.
    ["2", "B", "X", 0, "", [], { "2022": row({ ...base, wynik_netto: 3, zobowiazania_krotkoterminowe: 60 }), "2023": row({ ...base, wynik_netto: 2 }), "2024": row({ ...base, wynik_netto: 1, przychody_netto: 110 }) }, []],
    // C: brak 2023 — poza panelem.
    ["3", "C", "X", 0, "", [], { "2022": row({ ...base, wynik_netto: -1 }), "2024": row({ ...base, wynik_netto: -1 }) }, []],
  ],
});

describe("financeHistory", () => {
  const panel = panelHospitals(report.hospitals, YEARS);
  it("panel: tylko szpitale ze sprawozdaniem za każdy rok", () => {
    expect(panel.map((h) => h.name)).toEqual(["A", "B"]);
    expect(yearsBetween(["2021", "2022", "2023", "2025"], "2022", "2023")).toEqual(["2022", "2023"]);
  });
  it("zestawienie lat liczy te same szpitale", () => {
    const h = historyByYear(panel, YEARS);
    expect(h.map((y) => [y.year, y.count, y.losses, y.net])).toEqual([["2022", 2, 1, -2], ["2023", 2, 1, -8], ["2024", 2, 1, -19]]);
    expect(h.map((y) => y.below1)).toEqual([1, 0, 1]);
    expect(h[2].debt).toBe(80);
  });
  it("odsetek szpitali ze stratą według poziomu sieci w latach (poziomy bez szpitali pominięte)", () => {
    expect(lossSharesByLevel(panel, YEARS, ["I", "II"])).toEqual([{ level: "I", count: 2, losses: [1, 1, 1], shares: [0.5, 0.5, 0.5] }]);
  });
  it("liczba lat ze stratą: od najgorszej grupy, w grupie od największej straty", () => {
    const g = lossYearGroups(panel, YEARS);
    expect(g.map((x) => [x.lossYears, x.records.map((r) => r.hospital.name)])).toEqual([[3, ["A"]], [2, []], [1, []], [0, ["B"]]]);
    expect(g[0].records[0].net).toBe(-35);
  });
  it("wzrost pozycji między pierwszym a ostatnim rokiem", () => {
    const { count, parts } = growthBetween(panel, "2022", "2024");
    expect(count).toBe(2);
    const by = Object.fromEntries(parts.map((p) => [p.key, p.change]));
    expect(by.przychody_netto).toBeCloseTo(0.15);
    expect(by.koszty_operacyjne).toBeCloseTo(0.2);
    expect(by.staff).toBeCloseTo(0.2);
    expect(by.debt).toBeCloseTo(0);
  });
  it("płynność: spadek poniżej 1 i powrót", () => {
    const m = liquidityMoves(panel, "2022", "2024");
    expect(m.fell.map((h) => h.name)).toEqual(["A"]);
    expect(m.recovered.map((h) => h.name)).toEqual(["B"]);
    expect(m.stayed).toEqual([]);
  });
});

describe("liquidityRange", () => {
  it("zakres promienia z płynności wszystkich lat: ta sama płynność = ta sama kropka w każdym roku", async () => {
    const { liquidityDotRadius, liquidityRange, LIQUIDITY_DOT_RADIUS } = await import("@/lib/financeReport");
    const range = liquidityRange(report.hospitals);
    // Płynność: 30/20 = 1,5, 30/60 = 0,5 — najwyższa i najniższa we wszystkich latach.
    expect(range).toEqual({ best: 1.5, worst: 0.5 });
    expect(liquidityDotRadius(1.5, range)).toBe(LIQUIDITY_DOT_RADIUS.min);
    expect(liquidityDotRadius(0.5, range)).toBe(LIQUIDITY_DOT_RADIUS.max);
    expect(liquidityRange([])).toBe(LIQUIDITY_DOT_RADIUS);
  });
});
