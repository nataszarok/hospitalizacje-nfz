import { describe, expect, it } from "vitest";
import { buildHospitalCatalog } from "@/lib/hospitalCatalog";
import { buildHospitalPageData, inactiveNote } from "@/lib/hospitalPage";
import { HOSPITAL_PAGE_KEYS, hospitalCardTitle } from "@/lib/hospitalPages";
import { readAllHospitalContractsFromDisk, readPeerPairsFromDisk, readPszLevelsFromDisk } from "@/lib/staticDataServer";
import { contractsFixture } from "@/lib/__tests__/fixtures/hospitalFinanceFixture";
import { hospitalPageInput } from "@/lib/__tests__/fixtures/hospitalPageFixture";

const ELK = "14|7122410820";

describe("poziom sieci szpitali (PSZ) według województwa", () => {
  it("poprawione poziomy: szpitale kliniczne i wojskowe są ogólnopolskie, płucne i onkologiczne nie są pediatryczne", async () => {
    const { levels, byKey } = await readPszLevelsFromDisk();
    const level = (key: string) => levels[byKey.get(key) ?? -1];
    for (const key of ["03|7122410820", "03|7122414692", "01|8992228956", "04|9730344188", "05|7292242712", "09|8132919313", ELK]) expect(level(key), key).toBe("ogólnopolski");
    for (const key of ["04|4290063582", "05|7262464170"]) expect(level(key), key).toBe("onkologiczny / pulmonologiczny");
  });

  it("podmiot z kilku województw ma w każdym własny poziom, a poza wykazem nie ma żadnego", async () => {
    const { levels, byKey, nips } = await readPszLevelsFromDisk();
    const level = (key: string) => levels[byKey.get(key) ?? -1];
    expect([level("06|6751209442"), level("12|6751209442"), level("03|6751209442")]).toEqual(["II stopnia", "I stopnia", undefined]);
    expect(nips.has("6751209442")).toBe(true);
  });

  it("karta spoza wykazu swojego województwa zachowuje umowy i linię sieci, bez cudzego poziomu", () => {
    const data = buildHospitalPageData({ ...hospitalPageInput, pszLevel: null, pszElsewhere: true, contracts: contractsFixture })!;
    expect(data.pszLevel).toBeNull();
    expect(data.finance).not.toBeNull();
    expect(data.network).not.toBeNull();
    expect(buildHospitalPageData({ ...hospitalPageInput, pszLevel: null, contracts: contractsFixture })!.finance).toBeNull();
  });

  it("katalog bierze poziom z województwa wiersza", () => {
    const catalog = buildHospitalCatalog({
      index: { version: 1, years: ["2025"], facilities: [["06", "1", "A", "KRAKÓW"], ["12", "1", "A", "TYCHY"], ["03", "1", "A", "LUBLIN"]], active: [1, 1, 1] },
      sections: [{ version: 2, products: ["P"], rows: { product: [0, 0, 0], facility: [0, 1, 2], year: [0, 0, 0], hMin: [3, 2, 1], hSim: [3, 2, 1], dMin: [0, 0, 0], dSim: [0, 0, 0] } }],
      psz: new Map([["06|1", 1], ["12|1", 0]]), pszLevels: ["I stopnia", "II stopnia"], profiles: [], financial: [], regions: {},
    });
    expect(catalog.rows.map((row) => row.psz)).toEqual([1, 0, null]);
  });
});

describe("porównanie z podobnymi szpitalami", () => {
  it("Ełk nie ma par: model liczył je z łóżek szpitala w Lublinie; Lublin swoje pary zachowuje", async () => {
    const pairs = await readPeerPairsFromDisk();
    const count = (key: string) => pairs.filter((pair) => pair.a === key || pair.b === key).length;
    expect(count(ELK)).toBe(0);
    expect(count("03|7122410820")).toBeGreaterThan(50);
  });
});

describe("tytuł karty", () => {
  it("dodaje miasto, gdy podmiot ma kilka kart, i nie powtarza miasta z nazwy", () => {
    expect(hospitalCardTitle(ELK, "1 WOJSKOWY SZPITAL KLINICZNY W LUBLINIE", "EŁK")).toBe("1 WOJSKOWY SZPITAL KLINICZNY W LUBLINIE · Ełk");
    expect(hospitalCardTitle("03|7122410820", "1 WOJSKOWY SZPITAL KLINICZNY W LUBLINIE", "LUBLIN")).toBe("1 WOJSKOWY SZPITAL KLINICZNY W LUBLINIE");
    expect(hospitalCardTitle("01|5482277894", "American Heart of Poland S.A.", "POLANICA-ZDRÓJ")).toBe("American Heart of Poland S.A. · Polanica-Zdrój");
    expect(hospitalCardTitle("16|6691044410", "Szpital Wojewódzki", "KOSZALIN")).toBe("Szpital Wojewódzki");
  });
});

describe("szpital bez hospitalizacji w najnowszym roku", () => {
  const years = ["2023", "2024", "2025"];
  it("podaje ostatni rok i rodzaje umów, które szpital jeszcze ma", () => {
    const contracts = { years: ["2024", "2025"], agreements: [[0, "03", "Leczenie szpitalne", 10, "a"], [1, "02", "Ambulatoryjna opieka specjalistyczna", 5, "b"], [1, "10", "Programy", 0, "c"]], products: [], plans: [] } as unknown as Parameters<typeof inactiveNote>[2];
    expect(inactiveNote(years, [5, 0, 0], contracts)).toBe("W 2025 r. NFZ nie wykazuje tu hospitalizacji. Ostatni rok z hospitalizacjami: 2023. Umowy z NFZ w 2025 r.: ambulatoryjna opieka specjalistyczna.");
    expect(inactiveNote(years, [5, 2, 0], null)).toContain("Ostatni rok z hospitalizacjami: 2024. Szpital mógł przejąć inny podmiot");
  });
  it("milczy, gdy szpital leczy", () => {
    expect(inactiveNote(years, [0, 0, 3], null)).toBeNull();
    expect(inactiveNote(years, [0, 0, 0], null)).toBeNull();
  });
});

describe("umowy NFZ pod innym numerem NIP", () => {
  it("dwa szpitale jednego podmiotu mają osobne umowy, żadna umowa nie liczy się dwa razy", async () => {
    const all = await readAllHospitalContractsFromDisk();
    const codes = (key: string) => all[key].agreements.map(([, , , , code]) => code);
    const [boleslawiec, zgorzelec] = [codes("01|6121542507"), codes("01|6151706942")];
    expect(boleslawiec.some((code) => zgorzelec.includes(code))).toBe(false);
    for (const key of ["01|6121542507", "01|6151706942", "01|8942814132"]) {
      expect(HOSPITAL_PAGE_KEYS).toContain(key);
      expect(all[key].agreements.some(([y, type]) => all[key].years[y] === "2025" && type === "03"), key).toBe(true);
    }
  });
});
