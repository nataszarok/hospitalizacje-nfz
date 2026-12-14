import { describe, expect, it } from "vitest";
import { DEFAULT_FINANCE_STATE, financeUrlSearch, readFinanceUrlState } from "@/lib/financeUrlState";

describe("financeUrlState", () => {
  it("bez parametrów: wszystkie szpitale, od największej straty", () => {
    expect(readFinanceUrlState("", 6)).toEqual(DEFAULT_FINANCE_STATE);
    expect(financeUrlSearch(DEFAULT_FINANCE_STATE)).toBe("");
  });

  it("czyta i zapisuje poziom i sortowanie", () => {
    const state = readFinanceUrlState("?poziom=2&sort=plynnosc&kier=malejaco", 6);
    expect(state).toEqual({ level: 2, sort: { key: "liquidity", desc: true } });
    expect(financeUrlSearch(state)).toBe("?poziom=2&sort=plynnosc&kier=malejaco");
  });

  it("pomija poziom spoza listy i dawne parametry roku i formy", () => {
    expect(readFinanceUrlState("?rok=2024&poziom=8&forma=spolka", 6)).toEqual(DEFAULT_FINANCE_STATE);
  });

  it("domyślny kierunek zależy od kolumny", () => {
    expect(readFinanceUrlState("?sort=przychody", 6).sort).toEqual({ key: "revenue", desc: true });
    expect(readFinanceUrlState("?sort=nazwa", 6).sort).toEqual({ key: "name", desc: false });
  });
});
