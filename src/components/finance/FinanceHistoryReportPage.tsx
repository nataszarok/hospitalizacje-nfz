"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { DataCard } from "@/components/portal/DataCard";
import { PageHeader, pageContainerClass } from "@/components/portal/PageHeader";
import { CHART_COLORS, SEVERITY_COLORS } from "@/lib/chartPalette";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { growthBetween, historyByYear, liquidityMoves, lossSharesByLevel, lossYearGroups, panelHospitals, type HistoryGrowthKey } from "@/lib/financeHistory";
import { formatPln, formatSigned } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import { FinanceBarRows, FinanceYearBars, percent, ratio, signedPercent, type FinanceBarRow } from "./FinanceCharts";
import { FinanceHistoryTable, historyRows } from "./FinanceHistoryTable";
import { FinanceYearRows } from "./FinanceYearRows";
import { FINANCE_CARD as card, FinanceLoading, FinanceSide, hospitalsText as hospitals, LiquidityMapCard, StaffDistributionCard, StaffLiquidityCard, useFinanceReport } from "./FinanceShared";
import styles from "./FinanceReport.module.css";

const years = (n: number) => `${n} ${plural(n, "rok", "lata", "lat")}`;

/** Spis treści raportu (kotwice kart, kolejność jak na stronie). */
export const FINANCE_HISTORY_TOC = [
  { id: "finanse-historia-straty-karta", label: "Straty w latach" },
  { id: "finanse-historia-straty-poziomy-karta", label: "Straty według poziomu sieci" },
  { id: "finanse-historia-lata-karta", label: "Ile lat ze stratą" },
  { id: "finanse-historia-wzrost-karta", label: "Co rosło od początku" },
  { id: "finanse-kadra-rozklad-karta", label: "Koszty kadry rok po roku" },
  { id: "finanse-historia-zobowiazania-karta", label: "Zobowiązania w latach" },
  { id: "finanse-historia-plynnosc-karta", label: "Płynność w latach" },
  { id: "finanse-mapa-karta", label: "Mapa płynności rok po roku" },
  { id: "finanse-kadra-karta", label: "Kadra a płynność rok po roku" },
  { id: "szpitale-w-latach", label: "Szpitale w latach" },
] as const;

/** Kolor pozycji wzrostu: przychody najciemniej, koszty średnio, zobowiązania jasno (rodzaj pozycji ma też podpis). */
const GROWTH_COLOR: Record<"revenue" | "cost" | "debt", string> = { revenue: CHART_COLORS.dataStrong, cost: CHART_COLORS.data, debt: CHART_COLORS.dataMid };

/** Lista szpitali w dymku: najwyżej 6, potem „i N innych”. */
function tipList<T>(items: T[], line: (item: T) => ReactNode) {
  return [...items.slice(0, 6).map(line), ...(items.length > 6 ? [`i ${items.length - 6} innych`] : [])];
}

/**
 * Raport „Finanse szpitali w latach” (`/finanse/w-latach`): wynik, koszty, zadłużenie i płynność w kolejnych latach sprawozdań.
 * Karty sum i zmian liczą tę samą grupę szpitali („panel”: sprawozdanie za każdy rok raportu), żeby zmiana sumy nie mieszała
 * zmiany finansów ze zmianą liczby sprawozdań. Karty z suwakiem lat pokazują w każdym roku szpitale ze sprawozdaniem za ten rok.
 * Stan na koniec najnowszego roku pokazuje raport `/finanse` (`FinanceReportPage`); filtr poziomu sieci jest wspólny (`poziom`).
 */
