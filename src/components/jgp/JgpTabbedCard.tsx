"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { GroupLineChart, type ChartLine } from "@/components/jgp/GroupLineChart";
import { PeriodToggle } from "@/components/jgp/PeriodToggle";
import { CardKpis } from "@/components/jgp/CardKpis";
import { CardYears } from "@/components/jgp/CardYears";
import { RegionMap, regionTitle } from "@/components/jgp/RegionMap";
import { RegionView, type MapMode } from "@/components/explorer/RegionView";
import { YearPlayer } from "@/components/YearPlayer";
import { ChartExpand } from "@/components/portal/ChartExpand";
import { BoxSet } from "@/components/BoxSet";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import { HelpLines, InfoTip } from "@/components/InfoTip";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { ShareBars, ShareLegend } from "@/components/ShareBars";
import { ADMISSION_PARTS } from "@/components/shareParts";
import { FunnelLegend, SelectedLegendItem } from "@/components/jgp/FunnelLegend";
import { FUNNEL_STATUS_COLORS, funnelLines, hasEnoughDeathsForFunnel, mortalityChartHelp } from "@/lib/mortalityFunnel";
import { NO_CURVES, ProviderScatter, type ScatterCurve, type ScatterPoint } from "@/components/jgp/ProviderScatter";
import { SortableTableHeader } from "@/components/SortableTableHeader";
import { ProviderLink } from "@/components/TableLinks";
import { formatCityName, formatPln, plnScale } from "@/lib/formatters";
import {
  cartogramCells, dataForYear, defaultCardYear, funnelStatus, limitToCatalogYears, MAX_REGIONS, poolStats, providerPool, providerYearTotals, scaleColor, selectedIndex,
  structureShares, sumSeries, unpackPageData, yearChangePct, type ChartPeriod, type CompareScope, type PackedJgpPageData, type RegionsMap,
  outlierCap, regionRowsForYear, showsMortalityReference, topProvidersOfPeriod,
} from "@/lib/jgpCard";
import type { JgpPageData, JgpProviderRow } from "@/lib/jgpPage";
import { MIN_FACILITY_HOSPITALIZATIONS } from "@/lib/regions";
import { plural } from "@/lib/jgpDescription";
import { explorerHref } from "@/lib/portalLinks";
import { formatOldPoints, formatValuationDate, OLD_POINT_PLN, POINT_SCALE_FROM, valuationChangePct, valuationForYear, valuationMarkers } from "@/lib/valuations";
import { nextSortState, sortTableRows, type SortState } from "@/lib/tableSort";
import base from "./JgpPage.module.css";
import styles from "./JgpTabs.module.css";
import { MAP_SCALE_INK, CHART_COLORS, OTHER_POINT, REGION_PICK_COLORS } from "@/lib/chartPalette";
import { TREND_METRICS, type TrendMetric } from "@/lib/trendMetrics";

const integer = (value: number) => Math.round(value).toLocaleString("pl-PL");
const decimal = (value: number, digits = 1) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (value: number, digits = 1) => `${decimal(value, digits)}%`;
const signedPct = (value: number) => `${value > 0 ? "+" : ""}${decimal(value)}%`;
const signedPp = (value: number, digits = 1) => `${value > 0 ? "+" : ""}${decimal(value, digits)} pp`;

/**
 * Kolumna roku w mapie ciepła (DESIGN.md 7.1, wyjątek dla mapy ciepła): w wąskim kontenerze zostają ostatnie lata.
 * 4 ostatnie lata zawsze, 5.–6. od końca od 420 px, starsze od 560 px (progi w `.heatWrap`).
 */
function heatYearPriority(index: number, count: number): string {
  const fromEnd = count - index;
  return fromEnd <= 4 ? "" : fromEnd <= 6 ? styles.heatYearMid : styles.heatYearOld;
}

/** Parametry adresu: zakładka (`widok=osrodki`), wybrany ośrodek, porównanie z podobnymi, województwa, rok. */
/** Wybrany ośrodek (`?osrodek=OW|NIP`), np. z linku na profilu szpitala. */
export const SELECTED_PROVIDER_PARAM = "osrodek";
const TAB_PARAM = "widok";
const SCOPE_PARAM = "porownanie";
const REGION_PARAM = "ow";
const YEAR_PARAM = "rok";
/** Okres wykresów „Ile?”: `okres=lata`; bez parametru miesiące. */
const PERIOD_PARAM = "okres";
/** Mapa w „Gdzie?”: `mapa=miasta`; bez parametru województwa. */
const MAP_PARAM = "mapa";
/** Linie ośrodków w „Ile?”: tylu największych z każdego roku, razem bez powtórzeń (`topProvidersOfPeriod`). */
const TOP_LINES_PER_YEAR = 15;
const SERVER_ROWS = 30;
const subscribeNothing = () => () => {};
// Kolory wybranych województw i ośrodków spoza nich: wspólna paleta z eksploratorem (`chartPalette`).
/** Kolor każdego wybranego województwa (kolejność wyboru), ten sam na mapie, wykresach i w tabeli. */
const regionColors = (regions: string[]) => new Map(regions.map((ow, i) => [ow, REGION_PICK_COLORS[i % REGION_PICK_COLORS.length]]));

export type CardTab = "przeglad" | "osrodki";

/**
 * `year`: rok danych karty; `null` = rok domyślny (najnowszy rok grupy, bez parametru w adresie).
 * `period`: okres wykresów „Ile?”, wspólny dla obu zakładek.
 */
interface CardState { tab: CardTab; selectedKey: string | null; scope: CompareScope; regions: string[]; year: string | null; period: ChartPeriod; mapMode: MapMode }

