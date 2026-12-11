"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import styles from "./FinanceReport.module.css";

/** Dymek wykresu HTML: najechanie, fokus, dotknięcie (arkusz na telefonie). */
function useHoverTip() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ key: string; anchor: Box } | null>(null);
  const bind = (key: string) => ({
    tabIndex: 0,
    onMouseEnter: (event: React.MouseEvent<HTMLElement>) => setHover({ key, anchor: elementBox(event.currentTarget) }),
    onMouseLeave: () => setHover(null),
    onFocus: (event: React.FocusEvent<HTMLElement>) => setHover({ key, anchor: elementBox(event.currentTarget) }),
    onBlur: () => setHover(null),
    onClick: (event: React.MouseEvent<HTMLElement>) => setHover({ key, anchor: elementBox(event.currentTarget) }),
  });
  return { wrapRef, hover, close: () => setHover(null), bind };
}

/** Wiersz wykresu: etykieta, pasek (udział w największej wartości), poprzednia wartość jako cienki pasek, liczba z dopiskiem. */
export interface FinanceBarRow {
  key: string;
  label: ReactNode;
  sub?: ReactNode;
  /** Długość paska, 0–1. */
  value: number;
  /** Rok poprzedni (cienki pasek pod spodem), 0–1. */
  previous?: number | null;
  color: string;
  valueText: ReactNode;
  valueSub?: ReactNode;
  tooltip: { title: ReactNode; context?: ReactNode; lines: ReactNode[] };
}

/** Wiersze z paskami (np. odsetek strat w poziomach sieci, szpitale w przedziałach płynności). */
export function FinanceBarRows({ rows, label }: { rows: FinanceBarRow[]; label: string }) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const active = rows.find((row) => row.key === hover?.key);
  return <div ref={wrapRef} className={styles.rows} role="list" aria-label={label}>
    {rows.map((row) => <div key={row.key} role="listitem" className={styles.row} {...bind(row.key)}>
      <div className={styles.rowLabel}>{row.label}{row.sub ? <small>{row.sub}</small> : null}</div>
      <div className={styles.rowBar} aria-hidden>
        {row.previous != null ? <i className={styles.rowPrev} style={{ width: `${row.previous * 100}%` }} /> : null}
        <i className={styles.rowCur} style={{ width: `${Math.max(0, row.value) * 100}%`, background: row.color }} />
      </div>
      <div className={styles.rowValue}>{row.valueText}{row.valueSub ? <small>{row.valueSub}</small> : null}</div>
    </div>)}
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar-horizontal" onClose={close} sheetTitle="Szczegóły">
      <TooltipHead title={active.tooltip.title} context={active.tooltip.context} />
      <TooltipLines lines={active.tooltip.lines} />
    </ChartTooltip> : null}
  </div>;
}

/** Część słupka 100% struktury kosztów. */
export interface FinanceStackPart { key: string; label: string; value: number; color: string }

/** Struktura w wierszach: słupek 100% z częściami; dymek części z udziałem i kwotą. */
export function FinanceStackRows({ rows, format, label }: {
  rows: { key: string; label: ReactNode; sub?: ReactNode; parts: FinanceStackPart[] }[];
  format: (value: number) => string;
  label: string;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const share = (value: number, parts: FinanceStackPart[]) => value / (parts.reduce((a, p) => a + p.value, 0) || 1);
  const [rowKey, partKey] = hover?.key.split("|") ?? [];
  const row = rows.find((r) => r.key === rowKey);
  const part = row?.parts.find((p) => p.key === partKey);
  return <div ref={wrapRef} className={styles.rows} role="list" aria-label={label}>
    {rows.map((r) => {
      const total = r.parts.reduce((a, p) => a + p.value, 0);
      return <div key={r.key} role="listitem" className={styles.stackRow}>
        <div className={styles.rowLabel}>{r.label}{r.sub ? <small>{r.sub}</small> : null}</div>
        {total ? <div className={styles.stack}>
          {r.parts.map((p) => p.value > 0 ? <span key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }}
            aria-label={`${p.label}: ${Math.round(share(p.value, r.parts) * 100)}%`} {...bind(`${r.key}|${p.key}`)} /> : null)}
        </div> : <span className={styles.muted}>brak podziału kosztów</span>}
      </div>;
    })}
    {hover && row && part ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar-horizontal" onClose={close} sheetTitle={part.label}>
      <TooltipHead title={part.label} context={row.label} />
      <TooltipLines lines={[<>Udział w kosztach: <b>{percent(share(part.value, row.parts))}</b></>, <>Kwota: <b>{format(part.value)}</b></>]} />
    </ChartTooltip> : null}
  </div>;
}

/** Legenda: kolor + nazwa (w kolejności części). */
export function FinanceLegend({ items }: { items: { label: string; color: string; ring?: boolean; size?: number }[] }) {
  return <ul className={styles.legend} aria-label="Legenda">
    {items.map((item) => <li key={item.label}><i aria-hidden style={{ background: item.color, width: item.size, height: item.size, borderRadius: item.size ? "50%" : undefined }}
      className={item.ring ? styles.legendRing : undefined} />{item.label}</li>)}
  </ul>;
}

/**
 * Słupki lat z wartościami ujemnymi i dodatnimi (np. wynik netto razem): podstawa na zerze (DESIGN.md 6.4, p. 6),
 * wybrany rok w kolorze danych, pozostałe jaśniej; pod rokiem liczba szpitali.
 */
export function FinanceYearBars({ items, selected, format, label }: {
  items: { year: string; value: number; note: string }[];
  selected: string;
  format: (value: number) => string;
  label: string;
}) {
  const width = 700, top = 24, bottom = 40, height = 220;
  const values = items.map((i) => i.value);
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  // Zapas pod ujemnym słupkiem na jego liczbę (nie wchodzi na podpis roku) i nad dodatnim.
  const min = lo < 0 ? lo - span * 0.22 : 0, max = hi + span * 0.14;
  const y = (v: number) => top + ((max - v) / (max - min)) * (height - top - bottom);
  const step = width / Math.max(items.length, 1), barWidth = Math.min(46, step * 0.5);
  return <svg className={styles.chart} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label}: ${items.map((i) => `${i.year} — ${format(i.value)}`).join(", ")}`}>
    {items.map((item, i) => {
      const x = i * step + (step - barWidth) / 2, y1 = y(Math.max(0, item.value)), y2 = y(Math.min(0, item.value));
      const on = item.year === selected;
      return <g key={item.year}>
        <rect x={x} y={y1} width={barWidth} height={Math.max(2, y2 - y1)} rx="3" className={on ? styles.barOn : styles.bar} />
        <text x={x + barWidth / 2} y={item.value < 0 ? y2 + 15 : y1 - 7} className={`${styles.barValue} ${item.value < 0 ? styles.negative : ""}`}>{format(item.value)}</text>
        <text x={x + barWidth / 2} y={height - bottom + 18} className={`${styles.tick} ${on ? styles.tickOn : ""}`}>{item.year}</text>
        <text x={x + barWidth / 2} y={height - 6} className={styles.tick}>{item.note}</text>
      </g>;
    })}
    <line x1="0" x2={width} y1={y(0)} y2={y(0)} className={styles.baseline} />
  </svg>;
}

export const percent = (value: number | null, digits = 0) => value === null || !Number.isFinite(value) ? "—"
  : `${(value * 100).toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace("-", "−")}%`;
export const signedPercent = (value: number | null, digits = 1) => value === null ? "—" : `${value > 0 ? "+" : ""}${percent(value, digits)}`;
export const ratio = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
