"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { CityShares } from "@/components/CityShares";
import { InfoTip } from "@/components/InfoTip";
import { RegionMap } from "@/components/jgp/RegionMap";
import { ProviderLink } from "@/components/TableLinks";
import { areaLabel, areaToValue, inArea, MAX_AREAS, type AnalysisArea } from "@/lib/area";
import { CHART_COLORS, REGION_PICK_COLORS } from "@/lib/chartPalette";
import { formatCityName } from "@/lib/formatters";
import { areaScaleColor, cartogramCells, scaleColor, type CartogramCell, type RegionsMap } from "@/lib/jgpCard";
import {
  cityProviders, citySection, DOT_SCALE_FLOOR, DOT_VALUE_FLOOR, dotRadius, dotScaleMax, FIXED_DOT_MAX, FIXED_DOT_SCALE, FIXED_REGION_SCALE, fixedScalePosition, median, cityYearPoints, cityYearTotals, facilityDots, facilityYearDeaths, facilityYearTotals, MIN_FACILITY_HOSPITALIZATIONS, regionalBreakdown,
  type CitiesMap, type CityProviderRow, type CityYearPoint, type FacilityDot, type FacilityYearsIndex, type FacilityYearsSection, type RegionRow,
} from "@/lib/regions";
import {
  loadCitiesMap, loadFacilityYearsIndex, loadFacilityYearsSection, loadRegionsMap, loadStaticDataset, loadTrends,
  type StaticDataset, type TrendsDataset,
} from "@/lib/staticData";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import type { EstimationMethod } from "@/lib/types";
import jgp from "@/components/jgp/JgpPage.module.css";
import styles from "./Explorer.module.css";

const integer = (value: number) => Math.round(value).toLocaleString("pl-PL");
const deathsWord = (n: number) => n === 1 ? "zgon" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "zgony" : "zgonów";
const decimal = (value: number) => value.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const CITY_LIMIT = 15;
// Skala wielkości kropek jest wspólna z mapą katalogu szpitali (`src/lib/regions.ts`).
export { DOT_SCALE_FLOOR, DOT_VALUE_FLOOR, MAX_DOT, dotRadius, dotScaleMax } from "@/lib/regions";
/** Przezroczystość kropek spoza wybranych obszarów. */
const DOT_OUTSIDE_OPACITY = 0.3;

export type MapMode = "regions" | "cities";

export type RegionViewProps = {
  productCodes: string[];
  /** Rok mapy i tabeli (oś czasu w panelu po lewej). */
  year: string;
  method: EstimationMethod;
  /** Obszary analizy (do 5); kliknięcie województwa dodaje je albo usuwa. */
  areas?: AnalysisArea[];
  onAreasChange?: (areas: AnalysisArea[]) => void;
  /** Mapa na start: województwa (eksplorator) albo placówki i miasta (np. artykuł). */
  initialMode?: MapMode;
  /** Sama mapa z legendą pod mapą i przełącznikiem województwa / miasta: bez tytułu karty i tabeli obok (np. artykuł z osią lat nad mapą). */
  mapOnly?: boolean;
  /**
   * Skala mapy: „fixed” (eksplorator) — stałe granice koloru i wielkości, te same dla każdego wyboru grup i roku (`FIXED_REGION_SCALE`);
   * „period” (karta grupy) — kolor województw wobec średniej Polski z całego okresu, ½–2 ×, wspólna dla lat;
   * „yearSd” — wobec średniej województw (i placówek na mapie miast) w roku mapy, granice ±2 odchylenia standardowe
   * (różnice w danym roku).
   */
  regionScale?: "fixed" | "period" | "yearSd";
  /** Legenda mapy (wielkość i kolor); bez niej opis skali musi być w podpisie mapy. */
  legend?: boolean;
  /**
   * Tryb mapy sterowany z zewnątrz (np. karta JGP ma własny przełącznik „Województwa / Miasta” w nagłówku sekcji);
   * wtedy mapa `mapOnly` nie rysuje swojego przełącznika.
   */
  mode?: MapMode;
  /** Wybór w przełączniku „Województwa / Miasta”; razem z `mode` strona trzyma tryb u siebie (np. w adresie). */
  onModeChange?: (mode: MapMode) => void;
  /** Sama mapa bez ramki karty eksploratora (mapa osadzona w sekcji innej karty). */
  embedded?: boolean;
};


/**
 * Położenie na skali koloru (−1 = odniesienie / `span`, 0 = odniesienie, 1 = `span` × odniesienie).
 * Województwa: `span` 2. Placówki: `DOT_SPAN` 4 — wielkości placówek różnią się o rzędy wielkości, więc przy ½–2 ×
 * większość kropek miała skrajny kolor (H52 2024: 93 ze 159; przy ¼–4 ×: 28).
 */
const scalePosition = (value: number, reference: number, span = 2) => value > 0 && reference > 0 ? Math.max(-1, Math.min(1, Math.log2(value / reference) / Math.log2(span))) : -1;
const DOT_SPAN = 4;

const NO_AREAS: AnalysisArea[] = [];

