"use client";

import type { ReactNode } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { useHoverTip, percent } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

export interface DumbbellRow {
  key: string;
  label: ReactNode;
  sub?: ReactNode;
  /** Wartość bieżąca, 0–1 (np. odsetek). */
  value: number;
  /** Wartość poprzednia, 0–1; brak = sama kropka bieżąca. */
  previous: number | null;
  tooltip: { title: ReactNode; context?: ReactNode; lines: ReactNode[] };
}

/** Zakres osi: od 10 punktów procentowych pod najniższą wartością do 10 nad najwyższą, zaokrąglony do 10%. */
export function dumbbellDomain(values: number[]): [number, number] {
  const lo = Math.max(0, Math.floor((Math.min(...values) - 0.05) * 10) / 10);
  const hi = Math.min(1, Math.ceil((Math.max(...values) + 0.05) * 10) / 10);
  return hi > lo ? [lo, hi] : [0, 1];
}

/**
 * Wykres hantlowy (wiersze): pusta kropka = rok poprzedni, pełna = rok bieżący, łącznik = zmiana. Oś to położenie, nie
 * długość, więc nie musi zaczynać się od zera (DESIGN.md 6.4 dotyczy słupków). Kolor danych jeden; kierunek zmiany
 * pokazuje położenie kropek i liczba po prawej. HTML, więc wiersz łamie się na telefonie jak pozostałe wiersze raportu.
 */
export function FinanceDumbbell({ rows, label, previousLabel, currentLabel }: { rows: DumbbellRow[]; label: string; previousLabel: string; currentLabel: string }) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const [lo, hi] = dumbbellDomain(rows.flatMap((r) => r.previous === null ? [r.value] : [r.value, r.previous]));
  const pos = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += 0.1) ticks.push(Math.round(v * 10) / 10);
  const active = rows.find((r) => r.key === hover?.key);
  return <div ref={wrapRef} className={styles.rows}>
    <div className={styles.dumbbellAxis} aria-hidden>
      <span />
      <div className={styles.dumbbellTicks}>{ticks.map((t) => <span key={t} style={{ left: pos(t) }}>{percent(t)}</span>)}</div>
      <span />
    </div>
    <div role="list" aria-label={label}>
      {rows.map((row) => {
        const a = row.previous ?? row.value, b = row.value;
        return <div key={row.key} role="listitem" className={styles.row} {...bind(row.key)}>
          <div className={styles.rowLabel}>{row.label}{row.sub ? <small>{row.sub}</small> : null}</div>
          <div className={styles.dumbbellTrack} aria-hidden>
            {ticks.map((t) => <i key={t} className={styles.dumbbellGrid} style={{ left: pos(t) }} />)}
            <i className={styles.dumbbellLink} style={{ left: pos(Math.min(a, b)), width: `calc(${pos(Math.max(a, b))} - ${pos(Math.min(a, b))})` }} />
            {row.previous !== null ? <i className={styles.dumbbellPrev} style={{ left: pos(row.previous) }} /> : null}
            <i className={styles.dumbbellNow} style={{ left: pos(row.value) }} />
          </div>
          <div className={styles.rowValue}>{percent(row.value)}{row.previous !== null ? <small>{previousLabel}: {percent(row.previous)}</small> : null}</div>
        </div>;
      })}
    </div>
    <ul className={styles.legend} aria-hidden>
      <li><i className={styles.dumbbellPrevKey} />{previousLabel}</li>
      <li><i className={styles.dumbbellNowKey} />{currentLabel}</li>
    </ul>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar-horizontal" onClose={close}>
      <TooltipHead title={active.tooltip.title} context={active.tooltip.context} />
      <TooltipLines lines={active.tooltip.lines} />
    </ChartTooltip> : null}
  </div>;
}
