import { describe, expect, it } from "vitest";
import { changeText } from "@/lib/contractWords";
import { sectionPayGroups } from "@/lib/hospitalFinance";
import { HOSPITAL_PAGE_KEYS } from "@/lib/hospitalPages";
import { acuteSummary, registryBeds, type StructureBed } from "@/lib/hospitalStructure";
import { readHospitalProfileRecordFromDisk, readHospitalProfilesFromDisk, readHospitalStructureFileFromDisk } from "@/lib/staticDataServer";

describe("changeText", () => {
  it("spadek zawsze w procentach, wzrost od 1,1 raza jako wielokrotność", () => {
    expect(changeText(100, 60)).toEqual({ verb: "spadły", amount: "o 40%" });
    expect(changeText(100, 570)).toEqual({ verb: "wzrosły", amount: "5,7×" });
    expect(changeText(100, 104)).toEqual({ verb: "wzrosły", amount: "o 4%" });
    expect(changeText(1000, 1001)).toEqual({ verb: "prawie się nie zmieniły", amount: null });
  });
});

describe("sectionPayGroups", () => {
  const row = (letter: string, lump: number, paid: number) => ({ letter, paid, value: lump + paid });
  it("sekcja od 50% do 80% poza ryczałtem jest osobno: ryczałt w niej nie przeważa", () => {
    expect(sectionPayGroups([row("A", 90, 10), row("B", 10, 90), row("C", 40, 60), row("D", 50, 50)])).toEqual({ paid: ["B"], mixed: ["C", "D"], lump: ["A"] });
  });
  it("sekcja bez kwoty nie liczy się do żadnej grupy", () => {
    expect(sectionPayGroups([row("A", 0, 0), row("B", 0, 5)])).toEqual({ paid: ["B"], mixed: [], lump: [] });
  });
});

describe("łóżka w katalogu i na karcie", () => {
  it("każdy szpital z kartą ma w katalogu tę samą liczbę łóżek co nagłówek karty", async () => {
    const [file, profiles] = await Promise.all([readHospitalStructureFileFromDisk(), readHospitalProfilesFromDisk()]);
    const catalog = new Map(profiles.map((profile) => [`${profile.oz_nfz}|${profile.nip}`, profile.beds]));
    const different = HOSPITAL_PAGE_KEYS.filter((key) => file!.hospitals[key] && catalog.get(key) !== acuteSummary({ beds: file!.hospitals[key].beds as unknown as StructureBed[] }).beds);
    expect(different).toEqual([]);
  });
  it("placówka bez karty: ta sama reguła — bez psychiatrii, rehabilitacji i opieki długoterminowej, z SOR", () => {
    const beds = registryBeds({ hospitals: {}, otherBeds: { "01|1": [["hospital_4xxx", "4000", 20], ["emergency_department", "4902", 5], ["rehabilitation", "4300", 30], ["long_term_care", "5170", 40]] } });
    expect(beds.get("01|1")).toBe(25);
  });
});

describe("nowy operator szpitala", () => {
  it("karta mówi, kto prowadzi szpital po latach danych, i zachowuje stan rejestru", async () => {
    for (const [key, name] of [["01|8942814132", "Medy Ready"], ["08|8942814132", "PROALTUM"], ["01|6121542507", "Bolesławiec-Zgorzelec"], ["01|6151706942", "Bolesławiec-Zgorzelec"]]) {
      const profile = await readHospitalProfileRecordFromDisk(key);
      expect(profile?.register_note, key).toContain(name);
      expect(profile?.register_date, key).toBeUndefined();
    }
  });
});
