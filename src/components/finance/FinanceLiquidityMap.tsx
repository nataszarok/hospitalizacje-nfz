"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { HospitalLink } from "@/components/TableLinks";
import { CHART_COLORS, MAP_SCALE_INK, SEVERITY_COLORS } from "@/lib/chartPalette";
import { bucketOf, LIQUIDITY_BUCKETS, LIQUIDITY_DOT_RADIUS, liquidityDotRadius, type FinanceRow, type LiquidityRange } from "@/lib/financeReport";
import { formatCityName, formatPln } from "@/lib/formatters";
import { catalogFacilityDots } from "@/lib/hospitalCatalog";
import type { RegionsMap } from "@/lib/jgpCard";
import { hospitalHref } from "@/lib/portalLinks";
import type { CitiesMap } from "@/lib/regions";
import { loadCitiesMap, loadRegionsMap } from "@/lib/staticData";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import catalog from "@/components/hospitals/HospitalCatalog.module.css";
import { FinanceLegend, ratio } from "./FinanceCharts";
import styles from "./FinanceReport.module.css";

/**
 * Najwięcej szpitali w liście obok mapy. Lista jest przycięta do wysokości mapy (`useFitList`): widać tyle całych wierszy,
 * ile się mieści; na telefonie (lista pod tekstem, nad mapą) — 10 wierszy (CSS).
 */
const SIDE_ROWS = 30;

/**
 * Ukrywa (`visibility: hidden`) wiersze listy, które nie mieszczą się w całości w jej wysokości. Wiersze zostają w układzie,
 * więc pomiar nie zmienia położenia pozostałych. Bez ResizeObserver (testy) — wszystkie wiersze widoczne.
 */
function useFitList() {
  const ref = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const bottom = list.getBoundingClientRect().top + list.clientHeight;
      for (const item of Array.from(list.children) as HTMLElement[]) {
        item.style.visibility = item.getBoundingClientRect().bottom <= bottom + 1 ? "" : "hidden";
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(list);
    fit();
    return () => observer.disconnect();
  });
  return ref;
}

/** Legenda mapy: przykładowa płynność z każdego przedziału (od najgorszego). */
const LIQUIDITY_LEGEND = [
  { label: "poniżej 0,5", value: 0.25 }, { label: "0,5–1", value: 0.7 }, { label: "1–1,5", value: 1.2 }, { label: "1,5–2", value: 1.7 }, { label: "2 i więcej", value: 2 },
];

interface MapRow { key: string; city: string; latest: number; row: FinanceRow }

/**
 * Mapa płynności szpitali (układ i wygląd jak mapa katalogu `/szpitale`): kropka = szpital w mieście placówek, a gdy firma ma je w kilku miastach — siedziby,
 * placówki jednego miasta upakowane wokół jego punktu (`catalogFacilityDots`).
 * Oba znaki mówią o płynności bieżącej: **im niższa, tym większa kropka** (`liquidityDotRadius`, skala log)
 * i **tym ciemniejszy kolor** (`SEVERITY_COLORS`). Szpital z płynnością 2 i więcej ma najmniejszą, najjaśniejszą kropkę.
 * Kliknięcie kropki otwiera kartę szpitala. Kliknięcie pozycji legendy pokazuje tylko tę grupę płynności (reszta szara),
 * drugie kliknięcie tej samej pozycji wraca do wszystkich.
 * `range`: zakres skali promienia (domyślnie stały); mapa z suwakiem lat podaje zakres ze wszystkich lat (`liquidityRange`).
 * Zmiana roku przesuwa i zmienia kropki płynnie (przejście CSS `r`, `cx`, `cy`; klucz kropki = NIP).
 */
