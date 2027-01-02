"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { BoxSet } from "@/components/BoxSet";
import { TooltipSection } from "@/components/ChartTooltip";
import { CompactPhone, useCompactPhone } from "@/components/CompactPhone";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { percent, ratio, changePercent, signedPercent } from "@/components/finance/FinanceCharts";
import { MoreButton, moreButtonClass } from "@/components/MoreButton";
import { FinanceRidge } from "@/components/finance/FinanceRidge";
import { FinanceTreemap } from "@/components/finance/FinanceTreemap";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
import { StaffBaseSwitch } from "@/components/finance/FinanceShared";
import { FinanceStackBars } from "@/components/finance/FinanceStackBars";
import { FinanceYearRows } from "@/components/finance/FinanceYearRows";
import { FinanceYearLines, YearLines } from "@/components/finance/FinanceYearLines";
import { InfoTip } from "@/components/InfoTip";
import { Dialog } from "@/components/portal/Dialog";
import { Skeleton } from "@/components/portal/Skeleton";
import { CHART_COLORS } from "@/lib/chartPalette";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import {
  COST_SHARE_DEFAULT_BASE, median, ratioOrNull, STAFF_BASES, STAFF_MEASURES, staffShareOf, waterfallSteps, type FinanceReport, type StaffMeasure,
} from "@/lib/financeReport";
import { formatPln, formatYearRange } from "@/lib/formatters";
import type { HospitalPageData } from "@/lib/hospitalPage";
import {
  COMPARE_METRICS, COST_ITEMS, DEBT_ITEMS, itemChanges, type HospitalStatement, type StatementPart, type StatementYear,
} from "@/lib/hospitalStatement";
import { plural } from "@/lib/jgpDescription";
import { hospitalHref } from "@/lib/portalLinks";
import { loadFinanceReport } from "@/lib/staticData";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import fin from "./HospitalFinance.module.css";
import styles from "./HospitalStatement.module.css";

/** Kolory prostokątów kosztów (kolejność `COST_ITEMS`): od granatu do najjaśniejszego błękitu. */
const TREEMAP_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataMuted, CHART_COLORS.dataFaint];

/** Zwarty układ telefonu: krótkie nazwy rodzajów kosztów na liście pod mapą i w wodospadzie przyrostu. */
const COST_SHORT: Record<string, string> = { ubezpieczenia: "Składki i świadczenia", uslugi_obce: "Usługi obce (kontrakty)", materialy: "Materiały, energia, leki", pozostale: "Podatki, pozostałe" };
const GROWTH_SHORT: Record<string, string> = { ubezpieczenia: "Składki", uslugi_obce: "Usługi obce", materialy: "Materiały, energia", pozostale: "Podatki, pozostałe", rest: "Inne zmiany" };
/** Zwarty układ telefonu: krótkie nazwy kroków od wyniku z leczenia do wyniku netto. */
const RESULT_SHORT: Record<string, string> = { leczenie: "Leczenie i inne usługi", pozostale_przychody: "Pozost. przychody (dotacje)", pozostale_koszty: "Pozost. koszty", koszty_finansowe: "Koszty finansowe (odsetki)", rest: "Podatek i inne" };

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
  if (!now) return <CompactPhone><NoStatement statement={statement} year={year} onYear={onYear} /></CompactPhone>;
  const prevYear = statement.years.filter((y) => y < year).at(-1) ?? null;
  const prev = prevYear ? statement.byYear[prevYear] : null;
  const props = { statement, year, now, prevYear, prev };
  return <CompactPhone>
    <ResultSection {...props} onYear={onYear} />
    <CostSection {...props} />
    <DebtSection {...props} onYear={onYear} />
    <CompareSection nip={data.nip} level={data.pszLevel} year={year} now={now} />
    <SourceSection statement={statement} year={year} />
  </CompactPhone>;
}

