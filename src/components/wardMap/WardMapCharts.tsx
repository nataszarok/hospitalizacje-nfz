"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ChartTooltip, TooltipHead, TooltipSection } from "@/components/ChartTooltip";
import { CHART_COLORS, TRAVEL_COLORS } from "@/lib/chartPalette";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { useElementWidth } from "@/lib/useElementWidth";
import {
  bandLabel, cumulativeShares, DISTRIBUTION_BINS, DISTRIBUTION_MARKS, FAR_LIMIT, shareWithin, TRAVEL_BANDS, travelUnit,
  type FarUnit, type WardDotGroup, type WardMetric, type WardQuestion,
} from "@/lib/wardMap";
import type { WardMapState } from "@/lib/wardMapUrlState";
import { DOT_FILL, REACH_IN, REACH_OUT } from "./wardMapColors";
import styles from "./WardMap.module.css";

const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (value: number) => `${number(value, 1)}%`;

/** Legenda pod mapą: placówki (grupy kropek) i tło (skala dojazdu albo zasięg z suwaka rozkładu). */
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
        : <><b>{state.metric === "km" ? "Km drogą" : state.traffic === "peak" ? "Dojazd w szczycie" : "Dojazd bez korków"}</b>
          {TRAVEL_BANDS[state.metric].map((_, k) => <span key={k}><i className={styles.legendSwatch} style={{ background: TRAVEL_COLORS[k] }} />{bandLabel(k, state.metric)}</span>)}</>}
    </div>
  </div>;
}

/** Seria rozkładu: histogram dojazdu dla jednej opcji „Gdzie rozliczone”. `main` = opcja wybrana w panelu. */
export interface DistributionSeries { key: string; label: string; histogram: ArrayLike<number>; main: boolean }

/**
 * Rozkład skumulowany: odsetek mieszkańców (pacjentów), którzy mają do najbliższej placówki najwyżej x min (km).
 * Dwie serie (np. „Na oddziale” i „Wszystkie”): wybrana — ciągła z kropkami na progach skali tła, druga — przerywana, jaśniejsza.
 * Podpisy serii stoją tam, gdzie linie są najdalej od siebie (bez osobnej legendy). Pasek skali tła pod osią.
 * Suwak: kliknięcie albo przeciągnięcie po wykresie (strzałki na klawiaturze, Esc kasuje) ustawia próg `reach`;
 * mapa maluje wtedy obszar do progu (`WardLeafletMap`), a pasek skali znika (mapa nie pokazuje wtedy skali).
 */