export function FinanceLiquidityMap({ rows, year, range = LIQUIDITY_DOT_RADIUS }: { rows: FinanceRow[]; year: string; range?: LiquidityRange }) {
  const router = useRouter();
  const [maps, setMaps] = useState<{ regions: RegionsMap; cities: CitiesMap } | null>(null);
  const [failed, setFailed] = useState(false);
  // Grupa płynności wybrana w legendzie (etykieta przedziału): pozostałe kropki szare, pod spodem.
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadRegionsMap(), loadCitiesMap()])
      .then(([regions, cities]) => { if (!cancelled) setMaps({ regions, cities }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  // `latest` = 1 / płynność (dodatnia, wyższa = gorzej: upakowanie miasta zaczyna od największej kropki); promień liczy płynność.
  const { dots, missing } = useMemo(() => {
    if (!maps) return { dots: [], missing: 0 };
    const mapRows: MapRow[] = rows.filter((r) => r.year.liquidity !== null && r.year.liquidity > 0)
      .map((row) => ({ key: row.hospital.nip, city: row.hospital.city, latest: 1 / row.year.liquidity!, row }));
    return catalogFacilityDots(mapRows, maps.cities.cities, (value) => liquidityDotRadius(1 / value, range));
  }, [maps, rows, range]);
  // Duże kropki pod spodem, małe na wierzchu (żadna nie znika pod większą).
  const ordered = useMemo(() => {
    const picked = (dot: (typeof dots)[number]) => pick !== null && bucketOf(LIQUIDITY_BUCKETS, dot.row.row.year.liquidity)?.label === pick ? 1 : 0;
    return [...dots].sort((a, b) => picked(a) - picked(b) || b.r - a.r);
  }, [dots, pick]);
  const [hover, setHover] = useState<{ row: FinanceRow; anchor: Box } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, height] = maps?.regions.viewBox ?? [1000, 946];
  const open = (row: FinanceRow) => {
    const href = row.hospital.regions[0] ? hospitalHref(row.hospital.regions[0], row.hospital.nip) : null;
    if (href) router.push(href);
  };

  // Tytuł, opis i lista najgorszych są w karcie (`DataCard layout="aside"`, `LowestLiquidityList`); tu sama mapa z legendą.
  return <div className={styles.mapBlock}>
      <div ref={wrapRef} className={catalog.mapWrap} onMouseLeave={() => setHover(null)}>
        {maps ? <svg className={catalog.map} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Mapa: płynność bieżąca szpitali w ${year} r.`}>
          {maps.regions.regions.map(([code, name, path]) => <path key={code} d={path} className={styles.mapRegion}><title>{name}</title></path>)}
          {ordered.map((dot) => {
            const { row } = dot.row;
            const bucket = bucketOf(LIQUIDITY_BUCKETS, row.year.liquidity);
            const level = bucket?.level ?? 4;
            const light = level >= 3;
            const off = pick !== null && bucket?.label !== pick;
            return <circle
              key={dot.row.key}
              cx={dot.x}
              cy={dot.y}
              r={dot.r}
              fill={off ? CHART_COLORS.dataNeutralFaint : SEVERITY_COLORS[level]}
              stroke={off ? CHART_COLORS.background : light ? CHART_COLORS.dataMid : MAP_SCALE_INK.outline}
              strokeWidth={light ? 1 : 1.2}
              className={`${styles.mapDot} ${off ? styles.mapDotOff : ""}`}
              role="button"
              tabIndex={0}
              aria-label={`${row.hospital.name}, ${formatCityName(row.hospital.city)}: płynność ${ratio(row.year.liquidity)}`}
              onClick={() => open(row)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(row); } }}
              onMouseEnter={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
              onMouseLeave={() => setHover(null)}
              onFocus={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
              onBlur={() => setHover(null)}
            />;
          })}
        </svg> : <div className={catalog.mapPlaceholder} role="status" aria-label={failed ? undefined : "Wczytywanie mapy"}>{failed ? "Nie udało się wczytać mapy." : null}</div>}
        {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef}>
          <TooltipHead title={hover.row.hospital.name} context={`${formatCityName(hover.row.hospital.city)} · ${hover.row.hospital.level}`} />
          <TooltipLines lines={[
            <>Płynność bieżąca: <b>{ratio(hover.row.year.liquidity)}</b></>,
            <>Luka płynności: <b>{hover.row.year.liquidityGap ? formatPln(hover.row.year.liquidityGap) : "brak"}</b></>,
            <>Przychody: {hover.row.year.revenue === null ? "—" : formatPln(hover.row.year.revenue)}</>,
            hover.row.hospital.regions.length ? "Kliknij, aby otworzyć kartę szpitala" : "Szpital bez karty",
          ]} />
        </ChartTooltip> : null}
        {/* Jedna legenda na oba znaki: kolor i wielkość kropki dla przykładowej płynności z każdego przedziału. */}
        <FinanceLegend selected={pick} onSelect={setPick} items={LIQUIDITY_LEGEND.map(({ label, value }) => {
          const level = bucketOf(LIQUIDITY_BUCKETS, value)?.level ?? 4;
          return { label, color: SEVERITY_COLORS[level], ring: level >= 3, size: Math.max(8, liquidityDotRadius(value, range) * 1.2) };
        })} />
      </div>
      {missing ? <p className={catalog.mapNote}>{missing} szpitali bez punktu: miejscowość spoza słownika.</p> : null}
  </div>;
}

/** Szpitale z najniższą płynnością (płynność poniżej 1), od najgorszego: lista obok mapy płynności. */
export function LowestLiquidityList({ rows }: { rows: FinanceRow[] }) {
  const worst = useMemo(() => rows.filter((r) => r.year.liquidity !== null && r.year.liquidity < 1).sort((a, b) => a.year.liquidity! - b.year.liquidity!), [rows]);
  const listRef = useFitList();
  return <aside className={`${catalog.mapSide} ${styles.lowest}`} aria-label="Najniższa płynność">
        <h4>Najniższa płynność</h4>
        <ol ref={listRef} className={`${catalog.mapList} ${styles.lowestList}`}>
          {worst.slice(0, SIDE_ROWS).map((r) => <li key={r.hospital.nip}>
            {r.hospital.regions[0]
              ? <HospitalLink owNfz={r.hospital.regions[0]} nip={r.hospital.nip} title={r.hospital.name}>{r.hospital.name}</HospitalLink>
              : <span title={r.hospital.name}>{r.hospital.name}</span>}
            <b title={`Luka płynności: ${formatPln(r.year.liquidityGap ?? 0)}`}>{ratio(r.year.liquidity)}</b>
          </li>)}
        </ol>
  </aside>;
}
