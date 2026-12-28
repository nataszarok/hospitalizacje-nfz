import type { StaticDataset, TrendsDataset } from "@/lib/staticData";
import type { EstimationMethod } from "@/lib/types";

export interface RegionRow {
  owNfz: string;
  name: string;
  population: number;
  hospitalizations: number;
  per100k: number;
  deaths: number;
  mortalityPct: number;
  urgentPct: number;
}

/**
 * Hospitalizacje wybranych produktów w województwach (OW NFZ świadczeniodawcy) w jednym roku.
 * Wszystkie województwa ze słownika, także te bez hospitalizacji. Kolejność: najwięcej na 100 tys.
 */
export function regionalBreakdown(
  t: TrendsDataset,
  productCodes: string[],
  year: string,
  method: EstimationMethod,
  regions: [string, string][],
  populations: [string, number][],
): RegionRow[] {
  const selected = new Set(productCodes);
  const included = new Set(t.products.flatMap(([code], index) => selected.has(code) ? [index] : []));
  const totals = new Map<string, { h: number; d: number; urgent: number }>();
  for (const [rowYear, ow, product, group, hSim, hMin, dSim, dMin] of t.regional) {
    if (rowYear !== year || !included.has(product)) continue;
    const total = totals.get(ow) ?? { h: 0, d: 0, urgent: 0 };
    const h = method === "sim" ? hSim : hMin;
    total.h += h;
    total.d += method === "sim" ? dSim : dMin;
    if (group === "u") total.urgent += h;
    totals.set(ow, total);
  }
  const population = new Map(populations);
  return regions.map(([owNfz, name]): RegionRow => {
    const total = totals.get(owNfz) ?? { h: 0, d: 0, urgent: 0 };
    const people = population.get(owNfz) ?? 0;
    return {
      owNfz,
      name,
      population: people,
      hospitalizations: total.h,
      per100k: people ? (total.h / people) * 100_000 : 0,
      deaths: total.d,
      mortalityPct: total.h ? (total.d / total.h) * 100 : 0,
      urgentPct: total.h ? (total.urgent / total.h) * 100 : 0,
    };
  }).sort((a, b) => b.per100k - a.per100k || a.name.localeCompare(b.name, "pl"));
}

export interface CityRow {
  city: string;
  /** Województwa (OW NFZ), w których świadczeniodawcy z miasta mają hospitalizacje. */
  regions: string[];
  providers: number;
  hospitalizations: number;
  deaths: number;
  mortalityPct: number;
  urgentPct: number;
}

/**
 * Hospitalizacje wybranych produktów według miasta siedziby świadczeniodawcy (jeden rok).
 * `owNfz`: tylko hospitalizacje rozliczone w tym OW. Kolejność: najwięcej hospitalizacji.
 * Danych o liczbie mieszkańców miast nie ma, więc nie liczymy wskaźnika na 100 tys.
 */
export function cityBreakdown(d: StaticDataset, productCodes: string[], method: EstimationMethod, owNfz?: string): CityRow[] {
  const selected = new Set(productCodes);
  const cities = new Map(d.facilities.map(([ow, nip, , city]) => [`${ow}|${nip}`, city.trim()]));
  const totals = new Map<string, { h: number; d: number; urgent: number; providers: Set<string>; regions: Set<string> }>();
  for (const [ow, nip, product, , admission, hSim, hMin, dSim, dMin] of d.facts) {
    if (!selected.has(product) || (owNfz && ow !== owNfz)) continue;
    const city = cities.get(`${ow}|${nip}`);
    if (!city) continue;
    const total = totals.get(city) ?? { h: 0, d: 0, urgent: 0, providers: new Set<string>(), regions: new Set<string>() };
    const h = method === "sim" ? hSim : hMin;
    total.h += h;
    total.d += method === "sim" ? dSim : dMin;
    if (admission === "2" || admission === "3") total.urgent += h;
    total.providers.add(`${ow}|${nip}`);
    total.regions.add(ow);
    totals.set(city, total);
  }
  return [...totals.entries()].map(([city, total]): CityRow => ({
    city,
    regions: [...total.regions].sort(),
    providers: total.providers.size,
    hospitalizations: total.h,
    deaths: total.d,
    mortalityPct: total.h ? (total.d / total.h) * 100 : 0,
    urgentPct: total.h ? (total.urgent / total.h) * 100 : 0,
  })).sort((a, b) => b.hospitalizations - a.hospitalizations || a.city.localeCompare(b.city, "pl"));
}

