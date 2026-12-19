"use client";
import { useColorScheme } from "@/lib/useColorScheme";
import { CHART_COLORS, plotlyReact } from "@/lib/chartPalette";

import { useEffect, useMemo, useRef } from "react";
import { usePlotResize } from "@/lib/usePlotResize";
import {
  aggregateShareRowsByProvider,
  shareMeanPct,
  sharePct,
  shareRowsPerJgp,
  type ProviderShareDisplayRow,
  type ProviderShareRow,
} from "@/lib/providerShare";
import { formatCityName } from "@/lib/formatters";
import type { MortalityDisplayMode } from "@/lib/mortality";
import { BASE_POINT, OTHER_POINT } from "@/lib/chartPalette";
import { areaFromValue, areaToValue, type AnalysisArea } from "@/lib/area";
import {
  areaHighlightKey,
  areaHighlightTitle,
  attachHoverMarker,
  axisTitle,
  baselineShape,
  getCommonPlotLayout,
  hoverTemplate,
  measureAxis,
  paddedRange,
  HIGHLIGHT_COLORS,
  legendRowTraces,
  makeDimensionLegendTraces,
  makeHoverTrace,
  PLOTLY_CONFIG,
  PRODUCT_SYMBOLS,
  meanPctLabel,
  referenceAnnotation,
  referenceShape,
  type PlotElement,
} from "@/lib/plotlyChart";
import type { AxisMode, ProductOption, RegionOption } from "@/lib/types";

/** Stałe pola `customdata` przed liczbami z `details`. */
const BASE_FIELDS = 8;

/**
 * Udział części hospitalizacji u świadczeniodawców (wspólny dla „Tryb przyjęcia” i „Czas hospitalizacji”):
 * punkt = ośrodek, oś X = liczba hospitalizacji (albo na 100 tys. mieszkańców), oś Y = udział części (`part`),
 * linia kropkowana = średnia wszystkich ośrodków. Kolory jak w pozostałych widokach eksploratora:
 * bez obszaru punkty niebieskie, z obszarem — obszary w kolorach wyboru, reszta szara; grupy JGP osobno = kształty.
 */