/** Rok karty bez sprawozdania: informacja o braku danych i lata, za które sprawozdanie jest. */
function NoStatement({ statement, year, onYear }: { statement: HospitalStatement; year: string; onYear: (year: string) => void }) {
  return <section className={tabs.sec} aria-labelledby="s-brak-rdf">
    <SectionHead id="s-brak-rdf" question="Brak danych o finansach" context={`${year} r.`} keepContext />
    <p className={base.lead}>
      Nie mamy sprawozdania finansowego szpitala za {year} r. Sprawozdania z KRS są za {statement.years.length > 1 ? "lata" : "rok"} <b>{statement.years.join(", ")}</b>.
    </p>
    <div className={`${base.segmented} ${styles.yearButtons}`} role="group" aria-label="Pokaż rok ze sprawozdaniem">
      {/* Sam rok na przycisku: cztery lata mieszczą się w jednym rzędzie na telefonie (DESIGN.md 7.1b). */}
      {statement.years.map((y) => <button key={y} type="button" aria-pressed={false} aria-label={`Pokaż ${y}`} onClick={() => onYear(y)}>{y}</button>)}
    </div>
  </section>;
}

type SectionProps = { statement: HospitalStatement; year: string; now: StatementYear; prevYear: string | null; prev: StatementYear | null };

/**
 * „Czy szpital pokrywa koszty?”: w jednym rzędzie przychody i koszty ogółem we wszystkich latach sprawozdań (linie, 65%)
 * i podsumowanie roku karty — wodospad od wyniku z leczenia do wyniku netto (35%).
 * W sprawozdaniu to „wynik ze sprzedaży”; w UI piszemy „z leczenia i usług”, bo szpital niczego nie sprzedaje.
 */
function ResultSection({ statement, year, now, onYear }: SectionProps & { onYear: (year: string) => void }) {
  const v = now.all;
  const net = v.wynik_netto;
  const care = v.wynik_sprzedazy ?? (v.przychody_netto !== null && v.koszty_operacyjne !== null ? v.przychody_netto - v.koszty_operacyjne : null);
  const parts = [
    { key: "leczenie", label: "Wynik z leczenia i innych usług", delta: care ?? 0 },
    { key: "pozostale_przychody", label: "Pozostałe przychody operacyjne (np. dotacje)", delta: v.pozostale_przychody_operacyjne ?? 0 },
    { key: "pozostale_koszty", label: "Pozostałe koszty operacyjne", delta: -(v.pozostale_koszty_operacyjne ?? 0) },
    { key: "przychody_finansowe", label: "Przychody finansowe", delta: v.przychody_finansowe ?? 0 },
    { key: "koszty_finansowe", label: "Koszty finansowe (w tym odsetki)", delta: -(v.koszty_finansowe ?? 0) },
  ].filter((p) => p.delta !== 0);
  // Cała historia sprawozdań: przychody ogółem i koszty ogółem (z pozostałymi operacyjnymi i finansowymi).
  const lines = statement.years.map((y) => {
    const row = statement.byYear[y];
    return { key: y, revenue: row.revenue, costs: row.costs, net: row.all.wynik_netto, margin: row.margin };
  });
  return <section className={tabs.sec} aria-labelledby="s-wynik-rdf">
    <SectionHead id="s-wynik-rdf" question="Czy szpital pokrywa koszty?" context={`Rachunek zysków i strat, ${year}`}
      helpLabel="Skąd są przychody i koszty" help={[
        ["Przychody ogółem", "— przychody z leczenia (głównie umowy z NFZ) oraz pozostałe przychody operacyjne (np. dotacje, odpisy dotacji na majątek) i finansowe."],
        ["Koszty ogółem", "— koszty działalności operacyjnej oraz pozostałe koszty operacyjne i finansowe."],
        ["Nad punktami", "— wynik netto i marża netto (wynik netto / przychody). Rok karty ma jaśniejsze tło; inny rok wybierzesz pod wykresem. Oś kwot nie zaczyna się od zera, żeby była widoczna różnica przychodów i kosztów."],
        ["Skąd wynik netto?", "— od wyniku z leczenia i innych usług do wyniku netto. Niebieski pasek dodaje, pomarańczowy odejmuje. Ostatni krok to podatek i inne pozycje."],
        "Sprawozdanie dotyczy całego podmiotu (NIP): także poradni, ZOL i innych jednostek.",
      ]} />
    {net !== null && now.revenue ? <p className={base.lead}>
      {net < 0
        ? <>Nie. Koszty przekroczyły przychody. Strata netto w {year} r.: <b>{formatPln(-net)}</b>, czyli {percent(-net / now.revenue, 1)} przychodów.</>
        : <>Tak. Zysk netto w {year} r.: <b>{formatPln(net)}</b>, czyli {percent(net / now.revenue, 1)} przychodów.</>}
      {care !== null && net !== null && Math.sign(care) !== Math.sign(net)
        ? <> {care < 0 ? `Na samym leczeniu i usługach szpital traci ${formatPln(-care)}. Wynik poprawiają pozostałe przychody operacyjne.` : `Leczenie i usługi dają ${formatPln(care)} zysku. Wynik obniżają pozostałe koszty.`}</>
        : null}
    </p> : null}
    <div className={styles.resultPair}>
      <div>
        <h3 className={base.chartTitle}>Przychody i koszty</h3>
        <FinanceYearLines rows={lines} selected={year} onPick={onYear} format={formatPln} label={`Przychody i koszty w latach ${lines[0]?.key}–${lines.at(-1)?.key}`} />
      </div>
      {net !== null && parts.length ? <div>
        <h3 className={base.chartTitle}>Skąd wynik netto?</h3>
        <FinanceWaterfall label={`Od wyniku z leczenia do wyniku netto, ${year}`} format={formatPln} total={net} totalLabel={`Wynik netto ${year}`} totalVerb="Przychody minus koszty" tone="result" shortLabels={RESULT_SHORT}
          steps={waterfallSteps(parts, net, "Podatek dochodowy i inne")} restNote="Podatek dochodowy i inne obowiązkowe obciążenia wyniku." />
      </div> : null}
    </div>
  </section>;
}