// Strona jest statyczna: stan czytamy i zapisujemy w adresie w przeglądarce.
function useTabbedState(data: JgpPageData, defaultYear: string) {
  const [state, setState] = useState<CardState>({ tab: "przeglad", selectedKey: null, scope: "all", regions: [], year: null, period: "month", mapMode: "regions" });
  useEffect(() => {
    const read = () => {
      const params = new URLSearchParams(window.location.search);
      const known = new Set(data.regions.map((row) => row.owNfz));
      const selectedKey = params.get(SELECTED_PROVIDER_PARAM)?.trim() || null;
      setState({
        // Wybrany ośrodek otwiera zakładkę „Ośrodki” (link z karty szpitala, wyszukiwarki).
        tab: params.get(TAB_PARAM) === "osrodki" || selectedKey ? "osrodki" : "przeglad",
        selectedKey,
        scope: params.get(SCOPE_PARAM) === "podobne" ? "peers" : "all",
        regions: [...new Set(params.getAll(REGION_PARAM).filter((ow) => known.has(ow)))].slice(0, MAX_REGIONS),
        year: data.admissionYears.includes(params.get(YEAR_PARAM) ?? "") && params.get(YEAR_PARAM) !== defaultYear ? params.get(YEAR_PARAM) : null,
        period: params.get(PERIOD_PARAM) === "lata" ? "year" : "month",
        mapMode: params.get(MAP_PARAM) === "miasta" ? "cities" : "regions",
      });
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [data.regions, data.admissionYears, defaultYear]);

  // Aktualny stan w refie: adres zapisujemy poza funkcją aktualizującą stan (zapis adresu odświeża router Next).
  const current = useRef(state);
  useEffect(() => { current.current = state; }, [state]);
  const write = useCallback((patch: Partial<CardState>) => {
    const previous = current.current;
    const next = { ...previous, ...patch };
    // Ośrodek przestaje być wybrany, gdy jego województwo przestaje być aktywne (odznaczone albo „Wyczyść wybór”)
    // albo gdy wybrane są tylko inne województwa — inaczej zostawałby na wykresach.
    const ow = next.selectedKey?.split("|")[0];
    if (patch.regions && ow && !next.regions.includes(ow) && (previous.regions.includes(ow) || next.regions.length > 0)) next.selectedKey = null;
    if (!next.selectedKey) next.scope = "all";
    current.current = next;
    const url = new URL(window.location.href);
    const set = (name: string, value: string | null) => value ? url.searchParams.set(name, value) : url.searchParams.delete(name);
    set(TAB_PARAM, next.tab === "osrodki" && !next.selectedKey ? "osrodki" : null);
    set(SELECTED_PROVIDER_PARAM, next.selectedKey);
    set(SCOPE_PARAM, next.selectedKey && next.scope === "peers" ? "podobne" : null);
    url.searchParams.delete(REGION_PARAM);
    for (const ow of next.regions) url.searchParams.append(REGION_PARAM, ow);
    set(YEAR_PARAM, next.year);
    set(PERIOD_PARAM, next.period === "year" ? "lata" : null);
    set(MAP_PARAM, next.mapMode === "cities" ? "miasta" : null);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    setState(next);
  }, []);
  return { state, write };
}

/** Karta grupy JGP w zakładkach „Przegląd” i „Ośrodki” (układ z docs/karta-jgp-pytania.html). */
export function JgpTabbedCard({ packed, map = null }: { packed: PackedJgpPageData; map?: RegionsMap | null }) {
  const all = useMemo(() => limitToCatalogYears(unpackPageData(packed)), [packed]);
  const defaultYear = defaultCardYear(all);
  const { state, write } = useTabbedState(all, defaultYear);
  const period = state.period;
  const setPeriod = useCallback((next: ChartPeriod) => write({ period: next }), [write]);
  // Dane wybranego roku: ranking, liczby i województwa; wykresy „w czasie” pokazują wszystkie lata.
  const yearIndex = all.admissionYears.indexOf(state.year ?? defaultYear);
  const data = useMemo(() => dataForYear(all, yearIndex), [all, yearIndex]);
  const selected = selectedIndex(data, state.selectedKey);
  const selectedRow = selected >= 0 ? data.providers[selected] : null;
  const scope: CompareScope = selectedRow && selectedRow.peers.length ? state.scope : "all";
  const pool = useMemo(() => providerPool(data, { selectedKey: state.selectedKey, scope, regions: state.regions }), [data, state.selectedKey, scope, state.regions]);
  const comparison = useMemo(() => providerPool(data, { selectedKey: state.selectedKey, scope, regions: [] }), [data, state.selectedKey, scope]);
  // Linie województw w „Ile?” pokazują wszystkie lata, więc liczymy je z ośrodków wszystkich lat (nie zależą od wybranego roku).
  const linePool = useMemo(() => providerPool(all, { selectedKey: state.selectedKey, scope, regions: state.regions }), [all, state.selectedKey, scope, state.regions]);
  // Czy nagłówek karty zniknął pod nagłówkiem portalu (75 px): wtedy pasek pokazuje kod i nazwę grupy.
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 76), { rootMargin: "-76px 0px 0px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // „Ośrodki w wybranych województwach”: zakładka Ośrodki i przewinięcie do tabeli „Kto leczy?”.
  const scrollPending = useRef(false);
  const showProviders = useCallback(() => {
    scrollPending.current = true;
    write({ tab: "osrodki" });
  }, [write]);
  // Przewijamy po zmianie zakładki do sekcji „Kto leczy?” (tabela ośrodków), tuż pod paskiem zakładek.
  // useLayoutEffect: przewinięcie przed narysowaniem klatki, bez mignięcia zakładki w starym miejscu.
  useLayoutEffect(() => {
    if (!scrollPending.current) return;
    scrollPending.current = false;
    const target = document.getElementById("s-kto")?.closest("section");
    if (!target) return;
    const header = window.matchMedia?.("(max-width: 700px)").matches ? 67 : 75;
    const bar = document.querySelector('[role="tablist"]')?.parentElement?.getBoundingClientRect().height ?? 0;
    window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - header - bar - 12) });
  }, [state.tab]);
  const toggleRegion = useCallback((ow: string) => {
    const regions = state.regions.includes(ow) ? state.regions.filter((item) => item !== ow) : state.regions.length < MAX_REGIONS ? [...state.regions, ow] : state.regions;
    write({ regions });
  }, [state.regions, write]);

  return <>
    <CardHeader data={data} />
    <div ref={sentinel} aria-hidden />
    <div className={`${styles.tabbar} ${stuck ? styles.tabbarStuck : ""}`}>
      {/* Po przewinięciu nagłówka karty kod i nazwa grupy zostają na pasku (jeden pasek pod nagłówkiem portalu). */}
      <span className={styles.barTitle} aria-hidden={!stuck}><b>{all.jgpCode}</b> {all.name}</span>
      <div className={styles.tabs} role="tablist" aria-label="Zakładki karty">
        <button type="button" role="tab" id="tab-przeglad" aria-controls="panel-przeglad" aria-selected={state.tab === "przeglad"} onClick={() => write({ tab: "przeglad" })}>
          Przegląd
        </button>
        <button type="button" role="tab" id="tab-osrodki" aria-controls="panel-osrodki" aria-selected={state.tab === "osrodki"} onClick={() => write({ tab: "osrodki" })}>
          Świadczeniodawcy<small>{integer(pool.length)}</small>
        </button>
      </div>
      <CardYears
        years={all.admissionYears.length ? all.admissionYears : [all.year]}
        selected={data.year}
        onSelect={(year) => write({ year: year === defaultYear ? null : year })}
      />
    </div>
    {state.tab === "przeglad"
      ? <div role="tabpanel" id="panel-przeglad" aria-labelledby="tab-przeglad" className={styles.panel}>
        <RegionFilterBar data={data} regions={state.regions} pool={pool} onToggleRegion={toggleRegion} onClear={() => write({ regions: [] })} />
        <OverviewTab
          data={data}
          linePool={linePool}
          map={map}
          regions={state.regions}
          onToggleRegion={toggleRegion}
          onYear={(year) => write({ year: year === all.year ? null : year })}
          onRegionYear={(ow, year) => write({ year: year === all.year ? null : year, regions: state.regions.includes(ow) || state.regions.length >= MAX_REGIONS ? state.regions : [...state.regions, ow] })}
          onShowProviders={showProviders}
          period={period}
          onPeriod={setPeriod}
          mapMode={state.mapMode}
          onMapMode={(mapMode) => write({ mapMode })}
        />
      </div>
      : <div role="tabpanel" id="panel-osrodki" aria-labelledby="tab-osrodki" className={styles.panel}>
        <RegionFilterBar data={data} regions={state.regions} pool={pool} onToggleRegion={toggleRegion} onClear={() => write({ regions: [] })} />
        <ProvidersTab
          data={data}
          pool={pool}
          linePool={linePool}
          comparison={comparison}
          regions={state.regions}
          selectedRow={selectedRow}
          selectedKey={state.selectedKey}
          filtered={scope === "peers" || state.regions.length > 0}
          onSelect={(key) => write({ selectedKey: key === state.selectedKey ? null : key })}
          period={period}
          onPeriod={setPeriod}
        />
      </div>}
  </>;
}

/**
 * Pasek filtra województw (wybór z mapy „Gdzie?” albo z tabeli lat) w obu zakładkach: jedna linia, przyklejony pod paskiem
 * zakładek (widać go przy przewijaniu), z powrotem do całej Polski. Na telefonie bez słów „Świadczeniodawcy z:” i „woj.”.
 */
function RegionFilterBar({ data, regions, pool, onToggleRegion, onClear }: {
  data: JgpPageData; regions: string[]; pool: JgpProviderRow[]; onToggleRegion: (ow: string) => void; onClear: () => void;
}) {
  if (!regions.length) return null;
  const regionName = (ow: string) => (data.regions.find((row) => row.owNfz === ow)?.name ?? ow).toLocaleLowerCase("pl-PL");
  return <div className={styles.filterBar} role="status">
    <span className={styles.filterChips}><span className={styles.filterWord}>Świadczeniodawcy z: </span>{regions.map((ow) => <button key={ow} type="button" className={styles.chip} aria-label={`Usuń województwo ${regionName(ow)}`} onClick={() => onToggleRegion(ow)}><span className={styles.filterWord}>woj. </span>{regionName(ow)} ✕</button>)}</span>
    <span className={styles.filterCount}><b>{integer(pool.length)}</b> z {integer(data.providers.length)}<span className={styles.filterWord}> {plural(data.providers.length, "świadczeniodawca", "świadczeniodawcy", "świadczeniodawców")}</span></span>
    <button type="button" className={base.linkButton} aria-label="Pokaż całą Polskę" onClick={onClear}>Cała Polska</button>
  </div>;
}

