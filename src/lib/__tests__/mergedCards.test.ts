import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildHospitalCatalog } from "@/lib/hospitalCatalog";
import { contractRegions, type HospitalContractsFile } from "@/lib/hospitalFinance";
import { buildHospitalCards, buildHospitalPageData, type HospitalPaymentFile } from "@/lib/hospitalPage";
import { cardProviderKeys, HOSPITAL_PAGE_KEYS, hospitalCardHref, hospitalPageKey, hospitalSlug, MERGED_CARD_KEYS } from "@/lib/hospitalPages";
import { hospitalPreviewInput } from "@/lib/hospitalPreview";
import { mergeContracts, mergePayments } from "@/lib/mergedCards";
import { readAllHospitalContractsFromDisk, readHospitalProfileRecordFromDisk, readHospitalStructureFileFromDisk } from "@/lib/staticDataServer";
import { hospitalPageInput, ME } from "@/lib/__tests__/fixtures/hospitalPageFixture";

const CARD = "16|6692191946";
const PART = "11|6692191946";
const ELK = "14|7122410820";

describe("karty łączące kilku świadczeniodawców", () => {
  it("część nie ma strony, a linki do niej prowadzą do karty szpitala", () => {
    expect(MERGED_CARD_KEYS.get(PART)).toBe(CARD);
    expect(HOSPITAL_PAGE_KEYS).not.toContain(PART);
    expect(cardProviderKeys(CARD)).toEqual([CARD, PART]);
    expect(hospitalCardHref("11", "6692191946")).toBe("/szpitale/6692191946-16");
    expect(hospitalPageKey("6692191946-11")).toBeNull();
  });

  it("dawny adres każdej części przekierowuje do karty", () => {
    const redirects = readFileSync("public/_redirects", "utf8").split("\n");
    for (const [part, card] of MERGED_CARD_KEYS) {
      expect(HOSPITAL_PAGE_KEYS).toContain(card);
      expect(redirects).toContain(`/szpitale/${hospitalSlug(part)} /szpitale/${hospitalSlug(card)} 301`);
    }
  });

  it("rozliczenia: wspólne słowniki, ten sam zakres i grupa w jednym wierszu", () => {
    const a: HospitalPaymentFile = { years: ["2024", "2025"], scopes: [["03.4000", "Interna"]], hosp: [[1, 0, 0, 10]], value: [[1, 0, 0, 100]], codes: ["A01"], jgp: [[1, 0, 0, 0, 100]] };
    const b: HospitalPaymentFile = { years: ["2025"], scopes: [["03.4670", "Jeden dzień"], ["03.4000", "Interna"]], hosp: [[0, 0, 1, 3], [0, 1, 0, 5]], value: [[0, 0, 1, 30], [0, 1, 0, 50]], codes: ["B02", "A01"], jgp: [[0, 0, 1, 0, 30], [0, 1, 0, 1, 50]] };
    expect(mergePayments([a, b])).toEqual({
      years: ["2024", "2025"], scopes: [["03.4000", "Interna"], ["03.4670", "Jeden dzień"]], codes: ["A01", "B02"],
      hosp: [[1, 0, 0, 15], [1, 1, 1, 3]], value: [[1, 0, 0, 150], [1, 1, 1, 30]], jgp: [[1, 0, 0, 0, 150], [1, 1, 1, 1, 30]],
    });
    expect(a.hosp).toEqual([[1, 0, 0, 10]]);
    expect(mergePayments([a, null])).toBe(a);
    expect(mergePayments([null])).toBeNull();
  });

  it("umowy: umowy osobno, pozycje planu wskazują właściwą umowę i produkt", () => {
    const a: HospitalContractsFile = { years: ["2025"], agreements: [[0, "03", "Szpital", 10, "16/1"]], products: [["p1", "P1"]], plans: [[0, 0, 1, 10]] };
    const b: HospitalContractsFile = { years: ["2024", "2025"], agreements: [[1, "02", "AOS", 7, "11/1"]], products: [["p2", "P2"], ["p1", "P1"]], plans: [[0, 0, 1, 4], [0, 1, 1, 3]] };
    expect(mergeContracts([a, b])).toEqual({
      years: ["2024", "2025"], agreements: [[1, "03", "Szpital", 10, "16/1"], [1, "02", "AOS", 7, "11/1"]],
      products: [["p1", "P1"], ["p2", "P2"]], plans: [[0, 0, 1, 10], [1, 1, 1, 4], [1, 0, 1, 3]],
    });
  });

  it("karta: hospitalizacje, zgony, grupy i czas pobytu to suma części; liczba ośrodków bez zmian", () => {
    const { trends, groupFiles, datasets, networkNips } = hospitalPageInput;
    const other = groupFiles[0].providers.find((provider) => provider !== ME)!;
    const own = buildHospitalCards([ME, other], trends, groupFiles, datasets, networkNips).byKey;
    const joined = buildHospitalCards([ME], trends, groupFiles, datasets, networkNips, new Map([[other, ME]])).byKey;
    const [a, b, sum] = [own.get(ME)!, own.get(other)!, joined.get(ME)!];
    expect([...joined.keys()]).toEqual([ME]);
    for (const field of ["hospitalizations", "deaths", "urgent"] as const) expect(sum.monthly[field]).toEqual(a.monthly[field].map((value, i) => value + b.monthly[field][i]));
    const [groupA, groupB, group] = [a, b, sum].map((entry) => entry.groups.find((row) => row[0] === "A01")!);
    expect(group[2]).toEqual(groupA[2].map((value, y) => value + groupB[2][y]));
    expect(group[6]).toEqual(groupA[6].map((value, y) => value + groupB[6][y]));
    expect(group[4]).toEqual(groupA[4]);
    group[3].forEach((rank, y) => expect(rank).toBeLessThanOrEqual(Math.min(...[groupA[3][y], groupB[3][y]].filter(Boolean))));
  });

  it("karta mówi, że łączy województwa, i pokazuje notkę rejestru", () => {
    expect(buildHospitalPageData(hospitalPageInput)!.notes).toEqual([]);
    expect(buildHospitalPageData({ ...hospitalPageInput, mergedRegions: ["pomorskie"] })!.notes).toEqual([]);
    const data = buildHospitalPageData({ ...hospitalPageInput, mergedRegions: ["zachodniopomorskie", "pomorskie"], rpwdlDate: "2026-09-12",
      profile: { ...hospitalPageInput.profile!, register_date: "2025-12-31", register_note: "Nowy podmiot." } })!;
    expect(data.notes).toEqual(["Karta łączy dane tego szpitala z 2 województw: zachodniopomorskie i pomorskie. NFZ zapisuje je osobno.", "Nowy podmiot."]);
    expect(data.rpwdlYear).toBe("2025");
  });

  it("katalog i obraz podglądu: jeden wiersz z sumą i udziałami miast", () => {
    const index = { version: 2, years: ["2024", "2025"], facilities: [["16", "1", "SZPITAL", "KOSZALIN"], ["11", "1", "SZPITAL", "SŁUPSK"]], active: [3, 3] } as unknown as Parameters<typeof hospitalPreviewInput>[1];
    const sections = [{ version: 2 as const, products: ["p"], rows: { product: [0, 0, 0], facility: [0, 0, 1], year: [0, 1, 1], hMin: [80, 75, 25], hSim: [80, 75, 25], dMin: [0, 1, 1], dSim: [0, 1, 1] } }];
    const { rows, totals } = buildHospitalCatalog({ index, sections, psz: new Map(), pszLevels: [], profiles: [], financial: [], regions: {}, merged: new Map([["11|1", "16|1"]]) });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "16|1", series: [80, 100], mortalityPct: 2, shares: [["KOSZALIN", 75], ["SŁUPSK", 25]] });
    expect(totals).toMatchObject({ providers: 1, latest: 100 });
    expect(hospitalPreviewInput("16|1", index, sections, "", ["16|1", "11|1"])!.hospitalizations).toEqual([80, 100]);
  });
});