/** Zdanie o zmianie sumy i największej zmianie pozycji. */
function ChangeLead({ short = false, what, items, now, prev, prevYear, total }: { /** Bez zdania o największej zmianie (pokazuje ją pierwszy wiersz wykresu obok). */ short?: boolean; what: string; items: StatementPart[]; now: StatementYear; prev: StatementYear | null; prevYear: string | null; total: (y: StatementYear) => number | null }) {
  const a = total(now), b = prev ? total(prev) : null;
  if (a === null || b === null || !prevYear) return null;
  const { biggest } = itemChanges(items, now, prev);
  return <p className={base.lead}>
    Od {prevYear} r. {what} {changeWord(a - b)} o <b>{formatPln(Math.abs(a - b))}</b> ({changePercent(b ? (a - b) / Math.abs(b) : null)}).
    {biggest?.delta && !short ? <> Najbardziej zmieniła się pozycja „{biggest.label.toLocaleLowerCase("pl-PL")}”: <b>{signedPln(biggest.delta)}</b>.</> : null}
  </p>;
}

/**
 * „Na co szpital wydaje pieniądze?”: struktura kosztów według rodzaju i zmiana pozycji. Udział pozycji domyślnie od
 * przychodów (`COST_SHARE_DEFAULT_BASE`, jak raport `/finanse`); przełącznik w nagłówku sekcji liczy go od kosztów operacyjnych.
 */
