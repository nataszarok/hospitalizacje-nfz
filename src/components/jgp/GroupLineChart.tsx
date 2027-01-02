"use client";
import { useColorScheme } from "@/lib/useColorScheme";
import { plotlyReact, plotlyRelayout, plotlyRestyle, resolveChartColors } from "@/lib/chartPalette";

import { useEffect, useRef, useState } from "react";
import { usePlotResize } from "@/lib/usePlotResize";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { activeSpan, monthYears, movingAverage, movingRatio, ratioSeries, sumByYear, type ChartPeriod } from "@/lib/jgpCard";
import { baselineShape, categoryAxis, chartLayout, countAxis, makeHoverTrace, measureAxis, monthAxis, percentAxis, PLOTLY_CONFIG, wrapChartLabel, type PlotElement } from "@/lib/plotlyChart";
import { loadPlotly } from "@/lib/plotlyLoader";
import { nearestLine, type PixelSeries } from "@/lib/lineHitTest";
import { plotlyDataBox, plotlyDataPixel, type Box } from "@/lib/tooltipPosition";
import { CHART_COLORS } from "@/lib/chartPalette";
import { useCompactPhone } from "@/components/CompactPhone";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import base from "./JgpPage.module.css";

const MONTHS = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
const BASE = CHART_COLORS.borderStrong;
const PRIMARY = CHART_COLORS.data;
const SELECTED = CHART_COLORS.signal;
// Tło wybranego roku (jak „wybrany rok” w makietach karty); to samo tło ma kolumna roku w mapie ciepła (.heatBand).
const YEAR_BAND = "rgba(31, 138, 112, 0.10)";
/** Promień trafienia w linię (px): najechanie i kliknięcie wybierają najbliższą linię w tym promieniu. */
const HIT_DISTANCE = 12;
/** Dotknięcie: trafienie z odległości `HIT_DISTANCE` × tyle (palec jest mniej dokładny niż kursor). */
const TOUCH_HIT_FACTOR = 2;
/** Dotknięcie, nie przesunięcie: palec przesunął się najwyżej o tyle pikseli. */
const TAP_SLOP = 10;
/** Kliknięcie tyle ms po dotknięciu to kliknięcie zastępcze przeglądarki (pomijamy je). */
const TOUCH_CLICK_MS = 600;
const integer = (value: number) => Math.round(value).toLocaleString("pl-PL");

/** Zaznaczony okres na osi miesięcy (np. okres objęty kontrolą): pasmo pod danymi z podpisem u góry. */
export interface ChartBand {
  from: string;
  to: string;
  label?: string;
  /** Kolor serii, której dotyczy pasmo (np. szpital na wykresie kilku szpitali): wypełnienie w tym kolorze, przezroczyste. */
  color?: string;
  /** Krycie wypełnienia w kolorze `color` (domyślnie 0,10); wyższe dla pasma, które ma się wyróżniać (np. okres kontroli). */
  opacity?: number;
}

/** Przezroczyste wypełnienie pasma w kolorze serii („#RRGGBB” → rgba). */
export const bandFill = (input: string, opacity = 0.10) => {
  const color = resolveChartColors(input);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
};
/**
 * Znacznik zdarzenia (np. koniec kontroli): pionowa linia kropkowana z podpisem (DESIGN.md 6.2).
 * `line: false` — bez linii i podpisu (zdarzenie drugorzędne, np. zmiana wyceny bez reakcji liczby hospitalizacji).
 * `triangle` — mały trójkąt na osi czasu (np. każda zmiana wyceny); linia kończy się nad trójkątem.
 * `title` i `details` — dymek po najechaniu na linię, podpis albo trójkąt; wskazany trójkąt rośnie i ciemnieje, jak wskazana kropka.
 * Znacznik bez `title` i `details` (np. w artykułach) nie reaguje na najechanie.
 */
export interface ChartMarker { date: string; label: string; line?: boolean; triangle?: boolean; title?: string; details?: string[] }

/** Marginesy wykresu w poziomie (px): oś wartości po lewej, odstęp po prawej. */
const MARGIN_LEFT = 56;
const MARGIN_RIGHT = 16;
/** Przybliżona szerokość znaku podpisu (font 12 px) i odstęp podpisu od linii. */
const LABEL_CHAR_PX = 7;
const LABEL_GAP_PX = 6;
/** Odległość kursora od znacznika (px), przy której pokazujemy jego dymek; trójkąt reaguje tylko przy osi. */
const MARKER_HIT_PX = 6;
const TICK_HIT_PX = 14;
/** Trójkąt na osi: wielkość znaku (px) zwykła i wskazana; linia znacznika kończy się nad nim. */
const TRIANGLE_PX = 10;
const TRIANGLE_HOVER_PX = 15;

/**
 * Czy podpis znacznika ma stać po lewej stronie linii: na prawo od linii brakuje miejsca na cały podpis.
 * `plotWidth` 0 (szerokość nieznana) — reguła zapasowa: znacznik w ostatnich 20% osi.
 */
export function markerLabelOnLeft(marker: ChartMarker, range: [string, string] | string[], plotWidth: number): boolean {
  const [from, to] = range.map((value) => Date.parse(value));
  const position = (Date.parse(marker.date) - from) / (to - from);
  if (!plotWidth) return position > 0.8;
  return (1 - position) * plotWidth < marker.label.length * LABEL_CHAR_PX + LABEL_GAP_PX;
}

