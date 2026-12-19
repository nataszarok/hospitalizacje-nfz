import { describe, expect, it } from "vitest";
import {
  buildHospitalStructure, clinicEntries, isCompactBoxSet, BOX_MIN, contractItems, contractPay, fieldsShown, groupOf, highlightParts, isKidsWard, layoutBuildings,
  buildingName, hospitalShortName, matchesSearch, placesFit, rowColumns, mergeOtherNames, otherEntries, PLAN, placeName, placeOnlyNames, roomLabel, searchWords, shortPlaceName, splitByComplex, squarifyRatio, wardEntries,
} from "@/lib/hospitalStructure";
import { contractsFixture } from "./fixtures/hospitalFinanceFixture";
import { structureFixture } from "./fixtures/hospitalPageFixture";

const NFZ = structureFixture.nfzCodes;
type Item = Parameters<typeof contractPay>[1][number];
const item = (code: string, amount: number, psz = true, extra: Partial<Item> = {}): Item => ({ code, name: "ŚWIADCZENIA", units: 1, amount, psz, type: "Leczenie szpitalne", ...extra });

describe("groupOf: części szpitala (kolejność warunków)", () => {
  it.each([
    ["4900", "admission_room", "support"], ["4902", "emergency_department", "support"], ["4910", "operating_block", "support"],
    ["4180", "palliative", "care"], ["5170", "long_term_care", "care"], ["2184", "hospice_palliative", "care"],
    ["4300", "rehabilitation", "rehab"], ["6500", "spa_sanatorium_or_rehabilitation", "rehab"], ["4700", "psychiatry_addiction", "psych"],
    ["4260", "hospital_4xxx", "icu"], ["4106", "hospital_4xxx", "icu"], ["4240", "hospital_4xxx", "onco"], ["4421", "hospital_4xxx", "mother"],
    ["4580", "hospital_4xxx", "surgery"], ["4000", "hospital_4xxx", "internal"],
  ])("%s %s → %s", (code, category, group) => expect(groupOf(code, category)).toBe(group));

  it("oddziały dla dzieci: kod kończący się na 1 albo pediatria i neonatologia", () => {
    expect(["4101", "4401", "4421", "4000", "4450"].map(isKidsWard)).toEqual([true, true, true, false, false]);
  });
});