/**
 * Widok „Gdzie”: mapa jak na karcie grupy JGP w wybranym roku z osią czasu (suwak, odtwarzanie).
 * Województwa: kolor = hospitalizacje na 100 tys. mieszkańców, obok tabela województw.
 * Miasta: kropka na placówkę przy jej mieście (pole = hospitalizacje), obok tabela miast; kliknięcie pokazuje placówki miasta.
 * Kilka grup = ich suma. Skale są wspólne dla wszystkich lat, a w eksploratorze także dla każdego wyboru grup (`regionScale="fixed"`). Wybrane obszary mają kolory wyróżnień (jak na wykresach Kto leczy, Tryb przyjęcia).
 */
export function RegionView({ productCodes, year, method, areas = NO_AREAS, onAreasChange, initialMode = "regions", mapOnly = false, regionScale = "period", legend = true, mode: controlledMode, onModeChange, embedded = false }: RegionViewProps) {
  const [data, setData] = useState<{ trends: TrendsDataset; dataset: StaticDataset; regionsMap: RegionsMap; citiesMap: CitiesMap; facilityIndex: FacilityYearsIndex } | null>(null);
  const [sections, setSections] = useState<{ key: string; files: FacilityYearsSection[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ownMode, setOwnMode] = useState<MapMode>(initialMode);
  const mode = controlledMode ?? ownMode;
  const setMode = (next: MapMode) => { setOwnMode(next); onModeChange?.(next); };
  const [focus, setFocus] = useState<{ city: string; facility?: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadTrends(), loadStaticDataset(year), loadRegionsMap(), loadCitiesMap(), loadFacilityYearsIndex()])
      .then(([trends, dataset, regionsMap, citiesMap, facilityIndex]) => { if (!cancelled) setData({ trends, dataset, regionsMap, citiesMap, facilityIndex }); })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Błąd pobierania danych."); });
    return () => { cancelled = true; };
  }, [year]);

  // Pliki placówek: tylko sekcje katalogu JGP wybranych grup.
  const sectionKey = useMemo(() => {
    if (!data) return "";
    const jgpCodes = new Map(data.trends.products.map(([code, jgpCode]) => [code, jgpCode]));
    return [...new Set(productCodes.map((code) => citySection(jgpCodes.get(code))))].sort().join(",");
  }, [data, productCodes]);
  useEffect(() => {
    if (!sectionKey) return;
    let cancelled = false;
    Promise.all(sectionKey.split(",").map(loadFacilityYearsSection))
      .then((files) => { if (!cancelled) setSections({ key: sectionKey, files }); })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Błąd pobierania danych placówek."); });
    return () => { cancelled = true; };
  }, [sectionKey]);

  const years = useMemo(() => data?.trends.years ?? [], [data]);
  const yearIndex = years.includes(year) ? years.indexOf(year) : years.length - 1;
  const mapYear = years[yearIndex] ?? year;
  // Szerokość mapy w pikselach: legenda wielkości rysuje kropki w tej samej skali co mapa (viewBox o szerokości 1000).
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapWidth, setMapWidth] = useState(0);
  useEffect(() => {
    const element = mapRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setMapWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [data, mode]);

  // Województwa we wszystkich latach; środek skali = średnia Polski z całego okresu (kolor porównywalny między latami).
  const regionYears = useMemo(() => data && productCodes.length
    ? years.map((y) => regionalBreakdown(data.trends, productCodes, y, method, data.dataset.regions, data.dataset.populations))
    : [], [data, years, productCodes, method]);
  const regionReference = useMemo(() => {
    const nationals = regionYears.map((rows) => {
      const people = rows.reduce((sum, row) => sum + row.population, 0);
      return people ? (rows.reduce((sum, row) => sum + row.hospitalizations, 0) / people) * 100_000 : 0;
    }).filter((value) => value > 0);
    return nationals.length ? nationals.reduce((sum, value) => sum + value, 0) / nationals.length : 0;
  }, [regionYears]);

  const facilityTotals = useMemo(() => data && sections?.key === sectionKey
    ? facilityYearTotals(data.facilityIndex, sections.files, productCodes, method)
    : null, [data, sections, sectionKey, productCodes, method]);
  // Skala wielkości wspólna dla lat: największa wartość placówki w całym okresie.
  const maxFacility = useMemo(() => facilityTotals ? Math.max(0, ...[...facilityTotals.values()].flat()) : 0, [facilityTotals]);
  const fixed = regionScale === "fixed";
  const scaleMax = fixed ? FIXED_DOT_MAX : dotScaleMax(maxFacility);
  const facilityDeaths = useMemo(() => data && sections?.key === sectionKey
    ? facilityYearDeaths(data.facilityIndex, sections.files, productCodes, method)
    : undefined, [data, sections, sectionKey, productCodes, method]);
  const dots = useMemo(() => data && facilityTotals
    ? facilityDots(data.facilityIndex, facilityTotals, data.citiesMap, yearIndex, (value) => dotRadius(Math.min(value, scaleMax), scaleMax), facilityDeaths)
    : null, [data, facilityTotals, yearIndex, scaleMax, facilityDeaths]);
  // Środek skali koloru kropek: mediana placówek na mapie w roku mapy (osobno dla każdego roku).
  const dotMedian = useMemo(() => median((dots ?? []).map((dot) => dot.hospitalizations)), [dots]);
  // Skala „yearSd” dla kropek: średnia i odchylenie standardowe placówek na mapie w roku mapy.
  const dotStats = useMemo(() => {
    const values = (dots ?? []).map((dot) => dot.hospitalizations);
    const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
    const sd = values.length ? Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) : 0;
    return { mean, sd };
  }, [dots]);
  const cityYear = useMemo(() => data && facilityTotals
    ? cityYearPoints(cityYearTotals(data.facilityIndex, facilityTotals), data.citiesMap, yearIndex)
    : null, [data, facilityTotals, yearIndex]);

  if (error) return <div className="alert">{error}</div>;
  if (!productCodes.length) return <div className="empty-chart">Wybierz co najmniej jeden produkt.</div>;
  if (!data) return <div className="empty-chart">Ładowanie danych…</div>;

  const reference = { regions: data.dataset.regions.map(([owNfz, name]) => ({ owNfz, name })) };
  // Kolor obszaru = jego pozycja na liście (jak na wykresach Kto leczy i Tryb przyjęcia).
  const areaColor = (area: AnalysisArea) => REGION_PICK_COLORS[areas.findIndex((item) => areaToValue(item) === areaToValue(area)) % REGION_PICK_COLORS.length];
  const regionAreas = areas.filter((area): area is Extract<AnalysisArea, { kind: "region" }> => area.kind === "region");
  const toggleRegion = (ow: string) => {
    if (!onAreasChange) return;
    const selected = regionAreas.some((area) => area.owNfz === ow);
    if (selected) onAreasChange(areas.filter((area) => !(area.kind === "region" && area.owNfz === ow)));
    else if (areas.length < MAX_AREAS) onAreasChange([...areas, { kind: "region", owNfz: ow }]);
  };
  const rows = regionYears[yearIndex] ?? [];
  const { cells: yearCells } = cartogramCells(rows);
  // Skala „yearSd”: średnia i odchylenie standardowe wskaźnika województw w roku mapy (bez ważenia ludnością).
  const yearValues = yearCells.map((cell) => cell.per100k);
  const yearMean = yearValues.length ? yearValues.reduce((sum, value) => sum + value, 0) / yearValues.length : 0;
  const yearSd = yearValues.length ? Math.sqrt(yearValues.reduce((sum, value) => sum + (value - yearMean) ** 2, 0) / yearValues.length) : 0;
  const sdPosition = (value: number) => yearSd > 0 ? Math.max(-1, Math.min(1, (value - yearMean) / (2 * yearSd))) : 0;
  const cells: CartogramCell[] = yearCells.map((cell) => ({ ...cell, position: fixed ? fixedScalePosition(cell.per100k, FIXED_REGION_SCALE) : regionScale === "yearSd" ? sdPosition(cell.per100k) : scalePosition(cell.per100k, regionReference) }));
  const range = years.length > 1 ? `${years[0]}–${years.at(-1)}` : mapYear;
  const mapHelp = mode === "regions"
    ? `Hospitalizacje na 100 tys. mieszkańców województwa${fixed ? ", suma wybranych grup" : ""}. ${fixed
      ? `Skala koloru jest stała: ta sama dla każdego wyboru grup i każdego roku, od ${FIXED_REGION_SCALE[0]} i mniej, przez ${FIXED_REGION_SCALE[1]} w środku, do ${FIXED_REGION_SCALE[2]} i więcej (logarytmiczna). Każda dodana grupa zwiększa sumę, więc mapa ciemnieje.`
      : `Kolor względem średniej Polski z lat ${range} (${decimal(regionReference)}), wspólny dla wszystkich lat.`} Województwo to oddział NFZ, w którym świadczeniodawca rozlicza hospitalizacje, nie miejsce zamieszkania pacjenta. Kliknij województwo, aby dodać je do obszaru analizy (do ${MAX_AREAS} obszarów) albo usunąć.`
    : `Kropka = placówka z co najmniej ${MIN_FACILITY_HOSPITALIZATIONS} hospitalizacjami wybranych grup w roku; placówki jednego miasta są zebrane wokół jego punktu, a kropki sąsiednich miast są rozsunięte. Pole kropki = liczba hospitalizacji (kropka 4 × większa w polu = 4 × więcej hospitalizacji). ${fixed
      ? `Skale są stałe, te same dla każdego wyboru grup i każdego roku: wielkość rośnie do ${integer(FIXED_DOT_MAX)} hospitalizacji, kolor ciemnieje od ${FIXED_DOT_SCALE[0]} do ${integer(FIXED_DOT_SCALE[2])} hospitalizacji (logarytmicznie). Kilka grup = ich suma.`
      : `Skala jest wspólna dla lat ${range}: kończy się na największej wartości placówki w tych latach, ale nie niżej niż ${integer(DOT_SCALE_FLOOR)}, więc w małej grupie kropki są małe. Kolor = hospitalizacje placówki wobec mediany placówek na mapie w roku ${mapYear} (${integer(dotMedian)}), od ¼ × do 4 ×; mediana jest liczona osobno dla każdego roku, więc kolor pokazuje pozycję placówki w danym roku.`} Wybrane obszary mają obwódkę w swoim kolorze. Placówka z oddziałami w kilku miastach ma jedną kropkę; dymek pokazuje udziały miast. Kliknij kropkę, aby zobaczyć placówki miasta.`;

  return <div className={embedded ? undefined : styles.viewStack}>
    <section className={embedded ? undefined : styles.card} {...(mapOnly ? { "aria-label": "Mapa placówek" } : { "aria-labelledby": "region-map" })}>
      {mapOnly ? controlledMode ? null : <div className={styles.mapOnlyBar}>
        <div className={styles.modeToggle} role="group" aria-label="Mapa">
          <button type="button" aria-pressed={mode === "regions"} onClick={() => setMode("regions")}>Województwa</button>
          <button type="button" aria-pressed={mode === "cities"} onClick={() => setMode("cities")}>Miasta</button>
        </div>
      </div> : <div className={styles.cardHeader}>
        <h2 id="region-map" className={styles.cardTitle}>
          {mode === "regions" ? "Województwa na 100 tys. mieszkańców" : "Placówki i miasta"}
          <InfoTip label={mapHelp} ariaLabel="Jak czytać mapę" />
        </h2>
        <div className={styles.modeToggle} role="group" aria-label="Mapa">
          <button type="button" aria-pressed={mode === "regions"} onClick={() => setMode("regions")}>Województwa</button>
          <button type="button" aria-pressed={mode === "cities"} onClick={() => setMode("cities")}>Miasta</button>
        </div>
      </div>}
      <div className={mapOnly ? undefined : styles.mapLayout}>
        <div className={styles.mapColumn}>
          {/* Szerokość mapy z wysokości okna (`--map-aspect`): mapa z nagłówkiem karty mieści się na ekranie. */}
          <div ref={mapRef} className={`${styles.mapFrame} ${mapOnly ? styles.mapFrameLegendBelow : ""}`} style={{ "--map-aspect": data.regionsMap.viewBox[0] / data.regionsMap.viewBox[1] } as CSSProperties}>
            {mode === "regions"
              ? <RegionMap map={data.regionsMap} cells={cells} regions={regionAreas.map((area) => area.owNfz)} onToggle={toggleRegion} colors={regionAreas.map(areaColor)} />
              : dots
                ? <FacilityMap
                  map={data.regionsMap}
                  dots={dots}
                  mapYear={mapYear}
                  areas={areas}
                  areaColor={areaColor}
                  median={dotMedian}
                  position={fixed ? (value) => fixedScalePosition(value, FIXED_DOT_SCALE) : regionScale === "yearSd" ? (value) => dotStats.sd > 0 ? Math.max(-1, Math.min(1, (value - dotStats.mean) / (2 * dotStats.sd))) : 0 : undefined}
                  regionName={(ow) => reference.regions.find((region) => region.owNfz === ow)?.name ?? ow}
                  focus={focus}
                  onSelect={(dot) => { if (!mapOnly) setFocus({ city: dot.city, facility: dot.facility }); }}
                />
                : <div className="empty-chart">Ładowanie danych placówek…</div>}
            {/* Legenda w pustym lewym dolnym rogu prostokąta mapy (na wąskim ekranie pod mapą); `legend={false}` — bez legendy (opis w podpisie). */}
            {legend ? <MapLegend
              mode={mode}
              fixed={fixed}
              range={range}
              sdScale={regionScale === "yearSd" ? { year: mapYear, mean: yearMean, sd: yearSd } : undefined}
              max={maxFacility}
              scaleMax={scaleMax}
              dotMedian={dotMedian}
              dotSdScale={regionScale === "yearSd" ? { year: mapYear, ...dotStats } : undefined}
              scale={mapWidth / data.regionsMap.viewBox[0]}
            /> : null}
          </div>
          {/* Obszary pod mapą: lista do 5 pozycji nie mieści się w rogu mapy. */}
          <AreaLegend areas={mode === "regions" ? regionAreas : areas} areaColor={areaColor} reference={reference} />
        </div>
        {mapOnly ? null : mode === "regions"
          ? <RegionTable year={mapYear} rows={rows} areas={regionAreas} areaColor={areaColor} onToggle={onAreasChange ? toggleRegion : undefined} />
          : focus && cityYear
            ? <CityProviders
              city={focus.city}
              facility={focus.facility === undefined ? undefined : data.facilityIndex.facilities[focus.facility]}
              year={mapYear}
              point={cityYear.points.find((point) => point.city === focus.city)}
              productCodes={productCodes}
              method={method}
              onBack={() => setFocus(null)}
              onAddArea={onAreasChange && areas.length < MAX_AREAS && !areas.some((area) => area.kind === "city" && area.city === focus.city)
                ? () => onAreasChange([...areas, { kind: "city", city: focus.city }])
                : undefined}
            />
            : cityYear ? <CityTable year={mapYear} cityYear={cityYear} areas={areas} areaColor={areaColor} onShowCity={(city) => setFocus({ city })} /> : null}
      </div>
    </section>
  </div>;
}

