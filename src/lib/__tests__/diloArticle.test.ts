import { describe, expect, it } from "vitest";
import {
  decodeDilo, diloPointSize, diloRegions, diloSizes, diloPlaces, diloTotals, diloTowns, filterDilo, formatCards, formatRate, isMasked, isPlotted, matchPlaces, median, shareBelow, townName, type DiloFile,
} from "@/lib/diloArticle";
import { readDiloFileFromDisk } from "@/lib/diloArticleServer";
import { DILO_CARDS_BY_PLACE } from "@/components/articles/diloSources";

const FILE: DiloFile = {
  version: 2, year: 2025, asOf: "2026-12-11", regions: ["Pomorskie", "Podlaskie"], counties: ["Słupsk", "Gdańsk", "łomżyński", "suwalski"],
  rows: [
    [0, "001", "PRZYCHODNIA ŁABĘDŹ", "SŁUPSK", 2000, 20, 0, 0],
    [0, "002", "ZDROWIE", "GDAŃSK", 10_000, 50, 0, 1],
    [1, "001", "MEDYK", "ŁOMŻA", 1000, 0, 1, 2],
    [1, "002", "RODZINA", "SUWAŁKI", 4000, 10, 1, 3],
    [1, "003", "BEZ KART", "SUWAŁKI", 1000, null, 0, 3],
    [1, "004", "BEZ LISTY", "SUWAŁKI", null, 6, 0, 3],
    [0, "003", "MAŁA", "GDYNIA", 19, 0, 1, null],
  ],
};
const [labedz, , medyk, rodzina, noCards, noList, tiny] = decodeDilo(FILE);
const all = decodeDilo(FILE);

