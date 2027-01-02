"use client";

import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { useCompactPhone } from "@/components/CompactPhone";
import { CHART_COLORS } from "@/lib/chartPalette";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import type { WaterfallStep } from "@/lib/financeReport";
import { useHoverTip, changePercent } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

const REST_NOTE = "Różnica między kosztami operacyjnymi razem a sumą kosztów według rodzaju (np. zmiana stanu produktów).";

/**
 * Wykres wodospadowy w wierszach: każda pozycja (np. rodzaj kosztów) dokłada swój przyrost do sumy od zera; ostatni wiersz
 * to suma (pełny pasek od zera). Spadek idzie w lewo, jaśniejszym błękitem. Największy krok granatem (jedno wyróżnienie).
 * HTML, więc etykiety łamią się na telefonie.
 */
export function FinanceWaterfall({ steps, shortLabels, shortTotal, tone = "growth", total, details = {}, format, label, totalLabel, restNote = REST_NOTE, totalVerb = "Przyrost razem", onOpen }: {
  steps: WaterfallStep[];
  /** Zwarty układ telefonu: krótkie nazwy pozycji i sumy (pełna nazwa w arkuszu dymka). */
  shortLabels?: Record<string, string>;
  shortTotal?: string;
  /** „growth”: przyrost w błękitach; „result”: wynik — plus błękitem, minus kolorem straty (DESIGN.md 2.2);
   * „money”: pieniądze szpitala (np. umowy) — jak „growth”, ale spadek kolorem straty. */
  tone?: "growth" | "result" | "money";
  total: number;
  /** Do dymka: wartości w obu latach i zmiana procentowa pozycji. */
  details?: Record<string, { before: number; now: number; change: number | null }>;
  /** Dymek kroku „rest” (reszta do sumy). */
  restNote?: string;
  /** Dymek wiersza sumy: „Przyrost razem” albo np. „Wynik netto”. */
  totalVerb?: string;
  format: (value: number) => string;
  label: string;
  totalLabel: string;
  /** Wiersz pozycji (bez „rest” i sumy) jest przyciskiem, który otwiera jej szczegóły; na telefonie bez arkusza dymka. */
  onOpen?: (key: string, opener: HTMLElement) => void;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const compact = useCompactPhone();
  const result = tone === "result";
  const minusIsLoss = result || tone === "money";
  const stepColor = (s: WaterfallStep) => result ? (s.delta < 0 ? CHART_COLORS.signal : CHART_COLORS.data)
    : s.delta < 0 ? (minusIsLoss ? CHART_COLORS.signal : CHART_COLORS.dataSoft) : s === top ? CHART_COLORS.dataStrong : CHART_COLORS.data;
  const totalColor = minusIsLoss && total < 0 ? CHART_COLORS.signal : result ? CHART_COLORS.dataStrong : CHART_COLORS.dataMid;
  const ends = [0, total, ...steps.flatMap((s) => [s.from, s.to])];
  const lo = Math.min(...ends), hi = Math.max(...ends);
  const pos = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  const top = steps.reduce((a, s) => (s.delta > a.delta ? s : a), steps[0]);
  const signed = (v: number) => `${v > 0 ? "+" : ""}${format(v)}`;
  const row = (key: string, text: string, from: number, to: number, color: string, value: string, sub?: string) => {
    const open = onOpen && key !== "rest" && key !== "total";
    return <div key={key} role="listitem" className={`${styles.row} ${open ? styles.rowOpenable : ""}`} {...(open && phone ? {} : bind(key))} tabIndex={open ? -1 : 0}>
      <div className={styles.rowLabel}>{text}</div>
      <div className={styles.rowBar} aria-hidden>
        <i className={styles.waterfallBar} style={{ left: `${pos(Math.min(from, to))}%`, width: `${Math.max(0.4, Math.abs(pos(to) - pos(from)))}%`, background: color }} />
        <i className={styles.waterfallZero} style={{ left: `${pos(0)}%` }} />
      </div>
      <div className={`${styles.rowValue} ${minusIsLoss && to < from ? styles.minus : ""}`}>{value}{sub ? <small>{sub}</small> : null}</div>
      {open ? <button type="button" className={styles.rowOpen} aria-label={`${text}: szczegóły`}
        onClick={(event) => { event.stopPropagation(); close(); onOpen(key, event.currentTarget); }} /> : null}
    </div>;
  };
  const active = steps.find((s) => s.key === hover?.key);
  const detail = active ? details[active.key] : null;
  return <div ref={wrapRef} className={styles.rows}>
    <div role="list" aria-label={label}>
      {steps.map((s) => row(s.key, (compact && shortLabels?.[s.key]) || s.label, s.from, s.to, stepColor(s),
        signed(s.delta), details[s.key]?.change != null ? `${changePercent(details[s.key].change)} r/r` : undefined))}
      <div className={styles.waterfallTotal}>{row("total", (compact && shortTotal) || totalLabel, 0, total, totalColor, signed(total))}</div>
    </div>
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar-horizontal" onClose={close}>
      {active ? <>
        <TooltipHead title={active.label} context={signed(active.delta)} />
        <TooltipLines lines={detail ? [<>Wcześniej: {format(detail.before)}</>, <>Teraz: {format(detail.now)}</>, <>Zmiana: <b>{changePercent(detail.change)}</b></>]
          : active.key === "rest" ? [restNote] : [<>Po tym kroku: <b>{signed(active.to)}</b></>]} />
      </> : <>
        <TooltipHead title={totalLabel} />
        <TooltipLines lines={[<>{totalVerb}: <b>{signed(total)}</b></>]} />
      </>}
    </ChartTooltip> : null}
  </div>;
}