/** Legenda wybranych obszarów (obwódka w kolorze obszaru); bez obszarów nic. */
function AreaLegend({ areas, areaColor, reference }: { areas: AnalysisArea[]; areaColor: (area: AnalysisArea) => string; reference: Parameters<typeof areaLabel>[1] }) {
  if (!areas.length) return null;
  return <div className={styles.legendGroup}>
    <div className={styles.legendTitle}>Obszary</div>
    <ul className={styles.legendItems}>
      {areas.map((area) => <li key={areaToValue(area)}><i className={styles.legendRing} style={{ borderColor: areaColor(area) }} aria-hidden />{areaLabel(area, reference)}</li>)}
    </ul>
  </div>;
}

/** Zaokrąglenie wartości legendy do 1, 2 albo 5 × potęga 10. */
function niceValue(value: number): number {
  if (value <= 0) return 0;
  const power = 10 ** Math.floor(Math.log10(value));
  return [5, 2, 1].map((step) => step * power).find((candidate) => candidate <= value) ?? power;
}

/**
 * Legenda mapy w jednym układzie: grupy z nagłówkiem, w lewym dolnym rogu mapy (obszary: `AreaLegend` pod mapą).
 * Województwa: skala koloru. Placówki: wielkość i kolory — kropki w skali mapy
 * (`scale` = piksele na jednostkę mapy), więc kropka legendy ma rozmiar kropki na mapie.
 */
