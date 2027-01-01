"use client";

import type { ReactNode } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { useCompactPhone } from "@/components/CompactPhone";
import { CHART_COLORS } from "@/lib/chartPalette";
import { plnAxis, plnScale } from "@/lib/formatters";
import { niceTicks } from "@/lib/ridge";
import { useElementWidth } from "@/lib/useElementWidth";
import { useHoverTip, percent, signedPercent } from "./FinanceCharts";
import styles from "./FinanceYearLines.module.css";

/** Rok wykresu: przychody ogółem i koszty ogółem w złotych, wynik netto i marża netto (wynik / przychody). */
export interface FinanceYearLinesRow {
  key: string;
  revenue: number | null;
  costs: number | null;
  net: number | null;
  margin: number | null;
}

/** Seria linii: podpis w legendzie, kolor i wartość roku (`null` = przerwa w linii). */
export interface YearLinesSeries<T> { key: string; label: string; /** Pełna nazwa w dymku, gdy legenda ma krótką. */ full?: string; color: string; get: (row: T) => number | null }

/** Liczba nad rokiem: wartość, dopisek pod nią i czy to wartość zła (kolor odchylenia). */
export interface YearLinesNote { value: string; sub: string; bad: boolean }

/** Serie przychodów i kosztów: przychody błękitem danych, koszty neutralną szarością (jak słupki kosztów na karcie). */
const SERIES: YearLinesSeries<FinanceYearLinesRow>[] = [
  { key: "revenue", label: "Przychody ogółem", color: CHART_COLORS.data, get: (r) => r.revenue },
  { key: "costs", label: "Koszty ogółem", color: CHART_COLORS.dataNeutralStrong, get: (r) => r.costs },
];

/**
 * Zakres osi kwot: od −6% do +10% rozpiętości wartości (DESIGN.md 6.4); oś nie zaczyna się od zera — linie
 * pokazują różnicę dwóch kwot, która przy osi od zera byłaby niewidoczna.
 */
export function yearLinesDomain(values: number[]): [number, number] {
  if (!values.length) return [0, 1];
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || Math.abs(max) * 0.1 || 1;
  return [Math.max(0, min - span * 0.06), max + span * 0.1];
}

/** Wysokość wiersza liczb nad latami w zwartym układzie (px), jak `line-height` w `FinanceYearLines.module.css`. */
const NOTE_LINE = 16;

