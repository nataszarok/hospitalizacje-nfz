"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BoxSet } from "@/components/BoxSet";
import { ShareBars, ShareLegend } from "@/components/ShareBars";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { FinanceBarRows, percent, ratio, signedPercent } from "@/components/finance/FinanceCharts";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
import { Skeleton } from "@/components/portal/Skeleton";
import { CHART_COLORS } from "@/lib/chartPalette";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { median, ratioOrNull, waterfallSteps, type FinanceReport } from "@/lib/financeReport";
import { formatPln } from "@/lib/formatters";
import type { HospitalPageData } from "@/lib/hospitalPage";
import {
  COMPARE_METRICS, COST_ITEMS, DEBT_ITEMS, itemChanges, statementYear, type HospitalStatement, type StatementPart, type StatementYear,
} from "@/lib/hospitalStatement";
import { plural } from "@/lib/jgpDescription";
import { loadFinanceReport } from "@/lib/staticData";
import { useElementWidth } from "@/lib/useElementWidth";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import report from "@/components/finance/FinanceReport.module.css";
import card from "./HospitalCard.module.css";
import fin from "./HospitalFinance.module.css";
import styles from "./HospitalStatement.module.css";

/** Kolory części słupka 100%: od najciemniejszej (największa pozycja) do szarej (reszta). */
const PART_CLASSES = [card.part0, card.part1, card.part2, card.part3, card.part4, card.partOther];
/** Najwyżej tyle lat w słupkach struktury (rok zakładki i wcześniejsze). */
const SHARE_YEARS = 3;

