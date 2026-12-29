"use client";

import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { CHART_COLORS } from "@/lib/chartPalette";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { useHoverTip, signedPercent } from "./FinanceCharts";
import report from "./FinanceReport.module.css";
import styles from "./FinanceYearRows.module.css";

/** Pozycja: kwoty w kolejnych latach (kolejność jak `years`, `null` = brak pozycji w sprawozdaniu). */
export interface YearRowsItem {
  key: string;
  label: string;
  values: (number | null)[];
  /** Szary dopisek w dymku (np. liczba szpitali). */
  context?: string;
  /** Dopisek roku w dymku (np. „12 z 40”), indeks jak `values`. */
  detail?: (string | null)[];
  /** Próbka koloru przy nazwie, gdy pozycja ma kolor na sąsiednim wykresie. */
  color?: string;
}

/**
 * Pozycje w latach jako małe wykresy w wierszach: wiersz = pozycja (np. tytuł zobowiązań), w nim słupek na każdy rok.
 * Jedna skala dla wszystkich wierszy, więc wiersze da się porównać. Słupki stoją obok siebie, nie na sobie: każdą
 * pozycję czyta się od wspólnej linii zera. Rok wybrany granatem, pozostałe jaśniej. Po prawej kwota roku i zmiana
 * od roku poprzedniego. Lata podpisane raz, nad pierwszym wierszem. Dymek wiersza: kwoty wszystkich lat.
 * `change`: zapis zmiany od roku poprzedniego (domyślnie różnica w `format` pod liczbą i zmiana procentowa r/r w dymku;
 * dla odsetków — różnica w punktach procentowych).
 */
export function FinanceYearRows({ items, years, selected, format, change, label, onOpen }: {
  items: YearRowsItem[];
  years: string[];
  selected: string;
  format: (value: number) => string;
  change?: (now: number, prev: number) => string;
  label: string;
  /** Wiersz jest przyciskiem, który otwiera szczegóły pozycji; na telefonie bez arkusza dymka. */
  onOpen?: (key: string, opener: HTMLElement) => void;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const shown = items.filter((item) => item.values.some((v) => (v ?? 0) > 0));
  const max = Math.max(1, ...shown.flatMap((item) => item.values.map((v) => v ?? 0)));
  const at = years.indexOf(selected);
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${format(Math.abs(v))}`;
  const active = shown.find((item) => item.key === hover?.key);
  return <div ref={wrapRef} className={report.rows}>
    <div className={`${report.row} ${styles.head}`} aria-hidden>
      <div className={report.rowLabel} />
      <div className={`${report.rowBar} ${styles.years}`}>{years.map((y) => <span key={y} className={y === selected ? styles.on : undefined}>{y}</span>)}</div>
      <div className={report.rowValue}><small>{selected}</small></div>
    </div>
    <div role="list" aria-label={label}>
      {shown.map((item) => {
        const now = item.values[at] ?? null, prev = at > 0 ? item.values[at - 1] ?? null : null;
        return <div key={item.key} role="listitem" className={`${report.row} ${onOpen ? report.rowOpenable : ""}`} {...(onOpen && phone ? {} : bind(item.key))} tabIndex={onOpen ? -1 : 0}
          aria-label={`${item.label}: ${years.map((y, i) => `${y} ${item.values[i] === null ? "brak" : format(item.values[i]!)}`).join(", ")}`}>
          <div className={report.rowLabel}>{item.color ? <i className={styles.swatch} style={{ background: item.color }} aria-hidden /> : null}{item.label}</div>
          <div className={`${report.rowBar} ${styles.years}`} aria-hidden>
            {item.values.map((v, i) => <span key={years[i]}>
              <i style={{ height: `${Math.max(v ? 4 : 0, ((v ?? 0) / max) * 100)}%`, background: i === at ? CHART_COLORS.dataStrong : CHART_COLORS.dataSoft }} />
            </span>)}
          </div>
          <div className={report.rowValue}>
            {now === null ? "—" : format(now)}
            {now !== null && prev !== null ? <small>{change ? change(now, prev) : signed(now - prev)}</small> : null}
          </div>
          {onOpen ? <button type="button" className={report.rowOpen} aria-label={`${item.label}: szczegóły`}
            onClick={(event) => { event.stopPropagation(); close(); onOpen(item.key, event.currentTarget); }} /> : null}
        </div>;
      })}
    </div>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar-horizontal" onClose={close}>
      <TooltipHead title={active.label} context={active.context} />
      <TooltipLines lines={years.map((y, i) => {
        const v = active.values[i], p = i > 0 ? active.values[i - 1] : null;
        const delta = v === null || p === null || p === undefined ? "" : change ? ` (${change(v, p)} r/r)` : p ? ` (${signedPercent((v - p) / p)} r/r)` : "";
        const detail = active.detail?.[i];
        return <>{y}: <b>{v === null ? "—" : format(v)}</b>{detail ? ` · ${detail}` : ""}{delta}</>;
      })} />
    </ChartTooltip> : null}
  </div>;
}
