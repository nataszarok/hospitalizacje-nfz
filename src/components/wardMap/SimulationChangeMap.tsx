"use client";

import { useEffect, useRef, useState } from "react";
import { canvasColor, CHART_COLORS, DEVIATION_COLORS } from "@/lib/chartPalette";
import { useColorScheme } from "@/lib/useColorScheme";
import { mercator, type MercatorPoint, type NearestTable, type WardBase, type WardTable } from "@/lib/wardMap";
import type { ClosureImpact } from "@/lib/wardSimulation";
import styles from "./WardMap.module.css";
import { CLOSED_FILL } from "./wardMapColors";

const number = (value: number) => value.toLocaleString("pl-PL", { maximumFractionDigits: 0 });

/** O ile minut dłużej po zmianie: dwa stopnie skali odchylenia w górę (DESIGN.md 2.2, „różnica w górę”). */
export const CHANGE_BANDS = [{ max: 15, color: DEVIATION_COLORS.up95, label: "+1–15 min" }, { max: Infinity, color: DEVIATION_COLORS.up998, label: "ponad 15 min" }] as const;
/** Ile placówek przejmujących pacjentów podpisujemy na mapie. */
const RECEIVER_LABELS = 6;
/** Najmniejszy wycinek mapy (Mercator 0; ok. 60 km), gdy nikt nie ma dalej (ten sam adres). */
const MIN_SPAN = 0.6;

/**
 * Mapa zmiany w oknie symulacji: komórki, którym zamknięcie wydłuża dojazd (bez korków), zamknięte adresy (sygnał)
 * i placówki, które przejmą pacjentów (biała kropka z podpisem „+n Miasto”). Rysunek statyczny na płótnie, bez przybliżania:
 * wycinek obejmuje zmianę i przejmujące placówki. Tło: ląd, granice powiatów i województw jak na mapie oddziałów.
 */
