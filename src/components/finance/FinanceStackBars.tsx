"use client";

import type { ReactNode } from "react";
import { ChartTooltip, TooltipHead, TooltipLines, TooltipNote } from "@/components/ChartTooltip";
import { plnAxis } from "@/lib/formatters";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { niceTicks } from "@/lib/ridge";
import { useElementWidth } from "@/lib/useElementWidth";
import { useHoverTip, percent, signedPercent } from "./FinanceCharts";
import report from "./FinanceReport.module.css";
import lines from "./FinanceYearLines.module.css";
import styles from "./FinanceStackBars.module.css";

/** Podziałka osi: jednostka nad osią i liczba przy podziałce. */
export interface AxisScale { unit: string; format: (value: number) => string }

/** Oś liczb całkowitych (np. liczba kontroli): podziałka bez jednostki. */
export const countAxis = (): AxisScale => ({ unit: "", format: (value) => Math.round(value).toLocaleString("pl-PL") });

/** Część słupka: pozycja z kwotą (`null` = brak pozycji w sprawozdaniu). */
export interface StackPart { key: string; label: string; color: string }

/** Rok: kwoty części (kolejność jak `parts`), suma i opcjonalnie liczba nad słupkiem z dopiskiem. */
export interface StackRow { key: string; values: (number | null)[]; total: number | null; note?: string; sub?: string }

/**
 * Kwoty w latach jako słupki, także skumulowane z kilku części (legenda tylko przy więcej niż jednej części). Oś od zera,
 * siatka pozioma, przy podziałce same liczby, jednostka nad osią (`plnAxis`). Nad słupkiem suma i dopisek, gdy wiersze
 * mają `note`; bez niego liczby są tylko w dymku. Rok wybrany w pełnym kolorze na pasie tła, pozostałe lata
 * półprzezroczyste; podpis innego roku to przycisk, który go wybiera. Wąski kontener: sama suma bez „zł” (dopisek w dymku).
 * Dymek roku: suma ze zmianą r/r, części od największej, dopisek, `extra` (np. podział na tytuły) i `hint`.
 * `onOpen`: słupek jest przyciskiem, który otwiera szczegóły roku (np. okno z podziałem). Na telefonie taki słupek nie
 * otwiera arkusza dymka (arkusz przejąłby dotknięcie), tylko od razu okno: okno ma wszystkie liczby dymka.
 * `axis`: podziałka osi (domyślnie kwoty, `plnAxis`); liczby (np. kontrole) — `countAxis` z tego pliku.
 * `onFocus`: pozycje legendy są przyciskami. Kliknięcie skupia wykres na jednej części: słupki tylko tej części od zera,
 * oś liczona z jej wartości, pozostałe pozycje legendy przygaszone; dymek podaje wartość części i jej udział w roku.
 * Drugie kliknięcie tej samej pozycji wraca do wszystkich części. Liczby nad słupkami (`note`) podaje strona dla wybranej części.
 */
