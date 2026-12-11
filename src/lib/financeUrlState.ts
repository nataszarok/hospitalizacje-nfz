/** Sortowanie tabeli raportu finansów. */
export type FinanceSortKey = "name" | "revenue" | "result" | "margin" | "debt" | "liquidity" | "staff";

/**
 * Stan raportu `/finanse` w adresie: `poziom` (poziom sieci PSZ, indeks 0–5), `sort=nazwa|przychody|wynik|marza|zobowiazania|plynnosc|kadra` i `kier=rosnaco|malejaco`
 * (tylko gdy inne niż domyślne: wynik netto rosnąco, czyli od największej straty). Raport pokazuje zawsze najnowszy rok.
 */
export interface FinanceUrlState {
  level: number | null;
  sort: { key: FinanceSortKey; desc: boolean };
}

export const DEFAULT_FINANCE_SORT = { key: "result", desc: false } as const satisfies FinanceUrlState["sort"];
export const DEFAULT_FINANCE_STATE: FinanceUrlState = { level: null, sort: DEFAULT_FINANCE_SORT };

const SORT_PARAM: Record<FinanceSortKey, string> = {
  name: "nazwa", revenue: "przychody", result: "wynik", margin: "marza", debt: "zobowiazania", liquidity: "plynnosc", staff: "kadra",
};

/** Domyślny kierunek kolumny: nazwa alfabetycznie, wynik i płynność od najgorszych, reszta malejąco. */
export const defaultFinanceSortDesc = (key: FinanceSortKey) => !(key === "name" || key === "result" || key === "liquidity" || key === "margin");

export function readFinanceUrlState(search: string, levels: number): FinanceUrlState {
  const params = new URLSearchParams(search);
  const level = params.get("poziom");
  const key = (Object.entries(SORT_PARAM) as [FinanceSortKey, string][]).find(([, param]) => param === params.get("sort"))?.[0] ?? DEFAULT_FINANCE_SORT.key;
  const direction = params.get("kier");
  return {
    level: level !== null && /^\d$/.test(level) && Number(level) < levels ? Number(level) : null,
    sort: { key, desc: direction === "malejaco" ? true : direction === "rosnaco" ? false : defaultFinanceSortDesc(key) },
  };
}

/** Parametry adresu (z „?”, pusty bez zmian). Domyślne sortowanie nie trafia do adresu. */
export function financeUrlSearch(state: FinanceUrlState): string {
  const params = new URLSearchParams();
  if (state.level !== null) params.set("poziom", String(state.level));
  if (state.sort.key !== DEFAULT_FINANCE_SORT.key) params.set("sort", SORT_PARAM[state.sort.key]);
  if (state.sort.desc !== defaultFinanceSortDesc(state.sort.key)) params.set("kier", state.sort.desc ? "malejaco" : "rosnaco");
  const text = params.toString();
  return text ? `?${text}` : "";
}
