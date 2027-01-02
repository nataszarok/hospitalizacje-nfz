"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChartTooltip, TooltipHead, TooltipLines, TooltipNote } from "@/components/ChartTooltip";
import { useCompactPhone } from "@/components/CompactPhone";
import { CHART_COLORS } from "@/lib/chartPalette";
import { formatPln, plnScale } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import type { CostRevenuePace } from "@/lib/financeReport";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { useElementWidth } from "@/lib/useElementWidth";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import styles from "./FinanceReport.module.css";

/**
 * Dymek wykresu HTML: najechanie, fokus, dotknięcie (arkusz na telefonie). W zwartym układzie telefonu (`CompactPhone`)
 * tylko `click`: arkusz otwarty już przy fokusie przejmuje tłem `click` tego samego dotknięcia i od razu się zamyka.
 */
export function useHoverTip() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ key: string; anchor: Box } | null>(null);
  const tapOnly = useCompactPhone();
  const open = (key: string) => (event: React.SyntheticEvent<HTMLElement>) => setHover({ key, anchor: elementBox(event.currentTarget) });
  const bind = (key: string) => tapOnly ? { tabIndex: 0, onClick: open(key) } : {
    tabIndex: 0,
    onMouseEnter: open(key),
    onMouseLeave: () => setHover(null),
    onFocus: open(key),
    onBlur: () => setHover(null),
    onClick: open(key),
  };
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
  /** Pasek z kilku części jedna za drugą (0–1), np. ryczałt i za pobyt; zastępuje `value` i `color`. */
  parts?: { value: number; color: string }[];
  valueText: ReactNode;
  valueSub?: ReactNode;
  tooltip: { title: ReactNode; context?: ReactNode; lines: ReactNode[] };
}

/**
 * Wiersze z paskami (np. odsetek strat w poziomach sieci, szpitale w przedziałach płynności).
 * `onOpen`: wiersz jest przyciskiem, który otwiera szczegóły (np. okno z listą szpitali); `openable` wybiera wiersze
 * (domyślnie wszystkie). Jak w `FinanceStackBars`: na telefonie dotknięcie od razu otwiera okno, bez arkusza dymka.
 */
export function FinanceBarRows({ stacked = false, rows, label, onOpen, openable, openLabel, hint }: {
  rows: FinanceBarRow[];
  label: string;
  onOpen?: (key: string, opener: HTMLElement) => void;
  openable?: (row: FinanceBarRow) => boolean;
  openLabel?: (row: FinanceBarRow) => string;
  hint?: ReactNode;
  /** Dopisek wartości pod liczbą (zwarty telefon): więcej miejsca na nazwę. */
  stacked?: boolean;
}) {
  const { wrapRef, hover, close, bind } = useHoverTip();
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const active = rows.find((row) => row.key === hover?.key);
  return <div ref={wrapRef} className={`${styles.rows} ${stacked ? styles.stacked : ""}`} role="list" aria-label={label}>
    {rows.map((row) => {
      const open = onOpen && (openable?.(row) ?? true);
      return <div key={row.key} role="listitem" className={`${styles.row} ${open ? styles.rowOpenable : ""}`} {...(open && phone ? {} : bind(row.key))} tabIndex={open ? -1 : 0}>
        <div className={styles.rowLabel}>{row.label}{row.sub ? <small>{row.sub}</small> : null}</div>
        <div className={styles.rowBar} aria-hidden>
          {row.previous != null ? <i className={styles.rowPrev} style={{ width: `${row.previous * 100}%` }} /> : null}
          {row.parts ? row.parts.map((part, i) => part.value > 0 ? <i key={i} className={styles.rowCur}
            style={{ left: `${row.parts!.slice(0, i).reduce((sum, p) => sum + p.value, 0) * 100}%`, width: `${part.value * 100}%`, background: part.color }} /> : null)
            : <i className={styles.rowCur} style={{ width: `${Math.max(0, row.value) * 100}%`, background: row.color }} />}
        </div>
        <div className={styles.rowValue}>{row.valueText}{row.valueSub ? <small>{row.valueSub}</small> : null}</div>
        {open ? <button type="button" className={styles.rowOpen} aria-label={openLabel?.(row) ?? "Szczegóły"}
          onClick={(event) => { event.stopPropagation(); close(); onOpen(row.key, event.currentTarget); }} /> : null}
      </div>;
    })}
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar-horizontal" onClose={close} sheetTitle="Szczegóły">
      <TooltipHead title={active.tooltip.title} context={active.tooltip.context} />
      <TooltipLines lines={active.tooltip.lines} />
      {hint && onOpen ? <TooltipNote>{hint}</TooltipNote> : null}
    </ChartTooltip> : null}
  </div>;
}

/**
 * Legenda: kolor + nazwa (w kolejności części). Z `onSelect` pozycje są przyciskami: kliknięcie wybiera grupę
 * (wykres wyszarza pozostałe), drugie kliknięcie tej samej pozycji wraca do wszystkich; pozycje niewybrane przygaszone.
 */