function CardHeader({ data }: { data: JgpPageData }) {
  const years = data.admissions;
  const at = years.findIndex((row) => row.year === data.year);
  const latest = at >= 0 ? years[at] : undefined;
  const previous = at > 0 ? years[at - 1] : undefined;
  const rate = (point?: { total: number; deaths?: number }) => point && point.total && point.deaths !== undefined ? (point.deaths / point.total) * 100 : null;
  const latestRate = rate(latest);
  const previousRate = rate(previous);
  const valueAt = data.valuePln.findIndex((item) => item.year === data.year);
  const value = valueAt >= 0 ? data.valuePln[valueAt] : undefined;
  const valuePrevious = valueAt > 0 ? data.valuePln[valueAt - 1] : undefined;
  const yearIndex = data.admissionYears.indexOf(data.year);
  const previousProviders = yearIndex > 0 ? data.providers.filter((row) => (providerYearTotals(row)[yearIndex - 1] ?? 0) > 0).length : null;
  const change = yearChangePct(data.hospitalizations, data.previousHospitalizations);
  const range = data.catalogYears.length > 1 ? `${data.catalogYears[0]}–${data.catalogYears.at(-1)}` : data.catalogYears[0] ?? data.year;
  // Wycena w roku karty (zmienia się z wyborem roku): stawka z końca roku i zmiana w ciągu roku.
  const valuationNow = data.valuation ? valuationForYear(data.valuation, data.year) : null;
  const valuationStep = valuationNow?.steps.at(-1) ?? null;
  return <header className={styles.head}>
    <div className={styles.headText}>
      <nav className={base.breadcrumbs} aria-label="Ścieżka"><Link href="/jgp">Grupy JGP</Link> <span aria-hidden>›</span> <span>{data.jgpCode}</span></nav>
      <div className={base.eyebrow}>Grupa JGP · {data.procedural ? "zabiegowa" : "zachowawcza"}</div>
      <h1 className={styles.title}><span className={base.code}>{data.jgpCode}</span> {data.name}</h1>
      {/* Źródło opisu w „?” (jak przypisy wykresów, DESIGN.md 6.3), nie w treści nagłówka. */}
      {data.description ? <p className={styles.desc}>{data.description.sentences.join(" ")}{" "}
        <InfoTip ariaLabel="Źródło opisu grupy" label={data.description.source} /></p> : null}
      {/* Jeden wiersz faktów, jak na karcie szpitala. Wybrane województwa są w pasku filtra pod zakładkami (`RegionFilterBar`). */}
      <p className={styles.meta}>
        {valuationNow ? <span>Wycena <b>{integer(valuationNow.points)} pkt</b>{valuationStep
          // Zmiana w ciągu roku (np. nowe taryfy od 1 lipca): stawka z końca roku, miesiąc zmiany i stawka sprzed zmiany.
          ? <> od {formatValuationDate(valuationStep.from)}<span className={styles.metaExtra}>{valuationStep.previous
            ? ` (wcześniej ${integer(valuationStep.previous)} pkt, ${signedPct(valuationChangePct(valuationStep)!)})`
            : " (nowa grupa)"}</span></>
          // 2017: do września punkt w starej skali (52 zł).
          : valuationNow.oldScale !== null
            ? <> od {formatValuationDate(POINT_SCALE_FROM)}<span className={styles.metaExtra}> (wcześniej {formatOldPoints(valuationNow.oldScale)} pkt × {OLD_POINT_PLN} zł)</span></>
            : null}</span> : null}
        <span>Dane: <b>{range}</b></span>
      </p>
    </div>
    <CardKpis label="Liczby grupy" items={[
      { label: `Hospitalizacje ${data.year}`, value: integer(data.hospitalizations), unit: plural(data.hospitalizations, "hospitalizacja", "hospitalizacje", "hospitalizacji"), note: change === null ? "pierwszy rok" : `${signedPct(change)} r/r` },
      { label: `Kwota świadczeń NFZ ${data.year}`, value: value ? formatPln(value.value) : "—", unit: value ? "z NFZ" : undefined, note: value && valuePrevious ? `${signedPct(((value.value - valuePrevious.value) / valuePrevious.value) * 100)} r/r` : "brak poprzedniego roku" },
      { label: "Śmiertelność", value: latestRate === null ? "—" : pct(latestRate, latestRate < 1 ? 2 : 1), unit: latestRate === null ? undefined : "zgonów", note: latestRate !== null && previousRate !== null ? `${signedPp(latestRate - previousRate, latestRate < 1 ? 2 : 1)} r/r` : "zgony w szpitalu" },
      { label: "Świadczeniodawcy", value: integer(data.providerCount), unit: plural(data.providerCount, "świadczeniodawca", "świadczeniodawcy", "świadczeniodawców"), note: previousProviders === null ? "w roku danych" : `${data.providerCount - previousProviders >= 0 ? "+" : ""}${data.providerCount - previousProviders} r/r` },
    ]} />
  </header>;
}

/** Linia objaśnienia „?”: akapit albo [pogrubiony termin, tekst]. */
export type HelpLine = string | [term: string, text: string];

/**
 * Nagłówek sekcji karty (karta JGP, karta szpitala): pytanie, krótki dopisek, ikona „?” z objaśnieniem (DESIGN.md 6.3)
 * i narzędzia po prawej (np. „Miesiące / Lata”). Narzędzia zostają w linii tytułu; tytuł łamie się obok nich.
 * Telefon (7.1b.1): tytuł i „?” w jednej linii — dopisek znika (CSS) i jest pierwszą linią objaśnienia;
 * „?” pojawia się też w sekcji bez objaśnienia. Bez etykiety zakresu („ROK”, „LATA”): zakres jest w dopisku.
 */
export function SectionHead({ id, question, context, tools, help, helpLabel, keepContext = false }: {
  id: string; question: string; context: string; tools?: ReactNode; help?: HelpLine[]; helpLabel?: string;
  /** Krótki dopisek, który zostaje też na telefonie (np. „Hospitalizacje rocznie” — nazwa miary wykresu). */
  keepContext?: boolean;
}) {
  const phone = useMediaQuery(PHONE_QUERY) === true;
  const lines: HelpLine[] = phone && !keepContext ? [`${context}.`, ...(help ?? [])] : help ?? [];
  return <div className={styles.secHead}>
    <h2 id={id} className={styles.secTitle}>
      <span className={styles.q}>{question}</span> <span className={`${styles.ctx} ${keepContext ? styles.ctxKeep : ""}`}>{context}</span>
      {lines.length ? <>{" "}<InfoTip ariaLabel={helpLabel ?? `Objaśnienie: ${question}`} label={<HelpLines lines={lines} />} /></> : null}
    </h2>
    {tools}
  </div>;
}

/** „ośrodek”, „ośrodki” albo „ośrodków” po liczbie. */

/** „miesięcznie” albo „rocznie” w tytułach sekcji. */
const periodWord = (period: ChartPeriod) => period === "year" ? "rocznie" : "miesięcznie";

// ——— Przegląd ———

// Miary wykresu „Ile?”: wspólne z widokiem „W czasie” eksploratora (`trendMetrics`).
type Metric = TrendMetric;
const METRICS = TREND_METRICS;

function OverviewTab({ data, linePool, map, regions, onToggleRegion, onYear, onRegionYear, onShowProviders, period, onPeriod, mapMode, onMapMode }: {
  data: JgpPageData; linePool: JgpProviderRow[]; map: RegionsMap | null; regions: string[]; onToggleRegion: (ow: string) => void; onYear: (year: string) => void;
  onRegionYear: (ow: string, year: string) => void; onShowProviders: () => void; period: ChartPeriod; onPeriod: (period: ChartPeriod) => void;
  mapMode: MapMode; onMapMode: (mode: MapMode) => void;
}) {
  const [metric, setMetric] = useState<Metric>("hospitalizations");
  const lines = useMemo((): ChartLine[] => {
    if (regions.length) return regions.map((ow, i) => {
      const rows = linePool.filter((row) => row.owNfz === ow);
      const name = data.regions.find((row) => row.owNfz === ow)?.name ?? ow;
      return { key: ow, name, values: sumSeries(rows, data.months.length), color: REGION_PICK_COLORS[i % REGION_PICK_COLORS.length] };
    });
    const { hospitalizations, deaths, urgent } = data.national;
    if (metric === "hospitalizations") return [{ key: "pl", name: "Cała Polska", values: hospitalizations, tone: "primary" }];
    return [{ key: "pl", name: "Cała Polska", values: metric === "mortality" ? deaths : urgent, base: hospitalizations, tone: "primary" }];
  }, [data, linePool, regions, metric]);
  // Województwa mają tylko liczby hospitalizacji miesięcznie, więc przy wybranych województwach wykres pokazuje liczby.
  const shown = METRICS[regions.length ? "hospitalizations" : metric];
  const markers = useMemo(() => valuationMarkers(data), [data]);
  return <>
    <section className={styles.sec} aria-labelledby="s-ile">
      {/* Jak „Ile?” na karcie szpitala: krótki dopisek (miara i okres) zostaje na telefonie, przypis wykresu jest w „?”. */}
      <SectionHead id="s-ile" question="Ile?" context={`${shown.title} ${periodWord(period)}`} keepContext tools={<PeriodToggle period={period} onPeriod={onPeriod} />}
        helpLabel="Jak czytać wykres „Ile?”" help={[
          ["Wykres", `— ${shown.note[period]}`],
          ["Hospitalizacje", "— pobyty w szpitalu rozliczone z NFZ w tej grupie, według miesiąca wypisu albo sumy roku (przełącznik Miesiące / Lata)."],
          ["Śmiertelność i % nagłych", "— udział zgonów i przyjęć w trybie nagłym w hospitalizacjach grupy."],
          ...(regions.length ? ["Linie: wybrane województwa, w kolorach z mapy. Przy wybranych województwach wykres pokazuje liczbę hospitalizacji."] : []),
          `Wykres pokazuje wszystkie lata; tło oznacza rok karty (${data.year}).`,
          ...(markers.some((marker) => marker.triangle) ? [["Trójkąty na osi", "— zmiany wyceny grupy od 2017 r. (miesiąc wejścia w życie nowej stawki). Zmiana wartości punktu w X 2017 r. nie jest zmianą wyceny."] as HelpLine] : []),
          ...(markers.some((marker) => marker.line) ? [["Linie kropkowane", "— zmiana wyceny, po której liczba hospitalizacji zmieniła się o co najmniej 25% i 30 miesięcznie (6 miesięcy po zmianie wobec 6 miesięcy przed i wobec tych samych miesięcy rok wcześniej; bez danych sprzed roku linii nie ma), albo przejście pacjentów do innej grupy lub z innej grupy, widoczne w tych samych szpitalach. Nowa grupa ma sam trójkąt. Dymek podaje, czy w tym miesiącu katalog JGP zmienił warunki kwalifikacji grup pary."] as HelpLine] : []),
          ...(markers.length ? ["Najechanie na trójkąt, linię albo jej podpis pokazuje stawkę przed i po zmianie, liczbę hospitalizacji i grupę, z której lub do której przeszli pacjenci."] : []),
          ...(data.catalogGaps.some(Boolean) ? ["Przerwa w linii: grupy nie było wtedy w katalogu JGP."] : []),
        ]} />
      {!regions.length ? <div className={base.segmented} role="group" aria-label="Miara">
        {(Object.keys(METRICS) as Metric[]).map((key) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>{METRICS[key].button}</button>)}
      </div> : null}
      <GroupLineChart months={data.months} lines={lines} valueLabel={shown.unit} legend={regions.length > 0} height={420} highlightYear={data.year} fitAxis={!regions.length && metric === "urgent"} period={period} modeBar={false} markers={markers} missing={data.catalogGaps} ariaLabel={`Wykres liniowy: ${shown.title.toLowerCase()} ${periodWord(period)} we wszystkich latach`} />
    </section>
    <RegionsSection data={data} map={map} regions={regions} onToggle={onToggleRegion} onYear={onYear} onRegionYear={onRegionYear} onShowProviders={onShowProviders} mode={mapMode} onMode={onMapMode} />
    {/* „Za ile?” i „Jak przyjmowani są pacjenci?” w jednym wierszu (2 kolumny, na wąskim ekranie jedna pod drugą). */}
    <div className={styles.pair}>
      <CostSection data={data} onYear={onYear} />
      <ProfileSection data={data} />
    </div>
    {data.family ? <FamilySection data={data} /> : null}
  </>;
}

