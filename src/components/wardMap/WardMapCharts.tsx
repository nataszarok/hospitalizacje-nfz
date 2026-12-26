"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChartTooltip, TooltipHead, TooltipSection } from "@/components/ChartTooltip";
import { InfoTip } from "@/components/InfoTip";
import { CHART_COLORS, TRAVEL_COLORS } from "@/lib/chartPalette";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { useElementWidth } from "@/lib/useElementWidth";
import {
  bandLabel, cumulativeShares, DETAIL_ZOOM, DISTRIBUTION_BINS, DISTRIBUTION_MARKS, FAR_LIMIT, shareWithin, shownLevel, TRAVEL_BANDS, travelUnit,
  type FacilityStat, type FarUnit, type WardDotGroup, type WardMetric, type WardQuestion, type WardRel,
} from "@/lib/wardMap";
import type { WardMapState } from "@/lib/wardMapUrlState";
import { DOT_FILL, REACH_IN, REACH_OUT, CLOSED_FILL } from "./wardMapColors";
import styles from "./WardMap.module.css";

const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (value: number) => `${number(value, 1)}%`;

/** Legenda pod mapą: placówki (grupy kropek) i tło (skala dojazdu albo zasięg z suwaka rozkładu). */
/** Grupy kropek pytania z podpisami (legenda i tabela placówek). `rel`: przy „Na oddziale” bez szpitali spoza oddziału. */
export function dotGroups(question: WardQuestion, rel: WardRel): [WardDotGroup, string][] {
  const groups: [WardDotGroup, string][] = question.jLabel
    ? [["on", "na oddziale (także częściowo)"], ["mid", "na innym oddziale, szpital ma oddział"], ["out", "szpital bez oddziału"]]
    : [...(question.kidsWard ? [["on", "oddział dla dzieci"], ["mid", "oddział dla dorosłych, leczy też dzieci"]] as [WardDotGroup, string][] : [["on", "szpital z oddziałem"]] as [WardDotGroup, string][]),
      ...(question.tJ?.length ? [["out", "bez oddziału, rozlicza typowe świadczenia"]] as [WardDotGroup, string][] : [])];
  if (rel === "all") return groups;
  return question.jLabel ? groups.slice(0, 1) : groups.filter(([group]) => group !== "out");
}

/** Uwaga pod mapą: co oznacza kolor tła i czy kropki stoją dokładnie pod adresem (zależy od przybliżenia i jednostki). */
export function WardMapNote({ state, reach }: { state: WardMapState; reach: number | null }) {
  const zoom = state.view?.zoom ?? null;
  const level = shownLevel(state.level, zoom, reach);
  const what = level === "cell" ? "dojazd z kwadratu 500 m albo 1 km" : `średni dojazd w ${level === "gm" ? "gminie" : "powiecie"}`;
  return <p className={styles.mapNote}>
    Kolor: {what}{state.level === "auto" && level === "gm" ? ". Po przybliżeniu mapa pokazuje dokładną siatkę" : ""}.{" "}
    {zoom !== null && zoom >= DETAIL_ZOOM ? "Kropki stoją pod adresami placówek." : "Kropki są rozsunięte, żeby się nie zasłaniały. Po przybliżeniu stoją pod adresami placówek."}
  </p>;
}

export function WardMapLegend({ question, state, reach, onClearReach, closed = false }: {
  question: WardQuestion; state: WardMapState; reach: number | null; onClearReach: () => void;
  /** Symulacja: na mapie są zamknięte placówki. */
  closed?: boolean;
}) {
  const unit = travelUnit(state.metric);
  const shown = dotGroups(question, state.rel);
  return <div className={styles.legend}>
    <div className={styles.legendGroup}>
      <b>Placówki</b>
      {shown.map(([group, label]) => <span key={group}><i className={styles.legendDot} style={{ background: DOT_FILL[group], borderColor: DOT_FILL[group] }} />{label}</span>)}
      {question.rows.some((row) => row[5] === 1) ? <span><i className={`${styles.legendDot} ${styles.legendDotDashed}`} />porody szacowane (program KOC)</span> : null}
      {closed ? <span><i className={styles.legendDot} style={{ background: CLOSED_FILL, borderColor: CLOSED_FILL }} />zamknięte w symulacji</span> : null}
      <span className={styles.legendNote}>Wielkość kropki = hospitalizacje 2025</span>
    </div>
    <div className={styles.legendGroup}>
      {reach !== null
        ? <><b>Zasięg z wykresu</b>
          <span><i className={styles.legendSwatch} style={{ background: REACH_IN }} />do {reach} {unit}</span>
          <span><i className={styles.legendSwatch} style={{ background: REACH_OUT }} />dalej</span>
          <button type="button" className={styles.linkButton} onClick={onClearReach}>× wróć do skali</button></>
        : <><b>{state.metric === "km" ? "Km drogą" : state.traffic === "peak" ? "Dojazd w szczycie" : "Dojazd bez korków"}</b>
          {TRAVEL_BANDS[state.metric].map((_, k) => <span key={k}><i className={styles.legendSwatch} style={{ background: TRAVEL_COLORS[k] }} />{bandLabel(k, state.metric)}</span>)}</>}
    </div>
  </div>;
}

