import { describe, expect, it } from "vitest";
import { admissionShareRow } from "@/lib/admissions";
import { aggregateShareRowsByProvider, shareMeanPct, sharePct, shareRowsPerJgp, type ProviderShareRow } from "@/lib/providerShare";
import { stayShareRow } from "@/lib/stay";

const row = (overrides: Partial<ProviderShareRow> = {}): ProviderShareRow => ({
  owNfz: "07", nip: "1", productCode: "P1", providerName: "Szpital", city: "WARSZAWA", voivodeship: "Mazowieckie",
  population: 1_000_000, hospitalizations: 100, part: 20, details: [20, 80], ...overrides,
});

describe("wspólny wykres udziału u świadczeniodawców", () => {
  it("łączy grupy JGP jednego świadczeniodawcy: sumy, kody i liczby z dymku", () => {
    const [combined, other] = aggregateShareRowsByProvider([
      row(), row({ productCode: "P2", hospitalizations: 50, part: 5, details: [5, 45] }), row({ nip: "2" }),
    ]);
    expect(combined).toMatchObject({ hospitalizations: 150, part: 25, details: [25, 125], productCodes: ["P1", "P2"] });
    expect(combined.hospitalizationsPer100k).toBeCloseTo(15);
    expect(other.productCodes).toEqual(["P1"]);
  });

  it("nie zmienia wierszy wejściowych przy łączeniu", () => {
    const first = row();
    aggregateShareRowsByProvider([first, row({ productCode: "P2" })]);
    expect(first.details).toEqual([20, 80]);
  });

  it("grupy osobno: wiersz na grupę z liczbą na 100 tys.", () => {
    expect(shareRowsPerJgp([row()])[0]).toMatchObject({ productCodes: ["P1"], hospitalizationsPer100k: 10 });
  });

  it("udział i średnia ważona hospitalizacjami, nie średnia udziałów", () => {
    expect(sharePct(row())).toBe(20);
    expect(sharePct(row({ hospitalizations: 0, part: 0 }))).toBe(0);
    // (20 + 10) / (100 + 100) = 15%.
    expect(shareMeanPct([row(), row({ part: 10 })])).toBe(15);
    expect(shareMeanPct([])).toBe(0);
  });

  it("tryb przyjęcia: część = nagłe, w dymku nagłe i planowe", () => {
    const shared = admissionShareRow({
      owNfz: "07", nip: "1", productCode: "P1", providerName: "S", city: "C", voivodeship: "V", population: 1,
      hospitalizations: 10, plannedAdmissions: 6, urgentAdmissions: 3, totalAdmissions: 9,
      hospitalizationsPer100k: 0, plannedAdmissionsPer100k: 0, urgentAdmissionsPer100k: 0,
    });
    expect(shared).toMatchObject({ hospitalizations: 10, part: 3, details: [3, 6] });
  });

  it("czas hospitalizacji: część = wybrane pobyty, w dymku też pozostałe", () => {
    const shared = stayShareRow({
      owNfz: "07", nip: "1", productCode: "P1", providerName: "S", city: "C", voivodeship: "V", population: 1,
      hospitalizations: 10, stayHospitalizations: 4,
    });
    expect(shared).toMatchObject({ hospitalizations: 10, part: 4, details: [4, 6] });
  });
});
