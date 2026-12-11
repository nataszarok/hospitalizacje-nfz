"use client";

import { useRef, useState } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { SEVERITY_COLORS } from "@/lib/chartPalette";
import { bucketRows, type FinanceBucket, type FinanceRow } from "@/lib/financeReport";
import { formatCityName } from "@/lib/formatters";
import { useElementWidth } from "@/lib/useElementWidth";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { percent } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

/** Odstęp między kratkami (px) — ten sam w CSS (`.waffle`). */
const GAP = 2;
/** Największa kratka (px): przy małej liczbie szpitali (filtr poziomu) siatka nie rośnie bez końca. */
const MAX_CELL = 28;

/**
 * Liczba kolumn siatki: kratki bliskie kwadratom wypełniają `width` × `height` (siatka równa wysokości kolumny tekstu),
 * kratka nie większa niż `MAX_CELL`. Spośród liczb kolumn w pobliżu wybiera tę z najpełniejszym ostatnim rzędem.
 */
export function waffleColumns(count: number, width: number, height: number): number {
  if (count <= 0 || width <= 0) return 1;
  const ideal = Math.ceil(Math.sqrt((count * width) / height));
  const base = Math.max(ideal, Math.ceil((width + GAP) / (MAX_CELL + GAP)));
  let best = base, bestEmpty = Infinity;
  for (let cols = base; cols <= base + 4; cols += 1) {
    const empty = (cols - (count % cols)) % cols;
    if (empty < bestEmpty) { best = cols; bestEmpty = empty; }
  }
  return Math.min(best, count);
}

/**
 * Wykres gofrowy: kratka = jeden szpital, kolejno od najgorszego przedziału (granat) do najlepszego (najjaśniejszy błękit),
 * w przedziale od najniższej wartości. Liczba kolumn z szerokości kontenera (`waffleColumns`): na komputerze siatka ok. 230 px
 * wysokości (równo z tekstem karty), na telefonie wyższa i węższa.
 * Pod siatką legenda z liczbą i odsetkiem szpitali w przedziale. Dymek kratki: szpital i wartość (jeden dymek na siatkę).
 */
export function FinanceWaffle({ rows, buckets, value, format, label }: {
  rows: FinanceRow[];
  buckets: FinanceBucket[];
  value: (row: FinanceRow) => number | null;
  format: (v: number) => string;
  label: string;
}) {
  const { buckets: out, count } = bucketRows(rows, buckets, value);
  const cells = out.flatMap(({ bucket, rows: inBucket }) => [...inBucket].sort((a, b) => a.value - b.value).map((r) => ({ bucket, ...r })));
  const wrapRef = useRef<HTMLDivElement>(null);
  const { ref: sizeRef, width } = useElementWidth();
  const columns = waffleColumns(cells.length, width, width < 500 ? 360 : 230);
  const [hover, setHover] = useState<{ index: number; anchor: Box } | null>(null);
  const at = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.("[data-cell]") as HTMLElement | null;
    return el ? { index: Number(el.dataset.cell), anchor: elementBox(el) } : null;
  };
  const active = hover ? cells[hover.index] : null;
  return <div ref={wrapRef} className={styles.waffleWrap}>
    <div ref={sizeRef} className={styles.waffle} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} role="img" aria-label={`${label}: ${out.map((b) => `${b.bucket.label} — ${b.rows.length}`).join(", ")}`}
      onMouseOver={(event) => setHover(at(event.target))} onMouseLeave={() => setHover(null)} onClick={(event) => setHover(at(event.target))}>
      {cells.map((cell, i) => <i key={cell.row.hospital.nip} data-cell={i} style={{ background: SEVERITY_COLORS[cell.bucket.level] }}
        className={cell.bucket.level >= 3 ? styles.waffleLight : undefined} />)}
    </div>
    <ul className={styles.waffleLegend}>
      {out.map(({ bucket, rows: inBucket }) => <li key={bucket.label}>
        <i style={{ background: SEVERITY_COLORS[bucket.level] }} className={bucket.level >= 3 ? styles.waffleLight : undefined} aria-hidden />
        <span>{bucket.label}</span>
        <b>{inBucket.length}</b>
        <small>{percent(count ? inBucket.length / count : null)}</small>
      </li>)}
    </ul>
    {hover && active ? <ChartTooltip anchor={hover.anchor} container={wrapRef} onClose={() => setHover(null)} sheetTitle="Szpital">
      <TooltipHead title={active.row.hospital.name} context={`${formatCityName(active.row.hospital.city)} · ${active.row.hospital.level}`} />
      <TooltipLines lines={[<>Wartość: <b>{format(active.value)}</b></>, <>Przedział: {active.bucket.label}</>]} />
    </ChartTooltip> : null}
  </div>;
}
