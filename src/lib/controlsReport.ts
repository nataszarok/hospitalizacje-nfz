/**
 * Raport „Kontrole NFZ” (`/kontrole`): kontrole Departamentu Kontroli NFZ z rejestru wyników kontroli (BIP NFZ).
 * Plik `public/data/controls/controls.json.gz` buduje `scripts/build_controls.py`, pobiera go przeglądarka.
 *
 * Rok kontroli = rok zakończenia. Kontrole ze starego układu rejestru (zarządzenie 15/2020, głównie lata 2021–2022)
 * nie mają kolumny skutków finansowych ani REGON: liczą się w liczbie kontroli, nie w kwotach. Szpital mają wtedy, gdy opis
 * podmiotu zawiera nazwę i miasto szpitala sieci (dopasowanie w `build_controls.py`).
 * Słownik szpitali obejmuje całą sieć PSZ, także szpitale bez kontroli w rejestrze, i szpitale spoza sieci z kontrolą
 * (świadczeniodawcy z hospitalizacjami w roku `hospYear`, poziom „poza siecią PSZ”), z liczbą hospitalizacji w roku `hospYear`.
 * „places”: punkty miast poradni specjalistycznych spoza słownika `cities-map.json.gz` (mapa kontroli).
 * „checks”: kontrole szpitali z kodami w zakresie (grupy JGP, zakresy umowy) i szacunek kwoty, którą szpital rozliczył
 * w tych kodach w okresie objętym kontrolą (jak zakładka „Kontrole” karty szpitala).
 */

/** Wiersz pliku (kolejność kolumn jak `columns` w `build_controls.py`). */
export type ControlTuple = [
  id: string, unit: number, start: string | null, end: string, name: string | null, city: string | null,
  subject: number, grade: number | null, amount: number | null, kind: number, findings: number, hospital: number | null, layout: 0 | 1,
];

/** Szacunek kontroli: [indeks wiersza, podstawa 0 JGP / 1 zakresy, zł, hospitalizacje | null, pierwszy rok, ostatni rok, okres niepełny 0/1]. */
export type ControlCheckTuple = [row: number, basis: 0 | 1, value: number, hospitalizations: number | null, from: number, to: number, partial: 0 | 1];

export interface ControlsReportFile {
  version: 3;
  hospYear: string;
  edition?: string;
  columns: string[];
  units: string[];
  subjects: string[];
  grades: string[];
  kinds: string[];
  findingKinds: string[];
  levels: string[];
  hospitals: { columns: string[]; rows: [key: string, name: string, city: string | null, level: number, card: 0 | 1, hosp: number][] };
  rows: ControlTuple[];
  checks?: ControlCheckTuple[];
  /** [MIASTO wielkimi literami, x, y] w rzucie mapy województw. */
  places?: [name: string, x: number, y: number][];
}

/** Szpital w rejestrze kontroli (REGON → świadczeniodawca „OW|NIP” z wykazu NFZ): z sieci PSZ albo spoza niej. */
export interface ControlHospital {
  key: string; name: string; city: string | null; level: string; card: boolean;
  /** W sieci PSZ; spoza sieci — poziom `OUTSIDE_PSZ`. */
  psz: boolean;
  /** Hospitalizacje w roku `hospYear` (pliki placówek, metoda sim). */
  hosp: number;
}

/** Podstawa szacunku: kody wymienione w zakresie kontroli. */
export const CHECK_BASES = [
  { key: "jgp", label: "Grupy JGP" },
  { key: "zakres", label: "Zakresy umowy" },
] as const;

/** Szacunek kwoty rozliczonej z NFZ w kodach sprawdzanych w kontroli, w okresie objętym kontrolą. */
export interface ControlCheck {
  basis: number;
  value: number;
  hospitalizations: number | null;
  from: string;
  to: string;
  /** Część okresu bez kwot w zestawieniu (przed 2019 r., bieżący rok) albo obszar bez kwoty: szacunek zaniżony. */
  partial: boolean;
}