/** Plik `cities-map.json.gz`: miasta w rzucie mapy województw (`RegionsMap.viewBox`). */
export interface CitiesMap {
  version: 1;
  source: string;
  viewBox: [number, number];
  /** [nazwa wielkimi literami jak w danych NFZ, OW NFZ położenia, x, y, ludność (`null`, gdy brak aktualnej liczby), rok ludności] */
  cities: [string, string, number, number, number | null, string][];
}

/** `facilities/index.json`: lata i placówki (OW NFZ, NIP, nazwa, miasto oddziałów wielkimi literami, bez danych w RPWDL — siedziby). */
export interface FacilityYearsIndex {
  version: 1;
  years: string[];
  facilities: [string, string, string, string][];
  /** Maska lat: bit i = placówka ma hospitalizacje (dowolne grupy) w roku `years[i]`. */
  active: number[];
  /**
   * Placówki z oddziałami w kilku miastach (klucz „OW|NIP”): szacowany udział miast w hospitalizacjach w kolejnych latach
   * (`null` bez hospitalizacji w roku). Szacunek z łóżek w RPWDL: `scripts/build_city_shares.py`.
   */
  shares?: Record<string, (CityShare[] | null)[]>;
}

/** Miasto (wielkie litery) i udział w hospitalizacjach placówki w roku (%). */
export type CityShare = [string, number];

/**
 * Udziały miast placówki w roku do dymka mapy; `null`, gdy placówka leczy tylko w mieście, w którym ma kropkę.
 */
export function cityShares(index: Pick<FacilityYearsIndex, "shares">, key: string, yearIndex: number, city: string): CityShare[] | null {
  const shares = index.shares?.[key]?.[yearIndex];
  return shares && !(shares.length === 1 && shares[0][0] === city) ? shares : null;
}

/** `facilities/<sekcja>.json.gz`: hospitalizacje produktu w placówce w roku (kolumny, indeksy w `products` i indeksie). */
export interface FacilityYearsSection {
  version: 2;
  products: string[];
  /** hMin/hSim — hospitalizacje, dMin/dSim — zgony w szpitalu (estymacja <5: min / sim). */
  rows: { product: number[]; facility: number[]; year: number[]; hMin: number[]; hSim: number[]; dMin: number[]; dSim: number[] };
}

/** Sekcja plików placówek i długości pobytu dla grupy JGP: pierwsza litera kodu, „_” bez kodu. */
export const citySection = (jgpCode: string | null | undefined) => jgpCode ? jgpCode[0].toUpperCase() : "_";

/** Suma kolumny wybranych produktów: indeks placówki → wartości w kolejnych latach indeksu. */
function facilityYearSums(index: FacilityYearsIndex, sections: FacilityYearsSection[], productCodes: string[], column: (rows: FacilityYearsSection["rows"]) => number[]): Map<number, number[]> {
  const selected = new Set(productCodes);
  const out = new Map<number, number[]>();
  for (const section of sections) {
    const products = section.products.map((code) => selected.has(code));
    const { product, facility, year } = section.rows;
    const values = column(section.rows);
    for (let i = 0; i < product.length; i++) {
      if (!products[product[i]]) continue;
      let sums = out.get(facility[i]);
      if (!sums) { sums = index.years.map(() => 0); out.set(facility[i], sums); }
      sums[year[i]] += values[i];
    }
  }
  return out;
}