function MapLegend({ mode, fixed, range, sdScale, dotSdScale, max, scaleMax, dotMedian, scale }: {
  mode: MapMode;
  /** Stała skala koloru i wielkości (eksplorator). */
  fixed: boolean;
  range: string;
  /** Skala ±2 odchylenia standardowe wokół średniej województw w roku mapy (zamiast ½–2 × średniej okresu). */
  sdScale?: { year: string; mean: number; sd: number };
  /** Największa wartość placówki (wartości kropek legendy). */
  max: number;
  /** Koniec skali wielkości (`dotScaleMax`). */
  scaleMax: number;
  /** Mediana placówek w roku mapy (środek skali koloru kropek). */
  dotMedian: number;
  /** Skala kropek ±2 odchylenia standardowe wokół średniej placówek w roku mapy (zamiast ¼–4 × mediany). */
  dotSdScale?: { year: string; mean: number; sd: number };
  scale: number;
}) {
  if (mode === "regions" && sdScale) return <div className={styles.mapLegend}>
    <div className={styles.legendGroup}>
      <div className={styles.legendTitle}>Na 100 tys. mieszkańców wobec średniej województw {sdScale.year} ({decimal(sdScale.mean)})</div>
      <div className={styles.legendScale}>
        <span>−2 SD ({decimal(Math.max(0, sdScale.mean - 2 * sdScale.sd))})</span>
        <i style={{ background: `linear-gradient(90deg, ${scaleColor(-1)}, ${scaleColor(0)}, ${scaleColor(1)})` }} aria-hidden />
        <span>+2 SD ({decimal(sdScale.mean + 2 * sdScale.sd)})</span>
      </div>
    </div>
  </div>;
  if (mode === "regions" && fixed) return <div className={styles.mapLegend}>
    <div className={styles.legendGroup}>
      <div className={styles.legendTitle}>Na 100 tys. mieszkańców, skala stała</div>
      <FixedScale scale={FIXED_REGION_SCALE} />
    </div>
  </div>;
  if (mode === "regions") return <div className={styles.mapLegend}>
    <div className={styles.legendGroup}>
      <div className={styles.legendTitle}>Na 100 tys. mieszkańców wobec średniej {range}</div>
      <div className={styles.legendScale}>
        <span>½ ×</span>
        <i style={{ background: `linear-gradient(90deg, ${scaleColor(-1)}, ${scaleColor(0)}, ${scaleColor(1)})` }} aria-hidden />
        <span>2 ×</span>
      </div>
    </div>
  </div>;
  // Wartości poniżej progu mają jedną wielkość: legenda kończy się pozycją „≤ 25”.
  const sizes = (fixed ? [FIXED_DOT_MAX, 1000, 200] : [...new Set([niceValue(max), niceValue(max / 4), niceValue(max / 16)])]).filter((value) => value > DOT_VALUE_FLOOR);
  sizes.push(DOT_VALUE_FLOOR);
  return <div className={`${styles.mapLegend} ${styles.mapLegendCities}`}>
    <div className={styles.legendGroup}>
      <div className={styles.legendTitle}>Wielkość: hospitalizacje</div>
      <ul className={styles.legendSizes}>
        {sizes.map((value) => {
          const r = Math.max(1.5, dotRadius(value, scaleMax) * scale);
          return <li key={value}>
            <svg width={2 * r + 2} height={2 * r + 2} aria-hidden><circle cx={r + 1} cy={r + 1} r={r} /></svg>
            <span>{value === DOT_VALUE_FLOOR ? `≤ ${integer(value)}` : fixed && value === FIXED_DOT_MAX ? `≥ ${integer(value)}` : integer(value)}</span>
          </li>;
        })}
      </ul>
    </div>
    <div className={styles.legendGroup}>
      {fixed ? <>
        <div className={styles.legendTitle}>Kolor: hospitalizacje, skala stała</div>
        <FixedScale scale={FIXED_DOT_SCALE} />
      </> : dotSdScale ? <>
        <div className={styles.legendTitle}>Kolor: wobec średniej placówek {dotSdScale.year} ({integer(dotSdScale.mean)})</div>
        <div className={styles.legendScale}>
          <span>−2 SD ({integer(Math.max(0, dotSdScale.mean - 2 * dotSdScale.sd))})</span>
          <i style={{ background: `linear-gradient(90deg, ${scaleColor(-1)}, ${scaleColor(0)}, ${scaleColor(1)})` }} aria-hidden />
          <span>+2 SD ({integer(dotSdScale.mean + 2 * dotSdScale.sd)})</span>
        </div>
      </> : <>
        <div className={styles.legendTitle}>Kolor: wobec mediany roku ({integer(dotMedian)})</div>
        <div className={styles.legendScale}>
          <span>¼ ×</span>
          <i style={{ background: `linear-gradient(90deg, ${scaleColor(-1)}, ${scaleColor(0)}, ${scaleColor(1)})` }} aria-hidden />
          <span>4 ×</span>
        </div>
      </>}
    </div>
  </div>;
}