export interface Control {
  id: string;
  unit: string;
  start: string | null;
  end: string;
  year: string;
  /** `null`: osoba uprawniona do wystawiania recept (bez imienia i nazwiska). */
  name: string | null;
  city: string | null;
  subject: number;
  grade: number | null;
  /** Skutki finansowe w zł; `null` w starym układzie rejestru. */
  amount: number | null;
  kind: number;
  /** Rodzaje nieprawidłowości (indeksy `findingKinds`). */
  findings: number[];
  hospital: ControlHospital | null;
  oldLayout: boolean;
  check: ControlCheck | null;
}

export interface ControlsReport {
  edition: string | null;
  /** Rok liczby hospitalizacji szpitali (`ControlHospital.hosp`). */
  hospYear: string;
  subjects: string[];
  grades: string[];
  kinds: string[];
  findingKinds: string[];
  /** Lata (rok zakończenia kontroli) rosnąco. */
  years: string[];
  /** Data zakończenia najnowszej kontroli w rejestrze (stan wydania): ostatni rok jest zwykle niepełny. */
  lastEnd: string;
  /** Data zakończenia najstarszej kontroli: pierwszy rok jest niepełny, gdy rejestr zaczyna się po styczniu. */
  firstEnd: string;
  /** Pierwszy pełny rok rejestru (rok `firstEnd`, gdy zaczyna się w styczniu, inaczej następny). */
  firstFullYear: string;
  controls: Control[];
  /** Szpitale ze słownika: cała sieć PSZ (z kontrolami i bez) i szpitale spoza sieci z kontrolą. */
  hospitals: ControlHospital[];
  /** Punkty miast spoza słownika miast (`[MIASTO, x, y]`). */
  places: [string, number, number][];
}

/** Poziom szpitala spoza sieci PSZ (ostatni w słowniku poziomów pliku). */
export const OUTSIDE_PSZ = "poza siecią PSZ";

/** Przedmiot kontroli w rejestrze → podpis w raporcie. */
export const SUBJECT_LABELS: Record<string, string> = { "świadczenia": "świadczenia", ordynacja: "recepty lekarzy", apteki: "apteki" };
/** Indeks oceny negatywnej w `grades`. */
export const NEGATIVE = 0;

const bits = (mask: number) => Array.from({ length: 31 }, (_, i) => i).filter((i) => mask & (1 << i));

export function decodeControlsReport(file: ControlsReportFile): ControlsReport {
  if (file.version !== 3) throw new Error(`Nieznana wersja pliku kontroli: ${file.version}`);
  const hospitals = file.hospitals.rows.map(([key, name, city, level, card, hosp]): ControlHospital => ({
    key, name, city, level: file.levels[level] ?? "", card: card === 1, hosp, psz: file.levels[level] !== OUTSIDE_PSZ,
  }));
  const checks = new Map((file.checks ?? []).map(([row, basis, value, hospitalizations, from, to, partial]) =>
    [row, { basis, value, hospitalizations, from: String(from), to: String(to), partial: partial === 1 }]));
  const controls = file.rows.map(([id, unit, start, end, name, city, subject, grade, amount, kind, findings, hospital, layout], index): Control => ({
    id, unit: file.units[unit] ?? "", start, end, year: end.slice(0, 4), name, city, subject, grade, amount, kind,
    findings: bits(findings), hospital: hospital === null ? null : hospitals[hospital] ?? null, oldLayout: layout === 1,
    check: checks.get(index) ?? null,
  }));
  const years = [...new Set(controls.map((c) => c.year))].sort();
  const lastEnd = controls.reduce((max, c) => c.end > max ? c.end : max, "");
  const firstEnd = controls.reduce((min, c) => !min || c.end < min ? c.end : min, "");
  const firstFullYear = firstEnd.slice(5, 7) === "01" ? firstEnd.slice(0, 4) : String(Number(firstEnd.slice(0, 4)) + 1);
  return {
    edition: file.edition ?? null, hospYear: file.hospYear, subjects: file.subjects, grades: file.grades, kinds: file.kinds, findingKinds: file.findingKinds,
    years, lastEnd, firstEnd, firstFullYear, controls, hospitals, places: file.places ?? [],
  };
}

export const sumAmount = (controls: readonly Control[]) => controls.reduce((sum, c) => sum + (c.amount ?? 0), 0);

