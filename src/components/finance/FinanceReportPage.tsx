"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { DataCard } from "@/components/portal/DataCard";
import { PageHeader, pageContainerClass } from "@/components/portal/PageHeader";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { changeBetween, historyByYear, lossShares, lossSharesByLevel, lossYearGroups, panelHospitals } from "@/lib/financeHistory";
import { bucketRows, OUTSIDE_SERVICES_NOTE } from "@/lib/financeReport";
import {
  costGrowth, costRevenuePace, costStructure, DEBT_BUCKETS, LIQUIDITY_BUCKETS, median, previousYear, rowsForYear, total, waterfallSteps, type FinanceHospital,
} from "@/lib/financeReport";
import { formatPln, formatSigned } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import { FinanceBarRows, FinancePaceBars, FinanceYearBars, percent, pp, ratio, signedPercent } from "./FinanceCharts";
import { FinanceDumbbell } from "./FinanceDumbbell";
import { FinanceTable, latestReportRows } from "./FinanceTable";
import { FinanceTreemap } from "./FinanceTreemap";
import { FinanceWaffle } from "./FinanceWaffle";
import { FinanceWaterfall } from "./FinanceWaterfall";
import {
  bucketBarRows, COST_COLORS, FINANCE_CARD as card, FinanceLoading, FinanceSide, HospitalListDialog, hospitalsText as hospitals, LiquidityExplainer, LiquidityMapCard, LossYearsChart,
  StaffDistributionCard, StaffLiquidityCard, useFinanceReport,
} from "./FinanceShared";
import styles from "./FinanceReport.module.css";

/** Spis treści raportu (kotwice kart, kolejność jak na stronie). */
export const FINANCE_TOC = [
  { id: "finanse-straty-karta", label: "Szpitale ze stratą" },
  { id: "finanse-wynik-karta", label: "Wynik netto razem" },
  { id: "finanse-lata-karta", label: "Ile lat ze stratą" },
  { id: "finanse-tempo-karta", label: "Tempo kosztów i przychodów" },
  { id: "finanse-wzrost-karta", label: "Wzrost kosztów" },
  { id: "finanse-struktura-karta", label: "Struktura kosztów" },
  { id: "finanse-kadra-rozklad-karta", label: "Kadra i usługi obce" },
  { id: "finanse-zadluzenie-karta", label: "Zobowiązania w latach" },
  { id: "finanse-zobowiazania-karta", label: "Zobowiązania do przychodów" },
  { id: "finanse-plynnosc-objasnienie", label: "Czym jest płynność" },
  { id: "finanse-plynnosc-lata-karta", label: "Płynność w latach" },
  { id: "finanse-plynnosc-karta", label: "Płynność szpitali" },
  { id: "finanse-mapa-karta", label: "Mapa płynności" },
  { id: "finanse-kadra-karta", label: "Kadra, usługi a płynność" },
  { id: "szpitale", label: "Szpitale" },
] as const;

/** Szpitale z płynnością na początku i na końcu zakresu: spadek poniżej 1, powrót powyżej 1, poniżej 1 w obu latach. */
function liquidityMovesBetween(list: FinanceHospital[], from: string, to: string) {
  const both = list.filter((h) => h.years[from]?.liquidity != null && h.years[to]?.liquidity != null);
  const below = (h: FinanceHospital, y: string) => h.years[y].liquidity! < 1;
  return {
    fell: both.filter((h) => !below(h, from) && below(h, to)).length,
    recovered: both.filter((h) => below(h, from) && !below(h, to)).length,
    stayed: both.filter((h) => below(h, from) && below(h, to)).length,
  };
}

/**
 * Raport „Finanse szpitali” (`/finanse`): zmiany w latach i stan na koniec najnowszego roku. Raport to historia w trzech rozdziałach: wynik (problem), koszty (skąd), zobowiązania i płynność (skutek). Każdy rozdział
 * idzie od zmian w latach do stanu w najnowszym roku i do pojedynczych szpitali (okno z listą, mapa, tabela).
 * Karty najnowszego roku mają rok na początku wniosku, żeby przejście od lat do jednego roku było widoczne.
 * Bez filtrów: wszystkie szpitale sieci. Karta lat liczy w każdym roku szpitale ze sprawozdaniem za ten rok; zmiana między
 * dwoma latami — szpitale ze sprawozdaniem za oba lata; „Ile lat ze stratą” — szpitale ze wszystkimi latami.
 * Tabela: każdy szpital raz, z najnowszym sprawozdaniem (kolumna „Rok”).
 */
