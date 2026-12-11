"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { CHART_COLORS } from "@/lib/chartPalette";
import type { FinanceRow } from "@/lib/financeReport";
import { formatCityName, formatPln } from "@/lib/formatters";
import { hospitalHref } from "@/lib/portalLinks";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { percent, ratio } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

/**
 * Zakres osi płynności (skala log2): od potęgi dwójki pod najniższą wartością do potęgi nad najwyższą, zawsze z 1 w środku
 * zakresu albo w nim — oś obejmuje wszystkie punkty, nic nie stoi na krawędzi. Podziałka co podwojenie.
 */
export function liquidityAxis(values: number[]): { min: number; max: number; ticks: number[] } {
  const positive = values.filter((v) => v > 0 && Number.isFinite(v));
  const lo = Math.min(0, Math.floor(Math.log2(Math.min(...positive, 1))));
  const hi = Math.max(0, Math.ceil(Math.log2(Math.max(...positive, 1))));
  const ticks: number[] = [];
  for (let e = lo; e <= hi; e += 1) ticks.push(2 ** e);
  return { min: 2 ** lo, max: 2 ** hi, ticks };
}

/** Podpis podziałki: liczba po polsku, do 3 cyfr znaczących (0,0625 → „0,063”). */
const tickLabel = (v: number) => v.toLocaleString("pl-PL", { maximumSignificantDigits: 3 });

/**
 * Wykres punktowy: udział kadry w kosztach operacyjnych (oś X) i płynność bieżąca (oś Y, logarytmiczna). Jeden kolor danych:
 * płynność pokazuje już oś, drugi znak (skala kolorów) nic by nie dodał. Linia odniesienia na 1: aktywa obrotowe równe
 * zobowiązaniom krótkoterminowym.
 * Oś pionowa obejmuje wszystkie punkty (`liquidityAxis`).
 */
export function FinanceScatter({ rows, year }: { rows: FinanceRow[]; year: string }) {
  const router = useRouter();
  const points = rows.filter((r) => r.year.staffShare !== null && r.year.liquidity !== null && r.year.liquidity > 0);
  const [hover, setHover] = useState<{ row: FinanceRow; anchor: Box } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  if (!points.length) return <p className={styles.muted}>Brak szpitali z podziałem kosztów według rodzaju.</p>;
  const width = 720, height = 380, left = 48, right = 16, top = 22, bottom = 46;
  const shares = points.map((r) => r.year.staffShare!);
  const x0 = Math.max(0, Math.floor(Math.min(...shares) * 10) / 10), x1 = Math.min(1, Math.ceil(Math.max(...shares) * 10) / 10);
  const axis = liquidityAxis(points.map((r) => r.year.liquidity!));
  const log = (v: number) => Math.log2(v);
  const x = (v: number) => left + ((v - x0) / (x1 - x0 || 1)) * (width - left - right);
  const y = (v: number) => top + ((log(axis.max) - log(v)) / (log(axis.max) - log(axis.min))) * (height - top - bottom);
  const xTicks: number[] = [];
  for (let v = x0; v <= x1 + 1e-9; v += 0.1) xTicks.push(Math.round(v * 10) / 10);
  const open = (row: FinanceRow) => {
    const href = row.hospital.regions[0] ? hospitalHref(row.hospital.regions[0], row.hospital.nip) : null;
    if (href) router.push(href);
  };
  return <div ref={wrapRef} className={styles.scatterWrap} onMouseLeave={() => setHover(null)}>
    <svg className={styles.chart} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Wykres: płynność bieżąca a udział kadry w kosztach, ${year} r.`}>
      {axis.ticks.map((v) => <g key={v}>
        <line x1={left} x2={width - right} y1={y(v)} y2={y(v)} className={styles.grid} />
        <text x={left - 8} y={y(v) + 4} className={styles.axisLabelEnd}>{tickLabel(v)}</text>
      </g>)}
      {xTicks.map((v) => <g key={v}>
        <line x1={x(v)} x2={x(v)} y1={top} y2={height - bottom} className={styles.grid} />
        <text x={x(v)} y={height - bottom + 18} className={styles.tick}>{percent(v)}</text>
      </g>)}
      <line x1={left} x2={width - right} y1={y(1)} y2={y(1)} className={styles.reference} />
      <text x={left - 8} y={top - 9} className={styles.axisLabelEnd}>płynność</text>
      <text x={(left + width - right) / 2} y={height - 6} className={styles.tick}>kadra w kosztach operacyjnych (wynagrodzenia, ubezpieczenia, usługi obce)</text>
      {points.map((row) => {
        const v = row.year.liquidity!;
        return <circle
          key={row.hospital.nip}
          cx={x(row.year.staffShare!)}
          cy={y(v)}
          r={4}
          fill={CHART_COLORS.data}
          fillOpacity={0.7}
          stroke={CHART_COLORS.background}
          strokeWidth={0.8}
          className={styles.point}
          role="button"
          tabIndex={0}
          aria-label={`${row.hospital.name}: kadra ${percent(row.year.staffShare)}, płynność ${ratio(v)}`}
          onClick={() => open(row)}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(row); } }}
          onMouseEnter={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
          onMouseLeave={() => setHover(null)}
          onFocus={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
          onBlur={() => setHover(null)}
        />;
      })}
      <text x={left + 6} y={y(1) - 6} className={styles.referenceLabel}>1 = aktywa obrotowe równe zobowiązaniom krótkoterminowym</text>
    </svg>
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef}>
      <TooltipHead title={hover.row.hospital.name} context={`${formatCityName(hover.row.hospital.city)} · ${hover.row.hospital.level}`} />
      <TooltipLines lines={[
        <>Płynność bieżąca: <b>{ratio(hover.row.year.liquidity)}</b></>,
        <>Kadra w kosztach: <b>{percent(hover.row.year.staffShare)}</b></>,
        <>Przychody: {hover.row.year.revenue === null ? "—" : formatPln(hover.row.year.revenue)}</>,
        ...(hover.row.year.estimated ? ["Wynagrodzenia i ubezpieczenia: szacunek"] : []),
      ]} />
    </ChartTooltip> : null}
  </div>;
}