/**
 * Wiersz podpisu każdego znacznika (0 = górny): podpisy, które w poziomie nie zachodzą na siebie, stoją w jednym wierszu
 * (np. kilka zmian wyceny w różnych latach), zachodzące schodzą wiersz niżej. Szerokość podpisu jak w `markerLabelOnLeft`.
 * `plotWidth` 0 (szerokość nieznana) — każdy znacznik w osobnym wierszu.
 */
export function markerLabelRows(markers: readonly ChartMarker[], range: [string, string] | string[], plotWidth: number): number[] {
  if (!plotWidth) return markers.map((_, i) => i);
  const [from, to] = range.map((value) => Date.parse(value));
  const ends: [number, number][][] = [];
  const order = markers.map((marker, i) => ({ marker, i })).sort((a, b) => Date.parse(a.marker.date) - Date.parse(b.marker.date));
  const rows = new Array<number>(markers.length);
  for (const { marker, i } of order) {
    const x = ((Date.parse(marker.date) - from) / (to - from)) * plotWidth;
    const width = marker.label.length * LABEL_CHAR_PX + LABEL_GAP_PX;
    const [x0, x1] = markerLabelOnLeft(marker, range, plotWidth) ? [x - width, x] : [x, x + width];
    let row = ends.findIndex((spans) => spans.every(([a, b]) => x1 + LABEL_GAP_PX <= a || x0 >= b + LABEL_GAP_PX));
    if (row < 0) row = ends.push([]) - 1;
    ends[row].push([x0, x1]);
    rows[i] = row;
  }
  return rows;
}

/** Kraniec pasma: od połowy miesiąca przed `from` do połowy miesiąca `to` (jak tło wybranego roku). */
function bandEdges(from: string, to: string): [string, string] {
  const [year, month] = from.split("-").map(Number);
  const before = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
  return [`${before}-16`, `${to}-16`];
}

// Stałe puste listy: nowa pusta tablica przy każdym renderze przerysowywałaby wykres.
const NO_BANDS: ChartBand[] = [];
const NO_MARKERS: ChartMarker[] = [];

export interface ChartLine {
  key: string;
  name: string;
  /** Druga linia podpowiedzi, np. miasto i województwo. */
  detail?: string;
  values: number[];
  /** „primary” — kraj albo suma; „selected” — wybrany szpital; „reference” — linia odniesienia (np. Polska na karcie szpitala:
   * kropkowana, szara, bez kropek; DESIGN.md 6.2); domyślnie szara linia ośrodka. */
  tone?: "primary" | "selected" | "reference";
  /** Własny kolor (linie województw); ma pierwszeństwo przed `tone`. */
  color?: string;
  /** Kolor linii ośrodka po najechaniu (każdy ośrodek inny); domyślnie niebieski. */
  accent?: string;
  /** Cienka, półprzezroczysta linia w kolorze `color` (np. ośrodki wybranych województw). */
  thin?: boolean;
  /** Mianownik (np. hospitalizacje miesięcznie): wykres pokazuje `values / base` w procentach. */
  base?: number[];
  /** Tylko okres aktywności (`activeSpan`): bez zer przed pierwszą i po ostatniej wartości (ośrodek zaczął albo przestał leczyć). */
  activeOnly?: boolean;
  /** Tylko lata z danymi: rok bez hospitalizacji (suma `base ?? values` równa 0) to przerwa w linii, także w środku okresu. */
  activeYearsOnly?: boolean;
}

/**
 * Maska okresu z danymi (`true` = punkt jest rysowany) albo `null`, gdy linia pokazuje wszystkie punkty.
 * `activeOnly`: od pierwszej do ostatniej wartości dodatniej. `activeYearsOnly`: lata z dodatnią sumą `base ?? values`
 * (w trybie lat `values` są już sumami lat). Punkt poza maską to brak danych (`null`, przerwa w linii; DESIGN.md 6.4), nie 0.
 */
function activeMask(line: ChartLine, period: ChartPeriod, months: string[]): boolean[] | null {
  if (line.activeYearsOnly) {
    const activity = line.base ?? line.values;
    if (period === "year") return activity.map((value) => value > 0);
    const totals = new Map<string, number>();
    months.forEach((month, i) => totals.set(month.slice(0, 4), (totals.get(month.slice(0, 4)) ?? 0) + (activity[i] ?? 0)));
    return months.map((month) => (totals.get(month.slice(0, 4)) ?? 0) > 0);
  }
  if (line.activeOnly) {
    const span = activeSpan(line.values);
    return line.values.map((_, i) => span !== null && i >= span[0] && i <= span[1]);
  }
  return null;
}

/**
 * Miesiące spoza źródła danych (`missing`, np. grupy JGP nie było wtedy w katalogu): zero to brak danych (przerwa w linii,
 * DESIGN.md 6.4), nie 0. Wartość dodatnia zostaje (np. pojedyncze rozliczenia po wycofaniu grupy). Tylko tryb miesięcy.
 */
function withMissing(mask: boolean[] | null, line: ChartLine, period: ChartPeriod, missing?: readonly boolean[]): boolean[] | null {
  if (!missing?.some(Boolean) || period === "year") return mask;
  const activity = line.base ?? line.values;
  return line.values.map((_, i) => (mask ? mask[i] : true) && !(missing[i] && !activity[i]));
}

