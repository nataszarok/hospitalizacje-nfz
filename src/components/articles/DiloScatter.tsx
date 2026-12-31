"use client";

import { useEffect, useRef, useState } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { BASE_POINT, CHART_COLORS, OTHER_POINT, plotlyReact, REGION_PICK_COLORS } from "@/lib/chartPalette";
import { DILO_MASKED_SIZE, DILO_MIN_PATIENTS, diloPointSize, formatCards, formatRate, isMasked, isPlotted, middle, type DiloProvider } from "@/lib/diloArticle";
import { axisTitle, chartLayout, measureAxis, PLOTLY_CONFIG, type PlotElement, type PlotlyHoverEvent } from "@/lib/plotlyChart";
import { loadPlotly } from "@/lib/plotlyLoader";
import { plotlyDataBox, type Box } from "@/lib/tooltipPosition";
import { useColorScheme } from "@/lib/useColorScheme";
import { usePlotResize } from "@/lib/usePlotResize";

/** Placówki z filtra: ten sam kolor co pierwszy wybrany obszar na innych wykresach serwisu. */
export const DILO_PICK_COLOR = REGION_PICK_COLORS[0];
const STAR_SIZE = 20;
const X_TICKS = [300, 1000, 3000, 10_000, 30_000, 100_000, 300_000];
/** Wąski wykres (telefon): co dziesięć razy, żeby podpisy nie nachodziły na siebie. */
const NARROW_X_TICKS = [1000, 10_000, 100_000];
const NARROW_WIDTH = 480;
const Y_TICKS = [2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
const tickText = (ticks: number[]) => ticks.map((tick) => tick.toLocaleString("pl-PL"));

const cardsOf = (p: DiloProvider) => middle(p.low!, p.high!);
const sizeOf = (p: DiloProvider) => (isMasked(p) ? DILO_MASKED_SIZE : diloPointSize(p.rate!));

/**
 * Pacjenci (oś X) i karty DiLO (oś Y) placówek POZ, wielkość kropki = karty na 1000 pacjentów. Obie osie logarytmiczne:
 * placówki mają od kilkuset do kilkuset tysięcy pacjentów. Linia: średnia kraju (stały stosunek kart do pacjentów).
 * Osie liczymy ze wszystkich placówek, więc filtr nie zmienia skali: placówki z filtra (`shown`) dostają kolor wybranego obszaru
 * (`DILO_PICK_COLOR`), pozostałe stają się szarym tłem. Kolor sygnału zostaje dla jednej wybranej placówki.
 * „<5” kart: puste kółko na wysokości 2,5.
 */
export function DiloScatter({ providers, shown, selected, countryRate, height, onSelect }: {
  providers: DiloProvider[];
  shown: DiloProvider[];
  selected: DiloProvider | null;
  countryRate: number;
  height: number;
  onSelect: (key: string) => void;
}) {
  const chartRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ provider: DiloProvider; anchor: Box } | null>(null);
  const selectRef = useRef(onSelect);
  useEffect(() => { selectRef.current = onSelect; });
  usePlotResize(chartRef);
  const colorScheme = useColorScheme();

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const Plotly = await loadPlotly();
      const plot = chartRef.current as PlotElement | null;
      if (cancelled || !plot) return;
      const xTicks = plot.clientWidth > 0 && plot.clientWidth < NARROW_WIDTH ? NARROW_X_TICKS : X_TICKS;
      const visible = new Set(shown);
      const plotted = providers.filter(isPlotted);
      const active = plotted.filter((p) => visible.has(p) && p !== selected);
      const groups = [
        plotted.filter((p) => !visible.has(p) && p !== selected),
        active.filter((p) => !isMasked(p)),
        active.filter(isMasked),
        selected && isPlotted(selected) ? [selected] : [],
      ];
      const filtered = shown.length < providers.length;
      const color = filtered ? DILO_PICK_COLOR : BASE_POINT;
      // Dużo kropek: przezroczystość pokazuje zagęszczenie. Mało kropek (jedno województwo, miasto): pełny kolor.
      const opacity = active.length > 1500 ? 0.6 : filtered ? 0.9 : 1;
      const markers = [
        { color: OTHER_POINT, opacity: 0.4, line: { color: CHART_COLORS.background, width: 0 } },
        { color, opacity, line: { color: CHART_COLORS.background, width: filtered ? 1 : 0.5 } },
        { color, opacity, symbol: "circle-open", line: { width: filtered ? 2 : 1 } },
        { color: CHART_COLORS.signal, symbol: "star", line: { color: CHART_COLORS.background, width: 1.5 } },
      ];
      const maxX = Math.max(...plotted.map((p) => p.patients!), 1000) * 1.35;
      const maxY = Math.max(...plotted.map(cardsOf), 10) * 1.4;
      const line = Array.from({ length: 30 }, (_, i) => DILO_MIN_PATIENTS * (maxX / DILO_MIN_PATIENTS) ** (i / 29));
      const traces = [
        ...groups.map((group, i) => ({
          type: "scattergl", mode: "markers", showlegend: false, hoverinfo: "none",
          x: group.map((p) => p.patients), y: group.map(cardsOf), customdata: group.map((p) => p.key),
          marker: { ...markers[i], size: i === 3 ? STAR_SIZE : group.map(sizeOf) },
        })),
        {
          type: "scattergl", mode: "lines", x: line, y: line.map((x) => (x * countryRate) / 1000), hoverinfo: "skip", showlegend: false,
          line: { color: CHART_COLORS.textSecondary, width: 1, dash: "dot" },
        },
      ];
      await plotlyReact(Plotly, plot, traces, {
        ...chartLayout(),
        height,
        autosize: true,
        margin: { l: 56, r: 12, t: 12, b: 52 },
        showlegend: false,
        dragmode: false,
        xaxis: measureAxis({ type: "log", title: axisTitle("Pacjenci na liście"), range: [Math.log10(DILO_MIN_PATIENTS * 0.92), Math.log10(maxX)], tickvals: xTicks, ticktext: tickText(xTicks), tickangle: 0 }),
        yaxis: measureAxis({ type: "log", title: axisTitle("Karty DiLO w roku"), range: [Math.log10(1.6), Math.log10(maxY)], tickvals: Y_TICKS, ticktext: tickText(Y_TICKS) }),
      }, { ...PLOTLY_CONFIG, displayModeBar: false });
      if (cancelled) return;
      setHover(null);
      const providerAt = (event: PlotlyHoverEvent) => {
        const point = event.points?.[0];
        return point ? groups[point.curveNumber]?.[point.pointNumber] : undefined;
      };
      for (const name of ["plotly_hover", "plotly_unhover", "plotly_click"]) plot.removeAllListeners?.(name);
      plot.on?.("plotly_hover", (event) => {
        const provider = providerAt(event);
        const size = provider === selected ? STAR_SIZE : provider ? sizeOf(provider) : 0;
        const anchor = provider ? plotlyDataBox(plot, provider.patients!, cardsOf(provider), size) : null;
        if (provider && anchor) setHover({ provider, anchor });
      });
      plot.on?.("plotly_unhover", () => setHover(null));
      plot.on?.("plotly_click", (event) => {
        const provider = providerAt(event);
        if (provider) selectRef.current(provider.key);
      });
    };
    void render();
    return () => { cancelled = true; };
  }, [providers, shown, selected, countryRate, height, colorScheme]);

  return <div ref={shellRef} style={{ position: "relative" }}>
    <div ref={chartRef} role="img" style={{ minHeight: height }}
      aria-label={`Wykres punktowy: pacjenci na liście i karty DiLO, wyróżnione placówki: ${shown.length.toLocaleString("pl-PL")}. Te same dane są w tabeli pod wykresem.`} />
    {hover ? <ChartTooltip anchor={hover.anchor} container={shellRef}>
      <TooltipHead title={hover.provider.name} context={[hover.provider.city, hover.provider.region].filter(Boolean).join(" · ")} />
      <TooltipLines lines={[
        `Karty DiLO: ${formatCards(hover.provider)}`,
        `Pacjenci: ${hover.provider.patients!.toLocaleString("pl-PL")}`,
        `Na 1000 pacjentów: ${formatRate(hover.provider)}`,
      ]} />
    </ChartTooltip> : null}
  </div>;
}
