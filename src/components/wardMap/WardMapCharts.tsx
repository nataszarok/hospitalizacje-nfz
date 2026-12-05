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
import { CATCHMENT_PALETTE, DOT_FILL, REACH_IN, REACH_OUT } from "./wardMapColors";
import styles from "./WardMap.module.css";

const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (value: number) => `${number(value, 1)}%`;

/** Legenda pod mapą: placówki (grupy kropek) i tło (skala dojazdu, „kto dokąd” albo zasięg z suwaka rozkładu). */
export function WardMapLegend({ question, state, reach, onClearReach }: { question: WardQuestion; state: WardMapState; reach: number | null; onClearReach: () => void }) {
  const unit = travelUnit(state.metric);
  const groups: [WardDotGroup, string][] = question.jLabel
    ? [["on", "na oddziale (także częściowo)"], ["mid", "na innym oddziale, szpital ma oddział"], ["out", "szpital bez oddziału"]]
    : [...(question.kidsWard ? [["on", "oddział dla dzieci"], ["mid", "oddział dla dorosłych, leczy też dzieci"]] as [WardDotGroup, string][] : [["on", "szpital z oddziałem"]] as [WardDotGroup, string][]),
      ...(question.tJ?.length && state.rel === "all" ? [["out", "bez oddziału, rozlicza typowe świadczenia"]] as [WardDotGroup, string][] : [])];
  const shown = question.jLabel && state.rel === "na" ? groups.slice(0, 1) : groups;
  return <div className={styles.legend}>
    <div className={styles.legendGroup}>
      <b>Placówki</b>
      {shown.map(([group, label]) => <span key={group}><i className={styles.legendDot} style={{ background: DOT_FILL[group], borderColor: group === "out" ? CHART_COLORS.data : CHART_COLORS.background, boxShadow: `0 0 0 1px ${CHART_COLORS.data}` }} />{label}</span>)}
      {question.rows.some((row) => row[5] === 1) ? <span><i className={`${styles.legendDot} ${styles.legendDotDashed}`} />porody szacowane (program KOC)</span> : null}
      <span className={styles.legendNote}>Wielkość kropki = hospitalizacje 2025</span>
    </div>
    <div className={styles.legendGroup}>
      {reach !== null
        ? <><b>Zasięg z wykresu</b>
          <span><i className={styles.legendSwatch} style={{ background: REACH_IN }} />do {reach} {unit}</span>
          <span><i className={styles.legendSwatch} style={{ background: REACH_OUT }} />dalej</span>
          <button type="button" className={styles.linkButton} onClick={onClearReach}>× wróć do skali</button></>
        : state.background === "catch"
          ? <><b>Kto dokąd</b>{CATCHMENT_PALETTE.slice(0, 4).map((color) => <i key={color} className={styles.legendSwatchSmall} style={{ background: color }} />)}<span className={styles.legendNote}>Kolor = obszar najbliższego adresu oddziału</span></>
          : <><b>{state.metric === "km" ? "Km drogą" : state.traffic === "peak" ? "Dojazd w szczycie" : "Dojazd bez korków"}</b>
            {TRAVEL_BANDS[state.metric].map((_, k) => <span key={k}><i className={styles.legendSwatch} style={{ background: TRAVEL_COLORS[k] }} />{bandLabel(k, state.metric)}</span>)}</>}
    </div>
  </div>;
}

/**
 * Rozkład skumulowany: odsetek mieszkańców (pacjentów), którzy mają do najbliższej placówki najwyżej x min (km).
 * Kropki z wartością na progach skali tła, linia odniesienia na progu „daleko”, pasek skali pod osią.
 * Suwak: kliknięcie albo przeciągnięcie po wykresie (strzałki na klawiaturze, Esc kasuje) ustawia próg `reach`;
 * mapa maluje wtedy obszar do progu (`WardLeafletMap`).
 */