describe("nazwy placówek", () => {
  it("bez „ w <miasto>”, gdy miasto jest w adresie (odmiana: 3 litery słowa)", () => {
    expect(placeName(["Szpital w Kłodzku"], "Kłodzko")).toBe("Szpital");
    expect(placeName(["Zakład Opiekuńczo-Leczniczy w Nowej Rudzie"], "Nowa Ruda")).toBe("Zakład Opiekuńczo-Leczniczy");
    expect(placeName(["Szpital Uzdrowiskowo-Rehabilitacyjny w Kudowie-Zdroju"], "Kudowa-Zdrój")).toBe("Szpital Uzdrowiskowo-Rehabilitacyjny");
    expect(placeName(["Przychodnia w Kłodzku"], "Stronie Śląskie")).toBe("Przychodnia w Kłodzku");
    expect(placeName(["Szpital Specjalistyczny w Łodzi"], "Łódź")).toBe("Szpital Specjalistyczny");
  });

  it("wspólny człon przed „ – ” raz; inne nazwy przez „ · ”", () => {
    expect(placeName(["Uniwersyteckie Centrum Kliniczne – ZOL", "Uniwersyteckie Centrum Kliniczne – Szpital"], "Gdańsk")).toBe("Uniwersyteckie Centrum Kliniczne – ZOL, Szpital");
    expect(placeName(["Przychodnia", "Szpital w Kłodzku"], "Kłodzko")).toBe("Przychodnia · Szpital");
  });

  it("budynek z 3 i więcej placówkami: nazwa ogólna zamiast sklejonej listy", () => {
    const clinics = ["Klinika Kardiologii", "Klinika Neurologii", "Klinika Pediatrii"];
    // Nazwa ogólna „Szpital…” / „Instytut…” wśród placówek (bez części po „ – ” i formy prawnej, wielkie litery jak tytuł).
    expect(buildingName([...clinics, "Szpital Pediatryczny"], "Warszawa", "UCK WUM")).toBe("Szpital Pediatryczny");
    expect(buildingName([...clinics, "Szpital – oddziały i zakłady"], "Wrocław", "4 WSK")).toBe("Szpital");
    expect(buildingName([...clinics, "SANUS Szpital Specjalistyczny Sp. z o. o. – Leczenie Szpitalne"], "Stalowa Wola", "SANUS")).toBe("SANUS Szpital Specjalistyczny");
    expect(buildingName([...clinics, "KRAKOWSKI SZPITAL SPECJALISTYCZNY IM. ŚW. JANA PAWŁA II – ODDZIAŁY"], "Kraków", "X")).toBe("Krakowski Szpital Specjalistyczny");
    expect(buildingName([...clinics, "Szpital Specjalistyczny w Łodzi"], "Łódź", "X")).toBe("Szpital Specjalistyczny");
    // Kilka różnych „Instytutów” to części szpitala: nazwa szpitala z karty.
    expect(buildingName(["Instytut Chorób Serca", "Instytut Chorób Wewnętrznych – Klinika X", ...clinics],
      "Wrocław", "UNIWERSYTECKI SZPITAL KLINICZNY IM. JANA MIKULICZA-RADECKIEGO WE WROCŁAWIU")).toBe("Uniwersytecki Szpital Kliniczny");
    // Bez nazwy ogólnej i bez nazwy szpitala z karty: „Szpital”.
    expect(buildingName(["Zakład Opiekuńczo-Leczniczy", "Hospicjum Stacjonarne", "ZOL Psychiatryczny"], "Siedlce", "SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ W SIEDLCACH")).toBe("Szpital");
    // Do 2 placówek — jak dotąd.
    expect(buildingName(["Przychodnia", "Szpital w Kłodzku"], "Kłodzko", "X")).toBe("Przychodnia · Szpital");
  });

  it("krótka nazwa szpitala z karty: bez formy prawnej, patrona i miasta", () => {
    expect(hospitalShortName("SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ UNIWERSYTECKI SZPITAL KLINICZNY NR 1 IM. NORBERTA BARLICKIEGO")).toBe("Uniwersytecki Szpital Kliniczny nr 1");
    expect(hospitalShortName("NARODOWY INSTYTUT ONKOLOGII IM.MARII SKŁODOWSKIEJ-CURIE-PAŃSTWOWY INSTYTUT BADAWCZY")).toBe("Narodowy Instytut Onkologii");
    expect(hospitalShortName("CENTRUM MEDYCZNE HCP SPÓŁKA Z O.O. NZOZ CENTRUM MEDYCZNE HCP")).toBe("Centrum Medyczne HCP");
    expect(hospitalShortName("INSTYTUT \"POMNIK - CENTRUM ZDROWIA DZIECKA\"")).toBe("Instytut Pomnik – Centrum Zdrowia Dziecka");
    expect(hospitalShortName("WIELOSPECJALISTYCZNY SZPITAL WOJEWÓDZKI W GORZOWIE WIELKOPOLSKIM")).toBe("Wielospecjalistyczny Szpital Wojewódzki");
    expect(hospitalShortName("SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ W SIEDLCACH")).toBe("");
  });

  it("telefon: bez nazwy szpitala z tytułu karty i ze skrótami", () => {
    expect(shortPlaceName("Uniwersyteckie Centrum Kliniczne – Szpital", "Uniwersyteckie Centrum Kliniczne, Gdańsk")).toBe("Szpital");
    expect(shortPlaceName("Zakład Opiekuńczo-Leczniczy", "ZOZ w Kłodzku")).toBe("ZOL");
  });
});

