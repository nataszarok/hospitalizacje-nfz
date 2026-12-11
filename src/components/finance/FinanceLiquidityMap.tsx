"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { HospitalLink } from "@/components/TableLinks";
import { CHART_COLORS, SEVERITY_COLORS } from "@/lib/chartPalette";
import { bucketOf, LIQUIDITY_BUCKETS, LIQUIDITY_DOT_RADIUS, liquidityDotRadius, type FinanceRow } from "@/lib/financeReport";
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

/** Szpitale z największą luką płynności w panelu obok mapy. */
const SIDE_ROWS = 10;

interface MapRow { key: string; city: string; latest: number; row: FinanceRow }

/**
 * Mapa płynności szpitali (układ i wygląd jak mapa katalogu `/szpitale`): kropka = szpital w mieście siedziby,
 * placówki jednego miasta upakowane wokół jego punktu (`catalogFacilityDots`).
 * Oba znaki mówią o problemie: **większa kropka = większa luka płynności w złotych** (zobowiązania krótkoterminowe ponad aktywa
 * obrotowe; szpital z płynnością ≥ 1 ma najmniejszą kropkę), **ciemniejszy kolor = niższa płynność bieżąca** (`SEVERITY_COLORS`).
 * Kliknięcie kropki otwiera kartę szpitala.
 */
export function FinanceLiquidityMap({ rows, year }: { rows: FinanceRow[]; year: string }) {
  const router = useRouter();
  const [maps, setMaps] = useState<{ regions: RegionsMap; cities: CitiesMap } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadRegionsMap(), loadCitiesMap()])
      .then(([regions, cities]) => { if (!cancelled) setMaps({ regions, cities }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const maxGap = useMemo(() => Math.max(1, ...rows.map((r) => r.year.liquidityGap ?? 0)), [rows]);
  // `latest` = luka + 1 (dodatnia: każdy szpital z danymi ma kropkę); promień liczy luka.
  const { dots, missing } = useMemo(() => {
    if (!maps) return { dots: [], missing: 0 };
    const mapRows: MapRow[] = rows.filter((r) => r.year.liquidity !== null).map((row) => ({ key: row.hospital.nip, city: row.hospital.city, latest: (row.year.liquidityGap ?? 0) + 1, row }));
    return catalogFacilityDots(mapRows, maps.cities.cities, (value) => liquidityDotRadius(value - 1, maxGap));
  }, [maps, rows, maxGap]);
  // Duże kropki pod spodem, małe na wierzchu (żadna nie znika pod większą).
  const ordered = useMemo(() => [...dots].sort((a, b) => b.r - a.r), [dots]);
  const worst = useMemo(() => rows.filter((r) => (r.year.liquidityGap ?? 0) > 0).sort((a, b) => b.year.liquidityGap! - a.year.liquidityGap!), [rows]);
  const [hover, setHover] = useState<{ row: FinanceRow; anchor: Box } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, height] = maps?.regions.viewBox ?? [1000, 946];
  const open = (row: FinanceRow) => {
    const href = row.hospital.regions[0] ? hospitalHref(row.hospital.regions[0], row.hospital.nip) : null;
    if (href) router.push(href);
  };

  return <section className={catalog.mapCard} aria-labelledby="finanse-mapa">
    <h3 id="finanse-mapa" className={styles.cardTitle}>Gdzie są szpitale z problemem płynności?</h3>
    <div className={catalog.mapGrid}>
      <div ref={wrapRef} className={catalog.mapWrap} onMouseLeave={() => setHover(null)}>
        {maps ? <svg className={catalog.map} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Mapa: płynność bieżąca szpitali w ${year} r.`}>
          {maps.regions.regions.map(([code, name, path]) => <path key={code} d={path} className={styles.mapRegion}><title>{name}</title></path>)}
          {ordered.map((dot) => {
            const { row } = dot.row;
            const level = bucketOf(LIQUIDITY_BUCKETS, row.year.liquidity)?.level ?? 4;
            const light = level >= 3;
            return <circle
              key={dot.row.key}
              cx={dot.x}
              cy={dot.y}
              r={dot.r}
              fill={SEVERITY_COLORS[level]}
              stroke={light ? CHART_COLORS.dataMid : CHART_COLORS.background}
              strokeWidth={light ? 1 : 1.2}
              className={styles.mapDot}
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
        <FinanceLegend items={LIQUIDITY_BUCKETS.map((b) => ({ label: `płynność ${b.label}`, color: SEVERITY_COLORS[b.level], ring: b.level >= 3 }))} />
        {/* Klucz wielkości: luka płynności w złotych (bez luki — najmniejsza kropka). */}
        <FinanceLegend items={[
          { label: "bez luki płynności", color: SEVERITY_COLORS[4], ring: true, size: LIQUIDITY_DOT_RADIUS.min * 2 },
          { label: `luka ${formatPln(maxGap / 4)}`, color: SEVERITY_COLORS[1], size: liquidityDotRadius(maxGap / 4, maxGap) * 2 },
          { label: `luka ${formatPln(maxGap)}`, color: SEVERITY_COLORS[1], size: LIQUIDITY_DOT_RADIUS.max * 2 },
        ]} />
      </div>
      <aside className={catalog.mapSide} aria-label="Największa luka płynności">
        <h3>Największa luka płynności</h3>
        <p className={catalog.mapNote}>{worst.length} {worst.length === 1 ? "szpital ma" : "szpitali ma"} zobowiązania krótkoterminowe większe niż aktywa obrotowe.</p>
        <ol className={catalog.mapList}>
          {worst.slice(0, SIDE_ROWS).map((r) => <li key={r.hospital.nip}>
            {r.hospital.regions[0]
              ? <HospitalLink owNfz={r.hospital.regions[0]} nip={r.hospital.nip} title={r.hospital.name}>{r.hospital.name}</HospitalLink>
              : <span title={r.hospital.name}>{r.hospital.name}</span>}
            <b>{formatPln(r.year.liquidityGap!)}</b>
          </li>)}
        </ol>
      </aside>
    </div>
    <p className={catalog.mapNote}>
      Kropka: szpital w mieście siedziby (sprawozdanie obejmuje wszystkie jego placówki). Kolor: płynność bieżąca, czyli aktywa obrotowe
      podzielone przez zobowiązania krótkoterminowe — im ciemniej, tym gorzej. Wielkość: luka płynności, czyli o ile zobowiązania
      krótkoterminowe przewyższają aktywa obrotowe (w złotych) — im większa kropka, tym większy problem; szpitale bez luki mają najmniejszą kropkę.
      Bilans na 31 grudnia {year} r.{missing ? ` ${missing} szpitali bez punktu: siedziba spoza słownika miast.` : ""}
    </p>
  </section>;
}
