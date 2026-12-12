"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { jitter, LOG_TICKS, niceTicks, quantile, ridgeDensity, ridgeDomain, ridgeSigma, smoothArea } from "@/lib/ridge";
import type { Box } from "@/lib/tooltipPosition";
import { useElementWidth } from "@/lib/useElementWidth";
import styles from "./FinanceRidge.module.css";

/** Obiekt na górze rozkładu: kropka w pasku pod górą. `strong` — ciemniejsza kropka (np. ten sam poziom sieci). */
export interface RidgePoint { key: string; name: string; value: number; context?: string; strong?: boolean; href?: string | null }

export interface FinanceRidgeProps {
  points: RidgePoint[];
  /** Opis wykresu dla czytnika ekranu. */
  label: string;
  /** Nazwa miary w dymku („Marża netto”). */
  valueLabel: string;
  format: (value: number) => string;
  /** Format podpisów osi (domyślnie `format`). */
  tickFormat?: (value: number) => string;
  /** Skala logarytmiczna (log2), np. płynność. */
  log?: boolean;
  /** Wspólny zakres osi w jednostkach skali (log2 przy `log`), gdy kilka gór stoi jedna pod drugą. */
  domain?: [number, number];
  /** Wybrany obiekt (kolor sygnału): linia, kropka na zboczu i podpis nad górą. */
  own?: { value: number; label: string } | null;
  /** Mediana (domyślnie mediana punktów); `null` — bez linii. */
  median?: number | null;
  /** Podpisy osi pod paskiem kropek. */
  ticks?: boolean;
  /** Niższa góra bez wiersza podpisu wybranego obiektu (wiersz zestawu gór). */
  compact?: boolean;
}

/** Wymiary w pikselach: wiersz podpisu szpitala, góra, pasek kropek, podpisy osi. */
const SIZE = {
  full: { top: 38, base: 92, strip: 16, label: 30 },
  compact: { top: 16, base: 60, strip: 14, label: 11 },
} as const;
const PAD = 10;
const DOT = 2.3;
/** Szacowana szerokość znaku podpisu (`--fs-xs`, półgruby) do układania podpisów bez pomiaru. */
const CHAR = 6.3;

/**
 * „Góra” rozkładu: wygładzony histogram obiektów (pole), środkowa połowa obiektów (ciemniejszy pas od 1. do 3. kwartyla),
 * mediana (linia kropkowana z podpisem, DESIGN.md 6.2), pod górą pasek kropek — każda kropka to jeden obiekt.
 * Wybrany obiekt w kolorze sygnału (jedno wyróżnienie): linia, kropka na zboczu, większa kropka z białą obwódką w pasku i podpis.
 * Najechanie pokazuje najbliższy obiekt w dymku; kliknięcie albo dotknięcie przypina dymek z linkiem do karty (gdy jest `href`).
 * Zakres osi: od 2. do 98. percentyla (skrajne obiekty stoją na końcach osi), chyba że podano wspólny `domain`.
 */