/**
 * Rodzaje kontroli na wykresie lat: rodzaje świadczeń (`kinds` z pliku) w sześciu grupach. Świadczenia w błękitach,
 * recepty i apteki w skali neutralnej (DESIGN.md 2.2). Rodzaj spoza listy trafia do „pozostałe świadczenia”.
 */
export const KIND_GROUPS = [
  { key: "szpital", label: "leczenie szpitalne", kinds: ["leczenie szpitalne"],
    about: "Kontrole szpitali: rozliczanie hospitalizacji (grupy JGP), personel i sprzęt oddziałów, kolejki do leczenia." },
  { key: "aos", label: "poradnie specjalistyczne", kinds: ["ambulatoryjna opieka specjalistyczna"],
    about: "Kontrole poradni specjalistycznych: porady i badania rozliczone z NFZ, personel, godziny pracy." },
  { key: "poz", label: "POZ", kinds: ["podstawowa opieka zdrowotna"],
    about: "Kontrole podstawowej opieki zdrowotnej: listy pacjentów (stawka kapitacyjna), dostępność lekarza i pielęgniarki." },
  { key: "inne", label: "pozostałe świadczenia", kinds: [] as string[],
    about: "Stomatologia, rehabilitacja, opieka długoterminowa i paliatywna, psychiatria, wyroby medyczne, ratownictwo i inne." },
  { key: "recepty", label: "recepty", kinds: ["recepty"],
    about: "Kontrole ordynacji: czy lekarz wystawił receptę na lek refundowany zgodnie ze wskazaniami i dokumentacją pacjenta." },
  { key: "apteki", label: "apteki", kinds: ["apteki"],
    about: "Kontrole aptek: realizacja recept refundowanych i rozliczenie refundacji z NFZ." },
] as const;

/** Indeks grupy (`KIND_GROUPS`) dla rodzaju świadczeń z pliku. */
export function kindGroup(kind: string): number {
  const index = KIND_GROUPS.findIndex((g) => (g.kinds as readonly string[]).includes(kind));
  return index >= 0 ? index : KIND_GROUPS.findIndex((g) => g.key === "inne");
}

/** Kontrole w latach według grupy rodzaju (`KIND_GROUPS`): liczba w grupach i razem. */
export function controlsByKindGroup(report: ControlsReport) {
  const group = report.kinds.map(kindGroup);
  return report.years.map((year) => {
    const counts = KIND_GROUPS.map(() => 0);
    for (const c of report.controls) if (c.year === year) counts[group[c.kind]] += 1;
    return { year, counts, count: counts.reduce((a, b) => a + b, 0) };
  });
}

/**
 * Opis jednej grupy rodzaju w latach (wybór w legendzie): liczba w ostatnim pełnym roku, rok szczytu, udział grupy
 * w kontrolach tego roku i w całym rejestrze, zmiana od pierwszego pełnego roku (`firstFullYear`) z kontrolą tej grupy.
 */
export function kindGroupSummary(perYear: ReturnType<typeof controlsByKindGroup>, group: number, lastFullYear: string, firstFullYear = "") {
  const series = perYear.map((y) => ({ year: y.year, count: y.counts[group], total: y.count }));
  const full = series.filter((y) => y.year >= firstFullYear && y.year <= lastFullYear);
  const last = full.at(-1) ?? series.at(-1)!;
  const peak = series.reduce((a, b) => b.count > a.count ? b : a);
  const first = full.find((y) => y.count > 0) ?? null;
  const all = series.reduce((a, b) => a + b.count, 0), grand = series.reduce((a, b) => a + b.total, 0);
  return {
    last, peak, first, count: all,
    lastShare: last.total ? last.count / last.total : 0,
    share: grand ? all / grand : 0,
    change: first && first.year !== last.year && first.count ? last.count / first.count - 1 : null,
  };
}