export function FinanceLegend({ items, selected = null, onSelect }: {
  items: { label: string; color: string; ring?: boolean; size?: number }[];
  selected?: string | null;
  onSelect?: (label: string | null) => void;
}) {
  return <ul className={styles.legend} aria-label="Legenda">
    {items.map((item) => {
      const key = <i aria-hidden style={{ background: item.color, width: item.size, height: item.size, borderRadius: item.size ? "50%" : undefined }}
        className={item.ring ? styles.legendRing : undefined} />;
      const dim = selected !== null && selected !== item.label;
      return <li key={item.label} className={dim ? styles.legendDim : undefined}>
        {onSelect ? <button type="button" className={styles.legendButton} aria-pressed={selected === item.label}
          onClick={() => onSelect(selected === item.label ? null : item.label)}>{key}{item.label}</button> : <>{key}{item.label}</>}
      </li>;
    })}
  </ul>;
}

/**
 * Słupki lat z wartościami ujemnymi i dodatnimi (np. wynik netto razem): podstawa na zerze (DESIGN.md 6.4, p. 6),
 * wybrany rok w kolorze danych, pozostałe jaśniej; pod rokiem dopisek (np. liczba szpitali). Dopisek z kilku części
 * (tablica) idzie w osobnych liniach: dwie części w jednej linii nachodzą na sąsiedni rok w wąskim kontenerze.
 */
/** Szacowana szerokość znaku podpisu osi (px, `.tick`). */
const TICK_CHAR_WIDTH = 6.4;

/**
 * Podpis pod słupkiem w miejscu `room` (px): mieści się — jedna linia; nie mieści się — dwie. Podział po pierwszej liczbie
 * („53%” / „ze stratą”, „527” / „sprawozdań”, „z 520” / „szpitali”); bez liczby w środku — przy spacji najbliżej środka.
 */
