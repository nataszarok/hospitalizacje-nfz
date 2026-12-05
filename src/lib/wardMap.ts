/**
 * Mapa oddziałów (`/szpitale/mapa`): dekodowanie plików `public/data/wards/` (scripts/build_ward_map.py) i obliczenia
 * dojazdu w przeglądarce. Bez zależności od mapy (Leaflet) i od Reacta, więc logikę pokrywają testy.
 *
 * Model: komórki ludności (500 m w miastach, 1 km poza nimi) z liczbą mieszkańców. Dla każdej komórki plik pytania ma
 * K najbliższych adresów oddziału (czas bez korków, czas w szczycie, km drogą; OSRM). Najbliższy adres liczymy wśród
 * placówek widocznych w filtrze „Gdzie rozliczone” — osobna lista dla szpitali bez oddziału (`nearOff`).
 */

// ---------- Pliki ----------

/** Gmina: kod TERYT, nazwa, numer powiatu, ludność, ludność w 8 grupach (płeć × wiek), granice (pierścienie delta, 1e-4°). */
export type WardGminaTuple = [kod: string, name: string, powiat: number, population: number, groups: number[], geometry: number[][][]];
export type WardPowiatTuple = [kod: string, name: string, geometry: number[][][]];
/** Adres oddziału: długość, szerokość, adres, nazwa podmiotu w RPWDL. */
export type WardPlaceTuple = [lon: number, lat: number, label: string, owner: string];

export interface WardBaseFile {
  version: 1;
  source: string;
  nCells: number;
  /** base64: na komórkę 11 bajtów `<HHBHI` — e, n (w jednostkach 500 m × rozmiar), rozmiar (1 = 500 m, 2 = 1 km), gmina, ludność. */
  cells: string;
  gminy: WardGminaTuple[];
  powiaty: WardPowiatTuple[];
  country: number[][][];
  places: WardPlaceTuple[];
}

/** Placówka: nazwa, miasto siedziby, OW NFZ, klucz `OW|NIP`. */
export type WardProviderTuple = [name: string, city: string, owNfz: string, key: string];
/**
 * Wiersz placówki pytania: placówka, hospitalizacje świadczeń pytania na oddziale, poza oddziałem, wszystkie hospitalizacje
 * oddziału, do 3 oddziałów z największą liczbą hospitalizacji pytania, znacznik (1 = porody szacowane z programu KOC,
 * 2 = szpital z oddziałem dla dzieci w wariancie dla dzieci).
 */
export type WardRow = [provider: number, on: number, off: number, all: number, top: [ward: string, count: number][], flag: number];

export type WardRel = "na" | "poza" | "all";

export interface WardQuestion {
  label: string;
  /** Adres oddziału w URL (pytanie o cały oddział tej etykiety). */
  ward: string;
  wardLabel: string;
  /** Wariant oddziału (drugie pole panelu), np. „Dla dzieci (0–17)”; `variantSlug` w URL. */
  variant?: string;
  variantSlug?: string;
  /** Pytanie o świadczenia JGP (np. zabiegi na kręgosłupie), nie o oddział. */
  jLabel?: string;
  rel: WardRel;
  /** Typowe świadczenia oddziału (grupy JGP): włączają pole „Gdzie rozliczone” w pytaniu o oddział. */
  tJ?: string[];
  /** Wariant dla dzieci: kody oddziałów dla dzieci (kolor kropki). */
  kidsWard?: string[];
  /** Hospitalizacje pytania w 8 grupach płeć × wiek (miara „pacjenci”). */
  profile: number[];
  rows: WardRow[];
}

export interface WardQuestionsFile {
  version: 1;
  year: number;
  providers: WardProviderTuple[];
  wardNames: Record<string, string>;
  questions: Record<string, WardQuestion>;
}

/** Adres pytania: wiersz placówki, adres lokalny (indeks w `places`), udział wolumenu placówki, rodzaj (0 RPWDL, 1 adres szpitala, 2 punkt miasta). */
export type WardSiteTuple = [row: number, place: number, share: number, kind: 0 | 1 | 2];

export interface WardTableFile {
  version: 1;
  K: number;
  /** Adresy pytania: indeksy w `WardBaseFile.places`. */
  places: number[];
  sites: WardSiteTuple[];
  /** base64: na komórkę K × 5 bajtów `<HBBB` — adres lokalny, min bez korków, min w szczycie, km (255 = brak). */
  near: string;
  nearOff?: string;
}

