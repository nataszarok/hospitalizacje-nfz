/**
 * Zakładka „Kontrole” karty szpitala: kontrole NFZ podmiotu z całego rejestru i szacunek, ile szpital rozliczył z NFZ
 * w tym, co sprawdzano, w okresie objętym kontrolą. Plik `build-data/hospitals/controls.json.gz` buduje
 * `scripts/build_controls.py` (na razie próba szpitali, `PILOT_HOSPITALS`); kartę liczy build.
 *
 * Skutki finansowe kontroli to zwykle ułamek kwoty sprawdzanych świadczeń: kontrola bada próbę, a kwota zwrotu dotyczy
 * świadczeń z próby (albo kary umownej). Dlatego karta pokazuje skutki obok szacunku kwoty, którą szpital rozliczył
 * w obszarze kontroli w okresie objętym kontrolą.
 */

/** Szacunek kwoty rozliczonej z NFZ w obszarze kontroli (`estimate` w `build_controls.py`). */
export interface ControlEstimate {
  /** `jgp`: grupy JGP z opisu; `zakres`: zakresy umowy z opisu; `umowa`: wszystkie rozliczenia świadczeniodawcy. */
  basis: "jgp" | "zakres" | "umowa";
  codes: string[];
  /** Kody JGP albo nazwy zakresów umowy. */
  names: string[];
  /** Kwota w zł za okres objęty kontrolą; `null` — okres bez danych (przed 2019 r.). */
  value: number | null;
  /** Hospitalizacje w grupach JGP w okresie (metoda min); `null` przy zakresach i umowie. */
  hospitalizations: number | null;
  /** [rok, kwota całego roku w zł, miesiące objęte kontrolą]. */
  years: [number, number, number[]][];
  /** Lata okresu bez kwot w zestawieniu (przed 2019 r. albo bieżący rok). */
  missingYears: number[];
  /** Rok objęty kontrolą w części: kwota to udział miesięcy (szacunek). */
  estimated: boolean;
}

export interface HospitalControl {
  id: string;
  unit: string;
  start: string | null;
  end: string | null;
  grade: string;
  subject: string;
  topic: string;
  scope: string;
  findings: string[];
  recommendations: string[];
  amount: number | null;
  periods: [string, string][];
  estimates: ControlEstimate[];
}

export interface HospitalControlsEntry {
  /** [rok, rozliczenia NFZ w zł (wszystkie świadczenia), pełny rok 0/1]. */
  nfz: [number, number, 0 | 1][];
  controls: HospitalControl[];
}

export interface HospitalControlsFile { version: 1; source: string; hospitals: Record<string, HospitalControlsEntry> }

/** Kontrola z policzonym udziałem skutków w szacunku. */
export interface HospitalControlRow extends HospitalControl {
  /** Suma szacunków obszarów z kwotą; `null`, gdy żaden obszar nie ma kwoty. */
  checkedValue: number | null;
  /**
   * Skutki / szacunek; `null` bez szacunku, bez skutków albo gdy szacunek nie dotyczy grup JGP. Tylko kontrola rozliczeń
   * grup JGP bada próbę rozliczonych świadczeń; kontrola warunków umowy (np. personel) liczy skutki inaczej (kara umowna),
   * więc udział w kwocie zakresu nic by nie mówił.
   */
  share: number | null;
  /** Szacunek obejmuje tylko część okresu (lata bez danych). */
  partialPeriod: boolean;
}

export interface HospitalControls {
  /** Kontrole od najnowszej. */
  controls: HospitalControlRow[];
  /** Rozliczenia NFZ w latach (wszystkie świadczenia), rosnąco. */
  nfz: { year: string; value: number; full: boolean }[];
  total: { count: number; negative: number; amount: number; checked: number; amountWithEstimate: number };
  /** Lata (rok zakończenia kontroli) od najstarszej do najnowszej kontroli, bez przerw. */
  years: string[];
}

export const controlYear = (c: HospitalControl) => (c.end ?? c.start ?? "").slice(0, 4);