describe("sposób zapłaty z umów NFZ", () => {
  it("zakres w umowie sieci bez kwoty = ryczałt; z kwotą = osobna kwota; część i część = ryczałt + osobna kwota (OIT)", () => {
    expect(contractPay("4260", [item("03.4260.050.02", 0)], NFZ)[0]).toBe("lump");
    expect(contractPay("4261", [item("03.4261.050.02", 3_000_000)], NFZ)[0]).toBe("separate");
    expect(contractPay("4260", [item("03.4260.050.02", 0), item("03.4260.601.02", 467_987)], NFZ)[0]).toBe("mixed");
  });

  it("stawka dobowa (365 jednostek) przez słownik kodów: SOR 4902 → 3300", () => {
    expect(contractPay("4902", [item("03.3300.008.03", 46_562_112, true, { units: 365 })], NFZ)[0]).toBe("daily");
  });

  it("słownik kodów: ZOL 5170 → 5160 w osobnej umowie; bez słownika — brak w umowach", () => {
    const zol = [item("14.5160.026.04", 4_443_962, false, { type: "Świadczenia pielęgnacyjne i opiekuńcze" })];
    expect(contractPay("5170", zol, NFZ)).toEqual(["separate", [["Świadczenia pielęgnacyjne i opiekuńcze", 0, 4_443_962]]]);
    expect(contractPay("5170", zol, {})[0]).toBe("none");
  });

  it("pododdział bez własnego zakresu: zakres o tych samych 3 cyfrach", () => {
    expect(contractPay("4106", [item("03.4100.130.02", 5_000_000)], NFZ)[0]).toBe("separate");
  });

  it("program pilotażowy CZP; poradnia: za porady albo bez kwoty", () => {
    expect(contractPay("4700", [item("18.4700.400.02", 1_440_786, false, { name: "ŚWIADCZENIA PSYCHIATRYCZNE DLA DOROSŁYCH W CZP", type: "Programy pilotażowe" })], NFZ)[0]).toBe("czp");
    expect(contractPay("1100", [item("02.1100.001.02", 549_515, false)], NFZ, true)[0]).toBe("advice");
    expect(contractPay("1020", [item("02.1020.501.02", 0)], NFZ, true)[0]).toBe("nokwota");
  });

  it("pozycje planu z pliku umów: rok, umowa sieci (z produktem ryczałtu), bez pozycji 00", () => {
    const items = contractItems(contractsFixture, 1);
    expect(items.find((entry) => entry.code === "03.3300.009.03")).toMatchObject({ amount: 20_000_000, psz: true });
    expect(items.find((entry) => entry.code === "05.1310.208.02")).toMatchObject({ psz: false, type: "Rehabilitacja lecznicza" });
    expect(items.some((entry) => entry.code.startsWith("00."))).toBe(false);
  });
});

describe("dane zakładki z pliku buildu", () => {
  const structure = buildHospitalStructure("16|111", structureFixture, contractsFixture, ["2024", "2025"], { outpatient: { cell_count: 3 }, registry: { location_count: 3, city_count: 2 } })!;

  it("łóżka razem i słowniki tylko z wartościami szpitala", () => {
    expect(structure.beds.reduce((sum, row) => sum + row[5], 0)).toBe(85);
    expect(structure.fields).toEqual(["Choroby wewnętrzne", "Kardiologia", "Kardiologia dziecięca", "Diabetologia"]);
    expect(structure.outpatient).toEqual({ cells: 3, fields: 0, locations: 0 });
    expect(buildHospitalStructure("99|999", structureFixture, null, [], null)).toBeNull();
  });

  it("sposób zapłaty w latach karty: SOR z kwotą w umowie sieci w 2025 r.; rok bez umów = null", () => {
    expect(structure.pay["4902"][1]?.[0]).toBe("separate");
    expect(structure.pay["1100"][1]?.[0]).toBe("advice");
    expect(structure.pay["4000"][0]?.[0]).toBe("none");
  });

  it("kompleksy z pliku buildu: nazwa i adresy; szpital bez listy — pusta lista", () => {
    const file = { ...structureFixture, hospitals: { "16|111": { ...structureFixture.hospitals["16|111"], complexes: [["Szpital Alfa", [0, 2]]] as [string, number[]][] } } };
    expect(buildHospitalStructure("16|111", file, null, [], null)!.complexes).toEqual([{ name: "Szpital Alfa", addresses: [0, 2] }]);
    expect(structure.complexes).toEqual([]);
  });

  it("lista oddziałów: wiersz na kod w częściach, miejsca spoza oddziałów na końcu części", () => {
    expect(wardEntries(structure).map((entry) => [entry.part, entry.name, entry.beds])).toEqual([
      ["acute", "Oddział kardiologiczny", 50], ["acute", "Oddział chorób wewnętrznych", 10], ["acute", "SOR", 13], ["care", "ZOL", 12],
    ]);
  });

  it("lista poradni: wiersz na kod, liczba poradni i suma dziedzin", () => {
    expect(clinicEntries(structure).map((entry) => [entry.name, entry.count, entry.fields])).toEqual([
      ["Poradnia diabetologiczna", 1, ["Diabetologia"]], ["Poradnia kardiologiczna", 2, ["Kardiologia", "Kardiologia dziecięca"]],
    ]);
  });
});

