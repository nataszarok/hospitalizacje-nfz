import { describe, expect, it } from "vitest";
import {
  catalogGaps, currentValuation, decodeJgpShifts, decodeValuationCatalog, decodeValuationChanges, decodeValuations, formatValuationDate, groupShifts, hospitalizationReaction, isSignificantReaction,
  valuationAt, valuationChangePct, valuationForYear, valuationMarkerDate, valuationMarkers, valuationSteps,
  type JgpValuationChange, type ValuationsFile,
} from "@/lib/valuations";

describe("decodeValuations", () => {
  it("zamienia krotki na rekordy według listy pól", () => {
    const file: ValuationsFile = {
      version: 2, year: "2025", source: "test",
      fields: ["kod_jgp", "pkt_hospitalizacja", "dni_finansowane_grupa"],
      rows: [["E10", 4161, null], ["A01", 8207, 30]],
    };
    expect(decodeValuations(file)).toEqual([
      { kod_jgp: "E10", pkt_hospitalizacja: 4161, dni_finansowane_grupa: null },
      { kod_jgp: "A01", pkt_hospitalizacja: 8207, dni_finansowane_grupa: 30 },
    ]);
  });

  it("brakującą wartość w krótszym wierszu zapisuje jako null", () => {
    expect(decodeValuations({ version: 2, year: "2025", source: "t", fields: ["kod_jgp", "pkt_hospitalizacja"], rows: [["E10"]] }))
      .toEqual([{ kod_jgp: "E10", pkt_hospitalizacja: null }]);
  });
});

const changes: JgpValuationChange[] = [
  { kod_jgp: "A66", od: "2019-07-01", pkt_hospitalizacja: 945, pkt_przed: 917 },
  { kod_jgp: "A66", od: "2025-07-01", pkt_hospitalizacja: 4059, pkt_przed: 945 },
  { kod_jgp: "A05", od: "2025-07-01", pkt_hospitalizacja: 25096, pkt_przed: null },
];

describe("zmiany wycen od 2017 r.", () => {
  it("dekoduje krotki zmian według listy pól, od najwcześniejszej; plik bez zmian daje pustą listę", () => {
    const file: ValuationsFile = {
      version: 2, year: "2025", source: "t", fields: ["kod_jgp", "pkt_hospitalizacja"], rows: [["A66", 945]],
      changes: { fields: ["kod_jgp", "od", "pkt_hospitalizacja", "pkt_przed"], source: "CGM", rows: [["A66", "2025-07-01", 4059, 945], ["A05", "2025-07-01", 25096, null], ["A66", "2019-07-01", 945, 917]] },
    };
    expect(decodeValuationChanges(file).map((change) => `${change.kod_jgp} ${change.od} ${change.pkt_przed}`)).toEqual(["A66 2019-07-01 917", "A66 2025-07-01 945", "A05 2025-07-01 null"]);
    expect(decodeValuationChanges({ ...file, changes: undefined })).toEqual([]);
  });

  it("kroki grupy: stawka przed i po każdej zmianie; nowa grupa bez stawki przed", () => {
    expect(valuationSteps("A66", changes)).toEqual([
      { from: "2019-07-01", points: 945, previous: 917 },
      { from: "2025-07-01", points: 4059, previous: 945 },
    ]);
    expect(valuationSteps("A05", changes)).toEqual([{ from: "2025-07-01", points: 25096, previous: null }]);
    expect(valuationSteps("E10", changes)).toEqual([]);
  });

  it("stawka bieżąca: po zmianie w ciągu roku katalogu; zmiany z wcześniejszych lat i z 1 stycznia są już w katalogu", () => {
    const steps = valuationSteps("A66", changes);
    expect(currentValuation({ year: "2025", points: 945, steps })).toEqual({ points: 4059, step: steps[1] });
    expect(currentValuation({ year: "2024", points: 945, steps: steps.slice(0, 1) })).toEqual({ points: 945, step: null });
    const january = [{ from: "2025-01-01", points: 1000, previous: 945 }];
    expect(currentValuation({ year: "2025", points: 1000, steps: january })).toEqual({ points: 1000, step: null });
    expect(currentValuation({ year: "2025", points: null, steps: [] })).toBeNull();
  });

  it("procent zmiany, miesiąc słownie i miejsce znacznika na granicy miesięcy", () => {
    expect(valuationChangePct({ from: "2025-07-01", points: 4059, previous: 945 })).toBeCloseTo(329.52, 2);
    expect(valuationChangePct({ from: "2025-07-01", points: 25096, previous: null })).toBeNull();
    expect(formatValuationDate("2025-07-01")).toBe("lipca 2025");
    expect(formatValuationDate("2024-10-01")).toBe("października 2024");
    // Punkt miesiąca stoi 1. dnia: zmiana od lipca stoi między czerwcem a lipcem.
    expect(valuationMarkerDate("2025-07-01")).toBe("2025-06-16");
    expect(valuationMarkerDate("2025-01-01")).toBe("2024-12-17");
  });

  it("znaczniki wykresu: zmiany wewnątrz zakresu miesięcy, podpis z procentem albo „nowa wycena”", () => {
    const months = ["2017-01", "2025-12"];
    const brief = (markers: ReturnType<typeof valuationMarkers>) => markers.map(({ date, label, line, triangle }) => ({ date, label, line, triangle }));
    // Bez serii hospitalizacji reakcji nie oceniamy: wszystkie zmiany to same trójkąty na osi, bez linii.
    expect(brief(valuationMarkers({ valuation: { steps: valuationSteps("A66", changes) }, months }))).toEqual([
      { date: "2019-06-16", label: "wycena +3,1%", line: false, triangle: true },
      { date: "2025-06-16", label: "wycena +329,5%", line: false, triangle: true },
    ]);
    expect(brief(valuationMarkers({ valuation: { steps: valuationSteps("A05", changes) }, months }))).toEqual([{ date: "2025-06-16", label: "nowa wycena", line: false, triangle: true }]);
    // Zmiana po ostatnim miesiącu danych albo w pierwszym miesiącu wykresu nie ma znacznika.
    expect(valuationMarkers({ valuation: { steps: valuationSteps("A66", changes) }, months: ["2017-01", "2025-06"] })).toHaveLength(1);
    expect(valuationMarkers({ valuation: { steps: valuationSteps("A66", changes) }, months: ["2025-07", "2025-12"] })).toEqual([]);
    expect(valuationMarkers({ valuation: null, months })).toEqual([]);
  });
});

