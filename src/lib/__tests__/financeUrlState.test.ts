import { describe, expect, it } from "vitest";
import { DEFAULT_FINANCE_STATE, financeUrlSearch, readFinanceUrlState } from "@/lib/financeUrlState";

describe("financeUrlState", () => {
  it("bez parametrów: od największej straty", () => {
    expect(readFinanceUrlState("")).toEqual(DEFAULT_FINANCE_STATE);
    expect(financeUrlSearch(DEFAULT_FINANCE_STATE)).toBe("");
  });

  it("czyta i zapisuje sortowanie", () => {
    const state = readFinanceUrlState("?sort=plynnosc&kier=malejaco");
    expect(state).toEqual({ sort: { key: "liquidity", desc: true } });
    expect(financeUrlSearch(state)).toBe("?sort=plynnosc&kier=malejaco");
  });

  it("pomija dawne parametry poziomu, roku i formy: raport nie ma filtrów", () => {
    expect(readFinanceUrlState("?rok=2024&poziom=1&forma=spolka")).toEqual(DEFAULT_FINANCE_STATE);
  });

  it("domyślny kierunek zależy od kolumny", () => {
    expect(readFinanceUrlState("?sort=przychody").sort).toEqual({ key: "revenue", desc: true });
    expect(readFinanceUrlState("?sort=nazwa").sort).toEqual({ key: "name", desc: false });
  });
});