export function TravelDistributionChart({ series, metric, label, reach, onReach }: {
  series: DistributionSeries[]; metric: WardMetric; label: string; reach: number | null; onReach: (value: number | null) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<{ k: number; anchor: Box } | null>(null);
  // Szerokość rysunku = szerokość karty: na telefonie napisy mają ten sam rozmiar co na komputerze.
  const { ref: sizeRef, width } = useElementWidth();
  const W = width ? Math.max(300, width) : 640, H = W < 520 ? 220 : 170, L = 44, R = 14, T = 12, B = 38;
  const max = DISTRIBUTION_BINS * 2; const unit = travelUnit(metric); const far = FAR_LIMIT[metric];
  const xs = (v: number) => L + (Math.min(v, max) / max) * (W - L - R);
  const ys = (p: number) => T + (H - T - B) * (1 - p / 100);
  const lines = series.map((s) => ({ ...s, cum: cumulativeShares(s.histogram) }));
  const main = lines.find((s) => s.main) ?? lines[0];
  const other = lines.find((s) => s !== main) ?? null;
  const pointsOf = (cum: number[]) => cum.map((p, k) => `${xs(k * 2).toFixed(1)},${ys(p).toFixed(1)}`).join(" ");
  const marks = DISTRIBUTION_MARKS[metric];
  const limits = TRAVEL_BANDS[metric].map((limit) => Math.min(limit, max));
  const bands = limits.map((hi, k) => { const lo = k ? limits[k - 1] : 0; return { x: xs(lo), w: xs(hi) - xs(lo), color: TRAVEL_COLORS[k] }; });
  // Podpisy serii: przy największym odstępie między liniami (wyższa linia — podpis nad nią, niższa — pod nią).
  // Podpis idzie w prawo od punktu: pomijamy miejsca, w których wyszedłby poza wykres.
  const labelSpan = Math.max(...series.map((s) => s.label.length)) * 6.6 + 6;
  const fits = (k: number) => xs(k * 2) + labelSpan < W - R;
  let gapAt = -1;
  if (other) main.cum.forEach((p, k) => { if (fits(k) && (gapAt < 0 || Math.abs(p - other.cum[k]) > Math.abs(main.cum[gapAt] - other.cum[gapAt]))) gapAt = k; });
  const showLabels = other !== null && gapAt >= 0 && Math.abs(main.cum[gapAt] - other.cum[gapAt]) >= 4;
  const valueAt = (clientX: number) => {
    const box = svgRef.current?.getBoundingClientRect(); if (!box?.width) return null;
    const x = ((clientX - box.left) / box.width) * W;
    return Math.max(1, Math.min(max, Math.round(((x - L) / (W - L - R)) * max)));
  };
  const setFrom = (clientX: number) => { const v = valueAt(clientX); if (v !== null && v !== reach) onReach(v); };
  const reachShare = reach === null ? 0 : shareWithin(main.cum, reach);
  const reachLabel = reach === null ? "" : `do ${reach} ${unit}: ${percent(reachShare)}`;
  const summaryText = lines.map((s) => `${s.label}: ${marks.map((m) => `do ${m} ${unit} ${percent(shareWithin(s.cum, m))}`).join(", ")}`).join("; ");
  return <div ref={(node) => { wrapRef.current = node; sizeRef(node); }} className={styles.chartWrap} onMouseLeave={() => setHover(null)}>
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={`${styles.chart} ${styles.slider}`} role="slider" tabIndex={0}
      aria-label={`Próg dojazdu: mapa pokaże obszar do wybranego czasu. Rozkład skumulowany (${label}). ${summaryText}.`}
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
      {reach === null ? bands.map((band, k) => <rect key={k} x={band.x} y={H - B + 4} width={band.w} height={5} fill={band.color} />) : null}
      {Array.from({ length: max / 10 + 1 }, (_, k) => k * 10).map((v) => <text key={v} x={xs(v)} y={H - B + 22} textAnchor="middle" className={styles.axisText}>{v === max ? `${v}+` : v}</text>)}
      <text x={W - R} y={H - 2} textAnchor="end" className={styles.axisText}>{unit} do najbliższej placówki</text>
      <line x1={xs(far)} x2={xs(far)} y1={T} y2={H - B} stroke={CHART_COLORS.textSecondary} strokeDasharray="1 3" />
      {/* Podpis progu przy osi: linia rozkładu na tym progu jest zwykle wysoko. */}
      <text x={xs(far) + 4} y={ys(0) - 6} className={styles.axisText}>{far} {unit}</text>
      <polygon points={`${xs(0)},${ys(0)} ${pointsOf(main.cum)} ${xs(max)},${ys(0)}`} fill={CHART_COLORS.dataFaint} opacity={0.6} />
      {other ? <polyline points={pointsOf(other.cum)} fill="none" stroke={CHART_COLORS.dataSoft} strokeWidth={2} strokeDasharray="5 3" strokeLinejoin="round" /> : null}
      <polyline points={pointsOf(main.cum)} fill="none" stroke={CHART_COLORS.data} strokeWidth={2.2} strokeLinejoin="round" />
      {showLabels && other ? [main, other].map((s) => {
        const above = s.cum[gapAt] >= (s === main ? other : main).cum[gapAt];
        return <text key={s.key} x={xs(gapAt * 2) + 6} y={ys(s.cum[gapAt]) + (above ? -8 : 16)} className={s === main ? styles.seriesMain : styles.seriesOther}>{s.label}</text>;
      }) : null}
      {/* Bez liczb na wykresie: wartości obu linii pokazuje dymek (DESIGN.md 6.3). */}
      {hover && !dragging ? <g pointerEvents="none">
        {reach === null ? <line x1={xs(hover.k * 2)} x2={xs(hover.k * 2)} y1={T} y2={H - B} stroke={CHART_COLORS.borderStrong} /> : null}
        {lines.map((s) => <circle key={s.key} cx={xs(hover.k * 2)} cy={ys(s.cum[hover.k])} r={3.4} fill={CHART_COLORS.background}
          stroke={s === main ? CHART_COLORS.data : CHART_COLORS.dataSoft} strokeWidth={1.8} />)}
      </g> : null}
      {reach !== null ? <g pointerEvents="none">
        <line x1={xs(reach)} x2={xs(reach)} y1={T} y2={H - B} stroke={CHART_COLORS.dataStrong} strokeWidth={1.6} />
        <circle cx={xs(reach)} cy={ys(reachShare)} r={4.5} fill={CHART_COLORS.dataStrong} />
        <rect x={xs(reach) - 7} y={H - B - 16} width={14} height={16} rx={3} fill={CHART_COLORS.background} stroke={CHART_COLORS.dataStrong} strokeWidth={1.4} />
        <path d={`M${xs(reach) - 2} ${H - B - 12}v8M${xs(reach) + 2} ${H - B - 12}v8`} stroke={CHART_COLORS.dataStrong} strokeWidth={1.2} />
      </g> : null}
      {Array.from({ length: DISTRIBUTION_BINS }, (_, i) => i + 1).map((k) => <rect key={k} x={xs(k * 2 - 2)} y={T} width={xs(2) - xs(0)} height={H - T - B} fill="transparent"
        onMouseEnter={(event) => setHover({ k, anchor: elementBox(event.currentTarget) })} />)}
    </svg>
    {hover && !dragging ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar">
      <TooltipHead title={`Do ${hover.k * 2} ${unit}`} context={`odsetek ${label}`} />
      <TooltipSection rows={lines.map((s) => ({ label: s.label, value: percent(s.cum[hover.k]) }))} />
    </ChartTooltip> : null}
    <p className={styles.chartHint}>{reach === null
      ? "Kliknij albo przeciągnij po wykresie: mapa pokaże obszar do wybranego czasu."
      : <>Na mapie: obszar, z którego do najbliższej placówki jest najwyżej {reach} {unit} ({lines.length > 1
        ? lines.map((s) => `${s.label.toLowerCase()} ${percent(shareWithin(s.cum, reach))}`).join(", ") + ` ${label}`
        : `${percent(reachShare)} ${label}`}). <button type="button" className={styles.reachOff} onClick={() => onReach(null)}>Wyłącz próg ×</button></>}</p>
  </div>;
}

/** Lista pod mapą na wąskim ekranie: tyle wierszy. */
const NARROW_ROWS = 12;

/**
 * Ranking obok mapy (jak lista szpitali obok mapy katalogu `/szpitale`): jednostki z najdłuższym średnim dojazdem.
 * Wiersz: nazwa, średni dojazd; w dopisku województwo (powiat gminy) i odsetek ludzi z dojazdem ponad próg.
 */
export function FarthestUnitsList({ rows, metric, fit = false }: { rows: FarUnit[]; metric: WardMetric; fit?: boolean }) {
  const unit = travelUnit(metric);
  // `fit`: lista wypełnia wysokość kolumny (obok mapy) i pokazuje tylko całe wiersze, które się mieszczą — bez przewijania.
  // Wiersze, które się nie mieszczą, są niewidoczne (`visibility`), więc pomiar nie zmienia układu.
  // Wąski ekran (lista pod mapą, bez ograniczenia wysokości): pierwsze `NARROW_ROWS` wierszy, reszta schowana (`display: none`).
  const listRef = useRef<HTMLOListElement>(null);
  const [fitState, setFitState] = useState({ shown: rows.length, bounded: true });
  const { shown, bounded } = fit ? fitState : { shown: rows.length, bounded: true };
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!fit || !list || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const items = [...list.children] as HTMLElement[];
      if (getComputedStyle(list).overflowY !== "hidden") { setFitState({ shown: Math.min(items.length, NARROW_ROWS), bounded: false }); return; }
      // Po przejściu z wąskiego ekranu część wierszy ma `display: none`: najpierw pokaż wszystkie, zmierz w następnej klatce.
      if (items.some((item) => item.style.display === "none")) { setFitState({ shown: items.length, bounded: true }); requestAnimationFrame(measure); return; }
      const count = items.filter((item) => item.offsetTop + item.offsetHeight <= list.clientHeight + 1).length;
      setFitState({ shown: list.clientHeight ? count : items.length, bounded: true });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [fit, rows, metric]);
  return <ol ref={listRef} className={`${styles.sideList} ${fit ? styles.sideListFit : ""}`}>
    {rows.map((row, k) => <li key={`${row.kind}${row.index}`} style={k >= shown ? (bounded ? { visibility: "hidden" } : { display: "none" }) : undefined} aria-hidden={k >= shown ? true : undefined}>
      <span className={styles.sideName}>{row.name}<small>{[row.context, `${percent(row.farShare * 100)} ponad ${FAR_LIMIT[metric]} ${unit}`].filter(Boolean).join(" · ")}</small></span>
      <b>{number(row.mean, 1)} {unit}</b>
    </li>)}
  </ol>;
}