// Miesiące 2024-01…2025-12 i seria: 100 miesięcznie do VI 2025, potem `after`.
const months24 = ["2024", "2025"].flatMap((year) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`));
const series = (after: number) => months24.map((month) => month >= "2025-07" ? after : 100);

describe("reakcja liczby hospitalizacji na zmianę wyceny", () => {
  it("średnie 6 miesięcy przed, po i rok wcześniej; zmiana = słabsze porównanie o tym samym znaku", () => {
    expect(hospitalizationReaction(series(300), months24, "2025-07-01")).toEqual({ before: 100, after: 300, yearAgo: 100, change: 200 });
    // Wzrost wobec okresu przed, spadek wobec roku wcześniej (sezonowość): bez zmiany.
    const seasonal = months24.map((month) => month >= "2024-07" && month < "2025-01" ? 400 : month >= "2025-07" ? 300 : 100);
    expect(hospitalizationReaction(seasonal, months24, "2025-07-01")!.change).toBe(0);
    // Mniej niż 6 miesięcy po zmianie albo przed nią: bez oceny.
    expect(hospitalizationReaction(series(300), months24, "2025-08-01")).toBeNull();
    expect(hospitalizationReaction(series(300), months24, "2024-04-01")).toBeNull();
  });

  it("znacząca: co najmniej 25% poziomu sprzed zmiany i 30 miesięcznie", () => {
    expect(isSignificantReaction({ before: 100, change: 30 })).toBe(true);
    expect(isSignificantReaction({ before: 100, change: 24 })).toBe(false);
    expect(isSignificantReaction({ before: 1000, change: -200 })).toBe(false);
    expect(isSignificantReaction({ before: 1000, change: -250 })).toBe(true);
    expect(isSignificantReaction({ before: 0, change: 29 })).toBe(false);
    // Bez roku wcześniej (sezonowość): nie oceniamy.
    expect(isSignificantReaction({ before: 1000, change: -400, yearAgo: null })).toBe(false);
    expect(isSignificantReaction({ before: 1000, change: -400, yearAgo: 1100 })).toBe(true);
  });
});

describe("pary grup z przejściem pacjentów", () => {
  const shifts = decodeJgpShifts({
    fields: ["od", "wzrost", "spadek", "przeniesione", "szpitale", "warunki"],
    rows: [["2025-07-01", "A66", "P23", 5080, 29, []], ["2023-10-01", "C12", "C14", 10971, 118, []], ["2022-10-01", "N24", "N25", 24489, 203, ["N24", "N25"]]],
  });
  const names = new Map([["A66", "PADACZKA - DIAGNOSTYKA I LECZENIE"], ["P23", "PADACZKA"]]);

  it("para widziana z karty każdej z dwóch grup, ze zmianą wyceny drugiej grupy", () => {
    expect(groupShifts("P23", shifts, names, changes)).toEqual([
      { from: "2025-07-01", direction: "out", partner: "A66", partnerName: "PADACZKA - DIAGNOSTYKA I LECZENIE", moved: 5080, hospitals: 29, partnerStep: { previous: 945, points: 4059 }, redefined: [] },
    ]);
    expect(groupShifts("A66", shifts, names, changes)[0]).toMatchObject({ direction: "in", partner: "P23", partnerName: "PADACZKA", partnerStep: null });
    expect(groupShifts("C14", shifts, names)[0]).toMatchObject({ partner: "C12", partnerName: "C12" });
    expect(groupShifts("E10", shifts, names)).toEqual([]);
    // Plik bez kolumny warunków (stary format): brak zmian warunków.
    expect(groupShifts("A66", decodeJgpShifts({ fields: ["od", "wzrost", "spadek", "przeniesione", "szpitale"], rows: [["2025-07-01", "A66", "P23", 5080, 29]] }), names)[0].redefined).toEqual([]);
  });

  it("nowa grupa: sam trójkąt, także z wyraźnym wzrostem i z parą; zmiana bez roku wcześniej: bez linii", () => {
    const fresh = [{ from: "2025-07-01", points: 4059, previous: null }];
    const [marker] = valuationMarkers({ valuation: { steps: fresh }, months: months24, national: { hospitalizations: months24.map((month) => month >= "2025-07" ? 300 : 0) }, shifts: groupShifts("A66", shifts, names) });
    expect(marker).toMatchObject({ label: "nowa wycena", line: false, triangle: true });
    expect(marker.details.at(-1)).toMatch(/^W 29 szpitalach/);
    const seasonal = valuationMarkers({ valuation: { steps: [{ from: "2024-07-01", points: 900, previous: 800 }] }, months: months24, national: { hospitalizations: months24.map((month) => month < "2024-07" ? 1000 : 400) } })[0];
    expect(seasonal.line).toBe(false);
    expect(seasonal.details[1]).toBe("Hospitalizacje: 1000 → 400 miesięcznie (średnia 6 miesięcy przed i po). Bez danych sprzed roku reakcji nie oceniamy (grupa może być sezonowa).");
  });

  it("para ze zmianą warunków grup w katalogu: dymek podaje ten fakt", () => {
    const months = ["2022", "2023"].flatMap((year) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`));
    const [marker] = valuationMarkers({ valuation: { points: 2235, steps: [] }, months, shifts: groupShifts("N25", shifts, names) });
    expect(marker.details.at(-1)).toMatch(/^W 203 szpitalach w tym samym czasie wzrosła grupa N24 N24: .* Od tego miesiąca katalog JGP zmienił warunki kwalifikacji grup N24 i N25\.$/);
    expect(groupShifts("A66", shifts, names)[0].redefined).toEqual([]);
  });

  it("każda zmiana ma trójkąt, zmiana z parą albo z wyraźną reakcją także linię; przejście bez zmiany wyceny ma linię bez trójkąta", () => {
    const national = { hospitalizations: series(300) };
    const a66 = valuationMarkers({ valuation: { steps: valuationSteps("A66", changes) }, months: months24, national, shifts: groupShifts("A66", shifts, names, changes) });
    expect(a66).toHaveLength(1);
    expect(a66[0]).toMatchObject({ date: "2025-06-16", label: "wycena +329,5%", line: true, triangle: true, title: "Zmiana wyceny od lipca 2025" });
    expect(a66[0].details).toEqual([
      "945 → 4059 pkt (+329,5%)",
      "Hospitalizacje: 100 → 300 miesięcznie (średnia 6 miesięcy przed i po), rok wcześniej 100.",
      "W 29 szpitalach w tym samym czasie spadła grupa P23 PADACZKA: ok. 5080 hospitalizacji w 6 miesiącach.",
    ]);
    // Ta sama zmiana bez pary i bez reakcji: sam trójkąt.
    expect(valuationMarkers({ valuation: { steps: valuationSteps("A66", changes) }, months: months24, national: { hospitalizations: series(105) } })[0].line).toBe(false);
    // Wyraźna reakcja bez pary: linia.
    expect(valuationMarkers({ valuation: { steps: valuationSteps("A66", changes) }, months: months24, national })[0].line).toBe(true);
    const p23 = valuationMarkers({ valuation: { points: 3476, steps: [] }, months: months24, national: { hospitalizations: series(30) }, shifts: groupShifts("P23", shifts, names, changes) });
    expect(p23).toEqual([{
      date: "2025-06-16", label: "przejście do A66", line: true, triangle: false, title: "Przejście pacjentów między grupami od lipca 2025",
      details: [
        "Wycena tej grupy bez zmiany: 3476 pkt.",
        "Hospitalizacje: 100 → 30 miesięcznie (średnia 6 miesięcy przed i po), rok wcześniej 100.",
        "W 29 szpitalach w tym samym czasie wzrosła grupa A66 PADACZKA - DIAGNOSTYKA I LECZENIE: ok. 5080 hospitalizacji w 6 miesiącach. Wycena A66: 945 → 4059 pkt.",
      ],
    }]);
  });

  it("zmiana sprzed X 2017 ma dopisek o starej skali punktów", () => {
    const old = valuationMarkers({ valuation: { steps: [{ from: "2017-07-01", points: 900, previous: 859 }] }, months: ["2017-01", "2017-12"] });
    expect(old[0].details[0]).toBe("859 → 900 pkt (+4,8%) (punkty w skali sprzed X 2017)");
  });
});

