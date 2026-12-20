/**
 * Artykuł-zestawienie „Nowe kontrole NFZ”: kontrole dodane w nowym wydaniu rejestru wyników kontroli NFZ.
 * Plik danych: `build-data/articles/<plik>.json.gz` (`scripts/articles/build_control_update.py`), tekst redakcyjny
 * (grupy, krótkie nazwy, powody, podsumowania): `src/components/articles/controlUpdateText.ts`.
 */

/** Plik danych z `build_control_update.py`: kontrole w krotkach (kolumny w `columns`), grupy jako słownik krotek. */
export interface ControlUpdateFile {
  editions: { before: number; after: number; amountAfter: number };
  controls: { columns: string[]; rows: unknown[][] };
  groups: { columns: string[]; rows: Record<string, number[]> };
}

/** Kontrola z rejestru NFZ (pola źródłowe). `name` i `city` = null dla osoby uprawnionej (lekarz, bez REGON). */
export interface ControlRecord {
  id: string;
  name: string | null;
  city: string | null;
  regon: string | null;
  unit: string;
  start: string;
  end: string;
  grade: string;
  topic: string;
  findings: string[];
  amount: number;
  /** Wcześniejsze kontrole tego samego REGON w rejestrze. */
  historyCount: number;
  historyAmount: number;
  historyLast: string | null;
  /** Okres objęty kontrolą z opisu zakresu (RRRR-MM-DD) albo null, gdy opis nie podaje dat (np. „okres obowiązywania umowy”). */
  studyFrom: string | null;
  studyTo: string | null;
  /** Rozliczenia NFZ grup JGP wymienionych w zakresie kontroli, w okresie objętym kontrolą; null bez grup JGP hospitalizacji. */
  jgp: ControlJgp | null;
  /**
   * Świadczeniodawcy „OW|NIP” o tym REGON, którzy najlepiej pasują do kontroli: numer kontrolowanej umowy albo adres miejsca
   * udzielania świadczeń (`build_control_update.py`). Pusta lista: bez REGON albo bez dopasowania — wtedy bez linku do karty.
   */
  providers: string[];
}

/** Grupa JGP w okresie objętym kontrolą: kwota NFZ za okres, hospitalizacje i lata z kwotą całego roku (link do karty grupy). */
export interface ControlJgpGroup { code: string; valuePln: number; hospitalizations: number; years: [string, number][] }

/**
 * Rozliczenia JGP kontrolowanego szpitala (`provider` = „OW|NIP”). `estimated`: okres obejmuje część roku,
 * a kwotę roku podzielono według hospitalizacji w miesiącach okresu (pliki grup mają kwoty roczne).
 */
export interface ControlJgp { provider: string; groups: ControlJgpGroup[]; estimated: boolean }

/** Wcześniejsze kontrole o podobnym temacie w rejestrze (dopasowanie tematu i zakresu, przybliżone). */
export interface GroupHistory { count: number; amount: number; negative: number }

export interface ControlGroupText { id: string; name: string; description: string }
/** Tekst redakcyjny kontroli. `hospitalLink: false` — nazwa bez linku do karty szpitala (decyzja redakcji, np. sieć placówek). */
export interface ControlText { group: string; name: string; reason: string; summary: string; hospitalLink?: false }

export interface ControlItem extends ControlRecord {
  /** Kotwica podsumowania, np. „dk-twk-vii-4820-040-2025”. */
  anchor: string;
  label: string;
  /** Pełna nazwa z rejestru albo opis osoby uprawnionej. */
  fullName: string;
  group: string;
  reason: string;
  summary: string;
}

export interface ControlGroup extends ControlGroupText {
  controls: ControlItem[];
  amount: number;
  history: GroupHistory;
}

export interface ControlUpdateData {
  editions: ControlUpdateFile["editions"];
  controls: ControlItem[];
  /** Grupy od największej kwoty. */
  groups: ControlGroup[];
  amount: number;
  negative: number;
  endFrom: string;
  endTo: string;
}

/** Nazwa osoby uprawnionej (lekarza) w artykule: bez imienia i nazwiska. */
export const PRESCRIBER_NAME = "Osoba uprawniona do wystawiania recept";

