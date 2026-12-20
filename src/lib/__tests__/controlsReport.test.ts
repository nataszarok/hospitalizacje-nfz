import { describe, expect, it } from "vitest";
import {
  amountBuckets, byHospitalSize, byKind, checksByYear, controlDotRadius, CONTROL_DOT_RADIUS, controlEntity, controlsByKindGroup, controlsByYear, decodeControlsReport,
  findingShares, formatDay, gradeShares, hospitalMapRows, hospitalRows, KIND_GROUPS, kindGroup, kindGroupSummary, largestControls, topShare,
  uncontrolledByLevel, uncontrolledHospitals, clinicMapRows, pszHospitals, CLINIC_LEVEL,
} from "@/lib/controlsReport";
import { controlsReportFixture, controlsReportOutsideFixture } from "./fixtures/controlsFixture";

const report = decodeControlsReport(controlsReportFixture);
const priced = report.controls.filter((c) => !c.oldLayout);

describe("raport kontroli NFZ", () => {
  it("dekoduje krotki: rok z daty zakończenia, maska nieprawidłowości, szpital sieci, stary układ", () => {
    expect(report.years).toEqual(["2022", "2024", "2025", "2026"]);
    expect(report.lastEnd).toBe("2026-03-27");
    const k3 = report.controls.find((c) => c.id === "K3")!;
    expect(k3.findings).toEqual([0, 1]);
    expect(k3.hospital).toMatchObject({ key: "02|222", level: "I stopnia", card: false });
    expect(report.controls.find((c) => c.id === "S1")).toMatchObject({ oldLayout: true, amount: null, grade: null });
    expect(() => decodeControlsReport({ ...controlsReportFixture, version: 2 as 3 })).toThrow();
  });

  it("kontrole w latach: liczba według przedmiotu, kwoty bez starego układu", () => {
    const years = controlsByYear(report);
    const y2024 = years.find((y) => y.year === "2024")!;
    expect(y2024.counts).toEqual([2, 1, 0]);
    expect(y2024.amount).toBe(301_000);
    const y2022 = years.find((y) => y.year === "2022")!;
    expect(y2022).toMatchObject({ count: 1, oldLayout: 1, amount: 0, graded: 0 });
  });

  it("oceny: udział wśród kontroli z oceną, bez pustych ocen", () => {
    const grades = gradeShares(priced, report.grades);
    expect(grades.map((g) => g.label)).toEqual(["negatywna", "pozytywna z nieprawidłowościami", "pozytywna"]);
    expect(grades[0].share).toBeCloseTo(3 / 5);
  });

  it("przedziały kwot: 0 zł osobno, granice włącznie z górą", () => {
    const buckets = amountBuckets(priced);
    expect(buckets.map((b) => b.count)).toEqual([1, 1, 1, 1, 1]);
    expect(buckets[4].amountShare).toBeCloseTo(7_000_000 / 7_351_000);
    expect(topShare(priced, 1)).toBeCloseTo(7_000_000 / 7_351_000);
  });

  it("rodzaje świadczeń od największej kwoty; nieprawidłowości liczą kontrole z listą", () => {
    expect(byKind(report, priced)[0]).toMatchObject({ label: "leczenie szpitalne", count: 3, amount: 7_301_000 });
    const findings = findingShares(report, priced);
    expect(findings.count).toBe(4);
    expect(findings.kinds[0]).toMatchObject({ label: "rozliczanie świadczeń", count: 3 });
  });

  it("szpitale sieci: suma skutków, oceny negatywne, ostatnia kontrola; największe kontrole", () => {
    const rows = hospitalRows(report.controls);
    expect(rows.map((r) => r.hospital.key)).toEqual(["16|6691044410", "02|222"]);
    expect(rows[0]).toMatchObject({ count: 2, negative: 2, amount: 7_300_000, last: "2026-03-27" });
    expect(largestControls(priced, 2).map((c) => c.id)).toEqual(["K1", "K2"]);
    expect(formatDay("2026-03-27")).toBe("27.03.2026");
    expect(formatDay(null)).toBe("—");
  });

  it("przedziały kwot: kontrole przedziału od najwyższej kwoty, przy równej od najnowszej", () => {
    const list = amountBuckets([...priced, { ...priced[0], id: "K9", amount: 9_000_000, end: "2020-01-01" }]);
    expect(list[4].controls.map((c) => c.id)).toEqual(["K9", "K1"]);
    const zero = amountBuckets([...priced, { ...priced[3], id: "R9", end: "2025-12-01" }])[0];
    expect(zero.controls.map((c) => c.id)).toEqual(["R9", "R1"]);
    expect(controlEntity(priced[3])).toBe("osoba wystawiająca recepty");
  });

  it("grupy rodzaju: każdy rodzaj w jednej grupie, nieznany → pozostałe świadczenia", () => {
    expect(KIND_GROUPS[kindGroup("leczenie szpitalne")].key).toBe("szpital");
    expect(KIND_GROUPS[kindGroup("apteki")].key).toBe("apteki");
    expect(KIND_GROUPS[kindGroup("rehabilitacja")].key).toBe("inne");
    const perKind = controlsByKindGroup(report);
    const y2024 = perKind.find((y) => y.year === "2024")!;
    expect(y2024.count).toBe(3);
    expect(y2024.counts[kindGroup("leczenie szpitalne")]).toBe(2);
    expect(y2024.counts[kindGroup("recepty")]).toBe(1);
    expect(perKind.reduce((a, y) => a + y.count, 0)).toBe(report.controls.length);
  });

  it("opis jednej grupy: ostatni pełny rok, szczyt, udziały, zmiana od pierwszego roku", () => {
    const perKind = controlsByKindGroup(report);
    const hospital = kindGroupSummary(perKind, kindGroup("leczenie szpitalne"), "2025");
    expect(hospital.last).toMatchObject({ year: "2025", count: 0 });
    expect(hospital.peak).toMatchObject({ year: "2024", count: 2 });
    expect(hospital.first?.year).toBe("2024");
    expect(hospital.change).toBe(-1);
    expect(hospital.share).toBeCloseTo(3 / 6);
    const recipes = kindGroupSummary(perKind, kindGroup("recepty"), "2025");
    expect(recipes.first?.year).toBe("2022");
    // Pierwszy rok rejestru niepełny (od lutego): zmiana od następnego roku.
    expect(report.firstEnd).toBe("2022-02-01");
    expect(report.firstFullYear).toBe("2023");
    expect(kindGroupSummary(perKind, kindGroup("recepty"), "2025", "2023").first?.year).toBe("2024");
    expect(recipes.lastShare).toBe(0);
  });

  it("szpitale bez kontroli: lista, poziomy sieci i mapa z zerami", () => {
    expect(report.hospitals).toHaveLength(3);
    expect(uncontrolledHospitals(report).map((h) => h.key)).toEqual(["02|333"]);
    expect(uncontrolledByLevel(report)).toEqual([
      expect.objectContaining({ level: "III stopnia", total: 1, share: 0 }),
      expect.objectContaining({ level: "I stopnia", total: 2, share: 0.5 }),
    ]);
    const map = hospitalMapRows(report);
    expect(map.find((r) => r.hospital.key === "02|333")).toMatchObject({ count: 0, amount: 0, last: null });
    expect(map.find((r) => r.hospital.key === "16|6691044410")).toMatchObject({ count: 2, amount: 7_300_000 });
  });

  it("promień kropki: minimum przy zerze, maksimum przy największej wartości, pierwiastek pomiędzy", () => {
    expect(controlDotRadius(0, 100)).toBe(CONTROL_DOT_RADIUS.min);
    expect(controlDotRadius(100, 100)).toBe(CONTROL_DOT_RADIUS.max);
    expect(controlDotRadius(25, 100)).toBeCloseTo(CONTROL_DOT_RADIUS.min + (CONTROL_DOT_RADIUS.max - CONTROL_DOT_RADIUS.min) / 2);
    // Mniejsze kropki w widoku liczby kontroli: własny największy promień.
    expect(controlDotRadius(100, 100, 12)).toBe(12);
  });

  it("hospitalizacje szpitali: dekodowanie i kolejność kontroli od największego szpitala", () => {
    expect(report.hospYear).toBe("2025");
    expect(report.hospitals.map((h) => h.hosp)).toEqual([30_000, 5_000, 12_000]);
    const sorted = [...priced].sort(byHospitalSize).map((c) => c.id);
    // Szpital A (30 tys.) od najwyższej kwoty, potem szpital B; podmioty bez szpitala na końcu, od najwyższej kwoty.
    expect(sorted).toEqual(["K1", "K2", "K3", "A1", "R1"]);
  });

  it("skutki a sprawdzane świadczenia: tylko pełne szacunki, skutki nie wyższe niż szacunek", () => {
    const k1 = report.controls.find((c) => c.id === "K1")!;
    expect(k1.check).toEqual({ basis: 0, value: 25_000_000, hospitalizations: 1_200, from: "2023", to: "2024", partial: false });
    expect(report.controls.find((c) => c.id === "A1")!.check).toBeNull();
    const jgp = checksByYear(report, 0);
    expect(jgp).toMatchObject({ count: 1, value: 25_000_000, amount: 7_000_000, partial: 0, over: 1 });
    expect(jgp.share).toBeCloseTo(0.28);
    expect(jgp.years.find((y) => y.year === "2026")).toMatchObject({ count: 1, share: 0.28 });
    expect(jgp.years.find((y) => y.year === "2024")).toMatchObject({ count: 0, share: null });
    expect(checksByYear(report, 1)).toMatchObject({ count: 0, partial: 1, over: 0, share: null });
  });

  describe("szpitale spoza sieci PSZ i poradnie AOS", () => {
    const outside = decodeControlsReport(controlsReportOutsideFixture);

    it("szpital spoza sieci: w tabeli i na mapie, ale nie w liczbie szpitali sieci bez kontroli ani w poziomach sieci", () => {
      const d = outside.hospitals.find((h) => h.key === "11|444")!;
      expect(d).toMatchObject({ psz: false, level: "poza siecią PSZ", hosp: 3_846 });
      expect(outside.hospitals.filter((h) => h.psz).map((h) => h.key)).toEqual(["16|6691044410", "02|222", "02|333"]);
      expect(pszHospitals(outside)).toHaveLength(3);
      expect(hospitalRows(outside.controls)[0]).toMatchObject({ hospital: { key: "11|444" }, amount: 13_000_000 });
      expect(uncontrolledHospitals(outside).map((h) => h.key)).toEqual(["02|333"]);
      expect(uncontrolledByLevel(outside).map((l) => l.level)).toEqual(["III stopnia", "I stopnia"]);
      expect(hospitalMapRows(outside).map((r) => r.hospital.key)).toContain("11|444");
    });

    it("poradnie: tylko kontrole AOS podmiotów spoza szpitali, po nazwie i mieście, miasto wielkimi literami", () => {
      const clinics = clinicMapRows(outside);
      expect(clinics).toHaveLength(1);
      expect(clinics[0]).toMatchObject({
        clinic: true, count: 2, negative: 1, amount: 5_000, last: "2024-02-01",
        hospital: { key: "aos:Poradnia P|MIASTKO", city: "MIASTKO", level: CLINIC_LEVEL, card: false, psz: false },
      });
      expect(outside.places).toEqual([["MIASTKO", 284.7, 135.7]]);
      expect(clinicMapRows(report)).toEqual([]);
      expect(report.places).toEqual([]);
    });
  });
});
