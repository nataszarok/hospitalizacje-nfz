import { describe, expect, it } from "vitest";
import {
  bandIndex, bandLabel, cumulativeShares, decodeWardBase, decodeWardTable, evaluateRow, farthestUnits, laeaToLatLon, latLonToLaea,
  maxFacilityValue, nearestTable, questionMatches, questionOptions, shareWithin, summarizeTravel, wardInText, wardOptions,
  type WardBaseFile, type WardQuestion, type WardQuestionsFile, type WardTableFile,
} from "@/lib/wardMap";
import { buildWardHomeStats } from "@/lib/wardHomeStats";

// Trzy komórki 1 km w jednej gminie (powiat 0) i druga gmina z jedną komórką 500 m (powiat 1); dwa adresy.
function cellBytes(cells: [e: number, n: number, size: number, gmina: number, pop: number][]): string {
  const buf = Buffer.alloc(cells.length * 11);
  cells.forEach(([e, n, s, g, p], i) => { buf.writeUInt16LE(e, i * 11); buf.writeUInt16LE(n, i * 11 + 2); buf.writeUInt8(s, i * 11 + 4); buf.writeUInt16LE(g, i * 11 + 5); buf.writeUInt32LE(p, i * 11 + 7); });
  return buf.toString("base64");
}
// Środek Polski w EPSG:3035: ok. 5 000 000 E, 3 300 000 N → komórka 1 km: e = 2500, n = 1650.
const BASE: WardBaseFile = {
  version: 1, source: "test", nCells: 4,
  cells: cellBytes([[2500, 1650, 2, 0, 1000], [2501, 1650, 2, 0, 3000], [2502, 1650, 2, 0, 0], [5010, 3300, 1, 1, 500]]),
  gminy: [
    ["1465011", "Warszawa", 0, 4000, [1000, 1000, 0, 0, 1000, 1000, 0, 0], [[[190000, 520000, 10, 0, 0, 10]]]],
    ["1418022", "Łomianki", 1, 500, [0, 0, 250, 0, 0, 0, 250, 0], [[[190000, 520000, 10, 0, 0, 10]]]],
  ],
  powiaty: [["1465", "Warszawa", [[[190000, 520000, 10, 0, 0, 10]]]], ["1418", "warszawski zachodni", [[[190000, 520000, 10, 0, 0, 10]]]]],
  country: [[[190000, 520000, 10, 0, 0, 10]]],
  regions: [[[[190000, 520000, 10, 0, 0, 10]]]],
  places: [[21.0, 52.2, "Szpitalna 1, Warszawa", "SZPITAL A"], [20.9, 52.3, "Leśna 2, Łomianki", "SZPITAL B"]],
};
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
const QUESTION: WardQuestion = {
  label: "Gdzie jest ortopedia", ward: "ortopedia", wardLabel: "Ortopedia", rel: "na", tJ: ["H14"], profile: [10, 0, 0, 0, 10, 0, 0, 0],
  // Szpital A ma oddział (wszystkie 120 hosp.), szpital B nie ma oddziału i rozlicza 8 typowych świadczeń.
  rows: [[0, 100, 0, 120, [["4580", 120]], 0], [1, 0, 8, 0, [["4500", 8]], 0]],
};
const PROVIDERS: [string, string, string, string][] = [["SZPITAL A", "WARSZAWA", "07", "07|1"], ["SZPITAL B", "ŁOMIANKI", "07", "07|2"]];
const TABLE: WardTableFile = {
  version: 1, K: 2, places: [0, 1], sites: [[0, 0, 1, 0, 30], [1, 1, 1, 0, 0]],
  near: nearBytes([[[0, 12, 20, 9]], [[0, 25, 40, 20]], [[0, 50, 70, 45]], []], 2),
  nearOff: nearBytes([[[1, 30, 40, 25]], [[1, 8, 10, 6]], [[1, 60, 80, 50]], []], 2),
};

describe("mapa oddziałów: dekodowanie", () => {
  const base = decodeWardBase(BASE);
  it("kontur lądu i województwa w Mercatorze (tło kraju i białe granice jak mapa katalogu)", () => {
    expect(base.land).toHaveLength(1);
    expect(base.land[0]).toHaveLength(3);
    expect(base.regions).toHaveLength(1);
    expect(base.regions[0][0]).toHaveLength(3);
  });
  it("czyta komórki, ludność i pola 500 m komórek 1 km", () => {
    expect(base.n).toBe(4);
    expect(Array.from(base.population)).toEqual([1000, 3000, 0, 500]);
    expect(base.lookup.size).toBe(3 * 4 + 1);
    expect(base.lookup.get(5000 * 100000 + 3300)).toBe(0);
    expect(base.lookup.get(5001 * 100000 + 3301)).toBe(0);
    expect(base.lookup.get(5010 * 100000 + 3300)).toBe(3);
  });
  it("odwrotność rzutu LAEA wraca do punktu (do ok. 10 m)", () => {
    const [E, N] = latLonToLaea(52.23, 21.01);
    const [lat, lon] = laeaToLatLon(E, N);
    expect(lat).toBeCloseTo(52.23, 4);
    expect(lon).toBeCloseTo(21.01, 4);
  });
  it("powiat miasta na prawach powiatu ma etykietę „m.”", () => {
    expect(base.powiaty.map((p) => p.city)).toEqual([true, false]);
  });
  it("wskaźnik pacjentów gminy: profil pytania × struktura płci i wieku", () => {
    const table = decodeWardTable(TABLE, QUESTION, base);
    // Grupy 0 i 4 mają w kraju po 1000 osób i po 10 hosp. → 1% na osobę tych grup; Warszawa: 2000 z 4000 osób w tych grupach.
    expect(table.gminaRate[0]).toBeCloseTo(0.005);
    expect(table.gminaRate[1]).toBe(0);
    expect(table.byRow).toEqual([[0], [1]]);
  });
});

