"use client";

import { useRef, useState } from "react";
import { ChartTooltip, TooltipHead, TooltipKeyValue } from "@/components/ChartTooltip";
import { CHART_COLORS, TRAVEL_COLORS } from "@/lib/chartPalette";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import {
  bandLabel, cumulativeShares, DISTRIBUTION_BINS, DISTRIBUTION_MARKS, FAR_LIMIT, shareWithin, TRAVEL_BANDS, travelUnit,
  type FarUnit, type TravelSummary, type WardDotGroup, type WardMetric, type WardQuestion,
} from "@/lib/wardMap";
import type { WardMapState } from "@/lib/wardMapUrlState";
import { CATCHMENT_PALETTE, DOT_FILL } from "./wardMapColors";
import styles from "./WardMap.module.css";

const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (value: number) => `${number(value, 1)}%`;

/** Legenda pod mapą: placówki (grupy kropek) i tło (skala dojazdu albo „kto dokąd”). */
export function WardMapLegend({ question, state }: { question: WardQuestion; state: WardMapState }) {
  const groups: [WardDotGroup, string][] = question.jLabel
    ? [["on", "na oddziale (także częściowo)"], ["mid", "poza oddziałem, szpital ma oddział"], ["out", "szpital bez oddziału"]]
    : [...(question.kidsWard ? [["on", "oddział dla dzieci"], ["mid", "oddział dla dorosłych, leczy też dzieci"]] as [WardDotGroup, string][] : [["on", "szpital z oddziałem"]] as [WardDotGroup, string][]),
      ...(question.tJ?.length && state.rel !== "na" ? [["out", "bez oddziału, rozlicza typowe świadczenia"]] as [WardDotGroup, string][] : [])]
      .filter(([group]) => state.rel !== "poza" || !question.tJ?.length || group === "out");
  return <div className={styles.legend}>
    <div className={styles.legendGroup}>
      <b>Placówki</b>
      {groups.map(([group, label]) => <span key={group}><i className={styles.legendDot} style={{ background: DOT_FILL[group], borderColor: group === "out" ? CHART_COLORS.data : CHART_COLORS.background, boxShadow: `0 0 0 1px ${CHART_COLORS.data}` }} />{label}</span>)}
      {question.rows.some((row) => row[5] === 1) ? <span><i className={`${styles.legendDot} ${styles.legendDotDashed}`} />porody szacowane (program KOC)</span> : null}
      <span className={styles.legendNote}>Wielkość kropki = hospitalizacje 2025</span>
    </div>
    <div className={styles.legendGroup}>
      {state.background === "catch"
        ? <><b>Kto dokąd</b>{CATCHMENT_PALETTE.slice(0, 4).map((color) => <i key={color} className={styles.legendSwatchSmall} style={{ background: color }} />)}<span className={styles.legendNote}>Kolor = obszar najbliższego adresu oddziału</span></>
        : <><b>{state.metric === "km" ? "Km drogą" : state.traffic === "peak" ? "Dojazd w szczycie" : "Dojazd bez korków"}</b>
          {TRAVEL_BANDS[state.metric].map((_, k) => <span key={k}><i className={styles.legendSwatch} style={{ background: TRAVEL_COLORS[k] }} />{bandLabel(k, state.metric)}</span>)}</>}
    </div>
  </div>;
}

/**
 * Rozkład skumulowany: odsetek mieszkańców (pacjentów), którzy mają do najbliższej placówki najwyżej x min (km).
 * Kropki z wartością na progach skali tła, linia odniesienia na progu „daleko”, pasek skali pod osią.
 */