/** Zakres osi miesięcy: pół miesiąca przed pierwszym i po ostatnim punkcie (punkt to 1. dzień miesiąca). */
function monthRange(months: string[]): [string, string] {
  const [year, month] = months[0].split("-").map(Number);
  const before = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
  return [`${before}-16`, `${months.at(-1)}-16`];
}

/** Ciągłe odcinki maski: [od, do] włącznie. */
function runs(mask: boolean[]): [number, number][] {
  const out: [number, number][] = [];
  mask.forEach((on, i) => {
    if (!on) return;
    if (i > 0 && mask[i - 1]) out[out.length - 1][1] = i;
    else out.push([i, i]);
  });
  return out;
}

/**
 * Punkty (wartość miesiąca) i linia (średnia 3M) serii; dla udziału: procent miesiąca i procent z 3 miesięcy.
 * Lata: punkt = suma roku (udział z sum roku), linia łączy punkty. Z maską (`activeMask`) średnia 3M liczy się
 * osobno w każdym odcinku z danymi: miesiące bez danych nie zaniżają średniej po przerwie.
 */
function seriesOf(line: ChartLine, period: ChartPeriod, months: string[], missing?: readonly boolean[]) {
  const points = line.base ? ratioSeries(line.values, line.base) : line.values as (number | null)[];
  const mask = withMissing(activeMask(line, period, months), line, period, missing);
  if (mask) {
    const trimmed = points.map((value, i) => mask[i] ? value : null);
    if (period === "year") return { points: trimmed, average: trimmed };
    const average: (number | null)[] = line.values.map(() => null);
    for (const [from, to] of runs(mask)) {
      const values = line.values.slice(from, to + 1);
      const part = line.base && !line.activeOnly ? movingRatio(values, line.base.slice(from, to + 1)) : movingAverage(values);
      part.forEach((value, i) => { average[from + i] = value; });
    }
    return { points: trimmed, average };
  }
  if (period === "year") return { points, average: points };
  return { points, average: line.base ? movingRatio(line.values, line.base) : movingAverage(line.values) };
}

/** Seria zsumowana w latach (wartości i mianownik). */
const yearlyLine = (line: ChartLine, months: string[]): ChartLine => ({ ...line, values: sumByYear(months, line.values), base: line.base ? sumByYear(months, line.base) : undefined });

/**
 * Wykres miesięcy: kropka = wartość w miesiącu, linia = średnia krocząca z 3 miesięcy (3M MA;
 * na początku serii średnia z dostępnych miesięcy).
 * Najechanie: wskazana kropka rośnie i zmienia kolor (osobna seria-znacznik, jak w `attachHoverMarker`),
 * a cała seria ośrodka jest rysowana na wierzchu w jego kolorze. Zmieniamy tylko serie nakładki.
 * Dymek HTML (`ChartTooltip` + `placeTooltip`, DESIGN.md 6.3): obok kropki, może wyjść poza wykres, cała nazwa.
 * Wybrany ośrodek (`tone: "selected"`): pozostałe linie są przygaszone. Najechanie na nie podświetla na chwilę
 * samą linię (bez kropek serii) w domyślnym niebieskim i pokazuje dymek.
 * Najechanie i kliknięcie: najbliższa linia w promieniu `HIT_DISTANCE` (`nearestLine`: kropki i odcinki średniej
 * w pikselach). Hover Plotly wybierał przy nakładających się kropkach pierwszą serię, nie najbliższą.
 * Wszystkie serie są typu `scattergl` (jak w eksploratorze): `restyle` serii SVG w trakcie najechania
 * przerysowuje dymek podpowiedzi, wywołuje kolejne najechanie i przepełnia stos.
 */