/** Kontrole w latach: liczba według przedmiotu i kwota według przedmiotu (stary układ tylko w liczbie). */
export function controlsByYear(report: ControlsReport) {
  return report.years.map((year) => {
    const list = report.controls.filter((c) => c.year === year);
    return {
      year,
      count: list.length,
      oldLayout: list.filter((c) => c.oldLayout).length,
      counts: report.subjects.map((_, s) => list.filter((c) => c.subject === s).length),
      amounts: report.subjects.map((_, s) => sumAmount(list.filter((c) => c.subject === s))),
      amount: sumAmount(list),
      negative: list.filter((c) => c.grade === NEGATIVE).length,
      graded: list.filter((c) => c.grade !== null).length,
    };
  });
}

/** Oceny ogólne kontroli z oceną (bez starego układu bez oceny w opisie): liczba i udział. */
export function gradeShares(controls: readonly Control[], grades: readonly string[]) {
  const graded = controls.filter((c) => c.grade !== null);
  return grades.map((label, g) => {
    const list = graded.filter((c) => c.grade === g);
    return { label, count: list.length, share: graded.length ? list.length / graded.length : 0 };
  }).filter((g) => g.count > 0);
}

/** Przedziały kwoty skutków finansowych (od zera do najwyższego). */
export const AMOUNT_BUCKETS = [
  { label: "bez skutków (0 zł)", from: 0, to: 0 },
  { label: "do 10 tys. zł", from: 0, to: 10_000 },
  { label: "10–100 tys. zł", from: 10_000, to: 100_000 },
  { label: "100 tys. – 1 mln zł", from: 100_000, to: 1_000_000 },
  { label: "1 mln zł i więcej", from: 1_000_000, to: Infinity },
] as const;

/**
 * Kontrole z kwotą (nowy układ) w przedziałach kwoty: liczba, suma i kontrole przedziału od najwyższej kwoty
 * (przy równej — od najnowszej); przedział „bez skutków” to dokładnie 0 zł.
 */
export function amountBuckets(controls: readonly Control[]) {
  const priced = controls.filter((c) => c.amount !== null);
  const total = sumAmount(priced);
  return AMOUNT_BUCKETS.map((bucket, i) => {
    const list = priced.filter((c) => i === 0 ? c.amount === 0 : c.amount! > bucket.from && c.amount! <= bucket.to)
      .sort((a, b) => b.amount! - a.amount! || b.end.localeCompare(a.end));
    const amount = sumAmount(list);
    return { label: bucket.label, count: list.length, countShare: priced.length ? list.length / priced.length : 0, amount, amountShare: total ? amount / total : 0, controls: list };
  });
}

/** Udział `n` największych kontroli w sumie skutków (kontrole z kwotą). */
export function topShare(controls: readonly Control[], n: number) {
  const amounts = controls.map((c) => c.amount ?? 0).sort((a, b) => b - a);
  const total = amounts.reduce((a, b) => a + b, 0);
  return total ? amounts.slice(0, n).reduce((a, b) => a + b, 0) / total : 0;
}

/** Rodzaj świadczeń: liczba kontroli, kwota (nowy układ), udział ocen negatywnych; od największej kwoty. */
export function byKind(report: ControlsReport, controls: readonly Control[] = report.controls) {
  return report.kinds.map((label, k) => {
    const list = controls.filter((c) => c.kind === k);
    const graded = list.filter((c) => c.grade !== null);
    return {
      key: k, label, count: list.length, amount: sumAmount(list),
      negativeShare: graded.length ? graded.filter((c) => c.grade === NEGATIVE).length / graded.length : 0,
    };
  }).filter((k) => k.count > 0).sort((a, b) => b.amount - a.amount || b.count - a.count);
}

/**
 * Rodzaje nieprawidłowości: w ilu kontrolach z nieprawidłowościami (ocena inna niż pozytywna) wystąpił rodzaj.
 * Kontrola może mieć kilka rodzajów, więc udziały nie sumują się do 100%. Tylko nowy układ (rodzaje z listy nieprawidłowości).
 */
export function findingShares(report: ControlsReport, controls: readonly Control[] = report.controls) {
  const withFindings = controls.filter((c) => !c.oldLayout && c.findings.length > 0);
  return {
    count: withFindings.length,
    kinds: report.findingKinds.map((label, f) => {
      const list = withFindings.filter((c) => c.findings.includes(f));
      return { key: f, label, count: list.length, share: withFindings.length ? list.length / withFindings.length : 0, amount: sumAmount(list) };
    }).sort((a, b) => b.count - a.count),
  };
}