export function FinanceStackBars({ rows, parts, selected, onPick, onOpen, openLabel, extra, hint, format, label, axis: axisOf = plnAxis, focus = null, onFocus }: {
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
  axis?: (ticks: readonly number[]) => AxisScale;
  focus?: string | null;
  onFocus?: (key: string | null) => void;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const { ref: sizeRef, width: measured } = useElementWidth();
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const notes = rows.some((r) => r.note);
  const width = measured || 480, narrow = width < 420;
  const height = narrow ? 250 : 300, left = narrow ? 50 : 58, right = 8, top = notes ? 48 : 24, bottom = 30;
  // Legenda tylko z częściami, które mają kwotę w którymkolwiek roku; przy skupieniu rysujemy jedną część.
  const used = parts.map((p, i) => ({ ...p, i })).filter(({ i }) => rows.some((r) => (r.values[i] ?? 0) > 0));
  const focused = used.find((p) => p.key === focus) ?? null;
  const drawn = focused ? [focused] : used;
  const barValue = (r: StackRow) => focused ? r.values[focused.i] ?? 0 : r.total ?? 0;
  const max = Math.max(...rows.map(barValue), 1);
  const ticks = niceTicks(0, max * 1.04, 8);
  const hi = Math.max(ticks.at(-1) ?? max, max);
  // Oś kwot: przy podziałce same liczby, jednostka nad osią (DESIGN.md 3.1).
  const axis = axisOf(ticks);
  const step = (width - left - right) / Math.max(rows.length, 1);
  const bar = Math.min(56, step * 0.5);
  const x = (i: number) => left + step * (i + 0.5);
  const y = (v: number) => top + ((hi - v) / hi) * (height - top - bottom);
  const active = rows.find((r) => r.key === hover?.key);
  const before = active ? rows[rows.indexOf(active) - 1] : undefined;
  return <div ref={(node) => { wrapRef.current = node; sizeRef(node); }} className={lines.wrap}>
    {used.length > 1 ? onFocus
      ? <ul className={lines.legend} aria-label="Legenda: kliknij, żeby pokazać jedną część">
        {used.map((p) => <li key={p.key} className={focused && focused.key !== p.key ? report.legendDim : undefined}>
          <button type="button" className={report.legendButton} aria-pressed={focused?.key === p.key} onClick={() => onFocus(focused?.key === p.key ? null : p.key)}>
            <i className={styles.swatch} style={{ background: p.color }} />{p.label}
          </button>
        </li>)}
      </ul>
      : <ul className={lines.legend} aria-hidden>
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
        {rows.map((r, i) => {
          let acc = 0;
          return <g key={r.key} opacity={r.key === selected ? 1 : 0.55}>
            {drawn.map((p) => {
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
            aria-label={`${row.key}: ${row.total === null ? "brak" : focused ? `${focused.label} ${format(row.values[focused.i] ?? 0)}` : format(row.total)}`}>
            {row.note ? <div className={`${lines.result} ${narrow ? styles.compact : ""}`}><b>{narrow ? row.note.replace(/ zł$/, "") : row.note}</b>{narrow ? null : <small>{row.sub}</small>}</div> : null}
            {open ? <button type="button" className={styles.open}
              style={{ top: y(barValue(row)) - 4, bottom }}
              aria-label={openLabel?.(row) ?? `${row.key}: szczegóły`}
              onClick={(event) => { event.stopPropagation(); close(); onOpen(row.key, event.currentTarget); }} /> : null}
            {onPick && !on
              ? <button type="button" className={lines.yearLabel} onClick={(event) => { event.stopPropagation(); onPick(row.key); }}>{row.key}</button>
              : <span className={lines.yearLabel}>{row.key}</span>}
          </div>;
        })}
      </div>
    </div>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar" onClose={close}>
      {focused ? <TooltipHead title={`${active.key} r.: ${focused.label}`} context={focusContext(active, before, focused.i, format)} />
        : <TooltipHead title={`${active.key} r.`} context={active.total === null ? undefined
          : `razem ${format(active.total)}${before?.total ? ` (${signedPercent((active.total - before.total) / before.total)} r/r)` : ""}`} />}
      <TooltipLines lines={[
        ...(focused && active.total ? [<>Udział w roku: <b>{percent((active.values[focused.i] ?? 0) / active.total)}</b> z {format(active.total)}</>] : []),
        ...(used.length > 1 && !focused ? used.map((p) => ({ p, v: active.values[p.i] })).filter(({ v }) => v !== null).sort((a, b) => (b.v ?? 0) - (a.v ?? 0))
          .map(({ p, v }) => <>{p.label}: <b>{format(v!)}</b></>) : []),
        ...(active.sub && (narrow || !active.note) ? [<>{active.sub}</>] : []),
      ]} />
      {extra?.(active)}
      {hint && onOpen ? <TooltipNote>{hint}</TooltipNote> : null}
    </ChartTooltip> : null}
  </div>;
}

/** Kontekst dymku przy skupieniu na jednej części: wartość części i zmiana r/r tej części. */
function focusContext(row: StackRow, before: StackRow | undefined, i: number, format: (value: number) => string) {
  const value = row.values[i] ?? 0, previous = before?.values[i] ?? 0;
  return `${format(value)}${previous ? ` (${signedPercent((value - previous) / previous)} r/r)` : ""}`;
}