export function GroupLineChart({ months, lines, valueLabel, ariaLabel, legend = false, onSelect, onHover, height = 400, selectedColor = SELECTED, selectedLabel, highlightYear, note, fitAxis = false, period = "month", modeBar = true, bands = NO_BANDS, markers = NO_MARKERS, missing }: {
  /** Miesiące jako „RRRR-MM”. */
  months: string[];
  /** „year”: suma każdego roku zamiast miesięcy (te same wymiary wykresu). */
  period?: ChartPeriod;
  /** Oś udziału dopasowana do danych, nie od zera (np. % nagłych w okolicy 85–95%). */
  fitAxis?: boolean;
  lines: ChartLine[];
  valueLabel: string;
  ariaLabel: string;
  /** Legenda z nazwami serii (np. województwa). */
  legend?: boolean;
  /** Kliknięcie linii albo kropki: klucz serii (np. wybór ośrodka). */
  onSelect?: (key: string) => void;
  /** Najechanie na serię i zjechanie z wykresu (`null`). */
  onHover?: (key: string | null) => void;
  height?: number;
  /** Kolor linii wybranego ośrodka (domyślnie kolor sygnału). */
  selectedColor?: string;
  /** Podpis na końcu linii wybranego ośrodka (nazwa; długa w kilku liniach). */
  selectedLabel?: string;
  /** Rok wyróżniony tłem (jak pasek „wybrany rok” w dokumencie karty), np. rok wybrany na karcie. */
  highlightYear?: string;
  /** Objaśnienie pod osią X, wewnątrz wykresu (zamiast osobnego akapitu pod nim). */
  note?: string;
  /** Pasek narzędzi Plotly; bez niego, gdy wykres ma przycisk powiększenia (`ChartExpand`) w tym samym rogu. */
  modeBar?: boolean;
  /** Zaznaczone okresy (miesiące „RRRR-MM”, włącznie), np. okres objęty kontrolą. */
  bands?: ChartBand[];
  /** Znaczniki zdarzeń (data „RRRR-MM-DD”), np. koniec kontroli. */
  markers?: ChartMarker[];
  /** Miesiące spoza źródła danych (`true`; np. grupy nie było w katalogu): zero w nich to przerwa w linii, nie 0. */
  missing?: readonly boolean[];
}) {
  const chartRef = useRef<HTMLDivElement>(null);
  usePlotResize(chartRef);
  const shellRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ anchor: Box; title: string; context: string; lines: string[] } | null>(null);
  // Zamknięcie arkusza dymka na telefonie: zdejmuje też podświetlenie linii (funkcja z ostatniego rysunku).
  const clearRef = useRef<() => void>(() => setTip(null));
  // Funkcje z rodzica trzymamy w refach: nowa funkcja po rerenderze nie przerysowuje wykresu.
  const selectRef = useRef(onSelect);
  const hoverRef = useRef(onHover);
  useEffect(() => { selectRef.current = onSelect; hoverRef.current = onHover; });
  // Telefon: nazwa wybranej linii nad wykresem (podpis na wąskim wykresie zasłaniał linie), z przyciskiem zdjęcia wyboru.
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const compact = useCompactPhone();
  const selectedLine = selectedLabel ? lines.find((line) => line.tone === "selected") : undefined;

  // Plotly nie czyta zmiennych CSS: po zmianie motywu rysuj ponownie.
  const colorScheme = useColorScheme();
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      if (!chartRef.current) return;
      const Plotly = await loadPlotly();
      if (cancelled || !chartRef.current) return;
      const yearly = period === "year";
      const { years, monthCounts } = monthYears(months);
      // Rok niepełny (np. pierwszy rok kodu w katalogu) ma w podpowiedzi liczbę miesięcy.
      const labels = yearly
        ? years.map((year, i) => monthCounts[i] < 12 ? `${year} (${monthCounts[i]} mies.)` : year)
        : months.map((month) => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`);
      // Punkt roku w połowie roku: tło wybranego roku i podpisy osi są te same co w trybie miesięcy.
      const x = yearly ? years.map((year) => `${year}-07-01`) : months.map((month) => `${month}-01`);
      // Wybrany szpital rysujemy na końcu, żeby był nad innymi seriami.
      const ordered = [...lines.filter((line) => line.tone !== "selected"), ...lines.filter((line) => line.tone === "selected")].map((line) => yearly ? yearlyLine(line, months) : line);
      const reference = (line: ChartLine) => line.tone === "reference";
      const emphasized = (line: ChartLine) => Boolean(line.tone || line.color) && !line.thin && !reference(line);
      const color = (line: ChartLine) => line.tone === "selected" ? selectedColor : line.color ?? (line.tone === "primary" ? PRIMARY : reference(line) ? CHART_COLORS.textSecondary : BASE);
      const hasSelected = ordered.some((line) => line.tone === "selected");
      // Przy wybranym ośrodku pozostałe linie są tłem: mocniej przygaszone.
      const opacity = (line: ChartLine) => emphasized(line) || reference(line) ? 1 : hasSelected ? 0.3 : 0.5;
      const width = (line: ChartLine) => emphasized(line) ? 2.5 : 1.5;
      const markerSize = (line: ChartLine) => (emphasized(line) ? 7 : 5) + (yearly ? 2 : 0);
      const percent = ordered.some((line) => line.base);
      const series = new Map(ordered.map((line) => [line.key, seriesOf(line, period, months, missing)]));
      const shown = (value: number | null) => value === null ? "—" : percent ? `${value.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : Math.round(value).toLocaleString("pl-PL");
      // Dwie serie na linię: kropki (wartości) i średnia 3M. Indeks serii = indeks śladu / 2.
      // Dymek rysuje `ChartTooltip`: Plotly tylko zgłasza najechanie („none”); linie tła pomija („skip”).
      const traces = ordered.flatMap((line) => {
        const { points, average } = series.get(line.key)!;
        return [
          {
            type: "scattergl", mode: "markers", name: line.name, legendgroup: line.key, showlegend: legend,
            x, y: points,
            marker: { color: color(line), size: reference(line) ? 0 : markerSize(line), line: { color: CHART_COLORS.background, width: reference(line) ? 0 : 1 } },
            opacity: opacity(line),
            hoverinfo: "none",
          },
          {
            type: "scattergl", mode: "lines", name: yearly ? line.name : `${line.name} · średnia 3M`, legendgroup: line.key, showlegend: false,
            x, y: average, connectgaps: false,
            line: { color: color(line), width: width(line), ...(reference(line) ? { dash: "dot" } : {}) },
            opacity: opacity(line),
            hoverinfo: "none",
          },
        ];
      });
      // Treść dymka punktu `i` linii: nazwa, miejscowość i okres, wartość (udział z liczbami), średnia 3M.
      const tipFor = (line: ChartLine, i: number, anchor: Box) => {
        const { points, average } = series.get(line.key)!;
        const value = points[i];
        const main = value === null ? "brak danych" : percent
          ? `${shown(value)} (${integer(line.values[i])} ${valueLabel} z ${integer(line.base?.[i] ?? 0)} hosp.)`
          : `${shown(value)} ${valueLabel}`;
        return {
          anchor,
          title: compact && line.tone === "primary" ? labels[i] : line.name,
          context: compact && line.tone === "primary" ? "" : [line.detail, labels[i]].filter(Boolean).join(" · "),
          lines: yearly ? [main] : [main, `średnia 3M: ${shown(average[i])}${percent ? "" : ` ${valueLabel}`}`],
        };
      };
      // Nakładka: wyróżniona seria (kropki + średnia) i znacznik wskazanego punktu. Na start puste.
      const overlayStart = traces.length;
      const empty = { x: [null], y: [null] };
      traces.push(
        { type: "scattergl", mode: "lines", ...empty, showlegend: false, hoverinfo: "skip", line: { color: PRIMARY, width: 3.5 } } as never,
        { type: "scattergl", mode: "markers", ...empty, showlegend: false, hoverinfo: "skip", marker: { color: PRIMARY, size: 8, line: { color: CHART_COLORS.background, width: 1 } } } as never,
        makeHoverTrace() as never,
      );
      const plot = chartRef.current as PlotElement;
      // Objaśnienie pod osią: na wąskim ekranie w dwóch wierszach (adnotacje Plotly nie zawijają tekstu).
      // Przypis pod wykresem: zdania w osobnych liniach na wąskim wykresie, każda linia łamana na spacjach do szerokości
      // wykresu (ok. 6,5 px na znak przy 12 px), żeby tekst nie wychodził poza ekran telefonu.
      const noteText = note && plot.clientWidth < 640
        ? note.split(/(?<=\.) /).map((sentence) => wrapChartLabel(sentence, Math.max(24, Math.floor((plot.clientWidth - 8) / 6.5)))).join("<br>")
        : note;
      const noteLines = noteText ? noteText.split("<br>").length : 0;
      const allPoints = ordered.flatMap((line) => series.get(line.key)!.points);
      const yAxis = percent ? percentAxis(allPoints, { fit: fitAxis }) : countAxis(allPoints);
      // Legenda nad wykresem w tylu wierszach, ilu wymaga szerokość (telefon: 2–3), z miejscem w górnym marginesie:
      // nie nachodzi na dane ani na podpisy pasm i linii kontroli (szacunek szerokości wpisu: znacznik + tekst 12 px).
      const legendNames = legend ? ordered.map((line) => line.name) : [];
      const legendWidth = Math.max(160, (plot.clientWidth || 640) - 72);
      let legendRows = legendNames.length ? 1 : 0;
      let rowWidth = 0;
      for (const name of legendNames) {
        const item = 40 + name.length * 7;
        if (rowWidth && rowWidth + item > legendWidth) { legendRows += 1; rowWidth = 0; }
        rowWidth += item;
      }
      const lineMarkers = markers.filter((marker) => marker.line !== false);
      const triangleMarkers = markers.filter((marker) => marker.triangle);
      const margin = { l: MARGIN_LEFT, r: MARGIN_RIGHT, t: legend ? 14 + 22 * legendRows : 12, b: (compact ? 28 : 44) + noteLines * 16 };
      // Linia znacznika z trójkątem zaczyna się nad trójkątem (ułamek wysokości pola wykresu).
      const aboveTriangle = (TRIANGLE_HOVER_PX + 2) / Math.max(1, height - margin.t - margin.b);
      let labelsBefore = 0;
      const shapesBefore = (highlightYear && months.some((month) => month.startsWith(highlightYear)) ? 1 : 0) + bands.length;
      await plotlyReact(Plotly, plot, traces, {
        ...chartLayout(),
        // Najechanie liczy `nearestLine` (prawdziwa odległość od kropek i odcinków); hover Plotly wyłączony.
        hovermode: false,
        height,
        autosize: true,
        margin,
        showlegend: legend,
        legend: { orientation: "h", x: 0, y: 1, yanchor: "bottom", font: { size: 12 } },
        // Tło wybranego roku: od 1 stycznia do końca grudnia (pół miesiąca zapasu po obu stronach kropek).
        // Podstawa (zero) pod danymi, gdy zero jest w zakresie osi.
        shapes: [
          ...(highlightYear && months.some((month) => month.startsWith(highlightYear)) ? [{
            type: "rect", xref: "x", yref: "paper", layer: "below",
            x0: `${Number(highlightYear) - 1}-12-16`, x1: `${highlightYear}-12-16`, y0: 0, y1: 1,
            fillcolor: YEAR_BAND, line: { width: 0 },
          }] : []),
          ...bands.map((band) => {
            const [x0, x1] = bandEdges(band.from, band.to);
            return { type: "rect", xref: "x", yref: "paper", layer: "below", x0, x1, y0: 0, y1: 1, fillcolor: band.color ? bandFill(band.color, band.opacity) : CHART_COLORS.dataFaint, line: { width: 0 } };
          }),
          ...lineMarkers.map((marker) => ({ type: "line", xref: "x", yref: "paper", x0: marker.date, x1: marker.date, y0: marker.triangle ? aboveTriangle : 0, y1: 1, line: { color: CHART_COLORS.textSecondary, width: 1, dash: "dot" } })),
          ...(yAxis.range[0] <= 0 ? [baselineShape("y")] : []),
        ],
        // Podpis wybranego ośrodka przy ostatnim punkcie jego średniej 3M (wyrównany do prawej, nie wychodzi poza wykres).
        annotations: (() => {
          const line = selectedLabel && !phone ? ordered.find((item) => item.tone === "selected") : undefined;
          // Ostatni punkt linii (linia ośrodka może kończyć się przed ostatnim miesiącem: `activeOnly`).
          const average = line ? series.get(line.key)!.average : [];
          let lastAt = average.length - 1;
          while (lastAt >= 0 && (average[lastAt] === null || average[lastAt] === undefined)) lastAt -= 1;
          const last = lastAt >= 0 ? average[lastAt] : null;
          const label = line && last !== null && last !== undefined ? [{ x: x[lastAt], y: last, text: wrapChartLabel(selectedLabel!), xanchor: "right", yanchor: "bottom", align: "right", showarrow: false, font: { size: 12, color: selectedColor }, bgcolor: "var(--color-background)" }] : [];
          const explain = noteText ? [{ xref: "paper", yref: "paper", x: 0, y: 0, yshift: -40, xanchor: "left", yanchor: "top", align: "left", showarrow: false, text: noteText, font: { size: 12, color: CHART_COLORS.textTertiary } }] : [];
          // Podpisy u góry wykresu: pasma przy lewej krawędzi w pierwszym wierszu, znaczniki obok linii w kolejnych wierszach;
          // podpisy, które nie zachodzą na siebie, w jednym wierszu (`markerLabelRows`).
          const bandLabels = bands.filter((band) => band.label).map((band) => ({ xref: "x", yref: "paper", x: bandEdges(band.from, band.to)[0], y: 1, xanchor: "left", yanchor: "top", showarrow: false, text: band.label, font: { size: 12, color: CHART_COLORS.textSecondary } }));
          // Podpis znacznika po lewej stronie linii, gdy na prawo od niej się nie mieści (wąski wykres na telefonie albo
          // znacznik przy prawej krawędzi). Szerokość podpisu z liczby znaków; bez szerokości wykresu (np. w testach) — ostatnie 20% osi.
          const plotWidth = Math.max(0, (plot.clientWidth || 0) - MARGIN_LEFT - MARGIN_RIGHT);
          const labelOnLeft = (marker: ChartMarker) => markerLabelOnLeft(marker, monthRange(months), plotWidth);
          const labelRows = markerLabelRows(lineMarkers, monthRange(months), plotWidth);
          const markerLabels = lineMarkers.map((marker, i) => ({ xref: "x", yref: "paper", x: marker.date, y: 1, xanchor: labelOnLeft(marker) ? "right" : "left", yanchor: "top", xshift: labelOnLeft(marker) ? -3 : 3, yshift: -18 * (labelRows[i] + (bands.some((band) => band.label) ? 1 : 0)), showarrow: false, text: marker.label, font: { size: 12, color: CHART_COLORS.textSecondary }, bgcolor: "var(--color-background)" }));
          // Trójkąt stoi na osi czasu (nad podpisami osi), bez podpisu.
          const triangles = triangleMarkers.map((marker) => ({ xref: "x", yref: "paper", x: marker.date, y: 0, xanchor: "center", yanchor: "bottom", showarrow: false, text: "▲", font: { size: TRIANGLE_PX, color: CHART_COLORS.textSecondary } }));
          labelsBefore = label.length + explain.length + bandLabels.length;
          return [...label, ...explain, ...bandLabels, ...markerLabels, ...triangles];
        })(),
        // Lata: podpis roku na środku roku (pod punktem), zakres od stycznia pierwszego do grudnia ostatniego roku.
        // Oś lat to kategorie (bez siatki); oś miesięcy ma siatkę tylko na granicy roku (podziałka co rok, DESIGN.md 6.1).
        xaxis: yearly
          ? categoryAxis({ type: "date", tickformat: "%Y", dtick: compact && years.length > 6 ? "M24" : "M12", tick0: compact ? `${years[0]}-01-01` : "2000-01-01", ...(compact ? { tickangle: 0 } : {}), ticklabelmode: "period", range: [`${years[0]}-01-01`, `${years.at(-1)}-12-31`] })
          // Stały zakres wszystkich miesięcy, także gdy linia ma dane tylko w części lat (przerwy, `activeYearsOnly`).
          : measureAxis({ ...monthAxis(x.length), ...(x.length > 72 ? {} : { showgrid: false }), range: monthRange(months) }),
        // Margines pod zerem i całkowita podziałka także przy bardzo małych liczbach (np. pojedyncze zgony).
        yaxis: measureAxis(yAxis),
      }, modeBar ? PLOTLY_CONFIG : { ...PLOTLY_CONFIG, displayModeBar: false });
      if (cancelled) return;
      // Nowy rysunek (np. inny wybrany ośrodek): bez dymka starego punktu.
      setTip(null);
      const overlay = [overlayStart, overlayStart + 1, overlayStart + 2];
      plot.removeAllListeners("plotly_hover");
      plot.removeAllListeners("plotly_unhover");
      plot.removeAllListeners("plotly_click");
      // Linia pod kursorem (podświetlona, z dymkiem); kliknięcie wybiera linię pod kursorem.
      // Trafienie liczymy sami (`nearestLine`): kropki i odcinki średniej w pikselach, bez hover Plotly.
      let hovered: { line: ChartLine; index: number } | null = null;
      let lastTouch = 0;
      // Piksele serii: liczone po narysowaniu i ponownie po zmianie rozmiaru wykresu.
      let pixels: { size: string; series: PixelSeries[] } | null = null;
      const seriesPixels = () => {
        const size = `${plot.clientWidth}x${plot.clientHeight}`;
        if (pixels?.size !== size) {
          const toPixel = (xi: string, value: number | null | undefined) => value === null || value === undefined ? null : plotlyDataPixel(plot, xi, value);
          pixels = { size, series: ordered.map((line) => {
            const { points, average } = series.get(line.key)!;
            return { points: x.map((xi, i) => toPixel(xi, points[i])), line: x.map((xi, i) => toPixel(xi, average[i])) };
          }) };
        }
        return pixels.series;
      };
      const hitAt = (event: MouseEvent, distance = HIT_DISTANCE) => {
        const rect = plot.getBoundingClientRect();
        const current = hovered ? ordered.indexOf(hovered.line) : null;
        const hit = nearestLine(seriesPixels(), { x: event.clientX - rect.left, y: event.clientY - rect.top }, distance, current);
        return hit ? { line: ordered[hit.series], index: hit.index } : null;
      };
      // Jedna linia na telefonie: dotknięcie w kolumnie okresu wystarczy, nie trzeba trafić w kropkę.
      const nearestColumn = (event: MouseEvent) => {
        const px = event.clientX - plot.getBoundingClientRect().left;
        let best: { line: ChartLine; index: number } | null = null, distance = Infinity;
        const own = ordered.findIndex((line) => line.tone === "primary");
        if (own < 0) return null;
        seriesPixels()[own].points.forEach((point, index) => { if (point && Math.abs(point.x - px) < distance) { distance = Math.abs(point.x - px); best = { line: ordered[own], index }; } });
        return best as { line: ChartLine; index: number } | null;
      };
      const clearHover = () => {
        setTip(null);
        if (!hovered) return;
        hovered = null;
        hoverRef.current?.(null);
        void plotlyRestyle(Plotly, plot, { x: [[null], [null], [null]], y: [[null], [null], [null]] }, overlay);
      };
      const showHover = (line: ChartLine, index: number) => {
        if (hovered?.line === line && hovered.index === index) return;
        const sameLine = hovered?.line === line;
        hovered = { line, index };
        if (!sameLine) hoverRef.current?.(line.key);
        const highlight = line.tone === "selected" ? selectedColor : line.color ?? line.accent ?? PRIMARY;
        // Kropka wskazanego miesiąca (także przy najechaniu na linię średniej).
        const { points, average } = series.get(line.key)!;
        const y = points[index] ?? null;
        const anchor = plotlyDataBox(plot, x[index], y ?? average[index] ?? 0, 14);
        setTip(anchor ? tipFor(line, index, anchor) : null);
        // Linia tła przy wybranym ośrodku: podświetlona sama linia, kropki serii zostają przygaszone.
        const lineOnly = hasSelected && line.tone !== "selected";
        // Ta sama linia, inny miesiąc: przesuwamy tylko znacznik (jedna seria zamiast trzech).
        if (sameLine) {
          void plotlyRestyle(Plotly, plot, { x: [[x[index]]], y: [[y]] }, [overlay[2]]);
          return;
        }
        void plotlyRestyle(Plotly, plot, {
          x: [x, lineOnly ? [null] : x, [x[index]]],
          y: [average, lineOnly ? [null] : points, [y]],
          "line.color": [highlight, highlight, CHART_COLORS.background],
          "marker.color": [highlight, highlight, CHART_COLORS.text],
        }, overlay);
      };
      // Znacznik pod kursorem: linia na całej wysokości wykresu, jej podpis albo trójkąt przy osi czasu.
      let hoveredMarker: ChartMarker | null = null;
      const labelIndex = (marker: ChartMarker) => lineMarkers.indexOf(marker) < 0 ? -1 : labelsBefore + lineMarkers.indexOf(marker);
      const triangleIndex = (marker: ChartMarker) => triangleMarkers.indexOf(marker) < 0 ? -1 : labelsBefore + lineMarkers.length + triangleMarkers.indexOf(marker);
      const hoverable = markers.filter((marker) => marker.title || marker.details?.length);
      // `strong` — trafienie w trójkąt albo podpis: ma pierwszeństwo przed linią danych (trójkąt leży przy osi, gdzie
      // stroma linia danych bywa bliżej niż promień dotyku). Sama linia znacznika — tylko gdy kursor nie trafia w dane.
      const markerAt = (event: MouseEvent): { marker: ChartMarker; strong: boolean } | null => {
        if (!hoverable.length) return null;
        const rect = plot.getBoundingClientRect();
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        let best: { marker: ChartMarker; distance: number; strong: boolean } | null = null;
        for (const marker of hoverable) {
          const pixel = plotlyDataPixel(plot, marker.date, yAxis.range[0]);
          if (!pixel) continue;
          const distance = Math.abs(pixel.x - point.x);
          const onTriangle = Boolean(marker.triangle) && distance <= TICK_HIT_PX && Math.abs(point.y - pixel.y) <= TICK_HIT_PX;
          const onLine = marker.line !== false && distance <= MARKER_HIT_PX && point.y <= pixel.y;
          const labelBox = labelIndex(marker) >= 0 ? plot.querySelector(`.annotation[data-index="${labelIndex(marker)}"]`)?.getBoundingClientRect() : undefined;
          const onLabel = Boolean(labelBox?.width) && event.clientX >= labelBox!.left && event.clientX <= labelBox!.right && event.clientY >= labelBox!.top && event.clientY <= labelBox!.bottom;
          if (onLabel) return { marker, strong: true };
          if ((onTriangle || onLine) && (!best || distance < best.distance)) best = { marker, distance, strong: onTriangle };
        }
        return best ? { marker: best.marker, strong: best.strong } : null;
      };
      // Wskazany znacznik: trójkąt rośnie i ciemnieje, linia ciemnieje (jak wskazana kropka serii).
      const emphasize = (marker: ChartMarker, on: boolean) => {
        const update: Record<string, unknown> = {};
        const triangle = triangleIndex(marker);
        if (triangle >= 0) {
          update[`annotations[${triangle}].font.size`] = on ? TRIANGLE_HOVER_PX : TRIANGLE_PX;
          update[`annotations[${triangle}].font.color`] = on ? CHART_COLORS.text : CHART_COLORS.textSecondary;
        }
        const line = lineMarkers.indexOf(marker);
        if (line >= 0) update[`shapes[${shapesBefore + line}].line.color`] = on ? CHART_COLORS.text : CHART_COLORS.textSecondary;
        if (Object.keys(update).length) void plotlyRelayout(Plotly, plot, update);
      };
      const showMarker = (marker: ChartMarker, event: MouseEvent) => {
        if (hoveredMarker === marker) return;
        clearMarker();
        clearHover();
        hoveredMarker = marker;
        emphasize(marker, true);
        setTip({ anchor: { left: event.clientX - 7, top: event.clientY - 7, width: 14, height: 14 }, title: marker.title ?? marker.label, context: "", lines: marker.details ?? [] });
      };
      const clearMarker = () => {
        if (!hoveredMarker) return;
        emphasize(hoveredMarker, false);
        hoveredMarker = null;
        setTip(null);
      };
      plot.onmousemove = (event: MouseEvent) => {
        if (cancelled) return;
        const marker = markerAt(event);
        if (marker?.strong) {
          showMarker(marker.marker, event);
          return;
        }
        const hit = hitAt(event);
        if (hit) {
          clearMarker();
          showHover(hit.line, hit.index);
          return;
        }
        if (marker) showMarker(marker.marker, event);
        else {
          clearMarker();
          clearHover();
        }
      };
      clearRef.current = clearHover;
      plot.onmouseleave = () => {
        if (cancelled) return;
        clearMarker();
        clearHover();
      };
      // Kliknięcie wybiera linię pod kursorem (ta sama, którą podświetla najechanie). Podświetlenie i dymek znikają
      // od razu, więc po zmianie wyboru nie zostają dwie wyróżnione linie.
      plot.onclick = (event: MouseEvent) => {
        if (cancelled || !selectRef.current) return;
        // Po dotknięciu wybór już zrobił `onpointerup` (drugi wybór tej samej linii by go cofnął).
        if (Date.now() - lastTouch < TOUCH_CLICK_MS) return;
        const hit = hitAt(event);
        if (!hit) return;
        clearHover();
        selectRef.current(hit.line.key);
      };
      // Telefon: Plotly przechwytuje dotyk (przesuwanie i powiększanie), więc przeglądarka nie wysyła kliknięcia ani ruchu myszy.
      // Dotknięcie bez przesunięcia wybiera najbliższą linię; trafienie z większej odległości (palec zamiast kursora).
      let down: { x: number; y: number } | null = null;
      plot.onpointerdown = (event: PointerEvent) => { down = event.pointerType === "mouse" ? null : { x: event.clientX, y: event.clientY }; };
      plot.onpointerup = (event: PointerEvent) => {
        const start = down;
        down = null;
        if (cancelled || !start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_SLOP) return;
        lastTouch = Date.now();
        // Dotknięcie trójkąta albo podpisu, a bez linii danych pod palcem także linii znacznika, pokazuje dymek znacznika.
        const marker = markerAt(event);
        const hit = marker?.strong ? null : hitAt(event, HIT_DISTANCE * TOUCH_HIT_FACTOR) ?? (compact ? nearestColumn(event) : null);
        if (!hit) {
          if (marker) showMarker(marker.marker, event);
          return;
        }
        clearHover();
        if (selectRef.current) selectRef.current(hit.line.key);
        else showHover(hit.line, hit.index);
      };
    };
    void render();
    return () => { cancelled = true; };
  }, [months, lines, valueLabel, legend, height, selectedColor, selectedLabel, highlightYear, note, fitAxis, period, modeBar, bands, markers, missing, phone, compact, colorScheme]);

  // Wysokość zarezerwowana od razu: wykres rysuje się asynchronicznie i nie przesuwa treści pod nim.
  return <div ref={shellRef} style={{ position: "relative" }}>
    {phone && selectedLine ? <div className={base.chartSelected}>
      <i className={base.swatch} style={{ background: selectedColor }} aria-hidden />
      <span>{selectedLabel}</span>
      {onSelect ? <button type="button" aria-label={`Usuń wybór: ${selectedLabel}`} onClick={() => onSelect(selectedLine.key)}>✕</button> : null}
    </div> : null}
    <div ref={chartRef} role="img" aria-label={ariaLabel} style={{ minHeight: height }} />
    {tip ? <ChartTooltip anchor={tip.anchor} container={shellRef} onClose={() => clearRef.current()}>
      <TooltipHead title={tip.title} context={tip.context} />
      <TooltipLines lines={tip.lines} />
    </ChartTooltip> : null}
  </div>;
}
