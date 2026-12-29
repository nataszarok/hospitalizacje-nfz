"use client";

import { useRef, useState, type RefObject } from "react";
import { BoxSet } from "@/components/BoxSet";
import { FinanceBarRows, FinanceLegend, percent } from "@/components/finance/FinanceCharts";
import { FinanceStackBars } from "@/components/finance/FinanceStackBars";
import { FinanceTreemap } from "@/components/finance/FinanceTreemap";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
import { YearLines } from "@/components/finance/FinanceYearLines";
import { FinanceYearRows } from "@/components/finance/FinanceYearRows";
import { TooltipLines } from "@/components/ChartTooltip";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { ShareBars, ShareLegend } from "@/components/ShareBars";
import { CHART_COLORS } from "@/lib/chartPalette";
import { waterfallSteps } from "@/lib/financeReport";
import { isContractTrial, payWords } from "@/lib/contractTrial";
import { formatPln, plnScale } from "@/lib/formatters";
import {
  bucketIndex, FINANCE_BUCKETS, groupSums, levelGenitive, lumpSplit, planChanges, planTotals, settledYears, wardRows, yearOverYear, type HospitalFinance,
} from "@/lib/hospitalFinance";
import type { HospitalPageData } from "@/lib/hospitalPage";
import { plural } from "@/lib/jgpDescription";
import { ContractDialog, contractFacts, statementRevenues, WardBars, WAY_COLORS, type ContractView } from "./HospitalContractDialog";
import { useElementHeight } from "@/lib/useElementWidth";
import { YearIndexChart } from "./YearIndexChart";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import card from "./HospitalCard.module.css";
import statement from "./HospitalStatement.module.css";
import styles from "./HospitalFinance.module.css";

