"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { CHART_COLORS } from "@/lib/chartPalette";
import type { FinanceRow, StaffShareGetter } from "@/lib/financeReport";
import { formatCityName, formatPln } from "@/lib/formatters";
import { hospitalHref } from "@/lib/portalLinks";
import { LOG_TICKS, niceTicks } from "@/lib/ridge";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { percent, ratio } from "./FinanceCharts";
import { useElementWidth } from "@/lib/useElementWidth";
import styles from "./FinanceReport.module.css";

/** Podziałka osi płynności: wspólna z „górami” płynności (`LOG_TICKS`); punkty poza nią są w zakresie osi, wartość pokazuje dymek. */
export const LIQUIDITY_TICKS = LOG_TICKS;
/** Margines zakresu osi poza skrajnym punktem albo skrajną podziałką, w jednostkach log2 (ok. 1/6 podwojenia). */
const AXIS_PAD = 0.15;

/**
 * Zakres osi płynności (skala log2): podziałka zawsze 0,1–8, a zakres sięga dalej, gdy punkty leżą poza nią —
 * z małym marginesem, tak że oś obejmuje wszystkie punkty.
 */
export function liquidityAxis(values: number[]): { min: number; max: number; ticks: number[] } {
  const logs = values.filter((v) => v > 0 && Number.isFinite(v)).map(Math.log2);
  const lo = Math.min(Math.log2(LIQUIDITY_TICKS[0]), ...logs) - AXIS_PAD;
  const hi = Math.max(Math.log2(LIQUIDITY_TICKS.at(-1)!), ...logs) + AXIS_PAD;
  return { min: 2 ** lo, max: 2 ** hi, ticks: LIQUIDITY_TICKS };
}

/** Podpis podziałki płynności: zawsze 2 miejsca po przecinku, jak płynność w dymku (0,25 · 1,00 · 8,00). */
export const liquidityTickLabel = (v: number) => v.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Wykres punktowy: udział kadry w kosztach operacyjnych (oś X) i płynność bieżąca (oś Y, logarytmiczna). Jeden kolor danych:
 * płynność pokazuje już oś, drugi znak (skala kolorów) nic by nie dodał. Linia odniesienia na 1: aktywa obrotowe równe
 * zobowiązaniom krótkoterminowym.
 * Oś pionowa obejmuje wszystkie punkty (`liquidityAxis`). `axisRows` (wykres z suwakiem lat): osie liczone z tych wierszy
 * (wszystkie lata), więc nie skaczą przy zmianie roku; punkty przesuwają się płynnie (przejście CSS, klucz = NIP).
 * `share`: udział kadry na osi X (domyślnie w kosztach operacyjnych), `shareLabel`: jego krótki podpis („kadra w przychodach”).
 * Oś X sięga ponad 100%, gdy kadra kosztuje więcej niż podstawa (możliwe przy udziale w przychodach).
 * `cuts`: granice grup z wniosku karty jako pionowe linie przerywane (ten sam styl co linia odniesienia na 1).
 */
