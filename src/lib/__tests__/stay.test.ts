import { describe, expect, it } from "vitest";
import { latestDatasetFixture } from "@/lib/__tests__/fixtures/trendsFixture";
import { explorerBoot, explorerDurations, explorerResults } from "@/lib/explorerBoot";
import { stayFromDataset } from "@/lib/staticData";
import { stayDurationsLabel, stayDurationsOrDefault, stayTotals } from "@/lib/stay";

const DURATIONS = ["0 dni", "1-2 dni", "3-5 dni", "6 i więcej dni"];
const query = { products: ["P1", "P3"], method: "min" as const, minHosp: 0 };

describe("przedziały długości pobytu na osi Y", () => {
  it("bez wyboru: najkrótszy przedział (pobyty 0 dni)", () => {
    expect(stayDurationsOrDefault([], DURATIONS)).toEqual(["0 dni"]);
    expect(stayDurationsOrDefault(["nieznany"], DURATIONS)).toEqual(["0 dni"]);
    expect(stayDurationsOrDefault([], [])).toEqual([]);
  });

  it("wybór w kolejności z danych, bez nieznanych wartości", () => {
    expect(stayDurationsOrDefault(["3-5 dni", "0 dni", "x"], DURATIONS)).toEqual(["0 dni", "3-5 dni"]);
    expect(stayDurationsLabel(["0 dni", "3-5 dni"])).toBe("0 dni, 3-5 dni");
  });

  it("w widoku Czas hospitalizacji wybór nie filtruje danych; w innych widokach filtruje", () => {
    expect(explorerDurations("stay", ["1-2 dni"], DURATIONS)).toEqual({ durations: [], stayDurations: ["1-2 dni"] });
    expect(explorerDurations("stay", [], DURATIONS)).toEqual({ durations: [], stayDurations: ["0 dni"] });
    expect(explorerDurations("mortality", ["1-2 dni"], DURATIONS)).toEqual({ durations: ["1-2 dni"], stayDurations: ["0 dni"] });
    expect(explorerDurations("regions", ["1-2 dni"], DURATIONS).durations).toEqual([]);
  });
});

describe("stayFromDataset", () => {
  it("mianownik = wszystkie hospitalizacje, licznik = wybrane przedziały", () => {
    const { rows } = stayFromDataset(latestDatasetFixture, { ...query, durations: ["2-3"] });
    expect(rows.map((row) => [row.nip, row.hospitalizations, row.stayHospitalizations])).toEqual([["333", 50, 0], ["222", 18, 0], ["111", 12, 4]]);
    expect(stayTotals(rows)).toEqual({ hospitalizations: 80, stayHospitalizations: 4 });
  });

  it("obszar zawęża wiersze; bez grup — pusto", () => {
    const { rows } = stayFromDataset(latestDatasetFixture, { ...query, durations: ["0-1"], areas: [{ kind: "region", owNfz: "07" }] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ providerName: "Szpital Alfa", hospitalizations: 12, stayHospitalizations: 8 });
    expect(stayFromDataset(latestDatasetFixture, { ...query, products: [], durations: ["0-1"] }).rows).toEqual([]);
  });

  it("wyniki eksploratora: wykres całego kraju, pasek liczb z obszaru", () => {
    const results = explorerResults(latestDatasetFixture, { ...query, durations: [], stayDurations: ["0-1"], areas: [{ kind: "region", owNfz: "12" }] });
    expect(results.stayData.rows).toHaveLength(3);
    expect(results.areaStay).toBe(68);
  });

  it("start z adresu t=p&d=…: długość pobytu nie filtruje Kto leczy, tylko licznik", () => {
    const index = { version: 1, years: ["2025"], latestYear: "2025", defaultProductCode: "P1" };
    const boot = explorerBoot(index, latestDatasetFixture, "?t=p&d=2-3&jgp=A01");
    expect(boot.urlState.activeTab).toBe("stay");
    expect(boot.results?.data.current.hospitalizations).toBe(30);
    expect(boot.results?.areaStay).toBe(4);
  });
});