function CostSection({ year, now, prevYear, prev }: SectionProps) {
  const [baseIndex, setBase] = useState(COST_SHARE_DEFAULT_BASE);
  const by = STAFF_BASES[baseIndex];
  const staff = now.staff, costs = now.all.koszty_operacyjne;
  const total = (y: StatementYear) => y.all.koszty_operacyjne;
  const share = (measure: StaffMeasure) => staffShareOf(measure, by)(now);
  const revenueBase = by.key === "przychody";
  const revenue = now.revenue;
  const split = staff !== null && costs !== null;
  return <section className={tabs.sec} aria-labelledby="s-koszty-rdf">
    <SectionHead id="s-koszty-rdf" question="Na co szpital wydaje pieniądze?" context={`Koszty operacyjne według rodzaju, ${year}`}
      tools={split ? <StaffBaseSwitch value={baseIndex} onChange={setBase} /> : undefined}
      helpLabel="Jak czytać koszty" help={[
        ["Prostokąt", "— rodzaj kosztów; pole to kwota w kosztach działalności operacyjnej."],
        ["Udział", `— ${by.in}. Przełącznik przy tytule zmienia podstawę: przychody (z leczenia, pozostałe operacyjne i finansowe) albo koszty operacyjne. Od przychodów pola nie sumują się do 100%.`],
        ["Usługi obce", "— zwykle tu są kontrakty lekarzy i pielęgniarek. Część szpitali księguje je w wynagrodzeniach."],
        ["Wodospad", `— o ile każdy rodzaj kosztów urósł od ${prevYear ?? "roku poprzedniego"} r.; ostatni wiersz to przyrost razem.`],
      ]} />
    {!split ? <p className={base.lead}>
      Brak podziału kosztów. Szpital ma rachunek zysków i strat w wariancie kalkulacyjnym: koszty według funkcji, bez wynagrodzeń.
      Koszty operacyjne razem: <b>{costs === null ? "—" : formatPln(costs)}</b>.
    </p> : <>
      <p className={base.lead}>
        W {year} r. wynagrodzenia i składki to <b>{percent(share(STAFF_MEASURES[1]))}</b> {by.of}. Razem z usługami obcymi (w tym kontrakty): <b>{percent(share(STAFF_MEASURES[0]))}</b>.
        {revenueBase ? <> Koszty operacyjne razem: {percent(ratioOrNull(costs, revenue))} przychodów.</> : null}
        {now.estimated ? " Podział wynagrodzeń i składek to szacunek: nota podaje je jedną kwotą." : ""}
      </p>
      <div className={styles.chartPad}>
        <FinanceTreemap label={`Struktura kosztów operacyjnych, ${year}, udział ${by.in}`} format={formatPln}
          base={revenueBase && revenue ? { total: revenue, label: `Udział ${by.in}` } : undefined}
          items={COST_ITEMS.map((item, i) => ({ key: item.key, label: item.label, short: COST_SHORT[item.key], value: Math.max(0, item.get(now) ?? 0), color: TREEMAP_COLORS[i], dark: i < 2 }))} />
      </div>
      {prev && prev.staff !== null ? <CostGrowth now={now} prev={prev} year={year} prevYear={prevYear!} total={total} /> : null}
    </>}
  </section>;
}

/** „Które koszty rosły najbardziej?”: wodospad przyrostu kosztów według rodzaju (jak w raporcie `/finanse`), od największego. */
function CostGrowth({ now, prev, year, prevYear, total }: { now: StatementYear; prev: StatementYear; year: string; prevYear: string; total: (y: StatementYear) => number | null }) {
  const { rows } = itemChanges(COST_ITEMS, now, prev);
  const parts = rows.filter((r) => r.delta !== null).map((r) => ({ key: r.key, label: r.label, delta: r.delta! })).sort((a, b) => b.delta - a.delta);
  const compact = useCompactPhone();
  const delta = (total(now) ?? 0) - (total(prev) ?? 0);
  return <>
    <h3 className={base.chartTitle}>{compact ? `Które koszty rosły od ${prevYear} r.?` : `Które koszty rosły najbardziej od ${prevYear} r.?`}</h3>
    <ChangeLead short={compact} what="koszty operacyjne" items={COST_ITEMS} now={now} prev={prev} prevYear={prevYear} total={total} />
    <FinanceWaterfall label={`Przyrost kosztów według rodzaju, ${prevYear}–${year}`} format={formatPln} total={delta} totalLabel={`Koszty operacyjne razem, ${prevYear}→${year}`}
        steps={waterfallSteps(parts, delta)} shortLabels={GROWTH_SHORT} shortTotal="Razem"
        details={Object.fromEntries(rows.filter((r) => r.prev !== null && r.now !== null).map((r) => [r.key, { before: r.prev!, now: r.now!, change: r.prev ? r.delta! / Math.abs(r.prev) : null }]))} />
  </>;
}