/** Krotki → obiekty według nazw kolumn z pliku (kolejność kolumn może się zmienić bez zmiany kodu). */
export function decodeControls(file: ControlUpdateFile): ControlRecord[] {
  const { columns, rows } = file.controls;
  const at = (name: keyof ControlRecord) => {
    const index = columns.indexOf(name);
    if (index < 0) throw new Error(`Brak kolumny ${name} w pliku kontroli`);
    return index;
  };
  const keys = ["id", "name", "city", "regon", "unit", "start", "end", "grade", "topic", "findings", "amount", "historyCount", "historyAmount", "historyLast", "studyFrom", "studyTo", "jgp", "providers"] as const;
  const indexes = keys.map(at);
  return rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, row[indexes[i]]])) as unknown as ControlRecord);
}

/** Numer postępowania → kotwica w adresie: „DK.TWK-VII.4820.040.2025” → „dk-twk-vii-4820-040-2025”. */
export const controlAnchor = (id: string) => id.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Liczba dni pracy kontrolerów (od rozpoczęcia do zakończenia). */
export function controlDays(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
}

/** „2026-06-15” → „15.06.2026”. */
export const formatDay = (value: string) => {
  const [year, month, day] = value.split("-");
  return `${Number(day)}.${month}.${year}`;
};

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Okres objęty kontrolą słowami: cały rok → „2023 r.”, pełne lata → „2023–2024”, pełne miesiące → „4.2022 – 12.2023”,
 * inaczej daty dzienne. Bez dat → null.
 */
export function formatStudyPeriod(from: string | null, to: string | null): string | null {
  if (!from || !to) return null;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  if (fd === 1 && td === lastDay(ty, tm)) {
    if (fm === 1 && tm === 12) return fy === ty ? `${fy} r.` : `${fy}–${ty}`;
    return `${fm}.${fy} – ${tm}.${ty}`;
  }
  return `${formatDay(from)} – ${formatDay(to)}`;
}

/** Suma rozliczeń NFZ grup JGP kontroli (zł) i hospitalizacji w okresie objętym kontrolą. */
export function jgpTotals(jgp: ControlJgp) {
  return {
    valuePln: jgp.groups.reduce((total, group) => total + group.valuePln, 0),
    hospitalizations: jgp.groups.reduce((total, group) => total + group.hospitalizations, 0),
  };
}

/**
 * Łączy dane z rejestru z tekstem redakcyjnym. Każda kontrola musi mieć tekst, a każdy tekst — kontrolę
 * (inaczej błąd budowania: nowy plik danych bez opisu albo opis kontroli, której już nie ma).
 */
export function buildControlUpdate(file: ControlUpdateFile, groupTexts: readonly ControlGroupText[], texts: Readonly<Record<string, ControlText>>): ControlUpdateData {
  const records = decodeControls(file);
  const ids = new Set(records.map((record) => record.id));
  const missing = records.filter((record) => !texts[record.id]).map((record) => record.id);
  const extra = Object.keys(texts).filter((id) => !ids.has(id));
  if (missing.length || extra.length) throw new Error(`Tekst kontroli niezgodny z danymi: bez opisu ${missing.join(", ") || "—"}; opis bez kontroli ${extra.join(", ") || "—"}`);
  const groupIds = new Set(groupTexts.map((group) => group.id));
  const controls = records
    .map((record): ControlItem => {
      const text = texts[record.id];
      if (!groupIds.has(text.group)) throw new Error(`Nieznana grupa ${text.group} (${record.id})`);
      return {
        ...record, anchor: controlAnchor(record.id), label: text.name, fullName: record.name ?? PRESCRIBER_NAME, group: text.group, reason: text.reason, summary: text.summary,
        // Bez linku do karty: pusta lista świadczeniodawców.
        providers: text.hospitalLink === false ? [] : record.providers,
      };
    })
    .sort((a, b) => b.amount - a.amount);
  const groups = groupTexts
    .map((group): ControlGroup => {
      const members = controls.filter((control) => control.group === group.id);
      const [count, amount, negative] = file.groups.rows[group.id] ?? [0, 0, 0];
      return { ...group, controls: members, amount: members.reduce((total, control) => total + control.amount, 0), history: { count, amount, negative } };
    })
    .filter((group) => group.controls.length > 0)
    .sort((a, b) => b.amount - a.amount);
  const ends = controls.map((control) => control.end).sort();
  return {
    editions: file.editions,
    controls,
    groups,
    amount: controls.reduce((total, control) => total + control.amount, 0),
    negative: controls.filter((control) => control.grade === "negatywna").length,
    endFrom: ends[0],
    endTo: ends[ends.length - 1],
  };
}

/** „1 kontrola”, „3 kontrole”, „5 kontroli”, „22 kontrole”. */
export function controlsText(n: number): string {
  const word = n === 1 ? "kontrola" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "kontrole" : "kontroli";
  return `${n.toLocaleString("pl-PL")} ${word}`;
}
