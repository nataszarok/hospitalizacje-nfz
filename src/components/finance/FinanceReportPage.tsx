"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArticleToc } from "@/components/articles/ArticleToc";
import { DataCard } from "@/components/portal/DataCard";
import { PageHeader, pageContainerClass } from "@/components/portal/PageHeader";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import { CHART_COLORS, SEVERITY_COLORS } from "@/lib/chartPalette";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import {
  bucketRows, costGrowth, costStructure, COST_PARTS, DEBT_BUCKETS, filterHospitals, LIQUIDITY_BUCKETS, liquidityByStaffShare,
  lossesByLevel, median, previousYear, resultByYear, rowsForYear, total, type FinanceBucket, type FinanceReport, type FinanceRow,
} from "@/lib/financeReport";
import { DEFAULT_FINANCE_STATE, financeUrlSearch, readFinanceUrlState, type FinanceUrlState } from "@/lib/financeUrlState";
import { formatPln } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import { loadFinanceReport } from "@/lib/staticData";
import catalog from "@/components/jgp/JgpCatalog.module.css";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import { FinanceBarRows, FinanceLegend, FinanceStackRows, FinanceYearBars, percent, ratio, signedPercent, type FinanceBarRow } from "./FinanceCharts";
import { FinanceLiquidityMap, LowestLiquidityList } from "./FinanceLiquidityMap";
import { FinanceScatter } from "./FinanceScatter";
import { FinanceTable } from "./FinanceTable";
import styles from "./FinanceReport.module.css";

export const FINANCE_SOURCE = "Sprawozdania finansowe szpitali, Repozytorium Dokumentów Finansowych KRS";
const hospitals = (n: number) => `${n.toLocaleString("pl-PL")} ${plural(n, "szpital", "szpitale", "szpitali")}`;
const COST_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataFaint];

/**
 * Spis treści raportu: jedna pozycja = jedna karta (kotwica `<id>-karta`, `DataCard layout="aside"`) albo tabela.
 * Kolejność jak na stronie.
 */
export const FINANCE_TOC = [
  { id: "finanse-straty-karta", label: "Szpitale ze stratą" },
  { id: "finanse-wynik-karta", label: "Wynik netto razem" },
  { id: "finanse-struktura-karta", label: "Struktura kosztów" },
  { id: "finanse-wzrost-karta", label: "Wzrost kosztów" },
  { id: "finanse-zobowiazania-karta", label: "Zobowiązania" },
  { id: "finanse-plynnosc-karta", label: "Płynność" },
  { id: "finanse-mapa-karta", label: "Mapa płynności" },
  { id: "finanse-kadra-karta", label: "Kadra a płynność" },
  { id: "szpitale", label: "Wszystkie szpitale" },
] as const;

/** Wiersze przedziałów (np. płynność): liczba szpitali i udział, w dymku najgorsze szpitale przedziału. */
function bucketBarRows(rows: FinanceRow[], buckets: FinanceBucket[], value: (row: FinanceRow) => number | null, format: (v: number) => string): FinanceBarRow[] {
  const { buckets: out, count } = bucketRows(rows, buckets, value);
  const max = Math.max(...out.map((b) => b.rows.length), 1);
  return out.map(({ bucket, rows: inBucket }) => ({
    key: bucket.label,
    label: bucket.label,
    value: inBucket.length / max,
    color: SEVERITY_COLORS[bucket.level],
    valueText: inBucket.length.toLocaleString("pl-PL"),
    valueSub: percent(count ? inBucket.length / count : null),
    tooltip: {
      title: bucket.label,
      context: hospitals(inBucket.length),
      lines: [...inBucket.slice(0, 6).map(({ row, value: v }) => <>{row.hospital.name}: <b>{format(v)}</b></>), ...(inBucket.length > 6 ? [`i ${inBucket.length - 6} innych`] : [])],
    },
  }));
}

