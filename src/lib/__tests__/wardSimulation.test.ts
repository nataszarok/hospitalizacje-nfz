import { describe, expect, it } from "vitest";
import { decodeWardBase, decodeWardTable, nearestTable, questionMatches, type WardBaseFile, type WardQuestion, type WardTableFile } from "@/lib/wardMap";
import { closedSites, closes, closureImpact, expectedComparison, parseClosure, patientGroup, type WardClosure } from "@/lib/wardSimulation";

// Trzy komórki 1 km po 1000 kobiet 18–44 w jednej gminie; dwa adresy: 0 (szpitale A i C pod jednym adresem) i 1 (szpital B).
function cellBytes(cells: [e: number, n: number, size: number, gmina: number, pop: number][]): string {
  const buf = Buffer.alloc(cells.length * 11);
  cells.forEach(([e, n, s, g, p], i) => { buf.writeUInt16LE(e, i * 11); buf.writeUInt16LE(n, i * 11 + 2); buf.writeUInt8(s, i * 11 + 4); buf.writeUInt16LE(g, i * 11 + 5); buf.writeUInt32LE(p, i * 11 + 7); });
  return buf.toString("base64");
}
function nearBytes(rows: [place: number, min: number, peak: number, km: number][][], K: number): string {
  const buf = Buffer.alloc(rows.length * K * 5);
  rows.forEach((list, i) => {
    for (let k = 0; k < K; k++) {
      const [place, min, peak, km] = list[k] ?? [0, 255, 255, 255];
      const o = (i * K + k) * 5; buf.writeUInt16LE(place, o); buf.writeUInt8(min, o + 2); buf.writeUInt8(peak, o + 3); buf.writeUInt8(km, o + 4);
    }
  });
  return buf.toString("base64");
}
const ring = [[[190000, 520000, 10, 0, 0, 10]]];
const BASE: WardBaseFile = {
  version: 1, source: "test", nCells: 3,
  cells: cellBytes([[2500, 1650, 2, 0, 1000], [2501, 1650, 2, 0, 1000], [2502, 1650, 2, 0, 1000]]),
  gminy: [["0601011", "Krasnystaw", 0, 3000, [0, 0, 0, 0, 0, 3000, 0, 0], ring]],
  powiaty: [["0601", "krasnostawski", ring]], country: ring, regions: [ring],
  places: [[23.2, 50.9, "Sobieskiego 4, Zamość", "SZPITAL A"], [23.17, 50.98, "Mostowa 3, Krasnystaw", "SZPITAL B"]],
};
const PORODY: WardQuestion = {
  label: "Gdzie są porodówki", ward: "porody", wardLabel: "Porody", rel: "na", profile: [0, 0, 0, 0, 0, 100, 0, 0],
  rows: [[0, 0, 0, 100, [], 0], [1, 0, 0, 60, [], 0], [2, 0, 0, 40, [], 0]],
};
const PROVIDERS: [string, string, string, string][] = [["SZPITAL A", "ZAMOŚĆ", "03", "03|1"], ["SZPITAL B", "KRASNYSTAW", "03", "03|2"], ["SZPITAL C", "ZAMOŚĆ", "03", "03|3"]];
const TABLE: WardTableFile = {
  version: 1, K: 2, places: [0, 1], sites: [[0, 0, 1, 0, 20], [1, 1, 1, 0, 10], [2, 0, 1, 0, 20]],
  near: nearBytes([[[0, 10, 15, 8], [1, 30, 35, 25]], [[1, 10, 12, 8], [0, 50, 60, 45]], [[1, 20, 25, 15], [0, 40, 48, 35]]], 2),
};

const base = decodeWardBase(BASE);
const table = decodeWardTable(TABLE, PORODY, base);
const matches = questionMatches(PORODY, table, PROVIDERS, "na");
const c = (provider: string, ward: string | null, place: number | null = null): WardClosure => ({ provider, ward, place });
const impactOf = (closures: WardClosure[]) => closureImpact(base, table, PORODY, matches, "na", closedSites(PORODY, table, PROVIDERS, closures));