/** Dane zakładki dla szpitala albo `null` (szpital bez kontroli w pliku albo bez pliku). */
export function hospitalControls(file: HospitalControlsFile | null, key: string): HospitalControls | null {
  const entry = file?.hospitals[key];
  if (!entry || !entry.controls.length) return null;
  const controls = entry.controls.map((c): HospitalControlRow => {
    const priced = c.estimates.filter((e) => e.value !== null);
    const checkedValue = priced.length ? priced.reduce((sum, e) => sum + e.value!, 0) : null;
    return {
      ...c, checkedValue,
      share: checkedValue && c.amount && c.estimates.every((e) => e.basis === "jgp") ? c.amount / checkedValue : null,
      partialPeriod: c.estimates.some((e) => e.missingYears.length > 0),
    };
  }).sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));
  const nfz = entry.nfz.map(([year, value, full]) => ({ year: String(year), value, full: full === 1 })).sort((a, b) => a.year.localeCompare(b.year));
  const withEstimate = controls.filter((c) => c.share !== null);
  // Oś wykresu tylko w latach kontroli: osiem lat z rejestru nie mieści podpisów na telefonie, a lata bez kontroli są puste.
  const controlYears = controls.map((c) => Number(controlYear(c))).filter((y) => y > 0);
  const first = Math.min(...controlYears), last = Math.max(...controlYears);
  return {
    controls, nfz,
    total: {
      count: controls.length,
      negative: controls.filter((c) => c.grade === "negatywna").length,
      amount: controls.reduce((sum, c) => sum + (c.amount ?? 0), 0),
      // Tylko kontrole z udziałem (rozliczenia grup JGP): skutki i sprawdzane świadczenia tych samych kontroli.
      checked: withEstimate.reduce((sum, c) => sum + c.checkedValue!, 0),
      amountWithEstimate: withEstimate.reduce((sum, c) => sum + c.amount!, 0),
    },
    years: Array.from({ length: last - first + 1 }, (_, i) => String(first + i)),
  };
}

/** Skutki kontroli w latach (rok zakończenia) i rozliczenia NFZ w tym roku. */
export function controlsByYear(data: HospitalControls) {
  return data.years.map((year) => {
    const list = data.controls.filter((c) => controlYear(c) === year);
    const nfz = data.nfz.find((n) => n.year === year) ?? null;
    return { year, count: list.length, amount: list.reduce((sum, c) => sum + (c.amount ?? 0), 0), nfz: nfz?.value ?? null, full: nfz?.full ?? true };
  });
}

/** Miesiące objęte kontrolą w roku: „cały rok”, „sty–sie”, „mar”. */
const MONTH_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
export function monthsLabel(months: number[]) {
  if (months.length === 12) return "cały rok";
  const sorted = [...months].sort((a, b) => a - b);
  const contiguous = sorted.every((m, i) => !i || m === sorted[i - 1] + 1);
  if (contiguous) return sorted.length === 1 ? MONTH_SHORT[sorted[0] - 1] : `${MONTH_SHORT[sorted[0] - 1]}–${MONTH_SHORT[sorted.at(-1)! - 1]}`;
  return sorted.map((m) => MONTH_SHORT[m - 1]).join(", ");
}

/** Okres „2023-01-01”–„2023-08-31” → „01.01.2023 – 31.08.2023”. */
export function periodLabel([from, to]: [string, string]) {
  const day = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  return `${day(from)} – ${day(to)}`;
}

/** Opis obszaru szacunku: „grupy JGP H52, H55”, „zakres umowy: …”, „wszystkie świadczenia szpitala”. */
export function estimateLabel(estimate: ControlEstimate) {
  if (estimate.basis === "jgp") return `${estimate.codes.length > 1 ? "grupy" : "grupa"} JGP ${estimate.codes.join(", ")}`;
  if (estimate.basis === "zakres") return estimate.names.length > 1 ? `${estimate.names.length} zakresy umowy` : `zakres umowy: ${estimate.names[0]}`;
  return "wszystkie świadczenia szpitala";
}