// ---------- Geometria ----------

/** Punkt w rzucie Web Mercator na poziomie 0 (256 px): przy przybliżaniu tylko skalujemy. */
export type MercatorPoint = [x: number, y: number];

export function mercator(lat: number, lon: number): MercatorPoint {
  const s = Math.sin((lat * Math.PI) / 180);
  return [128 + (lon / 360) * 256, 128 - (Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256];
}

// Odwrotność rzutu LAEA (EPSG:3035, Snyder): komórki leżą w siatce tego rzutu.
const A = 6378137, E2 = 0.0066943800229, EE = Math.sqrt(E2);
const qf = (phi: number) => { const s = Math.sin(phi); return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * EE)) * Math.log((1 - EE * s) / (1 + EE * s))); };
const PHI0 = (52 * Math.PI) / 180, LAM0 = (10 * Math.PI) / 180, QP = qf(Math.PI / 2), B1 = Math.asin(qf(PHI0) / QP), RQ = A * Math.sqrt(QP / 2);
const DD = (A * Math.cos(PHI0)) / (Math.sqrt(1 - E2 * Math.sin(PHI0) ** 2) * RQ * Math.cos(B1));

/** EPSG:3035 (m) → [szerokość, długość]. */
export function laeaToLatLon(E: number, N: number): [lat: number, lon: number] {
  const x = E - 4321000, y = N - 3210000;
  const rho = Math.hypot(x / DD, DD * y); const c = 2 * Math.asin(rho / (2 * RQ));
  const bp = Math.asin(Math.cos(c) * Math.sin(B1) + (DD * y * Math.sin(c) * Math.cos(B1)) / rho);
  const lam = LAM0 + Math.atan2(x * Math.sin(c), DD * rho * Math.cos(B1) * Math.cos(c) - DD * DD * y * Math.sin(B1) * Math.sin(c));
  const e4 = E2 * E2, e6 = e4 * E2;
  const phi = bp + (E2 / 3 + (31 * e4) / 180 + (517 * e6) / 5040) * Math.sin(2 * bp) + ((23 * e4) / 360 + (251 * e6) / 3780) * Math.sin(4 * bp) + ((761 * e6) / 45360) * Math.sin(6 * bp);
  return [(phi * 180) / Math.PI, (lam * 180) / Math.PI];
}

/** [długość, szerokość] → EPSG:3035 (m): kilka kroków Newtona na odwrotności. */
export function latLonToLaea(lat: number, lon: number): [E: number, N: number] {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  let E = 4321000 + (lon - 10) * kx, N = 3210000 + (lat - 52) * 111000;
  for (let it = 0; it < 8; it++) { const [la, lo] = laeaToLatLon(E, N); E += (lon - lo) * kx; N += (lat - la) * 111000; }
  return [E, N];
}

/** Pierścień zapisany różnicami (1e-4°: x0, y0, dx, dy…) → punkty [szerokość, długość]. */
export function decodeRing(ring: number[]): [lat: number, lon: number][] {
  const out: [number, number][] = [];
  let x = ring[0], y = ring[1]; out.push([y / 1e4, x / 1e4]);
  for (let k = 2; k < ring.length; k += 2) { x += ring[k]; y += ring[k + 1]; out.push([y / 1e4, x / 1e4]); }
  return out;
}

const toMercatorRing = (ring: number[]) => decodeRing(ring).map(([lat, lon]) => mercator(lat, lon));

// ---------- Dekodowanie ----------

export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export interface WardGmina { kod: string; name: string; powiat: number; population: number; groups: number[]; rings: MercatorPoint[][][] }
export interface WardPowiat { kod: string; name: string; city: boolean; rings: MercatorPoint[][][] }
export interface WardPlace { lat: number; lon: number; label: string; owner: string; E: number; N: number }

export interface WardBase {
  n: number;
  gmina: Uint16Array;
  population: Float32Array;
  /** 1 = komórka 500 m, 2 = 1 km. */
  size: Uint8Array;
  /** Środek komórki w EPSG:3035 (m). */
  centerE: Float64Array;
  centerN: Float64Array;
  /** Rogi komórki w Mercatorze 0: 4 × (x, y). */
  corners: Float64Array;
  gminy: WardGmina[];
  powiaty: WardPowiat[];
  /** Kontur Polski: pierścienie [szerokość, długość]. */
  country: [number, number][][];
  places: WardPlace[];
  /** Pole 500 m (indeks e × 100 000 + n) → komórka: dymek po najechaniu. Komórka 1 km zajmuje 4 pola. */
  lookup: Map<number, number>;
  source: string;
}

