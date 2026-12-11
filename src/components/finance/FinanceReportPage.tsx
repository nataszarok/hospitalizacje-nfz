"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DataCard } from "@/components/portal/DataCard";
import { PageHeader, pageContainerClass } from "@/components/portal/PageHeader";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import { CHART_COLORS, SEVERITY_COLORS } from "@/lib/chartPalette";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import {
  bucketRows, costGrowth, costStructure, COST_PARTS, DEBT_BUCKETS, FINANCE_FORMS, filterHospitals, LIQUIDITY_BUCKETS, liquidityByStaffShare,
  lossesByLevel, median, previousYear, resultByYear, rowsForYear, total, type FinanceBucket, type FinanceReport, type FinanceRow,
} from "@/lib/financeReport";
import { DEFAULT_FINANCE_STATE, financeUrlSearch, readFinanceUrlState, type FinanceUrlState } from "@/lib/financeUrlState";
import { formatPln } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import { loadFinanceReport } from "@/lib/staticData";
import catalog from "@/components/jgp/JgpCatalog.module.css";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import { FinanceBarRows, FinanceLegend, FinanceStackRows, FinanceYearBars, percent, ratio, signedPercent, type FinanceBarRow } from "./FinanceCharts";
import { FinanceLiquidityMap } from "./FinanceLiquidityMap";
import { FinanceScatter } from "./FinanceScatter";
import { FinanceTable } from "./FinanceTable";
import styles from "./FinanceReport.module.css";

export const FINANCE_SOURCE = "Sprawozdania finansowe szpitali, Repozytorium Dokumentów Finansowych KRS";
const hospitals = (n: number) => `${n.toLocaleString("pl-PL")} ${plural(n, "szpital", "szpitale", "szpitali")}`;
const COST_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataFaint];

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

