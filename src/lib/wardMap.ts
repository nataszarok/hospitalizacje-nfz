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
  /** Województwa (kolejność TERYT): geometria jak gmin — tylko do rysowania granic. */
  regions: number[][][][];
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

/** „Gdzie rozliczone”: tylko na oddziale albo wszystkie (także poza oddziałem). */
export type WardRel = "na" | "all";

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
  /** Kody oddziałów pytania w umowach NFZ, np. 4570. */
  codes?: string[];
  /** Pytanie o świadczenia: grupy JGP, które liczymy. */
  jgp?: string[];
  /** Pytanie o świadczenia: liczymy tylko hospitalizacje z tych zakresów umów NFZ (np. endoprotezy finansowane odrębnie). */
  contracts?: string[];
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

/**
 * Adres pytania: wiersz placówki, adres lokalny (indeks w `places`), udział wolumenu placówki, rodzaj (0 RPWDL, 1 adres szpitala,
 * 2 punkt miasta), łóżka oddziału pod adresem z RPWDL (0 = brak danych; symulacja „dokąd pojadą”).
 */
export type WardSiteTuple = [row: number, place: number, share: number, kind: 0 | 1 | 2, beds: number];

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
  /** Kontur Polski w Mercatorze 0 (wypełnienie lądu pod tłem). */
  land: MercatorPoint[][];
  /** Województwa w Mercatorze 0: wielokąty → pierścienie (białe granice, jak mapa katalogu `/szpitale`). */
  regions: MercatorPoint[][][];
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
    land: file.country.flatMap((poly) => poly.map(toMercatorRing)),
    regions: file.regions.map((geometry) => geometry.flatMap((poly) => poly.map(toMercatorRing))),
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

/**
 * Dojazd z siatki 3 × 3 km do dalszych adresów (`far.bin.gz`, scripts/ward_map/far_table.py): potrzebny w symulacji, gdy zamknięte
 * są wszystkie K najbliższe adresy komórki. Dla oczka: po 24 najbliższe adresy każdego pytania (razem bez powtórzeń).
 */
export interface WardFar {
  /** Komórka → oczko siatki. */
  square: Uint16Array;
  /** Wpisy oczka k: od `start[k]` do `start[k + 1]`. */
  start: Uint32Array;
  /** Wpis: adres (indeks `WardBase.places`), min bez korków, o ile min dłużej w szczycie, km (255 = 255 i więcej). */
  place: Uint16Array;
  minutes: Uint8Array;
  peakExtra: Uint8Array;
  km: Uint8Array;
}

/**
 * Plik binarny (little-endian): u32 liczba oczek n, u32 liczba wpisów m, u32 bok oczka (m), n × u32 numer oczka
 * (⌊E / bok⌋ × 10 000 + ⌊N / bok⌋), n × u16 liczba wpisów, m × u16 adres (różnica w oczku), potem trzy płaszczyzny m × u8:
 * minuty, dodatek w szczycie, km. Wartość = różnica (mod 256) wobec poprzedniego oczka z tym samym adresem.
 */