/**
 * Raport „Finanse szpitali” (`/finanse`): wynik, koszty, zobowiązania i płynność szpitali sieci PSZ ze sprawozdań w KRS,
 * zawsze za najnowszy rok raportu. Układ: po lewej filtr poziomu sieci i spis treści (przyklejone), po prawej karty —
 * każda w osobnym wierszu, tekst 25% i wykres 75% (`DataCard layout="aside"`), na końcu tabela szpitali.
 */
export function FinanceReportPage() {
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<FinanceUrlState>(DEFAULT_FINANCE_STATE);
  useEffect(() => {
    let cancelled = false;
    loadFinanceReport().then((data) => {
      if (cancelled) return;
      setReport(data);
      setState(readFinanceUrlState(window.location.search, data.levels.length));
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const write = useCallback((next: FinanceUrlState) => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${financeUrlSearch(next)}${window.location.hash}`);
    setState(next);
  }, []);

  const year = report?.latest ?? "";
  const view = useMemo(() => {
    if (!report) return null;
    const level = state.level === null ? "" : report.levels[state.level] ?? "";
    const list = filterHospitals(report.hospitals, level);
    const rows = rowsForYear(list, report.latest);
    return { list, level, prev: previousYear(report.years, report.latest), rows, missing: list.length - rows.length };
  }, [report, state.level]);

  const header = <PageHeader
    eyebrow={<>Finanse szpitali · {year || "sprawozdania z KRS"}</>}
    title="Finanse szpitali"
    lead={<p>Przychody, wynik, koszty, zobowiązania i płynność szpitali sieci PSZ z rocznych sprawozdań finansowych w KRS. Raport obejmuje szpitale, które złożyły sprawozdanie za {year || "najnowszy rok"}. Kliknij szpital, aby otworzyć jego kartę.</p>}
    kpis={view ? (() => {
      const losers = view.rows.filter((r) => (r.year.values.wynik_netto ?? 0) < 0).length;
      const result = total(view.rows, (r) => r.year.values.wynik_netto);
      return [
        { label: `Szpitale ze sprawozdaniem ${year}`, value: view.rows.length.toLocaleString("pl-PL"), unit: plural(view.rows.length, "szpital", "szpitale", "szpitali"), note: view.missing ? `${view.missing} bez sprawozdania za ${year} r.` : "sieć PSZ" },
        { label: "Przychody razem", value: formatPln(total(view.rows, (r) => r.year.revenue)), note: `${year} r.` },
        { label: "Wynik netto razem", value: formatPln(result), note: `${result < 0 ? "strata" : "zysk"} w ${year} r.` },
        { label: "Szpitale ze stratą", value: percent(view.rows.length ? losers / view.rows.length : null), unit: "ze stratą", note: hospitals(losers) },
      ];
    })() : undefined}
  />;

  const side = (levels: string[]) => <aside className={styles.side} aria-label="Ustawienia i spis treści">
    <label className={styles.sideFilter}>
      <span className={catalog.label}>Sieć szpitali (PSZ)</span>
      <select value={state.level ?? ""} disabled={!levels.length} onChange={(event) => write({ ...state, level: event.target.value === "" ? null : Number(event.target.value) })}>
        <option value="">wszystkie poziomy</option>
        {levels.map((level, i) => <option key={level} value={i}>{level}</option>)}
      </select>
    </label>
    <ArticleToc items={FINANCE_TOC} title="W tym raporcie" className={styles.toc} />
  </aside>;

  if (!report || !view) return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side([])}
      <div className={styles.content}>
        {failed ? <p role="alert">Nie udało się pobrać danych finansów. Odśwież stronę.</p> : <>
          <LoadingStatus>Wczytywanie raportu finansów</LoadingStatus>
          <Skeleton height={340} />
          <Skeleton height={340} />
        </>}
      </div>
    </div>
  </main>;

  const { rows, prev } = view;
  const d = (r: FinanceRow) => r.year;
  const losses = lossesByLevel(view.list, report.levels, year, prev);
  const results = resultByYear(view.list, report.years, year);
  const resultNow = results.at(-1)?.total ?? 0;
  const structureRows = [{ key: "all", label: "Wszystkie", rows }, ...report.levels.map((level) => ({ key: level, label: level, rows: rows.filter((r) => r.hospital.level === level) }))]
    .filter((g) => g.rows.length && (!view.level || g.key !== "all")).map((g) => {
      const s = costStructure(g.rows);
      return { key: g.key, label: g.label, sub: hospitals(s.count), parts: s.parts.map((p, i) => ({ key: p.key, label: p.label, value: p.value, color: COST_COLORS[i] })) };
    });
  const allStructure = costStructure(rows);
  const staffAndServices = allStructure.total ? (allStructure.parts[0].value + allStructure.parts[1].value) / allStructure.total : null;
  const growth = prev ? costGrowth(view.list, year, prev) : null;
  const growthTop = growth?.parts[0];
  const growthMax = Math.max(...(growth?.parts.map((p) => p.delta) ?? [1]), 1);
  const negativeEquity = rows.filter((r) => (r.year.values.fundusz_wlasny ?? 0) < 0).length;
  const debt = total(rows, (r) => r.year.debt);
  const below1 = rows.filter((r) => r.year.liquidity !== null && r.year.liquidity < 1).length;
  const staffGroups = liquidityByStaffShare(rows);
  const [lowStaff, , highStaff] = staffGroups.groups;
  const card = { estimate: false, source: FINANCE_SOURCE, layout: "aside" as const };

  return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side(report.levels)}
      <div className={styles.content}>
        <section className={styles.section} aria-labelledby="wynik-title">
          <h2 id="wynik-title" className={summary.sectionTitle}>Wynik</h2>
          <DataCard id="finanse-straty" {...card} kicker={`Wynik · ${year}`} title="Ile szpitali kończy rok ze stratą?"
            lead={<><strong>{percent(rows.length ? rows.filter((r) => (r.year.values.wynik_netto ?? 0) < 0).length / rows.length : null)}</strong> szpitali ma stratę netto w {year} r.</>}
            description={<>
              <p>Pasek: odsetek szpitali ze stratą w każdym poziomie sieci. Cienki pasek pod spodem: {prev ?? "rok poprzedni"}, te same szpitale.</p>
              <p>Strata netto: pozycja „Zysk (strata) netto” rachunku zysków i strat poniżej zera.</p>
            </>}>
            <FinanceBarRows label="Odsetek szpitali ze stratą według poziomu sieci" rows={losses.map((l) => ({
              key: l.level, label: l.level, sub: hospitals(l.count), value: l.share, previous: l.prevShare, color: CHART_COLORS.data,
              valueText: percent(l.share), valueSub: l.prevShare === null ? undefined : `${prev}: ${percent(l.prevShare)}`,
              tooltip: { title: `Szpitale ${l.level}`, context: `${year} r.`, lines: [<>Ze stratą: <b>{l.losses} z {l.count}</b></>, ...(l.prevShare === null ? [] : [<>{prev} r. (te same {l.prevCount}): {percent(l.prevShare)}</>])] },
            }))} />
          </DataCard>
          <DataCard id="finanse-wynik" {...card} kicker={`Wynik · ${results[0]?.year ?? year}–${year}`} title="Jaki jest łączny wynik szpitali?"
            lead={<>Wynik netto razem: <strong className={resultNow < 0 ? styles.negative : undefined}>{formatPln(resultNow)}</strong> w {year} r.</>}
            description={<p>Suma wyników netto {hospitals(rows.length)} ze sprawozdaniem za {year} r. Wcześniejsze lata: te same szpitale (pod rokiem liczba szpitali, które złożyły sprawozdanie i za ten rok).</p>}>
            <FinanceYearBars items={results.map((r) => ({ year: r.year, value: r.total, note: hospitals(r.count) }))} selected={year} format={formatPln} label="Wynik netto razem w latach" />
          </DataCard>
        </section>

        <section className={styles.section} aria-labelledby="koszty-title">
          <h2 id="koszty-title" className={summary.sectionTitle}>Koszty</h2>
          <DataCard id="finanse-struktura" {...card} kicker={`Koszty · ${year}`} title="Na co szpitale wydają pieniądze?"
            lead={<>Kadra (wynagrodzenia, ubezpieczenia i usługi obce) to <strong>{percent(staffAndServices)}</strong> kosztów operacyjnych.</>}
            description={<>
              <p>Koszty działalności operacyjnej według rodzaju. Kontrakty lekarzy i pielęgniarek są zwykle w usługach obcych, ale część szpitali księguje je w wynagrodzeniach.</p>
              <p>Przy rachunku kalkulacyjnym podział pochodzi z noty do sprawozdania; bez noty szpital nie wchodzi do struktury.</p>
            </>}>
            <FinanceStackRows label="Struktura kosztów według poziomu sieci" rows={structureRows} format={formatPln} />
            <FinanceLegend items={COST_PARTS.map((p, i) => ({ label: p.label, color: COST_COLORS[i] }))} />
          </DataCard>
          {growth && growthTop && prev ? <DataCard id="finanse-wzrost" {...card} kicker={`Koszty · ${prev}–${year}`} title="Które koszty rosły najbardziej?"
            lead={<><strong>{growth.costDelta > 0 ? "+" : ""}{formatPln(growth.costDelta)}</strong> kosztów operacyjnych w {year} wobec {prev} r. ({signedPercent(growth.costBefore ? growth.costDelta / growth.costBefore : null)}; przychody netto {signedPercent(growth.revenueChange)}).</>}
            description={<>
              <p>Najwięcej przybyło w pozycji <b>{growthTop.label.toLowerCase()}</b>: {formatPln(growthTop.delta)}{growth.costDelta > 0 ? `, ${percent(growthTop.delta / growth.costDelta)} całego wzrostu` : ""}.</p>
              <p>{hospitals(growth.count)} ze sprawozdaniami za oba lata i z podziałem kosztów według rodzaju: obie sumy dotyczą tych samych szpitali.</p>
            </>}>
            <FinanceBarRows label="Przyrost kosztów według rodzaju" rows={growth.parts.map((p) => ({
              key: p.key, label: p.label, value: Math.max(0, p.delta) / growthMax, color: p === growthTop ? CHART_COLORS.dataStrong : CHART_COLORS.data,
              valueText: `${p.delta > 0 ? "+" : ""}${formatPln(p.delta)}`, valueSub: `${signedPercent(p.change)} r/r`,
              tooltip: { title: p.label, lines: [<>{prev} r.: {formatPln(p.before)}</>, <>{year} r.: {formatPln(p.now)}</>, <>Zmiana: <b>{p.delta > 0 ? "+" : ""}{formatPln(p.delta)}</b> ({signedPercent(p.change)})</>] },
            }))} />
          </DataCard> : null}
        </section>

        <section className={styles.section} aria-labelledby="zobowiazania-title">
          <h2 id="zobowiazania-title" className={summary.sectionTitle}>Zobowiązania i płynność</h2>
          <DataCard id="finanse-zobowiazania" {...card} kicker={`Zobowiązania · ${year}`} title="Ile szpitale są winne?"
            lead={<><strong>{formatPln(debt)}</strong> zobowiązań na koniec {year} r. Ujemny kapitał własny: {hospitals(negativeEquity)}.</>}
            description={<>
              <p>Zobowiązania długo- i krótkoterminowe z bilansu (bez rezerw) jako odsetek rocznych przychodów. Im ciemniej, tym gorzej.</p>
              <p>Sprawozdanie nie podaje zobowiązań wymagalnych (po terminie). Ujemny kapitał własny: zobowiązania większe niż majątek.</p>
            </>}>
            <FinanceBarRows label="Szpitale według zobowiązań do przychodów" rows={bucketBarRows(rows, DEBT_BUCKETS, (r) => d(r).debtToRevenue, (v) => percent(v))} />
          </DataCard>
          <DataCard id="finanse-plynnosc" {...card} kicker={`Płynność · ${year}`} title="Czy szpitale mają z czego płacić bieżące rachunki?"
            lead={<><strong>{hospitals(below1)}</strong> ma płynność bieżącą poniżej 1. Mediana: {ratio(median(rows.map((r) => d(r).liquidity)))}.</>}
            description={<p>Płynność bieżąca: aktywa obrotowe podzielone przez zobowiązania krótkoterminowe. Poniżej 1: majątek obrotowy nie pokrywa zobowiązań na najbliższy rok. Im ciemniej, tym gorzej.</p>}>
            <FinanceBarRows label="Szpitale według płynności bieżącej" rows={bucketBarRows(rows, LIQUIDITY_BUCKETS, (r) => d(r).liquidity, ratio)} />
          </DataCard>
          <DataCard id="finanse-mapa" {...card} kicker={`Płynność · ${year}`} title="Gdzie są szpitale z problemem płynności?"
            lead={<>Im niższa płynność, tym <strong>większa i ciemniejsza</strong> kropka.</>}
            description={<>
              <p>Kropka: szpital w mieście siedziby; sprawozdanie obejmuje wszystkie jego placówki. Bilans na 31 grudnia {year} r.</p>
              <LowestLiquidityList rows={rows} />
            </>}>
            <FinanceLiquidityMap rows={rows} year={year} />
          </DataCard>
          <DataCard id="finanse-kadra" {...card} kicker={`Płynność · kadra · ${year}`} title="Czy szpitale z droższą kadrą mają gorszą płynność?"
            lead={highStaff && lowStaff ? <>Kadra ponad <strong>{percent(highStaff.from)}</strong> kosztów: mediana płynności <strong>{ratio(highStaff.liquidity)}</strong> ({percent(highStaff.below1)} poniżej 1). Kadra do {percent(lowStaff.to)}: <strong>{ratio(lowStaff.liquidity)}</strong> ({percent(lowStaff.below1)} poniżej 1).</> : null}
            description={<>
              <p>Oś pozioma: wynagrodzenia, ubezpieczenia i usługi obce jako odsetek kosztów operacyjnych. Oś pionowa: płynność bieżąca w skali logarytmicznej (0,5 i 2 leżą tak samo daleko od 1).</p>
              <p>Pusty krążek przy krawędzi: wartość poza osią (powyżej 8 albo poniżej 0,125).</p>
              <p>Grupy we wniosku: trzy grupy według udziału kadry, po tyle samo szpitali ({hospitals(staffGroups.count)} z podziałem kosztów).</p>
            </>}>
            <FinanceScatter rows={rows} year={year} />
          </DataCard>
        </section>

        <section id="szpitale" className={`${styles.section} ${styles.tableSection}`} aria-label="Wszystkie szpitale">
          <FinanceTable rows={rows} year={year} sort={state.sort} onSort={(sort) => write({ ...state, sort })} missing={view.missing} />
        </section>

        <p className={summary.footerNote}>
          Źródło: sprawozdania finansowe szpitali sieci PSZ z Repozytorium Dokumentów Finansowych KRS (pliki XML, a gdy ich nie ma — PDF sprawdzone ręcznie).
          Szpital, który prowadzi kilka placówek, ma jedno sprawozdanie. Szacunek wynagrodzeń i ubezpieczeń: gdy nota podaje je jedną kwotą.
          {" "}<Link href={DASHBOARD_HREFS.hospitals}>Katalog szpitali</Link>
        </p>
      </div>
    </div>
  </main>;
}