export function FinanceReportPage() {
  const { report, failed, state, write } = useFinanceReport();
  const [debtBucket, setDebtBucket] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const years = report?.years ?? [];
  const from = years[0] ?? "", to = years.at(-1) ?? "";
  const prev = previousYear(years, to);
  const range = from ? `${from}–${to}` : "";
  const list = report?.hospitals ?? [];
  const panel = panelHospitals(list, years);
  const history = historyByYear(list, years);
  const first = history[0], last = history.at(-1);
  const rows = rowsForYear(list, to);

  const debtChange = changeBetween(list, from, to, (y) => y.debt);
  const header = <PageHeader
    eyebrow={<>Finanse szpitali · {range || "sprawozdania z KRS"}</>}
    title="Finanse szpitali"
    lead={<p>Ile szpitali publicznych kończy rok ze stratą i jak strata przekłada się na ich długi i płynność? Raport pokazuje wynik, koszty, zobowiązania i płynność szpitali sieci PSZ w latach {range || "z KRS"}, z ich rocznych sprawozdań finansowych w KRS. Każda część zaczyna od zmian w latach, a kończy na stanie w {to || "najnowszym"} r. i na pojedynczych szpitalach.</p>}
    kpis={report && first && last ? [
      { label: `Przychody razem ${to}`, value: formatPln(total(rows, (r) => r.year.revenue)), note: `${hospitals(rows.length)} ze sprawozdaniem` },
      { label: `Wynik netto razem ${to}`, value: formatPln(total(rows, (r) => r.year.values.wynik_netto)), note: `${from}: ${formatPln(first.net)}` },
      { label: `Zobowiązania ${from} → ${to}`, value: signedPercent(debtChange.change, 0), note: `te same ${hospitals(debtChange.count)}` },
      { label: `Szpitale ze stratą ${to}`, value: percent(last.lossShare), unit: "ze stratą", note: `${percent(first.lossShare)} w ${from} r.` },
    ] : undefined}
  />;

  const side = <FinanceSide toc={FINANCE_TOC} />;
  if (!report) return <FinanceLoading header={header} side={side} failed={failed} />;
  if (years.length < 2 || !first || !last || !rows.length) return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side}
      <div className={styles.content}><p>Za mało sprawozdań, żeby pokazać raport w latach {range}.</p></div>
    </div>
  </main>;

  const levels = report.levels;
  // Opis grupy szpitali w kartach lat (dymek „Jak czytać”).
  const groupNote = "Każdy rok liczy szpitale ze sprawozdaniem za ten rok, więc liczba szpitali w latach może się różnić (pod rokiem).";

  // Wynik
  const levelLosses = lossSharesByLevel(list, years, report.levels);
  const lossItems = [lossShares(list, years, "Wszystkie szpitale"), ...levelLosses];
  const levelMoves = levelLosses.map((l) => ({ level: l.level, delta: l.shares.at(-1)! - l.shares[0] })).sort((a, b) => b.delta - a.delta);
  const ppChange = (now: number, before: number) => formatSigned((now - before) * 100, " pp");
  const net = (y: { values: { wynik_netto: number | null } }) => y.values.wynik_netto ?? 0;
  const losers = rows.filter((r) => net(r.year) < 0);
  const lossTotal = total(losers, (r) => net(r.year));
  const profitTotal = total(rows.filter((r) => net(r.year) > 0), (r) => net(r.year));
  const resultChange = prev ? changeBetween(list, prev, to, (y) => y.values.wynik_netto) : null;
  const lossGroups = lossYearGroups(panel, years);
  const always = lossGroups[0], never = lossGroups.at(-1)!;

  // Koszty
  const structure = costStructure(rows);
  const structureShare = (key: string) => structure.total ? (structure.parts.find((p) => p.key === key)?.value ?? 0) / structure.total : null;
  const growthBase = from;
  const growth = costGrowth(list, to, growthBase);
  const growthTop = growth.parts[0];

  // Zobowiązania i płynność
  const debt = total(rows, (r) => r.year.debt);
  const negativeEquity = rows.filter((r) => (r.year.values.fundusz_wlasny ?? 0) < 0).length;
  const below1 = rows.filter((r) => r.year.liquidity !== null && r.year.liquidity < 1).length;
  const moves = liquidityMovesBetween(list, from, to);
  const debtBuckets = bucketRows(rows, DEBT_BUCKETS, (r) => r.year.debtToRevenue).buckets;
  const openBucket = debtBuckets.find((b) => b.bucket.label === debtBucket);

  // Wstępy rozdziałów: wniosek rozdziału z liczb i przejście od poprzedniego rozdziału. Tekst zależy od danych
  // (tempo kosztów wobec przychodów, kierunek zmiany zobowiązań), więc nie zakłada z góry, że jest gorzej.
  const costChange = growth.costBefore ? growth.costDelta / growth.costBefore : null;
  // Tempo rok do roku: różnica temp (przychody − koszty) w pierwszej i ostatniej parze lat.
  const pace = costRevenuePace(list, years);
  const paceFirst = pace[0], paceLast = pace.at(-1);
  // Kierunek serii temp: dopisek tylko, gdy każdy rok jest niższy (albo wyższy) od poprzedniego.
  const trend = (v: number[]) => v.length < 3 ? "" : v.every((x, i) => !i || x < v[i - 1]) ? " — z roku na rok wolniej"
    : v.every((x, i) => !i || x > v[i - 1]) ? " — z roku na rok szybciej" : "";
  const faster = (gap: number) => gap < 0 ? "koszty rosły szybciej niż przychody" : "przychody rosły szybciej niż koszty";
  const staffShare = (structureShare("staff") ?? 0) + (structureShare("uslugi_obce") ?? 0);
  const alwaysCount = always.records.length;

  return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side}
      <div className={styles.content}>
        <section className={styles.section} aria-labelledby="wynik-title">
          <h2 id="wynik-title" className={summary.sectionTitle}>Jak duża jest strata szpitali?</h2>
          <p className={styles.sectionLead}>
            {last.lossShare > 0.5 ? "Ponad połowa szpitali kończy rok ze stratą. " : null}W {to} r. stratę netto ma <strong>{percent(last.lossShare)}</strong> szpitali, a łączny wynik wszystkich to <strong>{formatPln(last.net)}</strong>.
            {alwaysCount ? <> {hospitals(alwaysCount)} {plural(alwaysCount, "ma", "mają", "ma")} stratę w każdym roku {range}.</> : null}
          </p>
          <DataCard id="finanse-straty" {...card} kicker={`Wynik · ${range}`} title="Ile szpitali kończy rok ze stratą?"
            lead={<>Stratę netto ma <strong>{percent(last.lossShare)}</strong> szpitali w {to} r. W {from} r.: {percent(first.lossShare)}.</>}
            help={[
              `Wiersz: wszystkie szpitale i poziomy sieci. Pusta kropka: odsetek szpitali ze stratą w ${from} r. Pełna kropka: ${to} r.`,
              "Każdy rok liczy szpitale ze sprawozdaniem za ten rok. W dymku wszystkie lata.",
              "Strata netto: pozycja „Zysk (strata) netto” rachunku zysków i strat poniżej zera.",
            ]}
            description={<>
              {levelMoves.length > 1 ? <p>Najbardziej przybyło szpitali ze stratą wśród szpitali <b>{levelMoves[0].level}</b> ({ppChange(levelMoves[0].delta, 0)} od {from} r.). Najmniej: {levelMoves.at(-1)!.level} ({ppChange(levelMoves.at(-1)!.delta, 0)}).</p> : null}
              {losers.length ? <p>Łączna strata {hospitals(losers.length)} ze stratą w {to} r.: <b>{formatPln(lossTotal)}</b>.</p> : null}
            </>}>
            <FinanceDumbbell label="Odsetek szpitali ze stratą według poziomu sieci" previousLabel={from} currentLabel={to} rows={lossItems.map((l) => ({
              key: l.level, label: l.level, sub: hospitals(l.counts.at(-1) ?? 0), value: l.shares.at(-1) ?? 0, previous: l.counts[0] ? l.shares[0] : null,
              tooltip: { title: l.level, context: `odsetek szpitali ze stratą netto, ${range}`, lines: years.map((y, i) => <>{y}: <b>{percent(l.shares[i])}</b> ({l.losses[i]} z {l.counts[i]})</>) },
            }))} />
          </DataCard>
          <DataCard id="finanse-wynik" {...card} kicker={`Wynik · ${range}`} title="Jaki jest łączny wynik szpitali?"
            lead={<>Wynik netto razem: <strong className={last.net < 0 ? styles.negative : undefined}>{formatPln(last.net)}</strong> w {to} r.</>}
            help={[groupNote, "Słupek: suma wyników netto szpitali w roku. Pod rokiem: liczba szpitali."]}
            description={<>
              {resultChange && prev ? <p>Te same {hospitals(resultChange.count)} w {prev} i {to} r.: {formatPln(resultChange.before)} → <b>{formatPln(resultChange.now)}</b>.</p> : null}
              <p>Zyski szpitali z zyskiem w {to} r.: +{formatPln(profitTotal)}. Straty pozostałych: {formatPln(lossTotal)}.</p>
              <p>Łącznie w latach {range}: <b>{formatPln(history.reduce((a, h) => a + h.net, 0))}</b>.</p>
            </>}>
            <FinanceYearBars items={history.map((h) => ({ year: h.year, value: h.net, note: hospitals(h.count) }))} selected={to} pln label="Wynik netto razem w latach" />
          </DataCard>
          <DataCard id="finanse-lata" {...card} kicker={`Wynik · ${range}`} title="Ile lat szpitale kończą ze stratą?"
            lead={<><strong>{hospitals(always.records.length)}</strong> {plural(always.records.length, "ma", "mają", "ma")} stratę w każdym roku {range}. Bez straty: {hospitals(never.records.length)}.</>}
            help={[`Zawsze te same ${hospitals(panel.length)}: ze sprawozdaniem za każdy rok ${range}. Bez wszystkich lat nie da się policzyć lat ze stratą.`, "Wiersz: liczba lat ze stratą netto. Im mocniejszy kolor, tym więcej lat na minusie. W dymku szpitale od największej łącznej straty."]}
            description={always.records[0] ? <p>Największa łączna strata: {always.records[0].hospital.name}, {formatPln(always.records[0].net)}.</p> : null}>
            <LossYearsChart groups={lossGroups} years={years} panelCount={panel.length} />
          </DataCard>
        </section>

        <section className={styles.section} aria-labelledby="koszty-title">
          <h2 id="koszty-title" className={summary.sectionTitle}>Ile kosztuje prowadzenie szpitala?</h2>
          <p className={styles.sectionLead}>
            {costChange !== null && growth.revenueChange !== null ? <>Od {from} r. koszty operacyjne wzrosły o <strong>{percent(costChange)}</strong>, a przychody z leczenia o <strong>{percent(growth.revenueChange)}</strong>. </> : null}
            {paceFirst && paceLast && pace.length > 1 ? <>Rok do roku: w {paceFirst.year} r. {faster(paceFirst.gap)} o {pp(paceFirst.gap)}, w {paceLast.year} r. {faster(paceLast.gap)} o <strong>{pp(paceLast.gap)}</strong>. </> : null}
            Najwięcej pochłaniają kadra i usługi obce: <strong>{percent(staffShare)}</strong> kosztów w {to} r.
          </p>
          {paceLast ? <DataCard id="finanse-tempo" {...card} kicker={`Koszty · ${range}`} title="Czy koszty rosną szybciej niż przychody?"
            lead={<>W {paceLast.year} r. koszty operacyjne wzrosły o <strong>{signedPercent(paceLast.cost)}</strong>, a przychody z leczenia o <strong>{signedPercent(paceLast.revenue)}</strong> wobec {paceLast.from} r.</>}
            help={[
              "Słupki: zmiana wobec roku poprzedniego. Jaśniejszy: przychody z leczenia. W sprawozdaniu to przychody netto ze sprzedaży; w szpitalu głównie zapłata NFZ za leczenie. Ciemniejszy: koszty działalności operacyjnej.",
              "Każda para lat liczy te same szpitale: ze sprawozdaniem za oba lata i z podziałem kosztów według rodzaju (jak w karcie wzrostu kosztów).",
              "Pod rokiem: która wielkość rosła szybciej i o ile punktów procentowych (pp). Kwoty w cenach bieżących.",
            ]}
            description={<>
              <p>Przychody z leczenia w kolejnych latach: {pace.map((p) => signedPercent(p.revenue)).join(", ")}{trend(pace.map((p) => p.revenue))}.</p>
              <p>Koszty operacyjne: {pace.map((p) => signedPercent(p.cost)).join(", ")}{trend(pace.map((p) => p.cost))}.</p>
            </>}>
            <FinancePaceBars items={pace} label="Zmiana przychodów z leczenia i kosztów operacyjnych wobec roku poprzedniego" />
          </DataCard> : null}
          {growthTop ? <DataCard id="finanse-wzrost" {...card} kicker={`Koszty · ${growthBase}–${to}`} title="Które koszty rosły najbardziej?"
            lead={<><strong>{growth.costDelta > 0 ? "+" : ""}{formatPln(growth.costDelta)}</strong> kosztów operacyjnych w {to} wobec {growthBase} r. ({signedPercent(growth.costBefore ? growth.costDelta / growth.costBefore : null)}; przychody z leczenia {signedPercent(growth.revenueChange)}).</>}
            help={[
              `${hospitals(growth.count)} ze sprawozdaniami za ${growthBase} i ${to} r. i z podziałem kosztów według rodzaju: obie sumy dotyczą tych samych szpitali.`,
              "Kwoty w cenach bieżących (bez korekty o inflację).",
            ]}
            description={<>
              <p>Najwięcej przybyło w pozycji <b>{growthTop.label.toLowerCase()}</b>: {formatPln(growthTop.delta)}{growth.costDelta > 0 ? `, ${percent(growthTop.delta / growth.costDelta)} całego wzrostu` : ""}.</p>
              {growth.revenueChange !== null && growth.costBefore ? <p>Koszty rosły {growth.costDelta / growth.costBefore > growth.revenueChange ? "szybciej" : "wolniej"} niż przychody z leczenia.</p> : null}
            </>}>
            <FinanceWaterfall label="Przyrost kosztów według rodzaju" format={formatPln} total={growth.costDelta} totalLabel={`Koszty operacyjne razem, ${growthBase}→${to}`}
              steps={waterfallSteps(growth.parts, growth.costDelta)}
              details={Object.fromEntries(growth.parts.map((p) => [p.key, { before: p.before, now: p.now, change: p.change }]))} />
          </DataCard> : null}
          <DataCard id="finanse-struktura" {...card} kicker={`Koszty · ${to}`} title="Na co szpitale wydają pieniądze?"
            lead={<>W {to} r. kadra i usługi obce (wynagrodzenia, ubezpieczenia, usługi obce) to <strong>{percent((structureShare("staff") ?? 0) + (structureShare("uslugi_obce") ?? 0))}</strong> kosztów operacyjnych.</>}
            help={[
              "Koszty działalności operacyjnej według rodzaju. Kontrakty lekarzy i pielęgniarek są zwykle w usługach obcych, ale część szpitali księguje je w wynagrodzeniach.",
              OUTSIDE_SERVICES_NOTE,
              "Przy rachunku kalkulacyjnym podział pochodzi z noty do sprawozdania; bez noty szpital nie wchodzi do struktury.",
            ]}
            description={<>
              <p>Wynagrodzenia i ubezpieczenia: <b>{percent(structureShare("staff"))}</b>. Usługi obce, w tym kontrakty lekarzy: <b>{percent(structureShare("uslugi_obce"))}</b>.</p>
              <p>Materiały i energia, w tym leki: <b>{percent(structureShare("materialy_energia"))}</b>. Amortyzacja: {percent(structureShare("amortyzacja"))}.</p>
              <p>Pole prostokąta to kwota.</p>
            </>}>
            <FinanceTreemap label="Struktura kosztów operacyjnych" format={formatPln}
              items={structure.parts.map((p, i) => ({ key: p.key, label: p.label, value: p.value, color: COST_COLORS[i], dark: i < 2 }))} />
          </DataCard>
          <StaffDistributionCard list={list} years={years} levels={levels} slider />
        </section>

        <section className={styles.section} aria-labelledby="zobowiazania-title">
          <h2 id="zobowiazania-title" className={summary.sectionTitle}>Jak szpitale radzą sobie z zobowiązaniami?</h2>
          <p className={styles.sectionLead}>
            Strata zmniejsza kapitał własny szpitala, a brakujące pieniądze trzeba pożyczyć albo zapłacić później.
            {debtChange.change !== null ? <> Te same {hospitals(debtChange.count)} {plural(debtChange.count, "ma", "mają", "ma")} na koniec {to} r. o <strong>{percent(Math.abs(debtChange.change))}</strong> {debtChange.change >= 0 ? "więcej" : "mniej"} zobowiązań niż w {from} r.</> : null}
            {negativeEquity ? <> U {negativeEquity} {plural(negativeEquity, "szpitala", "szpitali", "szpitali")} zobowiązania przewyższają już cały majątek.</> : null}
          </p>
          <DataCard id="finanse-zadluzenie" {...card} kicker={`Zobowiązania · ${range}`} title="Czy zadłużenie szpitali rośnie?"
            lead={<>Te same {hospitals(debtChange.count)}: <strong>{formatPln(debtChange.before)}</strong> zobowiązań na koniec {from} r., <strong>{formatPln(debtChange.now)}</strong> na koniec {to} r. ({signedPercent(debtChange.change, 0)}).</>}
            help={[groupNote, "Zmiana we wniosku zawsze liczy szpitale ze sprawozdaniem za oba lata.", "Zobowiązania długo- i krótkoterminowe z bilansu (bez rezerw). Pod rokiem: liczba szpitali."]}
            description={<p>Zobowiązania wobec przychodów: {percent(first.debtToRevenue)} w {from} r., <b>{percent(last.debtToRevenue)}</b> w {to} r.</p>}>
            <FinanceYearBars items={history.map((h) => ({ year: h.year, value: h.debt, note: hospitals(h.count) }))} selected={to} pln label="Zobowiązania razem w latach" />
          </DataCard>
          <DataCard id="finanse-zobowiazania" {...card} kicker={`Zobowiązania · ${to}`} title="Ile szpitale są winne?"
            lead={<>Na koniec {to} r.: <strong>{formatPln(debt)}</strong> zobowiązań. Ujemny kapitał własny: {hospitals(negativeEquity)}.</>}
            help={[
              "Zobowiązania długo- i krótkoterminowe z bilansu (bez rezerw) jako odsetek rocznych przychodów.",
              "Sprawozdanie nie podaje zobowiązań wymagalnych (po terminie).",
              "Ujemny kapitał własny: zobowiązania większe niż majątek.",
            ]}
            description={<>
              <p>Mediana: zobowiązania równe {percent(median(rows.map((r) => r.year.debtToRevenue)))} rocznych przychodów.</p>
              <p>Pasek: szpitale według zobowiązań do rocznych przychodów. Im mocniejszy kolor, tym gorzej. Kliknij pasek, żeby zobaczyć wszystkie szpitale przedziału.</p>
            </>}>
            <FinanceBarRows label="Szpitale według zobowiązań do przychodów" rows={bucketBarRows(rows, DEBT_BUCKETS, (r) => r.year.debtToRevenue, (v) => percent(v))}
              onOpen={(key, element) => { opener.current = element; setDebtBucket(key); }} openable={(row) => row.valueText !== "0"}
              openLabel={(row) => `Zobowiązania ${row.key}: lista szpitali`} hint="Kliknij, żeby zobaczyć wszystkie szpitale przedziału." />
          </DataCard>
          <LiquidityExplainer />
          <DataCard id="finanse-plynnosc-lata" {...card} kicker={`Płynność · ${range}`} title="Czy płynność szpitali się pogarsza?"
            lead={<>Płynność poniżej 1: <strong>{hospitals(first.below1)}</strong> w {from} r., <strong>{hospitals(last.below1)}</strong> w {to} r.</>}
            help={[groupNote, "Słupek: liczba szpitali z płynnością bieżącą poniżej 1. Pod rokiem: mediana płynności."]}
            description={<>
              <p>Spadek poniżej 1 od {from} r.: <b>{hospitals(moves.fell)}</b>. Powrót powyżej 1: {hospitals(moves.recovered)}.</p>
              <p>Poniżej 1 na początku i na końcu: {hospitals(moves.stayed)}.</p>
            </>}>
            <FinanceYearBars items={history.map((h) => ({ year: h.year, value: h.below1, note: [`mediana ${ratio(h.liquidityMedian)}`, `z ${hospitals(h.count)}`] }))} selected={to} format={(v) => v.toLocaleString("pl-PL")} label="Szpitale z płynnością poniżej 1 w latach" />
          </DataCard>
          <DataCard id="finanse-plynnosc" {...card} kicker={`Płynność · ${to}`} title="Czy szpitale mają z czego płacić bieżące rachunki?"
            lead={<>Na koniec {to} r. <strong>{hospitals(below1)}</strong> ma płynność bieżącą poniżej 1. Mediana: {ratio(median(rows.map((r) => r.year.liquidity)))}.</>}
            help={["Kratka: jeden szpital, od najniższej płynności. Kolor: przedział płynności, im mocniejszy kolor, tym gorzej.", "Płynność bieżąca: aktywa obrotowe podzielone przez zobowiązania krótkoterminowe.", "Poniżej 1: majątek obrotowy nie pokrywa zobowiązań na najbliższy rok."]}
            description={<p>Luka płynności razem: {formatPln(total(rows, (r) => r.year.liquidityGap))}. O tyle zobowiązania krótkoterminowe przewyższają aktywa obrotowe.</p>}>
            <FinanceWaffle label="Szpitale według płynności bieżącej" rows={rows} buckets={LIQUIDITY_BUCKETS} value={(r) => r.year.liquidity} format={ratio} />
          </DataCard>
          <LiquidityMapCard list={list} years={years} slider />
          <StaffLiquidityCard list={list} years={years} slider />
        </section>

        <section id="szpitale" className={`${styles.section} ${styles.tableSection}`} aria-label="Szpitale">
          <FinanceTable rows={latestReportRows(list, years)} sort={state.sort} onSort={(sort) => write({ ...state, sort })} missing={0} />
        </section>

        <p className={summary.footerNote}>
          Źródło: sprawozdania finansowe szpitali sieci PSZ z Repozytorium Dokumentów Finansowych KRS (pliki XML, a gdy ich nie ma — PDF sprawdzone ręcznie).
          Kwoty w cenach bieżących, bez korekty o inflację. Szpital, który prowadzi kilka placówek, ma jedno sprawozdanie.
          {" "}<Link href={DASHBOARD_HREFS.hospitals}>Katalog szpitali</Link>
        </p>
      </div>
    </div>
    {openBucket ? <HospitalListDialog title={`Zobowiązania ${openBucket.bucket.label}, ${to} r.`} opener={opener} onClose={() => setDebtBucket(null)}
      lead={<>{hospitals(openBucket.rows.length)}, od najwyższych zobowiązań do przychodów. Zobowiązania razem: <b>{formatPln(total(openBucket.rows, ({ row }) => row.year.debt))}</b>.</>}
      rows={[...openBucket.rows].sort((a, b) => b.value - a.value).map(({ row }) => row)}
      columns={[
        { key: "debt", label: "Zobowiązania", value: (r) => r.year.debt === null ? "—" : formatPln(r.year.debt) },
        { key: "revenue", label: "Przychody", value: (r) => r.year.revenue === null ? "—" : formatPln(r.year.revenue) },
        { key: "ratio", label: <>Zobowiązania<br />/ przychody</>, value: (r) => percent(r.year.debtToRevenue) },
      ]} /> : null}
  </main>;
}