export function decodeWardFar(buffer: ArrayBuffer, base: Pick<WardBase, "n" | "centerE" | "centerN" | "places">): WardFar {
  const view = new DataView(buffer); const n = view.getUint32(0, true), m = view.getUint32(4, true), grid = view.getUint32(8, true);
  if (buffer.byteLength !== 12 + n * 6 + m * 5) throw new Error("Siatka dojazdu: zła długość pliku.");
  const index = new Map<number, number>(); const start = new Uint32Array(n + 1);
  for (let k = 0; k < n; k++) { index.set(view.getUint32(12 + k * 4, true), k); start[k + 1] = start[k] + view.getUint16(12 + n * 4 + k * 2, true); }
  const square = new Uint16Array(base.n);
  for (let i = 0; i < base.n; i++) {
    const k = index.get(Math.floor(base.centerE[i] / grid) * 10000 + Math.floor(base.centerN[i] / grid));
    if (k === undefined) throw new Error("Siatka dojazdu nie pasuje do komórek mapy.");
    square[i] = k;
  }
  const place = new Uint16Array(m); const at = 12 + n * 6;
  const planes = [0, 1, 2].map((p) => new Uint8Array(buffer.slice(at + m * (2 + p), at + m * (3 + p))));
  const last = planes.map(() => new Uint8Array(base.places.length));
  for (let k = 0; k < n; k++) {
    let current = 0;
    for (let e = start[k]; e < start[k + 1]; e++) {
      current += view.getUint16(at + e * 2, true); place[e] = current;
      if (current >= base.places.length) throw new Error("Siatka dojazdu nie pasuje do adresów mapy.");
      planes.forEach((plane, p) => { last[p][current] += plane[e]; plane[e] = last[p][current]; });
    }
  }
  return { square, start, place, minutes: planes[0], peakExtra: planes[1], km: planes[2] };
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
    // Pytanie o oddział: „na oddziale” = szpitale z oddziałem (wszystkie jego hospitalizacje); „wszystkie” = także szpitale
    // bez oddziału, które rozliczają typowe świadczenia oddziału na innym oddziale.
    const onGroup: WardDotGroup = question.kidsWard && flag !== 2 ? "mid" : "on";
    if (!question.tJ?.length || rel === "na" || all > 0) return { value: all, group: onGroup };
    return { value: off, group: "out" };
  }
  // Pytanie o świadczenia: „na oddziale” = rozliczone na oddziale; „wszystkie” = na dowolnym oddziale szpitala.
  if (rel === "na") return { value: on, group: "on" };
  return { value: on + off, group: on > 0 ? "on" : all > 0 ? "mid" : "out" };
}

/** Treść dymku placówki: liczba kropki, jej część i podział na oddziały. */
export interface FacilityBreakdown {
  /** Co znaczy liczba kropki: hospitalizacje oddziału, świadczenia pytania albo typowe świadczenia szpitala bez oddziału. */
  kind: "ward" | "services" | "typical";
  value: number;
  /** Ile z `value` to typowe świadczenia oddziału (tylko `ward`). */
  typical: number | null;
  /** Szpital ma w umowie kod oddziału, ale nie ma oddziału: brak w rejestrze i umowa tylko planowa albo jednego dnia. */
  plannedOnly: boolean;
  /** Oddziały: `parts` — składniki `value` (suma równa `value`), `elsewhere` — te same świadczenia poza `value`. Kod `null` = pozostałe oddziały. */
  split: { kind: "parts" | "elsewhere"; total: number; rows: [ward: string | null, count: number][] } | null;
}

/**
 * Rozbicie liczby placówki w dymku. Liczba kropki szpitala z oddziałem to wszystkie hospitalizacje oddziału, więc typowe świadczenia
 * z innych oddziałów do niej nie wchodzą: dymek pokazuje je osobno. Plik ma 3 największe oddziały, reszta to „pozostałe”.
 */
export function facilityBreakdown(question: WardQuestion, row: WardRow, rel: WardRel): FacilityBreakdown {
  const [, on, off, all, top] = row; const own = new Set(question.codes ?? []);
  const { value } = evaluateRow(question, row, rel);
  const split = (kind: "parts" | "elsewhere", total: number, wards: [string, number][]) => {
    if (total < 1 || (!wards.length && kind === "parts")) return null;
    const rest = total - wards.reduce((sum, [, count]) => sum + count, 0);
    return { kind, total, rows: [...wards, ...(rest > 0 ? [[null, rest] as [null, number]] : [])] };
  };
  const others = top.filter(([ward]) => !own.has(ward));
  // Kod oddziału w umowie, ale bez hospitalizacji na oddziale: ward_counts.py nie uznał go za oddział (brak w rejestrze, umowa tylko planowa).
  const plannedOnly = all === 0 && others.length < top.length;
  if (question.jLabel) return { kind: "services", plannedOnly, value, typical: null, split: rel === "na" ? split("elsewhere", off, others) : split("parts", value, top) };
  if (all > 0) return { kind: "ward", plannedOnly, value, typical: question.tJ?.length ? on : null, split: split("elsewhere", off, others) };
  return { kind: "typical", plannedOnly, value, typical: null, split: split("parts", value, top) };
}

export interface WardMatch {
  row: number;
  provider: WardProviderTuple;
  value: number;
  group: WardDotGroup;
  /** Adresy placówki w pytaniu (indeksy `table.sites`). */
  sites: number[];
}