describe("symulacja: zamknięcia", () => {
  it("zapis w adresie: szpital, oddział, adres; błędne wartości = null", () => {
    expect(parseClosure("07|123")).toEqual(c("07|123", null));
    expect(parseClosure("07|123:porody")).toEqual(c("07|123", "porody"));
    expect(parseClosure("07|123:porody@308")).toEqual(c("07|123", "porody", 308));
    expect(parseClosure("07|123@5")).toEqual(c("07|123", null, 5));
    expect(parseClosure("07|123@x")).toBeNull();
    expect(parseClosure("07")).toBeNull();
    expect(parseClosure("07|12:a:b")).toBeNull();
    expect(parseClosure("07|12:Zła nazwa")).toBeNull();
  });
  it("zamknięty szpital zamyka placówkę w każdym pytaniu, zamknięty oddział — tylko w pytaniach tego oddziału", () => {
    expect(closes(c("03|2", null), "03|2", PORODY, 1)).toBe(true);
    expect(closes(c("03|2", "kardiologia"), "03|2", PORODY, 1)).toBe(false);
    expect([...closedSites(PORODY, table, PROVIDERS, [c("03|2", "porody"), c("03|3", null)])]).toEqual([1, 2]);
  });
  it("zamknięcie z adresem dotyczy tylko tego adresu placówki", () => {
    expect([...closedSites(PORODY, table, PROVIDERS, [c("03|1", null, 0)])]).toEqual([0]);
    expect([...closedSites(PORODY, table, PROVIDERS, [c("03|1", null, 1)])]).toEqual([]);
  });
  it("najbliższy adres pomija zamknięte placówki", () => {
    const after = nearestTable(base, table, matches, "na", new Set([1]));  // adres szpitala B
    expect([after[1], after[5], after[9]]).toEqual([10, 50, 40]);
  });
});

describe("symulacja: grupa pacjentów", () => {
  it("najmniejszy zestaw grup z ≥ 80% hospitalizacji; obie płcie w tym samym wieku = „osoby”", () => {
    const group = patientGroup({ ward: "neurochirurgia", profile: [5, 41, 40, 40, 5, 5, 40, 40] }, base.gminy);
    expect(group.groups.sort()).toEqual([1, 2, 3, 6, 7]);
    expect(group.label).toBe("osoby 45–64, 65+, mężczyźni 18–44");
    expect(group.pct).toBe(93);
    expect(group.unit).toBe("hospitalizacji");
  });
  it("porody: kobiety 18–44; sześć grup i więcej — wszyscy mieszkańcy", () => {
    const porody = patientGroup(PORODY, base.gminy);
    expect(porody.label).toBe("kobiety 18–44");
    expect(porody.unit).toBe("porodów");
    expect(porody.share[0]).toBe(1);
    const all = patientGroup({ ward: "interna", profile: [1, 1, 1, 1, 1, 1, 1, 1] }, base.gminy);
    expect(all.label).toBe("mieszkańcy");
    expect(all.pct).toBe(100);
  });
});

describe("symulacja: wynik zamknięcia", () => {
  it("zamknięcie szpitala B: dalej mają komórki 1 i 2; pacjenci jadą pod adres 0", () => {
    const r = impactOf([c("03|2", "porody")]);
    expect(r.moved).toBe(60);
    expect(r.closedCities).toEqual(["Krasnystaw"]);  // miejscowość adresu
    expect(r.affected).toBe(2000);
    expect(r.before).toBe(15);
    expect(r.after).toBe(45);
    expect(r.beforePeak).toBeCloseTo(18.5);
    expect(r.afterPeak).toBe(54);
    // Komórka 1: 10 → 50 min (ponad 45); komórka 2: 20 → 40 min. W szczycie obie ponad 45.
    expect(r.newFar).toBe(1000);
    expect(r.newFarPeak).toBe(2000);
    expect(r.expected).toBeCloseTo(2000 / 30);
    expect(expectedComparison(r)).toBe("same");
    expect(r.worst).toMatchObject({ gmina: 0, people: 2000, before: 15, after: 45 });
    expect(r.receivers).toHaveLength(1);
    expect(r.receivers[0]).toMatchObject({ place: 0, city: "Zamość", current: 140, sameAddress: false, beds: 40 });
    expect(r.receivers[0].added).toBeCloseTo(60);
  });
  it("zamknięcie szpitala A: pod tym samym adresem zostaje szpital C — nikt nie ma dalej, C przejmie cały wolumen", () => {
    const r = impactOf([c("03|1", null)]);
    expect(r.moved).toBe(100);
    expect(r.affected).toBe(0);
    expect(r.sameAddress).toBe(100);
    expect(r.worst).toBeNull();
    expect(r.receivers).toEqual([expect.objectContaining({ place: 0, name: "SZPITAL C", current: 40, added: 100, sameAddress: true })]);
  });
  it("zamknięcie poza pytaniem: nic do przeniesienia", () => {
    const r = impactOf([c("03|2", "kardiologia")]);
    expect(r.moved).toBe(0);
    expect(r.affected).toBe(0);
    expect(r.receivers).toEqual([]);
  });
  it("porównanie oczekiwanych z wolumenem oddziału", () => {
    expect(expectedComparison({ expected: 70, moved: 100 })).toBe("more");
    expect(expectedComparison({ expected: 130, moved: 100 })).toBe("less");
    expect(expectedComparison({ expected: 100, moved: 100 })).toBe("same");
  });
});
