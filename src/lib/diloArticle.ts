import { formatCityName } from "@/lib/formatters";

/** Plik `public/data/articles/dilo-poz.json.gz` (`scripts/articles/build_dilo_article.py`). */
export interface DiloFile {
  version: number;
  year: number;
  asOf: string;
  regions: string[];
  /** Powiaty; miasto na prawach powiatu ma nazwę miasta (wielka litera). */
  counties: string[];
  /** [oddział (indeks), kod, nazwa, miasto, pacjenci, karty jawne, liczba wpisów „<5”, powiat (indeks)] */
  rows: [number, string, string, string, number | null, number | null, number, number | null][];
}

export const DILO_DATA_PATH = "/data/articles/dilo-poz.json.gz";

/** NFZ podaje liczby 1–4 jako „<5”. */
const MASKED_MIN = 1, MASKED_MAX = 4;

/**
 * Świadczeniodawca POZ. `low`–`high`: zakres liczby kart (równe, gdy NFZ podał liczbę); `null`, gdy placówki nie ma w wykazie kart.
 * `rate`: karty na 1000 pacjentów ze środka zakresu (do wykresu, sortowania i median).
 */
export interface DiloProvider {
  key: string;
  code: string;
  name: string;
  city: string;
  region: string;
  /** Powiat siedziby; `null`: siedziba poza województwem oddziału albo nieznana. */
  county: string | null;
  /** Miejscowość bez dzielnicy; pusta, gdy NFZ jej nie podał. */
  town: string;
  patients: number | null;
  low: number | null;
  high: number | null;
  rate: number | null;
  /** Tekst do wyszukiwania: małe litery bez polskich znaków. */
  search: string;
}

export const normalizeSearch = (text: string) =>
  text.toLocaleLowerCase("pl-PL").replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export const middle = (low: number, high: number) => (low + high) / 2;
export const perThousand = (cards: number, patients: number) => (cards * 1000) / patients;

/** Zestawienie NFZ rozdziela część największych miast na dzielnice („Wrocław-Krzyki”, „Warszawa Ochota”): łączymy je z miastem. */
const DISTRICT = /^(Warszawa|Kraków|Łódź|Wrocław|Poznań)[\s-].+$/;
export const townName = (city: string) => city.replace(DISTRICT, "$1");

/** Miasto na prawach powiatu: nazwa z wielkiej litery („Gdynia”), zwykły powiat z małej („kościerski”). */
const isCityCounty = (county: string) => county[0] !== county[0].toLocaleLowerCase("pl-PL");

export function decodeDilo(file: DiloFile): DiloProvider[] {
  return file.rows.map(([regionIndex, code, name, rawCity, patients, known, masked, countyIndex]) => {
    const region = file.regions[regionIndex];
    const city = formatCityName(rawCity);
    const county = countyIndex === null ? null : file.counties[countyIndex];
    const town = county && isCityCounty(county) ? county : city === "Brak Danych" ? "" : townName(city);
    const low = known === null ? null : known + masked * MASKED_MIN;
    const high = known === null ? null : known + masked * MASKED_MAX;
    return {
      key: `${region}|${code}`, code, name, city, region, county, town, patients, low, high,
      rate: patients && low !== null && high !== null ? perThousand(middle(low, high), patients) : null,
      search: normalizeSearch(`${name} ${city} ${code}`),
    };
  });
}

const number = (value: number, digits = 0) =>
  value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** „mniej niż 5” (jedna liczba ukryta), zakres (suma z ukrytą liczbą) albo dokładna liczba kart. */
export function formatCards({ low, high }: Pick<DiloProvider, "low" | "high">): string {
  if (low === null || high === null) return "brak w wykazie";
  if (low === high) return number(low);
  if (low === MASKED_MIN && high === MASKED_MAX) return "<5";
  return `${number(low)}–${number(high)}`;
}

/** Karty na 1000 pacjentów z tą samą dokładnością co liczba kart: „4,6”, „<1,2” albo zakres. */
export function formatRate({ low, high, patients }: Pick<DiloProvider, "low" | "high" | "patients">): string {
  if (low === null || high === null || !patients) return "—";
  const from = number(perThousand(low, patients), 1), to = number(perThousand(high, patients), 1);
  if (from === to) return to;
  if (low === MASKED_MIN && high === MASKED_MAX) return `<${number(perThousand(high + 1, patients), 1)}`;
  return `${from}–${to}`;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b), half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** Suma placówek: pacjenci, zakres kart i karty na 1000 pacjentów (środek zakresu). */