export function FinanceRidge({ points, label, valueLabel, format, tickFormat = format, log = false, domain, own = null, median, ticks = true, compact = false }: FinanceRidgeProps) {
  const { ref, width } = useElementWidth();
  const wrapRef = useRef<HTMLDivElement>(null);
  const clipId = useId();
  const [hover, setHover] = useState<{ point: RidgePoint; anchor: Box; pinned: boolean } | null>(null);
  const size = SIZE[compact ? "compact" : "full"];
  const w = width || 600;
  const stripTop = size.base + 4, stripBottom = stripTop + size.strip;
  const h = stripBottom + (ticks ? 16 : 4);
  const t = (v: number) => log ? Math.log2(Math.max(v, 1 / 64)) : v;
  const sorted = points.map((p) => t(p.value)).sort((a, b) => a - b);
  const med = median === undefined ? (sorted.length ? quantile(sorted, 0.5) : null) : median === null ? null : t(median);
  const [lo, hi] = domain ?? ridgeDomain(sorted, [own ? t(own.value) : null, med]);
  const inner = w - 2 * PAD;
  const xt = (v: number) => PAD + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * inner;
  const x = (v: number) => xt(t(v));
  const density = ridgeDensity(sorted, lo, hi, 48, ridgeSigma(sorted, lo, hi));
  const peak = Math.max(...density, 1e-9);
  const step = inner / density.length;
  const yOf = (d: number) => size.base - (d / peak) * (size.base - size.top);
  const curve: [number, number][] = density.map((d, i) => [PAD + step * (i + 0.5), yOf(d)]);
  const area = smoothArea([[PAD, yOf(density[0] / 2)], ...curve, [w - PAD, yOf(density.at(-1)! / 2)]], size.base);
  const heightAt = (v: number) => {
    const pos = (Math.min(hi, Math.max(lo, t(v))) - lo) / (hi - lo || 1) * density.length - 0.5;
    const i = Math.max(0, Math.min(density.length - 1, Math.floor(pos))), j = Math.min(density.length - 1, i + 1);
    const f = Math.max(0, Math.min(1, pos - i));
    return yOf(density[i] * (1 - f) + density[j] * f);
  };
  const q1 = sorted.length > 3 ? xt(quantile(sorted, 0.25)) : null, q3 = sorted.length > 3 ? xt(quantile(sorted, 0.75)) : null;
  const tickValues = log ? LOG_TICKS.filter((v) => t(v) >= lo && t(v) <= hi) : niceTicks(lo, hi, w < 420 ? 3 : 5);
  const dotY = (p: RidgePoint) => stripTop + DOT + jitter(p.key) * (size.strip - 2 * DOT);

  const pick = (clientX: number, clientY: number, svg: SVGSVGElement, pinned: boolean) => {
    const rect = svg.getBoundingClientRect();
    const sx = rect.width / w || 1, sy = rect.height / h || 1;
    const px = (clientX - rect.left) / sx, py = (clientY - rect.top) / sy;
    // W pasku kropek liczy się odległość w obu osiach, nad paskiem — tylko pozioma.
    const inStrip = py >= stripTop - 4;
    let best: RidgePoint | null = null, bestScore = Infinity;
    for (const p of points) {
      const dx = x(p.value) - px, dy = inStrip ? dotY(p) - py : 0;
      const score = dx * dx + dy * dy;
      if (score < bestScore) { best = p; bestScore = score; }
    }
    if (!best) return;
    const cx = x(best.value), cy = dotY(best);
    setHover({ point: best, pinned, anchor: { left: rect.left + (cx - DOT - 2) * sx, top: rect.top + (cy - DOT - 2) * sy, width: (DOT + 2) * 2 * sx, height: (DOT + 2) * 2 * sy } });
  };

  const ownX = own ? x(own.value) : null, medX = med === null ? null : xt(med);
  const ownText = own ? `${own.label} ${format(own.value)}` : "";
  const medText = med === null ? "" : `mediana: ${format(log ? 2 ** med : med)}`;
  // Podpis szpitala: pigułka nad górą, wyśrodkowana na linii, nie wychodzi poza wykres.
  const pillW = ownText.length * CHAR + 14;
  const pillX = ownX === null ? 0 : Math.min(w - PAD - pillW, Math.max(PAD, ownX - pillW / 2));
  // Podpis mediany na prawo od linii; na lewo, gdy się nie mieści albo gdy tuż na prawo stoi linia szpitala.
  const medW = medText.length * CHAR + 6;
  const medianLeft = medX !== null && (medX + medW > w - PAD || (ownX !== null && ownX > medX && ownX - medX < medW && medX - medW > PAD));
  const ownDot = own ? { x: ownX!, y: stripTop + size.strip / 2 } : null;

  return <div ref={wrapRef} className={styles.wrap}>
    <div ref={ref}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} className={styles.svg} role="img" aria-label={label}
        onPointerMove={(e) => { if (e.pointerType === "mouse" && !hover?.pinned) pick(e.clientX, e.clientY, e.currentTarget, false); }}
        onClick={(e) => pick(e.clientX, e.clientY, e.currentTarget, true)}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover((now) => now?.pinned ? now : null); }}>
        <defs><clipPath id={clipId}><path d={area} /></clipPath></defs>
        <path d={area} className={styles.area} />
        {q1 !== null && q3 !== null ? <rect x={q1} width={Math.max(1, q3 - q1)} y={size.top - 6} height={size.base - size.top + 6} className={styles.band} clipPath={`url(#${clipId})`} /> : null}
        <path d={area} className={styles.outline} />
        <line x1={PAD} x2={w - PAD} y1={size.base} y2={size.base} className={styles.base} />
        {ticks ? tickValues.map((v) => <g key={v}>
          <line x1={log ? x(v) : xt(v)} x2={log ? x(v) : xt(v)} y1={stripBottom + 1} y2={stripBottom + 4} className={styles.tickMark} />
          <text x={log ? x(v) : xt(v)} y={h - 2} className={styles.tick}>{tickFormat(v)}</text>
        </g>) : null}
        {points.map((p) => <circle key={p.key} cx={x(p.value)} cy={dotY(p)} r={DOT}
          className={`${styles.dot} ${p.strong ? styles.dotStrong : ""} ${hover?.point.key === p.key ? styles.dotOn : ""}`} />)}
        {medX !== null ? <>
          <line x1={medX} x2={medX} y1={size.label + 3 - (compact ? 9 : 10)} y2={size.base} className={styles.median} />
          <text x={medX + (medianLeft ? -5 : 5)} y={size.label} className={styles.medianLabel} textAnchor={medianLeft ? "end" : "start"}>{medText}</text>
        </> : null}
        {ownX !== null && ownDot ? <>
          <line x1={ownX} x2={ownX} y1={compact ? size.top - 4 : 20} y2={stripBottom} className={styles.own} />
          <circle cx={ownX} cy={heightAt(own!.value)} r={4.5} className={styles.ownDot} />
          <circle cx={ownDot.x} cy={ownDot.y} r={4.5} className={styles.ownDot} />
          {!compact ? <g className={styles.pill}>
            <rect x={pillX} y={1} width={pillW} height={18} rx={9} />
            <text x={pillX + pillW / 2} y={14}>{ownText}</text>
          </g> : null}
        </> : null}
        {hover ? <circle cx={x(hover.point.value)} cy={dotY(hover.point)} r={DOT + 2.5} className={styles.dotRing} /> : null}
      </svg>
    </div>
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="point" onClose={() => setHover(null)}>
      <TooltipHead title={hover.point.name} context={hover.point.context} />
      <TooltipLines lines={[
        <>{valueLabel}: <b>{format(hover.point.value)}</b></>,
        ...(med !== null ? [<>Mediana: {format(log ? 2 ** med : med)}</>] : []),
        ...(hover.pinned && hover.point.href ? [<Link key="href" href={hover.point.href}>Karta szpitala →</Link>] : []),
      ]} />
    </ChartTooltip> : null}
  </div>;
}

