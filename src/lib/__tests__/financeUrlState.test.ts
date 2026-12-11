import { describe, expect, it } from "vitest";
import { DEFAULT_FINANCE_STATE, financeUrlSearch, readFinanceUrlState } from "@/lib/financeUrlState";

const years = ["2024", "2025"];

describe("financeUrlState", () => {
  it("bez parametrów: najnowszy rok, wszystkie szpitale, od największej straty", () => {
    expect(readFinanceUrlState("", years, 6)).toEqual(DEFAULT_FINANCE_STATE);
    expect(financeUrlSearch(DEFAULT_FINANCE_STATE, "2025")).toBe("");
  });

  it("czyta i zapisuje rok, poziom, formę i sortowanie", () => {
    const state = readFinanceUrlState("?rok=2024&poziom=2&forma=spolka&sort=plynnosc&kier=malejaco", years, 6);
    expect(state).toEqual({ year: "2024", level: 2, form: "spółka", sort: { key: "liquidity", desc: true } });
    expect(financeUrlSearch(state, "2025")).toBe("?rok=2024&poziom=2&forma=spolka&sort=plynnosc&kier=malejaco");
  });

  it("pomija nieznany rok, poziom spoza listy, nieznaną formę i najnowszy rok w adresie", () => {
    expect(readFinanceUrlState("?rok=1999&poziom=8&forma=fundacja", years, 6)).toEqual(DEFAULT_FINANCE_STATE);
    expect(financeUrlSearch({ ...DEFAULT_FINANCE_STATE, year: "2025" }, "2025")).toBe("");
  });

  it("domyślny kierunek zależy od kolumny", () => {
    expect(readFinanceUrlState("?sort=przychody", years, 6).sort).toEqual({ key: "revenue", desc: true });
    expect(readFinanceUrlState("?sort=nazwa", years, 6).sort).toEqual({ key: "name", desc: false });
  });
});