describe("zestaw boksów (DESIGN.md 7.1a)", () => {
  it("jedna linia, dopóki boks ma co najmniej 150 px; węższy — zwarta lista", () => {
    expect(BOX_MIN).toBe(150);
    // 5 boksów: 5 × 150 + 4 × 10 = 790 px.
    expect(isCompactBoxSet(790, 5)).toBe(false);
    expect(isCompactBoxSet(789, 5)).toBe(true);
    // 3 boksy: 470 px.
    expect(isCompactBoxSet(470, 3)).toBe(false);
    expect(isCompactBoxSet(469, 3)).toBe(true);
    // Przed pomiarem (0) i jeden boks — zawsze jedna linia.
    expect(isCompactBoxSet(0, 5)).toBe(false);
    expect(isCompactBoxSet(100, 1)).toBe(false);
  });
});

describe("rzut", () => {
  it("wiersze budynków zajmują całą szerokość (szerokości + odstępy = kontener)", () => {
    const lines = layoutBuildings([{ beds: 900 }, { beds: 135 }, { beds: 95 }], 1100);
    expect(lines.map((line) => line.length)).toEqual([1, 2]);
    for (const line of lines) {
      const used = line.reduce((sum, b) => sum + b.width, 0) + PLAN.buildingGap * (line.length - 1);
      expect(Math.abs(used - 1099)).toBeLessThan(0.5);
      expect(new Set(line.map((b) => Math.round(b.height))).size).toBe(1);
    }
  });

  it("jedna skala łóżek: to samo pole łóżka w każdym budynku, także w krótszej resztce", () => {
    const lines = layoutBuildings([{ beds: 140 }, { beds: 60 }, { beds: 50 }], 343);
    expect(lines.map((line) => line.length)).toEqual([2, 1]);
    const bedArea = (b: { plan: number; height: number; building: { beds: number } }) => (b.plan - 2 * PLAN.pad - 2) * (b.height - 2 * PLAN.pad) / b.building.beds;
    const areas = lines.flat().map(bedArea);
    for (const area of areas) expect(area).toBeCloseTo(areas[0], 6);
    // Pełny wiersz na całą szerokość; resztka ma wysokość minLast i jest węższa.
    expect(Math.abs(lines[0].reduce((sum, b) => sum + b.width, 0) + PLAN.buildingGap - 342)).toBeLessThan(0.5);
    expect(lines[1][0].height).toBe(PLAN.minLast + 2 * PLAN.pad);
    expect(lines[1][0].width).toBeLessThan(342);
  });

  it("jedyny mały budynek: wysokość minLast, szerokość ze skali łóżek", () => {
    const [[only]] = layoutBuildings([{ beds: 10 }], 343);
    expect(only.height).toBe(PLAN.minLast + 2 * PLAN.pad);
    expect(only.plan).toBeCloseTo(10 * PLAN.bedArea * 0.343 / PLAN.minLast + 2 * PLAN.pad + 2, 6);
    // Ramka ma miejsce na nagłówek, rzut zostaje w skali.
    expect(only.width).toBe(PLAN.minBuilding);
  });

  it("mały budynek w pełnym wierszu: ramka minBuilding, rzut w skali, wiersz na całą szerokość (karta 1231194950-07)", () => {
    const lines = layoutBuildings([{ beds: 183 }, { beds: 130 }, { beds: 108 }, { beds: 95 }, { beds: 2 }], 1180);
    for (const b of lines.flat()) expect(b.width).toBeGreaterThanOrEqual(PLAN.minBuilding);
    const tiny = lines.flat().find((b) => b.building.beds === 2)!;
    expect(tiny.width).toBe(PLAN.minBuilding);
    expect(tiny.plan).toBeLessThan(PLAN.minBuilding);
    const bedArea = (b: { plan: number; height: number; building: { beds: number } }) => (b.plan - 2 * PLAN.pad - 2) * (b.height - 2 * PLAN.pad) / b.building.beds;
    const areas = lines.flat().map(bedArea);
    for (const area of areas) expect(area).toBeCloseTo(areas[0], 6);
    for (const line of lines.slice(0, -1)) expect(Math.abs(line.reduce((sum, b) => sum + b.width, 0) + PLAN.buildingGap * (line.length - 1) - 1179)).toBeLessThan(0.5);
  });

  it("wiersz ma tyle budynków, ile ramek minBuilding się mieści (telefon)", () => {
    const lines = layoutBuildings([{ beds: 68 }, { beds: 40 }, { beds: 40 }, { beds: 5 }], 343);
    for (const line of lines) expect(line.reduce((sum, b) => sum + b.width, 0) + PLAN.buildingGap * (line.length - 1)).toBeLessThanOrEqual(342.5);
    expect(lines.flat()).toHaveLength(4);
  });

  it("lista innych miejsc: na rodzaj, z jednostkami i adresami", () => {
    const entries = otherEntries({ addresses: [["Szpitalna 1", "Katowice"], ["Polna 3", "Katowice"]], other: [[0, "poz", "Gabinet POZ", 0], [1, "poz", "Gabinet POZ", 0], [0, "dialysis", "Stacja dializ", 18], [1, "misc", "Punkt pobrań", 0]] });
    expect(entries.map((entry) => [entry.name, entry.count, entry.units, entry.addresses.length])).toEqual([
      ["Podstawowa opieka zdrowotna (POZ)", 2, 0, 2], ["Stacja dializ", 1, 18, 1], ["Punkt pobrań", 1, 0, 1],
    ]);
  });

  it("oddziały szersze niż wyższe (proporcja podpisu), pole proporcjonalne do łóżek", () => {
    const rooms = squarifyRatio([{ value: 30 }, { value: 10 }], 0, 0, 400, 100, PLAN.roomRatio);
    expect(rooms[0].w * rooms[0].h / (rooms[1].w * rooms[1].h)).toBeCloseTo(3);
    // Bez proporcji squarify dałby największemu oddziałowi kwadrat; z proporcją 2,6 jest szerszy niż wyższy.
    expect(rooms[0].w / rooms[0].h).toBeGreaterThan(1.5);
  });

  it("podpis: dwie linie, jedna albo brak — nazw nie skracamy", () => {
    const measure = (text: string) => text.length * 6;
    expect(roomLabel({ x: 0, y: 0, w: 120, h: 40 }, "Kardiologiczny", 24, measure)).toBe("two");
    expect(roomLabel({ x: 0, y: 0, w: 120, h: 22 }, "Kardiologiczny", 24, measure)).toBe("one");
    expect(roomLabel({ x: 0, y: 0, w: 50, h: 40 }, "Kardiologiczny", 24, measure)).toBeNull();
  });
});