export function decodeWardBase(file: WardBaseFile): WardBase {
  const raw = decodeBase64(file.cells); const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const n = file.nCells;
  const gmina = new Uint16Array(n), population = new Float32Array(n), size = new Uint8Array(n);
  const centerE = new Float64Array(n), centerN = new Float64Array(n), corners = new Float64Array(n * 8);
  const lookup = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const o = i * 11; const e = view.getUint16(o, true), north = view.getUint16(o + 2, true), s = view.getUint8(o + 4);
    gmina[i] = view.getUint16(o + 5, true); population[i] = view.getUint32(o + 7, true); size[i] = s;
    const E0 = e * 500 * s, N0 = north * 500 * s, w = 500 * s;
    centerE[i] = E0 + w / 2; centerN[i] = N0 + w / 2;
    ([[E0, N0], [E0 + w, N0], [E0 + w, N0 + w], [E0, N0 + w]] as const).forEach(([E, N], k) => {
      const [lat, lon] = laeaToLatLon(E, N); const [mx, my] = mercator(lat, lon);
      corners[i * 8 + k * 2] = mx; corners[i * 8 + k * 2 + 1] = my;
    });
    const e0 = E0 / 500, n0 = N0 / 500;
    for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) lookup.set((e0 + a) * 100000 + n0 + b, i);
  }
  const gminy = file.gminy.map(([kod, name, powiat, pop, groups, geometry]) => ({ kod, name, powiat, population: pop, groups, rings: geometry.map((poly) => poly.map(toMercatorRing)) }));
  // Ta sama nazwa gminy miejskiej i wiejskiej w jednym powiecie (np. Łęczyca): rodzaj przed nazwą.
  const count = new Map<string, number>();
  gminy.forEach((g) => count.set(`${g.name}|${g.powiat}`, (count.get(`${g.name}|${g.powiat}`) ?? 0) + 1));
  gminy.forEach((g) => { if ((count.get(`${g.name}|${g.powiat}`) ?? 0) > 1) g.name = `${g.kod.endsWith("1") ? "m." : "gm."} ${g.name}`; });
  return {
    n, gmina, population, size, centerE, centerN, corners, lookup, gminy, source: file.source,
    // Miasto na prawach powiatu: trzecia cyfra kodu powiatu = 6 (TERYT).
    powiaty: file.powiaty.map(([kod, name, geometry]) => ({ kod, name, city: kod[2] === "6", rings: geometry.map((poly) => poly.map(toMercatorRing)) })),
    country: file.country.flatMap((poly) => poly.map(decodeRing)),
    places: file.places.map(([lon, lat, label, owner]) => { const [E, N] = latLonToLaea(lat, lon); return { lat, lon, label, owner, E, N }; }),
  };
}

export const powiatLabel = (powiat: Pick<WardPowiat, "city" | "name">) => `${powiat.city ? "m." : "pow."} ${powiat.name}`;

export interface WardTable {
  K: number;
  places: number[];
  sites: WardSiteTuple[];
  near: Uint8Array;
  nearOff: Uint8Array | null;
  /** Adres lokalny → adresy pytania (sites) pod tym adresem. */
  byPlace: number[][];
  /** Wiersz placówki → jej adresy (sites). */
  byRow: number[][];
  /** Oczekiwani pacjenci na mieszkańca gminy (profil pytania × struktura płci i wieku gminy): miara „pacjenci”. */
  gminaRate: Float32Array;
}

export function decodeWardTable(file: WardTableFile, question: WardQuestion, base: Pick<WardBase, "gminy">): WardTable {
  const byPlace = file.places.map((): number[] => []);
  const byRow = question.rows.map((): number[] => []);
  file.sites.forEach((site, si) => { byPlace[site[1]].push(si); byRow[site[0]]?.push(si); });
  const national = new Array(8).fill(0);
  base.gminy.forEach((g) => g.groups.forEach((v, k) => { national[k] += v; }));
  const rate = question.profile.map((v, k) => (national[k] ? v / national[k] : 0));
  const gminaRate = new Float32Array(base.gminy.length);
  base.gminy.forEach((g, k) => { gminaRate[k] = g.population ? g.groups.reduce((s, v, j) => s + v * rate[j], 0) / g.population : 0; });
  return { K: file.K, places: file.places, sites: file.sites, near: decodeBase64(file.near), nearOff: file.nearOff ? decodeBase64(file.nearOff) : null, byPlace, byRow, gminaRate };
}

