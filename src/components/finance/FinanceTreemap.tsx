"use client";

import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { squarify } from "@/lib/hospitalStructure";
import { useElementWidth } from "@/lib/useElementWidth";
import { useHoverTip, percent } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

export interface TreemapItem { key: string; label: string; value: number; color: string; /** Ciemne tło — biały tekst. */ dark: boolean }

/**
 * Mapa drzewa struktury kosztów: pole prostokąta = kwota. Bez siatki (DESIGN.md 6.1). Rysowana w pikselach kontenera
 * (`useElementWidth`), więc podpisy mają ten sam rozmiar na komputerze i telefonie; podpis tylko w polu, które go mieści,
 * pełna informacja zawsze w dymku.
 */
export function FinanceTreemap({ items, format, label }: { items: TreemapItem[]; format: (value: number) => string; label: string }) {
  const { ref, width } = useElementWidth();
  const { wrapRef, hover, close, bind } = useHoverTip();
  const height = width && width < 500 ? 280 : 340;
  const sum = items.reduce((a, i) => a + i.value, 0);
  const rects = width ? squarify([...items].filter((i) => i.value > 0).sort((a, b) => b.value - a.value), 0, 0, width, height) : [];
  const active = items.find((i) => i.key === hover?.key);
  return <div ref={wrapRef} className={styles.treemapWrap}>
    <div ref={ref} className={styles.treemap} style={{ height }} role="list" aria-label={label}>
      {rects.map((r) => {
        const big = r.w > 110 && r.h > 54, mid = r.w > 64 && r.h > 34;
        return <div key={r.key} role="listitem" className={`${styles.treemapCell} ${r.dark ? styles.treemapDark : ""}`}
          style={{ left: r.x, top: r.y, width: r.w, height: r.h, background: r.color }}
          aria-label={`${r.label}: ${percent(r.value / sum)}, ${format(r.value)}`} {...bind(r.key)}>
          {mid ? <b>{percent(r.value / sum)}</b> : null}
          {big ? <span>{r.label}</span> : null}
          {big && r.h > 80 ? <small>{format(r.value)}</small> : null}
        </div>;
      })}
    </div>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="area" onClose={close} sheetTitle={active.label}>
      <TooltipHead title={active.label} />
      <TooltipLines lines={[<>Udział w kosztach: <b>{percent(active.value / sum, 1)}</b></>, <>Kwota: <b>{format(active.value)}</b></>]} />
    </ChartTooltip> : null}
  </div>;
}
