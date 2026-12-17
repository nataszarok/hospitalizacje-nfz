"use client";

import Link from "next/link";
import { DataCard } from "@/components/portal/DataCard";
import { PageHeader, pageContainerClass } from "@/components/portal/PageHeader";
import { CHART_COLORS, SEVERITY_COLORS } from "@/lib/chartPalette";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import {
  bucketRows, costGrowth, costStructure, DEBT_BUCKETS, LIQUIDITY_BUCKETS, lossesByLevel, median, previousYear, resultByYear, rowsForYear, total, waterfallSteps,
  type FinanceBucket, type FinanceRow,
} from "@/lib/financeReport";
import { formatPln } from "@/lib/formatters";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import { FinanceBarRows, FinanceYearBars, percent, ratio, signedPercent, type FinanceBarRow } from "./FinanceCharts";
import { FinanceDumbbell } from "./FinanceDumbbell";
import { FinanceTreemap } from "./FinanceTreemap";
import { FinanceWaffle } from "./FinanceWaffle";
import { FinanceWaterfall } from "./FinanceWaterfall";
import { FINANCE_CARD, FinanceLoading, FinanceSide, hospitalsText as hospitals, LiquidityMapCard, StaffDistributionCard, StaffLiquidityCard, useFinanceReport } from "./FinanceShared";
import { FinanceTable } from "./FinanceTable";
import styles from "./FinanceReport.module.css";

const COST_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataFaint];

/**
 * Spis treści raportu: jedna pozycja = jedna karta (kotwica `<id>-karta`, `DataCard layout="aside"`) albo tabela.
 * Kolejność jak na stronie.
 */