export function fitNote(note: string, room: number): string[] {
  if (note.length * TICK_CHAR_WIDTH <= room || !note.includes(" ")) return [note];
  const words = note.split(" ");
  const digit = words.findIndex((w) => /\d/.test(w));
  const cut = digit >= 0 && digit < words.length - 1 ? digit + 1
    : words.reduce((best, _, i) => i > 0 && Math.abs(words.slice(0, i).join(" ").length - note.length / 2) < Math.abs(words.slice(0, best).join(" ").length - note.length / 2) ? i : best, 1);
  return [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
}

export function FinanceYearBars({ items, selected, format, pln = false, label }: {
  items: { year: string; value: number; note: string | string[] }[];
  selected: string;
  /** Liczba nad słupkiem (udział, liczba szpitali). Przy `pln` niepotrzebny. */
  format?: (value: number) => string;
  /** Kwoty w zł: wspólna jednostka wszystkich słupków nad wykresem, przy słupkach same liczby (DESIGN.md 3.1, p. 3). */
  pln?: boolean;
  label: string;
}) {
  const scale = pln ? plnScale(items.map((i) => i.value)) : null;
  const valueText = scale ? scale.format : (format ?? String);
  const fullText = pln ? formatPln : valueText;
  // Szerokość w pikselach kontenera: podpisy mają ten sam rozmiar na komputerze i telefonie.
  const { ref, width: measured } = useElementWidth();
  const width = measured || 700, step = width / Math.max(items.length, 1);
  // Podpis szerszy niż miejsce na słupek (telefon) łamie się na dwie linie, zamiast wchodzić na podpis sąsiada.
  const notes = items.map((i) => (Array.isArray(i.note) ? i.note : [i.note]).filter(Boolean).flatMap((n) => fitNote(n, step - 6)));
  const lines = Math.max(0, ...notes.map((n) => n.length));
  // Przy kwotach nad wykresem miejsce na jednostkę („mld zł”), żeby nie weszła na liczbę najwyższego słupka.
  const top = scale ? 40 : 24, bottom = 24 + 16 * lines, height = 204 + 16 * lines + (scale ? 16 : 0);
  const values = items.map((i) => i.value);
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  // Zapas pod ujemnym słupkiem na jego liczbę (nie wchodzi na podpis roku) i nad dodatnim.
  const min = lo < 0 ? lo - span * 0.22 : 0, max = hi + span * 0.14;
  const y = (v: number) => top + ((max - v) / (max - min)) * (height - top - bottom);
  const barWidth = Math.min(46, step * 0.5);
  return <div ref={ref}><svg className={styles.chart} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label}: ${items.map((i) => `${i.year} — ${fullText(i.value)}`).join(", ")}`}>
    {scale ? <text x={0} y={12} className={styles.tick} style={{ textAnchor: "start" }}>{scale.unit}</text> : null}
    {items.map((item, i) => {
      const x = i * step + (step - barWidth) / 2, y1 = y(Math.max(0, item.value)), y2 = y(Math.min(0, item.value));
      const on = item.year === selected;
      return <g key={item.year}>
        <rect x={x} y={y1} width={barWidth} height={Math.max(2, y2 - y1)} rx="3" className={on ? styles.barOn : styles.bar} />
        <text x={x + barWidth / 2} y={item.value < 0 ? y2 + 15 : y1 - 7} className={`${styles.barValue} ${item.value < 0 ? styles.negative : ""}`}>{valueText(item.value)}</text>
        <text x={x + barWidth / 2} y={height - bottom + 18} className={`${styles.tick} ${on ? styles.tickOn : ""}`}>{item.year}</text>
        {notes[i].map((note, n) => <text key={n} x={x + barWidth / 2} y={height - bottom + 34 + 16 * n} className={styles.tick}>{note}</text>)}
      </g>;
    })}
    <line x1="0" x2={width} y1={y(0)} y2={y(0)} className={styles.baseline} />
  </svg></div>;
}

/** Liczba szpitali z odmianą: „1 szpital”, „3 szpitale”, „520 szpitali”. */
export const hospitalsText = (n: number) => `${n.toLocaleString("pl-PL")} ${plural(n, "szpital", "szpitale", "szpitali")}`;

/** Różnica temp w punktach procentowych, bez znaku (kierunek mówi słowo obok): „1,9 pp”. */
export const pp = (value: number) => `${(Math.abs(value) * 100).toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} pp`;

/**
 * Tempo kosztów i przychodów rok do roku: w każdym roku dwa słupki — zmiana przychodów z leczenia (jaśniej) i kosztów
 * operacyjnych (ciemniej) wobec roku poprzedniego. Pod rokiem: która wielkość rosła szybciej i o ile punktów procentowych.
 * Dwie serie: `data` i `data-soft` (DESIGN.md 6, dwie serie). Podstawa na zerze.
 */
export function FinancePaceBars({ items, label }: { items: CostRevenuePace[]; label: string }) {
  const { ref, width: measured } = useElementWidth();
  const width = measured || 700, narrow = width < 520;
  const top = 24, bottom = 24 + 16 * 3, height = 250;
  const values = items.flatMap((i) => [i.cost, i.revenue]);
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values), span = hi - lo || 1;
  const min = lo < 0 ? lo - span * 0.14 : 0, max = hi + span * 0.14;
  const y = (v: number) => top + ((max - v) / (max - min)) * (height - top - bottom);
  // Słupek co najmniej tak szeroki jak jego liczba: liczby sąsiednich słupków przy podobnej wysokości nie nachodzą na siebie.
  const step = width / Math.max(items.length, 1), bar = Math.min(54, step * 0.36), gap = 8;
  const valueText = (v: number) => signedPercent(v, narrow ? 0 : 1);
  return <div ref={ref}>
    <svg className={styles.chart} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`${label}: ${items.map((i) => `${i.year} wobec ${i.from}: przychody z leczenia ${signedPercent(i.revenue)}, koszty operacyjne ${signedPercent(i.cost)}`).join("; ")}`}>
      {items.map((item, i) => {
        const cx = i * step + step / 2;
        const bars = [
          { key: "revenue", value: item.revenue, x: cx - bar - gap / 2, className: styles.paceRevenue },
          { key: "cost", value: item.cost, x: cx + gap / 2, className: styles.paceCost },
        ];
        return <g key={item.year}>
          {bars.map((b) => {
            const y1 = y(Math.max(0, b.value)), y2 = y(Math.min(0, b.value));
            return <g key={b.key}>
              <rect x={b.x} y={y1} width={bar} height={Math.max(2, y2 - y1)} rx="3" className={b.className} />
              <text x={b.x + bar / 2} y={b.value < 0 ? y2 + 15 : y1 - 7} className={styles.barValue}>{valueText(b.value)}</text>
            </g>;
          })}
          <text x={cx} y={height - bottom + 18} className={`${styles.tick} ${styles.tickOn}`}>{item.year} r.</text>
          <text x={cx} y={height - bottom + 34} className={`${styles.tick} ${item.gap < 0 ? styles.negative : ""}`}>{item.gap < 0 ? "koszty szybciej" : "przychody szybciej"}</text>
          <text x={cx} y={height - bottom + 50} className={`${styles.tick} ${item.gap < 0 ? styles.negative : ""}`}>o {pp(item.gap)}</text>
        </g>;
      })}
      <line x1="0" x2={width} y1={y(0)} y2={y(0)} className={styles.baseline} />
    </svg>
    <FinanceLegend items={[{ label: "Przychody z leczenia", color: CHART_COLORS.dataSoft }, { label: "Koszty operacyjne", color: CHART_COLORS.data }]} />
  </div>;
}

export const percent = (value: number | null, digits = 0) => value === null || !Number.isFinite(value) ? "—"
  : `${(value * 100).toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace("-", "−")}%`;
/** Procent ze znakiem; wartość, która zaokrągla się do zera, nie ma znaku („0,0%”, nie „−0,0%”). */
export const signedPercent = (value: number | null, digits = 1) => {
  if (value === null) return "—";
  const text = percent(value, digits);
  return /[1-9]/.test(text) ? `${value > 0 ? "+" : ""}${text}` : text.replace("−", "");
};
/** Zmiana kwoty od poprzedniego roku (ułamek). Wzrost ponad 10-krotny słowami: przy kwocie bliskiej zera procent nic nie mówi. */
export const changePercent = (value: number | null) => value !== null && value > 9 ? "ponad 10×" : signedPercent(value);
export const ratio = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
