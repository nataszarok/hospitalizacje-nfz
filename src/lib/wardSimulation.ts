/**
 * Symulacja zamknięcia na mapie oddziałów (`/szpitale/mapa`): co się stanie, gdy oddział albo cały szpital zniknie.
 * Zasady i słownik miar: docs/mapa-oddzialow-zasady.md (5, 6, 12). Bez zależności od mapy i od Reacta.
 *
 * Wszystkie liczby jednej symulacji mówią o jednej grupie (grupa pacjentów pytania) i jednej zmianie: osoby z tej grupy
 * w komórkach, którym zamknięcie wydłuża dojazd do najbliższego oddziału.
 */
import {
  FAR_LIMIT, farNearest, nearestTable, openPlaceIndex, type NearestTable, type WardBase, type WardFar, type WardGmina, type WardMatch, type WardProviderTuple, type WardQuestion, type WardRel, type WardTable,
} from "@/lib/wardMap";

// ---------- Zamknięcia ----------

/**
 * Zamknięcie: placówka (klucz `OW|NIP`), oddział (`WardQuestion.ward`; `null` — cały szpital) i adres (indeks w `WardBase.places`;
 * `null` — wszystkie adresy). Placówka z kilkoma adresami (np. szpital w Poznaniu i w Kowanówku) zamyka się pod jednym adresem.
 */
export interface WardClosure { provider: string; ward: string | null; place: number | null }

/** Zapis zamknięcia w adresie strony (`zamkniete`): `OW|NIP[:oddział][@adres]`. */
export const closureParam = (closure: WardClosure) =>
  `${closure.provider}${closure.ward ? `:${closure.ward}` : ""}${closure.place !== null ? `@${closure.place}` : ""}`;

export function parseClosure(value: string): WardClosure | null {
  const match = /^(\d{2}\|\d+)(?::([a-z0-9_]+))?(?:@(\d+))?$/.exec(value);
  if (!match) return null;
  return { provider: match[1], ward: match[2] ?? null, place: match[3] !== undefined ? Number(match[3]) : null };
}

export const sameClosure = (a: WardClosure, b: WardClosure) => a.provider === b.provider && a.ward === b.ward && a.place === b.place;

/** Czy zamknięcie obejmuje adres placówki w pytaniu: cały szpital albo oddział tego pytania, wszystkie adresy albo ten adres. */
export const closes = (closure: WardClosure, provider: string, question: Pick<WardQuestion, "ward">, place: number) =>
  closure.provider === provider && (closure.ward === null || closure.ward === question.ward) && (closure.place === null || closure.place === place);

/** Adresy pytania (indeksy `table.sites`) zamknięte w symulacji. */
export function closedSites(question: WardQuestion, table: Pick<WardTable, "sites" | "places">, providers: WardProviderTuple[], closures: WardClosure[]): Set<number> {
  const out = new Set<number>();
  if (!closures.length) return out;
  table.sites.forEach(([row, lp], si) => {
    const provider = providers[question.rows[row][0]][3]; const place = table.places[lp];
    if (closures.some((c) => closes(c, provider, question, place))) out.add(si);
  });
  return out;
}

// ---------- Grupa pacjentów ----------

const AGES = ["0–17", "18–44", "45–64", "65+"];

export interface PatientGroup {
  /** Grupy płeć × wiek (0–3 mężczyźni, 4–7 kobiety; wiek jak `AGES`). */
  groups: number[];
  /** Np. „kobiety 18–44”, „osoby 45–64, 65+, mężczyźni 18–44”, „mieszkańcy”. */
  label: string;
  /** Odsetek hospitalizacji pytania w Polsce, który przypada na grupę. */
  pct: number;
  /** Udział grupy w ludności gminy (indeks gminy). */
  share: Float32Array;
  /** „porodów” albo „hospitalizacji”. */
  unit: string;
}

/**
 * Grupa pacjentów pytania: najmniejszy zestaw grup płeć × wiek, który daje ≥ 80% hospitalizacji pytania w Polsce.
 * Sześć lub więcej z ośmiu grup — wszyscy mieszkańcy (100%).
 */