/** Hospitalizacje wybranych produktów: indeks placówki → wartości w kolejnych latach indeksu. */
export function facilityYearTotals(index: FacilityYearsIndex, sections: FacilityYearsSection[], productCodes: string[], method: EstimationMethod): Map<number, number[]> {
  return facilityYearSums(index, sections, productCodes, (rows) => method === "sim" ? rows.hSim : rows.hMin);
}

/** Zgony w szpitalu wybranych produktów: indeks placówki → wartości w kolejnych latach indeksu (dymek mapy). */
export function facilityYearDeaths(index: FacilityYearsIndex, sections: FacilityYearsSection[], productCodes: string[], method: EstimationMethod): Map<number, number[]> {
  return facilityYearSums(index, sections, productCodes, (rows) => method === "sim" ? rows.dSim : rows.dMin);
}

/** Sumy placówek według miasta siedziby: miasto → wartości w latach. */
export function cityYearTotals(index: FacilityYearsIndex, totals: Map<number, number[]>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [facility, values] of totals) {
    const city = index.facilities[facility][3];
    const sum = out.get(city) ?? values.map(() => 0);
    values.forEach((value, i) => { sum[i] += value; });
    out.set(city, sum);
  }
  return out;
}

/** Placówka na mapie w jednym roku: położenie (kropka przy kropkach innych placówek tego miasta) i wartość. */
export interface FacilityDot {
  facility: number;
  owNfz: string;
  nip: string;
  name: string;
  city: string;
  x: number;
  y: number;
  r: number;
  hospitalizations: number;
  /** Zgony w szpitalu w roku mapy; `null` bez danych o zgonach. */
  deaths: number | null;
  /** Udziały miast, gdy placówka leczy w kilku (`cityShares`). */
  shares: CityShare[] | null;
}

/** Najmniej hospitalizacji placówki w roku, żeby miała kropkę (mniejsze to pojedyncze przypadki, nie ośrodki). */
export const MIN_FACILITY_HOSPITALIZATIONS = 10;

/**
 * Ciasne upakowanie kół wokół (0, 0), jak `packSiblings` z d3-hierarchy: największe koło w środku, każde następne
 * styka się z dwoma już położonymi (albo z pierwszym) w miejscu najbliższym środka, bez nakładania. `gap` = odstęp kół.
 */
export function packCircles(radii: number[], gap = 0.8): { x: number; y: number }[] {
  const placed: { x: number; y: number; r: number }[] = [];
  const free = (x: number, y: number, r: number) => placed.every((c) => Math.hypot(c.x - x, c.y - y) >= c.r + r + gap - 1e-6);
  for (const r of radii) {
    if (!placed.length) { placed.push({ x: 0, y: 0, r }); continue; }
    if (placed.length === 1) { placed.push({ x: placed[0].r + r + gap, y: 0, r }); continue; }
    let best: { x: number; y: number } | null = null;
    let bestDistance = Infinity;
    for (let a = 0; a < placed.length; a++) {
      for (let b = a + 1; b < placed.length; b++) {
        const A = placed[a], B = placed[b];
        // Punkty w odległości rA + r + gap od A i rB + r + gap od B: przecięcie dwóch okręgów.
        const ra = A.r + r + gap, rb = B.r + r + gap;
        const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
        if (d === 0 || d > ra + rb || d < Math.abs(ra - rb)) continue;
        const along = (ra * ra - rb * rb + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(0, ra * ra - along * along));
        const mx = A.x + (along * dx) / d, my = A.y + (along * dy) / d;
        for (const sign of [1, -1]) {
          const x = mx - (sign * h * dy) / d, y = my + (sign * h * dx) / d;
          const distance = Math.hypot(x, y);
          if (distance < bestDistance && free(x, y, r)) { best = { x, y }; bestDistance = distance; }
        }
      }
    }
    // Zapas (nie powinien być potrzebny): styk z pierwszym kołem po spirali kątów.
    if (!best) {
      for (let step = 0; step < 720 && !best; step++) {
        const angle = step * 0.5, distance = placed[0].r + r + gap + step;
        const x = distance * Math.cos(angle), y = distance * Math.sin(angle);
        if (free(x, y, r)) best = { x, y };
      }
    }
    placed.push({ ...(best ?? { x: 0, y: 0 }), r });
  }
  return placed.map(({ x, y }) => ({ x, y }));
}