// ---------- Placówki pytania ----------

/** Grupa kropki: „on” — oddział (albo świadczenia na oddziale); „mid” — jaśniejsza (np. oddział dla dorosłych w wariancie dla dzieci); „out” — bez oddziału. */
export type WardDotGroup = "on" | "mid" | "out";

/** Czy pole „Gdzie rozliczone” ma sens: pytanie o świadczenia albo oddział z typowymi świadczeniami. */
export const hasRelChoice = (question: WardQuestion) => !!(question.jLabel || question.tJ?.length);

/** Domyślne „Gdzie rozliczone” pytania. */
export const defaultRel = (question: WardQuestion): WardRel => (hasRelChoice(question) ? question.rel : "na");

/** Wartość (hospitalizacje) i grupa kropki placówki przy wybranym „Gdzie rozliczone”. */
export function evaluateRow(question: WardQuestion, row: WardRow, rel: WardRel): { value: number; group: WardDotGroup } {
  const [, on, off, all, , flag] = row;
  if (!question.jLabel) {
    // Pytanie o oddział: „na oddziale” = szpitale z oddziałem (wszystkie jego hospitalizacje); „poza” = szpitale bez oddziału,
    // które rozliczają typowe świadczenia oddziału; „wszędzie” = jedne i drugie.
    const onGroup: WardDotGroup = question.kidsWard && flag !== 2 ? "mid" : "on";
    if (!question.tJ?.length || rel === "na") return { value: all, group: onGroup };
    if (rel === "poza") return { value: all > 0 ? 0 : off, group: "out" };
    return all > 0 ? { value: all, group: onGroup } : { value: off, group: "out" };
  }
  const value = rel === "na" ? on : rel === "poza" ? off : on + off;
  let group: WardDotGroup = "on";
  if (rel === "poza" || (rel === "all" && on === 0)) group = all > 0 ? "mid" : "out";
  return { value, group };
}

export interface WardMatch {
  row: number;
  provider: WardProviderTuple;
  value: number;
  group: WardDotGroup;
  /** Adresy placówki w pytaniu (indeksy `table.sites`). */
  sites: number[];
}

/** Placówki widoczne w pytaniu (co najmniej 1 hospitalizacja: bez progu), od największej. */
export function questionMatches(question: WardQuestion, table: Pick<WardTable, "byRow">, providers: WardProviderTuple[], rel: WardRel): WardMatch[] {
  return question.rows
    .map((row, ri) => ({ row: ri, provider: providers[row[0]], ...evaluateRow(question, row, rel), sites: table.byRow[ri] ?? [] }))
    .filter((match) => match.value >= 1)
    .sort((a, b) => b.value - a.value);
}

// ---------- Najbliższy adres ----------

/** Na komórkę 4 liczby: adres lokalny, min bez korków, min w szczycie, km. */
export type NearestTable = Float32Array;

/** Najbliższy otwarty adres w liście K najbliższych; komórka bez adresu na liście: linia prosta × 1,3 przy 60 km/h. */
function scanNearest(base: Pick<WardBase, "n" | "centerE" | "centerN" | "places">, table: Pick<WardTable, "K" | "places">, near: Uint8Array, open: boolean[]): NearestTable {
  const { K } = table; const out = new Float32Array(base.n * 4);
  const view = new DataView(near.buffer, near.byteOffset, near.byteLength);
  let openList: [number, WardPlace][] | null = null;
  for (let i = 0; i < base.n; i++) {
    let found = false;
    for (let k = 0; k < K; k++) {
      const o = (i * K + k) * 5; const place = view.getUint16(o, true);
      if (near[o + 2] === 255 && near[o + 3] === 255) continue;
      if (open[place]) { out[i * 4] = place; out[i * 4 + 1] = near[o + 2]; out[i * 4 + 2] = near[o + 3]; out[i * 4 + 3] = near[o + 4]; found = true; break; }
    }
    if (found) continue;
    openList ??= table.places.map((g, lp) => [lp, base.places[g]] as [number, WardPlace]).filter(([lp]) => open[lp]);
    let best = Infinity, bestPlace = -1;
    for (const [lp, p] of openList) { const d = Math.hypot(p.E - base.centerE[i], p.N - base.centerN[i]); if (d < best) { best = d; bestPlace = lp; } }
    const km = (best / 1000) * 1.3;
    out[i * 4] = bestPlace; out[i * 4 + 1] = Math.min(255, km); out[i * 4 + 2] = Math.min(255, km * 1.3); out[i * 4 + 3] = Math.min(255, km);
  }
  return out;
}

