"use client";

import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { useHoverTip, percent, signedPercent } from "./FinanceCharts";
import styles from "./FinanceYearBars.module.css";

/** Rok wykresu: przychody (ze sprzedaży i pozostałe) i koszty (operacyjne i pozostałe) w złotych, wynik netto i marża. */
export interface FinanceYearBarsRow {
  key: string;
  sales: number;
  otherRevenue: number;
  operatingCosts: number;
  otherCosts: number;
  net: number | null;
  margin: number | null;
}

/** Części słupków: kolejność od podstawy w górę; klasa koloru w CSS. */
const REVENUE_PARTS = [
  { key: "sales", label: "Przychody ze sprzedaży", className: styles.sales },
  { key: "otherRevenue", label: "Pozostałe przychody (operacyjne i finansowe)", className: styles.otherRevenue },
] as const;
const COST_PARTS = [
  { key: "operatingCosts", label: "Koszty operacyjne", className: styles.operatingCosts },
  { key: "otherCosts", label: "Pozostałe koszty (operacyjne i finansowe)", className: styles.otherCosts },
] as const;

/**
 * Przychody i koszty w latach: para słupków na rok (przychody — błękit, koszty — szarość), części słupka od podstawy:
 * główna pozycja ciemniej, pozostałe jaśniej. Nad parą wynik netto (strata kolorem odchylenia) i marża; kwoty nad słupkami.
 * Rok wybrany w pełnych kolorach, pozostałe przygaszone; kliknięcie roku go wybiera. Dymek: kwoty roku i zmiana r/r.
 * HTML, oś od zera (DESIGN.md 6.4); bez siatki — każdy słupek ma swoją kwotę.
 */
export function FinanceYearBars({ rows, selected, onPick, format, label }: {
  rows: FinanceYearBarsRow[];
  selected: string;
  onPick?: (key: string) => void;
  format: (value: number) => string;
  label: string;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const revenue = (r: FinanceYearBarsRow) => Math.max(0, r.sales) + Math.max(0, r.otherRevenue);
  const costs = (r: FinanceYearBarsRow) => Math.max(0, r.operatingCosts) + Math.max(0, r.otherCosts);
  const scale = Math.max(1, ...rows.flatMap((r) => [revenue(r), costs(r)]));
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${format(Math.abs(v))}`;
  const bar = (row: FinanceYearBarsRow, parts: typeof REVENUE_PARTS | typeof COST_PARTS, total: number, name: string) =>
    <div className={styles.bar} style={{ height: `${(total / scale) * 100}%` }} aria-label={`${name}: ${format(total)}`}>
      <span className={styles.amount}>{format(total)}</span>
      {parts.map((p) => {
        const value = Math.max(0, row[p.key]);
        return value > 0 ? <i key={p.key} className={p.className} style={{ height: `${(value / (total || 1)) * 100}%` }} /> : null;
      })}
    </div>;
  const active = rows.find((r) => r.key === hover?.key);
  const before = active ? rows[rows.indexOf(active) - 1] : undefined;
  const change = (now: number, prev: number | undefined) => prev ? ` (${signedPercent((now - prev) / prev)} r/r)` : "";
  return <div ref={wrapRef} className={styles.wrap}>
    <ul className={styles.legend} aria-hidden>
      {[...REVENUE_PARTS, ...COST_PARTS].map((p) => <li key={p.key}><i className={p.className} />{p.label}</li>)}
    </ul>
    <div className={styles.plot} role="list" aria-label={label}>
      {rows.map((row) => {
        const on = row.key === selected;
        return <div key={row.key} role="listitem" className={`${styles.year} ${on ? styles.on : ""}`} {...bind(row.key)}>
          <div className={styles.result}>
            <b className={row.net !== null && row.net < 0 ? styles.loss : undefined}>{row.net === null ? "—" : signed(row.net)}</b>
            <small>{row.net !== null && row.net < 0 ? "strata" : "zysk"} netto{row.margin !== null ? ` · ${percent(row.margin, 1)}` : ""}</small>
          </div>
          <div className={styles.bars}>
            {bar(row, REVENUE_PARTS, revenue(row), "Przychody")}
            {bar(row, COST_PARTS, costs(row), "Koszty")}
          </div>
          {onPick && !on
            ? <button type="button" className={styles.yearLabel} onClick={(event) => { event.stopPropagation(); onPick(row.key); }}>{row.key}</button>
            : <span className={styles.yearLabel}>{row.key}</span>}
        </div>;
      })}
    </div>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar" onClose={close}>
      <TooltipHead title={`${active.key} r.`} context={active.net === null ? undefined : `wynik netto ${signed(active.net)}`} />
      <TooltipLines lines={[
        <>Przychody: <b>{format(revenue(active))}</b>{change(revenue(active), before && revenue(before))}</>,
        <>w tym ze sprzedaży: {format(active.sales)}</>,
        <>Koszty: <b>{format(costs(active))}</b>{change(costs(active), before && costs(before))}</>,
        <>w tym operacyjne: {format(active.operatingCosts)}</>,
        ...(active.margin !== null ? [<>Marża netto: <b>{percent(active.margin, 1)}</b></>] : []),
      ]} />
    </ChartTooltip> : null}
  </div>;
}