/** Miasta z `cities-map.json.gz`: nazwa, OW NFZ, x, y. */
export type CityPoints = readonly (readonly [string, string, number, number, ...unknown[]])[];

/** Punkty miast według nazwy z danych NFZ. */
export function cityPointsByName<T extends CityPoints[number]>(cities: readonly T[]): Map<string, T> {
  return new Map(cities.map((city) => [city[0], city]));
}

/**
 * Położenie kropek na każdej mapie z kropkami w miastach („Gdzie”, katalog, strona główna, płynność): kropki jednego miasta ciasno
 * wokół punktu miasta (`packCircles`, największa w środku), potem rozsunięcie kolizji między miastami (`separateDots`).
 * Kropki przy równej wartości układa `order` (stały układ). `missing`: ile pozycji ma miasto spoza słownika (bez kropki).
 */
export function placeCityDots<T extends { city: string; value: number }>(items: T[], cities: CityPoints, radius: (value: number) => number, order: (a: T, b: T) => number): { dots: { item: T; x: number; y: number; r: number }[]; missing: number } {
  const points = cityPointsByName(cities);
  const byCity = new Map<string, T[]>();
  let missing = 0;
  for (const item of items) {
    if (!points.has(item.city)) { missing += 1; continue; }
    const list = byCity.get(item.city);
    if (list) list.push(item); else byCity.set(item.city, [item]);
  }
  const dots: { item: T; x: number; y: number; r: number }[] = [];
  for (const [city, list] of byCity) {
    const [, , cx, cy] = points.get(city)!;
    const ordered = [...list].sort((a, b) => b.value - a.value || order(a, b));
    const radii = ordered.map((item) => radius(item.value));
    packCircles(radii).forEach((offset, i) => dots.push({ item: ordered[i], x: cx + offset.x, y: cy + offset.y, r: radii[i] }));
  }
  return { dots: separateDots(dots), missing };
}

/**
 * Kropki placówek w roku `yearIndex`: tylko placówki z co najmniej `MIN_FACILITY_HOSPITALIZATIONS` hospitalizacji
 * wybranych grup w tym roku i z miastem w słowniku miast. Placówki jednego miasta są ciasno upakowane wokół punktu
 * miasta (`packCircles`); promień z `radius(hospitalizacje)`.
 */
export function facilityDots(index: FacilityYearsIndex, totals: Map<number, number[]>, map: CitiesMap, yearIndex: number, radius: (hospitalizations: number) => number, deaths?: Map<number, number[]>): FacilityDot[] {
  const items = [...totals].flatMap(([facility, values]) => {
    const value = values[yearIndex] ?? 0;
    return value < MIN_FACILITY_HOSPITALIZATIONS ? [] : [{ facility, city: index.facilities[facility][3], value }];
  });
  return placeCityDots(items, map.cities, radius, (a, b) => a.facility - b.facility).dots.map(({ item: { facility, city, value }, x, y, r }) => {
    const [owNfz, nip, name] = index.facilities[facility];
    return {
      facility, owNfz, nip, name, city, x, y, r, hospitalizations: value,
      deaths: deaths ? deaths.get(facility)?.[yearIndex] ?? 0 : null, shares: cityShares(index, `${owNfz}|${nip}`, yearIndex, city),
    };
  });
}

