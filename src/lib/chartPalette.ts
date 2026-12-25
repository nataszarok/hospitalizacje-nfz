/**
 * Kolory wykresów (DESIGN.md 2.2 i 2.5). Każdy kolor to token `--color-*` z globals.css; w trybie nocnym token ma inną wartość.
 * Komponenty używają `CHART_COLORS` (napisy `var(--color-…)`): atrybuty SVG i style HTML czytają zmienne CSS same, więc
 * kolor zmienia się z motywem bez ponownego rysowania. Plotly nie czyta zmiennych CSS: figurę przed `Plotly.react` przepuść
 * przez `resolveChartColors` (podstawia wartości aktywnego motywu) i rysuj ponownie po zmianie motywu (`useColorScheme`).
 * Jasne wartości (`LIGHT_TOKENS`) czyta obraz podglądu linku (bez CSS) i test zgodności z globals.css.
 */
export const LIGHT_TOKENS = {
  "--color-text": "#253B3A",
  "--color-text-secondary": "#536C68",
  "--color-text-tertiary": "#6C827E",
  "--color-border": "#D9E6E3",
  "--color-border-strong": "#B9CEC9",
  "--color-chart-grid": "#E6EFEC",
  "--color-background": "#FFFFFF",
  "--color-background-muted": "#EDF4F1",
  "--color-data-strong": "#1B3D78",
  "--color-data": "#2856A3",
  "--color-data-soft": "#9DB4DB",
  "--color-data-muted": "#B5C7E6",
  "--color-data-mid": "#6F8FC9",
  "--color-data-faint": "#E4EAF4",
  "--color-data-neutral-strong": "#8FA6A1",
  "--color-data-neutral": "#A9BCB7",
  "--color-data-neutral-faint": "#CFDCD8",
  "--color-signal": "#C65D2E",
  "--color-positive": "#1D6B3A",
  "--color-deviation-up": "#B4441B",
  "--color-deviation-up-soft": "#E3A27F",
  "--color-deviation-down-soft": "#8FB0DD",
  "--color-on-data": "#FFFFFF",
  "--color-pick-1": "#7B3FA0",
  "--color-pick-2": "#1A9850",
  "--color-pick-3": "#D6338A",
  "--color-pick-4": "#B88A00",
  "--color-pick-5": "#0097A7",
  "--color-pick-6": "#9A5B13",
  "--color-scale-on-low": "#253B3A",
  "--color-scale-on-high": "#FFFFFF",
  "--color-scale-outline": "#FFFFFF",
  "--color-severity-1": "#1B3D78",
  "--color-severity-2": "#2856A3",
  "--color-severity-3": "#6F8FC9",
  "--color-severity-4": "#9DB4DB",
  "--color-severity-5": "#E4EAF4",
  "--color-change-1": "#E3A27F",
  "--color-change-2": "#B4441B",
  "--color-map-dot": "#466EAF",
  "--color-map-dot-soft": "#A9BEDE",
  "--color-travel-1": "#E3ECE9",
  "--color-travel-2": "#C7D7D2",
  "--color-travel-3": "#A9BCB7",
  "--color-travel-4": "#7F9893",
  "--color-travel-5": "#4F6964",
  "--color-point-other": "rgba(152, 162, 179, 0.5)",
  "--color-point-base": "rgba(40, 86, 163, 0.55)",
} as const;
export type ChartToken = keyof typeof LIGHT_TOKENS;

const token = <T extends ChartToken>(name: T) => `var(${name})` as const;

export const CHART_COLORS = {
  text: token("--color-text"),
  textSecondary: token("--color-text-secondary"),
  textTertiary: token("--color-text-tertiary"),
  border: token("--color-border"),
  borderStrong: token("--color-border-strong"),
  grid: token("--color-chart-grid"),
  background: token("--color-background"),
  backgroundMuted: token("--color-background-muted"),
  dataStrong: token("--color-data-strong"),
  data: token("--color-data"),
  dataSoft: token("--color-data-soft"),
  dataMuted: token("--color-data-muted"),
  dataMid: token("--color-data-mid"),
  dataFaint: token("--color-data-faint"),
  dataNeutralStrong: token("--color-data-neutral-strong"),
  dataNeutral: token("--color-data-neutral"),
  dataNeutralFaint: token("--color-data-neutral-faint"),
  signal: token("--color-signal"),
  positive: token("--color-positive"),
  /** Tekst i obrys na pełnym kolorze danych (liczba na słupku, obwódka punktu). */
  onData: token("--color-on-data"),
} as const;

/** Jasne wartości `CHART_COLORS` (podgląd linku: obraz bez CSS). */
export const CHART_COLORS_LIGHT = Object.fromEntries(
  Object.entries(CHART_COLORS).map(([key, value]) => [key, LIGHT_TOKENS[value.slice(4, -1) as ChartToken]]),
) as { readonly [K in keyof typeof CHART_COLORS]: string };

/**
 * Skala odchylenia (lejek, różnica wobec podobnych): ciepłe w górę, w granicach neutralna szarość z zielenią
 * (ośrodek bez sygnału nie przyciąga wzroku), poniżej 95% jasny błękit, poniżej 99,8% granat.
 * Wybrany ośrodek ma na tym wykresie tę samą gwiazdę w kolorze sygnału co na pozostałych.
 */
export const DEVIATION_COLORS = {
  up95: token("--color-deviation-up-soft"), up998: token("--color-deviation-up"),
  down95: token("--color-deviation-down-soft"), down998: token("--color-data"), within: CHART_COLORS.dataNeutral,
} as const;

