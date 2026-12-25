import { describe, expect, it } from "vitest";
import { fitNote } from "../FinanceCharts";

describe("fitNote: podpis pod słupkiem w wąskim miejscu", () => {
  it("mieści się — jedna linia", () => {
    expect(fitNote("53% ze stratą", 200)).toEqual(["53% ze stratą"]);
  });
  it("nie mieści się — podział po pierwszej liczbie", () => {
    expect(fitNote("53% ze stratą", 70)).toEqual(["53%", "ze stratą"]);
    expect(fitNote("527 sprawozdań", 70)).toEqual(["527", "sprawozdań"]);
    expect(fitNote("z 520 szpitali", 70)).toEqual(["z 520", "szpitali"]);
  });
  it("liczba na końcu albo bez liczby — przy spacji najbliżej środka", () => {
    expect(fitNote("mediana 0,85", 50)).toEqual(["mediana", "0,85"]);
  });
});