export const FINANCE_TOC = [
  { id: "finanse-straty-karta", label: "Szpitale ze stratą" },
  { id: "finanse-wynik-karta", label: "Wynik netto razem" },
  { id: "finanse-struktura-karta", label: "Struktura kosztów" },
  { id: "finanse-kadra-rozklad-karta", label: "Koszty kadry w szpitalach" },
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
 * zawsze za najnowszy rok raportu (stan na 31 grudnia). Układ: po lewej filtr poziomu sieci i spis treści (przyklejone),
 * po prawej karty — każda w osobnym wierszu, tekst 25% i wykres 75% (`DataCard layout="aside"`), na końcu tabela szpitali.
 * Zmiany w latach pokazuje osobny raport `/finanse/w-latach` (`FinanceHistoryReportPage`).
 */
export function FinanceReportPage() {
  const { report, failed, state, write, view: base } = useFinanceReport();
  const year = report?.latest ?? "";
  const view = base && report ? (() => {
    const rows = rowsForYear(base.list, report.latest);
    return { ...base, prev: previousYear(report.years, report.latest), rows, missing: base.list.length - rows.length };
  })() : null;

  const header = <PageHeader
    eyebrow={<>Finanse szpitali · {year || "sprawozdania z KRS"}</>}
    title="Finanse szpitali"
    lead={<p>Przychody, wynik, koszty, zobowiązania i płynność szpitali sieci PSZ z rocznych sprawozdań finansowych w KRS, stan na koniec {year || "najnowszego roku"}. Raport obejmuje szpitale, które złożyły sprawozdanie za ten rok. Kliknij szpital, aby otworzyć jego kartę. Zmiany w kolejnych latach: <Link href={DASHBOARD_HREFS.financeHistory}>Finanse szpitali w latach</Link>.</p>}
    kpis={view ? (() => {
      const losers = view.rows.filter((r) => (r.year.values.wynik_netto ?? 0) < 0).length;
      const result = total(view.rows, (r) => r.year.values.wynik_netto);
      const revenue = total(view.rows, (r) => r.year.revenue);
      const debt = total(view.rows, (r) => r.year.debt);
      // Cztery boksy: przychody, wynik, zobowiązania, odsetek ze stratą. Liczba szpitali raportu jest w dopisku przychodów.
      return [
        { label: `Przychody razem ${year}`, value: formatPln(revenue), note: `${hospitals(view.rows.length)}${view.missing ? `, ${view.missing} bez sprawozdania` : ""}` },
        { label: `Wynik netto razem ${year}`, value: formatPln(result), note: result < 0 ? "łączna strata" : "łączny zysk" },
        { label: `Zobowiązania razem ${year}`, value: formatPln(debt), note: `${percent(revenue ? debt / revenue : null)} rocznych przychodów` },
        { label: "Szpitale ze stratą", value: percent(view.rows.length ? losers / view.rows.length : null), unit: "ze stratą", note: hospitals(losers) },
      ];
    })() : undefined}
  />;

  const side = <FinanceSide levels={report?.levels ?? []} state={state} write={write} toc={FINANCE_TOC} />;
  if (!report || !view) return <FinanceLoading header={header} side={side} failed={failed} />;

  const { rows, prev } = view;
  const d = (r: FinanceRow) => r.year;
  const losses = lossesByLevel(view.list, report.levels, year, prev);
  // Rok raportu i rok poprzedni (te same szpitale); dłuższą historię pokazuje raport „w latach”.
  const results = resultByYear(view.list, prev ? [prev, year] : [year], year);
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
  const negativeEquity = rows.filter((r) => (r.year.values.fundusz_wlasny ?? 0) < 0).length;
  const debt = total(rows, (r) => r.year.debt);
  const below1 = rows.filter((r) => r.year.liquidity !== null && r.year.liquidity < 1).length;
  const byShare = [...losses].sort((a, b) => b.share - a.share);
  const withPrev = losses.filter((l) => l.prevShare !== null);
  const lossUp = withPrev.filter((l) => l.share > l.prevShare!).length;
  const bothYears = prev ? rows.filter((r) => r.hospital.years[prev]) : [];
  const prevLossShare = bothYears.length ? bothYears.filter((r) => (r.hospital.years[prev!].values.wynik_netto ?? 0) < 0).length / bothYears.length : null;
  const structureShare = (key: string) => allStructure.total ? (allStructure.parts.find((p) => p.key === key)?.value ?? 0) / allStructure.total : null;
  const growthSecond = growth?.parts[1];
  const net = (r: FinanceRow) => r.year.values.wynik_netto ?? 0;
  const lossTotal = total(rows.filter((r) => net(r) < 0), net);
  const profitTotal = total(rows.filter((r) => net(r) > 0), net);
  const losersCount = rows.filter((r) => net(r) < 0).length;
  const staffByLevel = structureRows.filter((r) => r.key !== "all").map((r) => {
    const sum = r.parts.reduce((a, p) => a + p.value, 0);
    return { level: r.label, share: sum ? (r.parts[0].value + r.parts[1].value) / sum : 0 };
  }).sort((a, b) => b.share - a.share);
  const shortDebt = total(rows, (r) => r.year.values.zobowiazania_krotkoterminowe);
  const supplierDebt = total(rows, (r) => r.year.values.zobowiazania_dostawy_uslugi);
  const liquidityGapTotal = total(rows, (r) => r.year.liquidityGap);
  const liquidityBelowHalf = rows.filter((r) => r.year.liquidity !== null && r.year.liquidity < 0.5).length;

  return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side}
      <div className={styles.content}>
        <section className={styles.section} aria-labelledby="wynik-title">
          <h2 id="wynik-title" className={summary.sectionTitle}>Wynik</h2>
          <DataCard id="finanse-straty" {...FINANCE_CARD} kicker={`Wynik · ${year}`} title="Ile szpitali kończy rok ze stratą?"
            lead={<><strong>{percent(rows.length ? rows.filter((r) => (r.year.values.wynik_netto ?? 0) < 0).length / rows.length : null)}</strong> szpitali ma stratę netto w {year} r.</>}
            help={[
              `Wiersz: poziom sieci. Pełna kropka: odsetek szpitali ze stratą w ${year} r. Pusta kropka: ${prev ?? "rok poprzedni"}, te same szpitale (ze sprawozdaniami za oba lata).`,
              "Strata netto: pozycja „Zysk (strata) netto” rachunku zysków i strat poniżej zera.",
            ]}
            description={<>
              {byShare.length > 1 ? <p>Najczęściej stratę mają szpitale <b>{byShare[0].level}</b> ({percent(byShare[0].share)}), najrzadziej <b>{byShare.at(-1)!.level}</b> ({percent(byShare.at(-1)!.share)}).</p> : null}
              {losersCount ? <p>Łączna strata {hospitals(losersCount)} ze stratą: <b>{formatPln(lossTotal)}</b>.</p> : null}
              {prevLossShare !== null ? <p>Rok wcześniej stratę miało {percent(prevLossShare)} tych samych szpitali. Odsetek wzrósł w {lossUp} z {withPrev.length} poziomów sieci.</p> : null}
            </>}>
            <FinanceDumbbell label="Odsetek szpitali ze stratą według poziomu sieci" previousLabel={prev ?? "rok poprzedni"} currentLabel={year} rows={losses.map((l) => ({
              key: l.level, label: l.level, sub: hospitals(l.count), value: l.share, previous: l.prevShare,
              tooltip: { title: `Szpitale ${l.level}`, context: `${year} r.`, lines: [<>Ze stratą: <b>{l.losses} z {l.count}</b></>, ...(l.prevShare === null ? [] : [<>{prev} r. (te same {l.prevCount}): {percent(l.prevShare)}</>])] },
            }))} />
          </DataCard>
          <DataCard id="finanse-wynik" {...FINANCE_CARD} kicker={`Wynik · ${results[0]?.year ?? year}–${year}`} title="Jaki jest łączny wynik szpitali?"
            lead={<>Wynik netto razem: <strong className={resultNow < 0 ? styles.negative : undefined}>{formatPln(resultNow)}</strong> w {year} r.</>}
            help={[
              `Suma wyników netto szpitali ze sprawozdaniem za ${year} r. Rok poprzedni liczy te same szpitale: szpital bez sprawozdania za ${year} r. nie wchodzi do żadnego słupka. Wszystkie lata: raport „Finanse szpitali w latach”.`,
              "Pod rokiem: liczba szpitali, które złożyły sprawozdanie i za ten rok.",
            ]}
            description={<>
              {results.length > 1 ? <p>Te same szpitale w {results[0].year} r.: {formatPln(results[0].total)}. Zmiana: {formatPln(resultNow - results[0].total)}.</p> : null}
              <p><Link href={DASHBOARD_HREFS.financeHistory}>Wynik w kolejnych latach →</Link></p>
              <p>Zyski szpitali z zyskiem: +{formatPln(profitTotal)}. Straty pozostałych: {formatPln(lossTotal)}.</p>
            </>}>
            <FinanceYearBars items={results.map((r) => ({ year: r.year, value: r.total, note: hospitals(r.count) }))} selected={year} format={formatPln} label="Wynik netto razem w latach" />
          </DataCard>
        </section>

        <section className={styles.section} aria-labelledby="koszty-title">
          <h2 id="koszty-title" className={summary.sectionTitle}>Koszty</h2>
          <DataCard id="finanse-struktura" {...FINANCE_CARD} kicker={`Koszty · ${year}`} title="Na co szpitale wydają pieniądze?"
            lead={<>Kadra (wynagrodzenia, ubezpieczenia i usługi obce) to <strong>{percent(staffAndServices)}</strong> kosztów operacyjnych.</>}
            help={[
              "Koszty działalności operacyjnej według rodzaju. Kontrakty lekarzy i pielęgniarek są zwykle w usługach obcych, ale część szpitali księguje je w wynagrodzeniach.",
              "Przy rachunku kalkulacyjnym podział pochodzi z noty do sprawozdania; bez noty szpital nie wchodzi do struktury.",
            ]}
            description={<>
              <p>Wynagrodzenia i ubezpieczenia: <b>{percent(structureShare("staff"))}</b>. Usługi obce, w tym kontrakty lekarzy: <b>{percent(structureShare("uslugi_obce"))}</b>.</p>
              <p>Materiały i energia, w tym leki: <b>{percent(structureShare("materialy_energia"))}</b>. Amortyzacja: {percent(structureShare("amortyzacja"))}.</p>
              {staffByLevel.length > 1 ? <p>Największy udział kadry mają szpitale <b>{staffByLevel[0].level}</b> ({percent(staffByLevel[0].share)}), najmniejszy — {staffByLevel.at(-1)!.level} ({percent(staffByLevel.at(-1)!.share)}).</p> : null}
              <p>Pole prostokąta to kwota. Poziom sieci wybierz w filtrze po lewej.</p>
            </>}>
            <FinanceTreemap label="Struktura kosztów operacyjnych" format={formatPln}
              items={allStructure.parts.map((p, i) => ({ key: p.key, label: p.label, value: p.value, color: COST_COLORS[i], dark: i < 2 }))} />
          </DataCard>
          <StaffDistributionCard list={view.list} years={report.years} levels={view.level ? [view.level] : report.levels} />
          {growth && growthTop && prev ? <DataCard id="finanse-wzrost" {...FINANCE_CARD} kicker={`Koszty · ${prev}–${year}`} title="Które koszty rosły najbardziej?"
            lead={<><strong>{growth.costDelta > 0 ? "+" : ""}{formatPln(growth.costDelta)}</strong> kosztów operacyjnych w {year} wobec {prev} r. ({signedPercent(growth.costBefore ? growth.costDelta / growth.costBefore : null)}; przychody netto {signedPercent(growth.revenueChange)}).</>}
            help={[`${hospitals(growth.count)} ze sprawozdaniami za oba lata i z podziałem kosztów według rodzaju: obie sumy dotyczą tych samych szpitali.`]}
            description={<>
              <p>Najwięcej przybyło w pozycji <b>{growthTop.label.toLowerCase()}</b>: {formatPln(growthTop.delta)}{growth.costDelta > 0 ? `, ${percent(growthTop.delta / growth.costDelta)} całego wzrostu` : ""}.</p>
              {growthSecond ? <p>Na drugim miejscu: <b>{growthSecond.label.toLowerCase()}</b>, {formatPln(growthSecond.delta)} ({signedPercent(growthSecond.change)}).</p> : null}
              <p>Średnio na szpital: {growth.costDelta > 0 ? "+" : ""}{formatPln(growth.costDelta / growth.count)} kosztów w ciągu roku.</p>
              {growth.revenueChange !== null && growth.costBefore ? <p>Koszty rosły {growth.costDelta / growth.costBefore > growth.revenueChange ? "szybciej" : "wolniej"} niż przychody ze sprzedaży.</p> : null}
            </>}>
            <FinanceWaterfall label="Przyrost kosztów według rodzaju" format={formatPln} total={growth.costDelta} totalLabel={`Koszty operacyjne razem, ${prev}→${year}`}
              steps={waterfallSteps(growth.parts, growth.costDelta)}
              details={Object.fromEntries(growth.parts.map((p) => [p.key, { before: p.before, now: p.now, change: p.change }]))} />
          </DataCard> : null}
        </section>

        <section className={styles.section} aria-labelledby="zobowiazania-title">
          <h2 id="zobowiazania-title" className={summary.sectionTitle}>Zobowiązania i płynność</h2>
          <DataCard id="finanse-zobowiazania" {...FINANCE_CARD} kicker={`Zobowiązania · ${year}`} title="Ile szpitale są winne?"
            lead={<><strong>{formatPln(debt)}</strong> zobowiązań na koniec {year} r. Ujemny kapitał własny: {hospitals(negativeEquity)}.</>}
            help={[
              "Zobowiązania długo- i krótkoterminowe z bilansu (bez rezerw) jako odsetek rocznych przychodów.",
              "Sprawozdanie nie podaje zobowiązań wymagalnych (po terminie).",
              "Ujemny kapitał własny: zobowiązania większe niż majątek.",
            ]}
            description={<>
              <p>Krótkoterminowe: <b>{formatPln(shortDebt)}</b>, w tym wobec dostawców {formatPln(supplierDebt)}.</p>
              <p>Mediana: zobowiązania równe {percent(median(rows.map((r) => d(r).debtToRevenue)))} rocznych przychodów.</p>
              <p>Pasek: szpitale według zobowiązań do rocznych przychodów. Im ciemniej, tym gorzej.</p>
            </>}>
            <FinanceBarRows label="Szpitale według zobowiązań do przychodów" rows={bucketBarRows(rows, DEBT_BUCKETS, (r) => d(r).debtToRevenue, (v) => percent(v))} />
          </DataCard>
          <DataCard id="finanse-plynnosc" {...FINANCE_CARD} kicker={`Płynność · ${year}`} title="Czy szpitale mają z czego płacić bieżące rachunki?"
            lead={<><strong>{hospitals(below1)}</strong> ma płynność bieżącą poniżej 1. Mediana: {ratio(median(rows.map((r) => d(r).liquidity)))}.</>}
            help={["Kratka: jeden szpital, od najniższej płynności. Kolor: przedział płynności, im ciemniej, tym gorzej.", "Płynność bieżąca: aktywa obrotowe podzielone przez zobowiązania krótkoterminowe.", "Poniżej 1: majątek obrotowy nie pokrywa zobowiązań na najbliższy rok."]}
            description={<>
              <p>Poniżej 0,5: <b>{hospitals(liquidityBelowHalf)}</b>. Ich majątek obrotowy pokrywa mniej niż połowę zobowiązań bieżących.</p>
              <p>Luka płynności razem: {formatPln(liquidityGapTotal)}. O tyle zobowiązania krótkoterminowe przewyższają aktywa obrotowe.</p>
            </>}>
            <FinanceWaffle label="Szpitale według płynności bieżącej" rows={rows} buckets={LIQUIDITY_BUCKETS} value={(r) => d(r).liquidity} format={ratio} />
          </DataCard>
          <LiquidityMapCard list={view.list} years={report.years} />
          <StaffLiquidityCard list={view.list} years={report.years} />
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