export function TravelDistributionChart({ summary, metric, label }: { summary: TravelSummary; metric: WardMetric; label: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ k: number; anchor: Box } | null>(null);
  const W = 640, H = 200, L = 44, R = 14, T = 12, B = 38;
  const max = DISTRIBUTION_BINS * 2; const unit = travelUnit(metric); const far = FAR_LIMIT[metric];
  const xs = (v: number) => L + (Math.min(v, max) / max) * (W - L - R);
  const ys = (p: number) => T + (H - T - B) * (1 - p / 100);
  const cum = cumulativeShares(summary.histogram);
  const points = cum.map((p, k) => `${xs(k * 2).toFixed(1)},${ys(p).toFixed(1)}`).join(" ");
  const marks = DISTRIBUTION_MARKS[metric];
  const limits = TRAVEL_BANDS[metric].map((limit) => Math.min(limit, max));
  const bands = limits.map((hi, k) => { const lo = k ? limits[k - 1] : 0; return { x: xs(lo), w: xs(hi) - xs(lo), color: TRAVEL_COLORS[k] }; });
  return <div ref={wrapRef} className={styles.chartWrap} onMouseLeave={() => setHover(null)}>
    <svg viewBox={`0 0 ${W} ${H}`} className={styles.chart} role="img"
      aria-label={`Rozkład skumulowany: ${marks.map((m) => `do ${m} ${unit} ${percent(shareWithin(cum, m))}`).join(", ")}; ponad ${far} ${unit} ${percent(100 - shareWithin(cum, far))} ${label}.`}>
      {[0, 25, 50, 75, 100].map((p) => <g key={p}>
        <line x1={L} x2={W - R} y1={ys(p)} y2={ys(p)} stroke={CHART_COLORS.grid} />
        <text x={L - 6} y={ys(p) + 4} textAnchor="end" className={styles.axisText}>{p}%</text>
      </g>)}
      <line x1={L} x2={W - R} y1={ys(0)} y2={ys(0)} stroke={CHART_COLORS.borderStrong} strokeWidth={1.5} />
      {bands.map((band, k) => <rect key={k} x={band.x} y={H - B + 4} width={band.w} height={5} fill={band.color} />)}
      {Array.from({ length: max / 10 + 1 }, (_, k) => k * 10).map((v) => <text key={v} x={xs(v)} y={H - B + 22} textAnchor="middle" className={styles.axisText}>{v === max ? `${v}+` : v}</text>)}
      <text x={W - R} y={H - 2} textAnchor="end" className={styles.axisText}>{unit} do najbliższej placówki</text>
      <line x1={xs(far)} x2={xs(far)} y1={T} y2={H - B} stroke={CHART_COLORS.textSecondary} strokeDasharray="1 3" />
      {/* Podpis progu przy osi: linia rozkładu na tym progu jest zwykle wysoko. */}
      <text x={xs(far) + 4} y={ys(0) - 6} className={styles.axisText}>{far} {unit}</text>
      <polygon points={`${xs(0)},${ys(0)} ${points} ${xs(max)},${ys(0)}`} fill={CHART_COLORS.dataFaint} opacity={0.6} />
      <polyline points={points} fill="none" stroke={CHART_COLORS.data} strokeWidth={2.2} strokeLinejoin="round" />
      {marks.map((m) => { const p = shareWithin(cum, m); return <g key={m}>
        <circle cx={xs(m)} cy={ys(p)} r={3.4} fill={CHART_COLORS.background} stroke={CHART_COLORS.data} strokeWidth={1.8} />
        <text x={xs(m) - 6} y={ys(p) + (p > 92 ? 16 : -8)} textAnchor="end" className={styles.markText}>{number(p)}%</text>
      </g>; })}
      {hover ? <line x1={xs(hover.k * 2)} x2={xs(hover.k * 2)} y1={T} y2={H - B} stroke={CHART_COLORS.borderStrong} /> : null}
      {Array.from({ length: DISTRIBUTION_BINS }, (_, i) => i + 1).map((k) => <rect key={k} x={xs(k * 2 - 2)} y={T} width={xs(2) - xs(0)} height={H - T - B} fill="transparent"
        onMouseEnter={(event) => setHover({ k, anchor: elementBox(event.currentTarget) })} />)}
    </svg>
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar">
      <TooltipHead title={`Do ${hover.k * 2} ${unit}`} />
      <TooltipKeyValue label={label} value={percent(cum[hover.k])} />
    </ChartTooltip> : null}
  </div>;
}

/** Ranking pod mapą: jednostki z najdłuższym średnim dojazdem (DESIGN.md 7.1: priorytety kolumn, przyklejone nagłówki). */
export function FarthestUnitsTable({ rows, level, metric, who }: { rows: FarUnit[]; level: "gm" | "pw"; metric: WardMetric; who: WardMapState["who"] }) {
  const unit = travelUnit(metric);
  return <div className="priority-table">
    <table className={`sticky-head ${styles.table}`}>
      <thead><tr>
        <th>{level === "gm" ? "Gmina" : "Powiat"}</th>
        <th className={styles.num}>Średnio ({unit})</th>
        <th className={`${styles.num} col-p2`}>Najdalej ({unit})</th>
        <th className={styles.num}>Ponad {FAR_LIMIT[metric]} {unit} ({who === "pat" ? "pacjenci" : "mieszkańcy"})</th>
      </tr></thead>
      <tbody>{rows.map((row) => <tr key={`${row.kind}${row.index}`}>
        <td><span className={styles.unitName}>{row.name}</span>{row.context ? <span className={styles.unitContext}>{row.context}</span> : null}</td>
        <td className={styles.num}>{number(row.mean, 1)}</td>
        <td className={`${styles.num} col-p2`}>{number(row.max)}</td>
        <td className={styles.num}>{percent(row.farShare * 100)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
