import { describe, expect, it } from "vitest";
import {
  bucketRows, COST_SHARE_DEFAULT_BASE, costGrowth, costRevenuePace, costStructure, decodeFinanceReport, deriveFinanceYear, FINANCE_FIELDS, LIQUIDITY_BUCKETS,
  LIQUIDITY_DOT_RADIUS, liquidityByStaffShare, STAFF_BASES, STAFF_MEASURES, staffDistribution, staffShareOf, structureBaseTotal, waterfallSteps, liquidityDotRadius, median, previousYear, rowsForYear,
  type FinanceField, type FinanceReportFile,
} from "@/lib/financeReport";

type Values = Partial<Record<FinanceField, number | null>>;
const row = (values: Values) => FINANCE_FIELDS.map((field) => values[field] ?? null);
const base: Values = {
  przychody_netto: 90, pozostale_przychody_operacyjne: 8, przychody_finansowe: 2, koszty_operacyjne: 100, wynik_netto: -5,
  amortyzacja: 5, materialy_energia: 20, uslugi_obce: 15, wynagrodzenia: 40, ubezpieczenia_swiadczenia: 8,
  aktywa_obrotowe: 30, zobowiazania_krotkoterminowe: 60, zobowiazania_dlugoterminowe: 20,
};
function file(hospitals: FinanceReportFile["hospitals"]): FinanceReportFile {
  return { version: 1, fields: [...FINANCE_FIELDS], levels: ["I stopnia", "II stopnia"], years: ["2024", "2025"], latest: "2025", hospitals };
}

describe("deriveFinanceYear", () => {
  it("liczy przychody, kadrę w kosztach, płynność i lukę płynności", () => {
    const y = deriveFinanceYear(Object.fromEntries(FINANCE_FIELDS.map((f) => [f, base[f] ?? null])) as Record<FinanceField, number | null>);
    expect(y.revenue).toBe(100);
    expect(y.staff).toBe(48);
    expect(y.staffShare).toBeCloseTo(0.63);
    expect(y.liquidity).toBeCloseTo(0.5);
    expect(y.liquidityGap).toBe(30);
    expect(y.debt).toBe(80);
    expect(y.margin).toBeCloseTo(-0.05);
    expect(y.otherCosts).toBe(12);
  });

  it("płynność szybka: aktywa obrotowe bez zapasów; bez pozycji zapasów — null", () => {
    const values = (zapasy: number | null) => Object.fromEntries(FINANCE_FIELDS.map((f) => [f, f === "zapasy" ? zapasy : base[f] ?? null])) as Record<FinanceField, number | null>;
    expect(deriveFinanceYear(values(6)).quickLiquidity).toBeCloseTo(0.4);
    expect(deriveFinanceYear(values(null)).quickLiquidity).toBeNull();
  });

  it("bez podziału kosztów według rodzaju nie liczy kadry, a przy płynności ≥ 1 luka to zero", () => {
    const y = deriveFinanceYear(Object.fromEntries(FINANCE_FIELDS.map((f) => [f, f === "wynagrodzenia" ? null : f === "aktywa_obrotowe" ? 90 : base[f] ?? null])) as Record<FinanceField, number | null>);
    expect(y.staff).toBeNull();
    expect(y.staffShare).toBeNull();
    expect(y.otherCosts).toBeNull();
    expect(y.liquidityGap).toBe(0);
  });
});

describe("decodeFinanceReport", () => {
  it("odtwarza szpitale z krotek i znaczy lata z szacunkiem", () => {
    const report = decodeFinanceReport(file([["1234567890", "Szpital A", "LESKO", 1, "SP ZOZ", ["09"], { "2025": row(base) }, ["2025"]]]));
    const [h] = report.hospitals;
    expect(h).toMatchObject({ nip: "1234567890", city: "LESKO", level: "II stopnia", form: "SP ZOZ", regions: ["09"] });
    expect(h.years["2025"].estimated).toBe(true);
    expect(h.years["2025"].values.wynik_netto).toBe(-5);
  });

  it("czyta pola według nagłówka pliku (inna kolejność, brakujące pole = null)", () => {
    const f = file([["1", "A", "X", 0, "spółka", [], { "2025": [7, 3] }, []]]);
    f.fields = ["wynik_netto", "przychody_netto"];
    const y = decodeFinanceReport(f).hospitals[0].years["2025"];
    expect(y.values.wynik_netto).toBe(7);
    expect(y.values.przychody_netto).toBe(3);
    expect(y.values.aktywa).toBeNull();
  });
});