/** Pasek stałej skali z podpisami końców (środek skali opisuje „?”). */
function FixedScale({ scale }: { scale: readonly [number, number, number] }) {
  return <div className={styles.legendScale}>
    <span>≤ {integer(scale[0])}</span>
    <i style={{ background: `linear-gradient(90deg, ${scaleColor(-1)}, ${scaleColor(0)}, ${scaleColor(1)})` }} aria-hidden />
    <span>≥ {integer(scale[2])}</span>
  </div>;
}

const dotTitle = (dot: FacilityDot, year: string) =>
  `${dot.name} (${formatCityName(dot.city)}): ${integer(dot.hospitalizations)} hospitalizacji w ${year} r.`;

/** Krotność wobec odniesienia, np. „1,4 × mediany”. */
const ratio = (value: number, reference: number) => reference > 0
  ? `${(value / reference).toLocaleString("pl-PL", { maximumFractionDigits: 1 })} ×`
  : "—";

/**
 * Mapa placówek: kontury województw i kropka na każdą placówkę z kropką w roku mapy (`facilityDots`).
 * Kolor = hospitalizacje placówki wobec mediany placówek w roku mapy; w wybranym obszarze ta sama skala w barwie obszaru
 * (`areaScaleColor`, od jasnej do ciemnej, bez obwódki), pozostałe placówki są przygaszone. Najechanie pokazuje dymek `ChartTooltip` obok kropki (bez zmiany tabeli obok);
 * dymek może wyjść poza mapę i kartę, ale nie poza okno (DESIGN.md 6.3).
 * Większe kropki pod spodem, mniejsze na wierzchu; przy zmianie roku kropki płynnie zmieniają wielkość i miejsce.
 */