describe("mapa oddziałów: placówki pytania", () => {
  it("pytanie o oddział: na oddziale — wszystkie hosp. oddziału; wszystkie — także szpitale bez oddziału", () => {
    expect(evaluateRow(QUESTION, QUESTION.rows[0], "na")).toEqual({ value: 120, group: "on" });
    expect(evaluateRow(QUESTION, QUESTION.rows[1], "na")).toEqual({ value: 0, group: "on" });
    expect(evaluateRow(QUESTION, QUESTION.rows[0], "all")).toEqual({ value: 120, group: "on" });
    expect(evaluateRow(QUESTION, QUESTION.rows[1], "all")).toEqual({ value: 8, group: "out" });
  });
  it("wariant dla dzieci: oddział dla dorosłych jaśniejszy niż oddział dla dzieci", () => {
    const kids = { ...QUESTION, kidsWard: ["4581"] };
    expect(evaluateRow(kids, [0, 0, 0, 30, [], 2], "na").group).toBe("on");
    expect(evaluateRow(kids, [0, 0, 0, 30, [], 0], "na").group).toBe("mid");
  });
  it("pytanie o świadczenia: na oddziale albo na dowolnym oddziale; tylko poza oddziałem w szpitalu z oddziałem = „mid”", () => {
    const jgp = { ...QUESTION, jLabel: "Kręgosłup", tJ: undefined };
    expect(evaluateRow(jgp, [0, 5, 3, 40, [], 0], "na")).toEqual({ value: 5, group: "on" });
    expect(evaluateRow(jgp, [0, 5, 3, 40, [], 0], "all")).toEqual({ value: 8, group: "on" });
    expect(evaluateRow(jgp, [0, 0, 3, 40, [], 0], "all")).toEqual({ value: 3, group: "mid" });
    expect(evaluateRow(jgp, [0, 0, 3, 0, [], 0], "all")).toEqual({ value: 3, group: "out" });
  });
  it("bez progu: każda placówka z co najmniej 1 hospitalizacją, od największej", () => {
    const table = decodeWardTable(TABLE, QUESTION, decodeWardBase(BASE));
    expect(questionMatches(QUESTION, table, PROVIDERS, "na").map((m) => m.provider[0])).toEqual(["SZPITAL A"]);
    expect(questionMatches(QUESTION, table, PROVIDERS, "all").map((m) => [m.provider[0], m.value])).toEqual([["SZPITAL A", 120], ["SZPITAL B", 8]]);
    expect(questionMatches(QUESTION, table, PROVIDERS, "all", 9).map((m) => m.provider[0])).toEqual(["SZPITAL A"]);
    expect(maxFacilityValue(QUESTION, "all")).toBe(120);
  });
});

