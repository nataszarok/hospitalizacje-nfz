"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { BoxSet } from "@/components/BoxSet";
import { ShareBars, ShareLegend } from "@/components/ShareBars";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { FinanceBarRows, percent, ratio, signedPercent } from "@/components/finance/FinanceCharts";
import { FinanceTreemap } from "@/components/finance/FinanceTreemap";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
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
import { loadFinanceReport } from "@/lib/staticData";
import type { Box } from "@/lib/tooltipPosition";
import { useElementWidth } from "@/lib/useElementWidth";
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
export function HospitalStatementTab({ data, statement, yearIndex, onYear }: { data: HospitalPageData; statement: HospitalStatement; yearIndex: number; onYear: (year: string) => void }) {
  const year = data.years[yearIndex];
  const now = statement.byYear[year];
  if (!now) return <NoStatement statement={statement} year={year} onYear={onYear} />;
  const prevYear = statement.years.filter((y) => y < year).at(-1) ?? null;
  const prev = prevYear ? statement.byYear[prevYear] : null;
  const shown = statement.years.filter((y) => y <= year).slice(-SHARE_YEARS);
  const props = { statement, year, now, prevYear, prev, shown };
  return <>
    <ResultSection {...props} />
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
      { key: "revenue", label: `Przychody ogółem ${year}`, value: <b>{now.revenue === null ? "—" : formatPln(now.revenue)}</b>, what: yoy(now.revenue, prev?.revenue ?? null) ?? "pierwszy rok w danych",
        sub: v.przychody_netto === null ? undefined : [`w tym ze sprzedaży: ${formatPln(v.przychody_netto)}`] },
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

/** Kwantyl posortowanej listy (interpolacja liniowa). */
function quantile(sorted: number[], q: number) {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * q, lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
}

/** Szpital na wykresie porównania: nazwa, poziom sieci, wartość miary. */
export interface ComparePoint { nip: string; name: string; level: string; value: number }

/**
 * Miary „na tle innych”: szpitale sieci (bez tego szpitala), mediana sieci i poziomu, wartość szpitala,
 * czy jest gorzej niż mediana i odsetek szpitali, od których szpital jest lepszy (`better`, 0–1).
 */
export function compareRows(hospitals: FinanceReport["hospitals"], nip: string, level: string | null, year: string, now: StatementYear) {
  const others = hospitals.filter((h) => h.nip !== nip && h.years[year]);
  return COMPARE_METRICS.map((metric) => {
    const points: ComparePoint[] = others.flatMap((h) => {
      const value = metric.get(h.years[year]);
      return value !== null && Number.isFinite(value) ? [{ nip: h.nip, name: h.name, level: h.level, value }] : [];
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

/** Wypukła góra rozkładu: histogram w `BINS` przedziałach, wygładzony jądrem [1, 4, 6, 4, 1]. Wartości poza zakresem idą do skrajnych przedziałów. */
export function ridgeDensity(values: number[], lo: number, hi: number, bins = 40): number[] {
  const counts = Array.from({ length: bins }, () => 0);
  for (const v of values) counts[Math.min(bins - 1, Math.max(0, Math.floor(((v - lo) / (hi - lo || 1)) * bins)))] += 1;
  const kernel = [1, 4, 6, 4, 1];
  return counts.map((_, i) => kernel.reduce((a, k, j) => a + k * (counts[i + j - 2] ?? 0), 0) / 16);
}

/** Okrągłe wartości podziałki w zakresie [lo, hi] (krok 1, 2 albo 5 × 10^n), około `count` kresek. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  const raw = (hi - lo) / count || 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((v) => v >= raw)!;
  const out: number[] = [];
  for (let k = Math.ceil(lo / step); k * step <= hi + 1e-12; k += 1) out.push(Number((k * step).toPrecision(12)));
  return out;
}

/** Podziałka płynności (skala logarytmiczna). */
const LOG_TICKS = [0.125, 0.25, 0.5, 1, 2, 4, 8];

/**
 * Góra jednej miary: rozkład szpitali sieci (pole), kreski szpitali pod górą (ciemniejsze — ten sam poziom sieci),
 * mediana (kreska przerywana z podpisem) i ten szpital (kolor sygnału, linia i podpis). Płynność w skali logarytmicznej.
 * Najechanie albo dotknięcie pokazuje najbliższy szpital w dymku.
 */
function Ridge({ row, level, label }: { row: ReturnType<typeof compareRows>[number]; level: string | null; label: string }) {
  const { metric, points, own, median: med } = row;
  const log = metric.kind === "ratio";
  const { ref, width } = useElementWidth();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ point: ComparePoint; anchor: Box } | null>(null);
  const w = width || 600, h = 100, pad = 10, top = 34, base = 74;
  const t = (v: number) => log ? Math.log2(Math.max(v, 1 / 64)) : v;
  const sorted = points.map((p) => t(p.value)).sort((a, b) => a - b);
  const ends = [quantile(sorted, 0.02), quantile(sorted, 0.98), ...(own === null ? [] : [t(own)]), ...(med === null ? [] : [t(med)])];
  const span = Math.max(...ends) - Math.min(...ends) || 1;
  const lo = Math.min(...ends) - span * 0.04, hi = Math.max(...ends) + span * 0.04;
  const x = (v: number) => pad + ((Math.min(hi, Math.max(lo, t(v))) - lo) / (hi - lo)) * (w - 2 * pad);
  const density = ridgeDensity(sorted, lo, hi);
  const peak = Math.max(...density, 1e-9);
  const step = (w - 2 * pad) / density.length;
  const area = `M${pad},${base} ${density.map((d, i) => `L${(pad + step * (i + 0.5)).toFixed(1)},${(base - (d / peak) * (base - top)).toFixed(1)}`).join(" ")} L${w - pad},${base} Z`;
  const heightAt = (v: number) => {
    const i = Math.min(density.length - 1, Math.max(0, Math.floor(((t(v) - lo) / (hi - lo)) * density.length)));
    return base - (density[i] / peak) * (base - top);
  };
  const ticks = log ? LOG_TICKS.filter((v) => t(v) >= lo && t(v) <= hi) : niceTicks(lo, hi, w < 420 ? 3 : 5);
  const pick = (clientX: number, svg: SVGSVGElement) => {
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / w || 1;
    const target = lo + (((clientX - rect.left) / scale - pad) / (w - 2 * pad)) * (hi - lo);
    let best: ComparePoint | null = null;
    for (const p of points) if (!best || Math.abs(t(p.value) - target) < Math.abs(t(best.value) - target)) best = p;
    if (!best) return;
    setHover({ point: best, anchor: { left: rect.left + x(best.value) * scale - 3, top: rect.top + base - 12, width: 6, height: 14 } });
  };
  const ownX = own === null ? null : x(own), medX = med === null ? null : x(med);
  // Podpisy nad górą w dwóch liniach (szpital wyżej, mediana niżej), więc się nie nakładają.
  // Podpis stoi na prawo od kreski, a gdy się tam nie mieści — na lewo (szerokość szacowana z liczby znaków).
  const ownText = own === null ? "" : `ten szpital ${formatMetric(metric, own)}`;
  const medText = med === null ? "" : `mediana ${formatMetric(metric, med)}`;
  const leftOf = (at: number, text: string) => at + 6 + text.length * 6.4 > w;
  const ownLeft = ownX !== null && leftOf(ownX, ownText);
  // Mediana tuż na lewo od szpitala: podpis mediany na lewo, żeby nie przecinał linii szpitala (gdy się tam mieści).
  const medWidth = medText.length * 6.4 + 6;
  const medianLeft = medX !== null && (leftOf(medX, medText) || (ownX !== null && ownX > medX && ownX - medX < medWidth && medX - medWidth > 0));
  return <div ref={wrapRef} className={styles.ridgeWrap}>
    <div ref={ref}>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={styles.ridge} role="img" aria-label={label}
        onMouseMove={(event) => pick(event.clientX, event.currentTarget)} onClick={(event) => pick(event.clientX, event.currentTarget)} onMouseLeave={() => setHover(null)}>
        <path d={area} className={styles.ridgeArea} />
        <line x1={pad} x2={w - pad} y1={base} y2={base} className={styles.ridgeBase} />
        {points.map((p) => <line key={p.nip} x1={x(p.value)} x2={x(p.value)} y1={base + 3} y2={base + 11}
          className={`${styles.rug} ${level && p.level === level ? styles.rugLevel : ""} ${hover?.point.nip === p.nip ? styles.rugOn : ""}`} />)}
        {ticks.map((v) => <text key={v} x={x(v)} y={h - 2} className={styles.ridgeTick}>{metric.kind === "percent" ? percent(v) : formatMetric(metric, v)}</text>)}
        {medX !== null ? <>
          <line x1={medX} x2={medX} y1={18} y2={base} className={styles.ridgeMedian} />
          <text x={medX + (medianLeft ? -4 : 4)} y={28} className={styles.ridgeLabel} textAnchor={medianLeft ? "end" : "start"}>{medText}</text>
        </> : null}
        {ownX !== null ? <>
          <line x1={ownX} x2={ownX} y1={2} y2={base + 11} className={styles.ridgeOwn} />
          <circle cx={ownX} cy={heightAt(own!)} r={5} className={styles.ridgeOwnDot} />
          <text x={ownX + (ownLeft ? -6 : 6)} y={12} className={styles.ridgeOwnLabel} textAnchor={ownLeft ? "end" : "start"}>{ownText}</text>
        </> : null}
      </svg>
    </div>
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef} kind="bar" onClose={() => setHover(null)}>
      <TooltipHead title={hover.point.name} context={hover.point.level ? `Sieć PSZ: ${hover.point.level}` : undefined} />
      <TooltipLines lines={[<>{metric.label}: <b>{formatMetric(metric, hover.point.value)}</b></>]} />
    </ChartTooltip> : null}
  </div>;
}

/** „Jak wypada na tle innych szpitali?”: góry rozkładów miar w sieci PSZ (dane raportu `/finanse`, pobiera przeglądarka). */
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
        ["Góra", "— ile szpitali sieci PSZ ma daną wartość: im wyżej, tym więcej szpitali."],
        ["Kreski pod górą", `— pojedyncze szpitale${level ? `; ciemniejsze: ten sam poziom sieci (${level})` : ""}. Najedź albo dotknij, żeby zobaczyć szpital.`],
        ["Linia przerywana", "— mediana sieci PSZ. Pomarańczowa linia: ten szpital."],
        "Zakres od 2. do 98. percentyla: szpitale skrajne stoją na końcach. Płynność w skali logarytmicznej.",
        ...COMPARE_METRICS.map((m) => [m.label, `— ${m.sub}.`] as [string, string]),
      ]} />
    {failed ? <p className={base.note}>Nie udało się pobrać danych innych szpitali. Odśwież stronę.</p>
      : !data ? <Skeleton height={420} />
      : !count ? <p className={base.note}>Brak sprawozdań innych szpitali za {year} r.</p>
      : <>
        <p className={base.lead}>Na tle {count.toLocaleString("pl-PL")} {plural(count, "szpitala", "szpitali", "szpitali")} sieci PSZ: gorzej niż mediana w <b>{worse} z {known}</b> {plural(known, "miary", "miar", "miar")}.</p>
        <ol className={styles.ridges} aria-label={`Miary szpitala na tle sieci PSZ, ${year}`}>
          {rows.map((r) => <li key={r.metric.key}>
            <div className={styles.ridgeHead}>
              <span className={styles.ridgeName}>{r.metric.label}<small className={styles.phoneHide}>{r.metric.sub}</small></span>
              <span className={styles.ridgeValue}>
                <b className={styles.own}>{formatMetric(r.metric, r.own)}</b>
                <small>{r.better === null ? "" : `lepiej niż ${percent(r.better)} szpitali`}{level && r.levelMedian !== null ? <span className={styles.phoneHide}> · mediana {level}: {formatMetric(r.metric, r.levelMedian)}</span> : null}</small>
              </span>
            </div>
            <Ridge row={r} level={level} label={`${r.metric.label}: ten szpital ${formatMetric(r.metric, r.own)}, mediana sieci ${formatMetric(r.metric, r.median)}`} />
          </li>)}
        </ol>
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