/**
 * Najbliższy adres każdej komórki wśród placówek widocznych w pytaniu. „Na oddziale” — lista szpitali z oddziałem,
 * „poza” — lista szpitali bez oddziału, „wszędzie” — krótszy czas z obu list.
 */
export function nearestTable(base: Pick<WardBase, "n" | "centerE" | "centerN" | "places">, table: WardTable, matches: WardMatch[], rel: WardRel): NearestTable {
  const active = new Set(matches.map((m) => m.row));
  const open = table.places.map((_, lp) => table.byPlace[lp].some((si) => active.has(table.sites[si][0])));
  if (!table.nearOff || rel === "na") return scanNearest(base, table, table.near, open);
  const off = scanNearest(base, table, table.nearOff, open);
  if (rel === "poza") return off;
  const on = scanNearest(base, table, table.near, open);
  for (let i = 0; i < base.n; i++) if (off[i * 4 + 1] < on[i * 4 + 1]) for (let k = 0; k < 4; k++) on[i * 4 + k] = off[i * 4 + k];
  return on;
}

// ---------- Skala, sumy, rozkład ----------

export type WardMetric = "min" | "km";
export type WardTraffic = "free" | "peak";
export type WardWho = "all" | "pat";
export type WardLevel = "cell" | "gm" | "pw";
export type WardBackground = "time" | "catch";

/** Górne granice stopni skali tła (ostatni: dalej niż próg „daleko”). */
export const TRAVEL_BANDS: Record<WardMetric, number[]> = { min: [10, 20, 30, 45, Infinity], km: [10, 20, 35, 50, Infinity] };
/** Próg „daleko”. */
export const FAR_LIMIT: Record<WardMetric, number> = { min: 45, km: 50 };
/** Progi z wartością na wykresie rozkładu. */
export const DISTRIBUTION_MARKS: Record<WardMetric, number[]> = { min: [10, 20, 30, 45], km: [10, 20, 35, 50] };
/** Przedziały rozkładu: co 2 min (km), ostatni — ponad 90. */
export const DISTRIBUTION_BINS = 45;

export const travelUnit = (metric: WardMetric) => (metric === "km" ? "km" : "min");
export const bandIndex = (value: number, metric: WardMetric) => TRAVEL_BANDS[metric].findIndex((limit) => value <= limit);
export function bandLabel(k: number, metric: WardMetric): string {
  const bands = TRAVEL_BANDS[metric]; const lo = k ? bands[k - 1] : 0; const unit = travelUnit(metric);
  if (bands[k] === Infinity) return `> ${lo} ${unit}`;
  return lo ? `${lo}–${bands[k]} ${unit}` : `≤ ${bands[k]} ${unit}`;
}

export interface TravelSettings { metric: WardMetric; traffic: WardTraffic; who: WardWho }

export const cellValue = (nearest: NearestTable, i: number, s: Pick<TravelSettings, "metric" | "traffic">) =>
  s.metric === "km" ? nearest[i * 4 + 3] : s.traffic === "peak" ? nearest[i * 4 + 2] : nearest[i * 4 + 1];

/** Waga komórki: mieszkańcy albo oczekiwani pacjenci pytania (profil płci i wieku gminy). */
export const cellWeight = (base: Pick<WardBase, "population" | "gmina">, table: Pick<WardTable, "gminaRate">, i: number, who: WardWho) =>
  who === "pat" ? base.population[i] * table.gminaRate[base.gmina[i]] : base.population[i];

export interface UnitSum { weight: number; sum: number; far: number; max: number }
export interface TravelSummary {
  gminy: UnitSum[];
  powiaty: UnitSum[];
  /** Waga w stopniach skali tła. */
  bands: number[];
  total: number;
  mean: number;
  far: number;
  /** Waga w przedziałach rozkładu (co 2 min / km). */
  histogram: Float64Array;
}