/**
 * Rozsuwa nachodzące na siebie koła: każda para przesuwa się wzdłuż linii środków, mniejsze koło dalej
 * (udział przesunięcia ∝ polu drugiego koła). Powtarza do braku kolizji albo `iterations` przebiegów.
 * `gap` mniejszy od odstępu `packCircles`, więc koła upakowane w jednym mieście zostają na miejscu.
 */
export function separateDots<T extends { x: number; y: number; r: number }>(dots: T[], gap = 0.5, iterations = 200): T[] {
  const out = dots.map((dot) => ({ ...dot }));
  for (let pass = 0; pass < iterations; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        const min = a.r + b.r + gap;
        let dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
        let d = Math.hypot(dx, dy);
        if (d >= min - 1e-6) continue;
        // Wspólny środek: stały kierunek zależny od indeksu (wynik powtarzalny).
        if (d < 1e-9) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 1; }
        const overlap = min - d;
        const massA = a.r * a.r, massB = b.r * b.r;
        const shareA = massA + massB > 0 ? massB / (massA + massB) : 0.5;
        const ux = dx / d, uy = dy / d;
        a.x -= ux * overlap * shareA; a.y -= uy * overlap * shareA;
        b.x += ux * overlap * (1 - shareA); b.y += uy * overlap * (1 - shareA);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}

/** Mediana wartości (0 dla pustej listy). */
export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** `durations/<sekcja>.json.gz`: hospitalizacje w roku według OW NFZ i długości pobytu (bez miesięcy). */
export interface DurationYearsSection {
  version: 1;
  years: string[];
  durations: string[];
  products: string[];
  rows: {
    product: number[]; year: number[]; ow: string[]; duration: number[];
    hMin: number[]; hSim: number[]; dMin: number[]; dSim: number[]; uMin: number[]; uSim: number[];
  };
}

/** Rok z filtrem długości pobytu: hospitalizacje, zgony i przyjęcia nagłe (bez planowych — plik ich nie ma). */
export interface DurationYearPoint { year: string; hospitalizations: number; deaths: number; urgent: number }

/**
 * Wybrane produkty w latach z filtrem długości pobytu, dla całej Polski albo sumy województw (`regions`).
 * `null` = żaden produkt nie ma danych w tym roku. `perProduct`: osobne serie dla każdego produktu.
 */
export function durationYears(
  sections: DurationYearsSection[],
  years: string[],
  productCodes: string[],
  method: EstimationMethod,
  durations: string[],
  regions: string[],
): Map<string, (DurationYearPoint | null)[]> {
  const selected = new Set(productCodes);
  const owFilter = regions.length ? new Set(regions) : null;
  const out = new Map<string, (DurationYearPoint | null)[]>(productCodes.map((code) => [code, years.map(() => null)]));
  for (const section of sections) {
    const durationIndex = new Set(durations.map((label) => section.durations.indexOf(label)));
    const { product, year, ow, duration, hMin, hSim, dMin, dSim, uMin, uSim } = section.rows;
    for (let i = 0; i < product.length; i++) {
      const code = section.products[product[i]];
      if (!selected.has(code)) continue;
      const yearIndex = years.indexOf(section.years[year[i]]);
      if (yearIndex < 0) continue;
      // Produkt jest w katalogu tego roku: rok ma wartość (także zero po filtrze), nie przerwę.
      const series = out.get(code)!;
      const point = series[yearIndex] ?? { year: years[yearIndex], hospitalizations: 0, deaths: 0, urgent: 0 };
      series[yearIndex] = point;
      if ((owFilter && !owFilter.has(ow[i])) || !durationIndex.has(duration[i])) continue;
      point.hospitalizations += method === "sim" ? hSim[i] : hMin[i];
      point.deaths += method === "sim" ? dSim[i] : dMin[i];
      point.urgent += method === "sim" ? uSim[i] : uMin[i];
    }
  }
  return out;
}