/**
 * Wspólna paleta wykresów punktowych świadczeniodawców (karta grupy JGP i eksplorator).
 * Kolory wybranych województw i miast: kontrastowe wobec niebieskiej skali mapy, bez czerwieni i pomarańczu
 * (zarezerwowanych dla wybranego ośrodka). Sprawdzone walidatorem palety (jasność, nasycenie, odstęp ΔE ≥ 15
 * przy normalnym widzeniu; dla daltonizmu dodatkowo podpisy w legendzie).
 */
export const REGION_PICK_COLORS = [
  token("--color-pick-1"), token("--color-pick-2"), token("--color-pick-3"), token("--color-pick-4"), token("--color-pick-5"), token("--color-pick-6"),
];
/**
 * Kropka placówki na mapie, ta sama na każdej mapie (strona główna, katalog, mapa oddziałów): grupa główna, pośrednia, pozostałe.
 * Pełny kolor bez przezroczystości: kropka wygląda tak samo na każdym tle. Wybrana albo zamknięta: `CHART_COLORS.signal`.
 */
export const MAP_DOT_COLORS = { main: token("--color-map-dot"), mid: CHART_COLORS.dataMid, soft: token("--color-map-dot-soft") } as const;

/**
 * Skala dojazdu (tło mapy oddziałów, `--color-travel-1…5`): szarość z zielenią, od najbliżej (jasny) do najdalej
 * (ciemny), w obu motywach, jak każda skala mapy (DESIGN.md 2.5). Osobna od błękitów, bo na tle stoją kropki placówek w błękicie danych (DESIGN.md, 6).
 */
export const TRAVEL_COLORS = [
  token("--color-travel-1"), token("--color-travel-2"), token("--color-travel-3"), token("--color-travel-4"), token("--color-travel-5"),
] as const;
/** Ośrodki spoza wybranych obszarów, gdy coś jest wyróżnione. */
export const OTHER_POINT = token("--color-point-other");
/** Ośrodki, gdy nic nie jest wyróżnione. */
export const BASE_POINT = token("--color-point-base");

/** Wartość tokenu w aktywnym motywie; bez przeglądarki albo bez arkusza CSS (testy) — wartość jasna. */
export function chartTokenValue(name: string): string {
  const light = (LIGHT_TOKENS as Record<string, string>)[name];
  if (typeof document === "undefined") return light ?? "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || light || "";
}

/**
 * Kolor dla płótna (`ctx.fillStyle`, `L.canvas`): płótno nie czyta `var(--color-…)`. Wywołuj raz na rysowanie, nie w pętli
 * po komórkach, i rysuj ponownie po zmianie motywu (`useColorScheme`).
 */
export const canvasColor = (color: string): string => resolveChartColors(color);

/**
 * Figura Plotly z wartościami kolorów zamiast `var(--color-…)` (w każdym napisie: kolory, szablony dymków z `<span style>`).
 * Wywołuj przy każdym rysowaniu: wynik zależy od aktywnego motywu.
 */
export function resolveChartColors<T>(value: T): T {
  const cache = new Map<string, string>();
  const resolveText = (text: string) => text.includes("var(--")
    ? text.replace(/var\((--[a-z0-9-]+)\)/g, (_, name: string) => {
      if (!cache.has(name)) cache.set(name, chartTokenValue(name));
      return cache.get(name) || `var(${name})`;
    })
    : text;
  const walk = (item: unknown): unknown => {
    if (typeof item === "string") return resolveText(item);
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === "object" && Object.getPrototypeOf(item) === Object.prototype) {
      return Object.fromEntries(Object.entries(item).map(([key, inner]) => [key, walk(inner)]));
    }
    return item;
  };
  return walk(value) as T;
}

/**
 * Skala „ciemniej = gorzej” (raport finansów: płynność, zadłużenie, marża): stopień 0 = najgorzej (granat), 4 = najlepiej
 * (najjaśniejszy błękit). Własne tokeny, bo ta skala jest też na mapie płynności: w nocy się nie odwraca (DESIGN.md 2.5).
 */
export const SEVERITY_COLORS = [
  token("--color-severity-1"), token("--color-severity-2"), token("--color-severity-3"), token("--color-severity-4"), token("--color-severity-5"),
] as const;
/** Skala map (`scaleColor`): podpis na jasnym i na ciemnym końcu oraz obwódka kropek w kolorach skali. */
export const MAP_SCALE_INK = { onLow: token("--color-scale-on-low"), onHigh: token("--color-scale-on-high"), outline: token("--color-scale-outline") } as const;
/** O ile dalej po zmianie (mapa symulacji): ciemniej = więcej, w obu motywach. */
export const CHANGE_COLORS = [token("--color-change-1"), token("--color-change-2")] as const;

/** `Plotly.react` z kolorami aktywnego motywu (zamiast `var(--color-…)`, których Plotly nie czyta). */
export function plotlyReact(
  plotly: { react: (...args: never[]) => unknown },
  element: HTMLElement,
  data: unknown,
  layout?: unknown,
  config?: unknown,
) {
  return (plotly.react as (...args: unknown[]) => unknown)(element, resolveChartColors(data), resolveChartColors(layout), config);
}

/** `Plotly.restyle` z kolorami aktywnego motywu. */
export function plotlyRestyle(plotly: { restyle: (...args: never[]) => unknown }, element: HTMLElement, update: unknown, traces?: number[]) {
  return (plotly.restyle as (...args: unknown[]) => unknown)(element, resolveChartColors(update), traces);
}

/** `Plotly.relayout` z kolorami aktywnego motywu. */
export function plotlyRelayout(plotly: { relayout: (...args: never[]) => unknown }, element: HTMLElement, update: unknown) {
  return (plotly.relayout as (...args: unknown[]) => unknown)(element, resolveChartColors(update));
}