describe("wycena w latach", () => {
  const steps = [
    { from: "2017-07-01", points: 900, previous: 859 },
    { from: "2019-07-01", points: 945, previous: 917 },
    { from: "2025-07-01", points: 4059, previous: 945 },
  ];

  it("stawka w dniu: sprzed późniejszej zmiany, bez stawek w starej skali", () => {
    expect(valuationAt({ points: 945, steps }, "2018-06-30")).toBe(917);
    expect(valuationAt({ points: 945, steps }, "2025-06-30")).toBe(945);
    expect(valuationAt({ points: 945, steps }, "2025-12-31")).toBe(4059);
    expect(valuationAt({ points: null, steps: [{ from: "2025-07-01", points: 25096, previous: null }] }, "2024-12-31")).toBeNull();
    expect(valuationAt({ points: 3476, steps: [] }, "2020-12-31")).toBe(3476);
  });

  it("rok: stawka na koniec roku, na początek roku i zmiany w ciągu roku", () => {
    expect(valuationForYear({ points: 945, steps, oldScale: 16.5 }, "2025")).toEqual({ points: 4059, start: 945, steps: [steps[2]], oldScale: null });
    expect(valuationForYear({ points: 945, steps }, "2020")).toEqual({ points: 945, start: 945, steps: [], oldScale: null });
    // 2017: zmiana z lipca jest w starej skali, więc rok nie ma zmiany w ciągu roku; stawka sprzed X 2017 w starej skali osobno.
    expect(valuationForYear({ points: 945, steps, oldScale: 16.5 }, "2017")).toEqual({ points: 917, start: 917, steps: [], oldScale: 16.5 });
    expect(valuationForYear({ points: 945, steps }, "2017")!.oldScale).toBeNull();
    expect(valuationForYear({ points: null, steps: [{ from: "2025-07-01", points: 25096, previous: null }] }, "2024")).toBeNull();
  });
});