describe("zestawienia", () => {
  const report = decodeFinanceReport(file([
    ["1", "A", "X", 0, "SP ZOZ", [], { "2024": row({ ...base, wynik_netto: 1 }), "2025": row(base) }, []],
    ["2", "B", "Y", 0, "spółka", [], { "2024": row({ ...base, wynik_netto: -1, wynagrodzenia: 30 }), "2025": row({ ...base, wynik_netto: 4 }) }, []],
    ["3", "C", "Z", 1, "SP ZOZ", [], { "2025": row({ ...base, wynagrodzenia: null }) }, []],
  ]));

  it("rozkład kadry: z kontraktami i bez; szpital bez podziału kosztów pominięty; grupy poziomów bez pustych", () => {
    const rows = rowsForYear(report.hospitals, "2025");
    // A i B: (40 + 8 + 15) / 100 = 63%; C bez wynagrodzeń — poza rozkładem.
    const withContracts = staffDistribution(rows, ["I stopnia", "II stopnia"], staffShareOf(STAFF_MEASURES[0], STAFF_BASES[0]), 0.6);
    expect(withContracts.points.map((p) => p.value)).toEqual([0.63, 0.63]);
    expect(withContracts.stats).toEqual({ median: 0.63, q1: 0.63, q3: 0.63 });
    expect(withContracts.above).toBe(2);
    expect(withContracts.groups.map((g) => g.level)).toEqual(["I stopnia"]);
    // Bez usług obcych: (40 + 8) / 100.
    expect(staffDistribution(rows, ["I stopnia"], staffShareOf(STAFF_MEASURES[1], STAFF_BASES[0])).points.map((p) => p.value)).toEqual([0.48, 0.48]);
  });

  it("udział kadry od kosztów albo od przychodów; od kosztów z kontraktami = staffShare", () => {
    const y = deriveFinanceYear(Object.fromEntries(FINANCE_FIELDS.map((f) => [f, ({ ...base, przychody_netto: 70, koszty_operacyjne: 90 } as Values)[f] ?? null])) as Record<FinanceField, number | null>);
    const [withContracts, payroll] = STAFF_MEASURES, [costs, revenue] = STAFF_BASES;
    expect(staffShareOf(withContracts, costs)(y)).toBeCloseTo(y.staffShare!);
    expect(staffShareOf(withContracts, costs)(y)).toBeCloseTo(63 / 90);
    // Przychody: 70 + 8 + 2 = 80.
    expect(staffShareOf(withContracts, revenue)(y)).toBeCloseTo(63 / 80);
    expect(staffShareOf(payroll, revenue)(y)).toBeCloseTo(48 / 80);
    // Bez podziału kosztów (brak wynagrodzeń): brak udziału przy każdej podstawie.
    expect(staffShareOf(withContracts, revenue)({ ...y, staff: null })).toBeNull();
  });

  it("płynność w grupach udziału kadry liczy podaną miarę", () => {
    const make = (share: number, revenueShare: number, liquidity: number) => ({ hospital: {} as never, year: { staffShare: share, revenueShare, liquidity } as never });
    const rows = [make(0.5, 0.9, 0.4), make(0.9, 0.5, 2), make(0.7, 0.7, 1.2)];
    const byRevenue = liquidityByStaffShare(rows, (y) => (y as unknown as { revenueShare: number }).revenueShare);
    expect(byRevenue.groups.map((g) => g.liquidity)).toEqual([2, 1.2, 0.4]);
    expect(liquidityByStaffShare(rows).groups.map((g) => g.liquidity)).toEqual([0.4, 1.2, 2]);
  });

  it("struktura kosztów tylko ze szpitali z podziałem kosztów", () => {
    const s = costStructure(rowsForYear(report.hospitals, "2025"));
    expect(s.count).toBe(2);
    expect(s.parts[0]).toMatchObject({ key: "staff", value: 96 });
  });

  it("udział pozycji kosztów: domyślnie od przychodów tych samych szpitali, przełącznik — od sumy pozycji", () => {
    const s = costStructure(rowsForYear(report.hospitals, "2025"));
    const byRevenue = STAFF_BASES[COST_SHARE_DEFAULT_BASE];
    expect(byRevenue.key).toBe("przychody");
    expect(structureBaseTotal(s, byRevenue)).toBe(s.revenue);
    expect(structureBaseTotal(s, STAFF_BASES.find((b) => b.key === "koszty")!)).toBe(s.total);
    // Przychody tylko ze szpitali z podziałem kosztów (jak pozycje).
    expect(s.revenue).toBe(rowsForYear(report.hospitals, "2025").filter((r) => r.year.staff !== null).reduce((a, r) => a + (r.year.revenue ?? 0), 0));
  });

  it("wzrost kosztów r/r: te same szpitale z podziałem w obu latach, od największego przyrostu", () => {
    const g = costGrowth(report.hospitals, "2025", "2024");
    expect(g.count).toBe(2);
    expect(g.parts[0]).toMatchObject({ key: "wynagrodzenia", delta: 10 });
    expect(g.costDelta).toBe(0);
  });

  it("tempo kosztów i przychodów: para lat = te same szpitale co costGrowth, różnica przychody − koszty", () => {
    const pace = costRevenuePace(report.hospitals, ["2024", "2025"]);
    const g = costGrowth(report.hospitals, "2025", "2024");
    expect(pace).toHaveLength(1);
    expect(pace[0]).toMatchObject({ from: "2024", year: "2025", count: g.count, cost: 0, revenue: g.revenueChange });
    expect(pace[0].gap).toBeCloseTo(g.revenueChange! - 0);
  });

  it("przedziały płynności od najgorszego", () => {
    const b = bucketRows(rowsForYear(report.hospitals, "2025"), LIQUIDITY_BUCKETS, (r) => r.year.liquidity);
    expect(b.count).toBe(3);
    expect(b.buckets[1].rows).toHaveLength(3); // 0,5 należy do przedziału 0,5–1
  });
});

