"use client";

import type { ReactNode } from "react";
import { ChartTooltip, TooltipHead, TooltipLines, TooltipNote } from "@/components/ChartTooltip";
import { useCompactPhone } from "@/components/CompactPhone";
import { plnAxis, plnScale, type PlnScale } from "@/lib/formatters";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { niceTicks } from "@/lib/ridge";
import { showYearLabel } from "@/lib/yearLabels";
import { useElementWidth } from "@/lib/useElementWidth";
import { useHoverTip, signedPercent } from "./FinanceCharts";
import lines from "./FinanceYearLines.module.css";
import styles from "./FinanceStackBars.module.css";

/** Część słupka: pozycja z kwotą (`null` = brak pozycji w sprawozdaniu). */
export interface StackPart { key: string; label: string; color: string }

/** Rok: kwoty części (kolejność jak `parts`), suma i opcjonalnie liczba nad słupkiem z dopiskiem. */
export interface StackRow { key: string; values: (number | null)[]; total: number | null; note?: string; sub?: string }

/**
 * Kwoty w latach jako słupki, także skumulowane z kilku części (legenda tylko przy więcej niż jednej części). Oś od zera,
 * siatka pozioma, przy podziałce same liczby, jednostka nad osią (`plnAxis`). Nad słupkiem suma i dopisek, gdy wiersze
 * mają `note`; bez niego liczby są tylko w dymku (w zwartym układzie telefonu: suma nad słupkiem, niższy wykres). Rok wybrany w pełnym kolorze na pasie tła, pozostałe lata
 * półprzezroczyste; podpis innego roku to przycisk, który go wybiera. Wąski kontener: sama suma bez „zł” (dopisek w dymku).
 * Dymek roku: suma ze zmianą r/r, części od największej, dopisek, `extra` (np. podział na tytuły) i `hint`.
 * `onOpen`: słupek jest przyciskiem, który otwiera szczegóły roku (np. okno z podziałem). Na telefonie taki słupek nie
 * otwiera arkusza dymka (arkusz przejąłby dotknięcie), tylko od razu okno: okno ma wszystkie liczby dymka.
 */