/** Raport „Finanse szpitali” (`/finanse`): wynik, koszty, zobowiązania i płynność szpitali sieci PSZ ze sprawozdań w KRS. */
export function FinanceReportPage() {
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<FinanceUrlState>(DEFAULT_FINANCE_STATE);
  useEffect(() => {
    let cancelled = false;
    loadFinanceReport().then((data) => {
      if (cancelled) return;
      setReport(data);
      setState(readFinanceUrlState(window.location.search, data.years, data.levels.length));
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const write = useCallback((next: FinanceUrlState) => {
    if (!report) return;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${financeUrlSearch(next, report.latest)}${window.location.hash}`);
    setState(next);
  }, [report]);

  const year = state.year ?? report?.latest ?? "";
  const view = useMemo(() => {
    if (!report) return null;
    const level = state.level === null ? "" : report.levels[state.level] ?? "";
    const list = filterHospitals(report.hospitals, { level, form: state.form });
    const prev = previousYear(report.years, year);
    const rows = rowsForYear(list, year);
    return { list, prev, rows, missing: list.length - rows.length };
  }, [report, state.level, state.form, year]);

  const header = <PageHeader
    eyebrow={<>Finanse szpitali · {year || "sprawozdania z KRS"}</>}
    title="Finanse szpitali"
    lead={<p>Przychody, wynik, koszty, zobowiązania i płynność szpitali sieci PSZ z rocznych sprawozdań finansowych w KRS. Każdy rok liczymy osobno: zestawienie za rok obejmuje szpitale, które złożyły sprawozdanie za ten rok. Kliknij szpital, aby otworzyć jego kartę.</p>}
    kpis={view && report ? (() => {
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

  if (!report || !view) return <main id="main-content" className={summary.page}>
    {header}
    <div className={pageContainerClass}>
      {failed ? <p role="alert">Nie udało się pobrać danych finansów. Odśwież stronę.</p> : <>
        <LoadingStatus>Wczytywanie raportu finansów</LoadingStatus>
        <Skeleton height={56} style={{ marginTop: 24 }} />
        <div className={summary.grid} style={{ marginTop: 24 }}><Skeleton height={320} /><Skeleton height={320} /></div>
      </>}
    </div>
  </main>;

  const { rows, prev } = view;
  const d = (r: FinanceRow) => r.year;
  const losses = lossesByLevel(view.list, report.levels, year, prev);
  const results = resultByYear(view.list, report.years);
  const resultScale = (v: number) => formatPln(v);
  const structureRows = [{ key: "all", label: "Wszystkie", rows }, ...report.levels.map((level) => ({ key: level, label: level, rows: rows.filter((r) => r.hospital.level === level) }))]
    .filter((g) => g.rows.length).map((g) => {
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
  const update = (patch: Partial<FinanceUrlState>) => write({ ...state, ...patch });
  const filtered = state.level !== null || state.form !== "" || (state.year !== null && state.year !== report.latest);

  return <main id="main-content" className={summary.page}>
    {header}
    <div className={pageContainerClass}>
      <div className={`${catalog.filters} ${styles.filters}`} role="group" aria-label="Ustawienia raportu">
        <label>
          <span className={catalog.label}>Rok</span>
          <select value={year} onChange={(event) => update({ year: event.target.value })}>
            {[...report.years].reverse().map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label>
          <span className={catalog.label}>Sieć szpitali (PSZ)</span>
          <select value={state.level ?? ""} onChange={(event) => update({ level: event.target.value === "" ? null : Number(event.target.value) })}>
            <option value="">wszystkie poziomy</option>
            {report.levels.map((level, i) => <option key={level} value={i}>{level}</option>)}
          </select>
        </label>
        <label>
          <span className={catalog.label}>Forma</span>
          <select value={state.form} onChange={(event) => update({ form: event.target.value })}>
            <option value="">wszystkie</option>
            {FINANCE_FORMS.map((form) => <option key={form} value={form}>{form}</option>)}
          </select>
        </label>
        <button type="button" className={catalog.clear} disabled={!filtered} onClick={() => update({ year: null, level: null, form: "" })}>Wyczyść filtry</button>
      </div>

      <section id="wynik" className={summary.section} aria-labelledby="wynik-title">
        <h2 id="wynik-title" className={summary.sectionTitle}>Wynik</h2>
        <div className={summary.grid}>
          <DataCard id="finanse-straty" kicker={`Wynik · ${year}`} title="Ile szpitali kończy rok ze stratą?" estimate={false} source={FINANCE_SOURCE}
            lead={<><strong>{percent(rows.length ? rows.filter((r) => (r.year.values.wynik_netto ?? 0) < 0).length / rows.length : null)}</strong> szpitali ma stratę netto w {year} r. Cienki pasek: {prev ?? "rok poprzedni"} (te same szpitale).</>}
            description={<p>Strata netto: pozycja „Zysk (strata) netto” rachunku zysków i strat poniżej zera. Rok poprzedni liczymy tylko dla szpitali, które mają sprawozdania za oba lata.</p>}>
            <FinanceBarRows label="Odsetek szpitali ze stratą według poziomu sieci" rows={losses.map((l) => ({
              key: l.level, label: l.level, sub: hospitals(l.count), value: l.share, previous: l.prevShare, color: CHART_COLORS.data,
              valueText: percent(l.share), valueSub: l.prevShare === null ? undefined : `${prev}: ${percent(l.prevShare)}`,
              tooltip: { title: `Szpitale ${l.level}`, context: `${year} r.`, lines: [<>Ze stratą: <b>{l.losses} z {l.count}</b></>, ...(l.prevShare === null ? [] : [<>{prev} r. (te same {l.prevCount}): {percent(l.prevShare)}</>])] },
            }))} />
          </DataCard>
          <DataCard id="finanse-wynik" kicker={`Wynik · ${report.years[0]}–${report.years.at(-1)}`} title="Jaki jest łączny wynik szpitali?" estimate={false} source={FINANCE_SOURCE}
            lead={<>Wynik netto razem: <strong className={(results.find((r) => r.year === year)?.total ?? 0) < 0 ? styles.negative : undefined}>{formatPln(results.find((r) => r.year === year)?.total ?? 0)}</strong> w {year} r.</>}
            description={<p>Suma wyników netto szpitali, które złożyły sprawozdanie za dany rok. Liczba szpitali różni się między latami (pod rokiem), więc lata porównuj ostrożnie.</p>}>
            <FinanceYearBars items={results.map((r) => ({ year: r.year, value: r.total, note: hospitals(r.count) }))} selected={year} format={resultScale} label="Wynik netto razem w latach" />
          </DataCard>
        </div>
      </section>

      <section id="koszty" className={summary.section} aria-labelledby="koszty-title">
        <h2 id="koszty-title" className={summary.sectionTitle}>Koszty</h2>
        <div className={summary.grid}>
          <DataCard id="finanse-struktura" wide kicker={`Koszty · ${year}`} title="Na co szpitale wydają pieniądze?" estimate={false} source={FINANCE_SOURCE}
            lead={<>Kadra (wynagrodzenia, ubezpieczenia i usługi obce) to <strong>{percent(staffAndServices)}</strong> kosztów operacyjnych.</>}
            description={<p>Koszty działalności operacyjnej według rodzaju. Kontrakty lekarzy i pielęgniarek są zwykle w usługach obcych, ale część szpitali księguje je w wynagrodzeniach. Przy rachunku w wariancie kalkulacyjnym podział pochodzi z informacji dodatkowej (noty) do sprawozdania; bez noty szpital nie wchodzi do struktury.</p>}>
            <FinanceStackRows label="Struktura kosztów według poziomu sieci" rows={structureRows} format={formatPln} />
            <FinanceLegend items={COST_PARTS.map((p, i) => ({ label: p.label, color: COST_COLORS[i] }))} />
          </DataCard>
          {growth && growthTop && prev ? <DataCard id="finanse-wzrost" wide kicker={`Koszty · ${prev}–${year}`} title="Które koszty rosły najbardziej?" estimate={false} source={FINANCE_SOURCE}
            lead={<><strong>{growth.costDelta > 0 ? "+" : ""}{formatPln(growth.costDelta)}</strong> kosztów operacyjnych {hospitals(growth.count)} w {year} wobec {prev} r. ({signedPercent(growth.costBefore ? growth.costDelta / growth.costBefore : null)}; przychody netto {signedPercent(growth.revenueChange)}). Najwięcej przybyło w pozycji <b>{growthTop.label.toLowerCase()}</b>: {formatPln(growthTop.delta)}{growth.costDelta > 0 ? `, ${percent(growthTop.delta / growth.costDelta)} całego wzrostu` : ""}.</>}
            description={<p>Liczymy tylko szpitale, które mają sprawozdania za oba lata z podziałem kosztów według rodzaju, więc obie sumy dotyczą tych samych szpitali.</p>}>
            <FinanceBarRows label="Przyrost kosztów według rodzaju" rows={growth.parts.map((p) => ({
              key: p.key, label: p.label, value: Math.max(0, p.delta) / growthMax, color: p === growthTop ? CHART_COLORS.dataStrong : CHART_COLORS.data,
              valueText: `${p.delta > 0 ? "+" : ""}${formatPln(p.delta)}`, valueSub: `${signedPercent(p.change)} r/r`,
              tooltip: { title: p.label, lines: [<>{prev} r.: {formatPln(p.before)}</>, <>{year} r.: {formatPln(p.now)}</>, <>Zmiana: <b>{p.delta > 0 ? "+" : ""}{formatPln(p.delta)}</b> ({signedPercent(p.change)})</>] },
            }))} />
          </DataCard> : null}
        </div>
      </section>

      <section id="zobowiazania" className={summary.section} aria-labelledby="zobowiazania-title">
        <h2 id="zobowiazania-title" className={summary.sectionTitle}>Zobowiązania i płynność</h2>
        <div className={summary.grid}>
          <DataCard id="finanse-zobowiazania" kicker={`Zobowiązania · ${year}`} title="Ile szpitale są winne?" estimate={false} source={FINANCE_SOURCE}
            lead={<><strong>{formatPln(debt)}</strong> zobowiązań na koniec {year} r. Ujemny kapitał własny: {hospitals(negativeEquity)}.</>}
            description={<p>Zobowiązania długo- i krótkoterminowe z bilansu (bez rezerw) jako odsetek rocznych przychodów. Sprawozdanie nie podaje zobowiązań wymagalnych (po terminie). Ujemny kapitał własny: zobowiązania większe niż majątek.</p>}>
            <FinanceBarRows label="Szpitale według zobowiązań do przychodów" rows={bucketBarRows(rows, DEBT_BUCKETS, (r) => d(r).debtToRevenue, (v) => percent(v))} />
          </DataCard>
          <DataCard id="finanse-plynnosc" kicker={`Płynność · ${year}`} title="Czy szpitale mają z czego płacić bieżące rachunki?" estimate={false} source={FINANCE_SOURCE}
            lead={<><strong>{hospitals(below1)}</strong> ma płynność bieżącą poniżej 1. Mediana: {ratio(median(rows.map((r) => d(r).liquidity)))}.</>}
            description={<p>Płynność bieżąca: aktywa obrotowe podzielone przez zobowiązania krótkoterminowe. Poniżej 1: majątek obrotowy nie pokrywa zobowiązań na najbliższy rok. Im ciemniejszy kolor, tym gorzej.</p>}>
            <FinanceBarRows label="Szpitale według płynności bieżącej" rows={bucketBarRows(rows, LIQUIDITY_BUCKETS, (r) => d(r).liquidity, ratio)} />
          </DataCard>
        </div>
        <div className={styles.block}><FinanceLiquidityMap rows={rows} year={year} /></div>
        <div className={`${summary.grid} ${styles.block}`}>
          <DataCard id="finanse-kadra" wide kicker={`Płynność · kadra · ${year}`} title="Czy szpitale z droższą kadrą mają gorszą płynność?" estimate={false} source={FINANCE_SOURCE}
            lead={highStaff && lowStaff ? <>Szpitale, w których kadra to ponad <strong>{percent(highStaff.from)}</strong> kosztów, mają medianę płynności <strong>{ratio(highStaff.liquidity)}</strong> ({percent(highStaff.below1)} poniżej 1). Przy kadrze do {percent(lowStaff.to)} kosztów: <strong>{ratio(lowStaff.liquidity)}</strong> ({percent(lowStaff.below1)} poniżej 1).</> : null}
            description={<>
              <p>Oś pozioma: wynagrodzenia, ubezpieczenia i usługi obce jako odsetek kosztów operacyjnych. Oś pionowa: płynność bieżąca w skali logarytmicznej (0,5 i 2 leżą tak samo daleko od 1); pusty krążek przy krawędzi to wartość poza osią.</p>
              <p>Grupy w odpowiedzi: trzy grupy szpitali według udziału kadry, po tyle samo szpitali ({hospitals(staffGroups.count)} z podziałem kosztów według rodzaju).</p>
            </>}>
            <FinanceScatter rows={rows} year={year} />
            <FinanceLegend items={LIQUIDITY_BUCKETS.map((b) => ({ label: b.label, color: SEVERITY_COLORS[b.level], ring: b.level >= 3 }))} />
          </DataCard>
        </div>
      </section>

      <section id="szpitale" className={summary.section} aria-label="Wszystkie szpitale">
        <FinanceTable rows={rows} year={year} sort={state.sort} onSort={(sort) => update({ sort })} missing={view.missing} />
      </section>

      <p className={summary.footerNote}>
        Źródło: sprawozdania finansowe szpitali sieci PSZ z Repozytorium Dokumentów Finansowych KRS (pliki XML, a gdy ich nie ma — PDF sprawdzone ręcznie).
        Szpital, który prowadzi kilka placówek, ma jedno sprawozdanie. Szacunek wynagrodzeń i ubezpieczeń: gdy nota podaje je jedną kwotą.
        {" "}<Link href={DASHBOARD_HREFS.hospitals}>Katalog szpitali</Link>
      </p>
    </div>
  </main>;
}
