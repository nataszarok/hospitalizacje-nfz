import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeWardFar, farNearest, nearestTable, needsFar, openPlaceIndex, type WardBase, type WardMatch, type WardTable } from "@/lib/wardMap";

// Dwie komórki w dwóch oczkach siatki 3 km, cztery adresy; lista komórki ma K = 2 najbliższe adresy (0 i 1).
const near = (rows: [number, number, number, number][][]) => {
  const buf = Buffer.alloc(rows.length * 2 * 5);
  rows.flat().forEach(([place, min, peak, km], i) => { buf.writeUInt16LE(place, i * 5); buf.set([min, peak, km], i * 5 + 2); });
  return new Uint8Array(buf);
};
const base = {
  n: 2, centerE: Float64Array.from([4_500_500, 4_503_500]), centerN: Float64Array.from([3_300_500, 3_300_500]),
  places: [0, 1, 2, 3].map((k) => ({ lat: 52, lon: 20, label: `Adres ${k}`, owner: "", E: 4_500_000 + k * 60_000, N: 3_300_000 })),
} as unknown as WardBase;
const table = {
  K: 2, places: [0, 1, 2, 3], sites: [0, 1, 2, 3].map((k) => [k, k, 1, 0, 10]), byPlace: [[0], [1], [2], [3]], byRow: [[0], [1], [2], [3]],
  near: near([[[0, 12, 18, 9], [1, 22, 30, 18]], [[0, 20, 26, 15], [1, 25, 33, 20]]]), nearOff: null,
} as unknown as WardTable;
const matches = [0, 1, 2, 3].map((row) => ({ row, sites: [row], value: 10 })) as unknown as WardMatch[];

/** Wpisy oczek: [adres, min, dodatek w szczycie, km]; plik jak z `write_far` w scripts/build_ward_map.py. */
function farFile(squares: [key: number, entries: [number, number, number, number][]][]): ArrayBuffer {
  const m = squares.reduce((s, [, e]) => s + e.length, 0); const n = squares.length;
  const buf = Buffer.alloc(12 + n * 6 + m * 5); buf.writeUInt32LE(n, 0); buf.writeUInt32LE(m, 4); buf.writeUInt32LE(3000, 8);
  const last = [new Map<number, number>(), new Map<number, number>(), new Map<number, number>()]; let e = 0;
  squares.forEach(([key, entries], k) => {
    buf.writeUInt32LE(key, 12 + k * 4); buf.writeUInt16LE(entries.length, 12 + n * 4 + k * 2); let prev = 0;
    for (const [place, ...values] of entries) {
      buf.writeUInt16LE(place - prev, 12 + n * 6 + e * 2); prev = place;
      values.forEach((v, p) => { buf.writeUInt8((v - (last[p].get(place) ?? 0) + 256) % 256, 12 + n * 6 + m * (2 + p) + e); last[p].set(place, v); });
      e += 1;
    }
  });
  return new Uint8Array(buf).buffer;
}
// Oczko komórki 0 leży 2 min dalej od adresów 0 i 1 niż komórka (korekta −2 min, −1 km).
const SQUARES: Parameters<typeof farFile>[0] = [
  [15001100, [[0, 14, 6, 10], [1, 24, 8, 19], [2, 50, 10, 45], [3, 60, 9, 55]]],
  [15011100, [[0, 20, 6, 15], [1, 25, 8, 20], [2, 24, 4, 21], [3, 40, 12, 38]]],
];
const far = decodeWardFar(farFile(SQUARES), base);

describe("mapa oddziałów: trasy do dalszych oddziałów", () => {
  it("dekoduje oczka, adresy i różnice wobec poprzedniego oczka", () => {
    expect([...far.square]).toEqual([0, 1]);
    expect([...far.place]).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect([...far.minutes]).toEqual([14, 24, 50, 60, 20, 25, 24, 40]);
    expect([...far.km]).toEqual([10, 19, 45, 55, 15, 20, 21, 38]);
  });
  it("odrzuca plik, który nie pasuje do komórek albo ma złą długość", () => {
    expect(() => decodeWardFar(farFile([SQUARES[0]]), base)).toThrow(/komórek/);
    expect(() => decodeWardFar(farFile(SQUARES).slice(0, -1), base)).toThrow(/długość/);
  });
  it("siatka jest potrzebna dopiero po zamknięciu wszystkich adresów z listy komórki", () => {
    expect(needsFar(table, matches, "na", new Set())).toBe(false);
    expect(needsFar(table, matches, "na", new Set([0]))).toBe(false);
    expect(needsFar(table, matches, "na", new Set([0, 1]))).toBe(true);
  });
  it("czas z siatki ma korektę komórki; adres spoza listy nie jest bliżej niż ostatni na liście", () => {
    const open = openPlaceIndex(table.places, base.places.length, (lp) => lp >= 2);
    expect(farNearest(far, table, table.near, 0, open, 2)).toEqual([{ place: 2, min: 48, peak: 58, km: 44 }, { place: 3, min: 58, peak: 67, km: 54 }]);
    expect(farNearest(far, table, table.near, 1, open)[0]).toMatchObject({ place: 2, min: 25 });
  });
  it("najbliższy adres po zamknięciu całej listy to trasa drogowa, nie linia prosta", () => {
    const after = nearestTable(base, table, matches, "na", new Set([0, 1]), far);
    expect([...after.slice(0, 4)]).toEqual([2, 48, 58, 44]);
    expect(nearestTable(base, table, matches, "na", new Set([0, 1]))[1]).toBeCloseTo(119.5 * 1.3, 0);
    // Zamknięty jeden adres: lista komórki wystarcza, siatka niczego nie zmienia.
    expect([...nearestTable(base, table, matches, "na", new Set([0]), far)]).toEqual([...nearestTable(base, table, matches, "na", new Set([0]))]);
  });
});

describe("skala dojazdu", () => {
  it("w obu motywach ciemniej = dalej (czarne obszary mapy mają najdalej)", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8"); const split = css.indexOf(':root[data-mantine-color-scheme="dark"]');
    for (const block of [css.slice(0, split), css.slice(split)]) {
      const light = [1, 2, 3, 4, 5].map((k) => { const hex = new RegExp(`--color-travel-${k}:#([0-9A-F]{6})`).exec(block)![1]; return [0, 2, 4].reduce((s, i) => s + parseInt(hex.slice(i, i + 2), 16), 0); });
      expect(light).toEqual([...light].sort((a, b) => b - a));
    }
  });
});