/**
 * Nazwa województwa w mapie ciepła: łamie się tylko na łączniku (CSS `hyphens: manual`). Jedyna złożona nazwa bez łącznika
 * („Zachodniopomorskie”) dostaje miękki łącznik — w wąskiej tabeli nie wchodzi na komórki lat.
 */
export const heatRegionName = (name: string) => name.replace(/^(zachodnio)(pomorskie)$/i, "$1\u00AD$2");

/** Od tylu lat mapa ciepła ma wąskie kolumny i krótkie lata. */
const HEAT_COMPACT_YEARS = 5;

function RegionsSection({ data, map, regions, onToggle, onYear, onRegionYear, onShowProviders, mode, onMode: setMode }: {
  data: JgpPageData; map: RegionsMap | null; regions: string[]; onToggle: (ow: string) => void; onYear: (year: string) => void;
  onRegionYear: (ow: string, year: string) => void; onShowProviders: () => void;
  /** Mapa: województwa albo miasta (stan karty, w adresie). */
  mode: MapMode; onMode: (mode: MapMode) => void;
}) {
  const { cells } = cartogramCells(data.regions);
  const names = new Map(data.regions.map((row) => [row.owNfz, row.name]));
  // Mapa: województwa (kolor jak mapa ciepła) albo placówki i miasta (mapa eksploratora, `RegionView`), z osią lat
  // (`YearPlayer`: suwak i odtwarzanie). Rok mapy jest rokiem karty, dopóki ktoś nie ruszy osi; zmiana roku karty go ustawia.
  const [mapPick, setMapPick] = useState<{ base: string; year: string } | null>(null);
  const mapYear = mapPick && mapPick.base === data.year ? mapPick.year : data.year;
  const { cells: mapCells, scale } = cartogramCells(regionRowsForYear(data, mapYear));
  // Kliknięcie roku w tabeli ustawia rok karty i mapy (także gdy to już rok karty, a oś pokazuje inny).
  const pickYear = (year: string) => { setMapPick(null); onYear(year); };
  const pickRegionYear = (ow: string, year: string) => { setMapPick(null); onRegionYear(ow, year); };
  const titles = new Map(cells.map((cell) => [cell.owNfz, regionTitle(cell)]));
  // Mapa ciepła: wskaźnik województwa jako wielokrotność średniej Polski w danym roku (ta sama skala co mapa).
  const people = data.regions.reduce((sum, row) => sum + row.population, 0);
  // Tylko lata, które karta umie pokazać (rok z pliku grupy); bez pliku – wszystkie lata trendów.
  const cardYears = new Set(data.admissionYears.length ? data.admissionYears : data.regionYears.map((year) => year.year));
  const heat = data.regionYears.filter((year) => cardYears.has(year.year)).map((year) => {
    const national = people ? (year.rows.reduce((sum, row) => sum + row[2], 0) / people) * 100_000 : 0;
    return { year: year.year, national, values: new Map(year.rows.map(([ow, per100k]) => [ow, per100k])) };
  });
  const position = (value: number, national: number) => value > 0 && national > 0 ? Math.max(-1, Math.min(1, Math.log2(value / national))) : -1;
  const first = heat[0];
  const last = heat.at(-1);
  // Położenie tła kolumny wybranego roku: od nagłówka roku do komórki w ostatnim wierszu (mierzone po narysowaniu i przy zmianie rozmiaru).
  const heatRef = useRef<HTMLTableElement>(null);
  const [band, setBand] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const table = heatRef.current;
    if (!table) return;
    const measure = () => {
      const cells = table.querySelectorAll<HTMLElement>(`[data-year="${data.year}"]`);
      const first = cells[0];
      const last = cells[cells.length - 1];
      if (!first || !last) { setBand(null); return; }
      const box = table.getBoundingClientRect();
      const a = first.getBoundingClientRect();
      const b = last.getBoundingClientRect();
      setBand({ left: a.left - box.left + table.offsetLeft, top: a.top - box.top + table.offsetTop, width: a.width, height: b.bottom - a.top });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    // Także nagłówki lat: zmiana szerokości kolumny nie zawsze zmienia rozmiar tabeli.
    observer.observe(table);
    table.querySelectorAll("th[data-year]").forEach((cell) => observer.observe(cell));
    return () => observer.disconnect();
  }, [data.year, data.regions]);
  // Wiersze alfabetycznie (łatwiej znaleźć województwo); kolor pokazuje kolejność.
  const rows = [...data.regions].sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const compact = heat.length >= HEAT_COMPACT_YEARS;
  return <section className={styles.sec} aria-labelledby="s-gdzie">
    <SectionHead id="s-gdzie" question="Gdzie?" context={mode === "regions" ? `Hospitalizacje na 100 tys. mieszkańców: mapa ${mapYear}, mapa ciepła lat` : `Placówki i miasta ${mapYear}, mapa ciepła lat`}
      tools={<div className={styles.periodToggle} role="group" aria-label="Mapa">
        <button type="button" aria-pressed={mode === "regions"} onClick={() => setMode("regions")}>Województwa</button>
        <button type="button" aria-pressed={mode === "cities"} onClick={() => setMode("cities")}>Miasta</button>
      </div>}
      helpLabel="Jak czytać mapę i mapę ciepła" help={[
        ["Województwa", "— liczba to hospitalizacje na 100 tys. mieszkańców województwa."],
        ["Kolor", `— ile razy więcej albo mniej niż średnia Polski w danym roku (średnia w ${mapYear} r.: ${integer(scale.national)}).`],
        ["Miasta", `— kropka to placówka z co najmniej ${MIN_FACILITY_HOSPITALIZATIONS} hospitalizacjami grupy w roku, przy swoim mieście; pole kropki = liczba hospitalizacji, kolor = wobec mediany placówek w roku. Skala wielkości jest wspólna dla lat. Placówki spoza słownika miast (głównie wsie) nie mają kropki.`],
        "Oś lat nad mapą zmienia tylko rok mapy; przycisk ▶ odtwarza kolejne lata.",
        `Kliknięcie województwa na mapie albo w tabeli zawęża kartę (do ${MAX_REGIONS} naraz).`,
        "Kliknięcie roku w tabeli zmienia rok mapy i całej karty; kliknięcie komórki dodatkowo wybiera województwo.",
      ]} />
    {/* Przy wielu latach mapa ciepła jest ścieśniona (wąskie kolumny, rok jako „’17”), żeby mieściła się obok mapy. */}
    <div className={`${styles.geo} ${compact ? styles.geoCompact : ""}`}>
      <div className={styles.mapCol}>
        {heat.length > 1 ? <YearPlayer years={heat.map((year) => year.year)} index={Math.max(0, heat.findIndex((year) => year.year === mapYear))}
          onIndex={(i) => setMapPick({ base: data.year, year: heat[i].year })} /> : null}
        {mode === "regions" ? <>
          {map ? <RegionMap map={map} cells={mapCells} regions={regions} onToggle={onToggle} colors={REGION_PICK_COLORS} /> : null}
          <div className={base.scale}>
            <span>½ × średniej</span>
            <i className={base.scaleGradient} style={{ background: `linear-gradient(90deg, ${scaleColor(-1)}, ${scaleColor(0)}, ${scaleColor(1)})` }} aria-hidden />
            <span>2 × średniej</span>
          </div>
        </> : <RegionView productCodes={data.productCodes} year={mapYear} method="min" mode="cities" mapOnly embedded
          areas={regions.map((owNfz) => ({ kind: "region" as const, owNfz }))} />}
        {/* Wskazówka „kliknij województwo” jest w „?”; pod mapą tylko wybór i jego akcje. */}
        <div className={styles.mapInfo} aria-live="polite">
          {/* Wybór i „Cała Polska” są w pasku filtra nad kartą; pod mapą tylko przejście do listy świadczeniodawców. */}
          {regions.length
            ? <span className={styles.mapActions}>
              <button type="button" className={styles.primaryLink} onClick={onShowProviders}>Świadczeniodawcy w {regions.length > 1 ? "wybranych województwach" : `województwie ${(names.get(regions[0]) ?? "").toLocaleLowerCase("pl-PL")}`} →</button>
            </span>
            : null}
        </div>
      </div>
      <div className={styles.heatWrap} role="region" aria-label="Mapa ciepła: województwa w latach" tabIndex={0}>
        {/* Jedno tło całej kolumny wybranego roku (od nagłówka do ostatniego wiersza), jak „wybrany rok” na wykresie liniowym. */}
        {band ? <div className={styles.heatBand} style={band} aria-hidden /> : null}
        <table ref={heatRef} className={`${styles.heat} ${compact ? styles.heatCompact : ""}`}>
          <thead><tr>
            <th>Województwo</th>
            {heat.map((year, i) => <th key={year.year} className={`${base.num} ${styles.yearCell} ${heatYearPriority(i, heat.length)}`} data-year={year.year}>
              <button type="button" className={`${styles.yearHead} ${year.year === data.year ? styles.heatOn : ""}`} aria-pressed={year.year === data.year} onClick={() => pickYear(year.year)} title={`Pokaż mapę za ${year.year} r.`}>{compact ? `’${year.year.slice(2)}` : year.year}</button>
            </th>)}
            {heat.length > 1 ? <th className={`${base.num} ${styles.heatChange}`}>{first?.year.slice(2)}→{last?.year.slice(2)}</th> : null}
          </tr></thead>
          <tbody>
            {rows.map((row) => {
              const a = first?.values.get(row.owNfz) ?? 0;
              const b = last?.values.get(row.owNfz) ?? 0;
              const change = a ? ((b - a) / a) * 100 : null;
              return <tr key={row.owNfz} className={regions.includes(row.owNfz) ? base.rowSelected : undefined}>
                <td><button type="button" className={styles.linkCell} aria-pressed={regions.includes(row.owNfz)} onClick={() => onToggle(row.owNfz)} title={titles.get(row.owNfz)}>{heatRegionName(names.get(row.owNfz) ?? row.owNfz)}</button></td>
                {heat.map((year, i) => {
                  const value = year.values.get(row.owNfz) ?? 0;
                  const pos = position(value, year.national);
                  return <td key={year.year} data-year={year.year} className={`${styles.heatCell} ${heatYearPriority(i, heat.length)}`} style={{ background: scaleColor(pos), color: pos > 0.15 ? MAP_SCALE_INK.onHigh : MAP_SCALE_INK.onLow }}>
                    <button type="button" className={styles.heatButton} onClick={() => pickRegionYear(row.owNfz, year.year)} title={`${names.get(row.owNfz)} ${year.year}: ${integer(value)} na 100 tys. — kliknij, żeby pokazać ten rok i województwo`}>{integer(value)}</button>
                  </td>;
                })}
                {heat.length > 1 ? <td className={`${base.num} ${styles.heatChange}`}>{change === null ? "—" : signedPct(change)}</td> : null}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </div>
  </section>;
}

function CostSection({ data, onYear }: { data: JgpPageData; onYear: (year: string) => void }) {
  // Bez średniej na hospitalizację: zestawienie NFZ liczy kwoty na pacjenta, a pacjent może mieć kilka hospitalizacji.
  const cardYears = new Set(data.admissions.map((row) => row.year));
  const bars = data.valuePln;
  const max = Math.max(...bars.map((item) => item.value), 1);
  // Jedna jednostka i jedna liczba miejsc dziesiętnych dla wszystkich słupków (DESIGN.md 3.1).
  const scale = plnScale(bars.map((item) => item.value));
  const at = bars.findIndex((item) => item.year === data.year);
  const latest = at >= 0 ? bars[at] : bars.at(-1);
  const previous = at > 0 ? bars[at - 1] : undefined;
  const change = latest && previous?.value ? ((latest.value - previous.value) / previous.value) * 100 : null;
  const shellRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ year: string; amount: string; pick: boolean; anchor: Box } | null>(null);
  // Wycena w roku karty: stawka na koniec roku i zmiana w ciągu roku (od 2017 r., `valuationForYear`).
  const valuationIn = (year: string) => data.valuation ? valuationForYear(data.valuation, year) : null;
  const valuationYear = valuationIn(data.year);
  const valuationStep = valuationYear?.steps.at(-1) ?? null;
  const oldScale = valuationYear?.oldScale ?? null;
  const valuationText = (year: string) => {
    const item = valuationIn(year);
    if (!item) return null;
    const step = item.steps.at(-1);
    return step ? `${step.previous ? `${integer(step.previous)} → ` : "nowa grupa: "}${integer(step.points)} pkt od ${formatValuationDate(step.from)}` : `${integer(item.points)} pkt`;
  };
  return <section className={styles.sec} aria-labelledby="s-koszt">
    <SectionHead id="s-koszt" question="Za ile?" context="Wycena i kwota świadczeń NFZ, wszystkie lata"
      helpLabel="Jak czytać „Za ile?”" help={[
        ["Wycena", "— punkty za hospitalizację w katalogu JGP NFZ w roku karty (od 2017 r.); po zmianie w ciągu roku: stawka z końca roku, wcześniejsza w opisie boksu. Najechanie na słupek pokazuje wycenę w tym roku."],
        ["Słupki", `— kwota świadczeń rozliczonych przez NFZ w ${scale.unit} (zestawienie produktów JGP). Najechanie pokazuje kwotę z jednostką, kliknięcie słupka zmienia rok karty.`],
        "Karta nie dzieli kwoty przez liczbę hospitalizacji: zestawienie NFZ liczy pacjentów, a pacjent może mieć kilka hospitalizacji.",
      ]} />
    {/* Zestaw boksów jak na karcie szpitala (DESIGN.md 7.1a): jedna linia albo zwarta lista. */}
    <BoxSet label="Wycena i kwota" items={[
      { key: "valuation", label: `Wycena ${data.year}`, value: <b>{valuationYear ? `${integer(valuationYear.points)} pkt` : "—"}</b>,
        what: valuationStep
          ? `od ${formatValuationDate(valuationStep.from)}${valuationStep.previous ? `, wcześniej ${integer(valuationStep.previous)} pkt` : ", nowa grupa"}`
          : oldScale !== null ? `od ${formatValuationDate(POINT_SCALE_FROM)}, wcześniej ${formatOldPoints(oldScale)} pkt × ${OLD_POINT_PLN} zł`
          : valuationYear ? "za hospitalizację" : "brak wyceny w tym roku" },
      { key: "value", label: `Kwota świadczeń ${latest?.year ?? ""}`, value: <b>{latest ? formatPln(latest.value) : "—"}</b>, what: change === null ? "brak poprzedniego roku" : `${signedPct(change)} r/r` },
    ]} />
    {bars.length ? <div ref={shellRef} className={styles.costBars} role="group" aria-label={`Kwota świadczeń NFZ za ${data.jgpCode} w latach`} onMouseLeave={() => setTip(null)}>
      {bars.map((item) => {
        const pick = cardYears.has(item.year);
        const amount = `${scale.format(item.value)} ${scale.unit}`;
        // Kotwica dymka: słupek razem z liczbą nad nim, żeby dymek nie zasłaniał liczby (DESIGN.md 6.3).
        const show = (bar: HTMLElement) => {
          const value = bar.querySelector(`.${styles.costValue}`);
          const fill = bar.querySelector(`.${styles.costFill}`);
          const box = value && fill ? elementBox(value) : null;
          const end = fill ? elementBox(fill) : null;
          setTip({ year: item.year, amount, pick, anchor: box && end
            ? { left: end.left, top: box.top, width: end.width, height: end.top + end.height - box.top }
            : elementBox(bar) });
        };
        return <button
          key={item.year}
          type="button"
          className={`${styles.costBar} ${pick ? styles.costBarPick : ""}`}
          aria-label={`${item.year}: ${amount}${pick ? "; pokaż ten rok" : ""}`}
          aria-pressed={item.year === data.year}
          aria-disabled={!pick}
          onClick={pick ? () => onYear(item.year) : undefined}
          onMouseEnter={(event) => show(event.currentTarget)}
          onFocus={(event) => show(event.currentTarget)}
          onBlur={() => setTip(null)}
        >
          {/* Liczba stoi tuż nad słupkiem: podpis i słupek są razem przyklejone do podstawy. */}
          <span className={styles.costTrack} aria-hidden>
            <span className={styles.costValue}>{scale.format(item.value)}</span>
            <span className={`${styles.costFill} ${item.year === data.year ? styles.costFillOn : ""}`} style={{ height: `${(item.value / max) * 100}%` }} />
          </span>
          <span className={`${styles.costYear} ${item.year === data.year ? styles.costYearOn : ""}`} aria-hidden>{item.year}</span>
        </button>;
      })}
      {tip ? <ChartTooltip anchor={tip.anchor} container={shellRef} kind="bar">
        <TooltipHead title={tip.year} context={`Kwota świadczeń NFZ · ${data.jgpCode}`} />
        <TooltipLines lines={[<b key="v">{tip.amount}</b>, ...(valuationText(tip.year) ? [`Wycena: ${valuationText(tip.year)}`] : []), ...(tip.pick && tip.year !== data.year ? ["Kliknij, żeby pokazać ten rok."] : [])]} />
      </ChartTooltip> : null}
    </div> : <p className={base.note}>Brak danych o rozliczeniach w złotych.</p>}
  </section>;
}


function ProfileSection({ data }: { data: JgpPageData }) {
  return <section className={styles.sec} aria-labelledby="s-profil">
    <SectionHead id="s-profil" question="Jak przyjmowani są pacjenci?" context="Tryb przyjęcia w kraju, wszystkie lata"
      helpLabel="Jak czytać tryb przyjęcia" help={[
        "Najedź na rok albo go dotknij, żeby zobaczyć udziały.",
        ["Nagłe", "— tryb przyjęcia 2 i 3."],
        ["Planowe", "— tryb przyjęcia 6."],
        "Śmiertelność jest miarą w sekcji „Ile?”.",
      ]} />
    <ShareLegend parts={[...ADMISSION_PARTS]} />
    <ShareBars ariaLabel="Tryb przyjęcia w latach" rows={data.admissions.map((row) => ({
      key: row.year, label: row.year, on: row.year === data.year,
      parts: ADMISSION_PARTS.map((part) => ({ ...part, value: row[part.key] })),
    }))} />
  </section>;
}

/** Rodzina wariantów: udział każdego wariantu w hospitalizacjach rodziny w każdym roku; ta grupa w ramce. */
function FamilySection({ data }: { data: JgpPageData }) {
  const family = data.family!;
  const years = data.catalogYears;
  // Kolory wariantów: tokeny danych (błękity, potem skala neutralna), żeby działały w obu motywach.
  const palette = [CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataNeutralStrong, CHART_COLORS.dataNeutral, CHART_COLORS.dataMuted, CHART_COLORS.dataNeutralFaint];
  // Podpis w kolorze `--color-on-data` (biel w dzień) tylko na dwóch najmocniejszych kolorach; w nocy skala i podpisy się odwracają.
  const dark = new Set([0, 1]);
  const totals = years.map((_, j) => family.variants.reduce((sum, variant) => sum + (variant.values[j] ?? 0), 0));
  const own = family.variants.find((variant) => variant.code === data.jgpCode);
  const share = (value: number | null, j: number) => totals[j] ? ((value ?? 0) / totals[j]) * 100 : 0;
  const first = own ? share(own.values[0], 0) : 0;
  const last = own ? share(own.values.at(-1) ?? null, years.length - 1) : 0;
  const name = (variant: { name: string }) => variant.name.toLocaleLowerCase("pl-PL");
  return <section className={styles.sec} aria-labelledby="s-rodzina">
    <SectionHead id="s-rodzina" question="Jak wygląda rodzina?" context={`Udziały wariantów: ${family.name.toLocaleLowerCase("pl-PL")}, wszystkie lata`}
      helpLabel="Jak czytać rodzinę wariantów" help={[
        ["Ramka", `— ta grupa (${data.jgpCode}).`],
        ["Liczba po prawej", "— hospitalizacje całej rodziny."],
        "Dotknięcie albo najechanie wiersza pokazuje udziały wszystkich wariantów.",
        ...family.variants.map((variant): HelpLine => [variant.code, `— ${name(variant)}.`]),
        ...(family.note ? [family.note] : []),
        "Przesunięcie udziałów może wynikać z praktyki leczenia, zmiany katalogu albo sposobu kodowania.",
        "Rodziny to lista redakcyjna (na razie dla E10, H52 i H55).",
      ]} />
    {own ? <p className={styles.lead}>{data.jgpCode}: <b>{pct(last, 0)}</b> hospitalizacji rodziny w {years.at(-1)} r.{years.length > 1 ? ` (w ${years[0]} r.: ${pct(first, 0)})` : ""}.</p> : null}
    {/* Legenda: kod i nazwa; na telefonie sam kod (nazwy w „?” i w dymku wiersza). */}
    <ShareLegend parts={family.variants.map((variant, i) => ({ key: variant.code, label: variant.code, detail: ` ${name(variant)}`, className: "", color: palette[i % palette.length] }))} />
    <ShareBars labels totalUnit="hospitalizacji rodziny" ariaLabel={`Warianty rodziny ${family.name.toLocaleLowerCase("pl-PL")} w latach`} rows={years.map((year, j) => ({
      key: year, label: year, on: year === data.year, total: integer(totals[j]),
      parts: family.variants.map((variant, i) => ({
        key: variant.code, label: `${variant.code} ${name(variant)}`, short: variant.code, value: share(variant.values[j], j),
        className: "", color: palette[i % palette.length], dark: dark.has(i % palette.length), outlined: variant.code === data.jgpCode,
      })),
    }))} />
  </section>;
}

// ——— Ośrodki ———

function ProvidersTab({ data, pool, linePool, comparison, regions, selectedRow, selectedKey, filtered, onSelect, period, onPeriod }: {
  data: JgpPageData; pool: JgpProviderRow[]; linePool: JgpProviderRow[]; comparison: JgpProviderRow[]; regions: string[]; selectedRow: JgpProviderRow | null; selectedKey: string | null; filtered: boolean;
  onSelect: (key: string) => void; period: ChartPeriod; onPeriod: (period: ChartPeriod) => void;
}) {
  // Linie: największe ośrodki każdego roku wykresu (`linePool` ze wszystkich lat), nie tylko wybranego roku.
  // Stała lista linii przy najechaniu (nowa tablica przerysowywałaby wykres przy każdym ruchu myszy).
  const top = useMemo(() => topProvidersOfPeriod(linePool, data.months, TOP_LINES_PER_YEAR), [linePool, data.months]);
  const rankOf = useMemo(() => new Map(data.providers.map((row, i) => [row.key, i + 1])), [data.providers]);
  const regionColor = useMemo(() => regionColors(regions), [regions]);
  // Wybrany ośrodek na wykresie linii: także ośrodek bez hospitalizacji w roku karty (nie ma go w `pool`, jest w `linePool`).
  const selectedLine = useMemo(() => selectedRow ?? (selectedKey ? linePool.find((row) => row.key === selectedKey) ?? null : null), [selectedRow, selectedKey, linePool]);
  const lines = useMemo((): ChartLine[] => {
    const shown = selectedLine && !top.some((row) => row.key === selectedLine.key) ? [...top, selectedLine] : top;
    // Linie ośrodków szare; wybrany ośrodek – linia w kolorze sygnału z podpisem (nazwa).
    // Numer = miejsce w rankingu wybranego roku; ośrodek bez hospitalizacji w tym roku nie ma numeru.
    return shown.map((row) => ({
      key: row.key,
      name: rankOf.has(row.key) ? `${rankOf.get(row.key)}. ${row.name}` : row.name,
      detail: `${formatCityName(row.city)} · OW ${row.voivodeship}`,
      values: row.series,
      // Linia tylko w okresie, w którym ośrodek leczył w tej grupie (np. Miastko w H55: IV 2024 – III 2025).
      activeOnly: true,
      tone: row.key === selectedLine?.key ? "selected" : undefined,
    }));
  }, [top, selectedLine, rankOf]);
  return <>
    {/* Telefon: najpierw tabela „Kto leczy?” (łatwo dotknąć wiersza), potem wykres z wybranym ośrodkiem, potem „Jak leczą?” (CSS `order`). */}
    <section className={`${styles.sec} ${styles.secLines}`} aria-labelledby="s-czas">
      <SectionHead id="s-czas" question="Ile?" context={`Hospitalizacje ${periodWord(period)}`} keepContext tools={<PeriodToggle period={period} onPeriod={onPeriod} />}
        helpLabel="Jak czytać wykres świadczeniodawców" help={[
          ["Linie", `— najwięksi świadczeniodawcy każdego roku (do ${TOP_LINES_PER_YEAR} z roku), w okresie, w którym leczyli w tej grupie.`],
          "Numer przy nazwie to miejsce w kraju w roku karty.",
          "Kliknięcie albo dotknięcie linii wybiera świadczeniodawcę.",
        ]} />
      <GroupLineChart
        months={data.months}
        lines={lines}
        valueLabel="hosp."
        // Bez paska ośrodka pod wykresem: jego miejsce zajmuje wykres (dane ośrodka są w dymku linii).
        height={352}
        onSelect={onSelect}
        selectedColor={CHART_COLORS.signal}
        highlightYear={data.year}
        period={period}
        selectedLabel={selectedLine?.name}
        // Karta JGP bez paska narzędzi Plotly (zdjęcie, powiększanie): wykres ma własne przełączniki.
        modeBar={false}
        ariaLabel={`Wykres liniowy: hospitalizacje ${periodWord(period)} u ${lines.length} ${plural(lines.length, "świadczeniodawcy", "świadczeniodawców", "świadczeniodawców")}`}
      />
    </section>
    <RankingSection data={data} pool={pool} selectedRow={selectedRow} filtered={filtered} regionColor={regionColor} onSelect={onSelect} />
    <HowSection data={data} rows={comparison} regions={regions} selectedRow={selectedRow} onSelect={onSelect} />
  </>;
}

/** Kolumny rankingu z sortowaniem (udział sortuje się tak samo jak hospitalizacje, więc go pomijamy). */
type RankingSortKey = "name" | "hospitalizations" | "change" | "value" | "urgent" | "mortality";

function RankingSection({ data, pool, selectedRow, filtered, regionColor, onSelect }: {
  data: JgpPageData; pool: JgpProviderRow[]; selectedRow: JgpProviderRow | null; filtered: boolean; regionColor: Map<string, string>; onSelect: (key: string) => void;
}) {
  // Rozliczenia NFZ w roku karty (przycisk roku): wspólna jednostka kolumny w nagłówku (DESIGN.md 3.1).
  const valueScale = plnScale(pool.flatMap((row) => row.valuePln === null ? [] : [row.valuePln]));
  // Sortowanie kolumn; bez wyboru kolejność rankingu (hospitalizacje w roku karty). Brak wartości („—”) na końcu.
  const [sort, setSort] = useState<SortState<RankingSortKey>>(null);
  const sorted = useMemo(() => {
    if (!sort) return pool;
    const missing = sort.direction === "asc" ? Infinity : -Infinity;
    return sortTableRows(pool, sort.direction, (row) => {
      switch (sort.key) {
        case "name": return row.name;
        case "hospitalizations": return row.hospitalizations;
        case "change": return yearChangePct(row.hospitalizations, row.previousHospitalizations) ?? missing;
        case "value": return row.valuePln ?? missing;
        case "urgent": return row.urgentPct;
        case "mortality": return row.mortalityPct;
      }
    });
  }, [pool, sort]);
  const header = (key: RankingSortKey, label: string, className?: string) => <SortableTableHeader
    label={label} className={className} active={sort?.key === key} direction={sort?.direction} onSort={() => setSort((current) => nextSortState(current, key))}
  />;
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const visible = mounted ? sorted : sorted.slice(0, SERVER_ROWS);
  const total = pool.reduce((sum, row) => sum + row.hospitalizations, 0);
  const shares = structureShares(pool);
  const colors = [CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft];
  const yearAt = data.admissionYears.indexOf(data.year);
  const previousYear = yearAt > 0 ? data.admissionYears[yearAt - 1] : undefined;
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    const box = scrollRef.current;
    const row = selectedRef.current;
    if (!box || !row) return;
    const header = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    box.scrollTop = Math.max(0, row.offsetTop - header - box.clientHeight / 2 + row.clientHeight / 2);
  }, [selectedRow, pool]);
  return <section className={`${styles.sec} ${styles.secRanking}`} aria-labelledby="s-kto">
    <SectionHead id="s-kto" question="Kto leczy?" context={`Świadczeniodawcy w ${data.year} r.`}
      helpLabel="Jak czytać listę świadczeniodawców" help={[
        `Wszyscy świadczeniodawcy z hospitalizacjami w ${data.year} r.; przewijanie w tabeli.`,
        ["nr", "— miejsce w kraju; liczba z poprzedniego roku w dymku przy r/r."],
        ["NFZ", `— kwota rozliczeń za grupę w ${data.year} r. (od 2019 r.; „—” = brak kwoty).`],
        "Kliknięcie wiersza wybiera świadczeniodawcę; nazwa prowadzi do profilu szpitala.",
      ]} />
    {/* Udział największych w hospitalizacjach: wspólne słupki 100% (`ShareBars`); udziały w dymku (najechanie, dotknięcie). */}
    <div className={styles.struct}>
      <ShareBars labels ariaLabel={`Udział największych w hospitalizacjach ${data.year}`} rows={[{
        key: data.year, label: data.year,
        parts: shares.map((item, i) => ({ key: item.label, label: item.label, short: `${item.label} · ${pct(item.share, 0)}`, value: item.share, className: "", color: colors[i], dark: i < 2 })),
      }]} />
      <p className={styles.structText}><span><b>{integer(pool.length)}</b> {plural(pool.length, "świadczeniodawca", "świadczeniodawcy", "świadczeniodawców")}{filtered ? " po filtrach karty" : ""}</span></p>
    </div>
    <div ref={scrollRef} className={`${base.scrollTable} priority-table`} tabIndex={0} role="region" aria-label={`Lista świadczeniodawców: ${pool.length}`}>
      <table className={base.table}>
        <thead><tr>
          {/* 7 kolumn (DESIGN.md 7.1): miejsce w kraju w drugiej linii nazwy, poprzedni rok w dymku r/r. */}
          {header("name", "Świadczeniodawca")}
          {header("hospitalizations", data.year, base.num)}{header("change", "r/r", `${base.num} col-p2`)}<th className={`${base.num} col-p3`}>Udział</th>{header("value", `NFZ (${valueScale.unit})`, `${base.num} col-p3`)}
          {header("urgent", "Nagłe", `${base.num} col-p2`)}{header("mortality", "Śmiertelność", base.num)}
        </tr></thead>
        <tbody>
          {visible.map((row) => {
            const isSelected = row === selectedRow;
            const change = yearChangePct(row.hospitalizations, row.previousHospitalizations);
            return <tr
              key={row.key}
              ref={isSelected ? selectedRef : undefined}
              className={`${styles.rankRow} ${isSelected ? `${base.rowSelected} ${styles.rankSelected}` : ""}`}
              aria-selected={isSelected}
              tabIndex={0}
              onClick={() => onSelect(row.key)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(row.key); } }}
            >
              <td className={styles.nameCell}>
                {/* Znak jak na wykresach punktowych: gwiazda = wybrany ośrodek, kropka = kolor województwa. */}
                {isSelected ? <i className={styles.selectedStar} role="img" aria-label="wybrany świadczeniodawca" /> : regionColor.has(row.owNfz) ? <i className={styles.dot} style={{ background: regionColor.get(row.owNfz) }} aria-hidden /> : null}
                <ProviderLink owNfz={row.owNfz} nip={row.nip} name={row.name} /><small title={`${formatCityName(row.city)}, ${row.voivodeship}`}>nr {data.providers.indexOf(row) + 1} · {formatCityName(row.city)}<span className={styles.nameRegion}> · {row.voivodeship}</span></small>
              </td>
              <td className={base.num}>{integer(row.hospitalizations)}</td>
              <td className={`${base.num} col-p2`} title={previousYear && row.previousHospitalizations !== null ? `${previousYear}: ${integer(row.previousHospitalizations)}` : undefined}>{row.previousHospitalizations === 0 ? "nowy" : change === null ? "—" : signedPct(change)}</td>
              <td className={`${base.num} col-p3`}>{pct(total ? (row.hospitalizations / total) * 100 : 0)}</td>
              <td className={`${base.num} col-p3`} title={row.valuePln === null ? undefined : `Rozliczenia NFZ za ${data.jgpCode} w ${data.year} r.: ${formatPln(row.valuePln)}`}>{row.valuePln === null ? "—" : valueScale.format(row.valuePln)}</td>
              <td className={`${base.num} col-p2`}>{pct(row.urgentPct, 0)}</td>
              <td className={base.num}>{pct(row.mortalityPct)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </section>;
}

/**
 * „Jak leczą?”: zawsze wszystkie ośrodki (po porównaniu z podobnymi, bez filtra województw).
 * Przy wybranych województwach ich ośrodki mają kolory z mapy, pozostałe są szare.
 * Lejek śmiertelności (granice 95% i 99,8%) rysujemy, gdy grupa ma co najmniej 30 zgonów; przy mniejszej liczbie same punkty.
 */
function HowSection({ data, rows, regions, selectedRow, onSelect }: { data: JgpPageData; rows: JgpProviderRow[]; regions: string[]; selectedRow: JgpProviderRow | null; onSelect: (key: string) => void }) {
  const stats = poolStats(rows);
  const regionColor = useMemo(() => regionColors(regions), [regions]);
  const highlight = regions.length > 0;
  const colorOf = useCallback((row: JgpProviderRow, fallback?: string) => highlight ? regionColor.get(row.owNfz) ?? OTHER_POINT : fallback, [highlight, regionColor]);
  // Wybrany ośrodek: gwiazda w kolorze sygnału bez podpisu, na obu wykresach (`ProviderScatter`).
  const point = useCallback((row: JgpProviderRow, y: number, line: string, color?: string): ScatterPoint => ({
    key: row.key, name: row.name, lines: [`${formatCityName(row.city)} · OW ${row.voivodeship}`, line], x: row.hospitalizations, y, selected: row === selectedRow, color,
  }), [selectedRow]);
  const urgency = useMemo(() => rows.map((row) => point(row, row.urgentPct, `${integer(row.hospitalizations)} hosp. · nagłe ${pct(row.urgentPct)}`, colorOf(row))), [rows, point, colorOf]);
  const showFunnel = hasEnoughDeathsForFunnel(stats.deaths);
  const mortality = useMemo(() => {
    const points = rows.map((row) => {
      const status = showFunnel ? funnelStatus(row.mortalityPct, stats.mortalityPct, row.hospitalizations) : null;
      return point(row, row.mortalityPct, `${integer(row.hospitalizations)} hosp. · ${integer(row.deaths)} zgonów · ${pct(row.mortalityPct)}${status ? ` · ${status}` : ""}`, colorOf(row, status ? FUNNEL_STATUS_COLORS[status] : undefined));
    });
    if (!showFunnel) return { points, curves: NO_CURVES };
    const curves: ScatterCurve[] = funnelLines(stats.mortalityPct, Math.max(...rows.map((row) => row.hospitalizations)));
    return { points, curves };
  }, [rows, point, colorOf, showFunnel, stats.mortalityPct]);
  // Mały ośrodek ze skrajną śmiertelnością (np. 1 hospitalizacja i 1 zgon) nie wyznacza skali osi.
  const mortalityCap = useMemo(() => outlierCap(mortality.points), [mortality.points]);
  const aboveCap = mortalityCap === null ? 0 : mortality.points.filter((p) => p.y > mortalityCap).length;
  const referenceUrgent = useMemo(() => ({ y: stats.urgentPct, label: `średnia: ${pct(stats.urgentPct)}` }), [stats.urgentPct]);
  // Średnia poniżej 0,5% (np. B19G) nie ma linii: leży prawie na podstawie (`showsMortalityReference`).
  const showsMean = showsMortalityReference(stats.mortalityPct);
  const referenceMortality = useMemo(() => showsMean
    ? { y: stats.mortalityPct, label: `średnia: ${pct(stats.mortalityPct, stats.mortalityPct < 1 ? 2 : 1)}` }
    : undefined, [stats.mortalityPct, showsMean]);
  // Objaśnienia wykresów w ikonie „?” przy tytule, nie w akapicie pod wykresem (`mortalityChartHelp`).
  const mortalityHelp = mortalityChartHelp({
    state: showFunnel ? "funnel" : "few-deaths", showsMean,
    aboveCap: mortalityCap === null ? null : { count: aboveCap, cap: mortalityCap }, selectable: true,
  });
  const urgentHelp = [
    "Punkt to świadczeniodawca: liczba hospitalizacji i udział przyjęć nagłych (kody 2 i 3).",
    "Linia kropkowana: średnia wszystkich świadczeniodawców.",
    "Kliknięcie punktu wybiera świadczeniodawcę.",
  ];
  const names = new Map(data.regions.map((row) => [row.owNfz, row.name]));
  // Legendy „Jak leczą?”. Na karcie: województwa nad wykresami, skala lejka w pionie w prawym górnym rogu wykresu.
  // Wybrany ośrodek ma w legendzie miejsce tylko w powiększeniu: tam wszystkie pozycje są w jednym wierszu pod wykresem.
  // Z wyróżnionymi województwami punkty mają ich kolory, więc legenda lejka pokazuje tylko linie granic.
  const selectedItem = selectedRow ? <SelectedLegendItem name={selectedRow.name} /> : null;
  const regionItems = highlight ? <>
    {regions.map((ow) => <li key={ow}><span className={base.swatch} style={{ background: regionColor.get(ow) }} aria-hidden />{(names.get(ow) ?? ow).toLocaleLowerCase("pl-PL")}</li>)}
    <li><span className={base.swatch} style={{ background: OTHER_POINT }} aria-hidden />pozostali świadczeniodawcy</li>
  </> : null;
  const regionLegend = highlight ? <ul className={base.legend} aria-label="Legenda województw">{regionItems}</ul> : null;
  const expandedLegend = (funnel: boolean) => funnel
    ? <FunnelLegend statuses={!highlight}>{selectedItem}{regionItems}</FunnelLegend>
    : selectedItem || highlight ? <ul className={base.legend} aria-label="Legenda">{selectedItem}{regionItems}</ul> : null;
  return <section className={styles.sec} aria-labelledby="s-jak">
    <SectionHead id="s-jak" question="Jak leczą?" context={`Wszyscy świadczeniodawcy w ${data.year} r.${highlight ? "; wybrane województwa w kolorach" : ""}`} />
    {regionLegend}
    <div className={styles.two}>
      <div>
        <h3 className={base.chartTitle}>Udział przyjęć nagłych <InfoTip label={<HelpLines lines={urgentHelp} />} ariaLabel="Jak czytać wykres przyjęć nagłych" /></h3>
        <ChartExpand title={`${data.jgpCode}: udział przyjęć nagłych u świadczeniodawców, ${data.year}`} explorer={{ href: explorerHref(data.jgpCode, "admissions", { year: data.year, regions }), label: "Tryb przyjęcia" }}>
          {(expanded) => <><ProviderScatter points={urgency} xTitle="Hospitalizacje" yTitle="Nagłe" ySuffix="%" reference={referenceUrgent} onSelect={onSelect} height={expanded ? 600 : 300} modeBar={false} ariaLabel={`Wykres punktowy: ${rows.length} ${plural(rows.length, "świadczeniodawca", "świadczeniodawcy", "świadczeniodawców")}, liczba hospitalizacji i udział przyjęć nagłych`} />{expanded ? expandedLegend(false) : null}</>}
        </ChartExpand>
      </div>
      <div>
        <h3 className={base.chartTitle}>{showFunnel ? "Śmiertelność i granice odchyleń" : "Śmiertelność"} <InfoTip label={<HelpLines lines={mortalityHelp} />} ariaLabel="Jak czytać wykres śmiertelności" /></h3>
        <ChartExpand title={`${data.jgpCode}: ${showFunnel ? "śmiertelność i granice odchyleń" : "śmiertelność"}, ${data.year}`} explorer={{ href: explorerHref(data.jgpCode, "mortality", { year: data.year, regions }), label: "Kto leczy" }}>
          {(expanded) => <div className={styles.cornerLegendFrame}><ProviderScatter points={mortality.points} curves={mortality.curves} xTitle="Hospitalizacje" yTitle="Śmiertelność" ySuffix="%" reference={referenceMortality} onSelect={onSelect} height={expanded ? 600 : 300} yCap={mortalityCap} modeBar={false} ariaLabel={`${showFunnel ? "Wykres punktowy z granicami odchyleń" : "Wykres punktowy"}: ${rows.length} ${plural(rows.length, "świadczeniodawca", "świadczeniodawcy", "świadczeniodawców")}, śmiertelność względem liczby hospitalizacji`} />{expanded ? expandedLegend(showFunnel) : showFunnel ? <FunnelLegend corner statuses={!highlight} /> : null}</div>}
        </ChartExpand>
      </div>
    </div>
  </section>;
}
