import { describe, expect, it } from "vitest";
import { waterfallSteps } from "@/lib/financeReport";
import { COST_ITEMS, DEBT_ITEMS, hospitalStatement, itemChanges, STATEMENT_FIELDS } from "@/lib/hospitalStatement";
import { compareRows, niceTicks, ridgeDensity } from "@/components/hospitals/HospitalStatementTab";
import { readCardTab } from "@/components/hospitals/HospitalCard";
import { financeReportFixture, statementFileFixture } from "./fixtures/hospitalStatementFixture";

describe("sprawozdanie szpitala (zakładka Finanse)", () => {
  const statement = hospitalStatement(statementFileFixture, "111")!;

  it("odczyt po NIP: lata rosnąco, pola w kolejności pliku; bez szpitala albo bez pliku — null", () => {
    expect(statement.years).toEqual(["2024", "2025"]);
    expect(statement.byYear["2025"].revenue).toBe(220_000_000);
    expect(statement.byYear["2025"].costs).toBe(213_000_000);
    expect(hospitalStatement(statementFileFixture, "999")).toBeNull();
    expect(hospitalStatement(null, "111")).toBeNull();
  });

  it("kolumny w innej kolejności i brak pola w pliku: wartość według nazwy pola, brak = null", () => {
    const fields = [...STATEMENT_FIELDS].reverse().filter((f) => f !== "rezerwy");
    const [krs, variant, years] = statementFileFixture.hospitals["111"];
    const reordered = Object.fromEntries(Object.entries(years).map(([y, row]) => [y, fields.map((f) => row[STATEMENT_FIELDS.indexOf(f)])]));
    const read = hospitalStatement({ version: 1, fields, hospitals: { "111": [krs, variant, reordered, []] } }, "111")!;
    expect(read.byYear["2025"].all.wynik_netto).toBe(6_000_000);
    expect(read.byYear["2025"].all.rezerwy).toBeNull();
  });

  it("wartości pochodne: zadłużenie aktywów z rezerwami, dni zobowiązań wobec dostawców", () => {
    const y = statement.byYear["2025"];
    expect(y.debt).toBe(55_000_000);
    expect(y.debtToAssets).toBeCloseTo(65 / 160);
    expect(y.supplierDays).toBeCloseTo((32 / 210) * 365);
  });

  it("zobowiązania według tytułu: „Pozostałe” to reszta do sumy; największa zmiana pozycji pierwsza", () => {
    const now = statement.byYear["2025"], prev = statement.byYear["2024"];
    const other = DEBT_ITEMS.find((i) => i.key === "pozostale")!;
    expect(other.get(now)).toBe(55_000_000 - 5_000_000 - 32_000_000 - 9_000_000 - 6_000_000);
    const { rows, biggest } = itemChanges(COST_ITEMS, now, prev);
    expect(rows.map((r) => r.key)).toEqual(COST_ITEMS.map((i) => i.key));
    expect(biggest?.key).toBe("wynagrodzenia");
    expect(biggest?.delta).toBe(10_000_000);
  });

  it("na tle innych: bez tego szpitala, mediana sieci i poziomu, gorzej niż mediana w kierunku miary", () => {
    const rows = compareRows(financeReportFixture.hospitals, "111", "III stopnia", "2025", statement.byYear["2025"]);
    const margin = rows.find((r) => r.metric.key === "margin")!;
    expect(margin.values).toHaveLength(3);
    expect(margin.median).toBeCloseTo(-0.02);
    expect(margin.levelMedian).toBeCloseTo(-0.005);
    expect(margin.worse).toBe(false);
    const staff = rows.find((r) => r.metric.key === "staffShare")!;
    // Kadra szpitala: (70 + 14 + 60) / 210 = 69% wobec 80% w innych szpitalach: niższy udział nie jest gorszy.
    expect(staff.worse).toBe(false);
  });

  it("góra rozkładu: wszystkie szpitale w przedziałach (skrajne w ostatnich), wygładzenie zachowuje sumę w środku", () => {
    const d = ridgeDensity([0.5, 0.5, 0.5, -10, 10], 0, 1, 10);
    expect(d).toHaveLength(10);
    // Trzy szpitale w przedziale 5 (0,5) rozlane na sąsiednie: 3 × 6/16 w środku.
    expect(d[5]).toBeCloseTo(18 / 16);
    expect(d[4]).toBeCloseTo(12 / 16);
    // Wartości poza zakresem w skrajnych przedziałach.
    expect(d[0]).toBeGreaterThan(0);
    expect(d[9]).toBeGreaterThan(0);
  });

  it("okrągła podziałka: krok 1, 2 albo 5 × 10^n w zakresie", () => {
    expect(niceTicks(0.43, 0.91, 5)).toEqual([0.5, 0.6, 0.7, 0.8, 0.9]);
    expect(niceTicks(-0.28, 0.17, 5)).toEqual([-0.2, -0.1, 0, 0.1]);
    expect(niceTicks(3, 115, 3)).toEqual([50, 100]);
  });

  it("odsetek szpitali, od których ten szpital jest lepszy (w kierunku miary)", () => {
    const rows = compareRows(financeReportFixture.hospitals, "111", "III stopnia", "2025", statement.byYear["2025"]);
    // Marża 2,7% wyższa niż we wszystkich trzech innych szpitalach.
    expect(rows.find((r) => r.metric.key === "margin")!.better).toBe(1);
    expect(rows.find((r) => r.metric.key === "margin")!.points.map((p) => p.name)).toEqual(["Szpital 201", "Szpital 202", "Szpital 203"]);
  });

  it("wodospad wyniku: reszta do sumy pod własną nazwą", () => {
    const steps = waterfallSteps([{ key: "a", label: "A", delta: -10 }, { key: "b", label: "B", delta: 20 }], 9, "Podatek dochodowy i inne");
    expect(steps.at(-1)).toEqual({ key: "rest", label: "Podatek dochodowy i inne", delta: -1, from: 10, to: 9 });
  });
});

describe("zakładka karty w adresie", () => {
  it("finanse = sprawozdanie; bez sprawozdania dawny adres finanse otwiera umowę NFZ; bez danych — Działalność", () => {
    expect(readCardTab("finanse", true, true)).toBe("finanse");
    expect(readCardTab("finanse", false, true)).toBe("umowa");
    expect(readCardTab("umowa", true, true)).toBe("umowa");
    expect(readCardTab("umowa", true, false)).toBe("przeglad");
    expect(readCardTab("finanse", false, false)).toBe("przeglad");
    expect(readCardTab("struktura", false, false)).toBe("struktura");
    expect(readCardTab(null, true, true)).toBe("przeglad");
  });
});