const signedPln = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatPln(Math.abs(value))}`;
const changeWord = (delta: number) => delta > 0 ? "wzrosły" : delta < 0 ? "spadły" : "nie zmieniły się";
const yoy = (now: number | null, prev: number | null) => now !== null && prev ? `${signedPercent((now - prev) / Math.abs(prev))} r/r` : undefined;

/**
 * Zakładka „Finanse” karty szpitala: sprawozdanie finansowe podmiotu (NIP) z KRS — wynik, koszty, zobowiązania,
 * porównanie z siecią PSZ i źródło. Rok: rok karty, gdy sprawozdanie go ma, inaczej najnowszy rok sprawozdania.
 * Wzór: makieta `docs/karta-szpitala-finanse-rdf.html`.
 */
export function HospitalStatementTab({ data, statement, yearIndex }: { data: HospitalPageData; statement: HospitalStatement; yearIndex: number }) {
  const cardYear = data.years[yearIndex];
  const year = statementYear(statement, cardYear);
  const now = statement.byYear[year];
  const prevYear = statement.years.filter((y) => y < year).at(-1) ?? null;
  const prev = prevYear ? statement.byYear[prevYear] : null;
  const shown = statement.years.filter((y) => y <= year).slice(-SHARE_YEARS);
  const props = { statement, year, now, prevYear, prev, shown };
  return <>
    {year !== cardYear ? <p className={`${base.note} ${styles.yearNote}`}>Sprawozdanie za {cardYear} r. nie jest w danych KRS. Zakładka pokazuje {year} r.</p> : null}
    <ResultSection {...props} />
    <CostSection {...props} />
    <DebtSection {...props} />
    <CompareSection nip={data.nip} level={data.pszLevel} year={year} now={now} />
    <SourceSection statement={statement} year={year} />
  </>;
}

type SectionProps = { statement: HospitalStatement; year: string; now: StatementYear; prevYear: string | null; prev: StatementYear | null; shown: string[] };

/** „Czy szpital pokrywa koszty?”: boksy roku i wodospad od wyniku ze sprzedaży do wyniku netto. */
function ResultSection({ year, now, prevYear, prev }: SectionProps) {
  const v = now.all;
  const net = v.wynik_netto;
  const sales = v.wynik_sprzedazy ?? (v.przychody_netto !== null && v.koszty_operacyjne !== null ? v.przychody_netto - v.koszty_operacyjne : null);
  const parts = [
    { key: "sprzedaz", label: "Wynik ze sprzedaży (leczenie i inne usługi)", delta: sales ?? 0 },
    { key: "pozostale_przychody", label: "Pozostałe przychody operacyjne (np. dotacje)", delta: v.pozostale_przychody_operacyjne ?? 0 },
    { key: "pozostale_koszty", label: "Pozostałe koszty operacyjne", delta: -(v.pozostale_koszty_operacyjne ?? 0) },
    { key: "przychody_finansowe", label: "Przychody finansowe", delta: v.przychody_finansowe ?? 0 },
    { key: "koszty_finansowe", label: "Koszty finansowe (w tym odsetki)", delta: -(v.koszty_finansowe ?? 0) },
  ].filter((p) => p.delta !== 0);
  return <section className={tabs.sec} aria-labelledby="s-wynik-rdf">
    <SectionHead id="s-wynik-rdf" question="Czy szpital pokrywa koszty?" context={`Rachunek zysków i strat, ${year}`}
      helpLabel="Skąd są przychody i koszty" help={[
        ["Przychody ogółem", "— przychody ze sprzedaży (głównie umowy z NFZ), pozostałe przychody operacyjne (np. dotacje, odpisy dotacji na majątek) i przychody finansowe."],
        ["Koszty ogółem", "— koszty działalności operacyjnej, pozostałe koszty operacyjne i koszty finansowe."],
        ["Wykres", "— od wyniku ze sprzedaży do wyniku netto. Pasek w prawo dodaje, w lewo odejmuje. Ostatni krok to podatek i inne pozycje."],
        "Sprawozdanie dotyczy całego podmiotu (NIP): także poradni, ZOL i innych jednostek.",
      ]} />
    {net !== null && now.revenue ? <p className={base.lead}>
      {net < 0
        ? <>Nie. Koszty przekroczyły przychody. Strata netto: <b>{formatPln(-net)}</b>, czyli {percent(-net / now.revenue, 1)} przychodów.</>
        : <>Tak. Zysk netto: <b>{formatPln(net)}</b>, czyli {percent(net / now.revenue, 1)} przychodów.</>}
      {sales !== null && net !== null && Math.sign(sales) !== Math.sign(net)
        ? <> {sales < 0 ? `Na samej sprzedaży szpital traci ${formatPln(-sales)}. Wynik poprawiają pozostałe przychody operacyjne.` : `Sprzedaż daje ${formatPln(sales)} zysku. Wynik obniżają pozostałe koszty.`}</>
        : null}
    </p> : null}
    <BoxSet label={`Wynik ${year}`} items={[
      { key: "revenue", label: `Przychody ogółem ${year}`, value: <b>{now.revenue === null ? "—" : formatPln(now.revenue)}</b>, what: yoy(now.revenue, prev?.revenue ?? null) ?? "pierwszy rok w danych" },
      { key: "costs", label: `Koszty ogółem ${year}`, value: <b>{now.costs === null ? "—" : formatPln(now.costs)}</b>, what: yoy(now.costs, prev?.costs ?? null) ?? "pierwszy rok w danych" },
      { key: "net", label: `${net !== null && net < 0 ? "Strata" : "Zysk"} netto ${year}`, value: <b className={net !== null && net < 0 ? fin.negative : undefined}>{net === null ? "—" : signedPln(net)}</b>,
        what: prev?.all.wynik_netto != null ? `${prevYear}: ${signedPln(prev.all.wynik_netto)}` : undefined },
      { key: "margin", label: "Marża netto", value: <b>{percent(now.margin, 1)}</b>, what: "wynik netto / przychody" },
    ]} />
    {net !== null && parts.length ? <>
      <h3 className={base.chartTitle}>Skąd wynik netto?</h3>
      <FinanceWaterfall label={`Od wyniku ze sprzedaży do wyniku netto, ${year}`} format={formatPln} total={net} totalLabel={`Wynik netto ${year}`} totalVerb="Wynik netto"
        steps={waterfallSteps(parts, net, "Podatek dochodowy i inne")} restNote="Podatek dochodowy i inne obowiązkowe obciążenia wyniku." />
    </> : null}
  </section>;
}

/** Słupki 100% pozycji w latach (rok zakładki wyróżniony) z legendą. */
function YearShares({ items, statement, shown, year, total, label }: { items: StatementPart[]; statement: HospitalStatement; shown: string[]; year: string; total: (y: StatementYear) => number | null; label: string }) {
  const used = items.filter((item) => shown.some((y) => (item.get(statement.byYear[y]) ?? 0) > 0));
  const parts = used.map((item, i) => ({ key: item.key, label: item.label, className: PART_CLASSES[Math.min(i, PART_CLASSES.length - 1)] }));
  return <>
    <ShareLegend parts={parts} />
    <ShareBars labels ariaLabel={label} totalUnit="razem" rows={shown.map((y) => {
      const row = statement.byYear[y];
      const sum = used.reduce((a, item) => a + Math.max(0, item.get(row) ?? 0), 0);
      const t = total(row);
      return {
        key: y, label: y, on: y === year, total: t === null ? undefined : formatPln(t),
        parts: used.map((item, i) => {
          const value = Math.max(0, item.get(row) ?? 0);
          return { key: item.key, label: item.label, value, className: parts[i].className, dark: i < 2, short: sum ? percent(value / sum) : undefined };
        }),
      };
    })} />
  </>;
}

/** Pozycje w roku zakładki i w roku poprzednim (cienki pasek), wspólna skala, zmiana po prawej. */
function ChangeRows({ items, now, prev, year, prevYear, label }: { items: StatementPart[]; now: StatementYear; prev: StatementYear | null; year: string; prevYear: string | null; label: string }) {
  const { rows } = itemChanges(items, now, prev);
  const max = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.now ?? 0), Math.abs(r.prev ?? 0)]));
  return <FinanceBarRows label={label} rows={rows.map((r) => ({
    key: r.key, label: r.label, value: (r.now ?? 0) / max, previous: r.prev === null ? null : r.prev / max, color: CHART_COLORS.data,
    valueText: r.now === null ? "—" : formatPln(r.now),
    valueSub: r.delta === null ? undefined : signedPln(r.delta),
    tooltip: { title: r.label, context: `${year} r.`, lines: [
      <>{year}: <b>{r.now === null ? "—" : formatPln(r.now)}</b></>,
      ...(prevYear ? [<>{prevYear}: {r.prev === null ? "—" : formatPln(r.prev)}</>] : []),
      ...(r.delta !== null && r.prev ? [<>Zmiana: <b>{signedPln(r.delta)}</b> ({signedPercent(r.delta / Math.abs(r.prev))})</>] : []),
    ] },
  }))} />;
}

/** Zdanie o zmianie sumy i największej zmianie pozycji. */
function ChangeLead({ what, items, now, prev, prevYear, total }: { what: string; items: StatementPart[]; now: StatementYear; prev: StatementYear | null; prevYear: string | null; total: (y: StatementYear) => number | null }) {
  const a = total(now), b = prev ? total(prev) : null;
  if (a === null || b === null || !prevYear) return null;
  const { biggest } = itemChanges(items, now, prev);
  return <p className={base.lead}>
    Od {prevYear} r. {what} {changeWord(a - b)} o <b>{formatPln(Math.abs(a - b))}</b> ({signedPercent(b ? (a - b) / Math.abs(b) : null)}).
    {biggest?.delta ? <> Najbardziej zmieniła się pozycja „{biggest.label.toLocaleLowerCase("pl-PL")}”: <b>{signedPln(biggest.delta)}</b>.</> : null}
  </p>;
}

/** „Na co szpital wydaje pieniądze?”: struktura kosztów według rodzaju w latach i zmiana pozycji. */
function CostSection({ statement, year, now, prevYear, prev, shown }: SectionProps) {
  const staff = now.staff, costs = now.all.koszty_operacyjne;
  const total = (y: StatementYear) => y.all.koszty_operacyjne;
  return <section className={tabs.sec} aria-labelledby="s-koszty-rdf">
    <SectionHead id="s-koszty-rdf" question="Na co szpital wydaje pieniądze?" context={`Koszty operacyjne według rodzaju, ${year}`}
      helpLabel="Jak czytać koszty" help={[
        ["Słupek", "— udział rodzaju kosztów w kosztach działalności operacyjnej. Suma po prawej."],
        ["Usługi obce", "— zwykle tu są kontrakty lekarzy i pielęgniarek. Część szpitali księguje je w wynagrodzeniach."],
        ["Wiersze niżej", `— kwota w ${year} r. (gruby pasek) i ${prevYear ?? "rok wcześniej"} (cienki pasek), wspólna skala.`],
      ]} />
    {staff === null || costs === null ? <p className={base.lead}>
      Brak podziału kosztów. Szpital ma rachunek zysków i strat w wariancie kalkulacyjnym: koszty według funkcji, bez wynagrodzeń.
      Koszty operacyjne razem: <b>{costs === null ? "—" : formatPln(costs)}</b>.
    </p> : <>
      <p className={base.lead}>
        Wynagrodzenia i składki to <b>{percent(ratioOrNull(staff, costs))}</b> kosztów. Razem z usługami obcymi (w tym kontrakty): <b>{percent(now.staffShare)}</b>.
        {now.estimated ? " Podział wynagrodzeń i składek to szacunek: nota podaje je jedną kwotą." : ""}
      </p>
      <YearShares items={COST_ITEMS} statement={statement} shown={shown.filter((y) => statement.byYear[y].staff !== null)} year={year} total={total} label="Struktura kosztów operacyjnych w latach" />
      {prev ? <>
        <h3 className={base.chartTitle}>Jak zmieniły się koszty od {prevYear} r.?</h3>
        <ChangeLead what="koszty operacyjne" items={COST_ITEMS} now={now} prev={prev} prevYear={prevYear} total={total} />
        <ChangeRows items={COST_ITEMS} now={now} prev={prev} year={year} prevYear={prevYear} label={`Koszty według rodzaju, ${prevYear} i ${year}`} />
      </> : null}
    </>}
  </section>;
}

/** „Ile szpital jest winien?”: boksy bilansu, struktura zobowiązań w latach i zmiana pozycji. */
function DebtSection({ statement, year, now, prevYear, prev, shown }: SectionProps) {
  const v = now.all;
  const negative = (v.fundusz_wlasny ?? 0) < 0;
  const total = (y: StatementYear) => y.debt;
  return <section className={tabs.sec} aria-labelledby="s-zobowiazania-rdf">
    <SectionHead id="s-zobowiazania-rdf" question="Ile szpital jest winien?" context={`Bilans na 31 grudnia ${year}`}
      helpLabel="Jak czytać zobowiązania" help={[
        ["Zobowiązania", "— długo- i krótkoterminowe z bilansu, bez rezerw i rozliczeń międzyokresowych."],
        ["Płynność bieżąca", "— aktywa obrotowe podzielone przez zobowiązania krótkoterminowe. Poniżej 1: majątek obrotowy nie pokrywa zobowiązań na najbliższy rok."],
        ["Fundusz własny", "— majątek minus zobowiązania, rezerwy i rozliczenia. Ujemny: straty z lat ubiegłych są większe niż majątek."],
        "Bilans nie podaje zobowiązań wymagalnych (po terminie płatności).",
      ]} />
    {now.debt !== null ? <p className={base.lead}>
      Zobowiązania: <b>{formatPln(now.debt)}</b>, czyli {percent(now.debtToRevenue)} rocznych przychodów.
      {v.kredyty_pozyczki ? <> Kredyty i pożyczki: <b>{formatPln(v.kredyty_pozyczki)}</b>.</> : " Szpital nie ma kredytów ani pożyczek."}
      {negative ? <> Fundusz własny jest ujemny: <b>{signedPln(v.fundusz_wlasny!)}</b>.</> : null}
    </p> : null}
    <BoxSet label={`Bilans ${year}`} items={[
      { key: "debt", label: `Zobowiązania ${year}`, value: <b>{now.debt === null ? "—" : formatPln(now.debt)}</b>, what: yoy(now.debt, prev?.debt ?? null) ?? "pierwszy rok w danych" },
      { key: "short", label: "w tym krótkoterminowe", value: <b>{v.zobowiazania_krotkoterminowe === null ? "—" : formatPln(v.zobowiazania_krotkoterminowe)}</b>, what: "do zapłaty w ciągu roku" },
      { key: "equity", label: "Fundusz własny", value: <b className={negative ? fin.negative : undefined}>{v.fundusz_wlasny === null ? "—" : signedPln(v.fundusz_wlasny)}</b>,
        what: v.wynik_lat_ubieglych !== null && v.wynik_lat_ubieglych < 0 ? `straty z lat ubiegłych: ${formatPln(-v.wynik_lat_ubieglych)}` : negative ? "ujemny" : undefined },
      { key: "liquidity", label: "Płynność bieżąca", value: <b className={now.liquidity !== null && now.liquidity < 1 ? fin.negative : undefined}>{ratio(now.liquidity)}</b>,
        what: v.srodki_pieniezne === null ? undefined : `gotówka: ${formatPln(v.srodki_pieniezne)}` },
    ]} />
    {now.debt ? <YearShares items={DEBT_ITEMS} statement={statement} shown={shown.filter((y) => statement.byYear[y].debt)} year={year} total={total} label="Struktura zobowiązań w latach" /> : null}
    {prev && now.debt ? <>
      <h3 className={base.chartTitle}>Jak zmieniły się zobowiązania od {prevYear} r.?</h3>
      <ChangeLead what="zobowiązania" items={DEBT_ITEMS} now={now} prev={prev} prevYear={prevYear} total={total} />
      <ChangeRows items={DEBT_ITEMS} now={now} prev={prev} year={year} prevYear={prevYear} label={`Zobowiązania według tytułu, ${prevYear} i ${year}`} />
    </> : null}
  </section>;
}

type Metric = (typeof COMPARE_METRICS)[number];
const formatMetric = (metric: Metric, value: number | null) => value === null || !Number.isFinite(value) ? "—"
  : metric.kind === "ratio" ? ratio(value) : metric.kind === "days" ? `${Math.round(value).toLocaleString("pl-PL")} dni`
  : percent(value, metric.key === "margin" ? 1 : 0);

/** Kwantyl posortowanej listy (interpolacja liniowa). */
function quantile(sorted: number[], q: number) {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * q, lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
}

/** Pozycje miary: wszystkie szpitale sieci (kropki), mediana sieci i poziomu, ten szpital. */
export function compareRows(hospitals: FinanceReport["hospitals"], nip: string, level: string | null, year: string, now: StatementYear) {
  const others = hospitals.filter((h) => h.nip !== nip && h.years[year]);
  return COMPARE_METRICS.map((metric) => {
    const values = others.map((h) => metric.get(h.years[year])).filter((v): v is number => v !== null && Number.isFinite(v));
    const own = metric.get(now);
    const med = median(values);
    const levelMedian = level ? median(others.filter((h) => h.level === level).map((h) => metric.get(h.years[year]))) : null;
    const worse = own === null || med === null ? null : metric.higherIsWorse ? own > med : own < med;
    return { metric, values, own, median: med, levelMedian, worse };
  });
}

/** Pasek kropek jednej miary: skala od 2. do 98. percentyla (z wartością szpitala i medianą); płynność w skali logarytmicznej. */
function Strip({ values, own, med, log }: { values: number[]; own: number | null; med: number | null; log: boolean }) {
  const { ref, width } = useElementWidth();
  const w = width || 400, h = 26, pad = 8;
  const t = (v: number) => log ? Math.log2(Math.max(v, 1 / 64)) : v;
  const sorted = values.map(t).sort((a, b) => a - b);
  const ends = [quantile(sorted, 0.02), quantile(sorted, 0.98), ...(own === null ? [] : [t(own)]), ...(med === null ? [] : [t(med)])];
  const lo = Math.min(...ends), hi = Math.max(...ends);
  const x = (v: number) => pad + ((Math.min(hi, Math.max(lo, t(v))) - lo) / (hi - lo || 1)) * (w - 2 * pad);
  return <div ref={ref} className={styles.strip}>
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <line x1={pad} x2={w - pad} y1={h / 2} y2={h / 2} className={styles.stripAxis} />
      {values.map((v, i) => <circle key={i} cx={x(v)} cy={h / 2} r={3.5} className={styles.stripDot} />)}
      {med !== null ? <line x1={x(med)} x2={x(med)} y1={0} y2={h} className={styles.stripMedian} /> : null}
      {own !== null ? <circle cx={x(own)} cy={h / 2} r={6.5} className={styles.stripOwn} /> : null}
    </svg>
  </div>;
}

/** „Jak wypada na tle innych szpitali?”: miary roku na tle szpitali sieci PSZ (dane raportu `/finanse`, pobiera przeglądarka). */
function CompareSection({ nip, level, year, now }: { nip: string; level: string | null; year: string; now: StatementYear }) {
  const [data, setData] = useState<FinanceReport | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadFinanceReport().then((loaded) => { if (!cancelled) setData(loaded); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const rows = data ? compareRows(data.hospitals, nip, level, year, now) : [];
  const count = rows[0]?.values.length ?? 0;
  const worse = rows.filter((r) => r.worse === true).length, known = rows.filter((r) => r.worse !== null).length;
  return <section className={tabs.sec} aria-labelledby="s-tlo-rdf">
    <SectionHead id="s-tlo-rdf" question="Jak wypada na tle innych szpitali?" context={`Sieć PSZ, ${year}`}
      helpLabel="Jak czytać porównanie" help={[
        ["Kropka", "— szpital sieci PSZ ze sprawozdaniem za ten rok. Duża pomarańczowa kropka: ten szpital."],
        ["Kreska", "— mediana sieci PSZ. Pod liczbą: mediana sieci i szpitali tego samego poziomu."],
        ...COMPARE_METRICS.map((m) => [m.label, `— ${m.sub}.`] as [string, string]),
        "Skala od 2. do 98. percentyla: szpitale skrajne stoją na końcu paska. Płynność w skali logarytmicznej.",
      ]} />
    {failed ? <p className={base.note}>Nie udało się pobrać danych innych szpitali. Odśwież stronę.</p>
      : !data ? <Skeleton height={260} />
      : !count ? <p className={base.note}>Brak sprawozdań innych szpitali za {year} r.</p>
      : <>
        <p className={base.lead}>Na tle {count.toLocaleString("pl-PL")} {plural(count, "szpitala", "szpitali", "szpitali")} sieci PSZ: gorzej niż mediana w <b>{worse} z {known}</b> {plural(known, "miary", "miar", "miar")}.</p>
        <div className={report.rows} role="list" aria-label={`Miary szpitala na tle sieci PSZ, ${year}`}>
          {rows.map((r) => <div key={r.metric.key} role="listitem" className={report.row}>
            <div className={report.rowLabel}>{r.metric.label}<small className={styles.phoneHide}>{r.metric.sub}</small></div>
            <div className={report.rowBar}><Strip values={r.values} own={r.own} med={r.median} log={r.metric.kind === "ratio"} /></div>
            <div className={report.rowValue}><span className={styles.own}>{formatMetric(r.metric, r.own)}</span>
              <small>mediana {formatMetric(r.metric, r.median)}{level && r.levelMedian !== null ? <span className={styles.phoneHide}> · {level}: {formatMetric(r.metric, r.levelMedian)}</span> : null}</small></div>
          </div>)}
        </div>
      </>}
  </section>;
}

/** „Skąd te liczby?”: sprawozdanie, wariant rachunku zysków i strat, zakres (podmiot), link do raportu. */
function SourceSection({ statement, year }: { statement: HospitalStatement; year: string }) {
  const last = statement.years.at(-1)!;
  return <section className={tabs.sec} aria-labelledby="s-zrodlo-rdf">
    <SectionHead id="s-zrodlo-rdf" question="Skąd te liczby?" context="Sprawozdanie finansowe" />
    <ul className={styles.sources}>
      <li>Roczne sprawozdania finansowe z Repozytorium Dokumentów Finansowych KRS (KRS {statement.krs}): lata {statement.years.join(", ")}.
        Jedno sprawozdanie daje dwa lata: rok sprawozdania i rok poprzedni (dane porównawcze).</li>
      <li>Rachunek zysków i strat w wariancie {statement.variant === "kalkulacyjny" ? "kalkulacyjnym (koszty według funkcji)" : "porównawczym (koszty według rodzaju)"}.</li>
      <li>Sprawozdanie dotyczy całego podmiotu (NIP). Gdy podmiot ma kilka placówek albo kart szpitala, każda karta pokazuje te same liczby.</li>
      {last !== year ? <li>Najnowsze sprawozdanie w danych: {last} r.</li> : null}
      <li>Wszystkie szpitale sieci: <Link href={DASHBOARD_HREFS.finance}>raport „Finanse szpitali”</Link>.</li>
    </ul>
  </section>;
}