const signedWith = (format: (v: number) => string) => (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${format(Math.abs(v))}`;
const change = (now: number | null, prev: number | null | undefined) => now !== null && prev ? ` (${signedPercent((now - prev) / prev)} r/r)` : "";

/**
 * Przychody i koszty w latach: dwie linie z punktami (przychody ogółem, koszty ogółem, bez rozbicia na części).
 * Nad każdym rokiem wynik netto (strata kolorem odchylenia) i marża netto. Zwarty układ telefonu: same liczby w jednej
 * jednostce, nazwy wierszy raz po lewej; jednostka wyniku w nazwie tylko, gdy jest inna niż na osi.
 */
export function FinanceYearLines({ rows, selected, onPick, format, label }: {
  rows: FinanceYearLinesRow[];
  selected: string;
  onPick?: (key: string) => void;
  format: (value: number) => string;
  label: string;
}) {
  const signed = signedWith(format);
  const compact = useCompactPhone();
  const extra = (r: FinanceYearLinesRow) => r.margin !== null ? [<>Marża netto: <b>{percent(r.margin, 1)}</b></>] : [];
  const context = (r: FinanceYearLinesRow) => r.net === null ? undefined : `wynik netto ${signed(r.net)}`;
  if (compact) {
    const nets = plnScale(rows.map((r) => r.net ?? 0));
    const axisUnit = plnScale(rows.flatMap((r) => [r.revenue ?? 0, r.costs ?? 0])).unit;
    // Kwota, która w tej jednostce zaokrągla się do zera, nie ma znaku.
    const short = (v: number) => /[1-9]/.test(nets.format(v)) ? signedWith(nets.format)(v) : "0";
    return <YearLines rows={rows} series={SERIES} selected={selected} onPick={onPick} format={format} label={label}
      noteLabels={[nets.unit === axisUnit ? "wynik netto" : `wynik ${nets.unit}`, "marża"]}
      note={(r) => ({ value: r.net === null ? "—" : short(r.net), sub: r.margin === null ? "—" : percent(r.margin, 1), bad: r.net !== null && r.net < 0 })}
      context={context} extra={extra} />;
  }
  return <YearLines rows={rows} series={SERIES} selected={selected} onPick={onPick} format={format} label={label}
    note={(r) => ({ value: r.net === null ? "—" : signed(r.net), sub: `${r.net !== null && r.net < 0 ? "strata" : "zysk"} netto${r.margin !== null ? ` · ${percent(r.margin, 1)}` : ""}`, bad: r.net !== null && r.net < 0 })}
    context={context} extra={extra} />;
}

/**
 * Dwie (lub więcej) kwoty w latach: linie z punktami i liczba nad każdym rokiem (`note`, np. wynik netto albo płynność).
 * Rok wybrany: pionowy pas i większe punkty; podpis innego roku to przycisk, który go wybiera. Dymek roku: kwoty serii
 * ze zmianą r/r (`context`, `extra` dopisują resztę). Siatka tylko pozioma (oś kwot w zł: liczby przy podziałce, jednostka nad osią,
 * `plnAxis`); `format` formatuje kwoty w dymku i podpisach.
 */
export function YearLines<T extends { key: string }>({ rows, series, note, noteLabels, context, extra, selected, onPick, format, label }: {
  rows: T[];
  series: YearLinesSeries<T>[];
  note: (row: T) => YearLinesNote;
  /** Zwarty układ telefonu: nazwy wierszy liczb nad latami raz, w lewym marginesie (nie przy każdym roku). */
  noteLabels?: string[];
  context?: (row: T) => string | undefined;
  extra?: (row: T) => ReactNode[];
  selected: string;
  onPick?: (key: string) => void;
  format: (value: number) => string;
  label: string;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const { ref: sizeRef, width: measured } = useElementWidth();
  const width = measured || 640, narrow = width < 520;
  const height = noteLabels ? 226 : narrow ? 250 : 300, left = noteLabels ? 68 : narrow ? 62 : 76, right = noteLabels ? 0 : 16;
  const top = noteLabels ? 24 + NOTE_LINE * noteLabels.length : 48, bottom = 30, bandTop = noteLabels ? 0 : top - 44;
  const values = rows.flatMap((r) => series.map((s) => s.get(r))).filter((v): v is number => v !== null);
  const [lo, hi] = yearLinesDomain(values);
  const ticks = niceTicks(lo, hi, narrow ? 4 : 6).filter((t) => t >= lo && t <= hi);
  // Oś kwot: przy podziałce same liczby, jednostka nad osią (DESIGN.md 3.1).
  const axis = plnAxis(ticks);
  const step = (width - left - right) / Math.max(rows.length, 1);
  const x = (i: number) => left + step * (i + 0.5);
  const y = (v: number) => top + ((hi - v) / (hi - lo || 1)) * (height - top - bottom);
  const line = (s: YearLinesSeries<T>) => {
    // Brak wartości przerywa linię (DESIGN.md 6.4: brak danych to przerwa, nie zero).
    let d = "", pen = false;
    rows.forEach((r, i) => {
      const v = s.get(r);
      if (v === null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const active = rows.find((r) => r.key === hover?.key);
  const before = active ? rows[rows.indexOf(active) - 1] : undefined;
  const amount = (v: number | null) => v === null ? "brak" : format(v);
  return <div ref={(node) => { wrapRef.current = node; sizeRef(node); }} className={styles.wrap}>
    <ul className={styles.legend} aria-hidden>
      {series.map((s) => <li key={s.key}><i style={{ background: s.color }} />{s.label}</li>)}
    </ul>
    <div className={styles.plot} style={{ height }}>
      <svg className={styles.svg} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
        {rows.map((r, i) => r.key === selected
          ? <rect key={r.key} x={x(i) - step / 2 + 4} y={bandTop} width={step - 8} height={height - bottom - bandTop} className={styles.band} /> : null)}
        {ticks.map((t) => <g key={t}>
          <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} className={styles.grid} />
          <text x={left - 8} y={y(t) + 4} className={styles.tick}>{axis.format(t)}</text>
        </g>)}
        {noteLabels?.map((text, i) => <text key={text} x={0} y={12 + NOTE_LINE * i} className={`${styles.tick} ${styles.noteLabel}`}>{text}</text>)}
        <text x={left - 8} y={noteLabels ? top - 6 : Math.min(top - 8, y(ticks.at(-1) ?? hi) - 14)} className={styles.tick}>{axis.unit}</text>
        {series.map((s) => <path key={s.key} d={line(s)} fill="none" stroke={s.color} strokeWidth={2} />)}
        {series.map((s) => rows.map((r, i) => {
          const v = s.get(r);
          return v === null ? null : <circle key={`${s.key}-${r.key}`} cx={x(i)} cy={y(v)} r={r.key === selected ? 5.5 : 4}
            fill={s.color} stroke={CHART_COLORS.background} strokeWidth={1.5} />;
        }))}
      </svg>
      <div className={styles.years} role="list" aria-label={label} style={{ left, right }}>
        {rows.map((row) => {
          const on = row.key === selected;
          const n = note(row);
          return <div key={row.key} role="listitem" className={`${styles.year} ${on ? styles.on : ""}`} {...bind(row.key)}
            aria-label={`${row.key}: ${series.map((s) => `${s.label.toLowerCase().split(" ")[0]} ${amount(s.get(row))}`).join(", ")}`}>
            <div className={`${styles.result} ${step < 44 ? styles.tight : ""}`}>
              <b className={n.bad ? styles.loss : undefined}>{n.value}</b>
              {n.sub ? <small>{n.sub}</small> : null}
            </div>
            {onPick && !on
              ? <button type="button" className={styles.yearLabel} onClick={(event) => { event.stopPropagation(); onPick(row.key); }}>{row.key}</button>
              : <span className={styles.yearLabel}>{row.key}</span>}
          </div>;
        })}
      </div>
    </div>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar" onClose={close}>
      <TooltipHead title={`${active.key} r.`} context={context?.(active)} />
      <TooltipLines lines={[
        ...series.map((s) => <>{s.full ?? s.label}: <b>{s.get(active) === null ? "—" : format(s.get(active)!)}</b>{change(s.get(active), before && s.get(before))}</>),
        ...(extra?.(active) ?? []),
      ]} />
    </ChartTooltip> : null}
  </div>;
}