/** Największa liczba hospitalizacji placówki w pytaniu: górna granica filtra „Min. hospitalizacji” (zawsze zostaje co najmniej jedna placówka). */
export const maxFacilityValue = (question: WardQuestion, rel: WardRel) =>
  question.rows.reduce((max, row) => Math.max(max, evaluateRow(question, row, rel).value), 1);

/**
 * Placówki widoczne w pytaniu, od największej. `min`: filtr „Min. hospitalizacji” — liczba kropki (hospitalizacje placówki w pytaniu
 * w roku danych) co najmniej tyle; 1 = bez progu.
 */
export function questionMatches(question: WardQuestion, table: Pick<WardTable, "byRow">, providers: WardProviderTuple[], rel: WardRel, min = 1): WardMatch[] {
  return question.rows
    .map((row, ri) => ({ row: ri, provider: providers[row[0]], ...evaluateRow(question, row, rel), sites: table.byRow[ri] ?? [] }))
    .filter((match) => match.value >= Math.max(1, min))
    .sort((a, b) => b.value - a.value);
}

/** Placówki i hospitalizacje pytania według grupy kropki (wszystkie grupy, niezależnie od „Gdzie rozliczone” w panelu). */
export interface FacilityStat { group: WardDotGroup; count: number; value: number }

/**
 * Ile placówek i hospitalizacji jest w każdej grupie: przy pytaniu z wyborem „Gdzie rozliczone” liczymy jak dla „Wszystkie”
 * (szpitale z oddziałem i bez niego), inaczej jak w pytaniu. Wartość jak wielkość kropki: szpital z oddziałem — wszystkie
 * hospitalizacje oddziału, szpital bez oddziału — typowe świadczenia oddziału (pytanie o świadczenia: hospitalizacje tych grup JGP).
 * Kolejność grup: on, mid, out; grupy bez placówek pomijamy. `min` i `shown`: filtr „Min. hospitalizacji” przy wybranym „Gdzie
 * rozliczone” — placówkę widoczną na mapie oceniamy po liczbie jej kropki, pozostałe po liczbie z tej tabeli.
 */
export function facilityStats(question: WardQuestion, min = 1, shown: WardRel = "all"): FacilityStat[] {
  const rel: WardRel = hasRelChoice(question) ? "all" : question.rel;
  const acc: Record<WardDotGroup, FacilityStat> = { on: { group: "on", count: 0, value: 0 }, mid: { group: "mid", count: 0, value: 0 }, out: { group: "out", count: 0, value: 0 } };
  for (const row of question.rows) {
    const { value, group } = evaluateRow(question, row, rel);
    if (value < 1 || (evaluateRow(question, row, shown).value || value) < min) continue;
    acc[group].count += 1; acc[group].value += value;
  }
  return [acc.on, acc.mid, acc.out].filter((stat) => stat.count > 0);
}

// ---------- Najbliższy adres ----------

/** Na komórkę 4 liczby: adres lokalny, min bez korków, min w szczycie, km. */
export type NearestTable = Float32Array;

/** Adres spoza listy K najbliższych komórki, z czasem z siatki 3 km. */
export interface FarAddress { place: number; min: number; peak: number; km: number }

