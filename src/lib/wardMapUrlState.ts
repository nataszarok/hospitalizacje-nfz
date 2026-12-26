import { WARD_MAP_PATH } from "@/lib/dashboardNavigation";
import { closureParam, parseClosure, sameClosure, type WardClosure } from "@/lib/wardSimulation";
import { defaultRel, maxFacilityValue, type WardLevel, type WardMetric, type WardQuestion, type WardRel, type WardTraffic, type WardWho } from "@/lib/wardMap";

/** Adres mapy oddziałów (menu „Szpitale”). */
export { WARD_MAP_PATH };
/** Pytanie bez parametrów w adresie. */
export const DEFAULT_WARD_QUESTION = "kardiologia";

export interface WardMapView { lat: number; lon: number; zoom: number }

export interface WardMapState {
  question: string;
  rel: WardRel;
  metric: WardMetric;
  traffic: WardTraffic;
  who: WardWho;
  level: WardLevel;
  /** Środek i przybliżenie mapy; `null` = cała Polska. */
  view: WardMapView | null;
  /** Filtr „Min. hospitalizacji”: placówki z mniejszą liczbą w roku nie są na mapie i nie liczą się do dojazdu; 1 = bez progu. */
  minValue: number;
  /** Symulacja: zamknięte oddziały i szpitale (kolejność zamykania). */
  closed: WardClosure[];
}

const REL_PARAM: Record<WardRel, string> = { na: "na", all: "wszystkie" };

export function defaultWardMapState(questions: Record<string, WardQuestion>): WardMapState {
  const question = questions[DEFAULT_WARD_QUESTION] ? DEFAULT_WARD_QUESTION : Object.keys(questions)[0];
  // Mapa liczy zawsze oczekiwanych pacjentów (waga według płci i wieku mieszkańców); bez wyboru w panelu.
  return { question, rel: defaultRel(questions[question]), metric: "min", traffic: "free", who: "pat", level: "auto", view: null, minValue: 1, closed: [] };
}

/** Zmiana stanu z progiem w granicach nowego pytania: próg nie może usunąć wszystkich placówek. */
export function mergeWardMapState(state: WardMapState, next: Partial<WardMapState>, questions: Record<string, WardQuestion>): WardMapState {
  const merged = { ...state, ...next }; const question = questions[merged.question];
  if (!question || merged.minValue <= 1) return merged;
  return { ...merged, minValue: Math.min(merged.minValue, maxFacilityValue(question, merged.rel)) };
}

/**
 * Stan z adresu: `oddzial` (adres oddziału), `wariant` (np. dzieci), `swiadczenia` (pytanie o grupy JGP), `gdzie`
 * (na / wszystkie; brak = domyślne pytania), `korki=szczyt`, `miara=km`, `jednostka=siatka|gminy|powiaty`,
 * `min` (najmniejsza liczba hospitalizacji placówki), `mapa=szer,dł,przybliżenie`, `zamkniete=OW|NIP` (cały szpital) albo `OW|NIP:oddział` (powtarzalny). Nieznane wartości = domyślne.
 */
export function parseWardMapState(params: URLSearchParams, questions: Record<string, WardQuestion>): WardMapState {
  const state = defaultWardMapState(questions);
  const ward = params.get("oddzial");
  const jgp = params.get("swiadczenia");
  const variant = params.get("wariant");
  const entries = Object.entries(questions);
  const pick = (jgp && questions[jgp] && (!ward || questions[jgp].ward === ward) ? jgp : null)
    ?? entries.find(([, q]) => q.ward === ward && variant && q.variantSlug === variant)?.[0]
    ?? (ward && questions[ward]?.ward === ward ? ward : null)
    ?? entries.find(([, q]) => q.ward === ward)?.[0];
  if (pick) { state.question = pick; state.rel = defaultRel(questions[pick]); }
  const rel = (Object.entries(REL_PARAM).find(([, v]) => v === params.get("gdzie"))?.[0] ?? null) as WardRel | null;
  const q = questions[state.question];
  if (rel && (q.jLabel || q.tJ?.length)) state.rel = rel;
  if (params.get("miara") === "km") state.metric = "km";
  if (params.get("korki") === "szczyt" && state.metric === "min") state.traffic = "peak";
  // Dawny parametr `kto` (mieszkańcy / pacjenci) pomijamy: liczymy zawsze pacjentów.
  const level = params.get("jednostka");
  if (level === "siatka") state.level = "cell";
  if (level === "gminy") state.level = "gm";
  if (level === "powiaty") state.level = "pw";
  const min = Number(params.get("min"));
  if (Number.isInteger(min) && min > 1) state.minValue = Math.min(min, maxFacilityValue(q, state.rel));
  const view = params.get("mapa")?.split(",").map(Number);
  if (view?.length === 3 && view.every(Number.isFinite) && view[0] > 48 && view[0] < 56 && view[1] > 13 && view[1] < 25 && view[2] >= 5 && view[2] <= 16) {
    state.view = { lat: view[0], lon: view[1], zoom: view[2] };
  }
  for (const value of params.getAll("zamkniete").flatMap((v) => v.split(","))) {
    const closure = parseClosure(value);
    if (closure && !state.closed.some((c) => sameClosure(c, closure))) state.closed.push(closure);
  }
  return state;
}

/** Parametry adresu: tylko ustawienia inne niż domyślne (link otwiera ten sam widok). */
export function wardMapSearchParams(state: WardMapState, questions: Record<string, WardQuestion>): URLSearchParams {
  const params = new URLSearchParams(); const q = questions[state.question];
  if (!q) return params;
  if (state.question !== DEFAULT_WARD_QUESTION || q.ward !== DEFAULT_WARD_QUESTION) params.set("oddzial", q.ward);
  if (q.variantSlug) params.set("wariant", q.variantSlug);
  if (q.jLabel) params.set("swiadczenia", state.question);
  if (state.rel !== defaultRel(q)) params.set("gdzie", REL_PARAM[state.rel]);
  if (state.metric === "km") params.set("miara", "km");
  if (state.traffic === "peak" && state.metric === "min") params.set("korki", "szczyt");
  if (state.level !== "auto") params.set("jednostka", { cell: "siatka", gm: "gminy", pw: "powiaty" }[state.level]);
  if (state.minValue > 1) params.set("min", String(state.minValue));
  state.closed.forEach((closure) => params.append("zamkniete", closureParam(closure)));
  if (state.view) params.set("mapa", `${state.view.lat.toFixed(2)},${state.view.lon.toFixed(2)},${Math.round(state.view.zoom * 4) / 4}`);
  return params;
}

export function wardMapHref(state: WardMapState, questions: Record<string, WardQuestion>): string {
  const query = wardMapSearchParams(state, questions).toString();
  return query ? `${WARD_MAP_PATH}?${query}` : WARD_MAP_PATH;
}