const decimal = (value: number, digits = 1) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signedPct = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${decimal(Math.abs(value))}%`;
const share = (part: number, all: number) => all ? part / all : 0;
const lower = (text: string) => text.toLocaleLowerCase("pl-PL");

/** Otwiera okno szczegółów; `y`: rok inny niż rok karty (kliknięty słupek innego roku). */
type Open = (view: ContractView, opener: HTMLElement, y?: number) => void;
type SectionProps = { data: HospitalPageData; finance: HospitalFinance; yearIndex: number; open: Open };
type YearProps = SectionProps & { onYear: (year: string) => void };

/**
 * Zakładka „Umowa NFZ” karty szpitala (`?widok=umowa`, docs/karta-szpitala-umowa.html), od ogółu do szczegółu: ile NFZ płaci, za co,
 * czy ryczałt nadąża za leczeniem, ile NFZ płaci za każdy pobyt i jak płaci za oddziały. Widok pokazuje wykresy; pozycje umowy,
 * zakresy i grupy JGP są w oknach (`ContractDialog`). Sekcje JGP są w zakładce „Działalność” (`SectionsMoneySection`).
 * Przychody, wynik i marża są w zakładce „Finanse”; tu tylko udział umów w przychodach z leczenia.
 */
export function HospitalFinanceTab({ data, finance, yearIndex, onYear }: {
  data: HospitalPageData; finance: HospitalFinance; yearIndex: number; onYear: (year: string) => void;
}) {
  const [shown, setShown] = useState<{ view: ContractView; y: number } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open: Open = (view, element, y = yearIndex) => { opener.current = element; setShown({ view, y }); };
  const props = { data, finance, yearIndex, open };
  return <>
    {isContractTrial(data.key) ? <PayWays /> : null}
    <MoneySection {...props} onYear={onYear} />
    <PaySection {...props} />
    <LumpSection {...props} onYear={onYear} />
    <PerStaySection {...props} />
    <WardPaySection {...props} />
    {shown ? <ContractDialog data={data} finance={finance} yearIndex={shown.y} start={shown.view} opener={opener as RefObject<HTMLElement | null>} onClose={() => setShown(null)} /> : null}
  </>;
}

/** Wstęp zakładki: trzy sposoby zapłaty NFZ w krótkich zdaniach; kolory i nazwy jak w wykresach niżej. */
function PayWays() {
  const ways = [
    { name: "Ryczałt", colors: [WAY_COLORS[0]], text: "Stała kwota na rok za leczenie w sieci szpitali. Nie rośnie, gdy w tym roku przybywa pacjentów." },
    { name: "Za każdego pacjenta", colors: [WAY_COLORS[1]], text: "Osobna zapłata za leczenie każdej osoby, według cennika grup JGP, np. porody, dzieci, zaćma. Część ma limit." },
    { name: "Osobne kwoty", colors: [WAY_COLORS[2], WAY_COLORS[3]], text: "Pieniądze na programy lekowe, chemioterapię, SOR, poradnie i rehabilitację." },
  ];
  return <section className={tabs.sec} aria-labelledby="s-jak-placi">
    <SectionHead id="s-jak-placi" question="Jak NFZ płaci szpitalowi?" context="Umowa w skrócie" />
    <dl className={styles.payWays}>
      {ways.map((way) => <div key={way.name}><dt>{way.colors.map((color) => <i key={color} style={{ background: color }} aria-hidden />)}{way.name}</dt><dd>{way.text}</dd></div>)}
    </dl>
  </section>;
}

/** „Ile NFZ płaci szpitalowi?”: umowy razem w latach (jeden słupek na rok) obok zmiany pozycji od poprzedniego roku. */
function MoneySection({ data, finance, yearIndex, open, onYear }: YearProps) {
  const totals = planTotals(finance);
  const year = data.years[yearIndex];
  const total = totals[yearIndex];
  const first = totals.findIndex((value) => value > 0);
  const last = totals.length - 1 - [...totals].reverse().findIndex((value) => value > 0);
  const growth = yearOverYear(totals.map((value) => value || null));
  const revenues = statementRevenues(data, finance), revenue = revenues[yearIndex];
  const ways = groupSums(finance.plan, yearIndex);
  const scale = plnScale(totals);
  // Miliardy z dwoma miejscami: przy jednym sąsiednie lata wyglądałyby na równe („0,7”, „0,7”).
  const amount = (value: number) => scale.unit === "mld zł" ? decimal(value / 1e9, 2) : scale.format(value);
  const changes = planChanges(finance, yearIndex);
  // Próba: bez kafli i liczb nad słupkami (kwoty są w dymku roku, na telefonie w oknie umowy); słupki wypełniają wysokość listy zmian obok.
  const fill = isContractTrial(data.key);
  const { ref: fillRef, height: fillHeight } = useElementHeight();
  const parts = changes?.top.map((change) => ({ key: FINANCE_BUCKETS[change.bucket].key, label: FINANCE_BUCKETS[change.bucket].name, delta: change.delta })) ?? [];
  return <section className={tabs.sec} aria-labelledby="s-umowy">
    <SectionHead id="s-umowy" question="Ile NFZ płaci szpitalowi?" context="Umowy w latach"
      helpLabel="Skąd są kwoty umów" help={[
        ["Umowy z NFZ", "— plan umów z aneksami (API NFZ „Umowy”). Plan to nie wpływy: rozliczenie roku bywa wyższe albo niższe."],
        ["Przychody z leczenia", "— ze sprawozdania finansowego szpitala, bez dotacji i przychodów finansowych. Szczegóły: zakładka „Finanse”."],
        ["Co się zmieniło?", "— pozycje umowy o największej zmianie od poprzedniego roku. Pasek w prawo dodaje, w lewo odejmuje."],
        "Kliknięcie słupka pokazuje umowę tego roku. Kliknięcie roku pod słupkiem zmienia rok karty.",
      ]} />
    {first >= 0 && last > first ? <p className={base.lead}>
      Od {data.years[first]} r. umowy z NFZ {totals[last] >= totals[first] ? "wzrosły" : "spadły"} <b>{decimal(totals[last] / totals[first])}×</b>: z {formatPln(totals[first])} do {formatPln(totals[last])} w {data.years[last]} r.
    </p> : null}
    {fill ? null : <BoxSet label="Kwoty roku" items={[
      { key: "plan", label: `Umowy z NFZ ${year}`, value: <b>{formatPln(total)}</b>, what: growth[yearIndex] === null ? "pierwszy rok w danych" : `${signedPct(growth[yearIndex]!)} r/r` },
      { key: "lump", label: "Ryczałt i dopłaty", value: <b>{percent(share(ways[0], total))}</b>, what: formatPln(ways[0]) },
      { key: "paid", label: payWords(data.key).Each, value: <b>{percent(share(ways[1], total))}</b>, what: formatPln(ways[1]) },
      { key: "share", label: "Umowy / przychody z leczenia", value: <b>{revenue ? percent(total / revenue) : "—"}</b>, what: revenue ? `z ${formatPln(revenue)}` : `brak sprawozdania za ${year} r.` },
    ]} />}
    {fill && finance.pozWithoutPlan.includes(yearIndex) ? <p className={base.note}>
      <b>Umowy nie pokazują pieniędzy za POZ.</b> Szpital prowadzi podstawową opiekę zdrowotną. NFZ płaci za nią stawkę za każdego zapisanego pacjenta, a w planie umowy wpisuje 0 zł. To jeden z powodów, dla których przychody z leczenia są wyższe niż umowy.
    </p> : null}
    <div className={`${statement.resultPair} ${fill ? styles.stretchPair : ""}`}>
      <div className={fill ? styles.fillColumn : undefined}>
        <h3 className={base.chartTitle}>Umowy razem</h3>
        <div ref={fillRef} className={fill ? styles.fillBox : statement.chartGap}><div><FinanceStackBars height={fill ? fillHeight : undefined} selected={year} onPick={onYear} format={formatPln} label={`Umowy z NFZ razem w latach ${data.years[0]}–${data.years.at(-1)}`}
          parts={[{ key: "plan", label: "Umowy z NFZ", color: CHART_COLORS.data }]}
          rows={data.years.map((key, y) => ({ key, values: [totals[y] || null], total: totals[y] || null, note: totals[y] && !fill ? amount(totals[y]) : undefined, sub: fill || growth[y] === null ? undefined : signedPct(growth[y]!) }))}
          hint="Kliknij słupek, żeby zobaczyć umowę tego roku."
          extra={fill ? (row) => <TooltipLines lines={contractFacts(finance, revenues, data.years.indexOf(row.key), data.key).map(({ label, value, what }) => <>{label}: <b>{value}</b>{what ? ` ${what}` : ""}</>)} /> : undefined}
          onOpen={(key, element) => open({ kind: "positions" }, element, data.years.indexOf(key))} openLabel={(row) => `Umowa w ${row.key} r.: pozycje`} /></div></div>
      </div>
      <div>
        <h3 className={base.chartTitle}>{changes ? `Co się zmieniło od ${data.years[yearIndex - 1]} r.?` : "Co się zmieniło?"}</h3>
        {changes ? <FinanceWaterfall label={`Zmiana umów od ${data.years[yearIndex - 1]} do ${year} r. według pozycji`} format={formatPln} total={changes.total}
          totalLabel="Umowy razem" totalVerb="Zmiana razem" steps={waterfallSteps(parts, changes.total, `Pozostałe pozycje (${changes.rest.count})`)}
          restNote="Suma zmian pozostałych pozycji umowy."
          details={Object.fromEntries(changes.top.map((change) => [FINANCE_BUCKETS[change.bucket].key, { before: change.before, now: change.now, change: change.before ? change.delta / change.before : null }]))}
          onOpen={(key, element) => open({ kind: "position", bucket: bucketIndex(key) }, element)} />
          : <p className={base.note}>{year} to pierwszy rok w danych. Wybierz późniejszy rok.</p>}
      </div>
    </div>
  </section>;
}

/** „Za co płaci NFZ?”: mapa pozycji umowy na całą szerokość, pod nią cztery sposoby zapłaty w latach. */
function PaySection({ data, finance, yearIndex, open }: SectionProps) {
  const year = data.years[yearIndex];
  const sums = data.years.map((_, y) => groupSums(finance.plan, y));
  const now = sums[yearIndex];
  const total = now.reduce((sum, value) => sum + value, 0);
  const items = FINANCE_BUCKETS.map((bucket, i) => ({
    key: bucket.key, label: bucket.name, value: finance.plan[i][yearIndex], color: WAY_COLORS[bucket.group], dark: bucket.group === 0, group: payWords(data.key).groups[bucket.group],
  })).filter((item) => item.value > 0);
  const trial = isContractTrial(data.key), words = payWords(data.key);
  const biggest = [...items].sort((a, b) => b.value - a.value).slice(0, 3);
  return <section className={tabs.sec} aria-labelledby="s-za-co">
    <SectionHead id="s-za-co" question="Za co płaci NFZ?" context={`Pozycje umowy, ${year}`}
      helpLabel="Jak czytać pozycje umowy" help={[
        ["Prostokąt", "— pozycja umowy; pole to kwota planu, kolor to sposób zapłaty."],
        ["Ryczałt", "— stała kwota za oddziały i poradnie sieci szpitali. Więcej pobytów nie daje więcej pieniędzy w tym roku."],
        [words.Each, "— zakresy z osobną kwotą w umowie, np. dzieci, porody, zaćma, onkologia."],
        ["Leki, SOR i inne", "— za podanie leku, dobę SOR, cykl chemioterapii."],
        "Sieć szpitali działa od października 2017 r., dlatego w 2017 r. ryczałt jest mały.",
        "Kliknij pozycję albo sposób zapłaty, żeby zobaczyć szczegóły.",
      ]} />
    {biggest.length ? <p className={base.lead}>
      Największe pozycje: {biggest.map((item, i) => <span key={item.key}>{i ? ", " : ""}{lower(item.label).replace("psz", "PSZ").replace("sor", "SOR")} <b>{percent(share(item.value, total))}</b></span>)}.
    </p> : null}
    <div className={statement.chartPad}>
      <FinanceLegend items={words.groups.map((label, i) => ({ label, color: WAY_COLORS[i] })).filter((_, i) => now[i] > 0)} />
      <div className={styles.mapGap}>
        <FinanceTreemap items={items} format={formatPln} label={`Pozycje umowy z NFZ, ${year}`} base={{ total, label: "Udział w umowach" }}
          hint="Kliknij, żeby zobaczyć szczegóły pozycji." onOpen={(key, element) => open({ kind: "position", bucket: bucketIndex(key) }, element)} />
      </div>
    </div>
    <button type="button" className={card.more} aria-haspopup="dialog" onClick={(event) => open({ kind: "positions" }, event.currentTarget)}>Wszystkie pozycje umowy ({items.length})</button>
    {trial ? null : <><h3 className={base.chartTitle}>Cztery sposoby zapłaty w latach</h3>
    <div className={statement.chartPad}>
      <FinanceYearRows years={data.years} selected={year} format={formatPln} label="Umowy z NFZ według sposobu zapłaty w latach"
        items={words.groups.map((label, i) => ({ key: String(i), label, color: WAY_COLORS[i], values: sums.map((sum) => sum[i] || null) }))}
        onOpen={(key, element) => open({ kind: "positions", way: Number(key) }, element)} />
    </div></>}
  </section>;
}

/** „Czy ryczałt nadąża za leczeniem?”: indeks ryczałtu wobec sieci obok kwoty ryczałtu i wartości grup JGP w ryczałcie; bez ryczałtu — bez sekcji. */
function LumpSection({ data, finance, yearIndex, onYear }: YearProps) {
  const lump = finance.plan[bucketIndex("ryczalt")];
  if (!lump.some((value) => value > 0)) return null;
  const year = data.years[yearIndex];
  const rows = settledYears(finance).filter((y) => lump[y] > 0).map((y) => ({ key: data.years[y], lump: lump[y], jgp: lumpSplit(finance, y).lump }));
  const now = rows.find((row) => row.key === year);
  const index = finance.lumpIndex;
  const own = index?.own[yearIndex] ?? null;
  const mean = index?.levelMean[yearIndex] ?? null;
  const change = (value: number) => `${value >= 100 ? "+" : "−"}${Math.abs(Math.round(value - 100))}%`;
  const chart = index ? <LumpIndexChart data={data} finance={finance} yearIndex={yearIndex} onYear={onYear} /> : null;
  // Próba: sam indeks na całą szerokość; wartość leczenia w ryczałcie jest w zdaniu i w dymku roku.
  const trial = isContractTrial(data.key);
  const value = rows.length && !(trial && chart) ? <div>
    <h3 className={base.chartTitle}>Ryczałt a wartość leczenia</h3>
    <YearLines rows={rows} selected={year} onPick={onYear} format={formatPln} label={`Ryczałt i wartość grup JGP w ryczałcie, ${rows[0].key}–${rows.at(-1)!.key}`}
      series={[
        { key: "lump", label: "Kwota ryczałtu", color: CHART_COLORS.data, get: (row) => row.lump },
        { key: "jgp", label: "Wartość grup JGP w ryczałcie", color: CHART_COLORS.dataNeutralStrong, get: (row) => row.jgp || null },
      ]}
      note={(row) => ({ value: percent(share(row.jgp, row.lump)), sub: "", bad: false })}
      extra={(row) => [<>Grupy JGP / ryczałt: <b>{percent(share(row.jgp, row.lump))}</b></>]} />
    <p className={base.note}>Nad rokiem: wartość grup JGP jako procent ryczałtu.</p>
  </div> : null;
  return <section className={tabs.sec} aria-labelledby="s-ryczalt">
    <SectionHead id="s-ryczalt" question={trial ? "Czy ryczałt rośnie jak w innych szpitalach?" : "Czy ryczałt nadąża za leczeniem?"} context={`Ryczałt sieci szpitali, ${year}`}
      helpLabel="Jak czytać ryczałt" help={[
        ["Ryczałt", "— stała kwota za leczenie w oddziałach i poradniach sieci. Liczba pacjentów wpływa na ryczałt w kolejnych okresach."],
        ["Wartość grup JGP", "— wycena pobytów wykazanych w ryczałcie. To miara pracy, nie przelew. Ryczałt płaci też za poradnie, więc wartość poniżej 100% nie oznacza niewykonania."],
        ...(index ? [
          ["Indeks", `— ryczałt w ${index.baseYear} r. = 100. To pierwszy pełny rok sieci (w 2017 r. sieć działała od października).`] as [string, string],
          ["Średnia", "— średnia indeksów szpitali; każdy szpital waży tyle samo. Poziom sieci według bieżącego wykazu."] as [string, string],
        ] : []),
        "Spadek w 2021 r.: oddziały dziecięce wyjęte z ryczałtu.",
      ]} />
    <p className={base.lead}>
      {lump[yearIndex] ? <>Ryczałt na {year} r.: <b>{formatPln(lump[yearIndex])}</b>.</> : <>W {year} r. szpital nie ma ryczałtu.</>}
      {index && own !== null && mean !== null && year > index.baseYear ? <> Od {index.baseYear} r.: <b>{change(own)}</b>; średnia szpitali {levelGenitive(index.level)}: {change(mean)}.</> : null}
      {now ? <> Pobyty w ryczałcie były warte <b>{formatPln(now.jgp)}</b>, czyli {percent(share(now.jgp, now.lump))} jego kwoty.</> : null}
    </p>
    {chart && value ? <div className={statement.debtPair}>{chart}{value}</div> : chart ?? value}
  </section>;
}

/** Ryczałt szpitala w latach (rok bazowy = 100) wobec średniej poziomu sieci i całej sieci; w dymku kwota i zmiana r/r. */
function LumpIndexChart({ data, finance, yearIndex, onYear }: Omit<YearProps, "open">) {
  const index = finance.lumpIndex!;
  const from = Math.max(0, data.years.indexOf(index.baseYear));
  const level = levelGenitive(index.level);
  const lines = [
    { key: "own", label: "Ten szpital", values: index.own.slice(from), tone: "primary" as const },
    { key: "level", label: `Średnia szpitali ${level}`, values: index.levelMean.slice(from), tone: "reference" as const },
    { key: "all", label: "Średnia sieci PSZ", values: index.allMean.slice(from), tone: "context" as const },
  ];
  const changes = lines.map((line) => yearOverYear(line.values));
  const count = index.levelCount.at(-1) ?? 0;
  /** Próba: wiersz dymka z wartością grup JGP w ryczałcie (zamiast osobnego wykresu); rok bez rozliczeń — bez wiersza. */
  const treated = (y: number) => {
    const jgp = isContractTrial(data.key) && settledYears(finance).includes(y) ? lumpSplit(finance, y).lump : 0;
    return jgp && index.ownValues[y] ? [<>Leczenie w ryczałcie warte: {formatPln(jgp)} ({percent(share(jgp, index.ownValues[y]))} ryczałtu)</>] : [];
  };
  return <div>
    <h3 className={base.chartTitle}>Jak rósł ryczałt? ({index.baseYear} = 100)</h3>
    <ul className={card.lineKey} aria-label="Linie wykresu">
      <li><span className={card.keySolid} aria-hidden />ten szpital</li>
      <li><span className={card.keyDot} aria-hidden />średnia {count} {plural(count, "szpitala", "szpitali", "szpitali")} {level}</li>
      <li><span className={`${card.keyDot} ${styles.keyDash}`} aria-hidden />średnia sieci</li>
    </ul>
    <YearIndexChart
      years={data.years.slice(from)} selected={yearIndex - from} onYear={onYear} context={`Ryczałt PSZ, ${index.baseYear} = 100`} lines={lines}
      tooltipLines={(y) => lines.map((line, i) => {
        const value = line.values[y];
        if (value === null) return <>{line.label}: brak</>;
        const amount = i === 0 && index.ownValues[y + from] ? ` · ${formatPln(index.ownValues[y + from])}` : "";
        return <>{line.label}: <b>{Math.round(value)}</b>{amount}{changes[i][y] === null ? "" : ` · ${signedPct(changes[i][y]!)} r/r`}</>;
      }).concat(treated(y + from))}
      ariaLabel={`Wykres liniowy: ryczałt szpitala w latach (${index.baseYear} = 100) wobec średniej szpitali ${level} i całej sieci; kliknięcie roku zmienia rok karty`}
    />
  </div>;
}

/** Komunikat dla roku bez rozliczeń grup JGP (zestawienie świadczeń jest od 2019 r.). */
function NoSettlements({ data, finance, yearIndex }: Omit<SectionProps, "open">) {
  const first = settledYears(finance)[0];
  return <p className={card.empty} role="status"><b>Brak rozliczeń grup JGP w {data.years[yearIndex]} r.</b> NFZ podaje kwoty grup JGP od {first === undefined ? "2019" : data.years[first]} r. Wybierz późniejszy rok.</p>;
}

/** „Ile NFZ płaci za każdy pobyt?”: plan i rozliczenie pozycji poza ryczałtem, na całą szerokość, tylko na tych samych zakresach. */
function PerStaySection({ data, finance, yearIndex, open }: SectionProps) {
  if (!settledYears(finance).length) return null;
  const rows = FINANCE_BUCKETS.map((bucket, i) => ({ bucket, i, plan: finance.matchedPlan[i][yearIndex], settled: finance.matchedSettled[i][yearIndex] }))
    .filter((row) => row.plan > 0).sort((a, b) => b.plan - a.plan);
  const max = Math.max(1, ...rows.flatMap((row) => [row.plan, row.settled]));
  const plan = rows.reduce((sum, row) => sum + row.plan, 0);
  const settled = rows.reduce((sum, row) => sum + row.settled, 0);
  const over = rows.filter((row) => row.settled > row.plan);
  return <section className={tabs.sec} aria-labelledby="s-za-pobyt">
    <SectionHead id="s-za-pobyt" question={isContractTrial(data.key) ? "Za których pacjentów NFZ płaci osobno?" : "Ile NFZ płaci za każdy pobyt?"} context={`Poza ryczałtem, ${data.years[yearIndex]}`}
      helpLabel="Jak czytać plan i rozliczenie" help={[
        ["Gruby pasek", "— rozliczone grupy JGP (zestawienie świadczeń NFZ)."],
        ["Cienki pasek", "— plan umowy. Porównujemy tylko zakresy, które NFZ rozlicza grupami JGP."],
        ["Bez limitu", "— NFZ płaci także ponad plan. Stan według komunikatów NFZ i MZ."],
        "Kliknij pozycję, żeby zobaczyć jej plan w latach i grupy JGP.",
      ]} />
    {finance.years[yearIndex] === null ? <NoSettlements data={data} finance={finance} yearIndex={yearIndex} />
      : !rows.length ? <p className={card.empty} role="status">W {data.years[yearIndex]} r. żaden zakres z osobną kwotą nie ma rozliczonych grup JGP.</p> : <>
      <p className={base.lead}>
        Szpital rozliczył <b>{formatPln(settled)}</b> przy planie {formatPln(plan)} (<b>{percent(share(settled, plan))}</b>).
        {over.length ? <> Ponad plan: {over.length} {plural(over.length, "pozycja", "pozycje", "pozycji")}.</> : null}
      </p>
      <div className={statement.chartPad}>
        <FinanceBarRows label="Plan i rozliczenie pozycji poza ryczałtem" hint="Kliknij, żeby zobaczyć szczegóły pozycji."
          onOpen={(key, element) => open({ kind: "position", bucket: bucketIndex(key) }, element)} openLabel={(row) => `${FINANCE_BUCKETS[bucketIndex(row.key)].name}: szczegóły`}
          rows={rows.map((row) => ({
            key: row.bucket.key, label: row.bucket.name, sub: row.bucket.limit[0] === "free" ? row.bucket.limit[1] : undefined,
            value: row.settled / max, previous: row.plan / max, color: CHART_COLORS.data,
            valueText: formatPln(row.settled), valueSub: `${percent(share(row.settled, row.plan))} planu`,
            tooltip: { title: row.bucket.name, context: row.bucket.limit[1], lines: [<>Rozliczono: <b>{formatPln(row.settled)}</b></>, <>Plan: <b>{formatPln(row.plan)}</b></>, <>Rozliczenie / plan: <b>{percent(share(row.settled, row.plan))}</b></>] },
          }))} />
        <FinanceLegend items={[{ label: "rozliczono", color: CHART_COLORS.data }, { label: "plan", color: "var(--color-border-strong)" }]} />
      </div>
    </>}
  </section>;
}

/** Oddziały widoczne przed „Wszystkie oddziały”. */
const WARDS_SHOWN = 8;

/** „Jak NFZ płaci za oddziały?”: udział ryczałtu w wartości grup JGP w latach (wąsko) obok największych oddziałów roku. */
function WardPaySection({ data, finance, yearIndex, open }: SectionProps) {
  const years = settledYears(finance);
  if (!years.length) return null;
  const rows = wardRows(finance, yearIndex);
  const trial = isContractTrial(data.key), words = payWords(data.key);
  const parts = [
    { key: "lump", label: "w ryczałcie", className: styles.swatchStrong, dark: true },
    { key: "paid", label: words.each, className: styles.swatchSoft },
  ] as const;
  const { lump, paid } = lumpSplit(finance, yearIndex);
  const first = lumpSplit(finance, years[0]);
  // Dymek paska podziału: zmiana od poprzedniego roku i udział ryczałtu w każdym roku (zamiast słupków lat na stronie).
  const before = years.includes(yearIndex - 1) ? lumpSplit(finance, yearIndex - 1) : null;
  const amountNote = (key: "lump" | "paid") => {
    const [now, was] = [key === "lump" ? lump : paid, before?.[key]];
    return `${formatPln(now)}${was ? ` (${signedPct(((now - was) / was) * 100)} r/r)` : ""}`;
  };
  return <section className={tabs.sec} aria-labelledby="s-oddzialy-nfz">
    <SectionHead id="s-oddzialy-nfz" question="Jak NFZ płaci za oddziały?" context={`Wartość grup JGP, ${data.years[yearIndex]}`}
      helpLabel="Jak czytać oddziały" help={[
        ["Ciemna część", `— grupy JGP w ryczałcie: miara pracy, nie przelew. Jasna część: NFZ płaci ${words.each}.`],
        "O sposobie zapłaty decyduje zakres umowy, np. wiek pacjenta, rozpoznanie nowotworu albo poziom oddziału.",
        "Oddziały bez rozliczeń grupami JGP (np. intensywna terapia) nie mają wiersza.",
        "Kliknij oddział, żeby zobaczyć lata, zakresy umowy i grupy JGP z kwotami.",
      ]} />
    {!rows.length ? <NoSettlements data={data} finance={finance} yearIndex={yearIndex} /> : <>
      <p className={base.lead}>
        Najwięcej daje <b>{lower(rows[0].name)}</b>: {formatPln(rows[0].lump + rows[0].paid)}, czyli {percent(share(rows[0].lump + rows[0].paid, lump + paid))} wartości grup JGP.
        {" "}W całym szpitalu {percent(share(lump, lump + paid))} wartości jest w ryczałcie{trial && years[0] < yearIndex ? ` (w ${data.years[years[0]]} r.: ${percent(share(first.lump, first.lump + first.paid))})` : ""}.
      </p>
      <ShareLegend parts={[...parts]} />
      {trial ? <div className={styles.mapGap}>
        <ShareBars labels ariaLabel={`Wartość grup JGP w ${data.years[yearIndex]} r.: w ryczałcie i ${words.each}`} rows={[{
          key: data.years[yearIndex], label: data.years[yearIndex], on: true,
          parts: parts.map((part) => ({ ...part, value: part.key === "lump" ? lump : paid, short: percent(share(part.key === "lump" ? lump : paid, lump + paid)) })),
          tip: {
            context: `wartość grup JGP: ${formatPln(lump + paid)}`,
            lines: [
              `W ryczałcie: ${amountNote("lump")}`, `${words.Each}: ${amountNote("paid")}`,
              `Udział ryczałtu w latach: ${years.map((y) => {
                const split = lumpSplit(finance, y);
                return `${data.years[y]}\u00a0–\u00a0${percent(share(split.lump, split.lump + split.paid))}`;
              }).join(", ")}.`,
            ],
          },
        }]} />
        <h3 className={`${base.chartTitle} ${styles.wardTitle}`}>Oddziały od największej kwoty ({rows.length})</h3>
        <div className={styles.wardScroll}><WardBars hospital={data.key} rows={rows} onOpen={(code, element) => open({ kind: "ward", code }, element)} /></div>
      </div> : <div className={styles.wardPair}>
        <div>
          <h3 className={base.chartTitle}>Podział w latach</h3>
          <ShareBars labels ariaLabel="Wartość grup JGP w latach: w ryczałcie i za każdy pobyt" rows={years.map((y) => {
            const split = lumpSplit(finance, y);
            return {
              key: data.years[y], label: data.years[y], on: y === yearIndex,
              parts: parts.map((part) => ({ ...part, value: split[part.key], short: percent(share(split[part.key], split.lump + split.paid)) })),
            };
          })} />
        </div>
        <div>
          <h3 className={base.chartTitle}>{rows.length > WARDS_SHOWN ? "Największe oddziały" : "Oddziały"}</h3>
          <WardBars hospital={data.key} rows={rows.slice(0, WARDS_SHOWN)} onOpen={(code, element) => open({ kind: "ward", code }, element)} />
          {rows.length > WARDS_SHOWN ? <button type="button" className={card.more} aria-haspopup="dialog" onClick={(event) => open({ kind: "wards" }, event.currentTarget)}>Wszystkie oddziały ({rows.length})</button> : null}
        </div>
      </div>}
    </>}
  </section>;
}