export function FinanceHistoryReportPage() {
  const { report, failed, state, write, view } = useFinanceReport();
  const historyYears = report?.years ?? [];
  const from = historyYears[0] ?? "", to = historyYears.at(-1) ?? "";
  const range = from ? `${from}–${to}` : "";
  const panel = view ? panelHospitals(view.list, historyYears) : [];
  const history = view ? historyByYear(panel, historyYears) : [];
  const first = history[0], last = history.at(-1);

  const header = <PageHeader
    eyebrow={<>Finanse szpitali · {range || "sprawozdania z KRS"}</>}
    title="Finanse szpitali w latach"
    lead={<p>Jak zmieniały się wynik, koszty, zadłużenie i płynność szpitali sieci PSZ w kolejnych latach rocznych sprawozdań finansowych w KRS. Sumy i zmiany liczą te same szpitale w każdym roku. Stan na koniec najnowszego roku: <Link href={DASHBOARD_HREFS.finance}>Finanse szpitali</Link>.</p>}
    kpis={first && last ? [
      { label: "Te same szpitale", value: panel.length.toLocaleString("pl-PL"), unit: plural(panel.length, "szpital", "szpitale", "szpitali"), note: `sprawozdanie za każdy rok ${range}` },
      { label: `Wynik netto razem ${range}`, value: formatPln(history.reduce((a, h) => a + h.net, 0)), note: `${from}: ${formatPln(first.net)} · ${to}: ${formatPln(last.net)}` },
      { label: `Zobowiązania ${from} → ${to}`, value: signedPercent(first.debt ? (last.debt - first.debt) / first.debt : null, 0), note: `${formatPln(first.debt)} → ${formatPln(last.debt)}` },
      { label: `Szpitale ze stratą ${to}`, value: percent(last.lossShare), unit: "ze stratą", note: `${percent(first.lossShare)} w ${from} r.` },
    ] : undefined}
  />;

  const side = <FinanceSide levels={report?.levels ?? []} state={state} write={write} toc={FINANCE_HISTORY_TOC} />;
  if (!report || !view) return <FinanceLoading header={header} side={side} failed={failed} />;
  if (historyYears.length < 2 || !panel.length || !first || !last) return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side}
      <div className={styles.content}><p>Za mało szpitali ze sprawozdaniem za każdy rok {range}, żeby pokazać zmiany w latach.</p></div>
    </div>
  </main>;

  const groups = lossYearGroups(panel, historyYears);
  const growth = growthBetween(panel, from, to);
  const moves = liquidityMoves(panel, from, to);
  const panelNote = `Te same ${hospitals(panel.length)}: ze sprawozdaniem za każdy rok ${range}. Szpital bez sprawozdania za którykolwiek rok nie wchodzi do karty.`;
  const levels = view.level ? [view.level] : report.levels;

  const always = groups[0], never = groups.at(-1)!;
  // Odsetek szpitali ze stratą według poziomu sieci w każdym roku (jak karta „Ile szpitali kończy rok ze stratą?” w /finanse, ale w latach).
  const levelLosses = lossSharesByLevel(panel, historyYears, report.levels);
  const ppChange = (now: number, prev: number) => formatSigned((now - prev) * 100, " pp");
  const levelMoves = levelLosses.map((l) => ({ level: l.level, delta: l.shares.at(-1)! - l.shares[0] })).sort((a, b) => b.delta - a.delta);
  const lossRows: FinanceBarRow[] = groups.map((g) => {
    const level = Math.round((1 - g.lossYears / historyYears.length) * 4);
    const max = Math.max(...groups.map((x) => x.records.length), 1);
    const net = g.records.reduce((a, r) => a + r.net, 0);
    return {
      key: String(g.lossYears),
      label: g.lossYears ? `${years(g.lossYears)} ze stratą` : "bez straty",
      value: g.records.length / max,
      color: SEVERITY_COLORS[level],
      valueText: g.records.length.toLocaleString("pl-PL"),
      valueSub: percent(g.records.length / panel.length),
      tooltip: {
        title: g.lossYears ? `Strata w ${years(g.lossYears)} z ${historyYears.length}` : `Bez straty w latach ${range}`,
        context: `${hospitals(g.records.length)}; wynik razem ${formatPln(net)}`,
        lines: tipList(g.records, (r) => <>{r.hospital.name}: <b>{formatPln(r.net)}</b></>),
      },
    };
  });

  const maxChange = Math.max(...growth.parts.map((p) => p.change ?? 0), 0.0001);
  const growthRows: FinanceBarRow[] = growth.parts.map((p) => ({
    key: p.key,
    label: p.label,
    value: Math.max(0, p.change ?? 0) / maxChange,
    color: GROWTH_COLOR[p.kind],
    valueText: signedPercent(p.change, 0),
    valueSub: `${formatPln(p.before)} → ${formatPln(p.now)}`,
    tooltip: { title: p.label, context: `${range}, ${hospitals(growth.count)}`, lines: [<>{from} r.: <b>{formatPln(p.before)}</b></>, <>{to} r.: <b>{formatPln(p.now)}</b></>, <>Zmiana: <b>{signedPercent(p.change)}</b></>] },
  }));
  const change = (key: HistoryGrowthKey) => growth.parts.find((p) => p.key === key)?.change ?? null;
  const revenueChange = change("przychody_netto"), costChange = change("koszty_operacyjne");
  const fastest = [...growth.parts].filter((p) => p.kind === "cost" && p.key !== "koszty_operacyjne").sort((a, b) => (b.change ?? 0) - (a.change ?? 0))[0];

  return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side}
      <div className={styles.content}>
    <section className={styles.section} aria-labelledby="wynik-title">
    <h2 id="wynik-title" className={summary.sectionTitle}>Wynik</h2>
    <DataCard id="finanse-historia-straty" {...card} kicker={`Wynik · ${range}`} title="Czy szpitali ze stratą przybywa?"
      lead={<>Stratę netto miało <strong>{percent(first.lossShare)}</strong> szpitali w {from} r. i <strong>{percent(last.lossShare)}</strong> w {to} r.</>}
      help={[panelNote, "Słupek: odsetek szpitali ze stratą netto w roku. Pod rokiem: liczba szpitali ze stratą."]}
      description={<>
        <p>Wynik netto razem: {formatPln(first.net)} w {from} r., <b className={last.net < 0 ? styles.negative : undefined}>{formatPln(last.net)}</b> w {to} r.</p>
        <p>Łącznie w latach {range}: <b>{formatPln(history.reduce((a, h) => a + h.net, 0))}</b>.</p>
      </>}>
      <FinanceYearBars items={history.map((h) => ({ year: h.year, value: h.lossShare, note: `${h.losses} z ${h.count}` }))} selected={to} format={(v) => percent(v)} label="Odsetek szpitali ze stratą w latach" />
    </DataCard>
    <DataCard id="finanse-historia-straty-poziomy" {...card} kicker={`Wynik · ${range}`} title="Ile szpitali kończy rok ze stratą?"
      lead={levelMoves.length > 1
        ? <>Najbardziej przybyło szpitali ze stratą wśród szpitali <strong>{levelMoves[0].level}</strong> ({ppChange(levelMoves[0].delta, 0)} od {from} r.), najmniej — {levelMoves.at(-1)!.level} ({ppChange(levelMoves.at(-1)!.delta, 0)}).</>
        : <>Odsetek szpitali ze stratą według poziomu sieci w latach {range}.</>}
      help={[panelNote, `Wiersz: poziom sieci. Słupek: odsetek szpitali ze stratą netto w roku, jedna skala dla wszystkich wierszy. Po prawej: ${to} r. i zmiana od ${historyYears.at(-2)} r. w punktach procentowych.`, "Najedź na wiersz, żeby zobaczyć wszystkie lata i liczbę szpitali ze stratą."]}>
      <FinanceYearRows items={levelLosses.map((l) => ({
        key: l.level, label: l.level, values: l.shares, context: hospitals(l.count),
        detail: l.losses.map((n) => `${n} z ${l.count}`),
      }))} years={historyYears} selected={to} format={(v) => percent(v)} change={ppChange} label="Odsetek szpitali ze stratą według poziomu sieci w latach" />
    </DataCard>
    <DataCard id="finanse-historia-lata" {...card} kicker={`Wynik · ${range}`} title="Ile lat szpitale kończą ze stratą?"
      lead={<><strong>{hospitals(always.records.length)}</strong> {plural(always.records.length, "ma", "mają", "ma")} stratę w każdym roku {range}. Bez straty: {hospitals(never.records.length)}.</>}
      help={[panelNote, "Wiersz: liczba lat ze stratą netto. Im ciemniej, tym więcej lat na minusie. W dymku szpitale od największej łącznej straty."]}
      description={<>
        {always.records.length ? <p>Łączny wynik szpitali ze stratą co roku, suma lat {range}: <b>{formatPln(always.records.reduce((a, r) => a + r.net, 0))}</b>.</p> : null}
        {always.records[0] ? <p>Największa: {always.records[0].hospital.name}, {formatPln(always.records[0].net)}.</p> : null}
      </>}>
      <FinanceBarRows label="Szpitale według liczby lat ze stratą" rows={lossRows} />
    </DataCard>
    </section>
    <section className={styles.section} aria-labelledby="koszty-title">
    <h2 id="koszty-title" className={summary.sectionTitle}>Koszty</h2>
    <DataCard id="finanse-historia-wzrost" {...card} kicker={`Koszty · ${range}`} title={`Co rosło najszybciej od ${from} r.?`}
      lead={<>Przychody ze sprzedaży: <strong>{signedPercent(revenueChange, 0)}</strong>. Koszty operacyjne: <strong>{signedPercent(costChange, 0)}</strong>.</>}
      help={[`${hospitals(growth.count)} z sekcji z podziałem kosztów według rodzaju w ${from} i ${to} r.`, "Kwoty w cenach bieżących (bez korekty o inflację). Pasek: zmiana w procentach; pod liczbą kwoty na początku i na końcu zakresu."]}
      description={<>
        {fastest ? <p>Najszybciej rosła pozycja <b>{fastest.label.toLowerCase()}</b>: {signedPercent(fastest.change, 0)}.</p> : null}
        {revenueChange !== null && costChange !== null ? <p>Koszty rosły {costChange > revenueChange ? "szybciej" : "wolniej"} niż przychody ze sprzedaży.</p> : null}
      </>}>
      <FinanceBarRows label={`Zmiana przychodów, kosztów i zobowiązań ${range}`} rows={growthRows} />
    </DataCard>
    <StaffDistributionCard list={view.list} years={historyYears} levels={levels} slider />
    </section>
    <section className={styles.section} aria-labelledby="zobowiazania-title">
    <h2 id="zobowiazania-title" className={summary.sectionTitle}>Zobowiązania i płynność</h2>
    <DataCard id="finanse-historia-zobowiazania" {...card} kicker={`Zobowiązania · ${range}`} title="Czy zadłużenie szpitali rośnie?"
      lead={<>Zobowiązania razem: <strong>{formatPln(first.debt)}</strong> na koniec {from} r., <strong>{formatPln(last.debt)}</strong> na koniec {to} r.</>}
      help={[panelNote, "Zobowiązania długo- i krótkoterminowe z bilansu (bez rezerw). Pod rokiem: zobowiązania jako odsetek rocznych przychodów."]}
      description={<p>Zobowiązania wobec przychodów: {percent(first.debtToRevenue)} w {from} r., <b>{percent(last.debtToRevenue)}</b> w {to} r.</p>}>
      <FinanceYearBars items={history.map((h) => ({ year: h.year, value: h.debt, note: `${percent(h.debtToRevenue)} przychodów` }))} selected={to} format={formatPln} label="Zobowiązania razem w latach" />
    </DataCard>
    <DataCard id="finanse-historia-plynnosc" {...card} kicker={`Płynność · ${range}`} title="Czy płynność szpitali się pogarsza?"
      lead={<>Płynność poniżej 1: <strong>{hospitals(first.below1)}</strong> w {from} r., <strong>{hospitals(last.below1)}</strong> w {to} r.</>}
      help={[panelNote, "Słupek: liczba szpitali z płynnością bieżącą poniżej 1. Pod rokiem: mediana płynności."]}
      description={<>
        <p>Spadek poniżej 1 od {from} r.: <b>{hospitals(moves.fell.length)}</b>. Powrót powyżej 1: {hospitals(moves.recovered.length)}.</p>
        <p>Poniżej 1 przez cały okres (na początku i na końcu): {hospitals(moves.stayed.length)}.</p>
      </>}>
      <FinanceYearBars items={history.map((h) => ({ year: h.year, value: h.below1, note: `mediana ${ratio(h.liquidityMedian)}` }))} selected={to} format={(v) => v.toLocaleString("pl-PL")} label="Szpitale z płynnością poniżej 1 w latach" />
    </DataCard>
    <LiquidityMapCard list={view.list} years={historyYears} slider />
    <StaffLiquidityCard list={view.list} years={historyYears} slider />
    </section>

    <section id="szpitale-w-latach" className={`${styles.section} ${styles.tableSection}`} aria-label="Szpitale w latach">
      <FinanceHistoryTable rows={historyRows(panel, historyYears)} years={historyYears} />
    </section>

    <p className={summary.footerNote}>
      Źródło: sprawozdania finansowe szpitali sieci PSZ z Repozytorium Dokumentów Finansowych KRS (pliki XML, a gdy ich nie ma — PDF sprawdzone ręcznie).
      Kwoty w cenach bieżących, bez korekty o inflację. Szpital, który prowadzi kilka placówek, ma jedno sprawozdanie.
      {" "}<Link href={DASHBOARD_HREFS.finance}>Finanse szpitali — stan na koniec {to} r.</Link>
    </p>
      </div>
    </div>
  </main>;
}