/** Szpital w raporcie (z sieci PSZ albo spoza niej): kontrole, oceny negatywne, suma skutków, ostatnia kontrola. */
export interface ControlHospitalRow {
  hospital: ControlHospital;
  count: number;
  negative: number;
  amount: number;
  last: string;
  largest: Control;
}

/** Szpitale z kontrolami (w sieci PSZ i spoza niej), od najwyższej sumy skutków. */
export function hospitalRows(controls: readonly Control[]): ControlHospitalRow[] {
  const byKey = new Map<string, Control[]>();
  for (const c of controls) if (c.hospital) byKey.set(c.hospital.key, [...byKey.get(c.hospital.key) ?? [], c]);
  return [...byKey.values()].map((list) => ({
    hospital: list[0].hospital!,
    count: list.length,
    negative: list.filter((c) => c.grade === NEGATIVE).length,
    amount: sumAmount(list),
    last: list.reduce((max, c) => c.end > max ? c.end : max, ""),
    largest: list.reduce((a, b) => (b.amount ?? 0) > (a.amount ?? 0) ? b : a),
  })).sort((a, b) => b.amount - a.amount || b.count - a.count);
}

/** Od największej liczby hospitalizacji, przy równej — od nazwy. */
export const byHospitalizations = (a: ControlHospital, b: ControlHospital) => b.hosp - a.hosp || a.name.localeCompare(b.name, "pl");

/** Szpitale sieci PSZ ze słownika (z kontrolami i bez). */
export const pszHospitals = (report: ControlsReport) => report.hospitals.filter((h) => h.psz);

/** Szpitale sieci PSZ bez żadnej kontroli w rejestrze (od największej liczby hospitalizacji). */
export function uncontrolledHospitals(report: ControlsReport): ControlHospital[] {
  const seen = new Set(report.controls.flatMap((c) => c.hospital ? [c.hospital.key] : []));
  return pszHospitals(report).filter((h) => !seen.has(h.key)).sort(byHospitalizations);
}

/** Poziomy sieci PSZ: szpitale razem i bez kontroli (kolejność poziomów jak w słowniku). */
export function uncontrolledByLevel(report: ControlsReport) {
  const never = new Set(uncontrolledHospitals(report).map((h) => h.key));
  const psz = pszHospitals(report);
  const levels = [...new Set(psz.map((h) => h.level))];
  return levels.map((level) => {
    const list = psz.filter((h) => h.level === level);
    const without = list.filter((h) => never.has(h.key)).sort(byHospitalizations);
    return { level, total: list.length, without, share: list.length ? without.length / list.length : 0 };
  });
}

/** Etykieta podmiotu kontroli: nazwa albo osoba wystawiająca recepty (bez nazwiska). */
export const controlEntity = (c: Control) => c.name ?? "osoba wystawiająca recepty";

/** Największe kontrole według kwoty skutków. */
export function largestControls(controls: readonly Control[], n: number) {
  return controls.filter((c) => (c.amount ?? 0) > 0).sort((a, b) => b.amount! - a.amount!).slice(0, n);
}

/** Data „2026-03-27” → „27.03.2026”. */
export const formatDay = (day: string | null) => day ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : "—";

/**
 * Kontrole w tabeli okna przedziału kwoty: od największej liczby hospitalizacji szpitala (kontrole szpitali sieci),
 * potem pozostałe podmioty; przy równej — od najwyższej kwoty, potem od najnowszej.
 */
export function byHospitalSize(a: Control, b: Control) {
  return (b.hospital?.hosp ?? -1) - (a.hospital?.hosp ?? -1) || (b.amount ?? 0) - (a.amount ?? 0) || b.end.localeCompare(a.end);
}

/**
 * Kontrole szpitali z szacunkiem (`check`) w latach zakończenia: ile szpitale rozliczyły w sprawdzanych kodach w okresie
 * objętym kontrolą i jakie były skutki finansowe. Liczą się kontrole z pełnym szacunkiem, w których skutki nie przekraczają
 * szacunku; pozostałe (`partial`, `over`) mają szacunek niepełny (okres sprzed 2019 r., kody opisane inaczej niż w zestawieniu).
 */
