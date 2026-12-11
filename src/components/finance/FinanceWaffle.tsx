"use client";

import { useRef, useState } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { SEVERITY_COLORS } from "@/lib/chartPalette";
import { bucketRows, type FinanceBucket, type FinanceRow } from "@/lib/financeReport";
import { formatCityName } from "@/lib/formatters";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { percent } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

/**
 * Wykres gofrowy: kratka = jeden szpital, kolejno od najgorszego przedziału (granat) do najlepszego (najjaśniejszy błękit),
 * w przedziale od najniższej wartości. Siatka zawija się do szerokości kontenera (CSS grid), więc działa na telefonie.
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
  const [hover, setHover] = useState<{ index: number; anchor: Box } | null>(null);
  const at = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.("[data-cell]") as HTMLElement | null;
    return el ? { index: Number(el.dataset.cell), anchor: elementBox(el) } : null;
  };
  const active = hover ? cells[hover.index] : null;
  return <div ref={wrapRef} className={styles.waffleWrap}>
    <div className={styles.waffle} role="img" aria-label={`${label}: ${out.map((b) => `${b.bucket.label} — ${b.rows.length}`).join(", ")}`}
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