/** Objaśnienia pojęć bilansu pod „?” przy boksach. */
const EQUITY_HELP = "Fundusz własny (kapitał własny) to majątek szpitala pomniejszony o to, co szpital jest winien: zobowiązania, rezerwy i rozliczenia. Obejmuje fundusz założycielski i wyniki wszystkich lat. Ujemny fundusz znaczy, że straty z lat ubiegłych zjadły cały majątek: długi są większe niż wszystko, co szpital ma. W SP ZOZ ujemny fundusz, którego szpital nie pokryje sam, musi pokryć podmiot tworzący (np. powiat).";
const LIQUIDITY_HELP = "Płynność bieżąca to aktywa obrotowe (gotówka, należności, zapasy) podzielone przez zobowiązania krótkoterminowe (do zapłaty w ciągu roku). 1 znaczy, że majątek obrotowy wystarcza dokładnie na długi na najbliższy rok. Poniżej 1 szpitalowi brakuje środków na bieżące płatności: musi czekać z zapłatą, brać kredyt albo dostać pomoc. Wartość 1,2–2 zwykle uznaje się za bezpieczną.";

/** Tytuły zobowiązań roku od największego, z udziałem w zobowiązaniach razem (dymek słupka zobowiązań). */
function debtParts(row: StatementYear) {
  return DEBT_ITEMS.map((item) => ({ label: item.label, value: item.get(row) })).filter((p): p is { label: string; value: number } => !!p.value)
    .sort((a, b) => b.value - a.value);
}

/**
 * „Ile szpital jest winien?”: boksy bilansu roku karty, obok siebie zobowiązania razem we wszystkich latach (słupki;
 * suma, odsetek przychodów i podział na tytuły w dymku) i płynność w latach (aktywa obrotowe wobec zobowiązań
 * krótkoterminowych, nad punktem płynność bieżąca). Kliknięcie słupka otwiera okno „Komu szpital jest winien?” dla
 * tego roku: zmiana od roku poprzedniego i tytuły zobowiązań w latach (wiersz = tytuł, słupki lat obok siebie).
 */