describe("pomocnicze", () => {
  it("mediana, rok poprzedni", () => {
    expect(median([3, null, 1, 2])).toBe(2);
    expect(median([4, 1])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(previousYear(["2024", "2025"], "2025")).toBe("2024");
    expect(previousYear(["2024", "2025"], "2024")).toBeNull();
  });

  it("kropka mapy: im niższa płynność, tym większa kropka (skala wypukła, z granicami)", () => {
    const { min, max } = LIQUIDITY_DOT_RADIUS;
    expect(liquidityDotRadius(null)).toBe(min);
    expect(liquidityDotRadius(2)).toBe(min);
    expect(liquidityDotRadius(5)).toBe(min);
    expect(liquidityDotRadius(0.125)).toBe(max);
    expect(liquidityDotRadius(0.01)).toBe(max);
    expect(liquidityDotRadius(0.5)).toBeGreaterThan(liquidityDotRadius(1));
    // Skala wypukła: przy niskiej płynności każde jej zmniejszenie o połowę powiększa kropkę bardziej niż przy wysokiej.
    const step = (v: number) => liquidityDotRadius(v / 2) - liquidityDotRadius(v);
    expect(step(0.25)).toBeGreaterThan(step(0.5));
    expect(step(0.5)).toBeGreaterThan(step(1));
    expect(step(1)).toBeGreaterThan(step(2));
    // Płynność 1 (granica pokrycia) ma kropkę bliżej najmniejszej niż największej.
    expect(liquidityDotRadius(1) - min).toBeLessThan((max - min) / 10);
  });

  it("płynność: najtańsza ćwiartka, środkowa połowa i najdroższa ćwiartka udziału kadry", () => {
    const make = (share: number, liquidity: number) => ({ hospital: {} as never, year: { staffShare: share, liquidity } as never });
    const shares = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9];
    const liquidity = [2, 1.8, 1.5, 1.2, 1, 0.9, 0.6, 0.4];
    const { groups, count } = liquidityByStaffShare(shares.map((v, i) => make(v, liquidity[i])));
    expect(count).toBe(8);
    expect(groups.map((g) => g.count)).toEqual([2, 4, 2]);
    expect(groups.map((g) => [g.from, g.to])).toEqual([[0.5, 0.55], [0.6, 0.75], [0.8, 0.9]]);
    expect(groups.map((g) => g.liquidity)).toEqual([1.9, 1.1, 0.5]);
    expect(groups[2].below1).toBe(1);
    // Trzy szpitale: każda grupa ma co najmniej jeden.
    expect(liquidityByStaffShare([make(0.5, 1), make(0.6, 1), make(0.7, 1)]).groups.map((g) => g.count)).toEqual([1, 1, 1]);
  });
});

describe("waterfallSteps", () => {
  it("kumuluje przyrosty od zera; reszta do razem jako osobny krok", () => {
    const steps = waterfallSteps([{ key: "a", label: "A", delta: 6 }, { key: "b", label: "B", delta: 3 }, { key: "c", label: "C", delta: -1 }], 10);
    expect(steps.map((s) => [s.key, s.from, s.to])).toEqual([["a", 0, 6], ["b", 6, 9], ["c", 9, 8], ["rest", 8, 10]]);
  });
  it("bez kroku reszty, gdy suma pozycji prawie równa się przyrostowi razem", () => {
    expect(waterfallSteps([{ key: "a", label: "A", delta: 1000 }], 1003).map((s) => s.key)).toEqual(["a"]);
  });
});