export interface DiloTotals {
  /** Placówki z listą pacjentów. */
  providers: number;
  patients: number;
  low: number;
  high: number;
  rate: number;
  rateLow: number;
  rateHigh: number;
  /** Mediana kart na 1000 pacjentów; placówka spoza wykazu kart = 0. */
  medianRate: number;
  /** Placówki z listą pacjentów, które mają mniej niż 5 kart albo nie ma ich w wykazie kart. */
  fewOrNone: number;
}

export function diloTotals(providers: DiloProvider[]): DiloTotals {
  const listed = providers.filter((p) => p.patients !== null);
  const patients = listed.reduce((sum, p) => sum + p.patients!, 0);
  const low = providers.reduce((sum, p) => sum + (p.low ?? 0), 0);
  const high = providers.reduce((sum, p) => sum + (p.high ?? 0), 0);
  const rate = (cards: number) => (patients ? perThousand(cards, patients) : 0);
  return {
    providers: listed.length, patients, low, high,
    rate: rate(middle(low, high)), rateLow: rate(low), rateHigh: rate(high),
    medianRate: median(listed.map((p) => p.rate ?? 0)),
    fewOrNone: listed.filter((p) => p.high === null || p.high < 5).length,
  };
}

export interface DiloRegion extends DiloTotals { region: string }

/** Oddziały NFZ od najwyższej liczby kart na 1000 pacjentów. */
export function diloRegions(providers: DiloProvider[]): DiloRegion[] {
  const groups = new Map<string, DiloProvider[]>();
  for (const provider of providers) groups.set(provider.region, [...(groups.get(provider.region) ?? []), provider]);
  return [...groups].map(([region, list]) => ({ region, ...diloTotals(list) })).sort((a, b) => b.rate - a.rate);
}

export interface DiloTown extends DiloTotals { town: string; region: string }

/** Miejscowości (adres świadczeniodawcy) od najwyższej liczby kart na 1000 pacjentów; tylko z listami od `minPatients` osób.
 * Bez placówek z siedzibą poza województwem oddziału (sieci): „Warszawa” z oddziału Dolnośląskiego to nie wynik Warszawy. */
export function diloTowns(providers: DiloProvider[], minPatients: number): DiloTown[] {
  const groups = new Map<string, DiloProvider[]>();
  for (const provider of providers) {
    if (provider.patients === null || !provider.town || !provider.county) continue;
    const key = townKey(provider);
    groups.set(key, [...(groups.get(key) ?? []), provider]);
  }
  return [...groups.values()]
    .map((list) => ({ town: list[0].town, region: list[0].region, ...diloTotals(list) }))
    .filter((town) => town.patients >= minPatients)
    .sort((a, b) => b.rate - a.rate);
}

/** Wielkość placówki (pacjenci na liście) w filtrze i w tabeli artykułu. */
export const DILO_SIZES = [
  { id: "s", label: "do 2500 pacjentów", from: 0, to: 2500 },
  { id: "m", label: "2500–5000 pacjentów", from: 2500, to: 5000 },
  { id: "l", label: "5000–10 000 pacjentów", from: 5000, to: 10_000 },
  { id: "xl", label: "10 000 pacjentów i więcej", from: 10_000, to: Infinity },
] as const;
export type DiloSizeId = (typeof DILO_SIZES)[number]["id"];

const inSize = (p: DiloProvider, id: DiloSizeId) => {
  const size = DILO_SIZES.find((item) => item.id === id)!;
  return p.patients !== null && p.patients >= size.from && p.patients < size.to;
};

export const diloSizes = (providers: DiloProvider[]) =>
  DILO_SIZES.map((size) => ({ ...size, ...diloTotals(providers.filter((p) => inSize(p, size.id))) }));

/** Wybór w polu „Miejscowość lub powiat”: `m|oddział|powiat|miejscowość` albo `p|oddział|powiat`. */
export const townKey = (p: DiloProvider) => `m|${p.region}|${p.county ?? ""}|${p.town}`;
export const countyKey = (p: DiloProvider) => `p|${p.region}|${p.county}`;