/** Wspólny zakres osi dla zestawu gór (wiersze jedna pod drugą): od 2. do 98. percentyla wszystkich wartości razem. */
export function sharedRidgeDomain(values: number[], log = false): [number, number] {
  const t = (v: number) => log ? Math.log2(Math.max(v, 1 / 64)) : v;
  return ridgeDomain(values.map(t).sort((a, b) => a - b));
}

/** Wiersz zestawu gór: nazwa grupy, dopisek (np. liczba szpitali) i jej obiekty. */
export interface RidgeSetRow { key: string; label: string; sub?: string; points: RidgePoint[]; median?: number | null; on?: boolean }

/**
 * Zestaw gór jedna pod drugą (np. poziomy sieci): wspólna oś, nazwa grupy po lewej (na telefonie nad górą),
 * podpisy osi tylko pod ostatnią górą. Grupa `on` ma nazwę pogrubioną.
 */
export function FinanceRidgeSet({ rows, label, valueLabel, format, tickFormat, log = false }: {
  rows: RidgeSetRow[]; label: string; valueLabel: string; format: (value: number) => string; tickFormat?: (value: number) => string; log?: boolean;
}) {
  const domain = sharedRidgeDomain(rows.flatMap((r) => r.points.map((p) => p.value)), log);
  return <ol className={styles.set} aria-label={label}>
    {rows.map((row, i) => <li key={row.key} className={row.on ? styles.setOn : undefined}>
      <span className={styles.setLabel}>{row.label}{row.sub ? <small>{row.sub}</small> : null}</span>
      <FinanceRidge compact points={row.points} median={row.median} domain={domain} log={log} ticks={i === rows.length - 1}
        label={`${row.label}: ${row.points.length} obiektów`} valueLabel={valueLabel} format={format} tickFormat={tickFormat} />
    </li>)}
  </ol>;
}