describe("grupa w katalogu", () => {
  it("miesiące spoza okresów katalogu; grupa bez okresów była cały czas", () => {
    const months = ["2022-08", "2022-09", "2022-10", "2023-10", "2023-11"];
    expect(catalogGaps([["2022-10", null]], months)).toEqual([true, true, false, false, false]);
    expect(catalogGaps([["2022-09", "2022-10"], ["2023-11", null]], months)).toEqual([true, false, false, true, false]);
    expect(catalogGaps(undefined, months)).toEqual([false, false, false, false, false]);
  });

  it("okresy i stara skala z pliku; plik bez nich daje puste słowniki", () => {
    const file: ValuationsFile = { version: 2, year: "2025", source: "t", fields: ["kod_jgp"], rows: [], changes: { fields: ["kod_jgp", "od", "pkt_hospitalizacja", "pkt_przed"], source: "t", rows: [], periods: { L31L: [["2022-10", null]] }, scale: { od: "2017-10-01", przed: { A66: 16 } } } };
    expect(decodeValuationCatalog(file)).toEqual({ periods: { L31L: [["2022-10", null]] }, oldScale: { A66: 16 } });
    expect(decodeValuationCatalog({ ...file, changes: undefined })).toEqual({ periods: {}, oldScale: {} });
  });
});