describe("kompleksy na rzucie", () => {
  const buildings = [{ addr: 0, beds: 135 }, { addr: 1, beds: 50 }, { addr: 2, beds: 980 }, { addr: 3, beds: 95 }];

  it("budynki kompleksu w kolejności listy adresów, reszta osobno; kompleks bez budynków pomijamy", () => {
    const split = splitByComplex(buildings, [{ name: "Inny", addresses: [7, 8] }, { name: "UCK – Szpital", addresses: [2, 0, 3] }]);
    expect(split.complexes.map((complex) => [complex.name, complex.buildings.map((b) => b.addr), complex.beds])).toEqual([["UCK – Szpital", [2, 0, 3], 1210]]);
    expect(split.rest.map((b) => b.addr)).toEqual([1]);
  });

  it("budynek należy najwyżej do jednego kompleksu; kompleksy od największego", () => {
    const split = splitByComplex(buildings, [{ name: "A", addresses: [1, 0] }, { name: "B", addresses: [0, 2] }]);
    expect(split.complexes.map((complex) => [complex.name, complex.buildings.map((b) => b.addr)])).toEqual([["B", [2]], ["A", [1, 0]]]);
    expect(split.rest.map((b) => b.addr)).toEqual([3]);
  });

  it("rzut kompleksu (węższa ramka) ma to samo pole łóżka co cały rzut", () => {
    const area = (line: ReturnType<typeof layoutBuildings>[number]) => line.map((item) => (item.plan - 2 * PLAN.pad - 2) * (item.height - 2 * PLAN.pad) / item.building.beds);
    const inside = layoutBuildings([{ beds: 300 }, { beds: 200 }], 800 - 2 * (PLAN.complexPad + 1), 800)[0];
    const outside = layoutBuildings([{ beds: 300 }, { beds: 200 }], 800)[0];
    for (const value of [...area(inside), ...area(outside)]) expect(value).toBeCloseTo(PLAN.bedArea * 0.8, 6);
  });
});