function DebtSection({ statement, year, now, prev, onYear }: SectionProps & { onYear: (year: string) => void }) {
  const v = now.all;
  const negative = (v.fundusz_wlasny ?? 0) < 0;
  const total = (y: StatementYear) => y.debt;
  const years = statement.years.filter((y) => statement.byYear[y].debt !== null);
  const first = years[0] && years[0] < year ? statement.byYear[years[0]] : null;
  const stack = years.map((y) => {
    const row = statement.byYear[y];
    return { key: y, values: [row.debt], total: row.debt, sub: `${percent(row.debtToRevenue)} rocznych przychodów` };
  });
  const compact = useCompactPhone();
  const [openYear, setOpenYear] = useState<string | null>(null);
  // Przycisk telefonu otwiera to samo okno co słupek: rok karty (albo ostatni z bilansem) i liczba tytułów w oknie.
  const debtYear = years.includes(year) ? year : years.at(-1) ?? null;
  const debtItems = DEBT_ITEMS.filter((item) => years.some((y) => (item.get(statement.byYear[y]) ?? 0) > 0)).length;
  const opener = useRef<HTMLElement | null>(null);
  const liquidity = statement.years.map((y) => {
    const row = statement.byYear[y];
    return { key: y, assets: row.all.aktywa_obrotowe, short: row.all.zobowiazania_krotkoterminowe, liquidity: row.liquidity, equity: row.all.fundusz_wlasny, cash: row.all.srodki_pieniezne };
  });
  const tip = (label: string, text: string) => <>{label} <InfoTip ariaLabel={`Czym jest ${label.toLowerCase()}`} label={text} /></>;
  return <section className={tabs.sec} aria-labelledby="s-zobowiazania-rdf">
    <SectionHead id="s-zobowiazania-rdf" question="Ile szpital jest winien?" context={`Bilans na 31 grudnia ${year}`}
      helpLabel="Jak czytać zobowiązania" help={[
        ["Zobowiązania", "— długo- i krótkoterminowe z bilansu, bez rezerw i rozliczeń międzyokresowych."],
        ["Płynność bieżąca", "— aktywa obrotowe podzielone przez zobowiązania krótkoterminowe. Poniżej 1: majątek obrotowy nie pokrywa zobowiązań na najbliższy rok."],
        ["Fundusz własny", "— majątek minus zobowiązania, rezerwy i rozliczenia. Ujemny: straty z lat ubiegłych są większe niż majątek."],
        ["Wykresy", "— wszystkie lata ze sprawozdaniem. Rok karty na jasnym tle; inny rok wybierzesz pod wykresem. Wybierz słupek, żeby zobaczyć, komu szpital jest winien."],
        "Bilans nie podaje zobowiązań wymagalnych (po terminie płatności).",
      ]} />
    {now.debt !== null ? <p className={base.lead}>
      Zobowiązania na koniec {year} r.: <b>{formatPln(now.debt)}</b>, czyli {percent(now.debtToRevenue)} rocznych przychodów.
      {first?.debt ? <> Od {years[0]} r. {changeWord(now.debt - first.debt)} o {formatPln(Math.abs(now.debt - first.debt))} ({signedPercent((now.debt - first.debt) / first.debt, 0)}).</> : null}
      {v.kredyty_pozyczki ? <> Kredyty i pożyczki: <b>{formatPln(v.kredyty_pozyczki)}</b>.</> : " Szpital nie ma kredytów ani pożyczek."}
      {negative ? <> Fundusz własny jest ujemny: <b>{signedPln(v.fundusz_wlasny!)}</b>.</> : null}
    </p> : null}
    <BoxSet label={`Bilans ${year}`} items={[
      { key: "debt", label: `Zobowiązania ${year}`, value: <b>{now.debt === null ? "—" : formatPln(now.debt)}</b>, what: yoy(now.debt, prev?.debt ?? null) ?? "pierwszy rok w danych" },
      { key: "short", label: "w tym krótkoterminowe", value: <b>{v.zobowiazania_krotkoterminowe === null ? "—" : formatPln(v.zobowiazania_krotkoterminowe)}</b>, what: "do zapłaty w ciągu roku" },
      { key: "equity", label: tip("Fundusz własny", EQUITY_HELP), value: <b className={negative ? fin.negative : undefined}>{v.fundusz_wlasny === null ? "—" : signedPln(v.fundusz_wlasny)}</b>,
        what: v.wynik_lat_ubieglych !== null && v.wynik_lat_ubieglych < 0 ? `straty z lat ubiegłych: ${formatPln(-v.wynik_lat_ubieglych)}` : negative ? "ujemny" : undefined },
      { key: "liquidity", label: tip("Płynność bieżąca", LIQUIDITY_HELP), value: <b className={now.liquidity !== null && now.liquidity < 1 ? fin.negative : undefined}>{ratio(now.liquidity)}</b>,
        what: v.srodki_pieniezne === null ? undefined : `gotówka: ${formatPln(v.srodki_pieniezne)}` },
    ]} />
    {years.length ? <div className={styles.debtPair}>
      <div>
        <h3 className={base.chartTitle}>{compact ? "Zobowiązania w latach" : "Zobowiązania razem w latach"}</h3>
        <FinanceStackBars rows={stack} parts={[{ key: "debt", label: "Zobowiązania razem", color: CHART_COLORS.data }]}
          selected={year} onPick={onYear} format={formatPln} label={`Zobowiązania razem w latach ${years[0]}–${years.at(-1)}`}
          extra={(r) => {
            const row = statement.byYear[r.key], parts = debtParts(row);
            return parts.length ? <TooltipSection title="Komu szpital jest winien" rows={parts.map((p) => ({
              label: p.label, value: <>{formatPln(p.value)} <small>({percent(row.debt ? p.value / row.debt : null)})</small></>,
            }))} /> : null;
          }}
          hint="Kliknij słupek, żeby zobaczyć zobowiązania według tytułu w latach."
          onOpen={(key, element) => { opener.current = element; setOpenYear(key); }}
          openLabel={(r) => `Komu szpital jest winien w ${r.key} r.?`} />
        {compact && debtItems ? <MoreButton aria-haspopup="dialog" onClick={(event) => { opener.current = event.currentTarget; setOpenYear(debtYear); }}>Pokaż wszystkie zobowiązania ({debtItems})</MoreButton> : null}
      </div>
      <div>
        <h3 className={base.chartTitle}>Płynność w latach</h3>
        <YearLines rows={liquidity} selected={year} onPick={onYear} format={formatPln} label={`Płynność bieżąca w latach ${liquidity[0]?.key}–${liquidity.at(-1)?.key}`}
          series={[
            { key: "assets", label: "Aktywa obrotowe", color: CHART_COLORS.data, get: (r) => r.assets },
            { key: "short", label: compact ? "Do zapłaty w ciągu roku" : "Zobowiązania krótkoterminowe", full: "Zobowiązania krótkoterminowe", color: CHART_COLORS.dataNeutralStrong, get: (r) => r.short },
          ]}
          noteLabels={compact ? ["płynność"] : undefined}
          note={(r) => ({ value: ratio(r.liquidity), sub: compact ? "" : "płynność", bad: r.liquidity !== null && r.liquidity < 1 })}
          context={(r) => r.liquidity === null ? undefined : `płynność bieżąca ${ratio(r.liquidity)}`}
          extra={(r) => [
            ...(r.cash !== null ? [<>w tym gotówka: <b>{formatPln(r.cash)}</b></>] : []),
            ...(r.equity !== null ? [<>Fundusz własny: <b className={r.equity < 0 ? fin.negative : undefined}>{signedPln(r.equity)}</b></>] : []),
          ]} />
      </div>
    </div> : null}
    {openYear ? <DebtDialog statement={statement} years={years} year={openYear} total={total} opener={opener} onClose={() => setOpenYear(null)} /> : null}
  </section>;
}