export interface DiloPlace { value: string; label: string; region: string }

/**
 * Lista miejscowości (od największej liczby pacjentów) i powiatów (alfabetycznie). Podpis zawiera powiat, bo nazwy wsi się powtarzają.
 * Miasto na prawach powiatu jest tylko na liście miejscowości: powiat i miasto to ten sam zbiór placówek.
 */
export function diloPlaces(providers: DiloProvider[]): { towns: DiloPlace[]; counties: DiloPlace[] } {
  const towns = new Map<string, DiloPlace & { patients: number }>(), counties = new Map<string, DiloPlace>();
  for (const p of providers) {
    const plainCounty = p.county && !isCityCounty(p.county) ? p.county : null;
    if (plainCounty) counties.set(countyKey(p), { value: countyKey(p), label: `powiat ${plainCounty} · ${p.region}`, region: p.region });
    if (!p.town) continue;
    const value = townKey(p), town = towns.get(value);
    if (town) town.patients += p.patients ?? 0;
    else towns.set(value, { value, label: `${p.town} · ${plainCounty ? `pow. ${plainCounty}` : p.county ? p.region : `oddział ${p.region}`}`, region: p.region, patients: p.patients ?? 0 });
  }
  return {
    towns: [...towns.values()].sort((a, b) => b.patients - a.patients).map(({ value, label, region }) => ({ value, label, region })),
    counties: [...counties.values()].sort((a, b) => a.label.localeCompare(b.label, "pl")),
  };
}

/** Pozycje, których nazwa (bez dopisku po „·”) pasuje do tekstu, bez polskich znaków: najpierw te, w których słowo zaczyna nazwę. */
export function matchPlaces<T extends { label: string }>(places: T[], search: string, limit: number): T[] {
  const text = normalizeSearch(search).trim();
  if (!text) return places.slice(0, limit);
  const starts: T[] = [], rest: T[] = [];
  for (const place of places) {
    const label = normalizeSearch(place.label.split(" · ")[0]), name = label.replace(/^powiat /, "");
    if (label.startsWith(text) || name.startsWith(text)) starts.push(place);
    else if (label.includes(text)) rest.push(place);
  }
  return [...starts, ...rest].slice(0, limit);
}

export interface DiloFilters { place: string | null; region: string | null; size: DiloSizeId | null; query: string }

/** Każde słowo zapytania musi być w nazwie, mieście albo kodzie; wielkość liter i polskie znaki bez znaczenia. */
export function filterDilo(providers: DiloProvider[], { place, region, size, query }: DiloFilters): DiloProvider[] {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return providers.filter((p) =>
    (!place || townKey(p) === place || countyKey(p) === place) && (!region || p.region === region) && (!size || inSize(p, size)) && words.every((word) => p.search.includes(word)));
}

/** Udział (%) placówek z listy, które mają mniej kart na 1000 pacjentów niż wybrana; bez wykazu kart = 0. */
export function shareBelow(providers: DiloProvider[], selected: DiloProvider): number | null {
  if (selected.rate === null) return null;
  const others = providers.filter((p) => p.patients !== null && p.key !== selected.key);
  if (!others.length) return null;
  return (others.filter((p) => (p.rate ?? 0) < selected.rate!).length / others.length) * 100;
}

/** Średnica kropki (px): pole rośnie proporcjonalnie do kart na 1000 pacjentów. */
export const diloPointSize = (rate: number) => Math.max(3, Math.sqrt(rate * 10));
/** Kropka „<5”: stały rozmiar, bo odsetek jest nieznany. */
export const DILO_MASKED_SIZE = 6;
/** Oś pacjentów zaczyna się od 300: kilka mniejszych placówek jest tylko w tabeli. */
export const DILO_MIN_PATIENTS = 300;

export const isMasked = (p: DiloProvider) => p.low === MASKED_MIN && p.high === MASKED_MAX;
/** Placówka ma punkt na wykresie: zna obie liczby i mieści się na osi. */
export const isPlotted = (p: DiloProvider) => p.rate !== null && p.patients! >= DILO_MIN_PATIENTS;