describe("wyszukiwarka", () => {
  it("bez polskich znaków i wielkości liter, z rdzeniem dłuższych słów", () => {
    expect(searchWords("Diabetologiczna")).toEqual(["diabetologi"]);
    expect(matchesSearch(["Diabetologia"], searchWords("diabetologiczna"))).toBe(true);
    expect(matchesSearch(["Oddział chorób płuc"], searchWords("chorob pluc"))).toBe(true);
    expect(matchesSearch(["SOR"], searchWords("sor"))).toBe(true);
  });

  it("wszystkie słowa w jednym tekście", () => {
    const words = searchWords("kardiologia dzieci");
    expect(matchesSearch(["Kardiologia dziecięca"], words)).toBe(true);
    expect(matchesSearch(["Kardiologia", "Chirurgia dziecięca"], words)).toBe(false);
  });

  it("podświetlenie w oryginalnym tekście; dziedziny z trafieniem na początku", () => {
    expect(highlightParts("Poradnia kardiologiczna", searchWords("kardio"))).toEqual([["Poradnia ", false], ["kardio", true], ["logiczna", false]]);
    expect(fieldsShown(["Alergologia", "Kardiologia", "Neurologia"], searchWords("kardio"), 2)).toEqual({ shown: ["Kardiologia", "Alergologia"], rest: ["Neurologia"] });
  });
});

describe("miejsca bez łóżek: nazwy", () => {
  it("łączy nazwy „Inne” różniące się wielkością liter, zostawia zapis zdaniowy", () => {
    const merged = mergeOtherNames([[3, "misc", "Punkt pobrań materiałów do badań", 0], [5, "misc", "Punkt Pobrań  Materiałów do Badań", 0], [1, "poz", "Gabinet POZ", 0]]);
    expect(merged.map((row) => row[2])).toEqual(["Punkt pobrań materiałów do badań", "Punkt pobrań materiałów do badań", "Gabinet POZ"]);
    const entries = otherEntries({ addresses: [["A 1", "Gdańsk"], ["B 2", "Gdańsk"], ["C 3", "Gdańsk"], ["D 4", "Gdańsk"], ["E 5", "Gdańsk"], ["F 6", "Gdynia"]], other: merged });
    expect(entries.find((entry) => entry.kind === "misc")).toMatchObject({ name: "Punkt pobrań materiałów do badań", count: 2 });
  });

  it("budynek „Poradnie” bez poradni i POZ nazywa według zawartości", () => {
    const structure = { sites: ["UCK – Poradnie", "Przychodnia Rejonowa"], buildingSites: { 0: [0], 1: [1], 2: [0] }, clinics: [[2, "1100", []]] as [number, string, number[]][],
      other: [[0, "misc", "Punkt pobrań", 0], [1, "poz", "Gabinet POZ", 0], [2, "misc", "Punkt szczepień", 0]] as [number, "misc" | "poz", string, number][] };
    expect(placeOnlyNames(structure, 0)).toEqual(["Punkt pobrań"]);
    // POZ albo poradnia w budynku: nazwa placówki zostaje.
    expect(placeOnlyNames(structure, 1)).toEqual(["Przychodnia Rejonowa"]);
    expect(placeOnlyNames(structure, 2)).toEqual(["UCK – Poradnie"]);
  });
});

describe("budynki bez łóżek w wolnym miejscu ostatniego wiersza", () => {
  it("kolumny po 140 px i rzędy w wysokości wiersza; wiersz może urosnąć o jeden rząd kart", () => {
    // 363 px wolnego miejsca = 2 kolumny; wiersz 76 px rzutu = 1 rząd + 1 rząd zapasu → 4 karty, nie 5.
    expect(placesFit(3, 363, 76)).toBe(true);
    expect(placesFit(4, 363, 76)).toBe(true);
    expect(placesFit(5, 363, 76)).toBe(false);
    // Za wąsko na jedną kolumnę albo brak kart.
    expect(placesFit(1, 139, 200)).toBe(false);
    expect(placesFit(0, 600, 200)).toBe(false);
  });
});

describe("kolumny wiersza rzutu", () => {
  it("ramka budynku wypełnia wiersz według swojej szerokości; z kolumną budynków bez łóżek ramki zostają przy swojej szerokości", () => {
    expect(rowColumns([600, 200], false)).toBe("minmax(600px, 600fr) minmax(200px, 200fr)");
    expect(rowColumns([600], true)).toBe("600px minmax(140px, 1fr)");
  });
});
