"use client";

import { ChartTooltip, TooltipHead, TooltipLines, TooltipNote } from "@/components/ChartTooltip";
import { useCompactPhone } from "@/components/CompactPhone";
import { squarify } from "@/lib/hospitalStructure";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { useElementWidth } from "@/lib/useElementWidth";
import { useHoverTip, percent } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

/** Mianownik udziału: suma innych pozycji niż prostokąty (np. przychody). Bez niego udział liczy się od sumy pól. */
export interface TreemapShareBase { total: number; /** Dopisek w dymku: „Udział w przychodach”. */ label: string }

export interface TreemapItem { key: string; label: string; /** Krótka nazwa na liście pod mapą (zwarty układ telefonu). */ short?: string; value: number; color: string; /** Ciemne tło — biały tekst. */ dark: boolean; /** Grupa pozycji (np. sposób zapłaty): pola jednej grupy stoją razem; nazwa w dymku. */ group?: string }

/** Szacowana szerokość znaku podpisu pola (px, `--fs-sm`). */
const LABEL_CHAR = 6.6;

/** Ile linii zajmie podpis w polu o szerokości `room` px; `null`, gdy najdłuższe słowo się nie mieści (podpis zostałby ucięty). */
export function labelLines(label: string, room: number): number | null {
  let lines = 1, used = 0;
  for (const word of label.split(" ")) {
    const width = word.length * LABEL_CHAR;
    if (width > room) return null;
    if (used && used + LABEL_CHAR + width > room) { lines++; used = width; } else used += (used ? LABEL_CHAR : 0) + width;
  }
  return lines;
}

/** Prostokąty od największej kwoty; z grupami najpierw pole grupy, w nim jej pozycje. */
export function treemapRects(items: TreemapItem[], width: number, height: number) {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const groups = [...new Set(list.map((i) => i.group))].map((group) => {
    const own = list.filter((i) => i.group === group);
    return { own, value: own.reduce((a, i) => a + i.value, 0) };
  }).sort((a, b) => b.value - a.value);
  return squarify(groups, 0, 0, width, height).flatMap((g) => squarify(g.own, g.x, g.y, g.w, g.h));
}

/**
 * Mapa drzewa struktury kosztów: pole prostokąta = kwota. Bez siatki (DESIGN.md 6.1). Rysowana w pikselach kontenera
 * (`useElementWidth`), więc podpisy mają ten sam rozmiar na komputerze i telefonie; podpis tylko w polu, które go mieści,
 * pełna informacja zawsze w dymku. Udział (`base`): od sumy pól albo od innej kwoty, np. przychodów.
 * Zwarty układ telefonu: niższa mapa, a pola bez podpisu są na liście pod nią (kolor, nazwa, kwota, udział).
 * `onOpen`: pole jest przyciskiem, który otwiera szczegóły; na telefonie od razu okno, bez arkusza dymka.
 */
export function FinanceTreemap({ items, format, label, base, onOpen, hint, keyLimit }: {
  items: TreemapItem[]; format: (value: number) => string; label: string; base?: TreemapShareBase;
  onOpen?: (key: string, opener: HTMLElement) => void; hint?: string;
  /** Najwięcej pozycji na liście pod mapą (zwarty telefon). */
  keyLimit?: number;
}) {
  const { ref, width } = useElementWidth();
  const { wrapRef, hover, close, bind } = useHoverTip();
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const compact = useCompactPhone();
  const height = compact ? 220 : width && width < 500 ? 280 : 340;
  const sum = base ? base.total : items.reduce((a, i) => a + i.value, 0);
  const share = (value: number) => sum ? value / sum : null;
  const rects = (width ? treemapRects(items, width, height) : []).map((r) => {
    const lines = labelLines(r.label, r.w - 22);
    return { ...r, lines, big: r.w > 80 && lines !== null && r.h > 38 + lines * 16, mid: r.w > 64 && r.h > 34 };
  });
  const unlabelled = compact ? rects.filter((r) => !r.big).sort((a, b) => b.value - a.value).slice(0, keyLimit) : [];
  const active = items.find((i) => i.key === hover?.key);
  return <div ref={wrapRef} className={styles.treemapWrap}>
    <div ref={ref} className={styles.treemap} style={{ height }} role="list" aria-label={label}>
      {rects.map((r) => {
        const { lines, big, mid } = r;
        return <div key={r.key} role="listitem" className={`${styles.treemapCell} ${r.dark ? styles.treemapDark : ""} ${mid ? "" : styles.treemapTiny}`}
          style={{ left: r.x, top: r.y, width: r.w, height: r.h, background: r.color }}
          aria-label={`${r.label}: ${percent(share(r.value))}, ${format(r.value)}`} {...(onOpen && phone ? {} : bind(r.key))} tabIndex={onOpen ? -1 : 0}>
          {(compact ? big : mid) ? <b>{percent(share(r.value))}</b> : null}
          {big ? <span>{r.label}</span> : null}
          {big && r.h > 58 + lines! * 16 ? <small>{format(r.value)}</small> : null}
          {onOpen ? <button type="button" className={styles.rowOpen} aria-label={`${r.label}: szczegóły`}
            onClick={(event) => { event.stopPropagation(); close(); onOpen(r.key, event.currentTarget); }} /> : null}
        </div>;
      })}
    </div>
    {unlabelled.length ? <ul className={`${styles.treemapKey} ${onOpen ? styles.tappable : ""}`} aria-hidden={onOpen ? undefined : true}>
      {unlabelled.map((r) => <li key={r.key}><i style={{ background: r.color }} />{r.short ?? r.label}<span>{format(r.value)}</span><b>{percent(share(r.value))}</b>{onOpen ? <button type="button" aria-label={`${r.label}: szczegóły`} onClick={(event) => onOpen(r.key, event.currentTarget)} /> : null}</li>)}
    </ul> : null}
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="area" onClose={close} sheetTitle={active.label}>
      <TooltipHead title={active.label} context={active.group} />
      <TooltipLines lines={[<>{base?.label ?? "Udział w kosztach"}: <b>{percent(share(active.value), 1)}</b></>, <>Kwota: <b>{format(active.value)}</b></>]} />
      {hint && onOpen ? <TooltipNote>{hint}</TooltipNote> : null}
    </ChartTooltip> : null}
  </div>;
}
