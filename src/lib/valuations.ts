/** Katalog wycen JGP z `scripts/build_valuations.py` (punkty za grupę). */
export const VALUATIONS_PATH = "/data/wyceny_jgp_2025.json.gz";

export interface JgpValuation {
  kod_jgp: string;
  kod_produktu?: string;
  pkt_hospitalizacja: number | null;
  pkt_hospitalizacja_planowa?: number | null;
  pkt_jeden_dzien?: number | null;
  dni_finansowane_grupa?: number | null;
  pkt_przyjecie_wypis_ten_sam_dzien?: number | null;
  pkt_hospitalizacja_1_dniowa?: number | null;
  pkt_hospitalizacja_2_dniowa?: number | null;
  pkt_osobodzien_ponad_ryczalt?: number | null;
}

/** Zmiana wyceny (wersja katalogu CGM, od 2017 r.): grupa ma od miesiąca `od` inną stawkę główną albo jest nowa. */
export interface JgpValuationChange {
  kod_jgp: string;
  /** Pierwszy dzień miesiąca wejścia w życie „RRRR-MM-01”. */
  od: string;
  pkt_hospitalizacja: number;
  /** Stawka przed zmianą; `null` — grupa nowa. Przed X 2017 punkty w starej skali (ok. 52 zł za punkt). */
  pkt_przed: number | null;
}

/** Plik w formacie krotek: kolejność wartości w wierszu jak w `fields`. */
export interface ValuationsFile {
  version: 2;
  year: string;
  source: string;
  fields: (keyof JgpValuation)[];
  rows: (string | number | null)[][];
  /** Zmiany wycen od 2017 r. (wersje katalogu CGM), krotki w kolejności `fields`. */
  changes?: {
    fields: (keyof JgpValuationChange)[]; source: string; rows: (string | number | null)[][];
    /** Miesiące grupy w katalogu CGM („RRRR-MM”, `null` = do dziś); tylko grupy, których nie było przez cały okres. */
    periods?: Record<string, [string, string | null][]>;
    /** Zmiana wartości punktu (X 2017): stawki w starej skali tuż przed nią. */
    scale?: { od: string; przed: Record<string, number> } | null;
  };
}

/** Zamienia krotki z pliku na rekordy z nazwanymi polami. */
export function decodeValuations(file: ValuationsFile): JgpValuation[] {
  return file.rows.map((row) => Object.fromEntries(file.fields.map((field, i) => [field, row[i] ?? null])) as unknown as JgpValuation);
}

/** Zmiany wycen z pliku (pusta lista, gdy plik ich nie ma), od najwcześniejszej. */
export function decodeValuationChanges(file: ValuationsFile): JgpValuationChange[] {
  const changes = file.changes;
  if (!changes) return [];
  return changes.rows
    .map((row) => Object.fromEntries(changes.fields.map((field, i) => [field, row[i] ?? null])) as unknown as JgpValuationChange)
    .sort((a, b) => a.od.localeCompare(b.od));
}

/** Miesiące grupy w katalogu (`periods`) i stawki w starej skali sprzed X 2017 (`scale`); puste, gdy plik ich nie ma. */
export function decodeValuationCatalog(file: ValuationsFile): { periods: Record<string, [string, string | null][]>; oldScale: Record<string, number> } {
  return { periods: file.changes?.periods ?? {}, oldScale: file.changes?.scale?.przed ?? {} };
}

/**
 * Miesiące spoza katalogu dla osi `months` („RRRR-MM”): `true` — grupy wtedy nie było (np. L31L przed X 2022).
 * Grupa bez okresów była w katalogu cały czas.
 */
export function catalogGaps(periods: readonly [string, string | null][] | undefined, months: readonly string[]): boolean[] {
  if (!periods?.length) return months.map(() => false);
  return months.map((month) => !periods.some(([from, to]) => month >= from && (to === null || month <= to)));
}

