import type { HospitalPaymentFile } from "@/lib/hospitalPage";

/**
 * Wszystkie grupy JGP szpitala z kwotami (okno „grupy JGP” w zakładce „Umowa NFZ”). Karta ma tylko sumy i kilka największych kodów,
 * a pełną listę przeglądarka pobiera po otwarciu okna z `/szpitale/<NIP>-<OW>/kody.json` (`src/app/szpitale/[id]/kody.json/route.ts`).
 */
export interface HospitalCodesFile {
  years: string[];
  codes: string[];
  /** [indeks roku, indeks zakresu (jak `HospitalFinance.scopes`), za wykonanie 0/1, indeks kodu JGP, zł] */
  rows: [year: number, scope: number, paid: 0 | 1, code: number, value: number][];
}

export const hospitalCodesPath = (slug: string) => `/szpitale/${slug}/kody.json`;

export function buildHospitalCodes(payment: HospitalPaymentFile | null): HospitalCodesFile {
  return { years: payment?.years ?? [], codes: payment?.codes ?? [], rows: payment?.jgp ?? [] };
}

const files = new Map<string, Promise<HospitalCodesFile>>();

/** Plik kodów szpitala; pobierany raz, nieudane pobranie można powtórzyć. */
export function loadHospitalCodes(slug: string): Promise<HospitalCodesFile> {
  let promise = files.get(slug);
  if (!promise) {
    promise = fetch(hospitalCodesPath(slug)).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<HospitalCodesFile>;
    });
    files.set(slug, promise);
    promise.catch(() => files.delete(slug));
  }
  return promise;
}

/** Grupa JGP w wybranej części rozliczeń: kwota razem oraz w ryczałcie i za wykonanie (zł). */
export interface CodeRow { code: string; value: number; lump: number; paid: number }

/** Grupy JGP roku od największej kwoty; `keep` wybiera część rozliczeń (oddział, zakres, sekcja JGP, pozycja umowy). */
export function codeRows(file: HospitalCodesFile, year: string, keep: (scope: number, paid: 0 | 1, code: string) => boolean): CodeRow[] {
  const y = file.years.indexOf(year);
  const sums = new Map<string, CodeRow>();
  for (const [rowYear, scope, paid, codeIndex, value] of file.rows) {
    const code = file.codes[codeIndex];
    if (rowYear !== y || !keep(scope, paid, code)) continue;
    const row = sums.get(code) ?? { code, value: 0, lump: 0, paid: 0 };
    row.value += value;
    row[paid ? "paid" : "lump"] += value;
    sums.set(code, row);
  }
  return [...sums.values()].sort((a, b) => b.value - a.value || a.code.localeCompare(b.code));
}