export function FinanceStackBars({ rows, parts, selected, onPick, onOpen, openLabel, extra, hint, format, label, unit, height: fixedHeight }: {
  rows: StackRow[];
  parts: StackPart[];
  selected: string;
  onPick?: (key: string) => void;
  onOpen?: (key: string, opener: HTMLElement) => void;
  openLabel?: (row: StackRow) => string;
  extra?: (row: StackRow) => ReactNode;
  hint?: ReactNode;
  format: (value: number) => string;
  label: string;
  /** Jednostka osi narzucona (domyślnie z największej wartości). */
  unit?: PlnScale["unit"];
  /** Wysokość rysunku (px), gdy wykres ma wypełnić miejsce obok wyższego sąsiada; domyślnie z szerokości. */
  height?: number;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const { ref: sizeRef, width: measured } = useElementWidth();
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const compact = useCompactPhone();
  const notes = rows.some((r) => r.note);
  const width = measured || 480, narrow = width < 420;
  const height = fixedHeight || (compact ? 190 : narrow ? 250 : 300), left = narrow ? 50 : 58, right = 8, top = notes ? 48 : 24, bottom = 30;
  const max = Math.max(...rows.map((r) => r.total ?? 0), 1);
  const ticks = niceTicks(0, max * 1.04, compact ? 4 : 8);
  const hi = Math.max(ticks.at(-1) ?? max, max);
  // Oś kwot: przy podziałce same liczby, jednostka nad osią (DESIGN.md 3.1).
  // Liczby nad słupkami nie mają jednostki, więc oś ma tę samą.
  const totals = plnScale(rows.map((r) => r.total ?? 0));
  const axis = plnAxis(ticks, unit ?? (compact ? totals.unit : undefined));
  const step = (width - left - right) / Math.max(rows.length, 1);
  const bar = Math.min(56, step * 0.5);
  const x = (i: number) => left + step * (i + 0.5);
  const y = (v: number) => top + ((hi - v) / hi) * (height - top - bottom);
  // Legenda tylko z częściami, które mają kwotę w którymkolwiek roku.
  const used = parts.map((p, i) => ({ ...p, i })).filter(({ i }) => rows.some((r) => (r.values[i] ?? 0) > 0));
  const active = rows.find((r) => r.key === hover?.key);
  const before = active ? rows[rows.indexOf(active) - 1] : undefined;
  return <div ref={(node) => { wrapRef.current = node; sizeRef(node); }} className={lines.wrap}>
    {used.length > 1 ? <ul className={lines.legend} aria-hidden>
      {used.map((p) => <li key={p.key}><i className={styles.swatch} style={{ background: p.color }} />{p.label}</li>)}
    </ul> : null}
    <div className={lines.plot} style={{ height }}>
      <svg className={lines.svg} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
        {rows.map((r, i) => r.key === selected
          ? <rect key={r.key} x={x(i) - step / 2 + 4} y={top - (notes ? 44 : 20)} width={step - 8} height={height - bottom - top + (notes ? 44 : 20)} className={lines.band} /> : null)}
        {ticks.map((t) => <g key={t}>
          <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} className={lines.grid} />
          <text x={left - 8} y={y(t) + 4} className={lines.tick}>{axis.format(t)}</text>
        </g>)}
        <text x={left - 8} y={Math.min(top - 8, y(hi) - 14)} className={lines.tick}>{axis.unit}</text>
        {compact && !notes ? rows.map((r, i) => r.total === null || (step < 26 && !showYearLabel(i, rows.length, rows.findIndex((row) => row.key === selected), step)) ? null
          : <text key={r.key} x={x(i)} y={y(r.total) - 5} className={`${lines.tick} ${styles.total}`}>{totals.format(r.total)}</text>) : null}
        {rows.map((r, i) => {
          let acc = 0;
          return <g key={r.key} opacity={r.key === selected ? 1 : 0.55}>
            {used.map((p) => {
              const v = r.values[p.i] ?? 0;
              if (v <= 0) return null;
              const from = acc;
              acc += v;
              return <rect key={p.key} x={x(i) - bar / 2} width={bar} y={y(acc)} height={Math.max(0.5, y(from) - y(acc))} fill={p.color} />;
            })}
          </g>;
        })}
      </svg>
      <div className={lines.years} role="list" aria-label={label} style={{ left, right }}>
        {rows.map((row) => {
          const on = row.key === selected;
          const open = onOpen && row.total !== null;
          return <div key={row.key} role="listitem" className={`${lines.year} ${on ? lines.on : ""}`} {...(open && phone ? {} : bind(row.key))} tabIndex={open ? -1 : 0}
            aria-label={`${row.key}: ${row.total === null ? "brak" : format(row.total)}`}>
            {row.note ? <div className={`${lines.result} ${narrow ? styles.compact : ""}`}><b>{narrow ? row.note.replace(/ zł$/, "") : row.note}</b>{narrow ? null : <small>{row.sub}</small>}</div> : null}
            {open ? <button type="button" className={styles.open}
              style={{ top: y(row.total!) - 4, bottom }}
              aria-label={openLabel?.(row) ?? `${row.key}: szczegóły`}
              onClick={(event) => { event.stopPropagation(); close(); onOpen(row.key, event.currentTarget); }} /> : null}
            {!showYearLabel(rows.indexOf(row), rows.length, rows.findIndex((r) => r.key === selected), step) ? null : onPick && !on
              ? <button type="button" className={lines.yearLabel} onClick={(event) => { event.stopPropagation(); onPick(row.key); }}>{row.key}</button>
              : <span className={lines.yearLabel}>{row.key}</span>}
          </div>;
        })}
      </div>
    </div>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar" onClose={close}>
      <TooltipHead title={`${active.key} r.`} context={active.total === null ? undefined
        : `razem ${format(active.total)}${before?.total ? ` (${signedPercent((active.total - before.total) / before.total)} r/r)` : ""}`} />
      <TooltipLines lines={[
        ...(used.length > 1 ? used.map((p) => ({ p, v: active.values[p.i] })).filter(({ v }) => v !== null).sort((a, b) => (b.v ?? 0) - (a.v ?? 0))
          .map(({ p, v }) => <>{p.label}: <b>{format(v!)}</b></>) : []),
        ...(active.sub && (narrow || !active.note) ? [<>{active.sub}</>] : []),
      ]} />
      {extra?.(active)}
      {hint && onOpen ? <TooltipNote>{hint}</TooltipNote> : null}
    </ChartTooltip> : null}
  </div>;
}
