import { describe, expect, it } from "vitest";
import { readCardTab } from "@/components/hospitals/HospitalCard";
import { controlsByYear, estimateLabel, hospitalControls, monthsLabel, periodLabel } from "@/lib/hospitalControls";
import { hospitalControlsFixture } from "./fixtures/controlsFixture";

const data = hospitalControls(hospitalControlsFixture, "16|111")!;

describe("zakładka Kontrole karty szpitala", () => {
  it("bez szpitala w pliku albo bez pliku — null", () => {
    expect(hospitalControls(hospitalControlsFixture, "16|999")).toBeNull();
    expect(hospitalControls(null, "16|111")).toBeNull();
  });

  it("kontrole od najnowszej; udział skutków tylko dla szacunku grup JGP", () => {
    expect(data.controls.map((c) => c.id)).toEqual(["K1", "K2"]);
    const [jgp, staff] = data.controls;
    expect(jgp.checkedValue).toBe(25_000_000);
    expect(jgp.share).toBeCloseTo(0.28);
    // Kontrola personelu: szacunek zakresu jest, udziału nie ma; okres sprzed 2019 r. bez kwot.
    expect(staff.checkedValue).toBe(1_200_000);
    expect(staff.share).toBeNull();
    expect(staff.partialPeriod).toBe(true);
  });

  it("razem: skutki wszystkich kontroli, sprawdzane kwoty tylko kontroli z udziałem", () => {
    expect(data.total).toEqual({ count: 2, negative: 2, amount: 7_300_000, checked: 25_000_000, amountWithEstimate: 7_000_000 });
  });

  it("lata wykresu: od pierwszej do ostatniej kontroli, z rozliczeniami NFZ roku", () => {
    expect(data.years).toEqual(["2024", "2025", "2026"]);
    expect(controlsByYear(data)).toEqual([
      { year: "2024", count: 1, amount: 300_000, nfz: 240_000_000, full: true },
      { year: "2025", count: 0, amount: 0, nfz: null, full: true },
      { year: "2026", count: 1, amount: 7_000_000, nfz: 100_000_000, full: false },
    ]);
  });

  it("podpisy: miesiące, okres, obszar szacunku", () => {
    expect(monthsLabel([1, 2, 3, 4, 5, 6, 7, 8])).toBe("sty–sie");
    expect(monthsLabel([3])).toBe("mar");
    expect(monthsLabel([1, 3])).toBe("sty, mar");
    expect(monthsLabel(Array.from({ length: 12 }, (_, i) => i + 1))).toBe("cały rok");
    expect(periodLabel(["2023-01-01", "2023-08-31"])).toBe("01.01.2023 – 31.08.2023");
    expect(estimateLabel(data.controls[0].estimates[0])).toBe("grupa JGP H52");
    expect(estimateLabel(data.controls[1].estimates[0])).toBe("zakres umowy: położnictwo");
    expect(estimateLabel({ ...data.controls[1].estimates[0], basis: "umowa" })).toBe("wszystkie świadczenia szpitala");
  });

  it("adres widok=kontrole otwiera zakładkę tylko, gdy karta ma kontrole", () => {
    expect(readCardTab("kontrole", false, false, true)).toBe("kontrole");
    expect(readCardTab("kontrole", true, true, false)).toBe("przeglad");
    expect(readCardTab("kontrole", true, true)).toBe("przeglad");
  });
});