/** Okres wyceny grupy: stawka główna od dnia `from` („RRRR-MM-01”); `previous` = stawka przed zmianą albo `null` (nowa grupa). */
export interface ValuationStep {
  from: string;
  points: number;
  previous: number | null;
}

/** Zmiany wyceny jednej grupy jako kolejne kroki (stawka przed i po zmianie), od najwcześniejszej. */
export function valuationSteps(code: string, changes: readonly JgpValuationChange[]): ValuationStep[] {
  return changes.filter((change) => change.kod_jgp === code)
    .map((change) => ({ from: change.od, points: change.pkt_hospitalizacja, previous: change.pkt_przed }));
}

/**
 * Stawka na końcu roku katalogu `year` i zmiana w tym roku po 1 stycznia (`step`; ostatnia, gdy było ich kilka) albo `null`.
 * Zmiana z 1 stycznia jest już w katalogu z początku roku, więc nie jest „zmianą w ciągu roku”.
 */
export function currentValuation(valuation: { year: string; points: number | null; steps: readonly ValuationStep[] }): { points: number; step: ValuationStep | null } | null {
  const step = valuation.steps.filter((item) => item.from.startsWith(valuation.year) && item.from > `${valuation.year}-01-01`).at(-1) ?? null;
  if (step) return { points: step.points, step };
  return valuation.points ? { points: valuation.points, step: null } : null;
}

const MONTHS_GENITIVE = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];

/** Miesiąc zmiany w tekście po „od”: „lipca 2025” (wersje CGM podają miesiąc, nie dzień). */
export function formatValuationDate(date: string): string {
  const [year, month] = date.split("-").map(Number);
  return `${MONTHS_GENITIVE[month - 1]} ${year}`;
}

/** Zmiana stawki w procentach (np. 329,5 dla 945 → 4059) albo `null` dla nowej grupy. */
export function valuationChangePct(step: ValuationStep): number | null {
  return step.previous ? ((step.points - step.previous) / step.previous) * 100 : null;
}

/**
 * Miejsce znacznika zmiany na osi miesięcy: granica między miesiącami. Punkt miesiąca stoi 1. dnia miesiąca,
 * więc zmiana od 1 lipca stoi w połowie drogi od czerwca (16 czerwca), jak brzeg tła wybranego roku.
 */
export function valuationMarkerDate(date: string): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() - 15);
  return shifted.toISOString().slice(0, 10);
}