describe("dane artykułu o kartach DiLO", () => {
  it("odczytuje dokładną liczbę, „<5”, zakres i braki", () => {
    expect([labedz, medyk, rodzina, noCards].map(formatCards)).toEqual(["20", "<5", "11–14", "brak w wykazie"]);
    expect([labedz, medyk, rodzina, noCards, noList].map(formatRate)).toEqual(["10,0", "<5,0", "2,8–3,5", "—", "—"]);
    expect(labedz).toMatchObject({ key: "Pomorskie|001", city: "Słupsk", rate: 10 });
    expect([medyk, rodzina].map(isMasked)).toEqual([true, false]);
  });

  it("na wykresie są tylko placówki z obiema liczbami i co najmniej 300 pacjentami", () => {
    expect([labedz, medyk, noCards, noList, tiny].map(isPlotted)).toEqual([true, true, false, false, false]);
  });

  it("pole kropki rośnie proporcjonalnie do wskaźnika", () => {
    expect((diloPointSize(20) / diloPointSize(5)) ** 2).toBeCloseTo(4);
    expect(diloPointSize(0)).toBe(3);
  });

  it("sumuje placówki: zakres kart, mediana i placówki z mniej niż 5 kartami", () => {
    const totals = diloTotals(all.filter((p) => p.region === "Podlaskie"));
    expect(totals).toMatchObject({ providers: 3, patients: 6000, low: 18, high: 24, rate: 3.5, medianRate: 2.5, fewOrNone: 2 });
    expect(median([])).toBe(0);
    expect(diloRegions(all).map((r) => r.region)).toEqual(["Pomorskie", "Podlaskie"]);
    expect(diloSizes(all).map((s) => s.providers)).toEqual([4, 1, 0, 1]);
  });

  it("sumuje miejscowości i łączy dzielnice z miastem", () => {
    expect(["Wrocław-Krzyki", "Warszawa Ochota", "Wrocław", "Bielsko-Biała", "Stara Kiszewa"].map(townName))
      .toEqual(["Wrocław", "Warszawa", "Wrocław", "Bielsko-Biała", "Stara Kiszewa"]);
    expect(diloTowns(all, 2000).map((t) => [t.town, t.providers, t.patients])).toEqual([["Słupsk", 1, 2000], ["Gdańsk", 1, 10_000], ["Suwałki", 2, 5000]]);
  });

  it("lista miejscowości i powiatów: miasto na prawach powiatu tylko raz, filtr zna oba rodzaje", () => {
    const { towns, counties } = diloPlaces(all);
    expect(towns.map((t) => t.label)).toEqual(["Gdańsk · Pomorskie", "Suwałki · pow. suwalski", "Słupsk · Pomorskie", "Łomża · pow. łomżyński", "Gdynia · oddział Pomorskie"]);
    expect(counties.map((c) => c.label)).toEqual(["powiat łomżyński · Podlaskie", "powiat suwalski · Podlaskie"]);
    expect(matchPlaces(towns, "slu", 5).map((t) => t.label)).toEqual(["Słupsk · Pomorskie"]);
    expect(matchPlaces(towns, "suwal", 1).map((t) => t.label)).toEqual(["Suwałki · pow. suwalski"]);
    expect(matchPlaces(towns, "suwalski", 5)).toEqual([]);
    expect(matchPlaces(counties, "suwalski", 5)).toHaveLength(1);
    const names = (place: string) => filterDilo(all, { place, region: null, size: null, query: "" }).map((p) => p.name);
    expect(names(counties[1].value)).toEqual(["RODZINA", "BEZ KART", "BEZ LISTY"]);
    expect(names(towns[2].value)).toEqual(["PRZYCHODNIA ŁABĘDŹ"]);
  });

  it("filtruje bez polskich znaków, według oddziału i wielkości", () => {
    const names = (filters: Partial<Parameters<typeof filterDilo>[1]>) =>
      filterDilo(all, { place: null, region: null, size: null, query: "", ...filters }).map((p) => p.name);
    expect(names({ query: "labedz slupsk" })).toEqual(["PRZYCHODNIA ŁABĘDŹ"]);
    expect(names({ region: "Podlaskie", size: "m" })).toEqual(["RODZINA"]);
    expect(names({ query: "nie ma takiej" })).toEqual([]);
  });

  it("porównuje placówkę z pozostałymi w oddziale", () => {
    expect(shareBelow(all.filter((p) => p.region === "Podlaskie"), rodzina)).toBe(100);
    expect(shareBelow(all.filter((p) => p.region === "Podlaskie"), medyk)).toBe(50);
    expect(shareBelow(all, noCards)).toBeNull();
  });
});

describe("plik danych i liczby wpisane w artykule", () => {
  it("suma z Ministerstwa mieści się w zakresie, a opis artykułu pasuje do danych", async () => {
    const providers = decodeDilo(await readDiloFileFromDisk());
    const totals = diloTotals(providers), regions = diloRegions(providers);
    expect(DILO_CARDS_BY_PLACE.poz).toBeGreaterThanOrEqual(totals.low);
    expect(DILO_CARDS_BY_PLACE.poz).toBeLessThanOrEqual(totals.high);
    expect(DILO_CARDS_BY_PLACE.poz + DILO_CARDS_BY_PLACE.specialist + DILO_CARDS_BY_PLACE.hospital).toBe(DILO_CARDS_BY_PLACE.total);
    // Opis artykułu: „w Pomorskiem ok. 10 kart, w Podlaskiem i Podkarpackiem mniej niż jedna”, także przy górnej granicy „<5”.
    expect(regions[0].region).toBe("Pomorskie");
    expect(Math.round(regions[0].rate)).toBe(10);
    expect(regions.slice(-2).map((r) => r.region).sort()).toEqual(["Podkarpackie", "Podlaskie"]);
    expect(Math.max(...regions.slice(-2).map((r) => r.rateHigh))).toBeLessThan(1);
    expect(regions[2].rate).toBeGreaterThan(1);
    // „Kilkunastokrotna” różnica między oddziałami.
    const ratio = regions[0].rate / regions.at(-1)!.rate;
    expect(ratio).toBeGreaterThan(11);
    expect(ratio).toBeLessThan(20);
  });
});