/** Okno „Komu szpital jest winien?” dla roku klikniętego słupka: zmiana od roku poprzedniego i tytuły zobowiązań w latach. */
function DebtDialog({ statement, years, year, total, opener, onClose }: {
  statement: HospitalStatement; years: string[]; year: string; total: (y: StatementYear) => number | null;
  opener: RefObject<HTMLElement | null>; onClose: () => void;
}) {
  const compact = useCompactPhone();
  const now = statement.byYear[year];
  const prevYear = years[years.indexOf(year) - 1] ?? null;
  const prev = prevYear ? statement.byYear[prevYear] : null;
  return <Dialog title={compact ? "Komu szpital jest winien?" : `Komu szpital jest winien? Bilans na 31 grudnia ${year}`} onClose={onClose} returnFocus={opener}>
    <p className={base.lead}>Zobowiązania na koniec {year} r.: <b>{now.debt === null ? "—" : formatPln(now.debt)}</b>, czyli {percent(now.debtToRevenue)} rocznych przychodów.</p>
    {prev ? <ChangeLead what="zobowiązania" items={DEBT_ITEMS} now={now} prev={prev} prevYear={prevYear} total={total} /> : null}
    <FinanceYearRows items={DEBT_ITEMS.map((item) => ({ key: item.key, label: item.label, values: years.map((y) => item.get(statement.byYear[y])) }))}
      years={years} selected={year} format={formatPln} label={`Zobowiązania według tytułu w latach ${years[0]}–${years.at(-1)}`} />
  </Dialog>;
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
export const COMPARE_PAIRS: { key: string; label: string; /** Zwarty układ telefonu: krótka nazwa przycisku. */ short?: string; metrics: [Metric["key"], Metric["key"]] }[] = [
  { key: "wynik", label: "Wynik, kadra i usługi obce", short: "Wynik i kadra", metrics: ["margin", "staffShare"] },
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
  const compact = useCompactPhone();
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
        ["Kropki pod górą", `— pojedyncze szpitale${level ? `; w mocniejszym kolorze: ten sam poziom sieci (${level})` : ""}. Wybierz kropkę, żeby zobaczyć szpital i link do jego karty.`],
        ["Linia kropkowana", "— mediana sieci PSZ. Pomarańczowa linia i większa kropka: ten szpital."],
        "Przyciski nad wykresami wybierają parę miar. Oś obejmuje wszystkie szpitale, od najmniejszej do największej wartości. Płynność w skali logarytmicznej.",
        ...COMPARE_METRICS.map((m) => [m.label, `— ${m.sub}.`] as [string, string]),
      ]} />
    {failed ? <p className={base.note}>Nie udało się pobrać danych innych szpitali. Odśwież stronę.</p>
      : !data ? <Skeleton height={420} />
      : !count ? <p className={base.note}>Brak sprawozdań innych szpitali za {year} r.</p>
      : <>
        <p className={base.lead}>Na tle {count.toLocaleString("pl-PL")} {plural(count, "szpitala", "szpitali", "szpitali")} sieci PSZ: gorzej niż mediana w <b>{worse} z {known}</b> {plural(known, "miary", "miar", "miar")}.</p>
        <div className={`${base.segmented} ${styles.metricButtons}`} role="group" aria-label="Miary">
          {COMPARE_PAIRS.map((p) => <button key={p.key} type="button" aria-pressed={p.key === pair.key} onClick={() => setPairKey(p.key)} aria-label={p.label}
            title={p.metrics.map((key) => COMPARE_METRICS.find((m) => m.key === key)!.label).join(" i ")}>{(compact && p.short) || p.label}</button>)}
        </div>
        <div className={styles.ridgePair}>
          {shown.map((r) => <div key={r.metric.key} className={styles.ridge}>
            <div className={styles.ridgeHead}>
              <span className={styles.ridgeName}>{r.metric.label}<small className={styles.phoneHide}>{r.metric.sub}</small></span>
              <span className={styles.ridgeValue}>
                {compact ? <span className={styles.own}>ten szpital </span> : null}<b className={styles.own}>{formatMetric(r.metric, r.own)}</b>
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
  const compact = useCompactPhone();
  const [open, setOpen] = useState(false);
  // Zakres lat tylko bez przerwy; przy brakującym roku lista lat.
  const range = Number(last) - Number(statement.years[0]) === statement.years.length - 1 ? formatYearRange(statement.years[0], last) : statement.years.join(", ");
  const list = <ul className={styles.sources}>
    <li>Roczne sprawozdania finansowe z Repozytorium Dokumentów Finansowych KRS (KRS {statement.krs}): lata {statement.years.join(", ")}.
      Jedno sprawozdanie daje dwa lata: rok sprawozdania i rok poprzedni (dane porównawcze).</li>
    <li>Rachunek zysków i strat w wariancie {statement.variant === "kalkulacyjny" ? "kalkulacyjnym (koszty według funkcji)" : "porównawczym (koszty według rodzaju)"}.</li>
    <li>Sprawozdanie dotyczy całego podmiotu (NIP). Gdy podmiot ma kilka placówek albo kart szpitala, każda karta pokazuje te same liczby.</li>
    {last !== year ? <li>Najnowsze sprawozdanie w danych: {last} r.</li> : null}
    <li>Wszystkie szpitale sieci: <Link href={DASHBOARD_HREFS.finance}>raport „Finanse szpitali”</Link>.</li>
  </ul>;
  return <section className={`${tabs.sec} ${styles.tightBox}`} aria-labelledby="s-zrodlo-rdf">
    <SectionHead id="s-zrodlo-rdf" question="Skąd te liczby?" context="Sprawozdanie finansowe" keepContext />
    {compact ? <details onToggle={(event) => setOpen(event.currentTarget.open)}><summary className={moreButtonClass}>{open ? "Schowaj źródła danych" : `Pokaż źródła danych (${range})`}</summary>{list}</details> : list}
  </section>;
}