/**
 * Seria rozkładu: histogram dojazdu dla jednej opcji „Gdzie rozliczone”. `main` = opcja wybrana w panelu.
 * `change`: stan po zmianie w symulacji — ciągła linia w kolorze sygnału obok linii pierwotnej (`main`).
 */
export interface DistributionSeries { key: string; label: string; histogram: ArrayLike<number>; main: boolean; change?: boolean }

/**
 * Rozkład skumulowany: odsetek pacjentów (mieszkańców), którzy mają do najbliższej placówki najwyżej x min (km).
 * Dwie serie (np. „Na oddziale” i „Wszystkie”): wybrana — ciągła z wypełnieniem, druga — przerywana, jaśniejsza.
 * Symulacja: linia pierwotna bez zmian, stan po zmianie — ciągła linia sygnału; pod wykresem „do 45 min: X% → Y%”.
 * Podpisy serii stoją tam, gdzie linie są najdalej od siebie (bez osobnej legendy). Pasek skali tła wzdłuż osi minut.
 * Suwak: kliknięcie albo przeciągnięcie po wykresie (strzałki na klawiaturze, Esc kasuje) ustawia próg `reach`;
 * mapa maluje wtedy obszar do progu (`WardLeafletMap`), a pasek skali znika (mapa nie pokazuje wtedy skali).
 * `orientation="vertical"`: minuty w dół (0 u góry), odsetek w prawo — w kolumnie obok mapy; wysokość = wysokość kontenera.
 */