function FacilityMap({ map, dots, mapYear, areas, areaColor, median: yearMedian, position, regionName, focus, onSelect }: {
  map: RegionsMap;
  dots: FacilityDot[];
  mapYear: string;
  areas: AnalysisArea[];
  areaColor: (area: AnalysisArea) => string;
  /** Mediana hospitalizacji placówek na mapie w roku mapy (środek skali koloru). */
  median: number;
  /** Własna pozycja na skali koloru (−1…1) dla liczby hospitalizacji; domyślnie ¼–4 × mediany roku. */
  position?: (hospitalizations: number) => number;
  regionName: (owNfz: string) => string;
  focus: { city: string; facility?: number } | null;
  onSelect: (dot: FacilityDot) => void;
}) {
  const [width, height] = map.viewBox;
  const [hover, setHover] = useState<{ dot: FacilityDot; anchor: Box } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const shown = [...dots].sort((a, b) => b.r - a.r);
  const areaOf = (dot: FacilityDot) => areas.find((candidate) => inArea(candidate, { owNfz: dot.owNfz, city: dot.city }));
  // Pozycja z prostokąta kropki, nie z kursora: dymek nie zasłania placówki.
  const showTip = (dot: FacilityDot, target: Element) => setHover({ dot, anchor: elementBox(target) });
  const tipArea = hover ? areaOf(hover.dot) : undefined;
  return <div ref={wrapRef} className={styles.facilityMap} onMouseLeave={() => setHover(null)}>
    <svg className={jgp.regionMap} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Mapa placówek: hospitalizacje w ${mapYear} r.`}>
      {map.regions.map(([code, , path]) => <path key={code} d={path} className={styles.cityMapRegion} fill={CHART_COLORS.backgroundMuted} aria-hidden />)}
      {shown.map((dot) => {
        const selected = focus?.facility === dot.facility || (focus?.facility === undefined && focus?.city === dot.city);
        const area = areaOf(dot);
        const outside = areas.length > 0 && !area;
        const dotPosition = position ? position(dot.hospitalizations) : scalePosition(dot.hospitalizations, yearMedian, DOT_SPAN);
        return <circle
          key={dot.facility}
          cx={dot.x}
          cy={dot.y}
          r={dot.r}
          fill={area ? areaScaleColor(dotPosition, areaColor(area)) : scaleColor(dotPosition)}
          opacity={outside ? DOT_OUTSIDE_OPACITY : undefined}
          className={`${styles.cityDot} ${selected ? styles.facilityDotSelected : ""}`}
          role="button"
          tabIndex={0}
          aria-label={dotTitle(dot, mapYear)}
          aria-pressed={selected}
          onClick={() => onSelect(dot)}
          onMouseEnter={(event) => showTip(dot, event.currentTarget)}
          onMouseLeave={() => setHover(null)}
          onFocus={(event) => showTip(dot, event.currentTarget)}
          onBlur={() => setHover(null)}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(dot); } }}
        />;
      })}
    </svg>
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef}>
      <TooltipHead title={hover.dot.name} context={`${formatCityName(hover.dot.city)} · ${regionName(hover.dot.owNfz)}`} />
      <TooltipLines lines={[
        <>Hospitalizacje {mapYear}: <b>{integer(hover.dot.hospitalizations)}</b> ({ratio(hover.dot.hospitalizations, yearMedian)} mediany roku)</>,
        ...(hover.dot.deaths !== null ? [<>Śmiertelność: <b>{decimal((hover.dot.deaths / hover.dot.hospitalizations) * 100)}%</b> ({integer(hover.dot.deaths)} {deathsWord(hover.dot.deaths)} na {integer(hover.dot.hospitalizations)} hosp.)</>] : []),
        ...(hover.dot.shares ? [<CityShares key="shares" shares={hover.dot.shares} year={mapYear} />] : []),
        ...(tipArea ? [<><i className={styles.areaSwatch} style={{ background: areaColor(tipArea) }} aria-hidden /> w obszarze analizy</>] : []),
      ]} />
    </ChartTooltip> : null}
  </div>;
}

/** Tabela województw w roku mapy: od najwyższego wskaźnika na 100 tys.; kliknięcie dodaje albo usuwa obszar. */
function RegionTable({ year, rows, areas, areaColor, onToggle }: {
  year: string;
  rows: RegionRow[];
  areas: Extract<AnalysisArea, { kind: "region" }>[];
  areaColor: (area: AnalysisArea) => string;
  onToggle?: (ow: string) => void;
}) {
  const max = Math.max(0, ...rows.map((row) => row.per100k));
  return <section className={styles.citySection} aria-labelledby="region-table">
    <h3 id="region-table" className={styles.cardTitle}>Województwa · {year}</h3>
    <div className="table-wrap">
      <table className={styles.cityTable}>
        <thead><tr><th>#</th><th>Województwo</th><th>Na 100 tys.</th><th className={styles.num}>Hosp.</th></tr></thead>
        <tbody>
          {rows.map((row, i) => {
            const area = areas.find((item) => item.owNfz === row.owNfz);
            return <tr key={row.owNfz} className={area ? styles.citySelected : undefined} aria-current={area ? "true" : undefined}>
              <td>{area ? <i className={styles.areaSwatch} style={{ background: areaColor(area) }} aria-hidden /> : i + 1}</td>
              <td>{onToggle ? <button type="button" className={styles.cityButton} onClick={() => onToggle(row.owNfz)}>{row.name}</button> : row.name}</td>
              <td>
                <div className={styles.barCell}>
                  <span className={styles.bar} style={{ "--share": max ? row.per100k / max : 0 } as CSSProperties} aria-hidden />
                  <span className={styles.barValue}>{decimal(row.per100k)}</span>
                </div>
              </td>
              <td className={styles.num}>{integer(row.hospitalizations)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </section>;
}

/** Tabela miast w roku mapy (w wybranych obszarach, jeśli są); kliknięcie miasta pokazuje jego placówki. */
function CityTable({ year, cityYear, areas, areaColor, onShowCity }: {
  year: string;
  cityYear: ReturnType<typeof cityYearPoints>;
  areas: AnalysisArea[];
  areaColor: (area: AnalysisArea) => string;
  onShowCity: (city: string) => void;
}) {
  const areaOf = (city: string, owNfz: string | null) => areas.find((area) => area.kind === "city" ? area.city.toUpperCase() === city : area.kind === "region" && area.owNfz === owNfz);
  const located = cityYear.points.map(({ city, owNfz, hospitalizations, per100k }) => ({ city, owNfz: owNfz as string | null, hospitalizations, per100k }));
  // Siedziby bez punktu na mapie (wsie) nie mają województwa położenia: tylko w widoku całej Polski.
  const all = [...located, ...cityYear.missing.map(({ city, hospitalizations }) => ({ city, owNfz: null, hospitalizations, per100k: null }))]
    .filter((row) => !areas.length || areaOf(row.city, row.owNfz))
    .sort((a, b) => b.hospitalizations - a.hospitalizations);
  const top = all.slice(0, CITY_LIMIT);
  const max = Math.max(0, ...top.map((row) => row.hospitalizations));
  return <section className={styles.citySection} aria-labelledby="region-cities">
    <h3 id="region-cities" className={styles.cardTitle}>
      Miasta · {year}
      <InfoTip label="Miasto, w którym świadczeniodawca leczy, od największej liczby hospitalizacji; przy wybranych obszarach tylko miasta tych obszarów. Na 100 tys.: hospitalizacje / mieszkańcy miasta (ludność z Wikidata). Szpital leczy też pacjentów spoza miasta, więc wskaźnik pokazuje rolę ośrodka. Kliknij miasto, aby zobaczyć jego placówki." ariaLabel="Jak czytać tabelę miast" />
    </h3>
    {top.length ? <div className="table-wrap">
      <table className={styles.cityTable}>
        <thead><tr><th>#</th><th>Miasto</th><th>Hospitalizacje</th><th className={styles.num}>Na 100 tys.</th></tr></thead>
        <tbody>
          {top.map((row, i) => {
            const area = areaOf(row.city, row.owNfz);
            return <tr key={row.city}>
              <td>{area ? <i className={styles.areaSwatch} style={{ background: areaColor(area) }} aria-hidden /> : null}{i + 1}</td>
              <td><button type="button" className={styles.cityButton} onClick={() => onShowCity(row.city)}>{formatCityName(row.city)}</button></td>
              <td>
                <div className={styles.barCell}>
                  <span className={styles.bar} style={{ "--share": max ? row.hospitalizations / max : 0 } as CSSProperties} aria-hidden />
                  <span className={styles.barValue}>{integer(row.hospitalizations)}</span>
                </div>
              </td>
              <td className={styles.num}>{row.per100k === null ? "—" : decimal(row.per100k)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div> : <div className="empty-chart">Brak hospitalizacji w wybranym obszarze.</div>}
    {all.length > CITY_LIMIT ? <p className={styles.cardNote}>{CITY_LIMIT} z {integer(all.length)} miast.</p> : null}
  </section>;
}

/** Placówki miasta w roku mapy (plik roku pobierany przy wyborze); kliknięta placówka jest wyróżniona. */
function CityProviders({ city, facility, year, point, productCodes, method, onBack, onAddArea }: {
  city: string;
  facility?: [string, string, string, string];
  year: string;
  point?: CityYearPoint;
  productCodes: string[];
  method: EstimationMethod;
  onBack: () => void;
  onAddArea?: () => void;
}) {
  const key = `${city}|${year}|${productCodes.join(",")}|${method}`;
  const [loaded, setLoaded] = useState<{ key: string; rows: CityProviderRow[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadStaticDataset(year)
      .then((dataset) => { if (!cancelled) setLoaded({ key, rows: cityProviders(dataset, productCodes, method, city) }); })
      .catch(() => { if (!cancelled) setLoaded({ key, rows: [] }); });
    return () => { cancelled = true; };
  }, [key, year, productCodes, method, city]);
  const rows = loaded?.key === key ? loaded.rows : null;
  const isFocused = (row: CityProviderRow) => facility !== undefined && row.owNfz === facility[0] && row.nip === facility[1];

  return <section className={styles.citySection} aria-labelledby="city-providers">
    <button type="button" className={styles.backButton} onClick={onBack}>← Wszystkie miasta</button>
    <h3 id="city-providers" className={styles.cardTitle}>{formatCityName(city)} · {year}</h3>
    <p className={styles.cityFacts}>
      {point ? <><b>{integer(point.hospitalizations)}</b> hospitalizacji{point.population !== null && point.per100k !== null ? <> · <b>{decimal(point.per100k)}</b> na 100 tys. mieszkańców · {integer(point.population)} mieszkańców</> : " · brak danych o liczbie mieszkańców"}</> : "Brak hospitalizacji w tym roku."}
      {onAddArea ? <> · <button type="button" className={styles.cityButton} onClick={onAddArea}>Dodaj miasto do obszaru analizy</button></> : null}
    </p>
    {rows === null ? <div className="empty-chart">Ładowanie placówek…</div>
      // Obok mapy tabela ma ok. 340 px: zostają nazwa, hospitalizacje i śmiertelność (DESIGN.md 7.1); „Nagłe” ma priorytet 3.
      : rows.length ? <div className="table-wrap priority-table">
        <table className={`${styles.cityTable} ${styles.providerTable}`}>
          <thead><tr><th>Placówka</th><th className={styles.num}>Hosp.</th><th className={styles.num} title="Śmiertelność">Zgony %</th><th className={`${styles.num} col-p3`} title="Przyjęcia nagłe">Nagłe</th></tr></thead>
          <tbody>
            {rows.map((row) => <tr key={`${row.owNfz}|${row.nip}`} className={isFocused(row) ? `${styles.citySelected} ${styles.facilitySelected}` : undefined} aria-current={isFocused(row) ? "true" : undefined}>
              <td><ProviderLink owNfz={row.owNfz} nip={row.nip} name={row.name} /></td>
              <td className={styles.num}>{integer(row.hospitalizations)}</td>
              <td className={styles.num}>{decimal(row.mortalityPct)}%</td>
              <td className={`${styles.num} col-p3`}>{decimal(row.urgentPct)}%</td>
            </tr>)}
          </tbody>
        </table>
      </div> : <div className="empty-chart">Brak placówek z hospitalizacjami w wybranych grupach.</div>}
  </section>;
}