export function FinanceScatter({ rows, year, axisRows = rows, share = (y) => y.staffShare, shareLabel = "kadra w kosztach operacyjnych", cuts = [] }: {
  rows: FinanceRow[]; year: string; axisRows?: FinanceRow[]; share?: StaffShareGetter; shareLabel?: string;
  /** Pionowe linie przerywane na granicach grup (np. trzecie części szpitali): wartość i podpis po lewej albo prawej stronie linii. */
  cuts?: { value: number; label: string; side: "left" | "right" }[];
}) {
  const router = useRouter();
  const shareOf = (r: FinanceRow) => share(r.year);
  const plotted = (list: FinanceRow[]) => list.filter((r) => { const v = shareOf(r); return v !== null && Number.isFinite(v) && r.year.liquidity !== null && r.year.liquidity > 0; });
  const points = plotted(rows), axisPoints = plotted(axisRows);
  const [hover, setHover] = useState<{ row: FinanceRow; anchor: Box } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // Szerokość w pikselach kontenera: podpisy osi mają ten sam rozmiar na komputerze i telefonie.
  const { ref: sizeRef, width: measured } = useElementWidth();
  if (!points.length) return <p className={styles.muted}>Brak szpitali z podziałem kosztów według rodzaju.</p>;
  const width = measured || 720, narrow = width < 520;
  const height = narrow ? 340 : 380, left = 48, right = 12, top = 22, bottom = 46;
  const shares = (axisPoints.length ? axisPoints : points).map((r) => shareOf(r)!);
  const x0 = Math.max(0, Math.floor(Math.min(...shares) * 10) / 10), x1 = Math.ceil(Math.max(...shares) * 10) / 10;
  const axis = liquidityAxis((axisPoints.length ? axisPoints : points).map((r) => r.year.liquidity!));
  const log = (v: number) => Math.log2(v);
  const x = (v: number) => left + ((v - x0) / (x1 - x0 || 1)) * (width - left - right);
  const y = (v: number) => top + ((log(axis.max) - log(v)) / (log(axis.max) - log(axis.min))) * (height - top - bottom);
  // Podziałka „okrągła” (co 10%, 20%, 50%…) i najwyżej ok. 8 podpisów (4 na wąskim ekranie), także przy dalekim punkcie skrajnym.
  const xTicks = niceTicks(x0, x1, narrow ? 4 : 8);
  const open = (row: FinanceRow) => {
    const href = row.hospital.regions[0] ? hospitalHref(row.hospital.regions[0], row.hospital.nip) : null;
    if (href) router.push(href);
  };
  return <div ref={(node) => { wrapRef.current = node; sizeRef(node); }} className={styles.scatterWrap} onMouseLeave={() => setHover(null)}>
    <svg className={styles.chart} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Wykres: płynność bieżąca a udział kadry (${shareLabel}), ${year} r.`}>
      {axis.ticks.map((v) => <g key={v}>
        <line x1={left} x2={width - right} y1={y(v)} y2={y(v)} className={styles.grid} />
        <text x={left - 8} y={y(v) + 4} className={styles.axisLabelEnd}>{liquidityTickLabel(v)}</text>
      </g>)}
      {xTicks.map((v) => <g key={v}>
        <line x1={x(v)} x2={x(v)} y1={top} y2={height - bottom} className={styles.grid} />
        <text x={x(v)} y={height - bottom + 18} className={styles.tick}>{percent(v)}</text>
      </g>)}
      <line x1={left} x2={width - right} y1={y(1)} y2={y(1)} className={styles.reference} />
      {cuts.filter((c) => c.value >= x0 && c.value <= x1).map((c) => <g key={c.label}>
        <line x1={x(c.value)} x2={x(c.value)} y1={top} y2={height - bottom} className={styles.reference} />
        <text x={x(c.value) + (c.side === "right" ? 5 : -5)} y={top + 10} textAnchor={c.side === "right" ? "start" : "end"} className={styles.referenceLabel}>{c.label}</text>
      </g>)}
      <text x={left - 8} y={top - 9} className={styles.axisLabelEnd}>płynność</text>
      <text x={(left + width - right) / 2} y={height - 6} className={styles.tick}>{narrow ? shareLabel : `${shareLabel} (wynagrodzenia, ubezpieczenia, usługi obce)`}</text>
      {points.map((row) => {
        const v = row.year.liquidity!;
        return <circle
          key={row.hospital.nip}
          cx={x(shareOf(row)!)}
          cy={y(v)}
          r={4}
          fill={CHART_COLORS.data}
          fillOpacity={0.7}
          stroke={CHART_COLORS.background}
          strokeWidth={0.8}
          className={styles.point}
          role="button"
          tabIndex={0}
          aria-label={`${row.hospital.name}: ${shareLabel} ${percent(shareOf(row))}, płynność ${ratio(v)}`}
          onClick={() => open(row)}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(row); } }}
          onMouseEnter={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
          onMouseLeave={() => setHover(null)}
          onFocus={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
          onBlur={() => setHover(null)}
        />;
      })}
      <text x={left + 6} y={y(1) - 6} className={styles.referenceLabel}>{narrow ? "1 = pokrycie zobowiązań bieżących" : "1 = aktywa obrotowe równe zobowiązaniom krótkoterminowym"}</text>
    </svg>
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef}>
      <TooltipHead title={hover.row.hospital.name} context={`${formatCityName(hover.row.hospital.city)} · ${hover.row.hospital.level}`} />
      <TooltipLines lines={[
        <>Płynność bieżąca: <b>{ratio(hover.row.year.liquidity)}</b></>,
        <>{shareLabel[0].toUpperCase() + shareLabel.slice(1)}: <b>{percent(shareOf(hover.row))}</b></>,
        <>Przychody: {hover.row.year.revenue === null ? "—" : formatPln(hover.row.year.revenue)}</>,
        ...(hover.row.year.estimated ? ["Wynagrodzenia i ubezpieczenia: szacunek"] : []),
      ]} />
    </ChartTooltip> : null}
  </div>;
}
