import { FINANCE_FORMS } from "@/lib/financeReport";

/** Sortowanie tabeli raportu finansów. */
export type FinanceSortKey = "name" | "revenue" | "result" | "margin" | "debt" | "liquidity" | "staff";

/**
 * Stan raportu `/finanse` w adresie: `rok` (rok raportu; bez parametru — najnowszy), `poziom` (poziom sieci PSZ, indeks 0–5),
 * `forma=spzoz|spolka|instytut`, `sort=nazwa|przychody|wynik|marza|zobowiazania|plynnosc|kadra` i `kier=rosnaco|malejaco`
 * (tylko gdy inne niż domyślne: wynik netto rosnąco, czyli od największej straty).
 */
export interface FinanceUrlState {
  year: string | null;
  level: number | null;
  form: string;
  sort: { key: FinanceSortKey; desc: boolean };
}

export const DEFAULT_FINANCE_SORT = { key: "result", desc: false } as const satisfies FinanceUrlState["sort"];
export const DEFAULT_FINANCE_STATE: FinanceUrlState = { year: null, level: null, form: "", sort: DEFAULT_FINANCE_SORT };

const FORM_PARAM: Record<(typeof FINANCE_FORMS)[number], string> = { "SP ZOZ": "spzoz", "spółka": "spolka", "instytut": "instytut" };
const SORT_PARAM: Record<FinanceSortKey, string> = {
  name: "nazwa", revenue: "przychody", result: "wynik", margin: "marza", debt: "zobowiazania", liquidity: "plynnosc", staff: "kadra",
};

/** Domyślny kierunek kolumny: nazwa alfabetycznie, wynik i płynność od najgorszych, reszta malejąco. */
export const defaultFinanceSortDesc = (key: FinanceSortKey) => !(key === "name" || key === "result" || key === "liquidity" || key === "margin");

export function readFinanceUrlState(search: string, years: string[], levels: number): FinanceUrlState {
  const params = new URLSearchParams(search);
  const year = params.get("rok");
  const level = params.get("poziom");
  const form = (Object.entries(FORM_PARAM) as [string, string][]).find(([, param]) => param === params.get("forma"))?.[0] ?? "";
  const key = (Object.entries(SORT_PARAM) as [FinanceSortKey, string][]).find(([, param]) => param === params.get("sort"))?.[0] ?? DEFAULT_FINANCE_SORT.key;
  const direction = params.get("kier");
  return {
    year: year && years.includes(year) ? year : null,
    level: level !== null && /^\d$/.test(level) && Number(level) < levels ? Number(level) : null,
    form,
    sort: { key, desc: direction === "malejaco" ? true : direction === "rosnaco" ? false : defaultFinanceSortDesc(key) },
  };
}

/** Parametry adresu (z „?”, pusty bez zmian). Rok najnowszy i domyślne sortowanie nie trafiają do adresu. */
export function financeUrlSearch(state: FinanceUrlState, latest: string): string {
  const params = new URLSearchParams();
  if (state.year && state.year !== latest) params.set("rok", state.year);
  if (state.level !== null) params.set("poziom", String(state.level));
  if (state.form) params.set("forma", FORM_PARAM[state.form as keyof typeof FORM_PARAM]);
  if (state.sort.key !== DEFAULT_FINANCE_SORT.key) params.set("sort", SORT_PARAM[state.sort.key]);
  if (state.sort.desc !== defaultFinanceSortDesc(state.sort.key)) params.set("kier", state.sort.desc ? "malejaco" : "rosnaco");
  const text = params.toString();
  return text ? `?${text}` : "";
}