/** Miasto na mapie w jednym roku: położenie, ludność i hospitalizacje świadczeniodawców z siedzibą w mieście. */
export interface CityYearPoint {
  city: string;
  /** OW NFZ położenia miasta (z mapy). */
  owNfz: string;
  x: number;
  y: number;
  /** `null`: brak aktualnej liczby mieszkańców (wieś bez danych); wtedy bez wskaźnika. */
  population: number | null;
  populationYear: string;
  hospitalizations: number;
  per100k: number | null;
}

/**
 * Punkty miast w roku `yearIndex` i wspólna skala dla wszystkich lat: `maxHospitalizations` (wielkość kropki)
 * i `medianPer100k` (środek skali koloru) liczone ze wszystkich lat, więc kropka znaczy to samo w każdym roku.
 */
export function cityYearPoints(totals: Map<string, number[]>, map: CitiesMap, yearIndex: number): {
  points: CityYearPoint[];
  missing: { city: string; hospitalizations: number }[];
  maxHospitalizations: number;
  medianPer100k: number;
} {
  const byName = cityPointsByName(map.cities);
  const points: CityYearPoint[] = [];
  const missing: { city: string; hospitalizations: number }[] = [];
  let maxHospitalizations = 0;
  const allRates: number[] = [];
  for (const [name, values] of totals) {
    const city = byName.get(name);
    const hospitalizations = values[yearIndex] ?? 0;
    if (!city) {
      if (hospitalizations > 0) missing.push({ city: name, hospitalizations });
      continue;
    }
    const [, owNfz, x, y, population, populationYear] = city;
    for (const value of values) {
      maxHospitalizations = Math.max(maxHospitalizations, value);
      if (value > 0 && population) allRates.push((value / population) * 100_000);
    }
    if (hospitalizations > 0) points.push({ city: name, owNfz, x, y, population, populationYear, hospitalizations, per100k: population ? (hospitalizations / population) * 100_000 : null });
  }
  const medianPer100k = median(allRates);
  points.sort((a, b) => b.hospitalizations - a.hospitalizations);
  missing.sort((a, b) => b.hospitalizations - a.hospitalizations);
  return { points, missing, maxHospitalizations, medianPer100k };
}

/** Świadczeniodawca z siedzibą w mieście: wybrane produkty w jednym roku. */
export interface CityProviderRow {
  owNfz: string;
  nip: string;
  name: string;
  hospitalizations: number;
  deaths: number;
  mortalityPct: number;
  urgentPct: number;
}

/** Świadczeniodawcy z siedzibą w mieście (nazwa jak w pliku miast, wielkie litery), od największej liczby hospitalizacji. */
export function cityProviders(d: StaticDataset, productCodes: string[], method: EstimationMethod, city: string): CityProviderRow[] {
  const selected = new Set(productCodes);
  const facilities = new Map(d.facilities.filter(([, , , name]) => name.trim().toUpperCase() === city).map(([ow, nip, name]) => [`${ow}|${nip}`, name]));
  const totals = new Map<string, { h: number; d: number; urgent: number }>();
  for (const [ow, nip, product, , admission, hSim, hMin, dSim, dMin] of d.facts) {
    const key = `${ow}|${nip}`;
    if (!selected.has(product) || !facilities.has(key)) continue;
    const total = totals.get(key) ?? { h: 0, d: 0, urgent: 0 };
    const h = method === "sim" ? hSim : hMin;
    total.h += h;
    total.d += method === "sim" ? dSim : dMin;
    if (admission === "2" || admission === "3") total.urgent += h;
    totals.set(key, total);
  }
  return [...totals].map(([key, total]) => {
    const [owNfz, nip] = key.split("|");
    return { owNfz, nip, name: facilities.get(key) ?? nip, hospitalizations: total.h, deaths: total.d, mortalityPct: total.h ? (total.d / total.h) * 100 : 0, urgentPct: total.h ? (total.urgent / total.h) * 100 : 0 };
  }).sort((a, b) => b.hospitalizations - a.hospitalizations);
}