export function summarizeTravel(base: Pick<WardBase, "n" | "population" | "gmina" | "gminy" | "powiaty">, table: Pick<WardTable, "gminaRate">, nearest: NearestTable, s: TravelSettings): TravelSummary {
  const unit = (): UnitSum => ({ weight: 0, sum: 0, far: 0, max: 0 });
  const gminy = base.gminy.map(unit), powiaty = base.powiaty.map(unit);
  const bands = TRAVEL_BANDS[s.metric].map(() => 0); const limit = FAR_LIMIT[s.metric];
  const histogram = new Float64Array(DISTRIBUTION_BINS + 1);
  let total = 0, sum = 0, far = 0;
  for (let i = 0; i < base.n; i++) {
    const w = cellWeight(base, table, i, s.who); if (!w) continue;
    const v = cellValue(nearest, i, s); const g = base.gmina[i];
    for (const a of [gminy[g], powiaty[base.gminy[g].powiat]]) { a.weight += w; a.sum += v * w; if (v > limit) a.far += w; if (v > a.max) a.max = v; }
    bands[bandIndex(v, s.metric)] += w; total += w; sum += v * w; if (v > limit) far += w;
    histogram[Math.min(DISTRIBUTION_BINS, Math.max(0, Math.ceil(v / 2) - 1))] += w;  // ostatni: ponad 90
  }
  return { gminy, powiaty, bands, total, mean: total ? sum / total : 0, far, histogram };
}

/** Rozkład skumulowany (%): punkt k = odsetek z dojazdem ≤ 2k min (km); punkt 0 = 0%. */
export function cumulativeShares(histogram: ArrayLike<number>): number[] {
  let total = 0; for (let k = 0; k < histogram.length; k++) total += histogram[k];  // z przedziałem „ponad 90”
  const out = [0]; let c = 0;
  for (let k = 0; k < DISTRIBUTION_BINS; k++) { c += histogram[k]; out.push(total ? (c / total) * 100 : 0); }
  return out;
}

/** Odsetek z dojazdem ≤ v (próg nieparzysty: liniowo między przedziałami). */
export function shareWithin(cumulative: number[], v: number): number {
  const k = v / 2, lo = Math.floor(k), hi = Math.min(cumulative.length - 1, Math.ceil(k));
  if (lo >= cumulative.length - 1) return cumulative[cumulative.length - 1];
  return cumulative[lo] + (cumulative[hi] - cumulative[lo]) * (k - lo);
}

export interface FarUnit { kind: "gm" | "pw"; index: number; name: string; context: string; mean: number; max: number; farShare: number }

/** Jednostki z najdłuższym średnim dojazdem (ranking pod mapą): powiaty albo gminy. */
export function farthestUnits(base: Pick<WardBase, "gminy" | "powiaty">, summary: TravelSummary, level: "gm" | "pw", owNames: Record<string, string>, limit = 10): FarUnit[] {
  const units = level === "gm"
    ? base.gminy.map((g, k) => ({ kind: "gm" as const, index: k, name: g.name, context: powiatLabel(base.powiaty[g.powiat]), a: summary.gminy[k] }))
    : base.powiaty.map((p, k) => ({ kind: "pw" as const, index: k, name: powiatLabel(p), context: owNames[p.kod.slice(0, 2)] ?? "", a: summary.powiaty[k] }));
  return units
    .filter((u) => u.a.weight > 0)
    .map(({ a, ...u }) => ({ ...u, mean: a.sum / a.weight, max: a.max, farShare: a.far / a.weight }))
    .sort((a, b) => b.mean - a.mean)
    .slice(0, limit);
}

// ---------- Panel ----------

/** Oddziały w polu „Oddział”: etykieta i adres (pytanie o cały oddział), w kolejności plików. */
export function wardOptions(questions: Record<string, WardQuestion>): { value: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const q of Object.values(questions)) if (!seen.has(q.ward)) seen.set(q.ward, q.wardLabel);
  return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "pl"));
}

/** Drugie pole: cały oddział, potem warianty (dla dorosłych / dla dzieci), na końcu świadczenia JGP. */
export function questionOptions(questions: Record<string, WardQuestion>, ward: string): { value: string; label: string }[] {
  const rank = (q: WardQuestion) => (q.jLabel ? 2 : q.variant ? 1 : 0);
  return Object.entries(questions)
    .filter(([, q]) => q.ward === ward)
    .sort((a, b) => rank(a[1]) - rank(b[1]))
    .map(([value, q]) => ({ value, label: q.jLabel ?? q.variant ?? "Wszystkie (cały oddział)" }));
}