const signedPct = (value: number) => `${value > 0 ? "+" : ""}${value.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const count = (value: number) => Math.round(value).toLocaleString("pl-PL");

/** Od tej wersji katalogu punkt jest wart ok. 1 zł; wcześniejsze stawki są w starej skali (ok. 52 zł za punkt). */
export const POINT_SCALE_FROM = "2017-10-01";
/** Wartość punktu przed X 2017 (zł). */
export const OLD_POINT_PLN = 52;

/**
 * Stawka główna w dniu `date` (od X 2017): stawka sprzed pierwszej późniejszej zmiany, a bez późniejszej zmiany — stawka
 * z ostatniej zmiany albo z katalogu. `null` — grupy jeszcze nie było. Liczymy od późniejszych zmian, bo krok skali w X 2017
 * nie jest w danych (stawki sprzed X 2017 są w starej skali).
 */
export function valuationAt(valuation: { points: number | null; steps: readonly ValuationStep[] }, date: string): number | null {
  const steps = valuation.steps.filter((step) => step.from >= POINT_SCALE_FROM);
  const later = steps.find((step) => step.from > date);
  if (later) return later.previous;
  return steps.at(-1)?.points ?? valuation.points;
}

/**
 * Wycena w roku `year`: stawka na koniec roku (`points`), na początek roku (`start`) i zmiany w ciągu roku (po 1 stycznia,
 * od X 2017). `null` — grupy nie było w tym roku.
 */
export function valuationForYear(valuation: { points: number | null; steps: readonly ValuationStep[]; oldScale?: number | null }, year: string): { points: number; start: number | null; steps: ValuationStep[]; oldScale: number | null } | null {
  const points = valuationAt(valuation, `${year}-12-31`);
  if (points === null) return null;
  const steps = valuation.steps.filter((step) => step.from.startsWith(year) && step.from > `${year}-01-01` && step.from >= POINT_SCALE_FROM);
  // Rok zmiany wartości punktu: stawka sprzed X 2017 w starej skali (punkt = 52 zł).
  const oldScale = year === POINT_SCALE_FROM.slice(0, 4) ? valuation.oldScale ?? null : null;
  return { points, start: steps.length ? steps[0].previous : points, steps, oldScale };
}

/** Punkty w starej skali (mogą mieć część dziesiętną): „17,6”. */
export const formatOldPoints = (value: number) => value.toLocaleString("pl-PL", { maximumFractionDigits: 2 });

/**
 * Para grup z `scripts/build_jgp_shifts.py`: w tych samych szpitalach jedna grupa wzrosła, a druga spadła (od miesiąca `od`).
 * `warunki` — grupy pary, którym wersja katalogu JGP (CGM) obowiązująca od `od` zmieniła tabelę warunków.
 */
export interface JgpShift { od: string; wzrost: string; spadek: string; przeniesione: number; szpitale: number; warunki?: string[] }

/** Krotki pliku par na rekordy. */
export function decodeJgpShifts(file: { fields: (keyof JgpShift)[]; rows: (string | number | string[])[][] }): JgpShift[] {
  return file.rows.map((row) => Object.fromEntries(file.fields.map((field, i) => [field, row[i]])) as unknown as JgpShift);
}

/** Para widziana z karty jednej grupy: `in` — ta grupa wzrosła, `out` — spadła; `partner` to druga grupa. */
export interface GroupShift {
  from: string;
  direction: "in" | "out";
  partner: string;
  partnerName: string;
  moved: number;
  hospitals: number;
  /** Zmiana wyceny drugiej grupy w tym samym miesiącu albo `null`. */
  partnerStep: { previous: number | null; points: number } | null;
  /** Grupy pary (ta i druga), którym katalog JGP zmienił warunki od tego miesiąca. */
  redefined: string[];
}

/** Pary jednej grupy, od najwcześniejszej; nazwa drugiej grupy z `names` (kod, gdy nazwy brak), jej zmiana wyceny z `changes`. */
export function groupShifts(code: string, shifts: readonly JgpShift[], names: ReadonlyMap<string, string>, changes: readonly JgpValuationChange[] = []): GroupShift[] {
  return shifts.filter((shift) => shift.wzrost === code || shift.spadek === code).map((shift) => {
    const partner = shift.wzrost === code ? shift.spadek : shift.wzrost;
    const change = changes.find((item) => item.kod_jgp === partner && item.od === shift.od);
    return {
      from: shift.od, direction: shift.wzrost === code ? "in" as const : "out" as const, partner, partnerName: names.get(partner) ?? partner,
      moved: shift.przeniesione, hospitals: shift.szpitale, partnerStep: change ? { previous: change.pkt_przed, points: change.pkt_hospitalizacja } : null,
      redefined: shift.warunki ?? [],
    };
  }).sort((a, b) => a.from.localeCompare(b.from));
}

/** Reakcja liczby hospitalizacji: okno w miesiącach i próg zmiany (część poziomu sprzed zmiany i liczba na miesiąc). */
export const REACTION_MONTHS = 6;
export const REACTION_SHARE = 0.25;
export const REACTION_MIN = 30;

/**
 * Średnia miesięczna liczba hospitalizacji w 6 miesiącach przed zmianą (`before`), od zmiany (`after`) i w tych samych
 * miesiącach rok wcześniej (`yearAgo`). `change` — słabsza z dwóch zmian (wobec okresu przed i wobec roku wcześniej),
 * gdy obie mają ten sam znak, inaczej 0: porównanie z rokiem wcześniej usuwa sezonowość, z okresem przed — trend.
 * `null` — mniej niż 6 miesięcy danych przed albo po zmianie.
 */
export function hospitalizationReaction(values: readonly number[], months: readonly string[], from: string): { before: number; after: number; yearAgo: number | null; change: number } | null {
  const at = months.indexOf(from.slice(0, 7));
  if (at < REACTION_MONTHS || at + REACTION_MONTHS > values.length) return null;
  const mean = (start: number) => values.slice(start, start + REACTION_MONTHS).reduce((sum, value) => sum + value, 0) / REACTION_MONTHS;
  const before = mean(at - REACTION_MONTHS);
  const after = mean(at);
  const yearAgo = at >= 12 ? mean(at - 12) : null;
  const changes = [after - before, ...(yearAgo === null ? [] : [after - yearAgo])];
  const change = changes.every((value) => value > 0) ? Math.min(...changes) : changes.every((value) => value < 0) ? Math.max(...changes) : 0;
  return { before, after, yearAgo, change };
}

/**
 * Czy zmiana liczby hospitalizacji jest znacząca: co najmniej 25% poziomu sprzed zmiany i co najmniej 30 na miesiąc.
 * Bez danych rok wcześniej (`yearAgo: null`, np. zmiany z 2017 r.) nie: samo porównanie z półroczem przed zmianą
 * pokazuje też sezonowość (grupy, które rosną zimą).
 */
export function isSignificantReaction(reaction: { before: number; change: number; yearAgo?: number | null }): boolean {
  if (reaction.yearAgo === null) return false;
  return Math.abs(reaction.change) >= REACTION_MIN && Math.abs(reaction.change) >= REACTION_SHARE * reaction.before;
}

/**
 * Znacznik na wykresie miesięcy (`GroupLineChart`): `triangle` — trójkąt na osi (każda zmiana wyceny), `line` — linia kropkowana
 * z podpisem (DESIGN.md 6.2; wyraźna reakcja liczby hospitalizacji albo przejście pacjentów). `title` i `details` — dymek.
 */
export interface ValuationMarker { date: string; label: string; line: boolean; triangle: boolean; title: string; details: string[] }

function shiftLine(shift: GroupShift): string {
  const other = `${shift.partner} ${shift.partnerName}`;
  const step = shift.partnerStep;
  const valuation = !step ? "" : step.previous ? ` Wycena ${shift.partner}: ${count(step.previous)} → ${count(step.points)} pkt.` : ` ${shift.partner} to nowa grupa od tego miesiąca (${count(step.points)} pkt).`;
  return `W ${shift.hospitals} szpitalach w tym samym czasie ${shift.direction === "in" ? "spadła" : "wzrosła"} grupa ${other}: ok. ${count(shift.moved)} hospitalizacji w 6 miesiącach.${valuation}${redefinedText(shift.redefined)}`;
}

/** Fakt z katalogu JGP: nowa wersja zmieniła warunki kwalifikacji grup pary (rozpoznania, procedury, wiek). */
function redefinedText(codes: readonly string[]): string {
  if (!codes.length) return "";
  const list = codes.length === 1 ? `grupy ${codes[0]}` : `grup ${codes.slice(0, -1).join(", ")} i ${codes.at(-1)}`;
  return ` Od tego miesiąca katalog JGP zmienił warunki kwalifikacji ${list}.`;
}

function reactionLine(reaction: ReturnType<typeof hospitalizationReaction>): string {
  if (!reaction) return "Reakcji nie oceniamy: mniej niż 6 miesięcy danych przed albo po zmianie.";
  return `Hospitalizacje: ${count(reaction.before)} → ${count(reaction.after)} miesięcznie (średnia 6 miesięcy przed i po)${reaction.yearAgo === null ? ". Bez danych sprzed roku reakcji nie oceniamy (grupa może być sezonowa)" : `, rok wcześniej ${count(reaction.yearAgo)}`}.`;
}

/**
 * Znaczniki zmian wyceny i przejść pacjentów między grupami na wykresie miesięcy, tylko wewnątrz zakresu `months` („RRRR-MM”).
 * Linia z podpisem: liczba hospitalizacji zmieniła się znacząco (`isSignificantReaction`) albo grupa ma w tym miesiącu parę
 * potwierdzoną w szpitalach (`shifts`). Trójkąt na osi: pozostałe zmiany wyceny. Przejście bez zmiany wyceny tej grupy
 * (np. spadek grupy dziecięcej, gdy rośnie grupa z wyższą stawką) ma własną linię.
 */
export function valuationMarkers({ valuation, months, national, shifts = [] }: {
  valuation: { steps: readonly ValuationStep[]; points?: number | null } | null;
  months: readonly string[];
  national?: { hospitalizations: readonly number[] };
  shifts?: readonly GroupShift[];
}): ValuationMarker[] {
  const first = months[0];
  const last = months.at(-1);
  if (!first || !last) return [];
  const inRange = (from: string) => from.slice(0, 7) > first && from.slice(0, 7) <= last;
  const values = national?.hospitalizations ?? [];
  const reactionAt = (from: string) => values.length ? hospitalizationReaction(values, months, from) : null;
  const steps = (valuation?.steps ?? []).filter((step) => inRange(step.from));
  const markers = steps.map((step): ValuationMarker => {
    const pct = valuationChangePct(step);
    const paired = shifts.filter((shift) => shift.from === step.from);
    const reaction = reactionAt(step.from);
    const oldScale = step.from < POINT_SCALE_FROM ? " (punkty w skali sprzed X 2017)" : "";
    return {
      date: valuationMarkerDate(step.from),
      label: pct === null ? "nowa wycena" : `wycena ${signedPct(pct)}`,
      // Nowa grupa: sam trójkąt (start od zera to nie reakcja na zmianę wyceny); para zostaje w dymku.
      line: step.previous !== null && (paired.length > 0 || Boolean(reaction && isSignificantReaction(reaction))),
      triangle: true,
      title: `Zmiana wyceny od ${formatValuationDate(step.from)}`,
      details: [
        step.previous ? `${count(step.previous)} → ${count(step.points)} pkt (${signedPct(pct!)})${oldScale}` : `Nowa grupa: ${count(step.points)} pkt${oldScale}`,
        reactionLine(reaction),
        ...paired.map(shiftLine),
      ],
    };
  });
  const stepDates = new Set(steps.map((step) => step.from));
  const byDate = new Map<string, GroupShift[]>();
  for (const shift of shifts) if (inRange(shift.from) && !stepDates.has(shift.from)) byDate.set(shift.from, [...(byDate.get(shift.from) ?? []), shift]);
  for (const [from, list] of byDate) {
    // Wycena tej grupy się nie zmieniła: stawka obok stawki drugiej grupy tłumaczy przejście.
    const own = valuation && from >= POINT_SCALE_FROM ? valuationAt({ points: valuation.points ?? null, steps: valuation.steps }, from) : null;
    markers.push({
      date: valuationMarkerDate(from),
      label: list.length === 1 ? `${list[0].direction === "in" ? "przejście z" : "przejście do"} ${list[0].partner}` : "przejście pacjentów",
      line: true,
      triangle: false,
      title: `Przejście pacjentów między grupami od ${formatValuationDate(from)}`,
      details: [
        ...(own === null ? [] : [`Wycena tej grupy bez zmiany: ${count(own)} pkt.`]),
        reactionLine(reactionAt(from)),
        ...list.map(shiftLine),
      ],
    });
  }
  return markers.sort((a, b) => a.date.localeCompare(b.date));
}
