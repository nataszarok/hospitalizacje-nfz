"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BoxSet } from "@/components/BoxSet";
import { ShareBars, ShareLegend } from "@/components/ShareBars";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { FinanceBarRows, percent, ratio, signedPercent } from "@/components/finance/FinanceCharts";
import { FinanceRidge } from "@/components/finance/FinanceRidge";
import { FinanceTreemap } from "@/components/finance/FinanceTreemap";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
import { FinanceYearBars } from "@/components/finance/FinanceYearBars";
import { Skeleton } from "@/components/portal/Skeleton";
import { CHART_COLORS } from "@/lib/chartPalette";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { median, ratioOrNull, waterfallSteps, type FinanceReport } from "@/lib/financeReport";
import { formatPln } from "@/lib/formatters";
import type { HospitalPageData } from "@/lib/hospitalPage";
import {
  COMPARE_METRICS, COST_ITEMS, DEBT_ITEMS, itemChanges, type HospitalStatement, type StatementPart, type StatementYear,
} from "@/lib/hospitalStatement";
import { plural } from "@/lib/jgpDescription";
import { hospitalHref } from "@/lib/portalLinks";
import { loadFinanceReport } from "@/lib/staticData";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import card from "./HospitalCard.module.css";
import fin from "./HospitalFinance.module.css";
import styles from "./HospitalStatement.module.css";

/** Kolory części słupka 100%: od najciemniejszej (największa pozycja) do szarej (reszta). */
const PART_CLASSES = [card.part0, card.part1, card.part2, card.part3, card.part4, card.partOther];
/** Kolory prostokątów kosztów (kolejność `COST_ITEMS`): od granatu do najjaśniejszego błękitu. */
const TREEMAP_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataMuted, CHART_COLORS.dataFaint];
/** Najwyżej tyle lat w słupkach struktury (rok zakładki i wcześniejsze). */
const SHARE_YEARS = 3;