/** Nazwa oddziału w zdaniu, z wariantem: „chirurgia urazowo-ortopedyczna dla dzieci”. */
export const wardInText = (question: Pick<WardQuestion, "wardLabel" | "variant">) =>
  `${question.wardLabel}${question.variant ? ` ${question.variant.replace(/\s*\(.*\)$/, "")}` : ""}`.toLowerCase();

// ---------- Wyszukiwarka ----------

export const foldText = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");

export interface WardSearchHit { match: WardMatch; site: number; place: WardPlace; value: number }

/** Adresy placówek pytania, w których występują wszystkie słowa zapytania (nazwa, miasto siedziby, adres); od największej, do 8. */
export function searchSites(query: string, matches: WardMatch[], table: Pick<WardTable, "sites" | "places">, base: Pick<WardBase, "places">, limit = 8): WardSearchHit[] {
  const words = foldText(query).split(/[\s,.]+/).filter((w) => w.length >= 2);
  if (!words.length) return [];
  const hits: WardSearchHit[] = [];
  for (const match of matches) for (const si of match.sites) {
    const [, place, share] = table.sites[si]; const p = base.places[table.places[place]];
    const hay = foldText(`${match.provider[0]} ${match.provider[1]} ${p.label}`);
    if (words.every((w) => hay.includes(w))) hits.push({ match, site: si, place: p, value: match.value * share });
  }
  return hits.sort((a, b) => b.match.value - a.match.value).slice(0, limit);
}

/** Województwa (OW NFZ) — nazwy w rankingu i dymkach. */
export const OW_NAMES: Record<string, string> = {
  "01": "dolnośląskie", "02": "kujawsko-pomorskie", "03": "lubelskie", "04": "lubuskie", "05": "łódzkie", "06": "małopolskie",
  "07": "mazowieckie", "08": "opolskie", "09": "podkarpackie", "10": "podlaskie", "11": "pomorskie", "12": "śląskie",
  "13": "świętokrzyskie", "14": "warmińsko-mazurskie", "15": "wielkopolskie", "16": "zachodniopomorskie",
};

/** Województwa według TERYT (dwie pierwsze cyfry kodu powiatu). */
export const TERYT_REGION_NAMES: Record<string, string> = {
  "02": "dolnośląskie", "04": "kujawsko-pomorskie", "06": "lubelskie", "08": "lubuskie", "10": "łódzkie", "12": "małopolskie",
  "14": "mazowieckie", "16": "opolskie", "18": "podkarpackie", "20": "podlaskie", "22": "pomorskie", "24": "śląskie",
  "26": "świętokrzyskie", "28": "warmińsko-mazurskie", "30": "wielkopolskie", "32": "zachodniopomorskie",
};

/**
 * „Kto dokąd”: kolor obszaru każdego adresu (komórki, z których ten adres jest najbliżej). Sąsiednie obszary mają różne
 * kolory: kolorowanie zachłanne grafu sąsiedztwa, od największego obszaru, kolor najrzadziej użyty.
 */
export function catchmentColors(base: Pick<WardBase, "lookup">, nearest: NearestTable, palette: readonly string[]): Map<number, string> {
  const adjacent = new Map<number, Set<number>>(), size = new Map<number, number>();
  const link = (a: number, b: number) => { if (!adjacent.has(a)) adjacent.set(a, new Set()); adjacent.get(a)!.add(b); };
  base.lookup.forEach((i, key) => {
    const a = nearest[i * 4]; size.set(a, (size.get(a) ?? 0) + 1);
    for (const step of [100000, 1]) {
      const j = base.lookup.get(key + step); if (j === undefined) continue;
      const b = nearest[j * 4]; if (a !== b) { link(a, b); link(b, a); }
    }
  });
  const colors = new Map<number, string>(); const used = new Map(palette.map((c) => [c, 0]));
  [...size.keys()].sort((a, b) => size.get(b)! - size.get(a)!).forEach((place) => {
    const taken = new Set([...(adjacent.get(place) ?? [])].map((k) => colors.get(k)));
    const color = palette.filter((c) => !taken.has(c)).sort((x, y) => used.get(x)! - used.get(y)!)[0] ?? palette[place % palette.length];
    colors.set(place, color); used.set(color, used.get(color)! + 1);
  });
  return colors;
}