export function TravelDistributionChart({ summary, metric, label, reach, onReach }: {
  summary: TravelSummary; metric: WardMetric; label: string; reach: number | null; onReach: (value: number | null) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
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
  const valueAt = (clientX: number) => {
    const box = svgRef.current?.getBoundingClientRect(); if (!box?.width) return null;
    const x = ((clientX - box.left) / box.width) * W;
    return Math.max(1, Math.min(max, Math.round(((x - L) / (W - L - R)) * max)));
  };
  const setFrom = (clientX: number) => { const v = valueAt(clientX); if (v !== null && v !== reach) onReach(v); };
  const reachShare = reach === null ? 0 : shareWithin(cum, reach);
  const reachLabel = reach === null ? "" : `do ${reach} ${unit}: ${percent(reachShare)}`;
  const labelWidth = reachLabel.length * 6.1 + 12;
  const labelX = reach === null ? 0 : xs(reach) + labelWidth + 8 > W - R ? xs(reach) - labelWidth - 6 : xs(reach) + 6;
  return <div ref={wrapRef} className={styles.chartWrap} onMouseLeave={() => setHover(null)}>
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={`${styles.chart} ${styles.slider}`} role="slider" tabIndex={0}
      aria-label={`Próg dojazdu: mapa pokaże obszar do wybranego czasu. Rozkład skumulowany: ${marks.map((m) => `do ${m} ${unit} ${percent(shareWithin(cum, m))}`).join(", ")}; ponad ${far} ${unit} ${percent(100 - shareWithin(cum, far))} ${label}.`}
      aria-valuemin={1} aria-valuemax={max} aria-valuenow={reach ?? undefined} aria-valuetext={reach === null ? "brak progu" : reachLabel}
      onPointerDown={(event) => { setDragging(true); event.currentTarget.setPointerCapture?.(event.pointerId); setFrom(event.clientX); }}
      onPointerMove={(event) => { if (dragging) setFrom(event.clientX); }}
      onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}
      onKeyDown={(event) => {
        const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
        if (step) { event.preventDefault(); onReach(Math.max(1, Math.min(max, (reach ?? far) + step))); }
        else if (event.key === "Escape" && reach !== null) onReach(null);
      }}>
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
      {hover && reach === null ? <line x1={xs(hover.k * 2)} x2={xs(hover.k * 2)} y1={T} y2={H - B} stroke={CHART_COLORS.borderStrong} /> : null}
      {reach !== null ? <g pointerEvents="none">
        <line x1={xs(reach)} x2={xs(reach)} y1={T} y2={H - B} stroke={CHART_COLORS.dataStrong} strokeWidth={1.6} />
        <circle cx={xs(reach)} cy={ys(reachShare)} r={4.5} fill={CHART_COLORS.dataStrong} />
        <rect x={labelX} y={T} width={labelWidth} height={18} rx={4} fill={CHART_COLORS.dataStrong} />
        <text x={labelX + 6} y={T + 13} className={styles.reachText}>{reachLabel}</text>
        <rect x={xs(reach) - 7} y={H - B - 16} width={14} height={16} rx={3} fill={CHART_COLORS.background} stroke={CHART_COLORS.dataStrong} strokeWidth={1.4} />
        <path d={`M${xs(reach) - 2} ${H - B - 12}v8M${xs(reach) + 2} ${H - B - 12}v8`} stroke={CHART_COLORS.dataStrong} strokeWidth={1.2} />
      </g> : null}
      {Array.from({ length: DISTRIBUTION_BINS }, (_, i) => i + 1).map((k) => <rect key={k} x={xs(k * 2 - 2)} y={T} width={xs(2) - xs(0)} height={H - T - B} fill="transparent"
        onMouseEnter={(event) => setHover({ k, anchor: elementBox(event.currentTarget) })} />)}
    </svg>
    {hover && !dragging ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar">
      <TooltipHead title={`Do ${hover.k * 2} ${unit}`} />
      <TooltipKeyValue label={label} value={percent(cum[hover.k])} />
    </ChartTooltip> : null}
    <p className={styles.chartHint}>{reach === null
      ? "Kliknij albo przeciągnij po wykresie: mapa pokaże obszar do wybranego czasu."
      : <>Na mapie: obszar, z którego do najbliższej placówki jest najwyżej {reach} {unit} ({percent(reachShare)} {label}). <button type="button" className={styles.linkButton} onClick={() => onReach(null)}>× wróć do skali</button></>}</p>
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