export function TravelDistributionChart({ series, metric, label, reach, onReach, orientation = "horizontal" }: {
  series: DistributionSeries[]; metric: WardMetric; label: string; reach: number | null; onReach: (value: number | null) => void;
  orientation?: "horizontal" | "vertical";
}) {
  const vertical = orientation === "vertical";
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<{ k: number; anchor: Box } | null>(null);
  // Wymiary rysunku = wymiary miejsca na wykres: napisy mają ten sam rozmiar na każdym ekranie.
  const { ref: sizeRef, width, height } = useElementWidth();
  const W = vertical ? Math.max(220, width || 300) : width ? Math.max(300, width) : 640;
  const H = vertical ? Math.max(300, height || 420) : W < 520 ? 220 : 170;
  const [L, R, T, B] = vertical ? [44, 16, 24, 22] : [44, 14, 12, 38];
  const max = DISTRIBUTION_BINS * 2; const unit = travelUnit(metric); const far = FAR_LIMIT[metric];
  // Oś minut (mv) i oś odsetka (mp); punkt (minuty, odsetek) → [x, y] w obu kierunkach.
  const mv = (v: number) => (vertical ? T + (Math.min(v, max) / max) * (H - T - B) : L + (Math.min(v, max) / max) * (W - L - R));
  const mp = (p: number) => (vertical ? L + (W - L - R) * (p / 100) : T + (H - T - B) * (1 - p / 100));
  const pt = (v: number, p: number): [number, number] => (vertical ? [mp(p), mv(v)] : [mv(v), mp(p)]);
  const seg = (a: [number, number], b: [number, number]) => ({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
  const lines = series.map((s) => ({ ...s, cum: cumulativeShares(s.histogram) }));
  const main = lines.find((s) => s.main) ?? lines[0];
  const other = lines.find((s) => s !== main) ?? null;
  const otherStroke = other?.change ? CHART_COLORS.signal : CHART_COLORS.dataSoft;
  const pointsOf = (cum: number[]) => cum.map((p, k) => pt(k * 2, p).map((c) => c.toFixed(1)).join(",")).join(" ");
  const marks = DISTRIBUTION_MARKS[metric];
  const limits = TRAVEL_BANDS[metric].map((limit) => Math.min(limit, max));
  const bands = limits.map((hi, k) => ({ lo: mv(k ? limits[k - 1] : 0), hi: mv(hi), color: TRAVEL_COLORS[k] }));
  // Podpisy serii: przy największym odstępie między liniami. Poziomo — nad wyższą i pod niższą linią, w prawo od punktu;
  // pionowo — na prawo od linii z większym odsetkiem i na lewo od drugiej. Pomijamy miejsca, w których podpis wyszedłby poza wykres.
  const labelSpan = Math.max(...series.map((s) => s.label.length)) * 6.6 + 6;
  const fits = (k: number) => {
    if (!vertical) return mv(k * 2) + labelSpan < W - R;
    if (!other) return false;
    const hi = Math.max(main.cum[k], other.cum[k]), lo = Math.min(main.cum[k], other.cum[k]);
    return mp(hi) + labelSpan < W - R && mp(lo) - labelSpan > L && mv(k * 2) > T + 12;
  };
  let gapAt = -1;
  if (other) main.cum.forEach((p, k) => { if (fits(k) && (gapAt < 0 || Math.abs(p - other.cum[k]) > Math.abs(main.cum[gapAt] - other.cum[gapAt]))) gapAt = k; });
  const seriesClass = (s: typeof main) => (s === main ? styles.seriesMain : s.change ? styles.seriesChange : styles.seriesOther);
  const showLabels = other !== null && gapAt >= 0 && Math.abs(main.cum[gapAt] - other.cum[gapAt]) >= 4;
  const valueAt = (clientX: number, clientY: number) => {
    const box = svgRef.current?.getBoundingClientRect(); if (!box?.width || !box.height) return null;
    const frac = vertical ? ((((clientY - box.top) / box.height) * H) - T) / (H - T - B) : ((((clientX - box.left) / box.width) * W) - L) / (W - L - R);
    return Math.max(1, Math.min(max, Math.round(frac * max)));
  };
  const setFrom = (clientX: number, clientY: number) => { const v = valueAt(clientX, clientY); if (v !== null && v !== reach) onReach(v); };
  const reachShare = reach === null ? 0 : shareWithin(main.cum, reach);
  const reachLabel = reach === null ? "" : `do ${reach} ${unit}: ${percent(reachShare)}`;
  const summaryText = lines.map((s) => `${s.label}: ${marks.map((m) => `do ${m} ${unit} ${percent(shareWithin(s.cum, m))}`).join(", ")}`).join("; ");
  const step = mv(2) - mv(0);
  const svg = <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={`${styles.chart} ${styles.slider} ${vertical ? styles.chartVertical : ""}`} role="slider" tabIndex={0}
    aria-orientation={orientation}
    aria-label={`Próg dojazdu: mapa pokaże obszar do wybranego czasu. Rozkład skumulowany (${label}). ${summaryText}.`}
    aria-valuemin={1} aria-valuemax={max} aria-valuenow={reach ?? undefined} aria-valuetext={reach === null ? "brak progu" : reachLabel}
    onPointerDown={(event) => { setDragging(true); event.currentTarget.setPointerCapture?.(event.pointerId); setFrom(event.clientX, event.clientY); }}
    onPointerMove={(event) => { if (dragging) setFrom(event.clientX, event.clientY); }}
    onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}
    onKeyDown={(event) => {
      // Strzałka „w stronę dłuższego dojazdu”: w prawo (poziomo) albo w dół (pionowo); obie strzałki tej osi działają.
      const more = vertical ? ["ArrowDown", "ArrowRight"] : ["ArrowRight", "ArrowUp"];
      const less = vertical ? ["ArrowUp", "ArrowLeft"] : ["ArrowLeft", "ArrowDown"];
      const dir = more.includes(event.key) ? 1 : less.includes(event.key) ? -1 : 0;
      if (dir) { event.preventDefault(); onReach(Math.max(1, Math.min(max, (reach ?? far) + dir))); }
      else if (event.key === "Escape" && reach !== null) onReach(null);
    }}>
    {[0, 25, 50, 75, 100].map((p) => <g key={p}>
      <line {...seg(pt(0, p), pt(max, p))} stroke={CHART_COLORS.grid} />
      {vertical
        ? <text x={mp(p)} y={T - 8} textAnchor={p === 0 ? "start" : p === 100 ? "end" : "middle"} className={styles.axisText}>{p}%</text>
        : <text x={L - 6} y={mp(p) + 4} textAnchor="end" className={styles.axisText}>{p}%</text>}
    </g>)}
    <line {...seg(pt(0, 0), pt(max, 0))} stroke={CHART_COLORS.borderStrong} strokeWidth={1.5} />
    {reach === null ? bands.map((band, k) => vertical
      ? <rect key={k} x={L - 9} y={band.lo} width={5} height={band.hi - band.lo} fill={band.color} />
      : <rect key={k} x={band.lo} y={H - B + 4} width={band.hi - band.lo} height={5} fill={band.color} />) : null}
    {Array.from({ length: max / 10 + 1 }, (_, k) => k * 10).map((v) => vertical
      ? <text key={v} x={L - 13} y={mv(v) + 4} textAnchor="end" className={styles.axisText}>{v === max ? `${v}+` : v}</text>
      : <text key={v} x={mv(v)} y={H - B + 22} textAnchor="middle" className={styles.axisText}>{v === max ? `${v}+` : v}</text>)}
    {vertical
      ? <text x={W - R} y={H - 4} textAnchor="end" className={styles.axisText}>{unit} do najbliższej placówki ↓</text>
      : <text x={W - R} y={H - 2} textAnchor="end" className={styles.axisText}>{unit} do najbliższej placówki</text>}
    <line {...seg(pt(far, 0), pt(far, 100))} stroke={CHART_COLORS.textSecondary} strokeDasharray="1 3" />
    {/* Podpis progu przy osi odsetka 0: linia rozkładu na tym progu jest zwykle daleko od osi. */}
    {vertical
      ? <text x={mp(0) + 4} y={mv(far) - 5} className={styles.axisText}>{far} {unit}</text>
      : <text x={mv(far) + 4} y={mp(0) - 6} className={styles.axisText}>{far} {unit}</text>}
    <polygon points={`${pt(0, 0).join(",")} ${pointsOf(main.cum)} ${pt(max, 0).join(",")}`} fill={CHART_COLORS.dataFaint} />
    {other && !other.change ? <polyline points={pointsOf(other.cum)} fill="none" stroke={otherStroke} strokeWidth={2} strokeDasharray="5 3" strokeLinejoin="round" /> : null}
    <polyline points={pointsOf(main.cum)} fill="none" stroke={CHART_COLORS.data} strokeWidth={2.2} strokeLinejoin="round" />
    {/* Stan po zmianie nad linią pierwotną: widać go także tam, gdzie linie prawie się pokrywają. */}
    {other?.change ? <polyline points={pointsOf(other.cum)} fill="none" stroke={otherStroke} strokeWidth={2} strokeLinejoin="round" /> : null}
    {showLabels && other ? [main, other].map((s) => {
      const higher = s.cum[gapAt] >= (s === main ? other : main).cum[gapAt];
      const [x, y] = pt(gapAt * 2, s.cum[gapAt]);
      return vertical
        ? <text key={s.key} x={x + (higher ? 6 : -6)} y={y + 4} textAnchor={higher ? "start" : "end"} className={seriesClass(s)}>{s.label}</text>
        : <text key={s.key} x={x + 6} y={y + (higher ? -8 : 16)} className={seriesClass(s)}>{s.label}</text>;
    }) : null}
    {/* Bez liczb na wykresie: wartości obu linii pokazuje dymek (DESIGN.md 6.3). */}
    {hover && !dragging ? <g pointerEvents="none">
      {reach === null ? <line {...seg(pt(hover.k * 2, 0), pt(hover.k * 2, 100))} stroke={CHART_COLORS.borderStrong} /> : null}
      {lines.map((s) => { const [cx, cy] = pt(hover.k * 2, s.cum[hover.k]); return <circle key={s.key} cx={cx} cy={cy} r={3.4} fill={CHART_COLORS.background}
        stroke={s === main ? CHART_COLORS.data : otherStroke} strokeWidth={1.8} />; })}
    </g> : null}
    {reach !== null ? <g pointerEvents="none">
      <line {...seg(pt(reach, 0), pt(reach, 100))} stroke={CHART_COLORS.dataStrong} strokeWidth={1.6} />
      <circle cx={pt(reach, reachShare)[0]} cy={pt(reach, reachShare)[1]} r={4.5} fill={CHART_COLORS.dataStrong} />
      {/* Uchwyt suwaka przy osi odsetka 0. */}
      {vertical
        ? <><rect x={L} y={mv(reach) - 7} width={16} height={14} rx={3} fill={CHART_COLORS.background} stroke={CHART_COLORS.dataStrong} strokeWidth={1.4} />
          <path d={`M${L + 4} ${mv(reach) - 2}h8M${L + 4} ${mv(reach) + 2}h8`} stroke={CHART_COLORS.dataStrong} strokeWidth={1.2} /></>
        : <><rect x={mv(reach) - 7} y={H - B - 16} width={14} height={16} rx={3} fill={CHART_COLORS.background} stroke={CHART_COLORS.dataStrong} strokeWidth={1.4} />
          <path d={`M${mv(reach) - 2} ${H - B - 12}v8M${mv(reach) + 2} ${H - B - 12}v8`} stroke={CHART_COLORS.dataStrong} strokeWidth={1.2} /></>}
    </g> : null}
    {Array.from({ length: DISTRIBUTION_BINS }, (_, i) => i + 1).map((k) => <rect key={k} fill="transparent"
      {...(vertical ? { x: L, y: mv(k * 2 - 2), width: W - L - R, height: step } : { x: mv(k * 2 - 2), y: T, width: step, height: H - T - B })}
      onMouseEnter={(event) => setHover({ k, anchor: elementBox(event.currentTarget) })} />)}
  </svg>;
  return <div ref={(node) => { wrapRef.current = node; if (!vertical) sizeRef(node); }} className={`${styles.chartWrap} ${vertical ? styles.chartWrapVertical : ""}`} onMouseLeave={() => setHover(null)}>
    {vertical ? <div ref={sizeRef} className={styles.chartBox}>{svg}</div> : svg}
    {hover && !dragging ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar">
      <TooltipHead title={`Do ${hover.k * 2} ${unit}`} context={`odsetek ${label}`} />
      <TooltipSection rows={lines.map((s) => ({ label: s.label, value: percent(s.cum[hover.k]) }))} />
    </ChartTooltip> : null}
    {other?.change ? <p className={styles.chartCompare}>
      <span><i style={{ background: CHART_COLORS.data }} />{main.label}</span>
      <span><i style={{ background: otherStroke }} />{other.label}</span>
      <span>do {far} {unit}: <b>{percent(shareWithin(main.cum, far))} → {percent(shareWithin(other.cum, far))}</b></span>
    </p> : null}
    <p className={styles.chartHint}>{reach === null
      ? "Kliknij albo przeciągnij po wykresie: mapa pokaże obszar do wybranego czasu."
      : <>Na mapie: obszar, z którego do najbliższej placówki jest najwyżej {reach} {unit} ({lines.length > 1
        ? lines.map((s) => `${s.label.toLowerCase()} ${percent(shareWithin(s.cum, reach))}`).join(", ") + ` ${label}`
        : `${percent(reachShare)} ${label}`}). <button type="button" className={styles.reachOff} onClick={() => onReach(null)}>Wyłącz próg ×</button></>}</p>
  </div>;
}

/**
 * Placówki i hospitalizacje w grupach kropek (z oddziałem, bez oddziału…) i łącznie. Grupy, których nie ma na mapie
 * przy wybranym „Gdzie rozliczone”, są przygaszone z dopiskiem. `valueLabel`: nagłówek kolumny (np. „Porody”); ostatnia kolumna:
 * udział grupy w hospitalizacjach (porodach) wszystkich placówek z tabeli.
 */
export function FacilityStatsTable({ question, stats, rel, valueLabel }: { question: WardQuestion; stats: FacilityStat[]; rel: WardRel; valueLabel: string }) {
  const labels = new Map(dotGroups(question, "all"));
  const visible = new Set(dotGroups(question, rel).map(([group]) => group));
  const total = stats.reduce((sum, stat) => ({ count: sum.count + stat.count, value: sum.value + stat.value }), { count: 0, value: 0 });
  return <table className={styles.statsTable}>
    <thead><tr><th scope="col">Placówki</th><th scope="col">Liczba</th><th scope="col">{valueLabel}</th><th scope="col">{valueLabel === "Porody" ? "% porodów" : "% hosp."}</th></tr></thead>
    <tbody>
      {stats.map((stat) => <tr key={stat.group} className={visible.has(stat.group) ? undefined : styles.statsHidden}>
        <th scope="row"><span className={styles.statsGroup}><i className={styles.legendDot} style={{ background: DOT_FILL[stat.group], borderColor: DOT_FILL[stat.group] }} />
          <span>{labels.get(stat.group)}{visible.has(stat.group) ? null : <small>nie na mapie przy „Na oddziale”</small>}</span></span></th>
        <td>{number(stat.count)}</td><td>{number(stat.value)}</td><td>{total.value ? percent((stat.value / total.value) * 100) : "–"}</td>
      </tr>)}
    </tbody>
    {stats.length > 1 ? <tfoot><tr><th scope="row">Łącznie</th><td>{number(total.count)}</td><td>{number(total.value)}</td><td>100%</td></tr></tfoot> : null}
  </table>;
}

/** Tyle ms karta czeka po zjechaniu myszą: przejście z przycisku na kartę przez odstęp jej nie zamyka. */
const CORNER_CLOSE_DELAY = 150;

/**
 * Panel schowany w lewym górnym rogu mapy: najechanie na przycisk (`label`) pokazuje kartę z tytułem, „?” i treścią, zjechanie
 * ją chowa. Kliknięcie nic nie przypina. Klawiatura: fokus pokazuje, wyjście z panelu i Esc chowają. Dotyk: stuknięcie pokazuje,
 * stuknięcie poza panelem chowa.
 */
export function MapCornerPanel({ label, title, help, actions, children }: { label: string; actions?: ReactNode; title: string; help: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const show = () => { clearTimeout(timer.current); setOpen(true); };
  const hide = (event: React.PointerEvent) => {
    if (event.pointerType === "touch") return;
    clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), CORNER_CLOSE_DELAY);
  };
  const hover = { onPointerEnter: show, onPointerLeave: hide };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey); document.addEventListener("pointerdown", onDown, true);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown, true); };
  }, [open]);
  return <div className={styles.cornerPanel} ref={root} onBlur={(event) => { if (event.relatedTarget && !root.current?.contains(event.relatedTarget)) setOpen(false); }}>
    <div className={styles.cornerButtons}>
      {actions}
      <button type="button" className={styles.cornerToggle} aria-expanded={open} aria-controls={id} {...hover} onFocus={show}>{label}</button>
    </div>
    {open ? <div id={id} className={styles.cornerCard} role="region" aria-label={title} {...hover}>
      <div className={styles.cornerHead}>
        <h3>{title} <InfoTip ariaLabel={`Objaśnienie: ${title}`} label={help} /></h3>
      </div>
      {children}
    </div> : null}
  </div>;
}

/**
 * Ranking pod mapą: jednostki z najdłuższym średnim dojazdem, w kolumnach (kolejność w dół kolumn).
 * Wiersz: nazwa, średni dojazd; w dopisku województwo (powiat gminy) i odsetek z dojazdem ponad próg.
 */
/** `before`: symulacja — średnia jednostki przed zmianą (pokazana, gdy różni się od obecnej). */
export function FarthestUnitsList({ rows, metric, before }: { rows: FarUnit[]; metric: WardMetric; before?: (kind: "gm" | "pw", index: number) => number | null }) {
  const unit = travelUnit(metric);
  return <ol className={styles.sideList}>
    {rows.map((row) => {
      const was = before?.(row.kind, row.index);
      const change = was !== null && was !== undefined && Math.abs(was - row.mean) >= 0.05 ? `przed zmianą ${number(was, 1)} ${unit}` : null;
      return <li key={`${row.kind}${row.index}`}>
      <span className={styles.sideName}>{row.name}<small>{[row.context, `${percent(row.farShare * 100)} ponad ${FAR_LIMIT[metric]} ${unit}`, change].filter(Boolean).join(" · ")}</small></span>
      <b>{number(row.mean, 1)} {unit}</b>
    </li>;
    })}
  </ol>;
}