describe("mapa oddziałów: dojazd", () => {
  const base = decodeWardBase(BASE);
  const table = decodeWardTable(TABLE, QUESTION, base);
  const nearest = (rel: "na" | "all") => nearestTable(base, table, questionMatches(QUESTION, table, PROVIDERS, rel), rel);
  it("na oddziale: lista szpitali z oddziałem; wszędzie: krótszy czas z dwóch list", () => {
    const na = nearest("na"), all = nearest("all");
    expect([na[1], na[5], na[9]]).toEqual([12, 25, 50]);
    expect([all[1], all[5], all[9]]).toEqual([12, 8, 50]);
    expect(all[4]).toBe(1);  // komórka 1: adres lokalny 1 (szpital B)
  });
  it("komórka bez adresu na liście: linia prosta × 1,3", () => {
    const na = nearest("na");
    expect(na[12]).toBe(0);
    expect(na[13]).toBeGreaterThan(0);
    expect(na[13]).toBeLessThanOrEqual(255);
  });
  it("sumy: średnia ważona ludnością, odsetek dalej niż próg, rozkład z przedziałem „ponad 90”", () => {
    const na = nearest("na");
    const s = summarizeTravel(base, table, na, { metric: "min", traffic: "free", who: "all" });
    const last = na[13];
    expect(s.total).toBe(4500);
    expect(s.mean).toBeCloseTo((1000 * 12 + 3000 * 25 + 500 * last) / 4500);
    expect(s.far).toBe(last > 45 ? 500 : 0);
    expect(s.bands.reduce((a, b) => a + b, 0)).toBe(4500);
    const peak = summarizeTravel(base, table, na, { metric: "min", traffic: "peak", who: "all" });
    expect(peak.mean).toBeGreaterThan(s.mean);
    const patients = summarizeTravel(base, table, na, { metric: "min", traffic: "free", who: "pat" });
    expect(patients.total).toBeCloseTo(4000 * 0.005);
  });
  it("rozkład skumulowany kończy się na 100%, próg nieparzysty liniowo", () => {
    const cum = cumulativeShares([1, 1, 0, 0, ...new Array(42).fill(0)]);
    expect(cum[0]).toBe(0);
    expect(cum[1]).toBe(50);
    expect(cum[2]).toBe(100);
    expect(shareWithin(cum, 3)).toBe(75);
    const over90 = new Array(46).fill(0); over90[0] = 1; over90[45] = 1;
    expect(cumulativeShares(over90)[45]).toBe(50);
  });
  it("ranking: powiaty z najdłuższym średnim dojazdem", () => {
    const s = summarizeTravel(base, table, nearest("na"), { metric: "min", traffic: "free", who: "all" });
    const rows = farthestUnits(base, s, "pw", { 14: "mazowieckie" });
    expect(rows.map((r) => r.name).sort()).toEqual(["m. Warszawa", "pow. warszawski zachodni"]);
    expect(rows[0].mean).toBeGreaterThanOrEqual(rows[1].mean);
    expect(rows.find((r) => r.name === "m. Warszawa")?.context).toBe("mazowieckie");
  });
});

describe("mapa oddziałów: skala i panel", () => {
  it("stopnie skali i etykiety", () => {
    expect(bandIndex(10, "min")).toBe(0);
    expect(bandIndex(46, "min")).toBe(4);
    expect([0, 1, 4].map((k) => bandLabel(k, "min"))).toEqual(["≤ 10 min", "10–20 min", "> 45 min"]);
    expect(bandLabel(4, "km")).toBe("> 50 km");
  });
  it("drugie pole: cały oddział, warianty, świadczenia", () => {
    const qs: Record<string, WardQuestion> = {
      ozw: { ...QUESTION, ward: "kardiologia", wardLabel: "Kardiologia", jLabel: "Zawał" },
      kardiologia: { ...QUESTION, ward: "kardiologia", wardLabel: "Kardiologia" },
      kardiologia_dzieci: { ...QUESTION, ward: "kardiologia", wardLabel: "Kardiologia", variant: "Dla dzieci (0–17)", variantSlug: "dzieci" },
      urologia: { ...QUESTION, ward: "urologia", wardLabel: "Urologia" },
    };
    expect(questionOptions(qs, "kardiologia").map((o) => o.value)).toEqual(["kardiologia", "kardiologia_dzieci", "ozw"]);
    expect(wardOptions(qs).map((o) => o.label)).toEqual(["Kardiologia", "Urologia"]);
    expect(wardInText(qs.kardiologia_dzieci)).toBe("kardiologia dla dzieci");
  });
});


describe("mapa oddziałów: liczby na stronę główną", () => {
  const base = decodeWardBase(BASE);
  // Kardiologia: każda komórka 60 min do szpitala A (wszyscy pacjenci ponad 45 min).
  const FAR_TABLE: WardTableFile = { ...TABLE, near: nearBytes([[[0, 60, 60, 50]], [[0, 60, 60, 50]], [[0, 60, 60, 50]], [[0, 60, 60, 50]]], 2) };
  const questions = { ortopedia: QUESTION, kardiologia: { ...QUESTION, label: "Gdzie jest kardiologia", ward: "kardiologia", wardLabel: "Kardiologia" } };
  const files = { version: 1, year: 2025, providers: PROVIDERS, wardNames: {}, questions } as WardQuestionsFile;
  it("oddział: cały oddział z domyślnym „Gdzie rozliczone”, czas bez korków; najpierw najwięcej pacjentów z daleka", async () => {
    const read: string[] = [];
    const stats = await buildWardHomeStats(base, files, async (question) => { read.push(question); return question === "kardiologia" ? FAR_TABLE : TABLE; });
    expect(read.sort()).toEqual(["kardiologia", "ortopedia"]);
    expect(stats.farLimit).toBe(45);
    expect(stats.wards.map((ward) => [ward.ward, ward.label, ward.href, ward.facilities])).toEqual([
      ["kardiologia", "Kardiologia", "/szpitale/mapa", 1],
      ["ortopedia", "Ortopedia", "/szpitale/mapa?oddzial=ortopedia", 1],
    ]);
    expect(stats.wards[0].farShare).toBeCloseTo(100);
    expect(stats.wards[0].mean).toBeCloseTo(60);
    expect(stats.wards[1].farShare).toBeLessThan(100);
  });
});