describe("dane połączonej karty i filii w Ełku", () => {
  it("MSWiA Koszalin: umowy obu województw, łóżka w Słupsku policzone raz", async () => {
    const [contracts, structure] = await Promise.all([readAllHospitalContractsFromDisk(), readHospitalStructureFileFromDisk()]);
    expect(contracts[PART]).toBeUndefined();
    expect(contractRegions(contracts, "6692191946", ["2025"])).toEqual([1]);
    const { addr, beds } = structure!.hospitals[CARD];
    expect(addr.map(([, city]) => city).sort()).toEqual(["Koszalin", "Połczyn-Zdrój", "Słupsk", "Słupsk"]);
    expect(beds.filter((row) => row[3] === "5160")).toHaveLength(1);
  });

  it("Ełk: budynki filii, nie Lublina; notka o nowym podmiocie", async () => {
    const [structure, profile] = await Promise.all([readHospitalStructureFileFromDisk(), readHospitalProfileRecordFromDisk(ELK)]);
    const { addr, beds } = structure!.hospitals[ELK];
    expect(addr.map(([, city]) => city)).toContain("Ełk");
    expect(addr.map(([, city]) => city)).not.toContain("Lublin");
    expect(beds.every((row) => addr[row[0]][1] === "Ełk")).toBe(true);
    expect(profile).toMatchObject({ register_date: "2025-12-31" });
    expect(profile!.register_note).toContain("118 Szpital Wojskowy");
  });
});