// Skala wielkości kropek na mapach (mapa „Gdzie” w eksploratorze, mapa katalogu szpitali).
/** Promień kropki placówki z największą liczbą hospitalizacji we wszystkich latach (jednostki mapy o szerokości 1000). */
export const MAX_DOT = 30;
/** Najmniejsza widoczna kropka placówki z hospitalizacjami. */
export const MIN_DOT = 2;
/**
 * Najmniejszy koniec skali wielkości kropek (hospitalizacje placówki w roku). Bez progu największa kropka grupy
 * ze 100 hospitalizacjami byłaby tak duża jak kropka grupy z 8 000. Próg z danych 2017–2025: największa placówka
 * w roku ma poniżej 500 hospitalizacji w 65% kodów produktów (mediana 265, maksimum ok. 8 500), więc duże grupy
 * zachowują własną skalę, a małe mają mniejsze kropki.
 */
export const DOT_SCALE_FLOOR = 500;
/** Koniec skali wielkości kropek: największa wartość placówki w całym okresie, nie mniej niż `DOT_SCALE_FLOOR`. */
export const dotScaleMax = (maxFacility: number) => Math.max(maxFacility, DOT_SCALE_FLOOR);
/**
 * Najmniejsza wartość na skali wielkości kropek: placówka z mniejszą liczbą hospitalizacji ma kropkę jak placówka z 25.
 * Różnica 10 a 20 hospitalizacji nie jest ważna na mapie, a kropki w dużych grupach byłyby za małe do najechania.
 * Dymek zawsze pokazuje prawdziwą liczbę.
 */
export const DOT_VALUE_FLOOR = 25;
/**
 * Promień kropki: pole koła proporcjonalne do liczby hospitalizacji (promień ∝ √wartości),
 * skala wspólna dla wszystkich lat — `max` to koniec skali (`dotScaleMax`). Wartości poniżej `DOT_VALUE_FLOOR`
 * mają kropkę jak `DOT_VALUE_FLOOR`; kropka ma co najmniej `minRadius` (domyślnie `MIN_DOT`).
 */
export function dotRadius(hospitalizations: number, max: number, minRadius = MIN_DOT): number {
  if (hospitalizations <= 0 || max <= 0) return 0;
  return Math.max(minRadius, MAX_DOT * Math.sqrt(Math.max(hospitalizations, DOT_VALUE_FLOOR) / max));
}

/**
 * Stała skala mapy „Gdzie” w eksploratorze: te same granice dla każdego wyboru grup i każdego roku. Mapa pokazuje sumę wybranych
 * kodów, więc dodanie kodu przyciemnia województwa i powiększa kropki, a dwa wybory można porównać wzrokiem.
 * Skala logarytmiczna (jasny koniec, środek, ciemny koniec), bo grupy różnią się o rzędy wielkości. Dane 2025, grupa × województwo:
 * mediana 7, 99% poniżej 224, maksimum 1198 na 100 tys.; górna granica zostawia miejsce na sumę do 10 kodów.
 */
export const FIXED_REGION_SCALE = [2, 30, 500] as const;
/** Kolor kropki placówki: hospitalizacje w roku. */
export const FIXED_DOT_SCALE = [10, 100, 1000] as const;
/** Wielkość kropki placówki: od tej liczby hospitalizacji kropka ma największy promień (`MAX_DOT`). */
export const FIXED_DOT_MAX = 4000;

/** Położenie wartości na stałej skali: −1 = jasny koniec i mniej, 0 = środek, 1 = ciemny koniec i więcej. */
export function fixedScalePosition(value: number, [low, mid, high]: readonly [number, number, number]): number {
  if (value <= low) return -1;
  if (value >= high) return 1;
  return value <= mid ? Math.log(value / mid) / Math.log(mid / low) : Math.log(value / mid) / Math.log(high / mid);
}