export function patientGroup(question: Pick<WardQuestion, "profile" | "ward">, gminy: Pick<WardGmina, "groups" | "population">[]): PatientGroup {
  const total = question.profile.reduce((s, v) => s + v, 0) || 1;
  const order = question.profile.map((v, k) => [k, v]).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  let groups: number[] = []; let acc = 0;
  for (const [k, v] of order) { if (acc >= 0.8 * total) break; groups.push(k); acc += v; }
  let label: string;
  if (groups.length >= 6) { groups = [0, 1, 2, 3, 4, 5, 6, 7]; acc = total; label = "mieszkańcy"; }
  else {
    const both = AGES.map((_, a) => groups.includes(a) && groups.includes(a + 4));
    const ages = (list: number[]) => list.map((a) => AGES[a]).join(", ");
    const bothAges = AGES.map((_, a) => a).filter((a) => both[a]);
    const women = groups.filter((k) => k >= 4 && !both[k - 4]).map((k) => k - 4).sort((a, b) => a - b);
    const men = groups.filter((k) => k < 4 && !both[k]).sort((a, b) => a - b);
    label = [bothAges.length ? `osoby ${ages(bothAges)}` : "", women.length ? `kobiety ${ages(women)}` : "", men.length ? `mężczyźni ${ages(men)}` : ""].filter(Boolean).join(", ");
  }
  const share = new Float32Array(gminy.length);
  gminy.forEach((g, k) => { share[k] = g.population ? groups.reduce((s, j) => s + g.groups[j], 0) / g.population : 0; });
  return { groups, label, pct: Math.round((acc / total) * 100), share, unit: question.ward === "porody" ? "porodów" : "hospitalizacji" };
}

// ---------- Wynik zamknięcia ----------

/** Spadek wyboru szpitala z czasem dojazdu (model „dokąd pojadą”): exp(−0,08 · 10 min) ≈ 0,45. */
export const CHOICE_BETA = 0.08;
/** Zamknięcie wydłuża dojazd komórki, gdy różnica przekracza 0,4 min (zaokrąglenie minut w tabeli). */
const LONGER = 0.4;
/** Najbardziej dotknięta gmina: co najmniej tyle osób z grupy z dalszą drogą. */
const WORST_MIN_PEOPLE = 100;

export interface Receiver {
  /** Adres lokalny pytania. */
  place: number;
  /** Placówka, która zostaje pod adresem (nazwa) albo adres. */
  name: string;
  /** Miasto adresu. */
  city: string;
  /** Hospitalizacje placówki pod tym adresem dziś (rok danych). */
  current: number;
  /** Hospitalizacje, które przybędą. */
  added: number;
  /** Oddział innego podmiotu pod tym samym adresem co zamknięty. */
  sameAddress: boolean;
  /** Łóżka oddziału pod adresem (RPWDL; 0 = brak danych). */
  beds: number;
}

export interface GminaChange { gmina: number; people: number; before: number; after: number }

export interface ClosureImpact {
  group: PatientGroup;
  /** Hospitalizacje zamkniętych placówek w pytaniu (rok danych). */
  moved: number;
  /** Część `moved`, którą przejmie oddział innego podmiotu pod tym samym adresem. */
  sameAddress: number;
  /** Miejscowości zamkniętych adresów. */
  closedCities: string[];
  /** Osoby z grupy pacjentów, którym zamknięcie wydłuża dojazd. */
  affected: number;
  /** Oczekiwani pacjenci rocznie z tych komórek (płeć i wiek mieszkańców × krajowy wskaźnik pytania). */
  expected: number;
  /** Średni dojazd grupy przed i po zmianie, min: bez korków i w szczycie. */
  before: number;
  after: number;
  beforePeak: number;
  afterPeak: number;
  /** Osoby z grupy, które po zmianie mają ponad 45 min, a wcześniej najwyżej 45 (bez korków; w szczycie). */
  newFar: number;
  newFarPeak: number;
  /** Gminy z dalszą drogą (co najmniej 1 osoba z grupy), od największego wzrostu średniego dojazdu. */
  gminy: GminaChange[];
  worst: GminaChange | null;
  /** Dokąd pojadą pacjenci: od największego przyrostu. */
  receivers: Receiver[];
}

