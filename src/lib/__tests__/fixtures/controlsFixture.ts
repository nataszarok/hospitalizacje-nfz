import type { ControlsReportFile } from "@/lib/controlsReport";
import type { HospitalControlsFile } from "@/lib/hospitalControls";

/** Raport kontroli: 5 kontroli w nowym układzie (2 szpitale sieci), 1 w starym (bez kwoty i oceny), 1 szpital sieci bez kontroli; 3 kontrole szpitali z szacunkiem sprawdzanej kwoty. */
export const controlsReportFixture: ControlsReportFile = {
  version: 3,
  hospYear: "2025",
  edition: "9",
  columns: ["id", "unit", "start", "end", "name", "city", "subject", "grade", "amount", "kind", "findings", "hospital", "layout"],
  units: ["TWK X", "TWK XVI"],
  subjects: ["świadczenia", "ordynacja", "apteki"],
  grades: ["negatywna", "pozytywna z nieprawidłowościami", "pozytywna", "bez wydania oceny"],
  kinds: ["apteki", "recepty", "leczenie szpitalne", "inne"],
  findingKinds: ["rozliczanie świadczeń", "personel, sprzęt i warunki"],
  levels: ["I stopnia", "III stopnia", "poza siecią PSZ"],
  hospitals: { columns: ["key", "name", "city", "level", "card", "hosp"], rows: [["16|6691044410", "SZPITAL A", "KOSZALIN", 1, 1, 30_000], ["02|222", "Szpital B", "TORUŃ", 0, 0, 5_000], ["02|333", "Szpital C", "TORUŃ", 0, 1, 12_000]] },
  rows: [
    ["K1", 0, "2025-08-04", "2026-03-27", "SZPITAL A", "Koszalin", 0, 0, 7_000_000, 2, 0b01, 0, 0],
    ["K2", 1, "2024-07-11", "2024-09-30", "SZPITAL A", "Koszalin", 0, 0, 300_000, 2, 0b10, 0, 0],
    ["K3", 1, "2024-01-01", "2024-02-01", "Szpital B", "Toruń", 0, 1, 1_000, 2, 0b11, 1, 0],
    ["R1", 0, "2024-03-01", "2024-03-05", null, null, 1, 2, 0, 1, 0, null, 0],
    ["A1", 0, "2025-05-01", "2025-05-10", "Apteka", "Gdańsk", 2, 0, 50_000, 0, 0b01, null, 0],
    ["S1", 0, "2022-01-01", "2022-02-01", null, "Bydgoszcz", 1, null, null, 1, 0, null, 1],
  ],
  // K1: grupy JGP, pełny szacunek; K2: zakres umowy, okres częściowo przed 2019 r.; K3: grupy JGP, skutki wyższe niż szacunek.
  checks: [[0, 0, 25_000_000, 1_200, 2023, 2024, 0], [1, 1, 1_200_000, null, 2018, 2024, 1], [2, 0, 500, 3, 2023, 2023, 0]],
};

/**
 * Raport z szpitalem spoza sieci PSZ (D, z kontrolą) i poradnią specjalistyczną (dwie kontrole AOS w Miastku, miasto spoza
 * słownika miast — punkt w `places`) oraz przychodnią z kontrolą POZ (nie na mapie poradni).
 */
export const controlsReportOutsideFixture: ControlsReportFile = {
  ...controlsReportFixture,
  kinds: [...controlsReportFixture.kinds, "ambulatoryjna opieka specjalistyczna", "podstawowa opieka zdrowotna"],
  hospitals: { ...controlsReportFixture.hospitals, rows: [...controlsReportFixture.hospitals.rows, ["11|444", "SZPITAL D", "MIASTKO", 2, 0, 3_846]] },
  rows: [
    ...controlsReportFixture.rows,
    ["D1", 0, "2026-02-17", "2026-07-28", "Szpital D", "Miastko", 0, 0, 13_000_000, 2, 0b01, 3, 0],
    ["P1", 0, "2023-01-01", "2023-02-01", "Poradnia P", "Miastko", 0, 1, 2_000, 4, 0b01, null, 0],
    ["P2", 0, "2024-01-01", "2024-02-01", "Poradnia P", "Miastko", 0, 0, 3_000, 4, 0b01, null, 0],
    ["Z1", 0, "2024-01-01", "2024-02-01", "Przychodnia Z", "Miastko", 0, 2, 0, 5, 0, null, 0],
  ],
  places: [["MIASTKO", 284.7, 135.7]],
};

/** Zakładka „Kontrole”: kontrola grup JGP (dwa obszary), kontrola personelu (zakres, okres częściowo przed 2019 r.). */
export const hospitalControlsFixture: HospitalControlsFile = {
  version: 1,
  source: "test",
  hospitals: {
    "16|111": {
      nfz: [[2023, 200_000_000, 1], [2024, 240_000_000, 1], [2026, 100_000_000, 0]],
      controls: [
        {
          id: "K2", unit: "TWK XVI", start: "2024-07-11", end: "2024-09-30", grade: "negatywna", subject: "świadczenia",
          topic: "Personel położnictwa", scope: "…", findings: ["Brak personelu"], recommendations: ["Zapewnić personel"], amount: 300_000,
          periods: [["2018-04-01", "2018-04-30"], ["2024-03-01", "2024-03-31"]],
          estimates: [{ basis: "zakres", codes: ["03.4450.060.02"], names: ["położnictwo"], value: 1_200_000, hospitalizations: null,
            years: [[2024, 14_400_000, [3]]], missingYears: [2018], estimated: true }],
        },
        {
          id: "K1", unit: "TWK X", start: "2025-08-04", end: "2026-03-27", grade: "negatywna", subject: "świadczenia",
          topic: "Neurochirurgia", scope: "…", findings: ["Niezasadna hospitalizacja"], recommendations: [], amount: 7_000_000,
          periods: [["2023-01-01", "2023-08-31"], ["2024-08-01", "2024-12-31"]],
          estimates: [
            { basis: "jgp", codes: ["H52"], names: ["H52"], value: 22_000_000, hospitalizations: 800, years: [[2023, 28_000_000, [1, 2, 3, 4, 5, 6, 7, 8]]], missingYears: [], estimated: true },
            { basis: "jgp", codes: ["H55"], names: ["H55"], value: 3_000_000, hospitalizations: 400, years: [[2024, 6_000_000, [8, 9, 10, 11, 12]]], missingYears: [], estimated: true },
          ],
        },
      ],
    },
  },
};