export function checksByYear(report: ControlsReport, basis: number) {
  const all = report.controls.filter((c) => c.check?.basis === basis);
  const partial = all.filter((c) => c.check!.partial);
  const over = all.filter((c) => !c.check!.partial && (c.amount ?? 0) > c.check!.value);
  const used = all.filter((c) => !c.check!.partial && (c.amount ?? 0) <= c.check!.value);
  const years = report.years.map((year) => {
    const list = used.filter((c) => c.year === year);
    const value = list.reduce((sum, c) => sum + c.check!.value, 0), amount = sumAmount(list);
    return { year, controls: list, count: list.length, value, amount, share: value ? amount / value : null };
  });
  const value = used.reduce((sum, c) => sum + c.check!.value, 0), amount = sumAmount(used);
  return { years, count: used.length, value, amount, share: value ? amount / value : null, partial: partial.length, over: over.length };
}

/**
 * Podmiot na mapie kontroli: szpital (także bez kontroli, `count` = 0) albo poradnia specjalistyczna (`clinic`).
 * Poradnia ma w `hospital` opis podmiotu (klucz „aos:nazwa|MIASTO”, miasto wielkimi literami, bez karty i hospitalizacji).
 */
export interface ControlMapRow { hospital: ControlHospital; count: number; negative: number; amount: number; last: string | null; clinic?: boolean }

/** Wszystkie szpitale ze słownika (sieć PSZ i spoza niej) z sumami kontroli (mapa). */
export function hospitalMapRows(report: ControlsReport): ControlMapRow[] {
  const rows = new Map(hospitalRows(report.controls).map((r) => [r.hospital.key, r]));
  return report.hospitals.map((hospital) => {
    const row = rows.get(hospital.key);
    return { hospital, count: row?.count ?? 0, negative: row?.negative ?? 0, amount: row?.amount ?? 0, last: row?.last ?? null };
  });
}

/** Rodzaj świadczeń kontroli poradni specjalistycznych w `kinds` pliku. */
export const CLINIC_KIND = "ambulatoryjna opieka specjalistyczna";
/** Poziom (podpis) poradni na mapie. */
export const CLINIC_LEVEL = "poradnia specjalistyczna (AOS)";

/**
 * Poradnie specjalistyczne na mapie: podmioty spoza słownika szpitali z nazwą (REGON w rejestrze) i kontrolą AOS,
 * zgrupowane po nazwie i mieście kontroli. Liczą się tylko ich kontrole AOS. Od najwyższej sumy skutków.
 */
export function clinicMapRows(report: ControlsReport): ControlMapRow[] {
  const kind = report.kinds.indexOf(CLINIC_KIND);
  const byKey = new Map<string, Control[]>();
  for (const c of report.controls) {
    if (c.kind !== kind || c.hospital || !c.name || !c.city) continue;
    const key = `aos:${c.name}|${c.city.toUpperCase()}`;
    byKey.set(key, [...byKey.get(key) ?? [], c]);
  }
  return [...byKey.entries()].map(([key, list]): ControlMapRow => ({
    hospital: { key, name: list[0].name!, city: list[0].city!.toUpperCase(), level: CLINIC_LEVEL, card: false, hosp: 0, psz: false },
    count: list.length,
    negative: list.filter((c) => c.grade === NEGATIVE).length,
    amount: sumAmount(list),
    last: list.reduce((max, c) => c.end > max ? c.end : max, ""),
    clinic: true,
  })).sort((a, b) => b.amount - a.amount || b.count - a.count);
}

/** Promień kropki mapy kontroli (jednostki mapy o szerokości 1000): `min` + (`max` − `min`) × √(wartość / największa). */
export const CONTROL_DOT_RADIUS = { min: 3, max: 18 } as const;
export function controlDotRadius(value: number, max: number, largest: number = CONTROL_DOT_RADIUS.max): number {
  if (value <= 0 || max <= 0) return CONTROL_DOT_RADIUS.min;
  return CONTROL_DOT_RADIUS.min + (largest - CONTROL_DOT_RADIUS.min) * Math.sqrt(Math.min(1, value / max));
}