const median = (values: number[]) => { const s = [...values].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** Adresy otwarte dla `farNearest`: indeks `WardBase.places` → adres lokalny pytania, −1 = zamknięty albo spoza pytania. */
export function openPlaceIndex(places: number[], total: number, open: (local: number) => boolean): Int16Array {
  const out = new Int16Array(total).fill(-1);
  places.forEach((global, local) => { if (open(local)) out[global] = local; });
  return out;
}

/**
 * Najbliższe otwarte adresy komórki (najwyżej `count`), gdy zamknięte są wszystkie z jej listy K. Czas z oczka siatki 3 km
 * + korekta komórki: mediana różnicy (czas komórki − czas oczka) dla adresów z listy, bo te czasy znamy dokładnie. Adres spoza
 * listy nie może być bliżej niż ostatni na liście. Dokładność: `far_table.py --check` (średni błąd poniżej 1 min).
 * Pusty wynik: zamknięto wszystkie adresy zapisane w oczku (24 najbliższe).
 */
export function farNearest(far: WardFar, table: Pick<WardTable, "K" | "places">, near: Uint8Array, cell: number, open: Int16Array, count = 1): FarAddress[] {
  const { K, places } = table; const s = far.square[cell];
  const known = new Map<number, number>(); let furthest = 0;
  for (let k = 0; k < K; k++) {
    const o = (cell * K + k) * 5;
    if (near[o + 2] === 255) continue;
    known.set(places[near[o] | (near[o + 1] << 8)], o); furthest = near[o + 2];
  }
  const shift: number[][] = [[], [], []]; const best: number[] = [];
  for (let e = far.start[s]; e < far.start[s + 1]; e++) {
    const min = far.minutes[e]; const o = known.get(far.place[e]);
    if (min === 255) continue;
    if (o !== undefined) { shift[0].push(near[o + 2] - min); shift[1].push(near[o + 3] - min - far.peakExtra[e]); shift[2].push(near[o + 4] - far.km[e]); }
    if (open[far.place[e]] < 0 || (best.length === count && min >= far.minutes[best[count - 1]])) continue;
    let j = best.length; while (j > 0 && far.minutes[best[j - 1]] > min) j--;
    best.splice(j, 0, e); if (best.length > count) best.pop();
  }
  const [dMin, dPeak, dKm] = shift.map((values) => (values.length ? median(values) : 0));
  const clamp = (value: number, low: number) => Math.min(255, Math.max(low, value));
  return best.map((e) => {
    const min = clamp(far.minutes[e] + dMin, furthest);
    return { place: open[far.place[e]], min, peak: clamp(far.minutes[e] + far.peakExtra[e] + dPeak, min), km: clamp(far.km[e] + dKm, 0) };
  });
}

/** Czy adres lokalny jest otwarty: ma placówkę widoczną w filtrze „Gdzie rozliczone”, której symulacja nie zamyka. */
function openPlaces(table: WardTable, matches: WardMatch[], closed?: Set<number>): boolean[] {
  const active = new Set(matches.map((m) => m.row));
  return table.places.map((_, lp) => table.byPlace[lp].some((si) => active.has(table.sites[si][0]) && !closed?.has(si)));
}

/**
 * Czy dojazd wymaga siatki `far`: jest komórka, w której żaden adres z listy K najbliższych nie jest otwarty — zamknięty w symulacji
 * albo pominięty przez filtr „Min. hospitalizacji” (`filtered`).
 */
export function needsFar(table: WardTable, matches: WardMatch[], rel: WardRel, closed: Set<number>, filtered = false): boolean {
  if (!closed.size && !filtered) return false;
  const open = openPlaces(table, matches, closed); const { K } = table;
  return [table.near, ...(rel === "all" && table.nearOff ? [table.nearOff] : [])].some((near) => {
    for (let c = 0; c < near.length; c += K * 5) {
      let listed = false, found = false;
      for (let k = 0; !found && k < K; k++) {
        const o = c + k * 5;
        if (near[o + 2] === 255 && near[o + 3] === 255) continue;
        listed = true; found = open[near[o] | (near[o + 1] << 8)];
      }
      if (listed && !found) return true;
    }
    return false;
  });
}

/**
 * Najbliższy otwarty adres w liście K najbliższych. Komórka bez otwartego adresu na liście: trasa z siatki 3 km (`far`).
 * Linia prosta × 1,3 przy 60 km/h zostaje tylko, gdy nie ma siatki albo zamknięto wszystkie 24 adresy oczka.
 */
function scanNearest(base: Pick<WardBase, "n" | "centerE" | "centerN" | "places">, table: Pick<WardTable, "K" | "places">, near: Uint8Array, open: boolean[], far: WardFar | null): NearestTable {
  const { K } = table; const out = new Float32Array(base.n * 4);
  const view = new DataView(near.buffer, near.byteOffset, near.byteLength);
  let openList: [number, WardPlace][] | null = null;
  const openIndex = far ? openPlaceIndex(table.places, base.places.length, (lp) => open[lp]) : null;
  for (let i = 0; i < base.n; i++) {
    let found = false;
    for (let k = 0; k < K; k++) {
      const o = (i * K + k) * 5; const place = view.getUint16(o, true);
      if (near[o + 2] === 255 && near[o + 3] === 255) continue;
      if (open[place]) { out[i * 4] = place; out[i * 4 + 1] = near[o + 2]; out[i * 4 + 2] = near[o + 3]; out[i * 4 + 3] = near[o + 4]; found = true; break; }
    }
    if (found) continue;
    const a = far && openIndex ? farNearest(far, table, near, i, openIndex)[0] : undefined;
    if (a) { out[i * 4] = a.place; out[i * 4 + 1] = a.min; out[i * 4 + 2] = a.peak; out[i * 4 + 3] = a.km; continue; }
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
 * „wszystkie” — krótszy czas z list szpitali z oddziałem i bez oddziału. `closed`: adresy (indeksy `table.sites`) zamknięte w symulacji.
 * `far`: siatka dojazdu do dalszych adresów (potrzebna, gdy `needsFar`).
 */
export function nearestTable(base: Pick<WardBase, "n" | "centerE" | "centerN" | "places">, table: WardTable, matches: WardMatch[], rel: WardRel, closed?: Set<number>, far: WardFar | null = null): NearestTable {
  const open = openPlaces(table, matches, closed);
  if (!table.nearOff || rel === "na") return scanNearest(base, table, table.near, open, far);
  const off = scanNearest(base, table, table.nearOff, open, far);
  const on = scanNearest(base, table, table.near, open, far);
  for (let i = 0; i < base.n; i++) if (off[i * 4 + 1] < on[i * 4 + 1]) for (let k = 0; k < 4; k++) on[i * 4 + k] = off[i * 4 + k];
  return on;
}

// ---------- Skala, sumy, rozkład ----------

export type WardMetric = "min" | "km";
export type WardTraffic = "free" | "peak";
export type WardWho = "all" | "pat";
/** Jednostka tła. `auto`: średnie gmin w widoku kraju, po przybliżeniu siatka komórek. */
export type WardLevel = "auto" | "cell" | "gm" | "pw";
/** Od tego przybliżenia `auto` pokazuje siatkę, a kropki stoją dokładnie pod adresami (ok. jedno województwo na szerokość mapy). */
export const DETAIL_ZOOM = 8;
/**
 * Jednostka, którą mapa naprawdę rysuje. Próg z suwaka rozkładu (`reach`) liczymy w komórkach, więc `auto` pokazuje wtedy siatkę:
 * obszar na mapie zgadza się z odsetkiem pod wykresem.
 */
export const shownLevel = (level: WardLevel, zoom: number | null, reach: number | null): Exclude<WardLevel, "auto"> =>
  (level !== "auto" ? level : reach !== null || (zoom !== null && zoom >= DETAIL_ZOOM) ? "cell" : "gm");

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

/** Które oddziały liczy mapa (strona „O danych”): kody NFZ, placówki z oddziałem i bez niego, zakresy z grupami JGP. */
export interface WardRule { ward: string; label: string; codes: string[]; withWard: number; without: number; scopes: { label: string; jgp: string[]; contracts?: string[] }[] }

export function wardRules(questions: Record<string, WardQuestion>): WardRule[] {
  return wardOptions(questions).map(({ value, label }) => {
    const main = questions[value]; const has = (row: WardRow) => row[3] > 0;
    return {
      ward: value, label, codes: main.codes ?? [], withWard: main.rows.filter(has).length, without: main.rows.filter((row) => !has(row) && row[1] + row[2] > 0).length,
      scopes: Object.values(questions).filter((q) => q.ward === value && q.jLabel && q.jgp?.length && q !== main).map((q) => ({ label: q.jLabel!, jgp: q.jgp!, ...(q.contracts?.length ? { contracts: q.contracts } : {}) })),
    };
  });
}

/** Nazwa oddziału w zdaniu, z wariantem: „chirurgia urazowo-ortopedyczna dla dzieci”. */
/** Źródła mapy oddziałów (strona mapy i strona główna). */
export const wardMapSource = (year: number) => `Hospitalizacje: NFZ ${year}; adresy oddziałów: RPWDL; ludność: spis 2021 i GUS BDL; czas dojazdu: OSRM`;

export const wardInText = (question: Pick<WardQuestion, "wardLabel" | "variant">) =>
  `${question.wardLabel}${question.variant ? ` ${question.variant.replace(/\s*\(.*\)$/, "")}` : ""}`.toLowerCase();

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
