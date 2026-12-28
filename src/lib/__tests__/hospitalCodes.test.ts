import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHospitalCodes, codeRows, hospitalCodesPath, loadHospitalCodes } from "@/lib/hospitalCodes";
import { paymentFixture } from "./fixtures/hospitalFinanceFixture";

const file = buildHospitalCodes(paymentFixture);

describe("codeRows — wszystkie grupy JGP części rozliczeń", () => {
  it("od największej kwoty; ta sama grupa z kilku zakresów w jednym wierszu z podziałem na ryczałt i za wykonanie", () => {
    expect(codeRows(file, "2025", () => true)).toEqual([
      { code: "E53", value: 31_000_000, lump: 30_000_000, paid: 1_000_000 },
      { code: "D20", value: 11_000_000, lump: 0, paid: 11_000_000 },
      { code: "E10", value: 6_000_000, lump: 0, paid: 6_000_000 },
    ]);
  });
  it("suma równa rozliczeniom roku; wybór zakresu i sekcji; rok bez danych — pusta lista", () => {
    const sum = codeRows(file, "2025", () => true).reduce((total, row) => total + row.value, 0);
    expect(sum).toBe(paymentFixture.value.reduce((total, row) => total + row[3], 0));
    expect(codeRows(file, "2025", (scope) => scope === 1).map((row) => row.code)).toEqual(["E10", "E53"]);
    expect(codeRows(file, "2025", (_scope, _paid, code) => code[0] === "D").map((row) => row.code)).toEqual(["D20"]);
    expect(codeRows(file, "2017", () => true)).toEqual([]);
  });
  it("szpital bez rozliczeń: pusty plik", () => expect(buildHospitalCodes(null)).toEqual({ years: [], codes: [], rows: [] }));
});

describe("loadHospitalCodes", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("pobiera plik raz; po błędzie próbuje ponownie", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({ ok: true, json: async () => file });
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadHospitalCodes("1-01")).rejects.toThrow("HTTP 500");
    await expect(loadHospitalCodes("1-01")).resolves.toEqual(file);
    await loadHospitalCodes("1-01");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(hospitalCodesPath("1-01"));
  });
});