const cityOf = (label: string) => label.split(",").pop()!.trim();

/**
 * Wynik zamknięcia w pytaniu (zasady 5): porównuje najbliższy oddział przed zmianą i po niej, w grupie pacjentów pytania.
 * „Dokąd pojadą”: najpierw oddział innego podmiotu pod tym samym adresem (cały wolumen tego adresu); reszta według modelu wyboru
 * szpitala — mieszkańcy komórki wybierają spośród K najbliższych adresów z prawdopodobieństwem ∝ łóżka × exp(−β · minuty).
 * Pacjenci, którzy wybierali zamknięty adres, dzielą się między otwarte adresy z listy komórki w tych samych proporcjach
 * (gdy żadnego nie ma — między K najbliższych otwartych adresów z siatki `farTable`; bez siatki — najbliższy otwarty adres). Liczby przeskalowane do hospitalizacji zamkniętych placówek.
 */
export function closureImpact(base: WardBase, table: WardTable, question: WardQuestion, matches: WardMatch[], rel: WardRel, closed: Set<number>,
  nearest?: { before: NearestTable; after: NearestTable }, farTable: WardFar | null = null): ClosureImpact {
  const group = patientGroup(question, base.gminy);
  const before = nearest?.before ?? nearestTable(base, table, matches, rel);
  const after = nearest?.after ?? nearestTable(base, table, matches, rel, closed, farTable);
  const far = FAR_LIMIT.min;
  let affected = 0, sb = 0, sa = 0, sbp = 0, sap = 0, newFar = 0, newFarPeak = 0, expected = 0;
  const byGmina = new Map<number, { w: number; b: number; a: number }>();
  for (let i = 0; i < base.n; i++) {
    const b = before[i * 4 + 1], a = after[i * 4 + 1];
    if (!(a > b + LONGER)) continue;
    const g = base.gmina[i]; const pop = base.population[i];
    expected += pop * table.gminaRate[g];
    const w = pop * group.share[g]; if (!w) continue;
    const bp = before[i * 4 + 2], ap = after[i * 4 + 2];
    affected += w; sb += b * w; sa += a * w; sbp += bp * w; sap += ap * w;
    if (a > far && b <= far) newFar += w;
    if (ap > far && bp <= far) newFarPeak += w;
    const acc = byGmina.get(g) ?? { w: 0, b: 0, a: 0 }; acc.w += w; acc.b += b * w; acc.a += a * w; byGmina.set(g, acc);
  }

  // Wolumen zamkniętych adresów (`closed` — indeksy `table.sites`).
  const active = new Map(matches.map((m) => [m.row, m]));
  const openSite = (si: number) => active.has(table.sites[si][0]) && !closed.has(si);
  const openAt = (lp: number) => table.byPlace[lp].filter(openSite);
  let moved = 0; const cities = new Set<string>(); const movedAt = new Map<number, number>();
  for (const m of matches) for (const si of m.sites) {
    if (!closed.has(si)) continue;
    const [, lp, share] = table.sites[si]; const v = m.value * share;
    moved += v; cities.add(cityOf(base.places[table.places[lp]].label));
    movedAt.set(lp, (movedAt.get(lp) ?? 0) + v);
  }
  let sameAddress = 0; const direct = new Map<number, number>();
  movedAt.forEach((v, lp) => { if (openAt(lp).length) { sameAddress += v; direct.set(lp, v); } });

  // Łóżka adresu: suma placówek pod adresem; bez danych — mediana adresów z łóżkami.
  const bedsRaw = table.places.map((_, lp) => table.byPlace[lp].reduce((s, si) => s + (table.sites[si][4] ?? 0), 0));
  const known = bedsRaw.filter((b) => b > 0).sort((a, b) => a - b);
  const median = known.length ? known[known.length >> 1] : 20;
  const bedsAt = (lp: number) => bedsRaw[lp] || median;

  const closedPlaces = new Set([...movedAt.keys()].filter((lp) => !openAt(lp).length));
  const flows = new Map<number, number>();
  const lists = [table.near, ...(rel === "all" && table.nearOff ? [table.nearOff] : [])].map((near) => ({ near, view: new DataView(near.buffer, near.byteOffset, near.byteLength) }));
  const isOpen = new Map<number, boolean>();
  const placeOpen = (lp: number) => { let v = isOpen.get(lp); if (v === undefined) { v = openAt(lp).length > 0; isOpen.set(lp, v); } return v; };
  const openIndex = farTable ? openPlaceIndex(table.places, base.places.length, placeOpen) : null;
  if (closedPlaces.size) for (let i = 0; i < base.n; i++) {
    const patients = base.population[i] * table.gminaRate[base.gmina[i]]; if (!patients) continue;
    let all = 0, lost = 0; const alt = new Map<number, number>(); const seen = new Set<number>();
    for (const { near, view } of lists) for (let k = 0; k < table.K; k++) {
      const o = (i * table.K + k) * 5;
      if (near[o + 2] === 255 && near[o + 3] === 255) continue;
      const lp = view.getUint16(o, true); if (seen.has(lp)) continue; seen.add(lp);
      const closedHere = closedPlaces.has(lp); if (!closedHere && !placeOpen(lp)) continue;
      const u = bedsAt(lp) * Math.exp(-CHOICE_BETA * near[o + 2]); all += u;
      if (closedHere) lost += u; else alt.set(lp, u);
    }
    if (!lost) continue;
    if (!alt.size && farTable && openIndex) for (const a of farNearest(farTable, table, table.near, i, openIndex, table.K)) alt.set(a.place, bedsAt(a.place) * Math.exp(-CHOICE_BETA * a.min));
    const share = (patients * lost) / all; const altSum = [...alt.values()].reduce((s, u) => s + u, 0);
    if (altSum) alt.forEach((u, lp) => flows.set(lp, (flows.get(lp) ?? 0) + (share * u) / altSum));
    else { const lp = after[i * 4]; if (lp >= 0) flows.set(lp, (flows.get(lp) ?? 0) + share); }
  }
  const flowTotal = [...flows.values()].reduce((s, v) => s + v, 0); const viaFlows = moved - sameAddress;
  const receivers: Receiver[] = [...new Set([...flows.keys(), ...direct.keys()])].map((lp) => {
    const sites = openAt(lp); const label = base.places[table.places[lp]].label;
    const owner = sites.length ? active.get(table.sites[sites[0]][0]) : undefined;
    const current = sites.reduce((s, si) => s + (active.get(table.sites[si][0])?.value ?? 0) * table.sites[si][2], 0);
    const added = (direct.get(lp) ?? 0) + (flowTotal ? (viaFlows * (flows.get(lp) ?? 0)) / flowTotal : 0);
    return { place: lp, name: owner ? owner.provider[0] : label, city: cityOf(label), current, added, sameAddress: direct.has(lp), beds: bedsRaw[lp] };
  }).filter((r) => r.added > 0).sort((a, b) => b.added - a.added);

  const gminy = [...byGmina.entries()].map(([gmina, a]) => ({ gmina, people: a.w, before: a.b / a.w, after: a.a / a.w }))
    .filter((g) => g.people >= 1).sort((x, y) => (y.after - y.before) - (x.after - x.before));
  const worst = gminy.find((g) => g.people >= WORST_MIN_PEOPLE) ?? null;
  const mean = (s: number) => (affected ? s / affected : 0);
  return {
    group, moved, sameAddress, closedCities: [...cities], affected, expected,
    before: mean(sb), after: mean(sa), beforePeak: mean(sbp), afterPeak: mean(sap), newFar, newFarPeak, gminy, worst, receivers,
  };
}

/**
 * Porównanie oczekiwanych pacjentów obszaru z wolumenem zamkniętego oddziału (zasady 6): dwie różne liczby, zdanie mówi,
 * co wynika z ich porównania.
 */
export function expectedComparison(impact: Pick<ClosureImpact, "expected" | "moved">): "more" | "less" | "same" {
  const ratio = impact.moved ? impact.expected / impact.moved : 1;
  return ratio < 0.8 ? "more" : ratio > 1.25 ? "less" : "same";
}