export function SimulationChangeMap({ base, table, before, after, impact, closedPlaces }: {
  base: WardBase;
  table: Pick<WardTable, "places">;
  before: NearestTable;
  after: NearestTable;
  impact: Pick<ClosureImpact, "receivers">;
  /** Zamknięte adresy: indeksy `WardBase.places`. */
  closedPlaces: number[];
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const scheme = useColorScheme();
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el); setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas || !width) return;
    const height = Math.round(Math.min(360, Math.max(240, width * 0.55)));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr; canvas.height = height * dpr; canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Płótno nie czyta zmiennych CSS: wartości aktywnego motywu, raz na rysowanie.
    const paper = canvasColor(CHART_COLORS.background), land = canvasColor(CHART_COLORS.backgroundMuted), ink = canvasColor(CHART_COLORS.text), signal = canvasColor(CLOSED_FILL);
    const bands = CHANGE_BANDS.map((band) => ({ max: band.max, color: canvasColor(band.color) }));

    const changed: { i: number; diff: number }[] = [];
    for (let i = 0; i < base.n; i++) { const diff = after[i * 4 + 1] - before[i * 4 + 1]; if (diff > 0.4) changed.push({ i, diff }); }
    const point = (place: number): MercatorPoint => { const p = base.places[place]; return mercator(p.lat, p.lon); };
    // Na mapie placówki, które przejmą co najmniej 2% pacjentów (małe przepływy rozciągałyby wycinek na pół kraju).
    const totalAdded = impact.receivers.reduce((s, r) => s + r.added, 0);
    const receivers = impact.receivers.filter((r) => r.added >= Math.max(0.5, 0.02 * totalAdded)).slice(0, RECEIVER_LABELS * 2).map((r) => ({ r, at: point(table.places[r.place]) }));
    // Podpis na miasto (kilka placówek w jednym mieście — jedna suma przy największej), najwyżej RECEIVER_LABELS podpisów.
    const labels = new Map<string, { added: number; at: MercatorPoint }>();
    for (const { r, at } of receivers) { const l = labels.get(r.city); if (l) l.added += r.added; else labels.set(r.city, { added: r.added, at }); }
    const closed = closedPlaces.map(point);

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    changed.forEach(({ i }) => { for (let k = 0; k < 4; k++) add(base.corners[i * 8 + k * 2], base.corners[i * 8 + k * 2 + 1]); });
    receivers.forEach(({ at }) => add(...at)); closed.forEach((at) => add(...at));
    if (!Number.isFinite(x0)) return;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const spanX = Math.max(x1 - x0, MIN_SPAN) * 1.3, spanY = Math.max(y1 - y0, MIN_SPAN) * 1.3;
    const scale = Math.min(width / spanX, height / spanY);
    const X = (mx: number) => width / 2 + (mx - cx) * scale, Y = (my: number) => height / 2 + (my - cy) * scale;
    const path = (rings: MercatorPoint[][]) => rings.forEach((ring) => { ring.forEach(([mx, my], j) => (j ? ctx.lineTo(X(mx), Y(my)) : ctx.moveTo(X(mx), Y(my)))); ctx.closePath(); });

    ctx.fillStyle = paper; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = land; ctx.beginPath(); path(base.land); ctx.fill("evenodd");
    for (const { i, diff } of changed) {
      ctx.fillStyle = bands.find((band) => diff <= band.max)!.color;
      ctx.beginPath(); ctx.moveTo(X(base.corners[i * 8]), Y(base.corners[i * 8 + 1]));
      for (let k = 1; k < 4; k++) ctx.lineTo(X(base.corners[i * 8 + k * 2]), Y(base.corners[i * 8 + k * 2 + 1]));
      ctx.closePath(); ctx.fill();
    }
    ctx.lineJoin = "round"; ctx.strokeStyle = paper;
    ctx.lineWidth = 0.8; base.powiaty.forEach((p) => { ctx.beginPath(); p.rings.forEach(path); ctx.stroke(); });
    ctx.lineWidth = 1.8; base.regions.forEach((rings) => { ctx.beginPath(); path(rings); ctx.stroke(); });

    const dot = ([mx, my]: MercatorPoint, r: number, fill: string, stroke: string) => {
      ctx.beginPath(); ctx.arc(X(mx), Y(my), r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke();
    };
    ctx.font = `600 12px system-ui, sans-serif`; ctx.textBaseline = "middle";
    const label = (text: string, [mx, my]: MercatorPoint, color: string) => {
      // Przy prawej krawędzi podpis po lewej stronie kropki (tekstu nie przycinamy).
      const left = X(mx) + 10 + ctx.measureText(text).width > width - 4;
      ctx.textAlign = left ? "right" : "left";
      const tx = left ? X(mx) - 10 : X(mx) + 10, ty = Y(my);
      ctx.lineWidth = 3; ctx.strokeStyle = paper; ctx.strokeText(text, tx, ty);
      ctx.fillStyle = color; ctx.fillText(text, tx, ty);
    };
    for (const { at } of receivers) dot(at, 5, paper, ink);
    [...labels.entries()].slice(0, RECEIVER_LABELS).forEach(([city, l]) => label(`+${number(l.added)} ${city}`, l.at, ink));
    closed.forEach((at) => { dot(at, 8, signal, paper); label("zamknięte", at, signal); });
  }, [width, base, table, before, after, impact, closedPlaces, scheme]);

  const top = impact.receivers.slice(0, 3).map((r) => `${r.city} +${number(r.added)}`).join(", ");
  return <figure className={styles.changeMap}>
    <div ref={wrapRef}>
      <canvas ref={canvasRef} role="img" aria-label={`Mapa zmiany: obszar z dłuższym dojazdem, zamknięte adresy${top ? ` i placówki, które przejmą pacjentów: ${top}` : ""}.`} />
    </div>
    <figcaption className={styles.changeLegend}>
      {CHANGE_BANDS.map((band) => <span key={band.label}><i style={{ background: band.color }} />{band.label}</span>)}
      <span><i className={styles.changeDot} style={{ background: CLOSED_FILL }} />zamknięte</span>
      <span><i className={styles.changeDot} style={{ background: CHART_COLORS.background, borderColor: CHART_COLORS.text }} />przejmie pacjentów</span>
    </figcaption>
  </figure>;
}