const signedPln = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatPln(Math.abs(value))}`;
const changeWord = (delta: number) => delta > 0 ? "wzrosły" : delta < 0 ? "spadły" : "nie zmieniły się";
const yoy = (now: number | null, prev: number | null) => now !== null && prev ? `${signedPercent((now - prev) / Math.abs(prev))} r/r` : undefined;

/**
 * Zakładka „Finanse” karty szpitala: sprawozdanie finansowe podmiotu (NIP) z KRS — wynik, koszty, zobowiązania,
 * porównanie z siecią PSZ i źródło. Rok = rok karty; rok bez sprawozdania pokazuje tylko informację o braku danych
 * i przyciski lat ze sprawozdaniem. Wzór: makieta `docs/karta-szpitala-finanse-rdf.html`.
 */
export function HospitalStatementTab({ data, statement, yearIndex, onYear }: {
  data: HospitalPageData; statement: HospitalStatement; yearIndex: number; onYear: (year: string) => void;
}) {
  const year = data.years[yearIndex];
  const now = statement.byYear[year];
  if (!now) return <NoStatement statement={statement} year={year} onYear={onYear} />;
  const prevYear = statement.years.filter((y) => y < year).at(-1) ?? null;
  const prev = prevYear ? statement.byYear[prevYear] : null;
  const shown = statement.years.filter((y) => y <= year).slice(-SHARE_YEARS);
  const props = { statement, year, now, prevYear, prev, shown };
  return <>
    <ResultSection {...props} onYear={onYear} />
    <CostSection {...props} />
    <DebtSection {...props} />
    <CompareSection nip={data.nip} level={data.pszLevel} year={year} now={now} />
    <SourceSection statement={statement} year={year} />
  </>;
}

/** Rok karty bez sprawozdania: informacja o braku danych i lata, za które sprawozdanie jest. */
function NoStatement({ statement, year, onYear }: { statement: HospitalStatement; year: string; onYear: (year: string) => void }) {
  return <section className={tabs.sec} aria-labelledby="s-brak-rdf">
    <SectionHead id="s-brak-rdf" question="Brak danych o finansach" context={`${year} r.`} keepContext />
    <p className={base.lead}>
      Nie mamy sprawozdania finansowego szpitala za {year} r. Sprawozdania z KRS są za {statement.years.length > 1 ? "lata" : "rok"} <b>{statement.years.join(", ")}</b>.
    </p>
    <div className={`${base.segmented} ${styles.yearButtons}`} role="group" aria-label="Lata ze sprawozdaniem">
      {statement.years.map((y) => <button key={y} type="button" aria-pressed={false} onClick={() => onYear(y)}>Pokaż {y}</button>)}
    </div>
  </section>;
}

type SectionProps = { statement: HospitalStatement; year: string; now: StatementYear; prevYear: string | null; prev: StatementYear | null; shown: string[] };

/** „Czy szpital pokrywa koszty?”: w jednym rzędzie przychody i koszty w latach (słupki) i wodospad od wyniku ze sprzedaży do wyniku netto. */
function ResultSection({ statement, year, now, shown, onYear }: SectionProps & { onYear: (year: string) => void }) {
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
  // Ostatnie lata sprawozdań; gdy rok karty jest starszy — lata do roku karty.
  const latest = statement.years.slice(-SHARE_YEARS);
  const bars = (latest.includes(year) ? latest : shown).map((y) => {
    const row = statement.byYear[y];
    const salesRevenue = row.all.przychody_netto ?? 0, operating = row.all.koszty_operacyjne ?? 0;
    return {
      key: y, sales: salesRevenue, otherRevenue: (row.revenue ?? salesRevenue) - salesRevenue,
      operatingCosts: operating, otherCosts: (row.costs ?? operating) - operating, net: row.all.wynik_netto, margin: row.margin,
    };
  });
  return <section className={tabs.sec} aria-labelledby="s-wynik-rdf">
    <SectionHead id="s-wynik-rdf" question="Czy szpital pokrywa koszty?" context={`Rachunek zysków i strat, ${year}`}
      helpLabel="Skąd są przychody i koszty" help={[
        ["Przychody", "— przychody ze sprzedaży (głównie umowy z NFZ; ciemniej) oraz pozostałe przychody operacyjne (np. dotacje, odpisy dotacji na majątek) i finansowe (jaśniej)."],
        ["Koszty", "— koszty działalności operacyjnej (ciemniej) oraz pozostałe koszty operacyjne i finansowe (jaśniej)."],
        ["Nad słupkami", "— wynik netto i marża netto (wynik netto / przychody). Rok karty w pełnych kolorach; kliknij inny rok, żeby go wybrać."],
        ["Skąd wynik netto?", "— od wyniku ze sprzedaży do wyniku netto. Pasek w prawo dodaje, w lewo odejmuje. Ostatni krok to podatek i inne pozycje."],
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
    <div className={styles.resultPair}>
      <div>
        <h3 className={base.chartTitle}>Przychody i koszty</h3>
        <FinanceYearBars rows={bars} selected={year} onPick={onYear} format={formatPln} label={`Przychody i koszty w latach ${bars.map((b) => b.key).join(", ")}`} />
      </div>
      {net !== null && parts.length ? <div>
        <h3 className={base.chartTitle}>Skąd wynik netto?</h3>
        <FinanceWaterfall label={`Od wyniku ze sprzedaży do wyniku netto, ${year}`} format={formatPln} total={net} totalLabel={`Wynik netto ${year}`} totalVerb="Wynik netto"
          steps={waterfallSteps(parts, net, "Podatek dochodowy i inne")} restNote="Podatek dochodowy i inne obowiązkowe obciążenia wyniku." />
      </div> : null}
    </div>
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
function CostSection({ year, now, prevYear, prev }: SectionProps) {
  const staff = now.staff, costs = now.all.koszty_operacyjne;
  const total = (y: StatementYear) => y.all.koszty_operacyjne;
  return <section className={tabs.sec} aria-labelledby="s-koszty-rdf">
    <SectionHead id="s-koszty-rdf" question="Na co szpital wydaje pieniądze?" context={`Koszty operacyjne według rodzaju, ${year}`}
      helpLabel="Jak czytać koszty" help={[
        ["Prostokąt", "— rodzaj kosztów; pole to kwota w kosztach działalności operacyjnej."],
        ["Usługi obce", "— zwykle tu są kontrakty lekarzy i pielęgniarek. Część szpitali księguje je w wynagrodzeniach."],
        ["Wodospad", `— o ile każdy rodzaj kosztów urósł od ${prevYear ?? "roku poprzedniego"} r.; ostatni wiersz to przyrost razem.`],
      ]} />
    {staff === null || costs === null ? <p className={base.lead}>
      Brak podziału kosztów. Szpital ma rachunek zysków i strat w wariancie kalkulacyjnym: koszty według funkcji, bez wynagrodzeń.
      Koszty operacyjne razem: <b>{costs === null ? "—" : formatPln(costs)}</b>.
    </p> : <>
      <p className={base.lead}>
        Wynagrodzenia i składki to <b>{percent(ratioOrNull(staff, costs))}</b> kosztów. Razem z usługami obcymi (w tym kontrakty): <b>{percent(now.staffShare)}</b>.
        {now.estimated ? " Podział wynagrodzeń i składek to szacunek: nota podaje je jedną kwotą." : ""}
      </p>
      <div className={styles.chartPad}>
        <FinanceTreemap label={`Struktura kosztów operacyjnych, ${year}`} format={formatPln}
          items={COST_ITEMS.map((item, i) => ({ key: item.key, label: item.label, value: Math.max(0, item.get(now) ?? 0), color: TREEMAP_COLORS[i], dark: i < 2 }))} />
      </div>
      {prev && prev.staff !== null ? <CostGrowth now={now} prev={prev} year={year} prevYear={prevYear!} total={total} /> : null}
    </>}
  </section>;
}

/** „Które koszty rosły najbardziej?”: wodospad przyrostu kosztów według rodzaju (jak w raporcie `/finanse`), od największego. */
function CostGrowth({ now, prev, year, prevYear, total }: { now: StatementYear; prev: StatementYear; year: string; prevYear: string; total: (y: StatementYear) => number | null }) {
  const { rows } = itemChanges(COST_ITEMS, now, prev);
  const parts = rows.filter((r) => r.delta !== null).map((r) => ({ key: r.key, label: r.label, delta: r.delta! })).sort((a, b) => b.delta - a.delta);
  const delta = (total(now) ?? 0) - (total(prev) ?? 0);
  return <>
    <h3 className={base.chartTitle}>Które koszty rosły najbardziej od {prevYear} r.?</h3>
    <ChangeLead what="koszty operacyjne" items={COST_ITEMS} now={now} prev={prev} prevYear={prevYear} total={total} />
    <FinanceWaterfall label={`Przyrost kosztów według rodzaju, ${prevYear}–${year}`} format={formatPln} total={delta} totalLabel={`Koszty operacyjne razem, ${prevYear}→${year}`}
        steps={waterfallSteps(parts, delta)}
        details={Object.fromEntries(rows.filter((r) => r.prev !== null && r.now !== null).map((r) => [r.key, { before: r.prev!, now: r.now!, change: r.prev ? r.delta! / Math.abs(r.prev) : null }]))} />
  </>;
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

/** Szpital na wykresie porównania: nazwa, poziom sieci, wartość miary, link do karty (gdy jest). */
export interface ComparePoint { nip: string; name: string; level: string; value: number; href: string | null }

/**
 * Miary „na tle innych”: szpitale sieci (bez tego szpitala), mediana sieci i poziomu, wartość szpitala,
 * czy jest gorzej niż mediana i odsetek szpitali, od których szpital jest lepszy (`better`, 0–1).
 */
export function compareRows(hospitals: FinanceReport["hospitals"], nip: string, level: string | null, year: string, now: StatementYear) {
  const others = hospitals.filter((h) => h.nip !== nip && h.years[year]);
  return COMPARE_METRICS.map((metric) => {
    const points: ComparePoint[] = others.flatMap((h) => {
      const value = metric.get(h.years[year]);
      return value !== null && Number.isFinite(value) ? [{ nip: h.nip, name: h.name, level: h.level, value, href: h.regions[0] ? hospitalHref(h.regions[0], h.nip) : null }] : [];
    });
    const values = points.map((p) => p.value);
    const own = metric.get(now);
    const med = median(values);
    const levelMedian = level ? median(points.filter((p) => p.level === level).map((p) => p.value)) : null;
    const worse = own === null || med === null ? null : metric.higherIsWorse ? own > med : own < med;
    const better = own === null || !values.length ? null : values.filter((v) => metric.higherIsWorse ? v > own : v < own).length / values.length;
    return { metric, points, values, own, median: med, levelMedian, worse, better };
  });
}

/** Pary miar „na tle innych”: przycisk z nazwą pary pokazuje obie góry naraz. */
export const COMPARE_PAIRS: { key: string; label: string; metrics: [Metric["key"], Metric["key"]] }[] = [
  { key: "wynik", label: "Wynik i kadra", metrics: ["margin", "staffShare"] },
  { key: "plynnosc", label: "Płynność", metrics: ["liquidity", "quickLiquidity"] },
  { key: "zadluzenie", label: "Zadłużenie", metrics: ["debtToRevenue", "supplierDays"] },
];

/**
 * „Jak wypada na tle innych szpitali?”: góry rozkładów miar w sieci PSZ (dane raportu `/finanse`, pobiera przeglądarka).
 * Przyciski nad wykresami wybierają parę miar (`COMPARE_PAIRS`); widać dwie góry naraz.
 */
function CompareSection({ nip, level, year, now }: { nip: string; level: string | null; year: string; now: StatementYear }) {
  const [data, setData] = useState<FinanceReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [pairKey, setPairKey] = useState(COMPARE_PAIRS[0].key);
  useEffect(() => {
    let cancelled = false;
    loadFinanceReport().then((loaded) => { if (!cancelled) setData(loaded); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const rows = data ? compareRows(data.hospitals, nip, level, year, now) : [];
  const count = rows[0]?.values.length ?? 0;
  const worse = rows.filter((r) => r.worse === true).length, known = rows.filter((r) => r.worse !== null).length;
  const pair = COMPARE_PAIRS.find((p) => p.key === pairKey) ?? COMPARE_PAIRS[0];
  const shown = pair.metrics.flatMap((key) => rows.filter((row) => row.metric.key === key));
  return <section className={tabs.sec} aria-labelledby="s-tlo-rdf">
    <SectionHead id="s-tlo-rdf" question="Jak wypada na tle innych szpitali?" context={`Sieć PSZ, ${year}`}
      helpLabel="Jak czytać porównanie" help={[
        ["Góra", "— ile szpitali sieci PSZ ma daną wartość: im wyżej, tym więcej szpitali. Ciemniejszy pas: środkowa połowa szpitali (od 1. do 3. kwartyla)."],
        ["Kropki pod górą", `— pojedyncze szpitale${level ? `; ciemniejsze: ten sam poziom sieci (${level})` : ""}. Najedź, żeby zobaczyć szpital; kliknij albo dotknij, żeby przejść do jego karty.`],
        ["Linia kropkowana", "— mediana sieci PSZ. Pomarańczowa linia i większa kropka: ten szpital."],
        "Przyciski nad wykresami wybierają parę miar. Zakres od 2. do 98. percentyla: szpitale skrajne stoją na końcach. Płynność w skali logarytmicznej.",
        ...COMPARE_METRICS.map((m) => [m.label, `— ${m.sub}.`] as [string, string]),
      ]} />
    {failed ? <p className={base.note}>Nie udało się pobrać danych innych szpitali. Odśwież stronę.</p>
      : !data ? <Skeleton height={420} />
      : !count ? <p className={base.note}>Brak sprawozdań innych szpitali za {year} r.</p>
      : <>
        <p className={base.lead}>Na tle {count.toLocaleString("pl-PL")} {plural(count, "szpitala", "szpitali", "szpitali")} sieci PSZ: gorzej niż mediana w <b>{worse} z {known}</b> {plural(known, "miary", "miar", "miar")}.</p>
        <div className={`${base.segmented} ${styles.metricButtons}`} role="group" aria-label="Miary">
          {COMPARE_PAIRS.map((p) => <button key={p.key} type="button" aria-pressed={p.key === pair.key} onClick={() => setPairKey(p.key)}
            title={p.metrics.map((key) => COMPARE_METRICS.find((m) => m.key === key)!.label).join(" i ")}>{p.label}</button>)}
        </div>
        <div className={styles.ridgePair}>
          {shown.map((r) => <div key={r.metric.key} className={styles.ridge}>
            <div className={styles.ridgeHead}>
              <span className={styles.ridgeName}>{r.metric.label}<small className={styles.phoneHide}>{r.metric.sub}</small></span>
              <span className={styles.ridgeValue}>
                <b className={styles.own}>{formatMetric(r.metric, r.own)}</b>
                <small>{r.better === null ? "" : `lepiej niż ${percent(r.better)} szpitali`}{level && r.levelMedian !== null ? <span className={styles.phoneHide}> · mediana {level}: {formatMetric(r.metric, r.levelMedian)}</span> : null}</small>
              </span>
            </div>
            <FinanceRidge size="medium" label={`${r.metric.label}: ten szpital ${formatMetric(r.metric, r.own)}, mediana sieci ${formatMetric(r.metric, r.median)}`}
              valueLabel={r.metric.label} format={(v) => formatMetric(r.metric, v)} tickFormat={r.metric.kind === "percent" ? (v) => percent(v) : undefined}
              log={r.metric.kind === "ratio"} median={r.median} own={r.own === null ? null : { value: r.own, label: "ten szpital" }}
              points={r.points.map((p) => ({ key: p.nip, name: p.name, value: p.value, context: p.level ? `Sieć PSZ: ${p.level}` : undefined, strong: !!level && p.level === level, href: p.href }))} />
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
