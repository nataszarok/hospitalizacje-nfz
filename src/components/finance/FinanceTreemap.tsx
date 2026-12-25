"use client";

import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { squarify } from "@/lib/hospitalStructure";
import { useElementWidth } from "@/lib/useElementWidth";
import { useHoverTip, percent } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

/** Mianownik udziału: suma innych pozycji niż prostokąty (np. przychody). Bez niego udział liczy się od sumy pól. */
export interface TreemapShareBase { total: number; /** Dopisek w dymku: „Udział w przychodach”. */ label: string }

export interface TreemapItem { key: string; label: string; value: number; color: string; /** Ciemne tło — biały tekst. */ dark: boolean }

/**
 * Mapa drzewa struktury kosztów: pole prostokąta = kwota. Bez siatki (DESIGN.md 6.1). Rysowana w pikselach kontenera
 * (`useElementWidth`), więc podpisy mają ten sam rozmiar na komputerze i telefonie; podpis tylko w polu, które go mieści,
 * pełna informacja zawsze w dymku. Udział (`base`): od sumy pól albo od innej kwoty, np. przychodów.
 */
export function FinanceTreemap({ items, format, label, base }: { items: TreemapItem[]; format: (value: number) => string; label: string; base?: TreemapShareBase }) {
  const { ref, width } = useElementWidth();
  const { wrapRef, hover, close, bind } = useHoverTip();
  const height = width && width < 500 ? 280 : 340;
  const sum = base ? base.total : items.reduce((a, i) => a + i.value, 0);
  const share = (value: number) => sum ? value / sum : null;
  const rects = width ? squarify([...items].filter((i) => i.value > 0).sort((a, b) => b.value - a.value), 0, 0, width, height) : [];
  const active = items.find((i) => i.key === hover?.key);
  return <div ref={wrapRef} className={styles.treemapWrap}>
    <div ref={ref} className={styles.treemap} style={{ height }} role="list" aria-label={label}>
      {rects.map((r) => {
        const big = r.w > 110 && r.h > 54, mid = r.w > 64 && r.h > 34;
        return <div key={r.key} role="listitem" className={`${styles.treemapCell} ${r.dark ? styles.treemapDark : ""}`}
          style={{ left: r.x, top: r.y, width: r.w, height: r.h, background: r.color }}
          aria-label={`${r.label}: ${percent(share(r.value))}, ${format(r.value)}`} {...bind(r.key)}>
          {mid ? <b>{percent(share(r.value))}</b> : null}
          {big ? <span>{r.label}</span> : null}
          {big && r.h > 80 ? <small>{format(r.value)}</small> : null}
        </div>;
      })}
    </div>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="area" onClose={close} sheetTitle={active.label}>
      <TooltipHead title={active.label} />
      <TooltipLines lines={[<>{base?.label ?? "Udział w kosztach"}: <b>{percent(share(active.value), 1)}</b></>, <>Kwota: <b>{format(active.value)}</b></>]} />
    </ChartTooltip> : null}
  </div>;
}