export function ProviderShareChart({
  rows,
  axisMode,
  displayMode,
  highlightAreas,
  products,
  regions,
  shareLabel,
  detailLabels,
}: {
  rows: ProviderShareRow[];
  axisMode: AxisMode;
  displayMode: MortalityDisplayMode;
  /** Obszary wyróżnione kolorami (kolejność = kolejność kolorów); reszta punktów jest szara. */
  highlightAreas: AnalysisArea[];
  products: ProductOption[];
  regions: RegionOption[];
  /** Nazwa udziału: tytuł osi Y („… (%)”) i pierwsza wartość dymku. */
  shareLabel: string;
  /** Etykiety liczb z `details` w dymku. */
  detailLabels: string[];
}) {
  const chartRef = useRef<HTMLDivElement>(null);
  usePlotResize(chartRef);
  const productByCode = useMemo(() => new Map(products.map((p) => [p.code, p])), [products]);
  const regionByCode = useMemo(() => new Map(regions.map((r) => [r.owNfz, r.name])), [regions]);
  const detailKey = detailLabels.join("|");

  // Plotly nie czyta zmiennych CSS: po zmianie motywu rysuj ponownie.
  const colorScheme = useColorScheme();
  useEffect(() => {
    let cancelled = false;

    const render = async () => {
      if (!chartRef.current) return;
      const Plotly = (await import("plotly.js-dist-min")).default;
      if (cancelled || !chartRef.current) return;

      const rowProductCodes = new Set(rows.map((row) => row.productCode));
      const productCodes = [
        ...products.filter((product) => rowProductCodes.has(product.code)).map((product) => product.code),
        ...[...rowProductCodes].filter((code) => !productByCode.has(code)),
      ];

      const geoSelection = highlightAreas.map(areaToValue);
      const geoLabel = (key: string) => {
        const area = areaFromValue(key);
        return area.kind === "region" ? (regionByCode.get(area.owNfz) ?? `Województwo ${area.owNfz}`) : area.kind === "city" ? formatCityName(area.city) : key;
      };

      // Bez wyróżnienia punkty są niebieskie; z wyróżnieniem pozostałe szare (jak na karcie grupy JGP).
      const restColor = geoSelection.length ? OTHER_POINT : BASE_POINT;
      const isCombined = displayMode === "combined";
      const showLegend = geoSelection.length > 0 || (!isCombined && productCodes.length > 1);
      const labels = detailKey ? detailKey.split("|") : [];

      const makeTrace = (
        subset: ProviderShareDisplayRow[],
        productIndex: number,
        name: string,
        color: string,
        emphasized = false,
      ) => ({
        type: "scattergl",
        mode: "markers",
        name,
        showlegend: false,
        x: subset.map((row) => axisMode === "per_100k" ? row.hospitalizationsPer100k : row.hospitalizations),
        y: subset.map(sharePct),
        customdata: subset.map((row) => [
          row.providerName,
          row.nip,
          regionByCode.get(row.owNfz) ?? row.voivodeship,
          formatCityName(row.city),
          row.hospitalizations,
          row.hospitalizationsPer100k,
          row.productCodes
            .map((code) => productByCode.get(code)?.jgpCode ?? code)
            .join(", "),
          row.owNfz,
          ...labels.map((_, index) => row.details[index] ?? 0),
        ]),
        marker: {
          size: emphasized ? 11 : 9,
          // Kolory tła mają już przezroczystość z palety.
          opacity: emphasized ? 0.94 : 1,
          symbol: isCombined || productCodes.length === 1
            ? "circle"
            : PRODUCT_SYMBOLS[productIndex % PRODUCT_SYMBOLS.length],
          color,
          line: { width: emphasized ? 0.8 : 0.4, color: CHART_COLORS.background },
        },
        // Kolejność dymka: nazwa, kontekst, oś Y (udział), oś X (hospitalizacje), liczby części, NIP na końcu.
        hovertemplate: hoverTemplate({
          title: "%{customdata[0]}",
          context: "%{customdata[3]} · %{customdata[2]} · %{customdata[6]}",
          rows: [
            { label: shareLabel, value: "%{y:.1f}%" },
            axisMode === "per_100k"
              ? { label: "Hospitalizacje na 100 tys.", value: "%{customdata[5]:,.2f}" }
              : { label: "Hospitalizacje", value: "%{customdata[4]:,.0f}" },
            ...labels.map((label, index) => ({ label, value: `%{customdata[${BASE_FIELDS + index}]:,.0f}` })),
          ],
          footer: "NIP %{customdata[1]}",
        }),
      });

      const traces: Record<string, unknown>[] = [];
      const pushGroups = (groupRows: ProviderShareDisplayRow[], productIndex: number, suffix: string) => {
        const remaining = groupRows.filter((row) => areaHighlightKey(highlightAreas, row) === null);
        if (remaining.length > 0) traces.push(makeTrace(remaining, productIndex, `Pozostałe${suffix}`, restColor));
        geoSelection.forEach((key, geoIndex) => {
          const subset = groupRows.filter((row) => areaHighlightKey(highlightAreas, row) === key);
          if (subset.length > 0) {
            traces.push(makeTrace(subset, productIndex, `${geoLabel(key)}${suffix}`, HIGHLIGHT_COLORS[geoIndex % HIGHLIGHT_COLORS.length], true));
          }
        });
      };

      if (isCombined) {
        pushGroups(aggregateShareRowsByProvider(rows), 0, "");
      } else {
        productCodes.forEach((productCode, productIndex) => {
          const productLabel = productByCode.get(productCode)?.jgpCode ?? productCode;
          pushGroups(shareRowsPerJgp(rows.filter((row) => row.productCode === productCode)), productIndex, ` · ${productLabel}`);
        });
      }

      traces.push(...legendRowTraces(makeDimensionLegendTraces({
        geoTitle: areaHighlightTitle(highlightAreas),
        geoSelection,
        geoLabel,
        productCodes: isCombined ? [] : productCodes,
        productLabel: (code) => productByCode.get(code)?.jgpCode ?? code,
      })));

      const hoverTraceIndex = traces.length;
      traces.push(makeHoverTrace());
      const meanPct = shareMeanPct(rows);

      await plotlyReact(Plotly, chartRef.current, traces, {
        // Przełączniki są w wierszu nad wykresem (`ChartToolbar`), więc wykres ma zwykły górny margines.
        ...getCommonPlotLayout(showLegend),
        // Ten sam margines na obu osiach (−6% / +10%); zero rysuje podstawa pod danymi.
        xaxis: measureAxis({
          title: axisTitle(axisMode === "per_100k" ? "Hospitalizacje na 100 tys. mieszkańców" : "Liczba hospitalizacji", 18),
          range: paddedRange(traces.flatMap((trace) => (trace.x as (number | null)[] | undefined) ?? [])),
          ...(axisMode === "per_100k" ? {} : { tickformat: ",.0f" }),
        }),
        yaxis: measureAxis({
          title: axisTitle(`${shareLabel} (%)`, 18),
          range: paddedRange(traces.flatMap((trace) => (trace.y as (number | null)[] | undefined) ?? [])),
          ticksuffix: "%",
        }),
        // Średnia wszystkich ośrodków (jak na karcie JGP); na zerze pokrywa się z podstawą, więc jej nie ma.
        shapes: [baselineShape("y"), baselineShape("x"), ...(meanPct > 0 ? [referenceShape(meanPct)] : [])],
        annotations: meanPct > 0 ? [referenceAnnotation(meanPct, meanPctLabel(meanPct))] : [],
      }, PLOTLY_CONFIG);

      const plot = chartRef.current as PlotElement;
      attachHoverMarker({ plot, Plotly, traces, hoverTraceIndex });
    };

    void render();

    return () => {
      cancelled = true;
    };
  }, [rows, axisMode, displayMode, highlightAreas, products, productByCode, regionByCode, shareLabel, detailKey, colorScheme]);

  return <div className="plot-shell"><div ref={chartRef} className="plot" /></div>;
}
