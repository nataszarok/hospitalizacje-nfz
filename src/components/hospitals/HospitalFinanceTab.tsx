"use client";

import Link from "next/link";
import { jgpProviderHref } from "@/lib/portalLinks";
import { Fragment, useMemo, useRef, useState } from "react";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { Sparkline } from "@/components/jgp/JgpCatalog";
import { BoxSet } from "@/components/BoxSet";
import { CHART_COLORS } from "@/lib/chartPalette";
import { formatPln, plnScale } from "@/lib/formatters";
import {
  FINANCE_BUCKETS, FINANCE_GROUPS, groupSums, lumpSplit, payShareText, planTotals, scopeLabel, sectionPayRows, sentenceCase, settledBucket, yearOverYear, levelGenitive, settledYears, wardRows, type FinanceChip,
  type FinanceGroup, type HospitalFinance, type WardRow,
} from "@/lib/hospitalFinance";
import { sectionTotals, type HospitalPageData } from "@/lib/hospitalPage";
import { JGP_SECTION_LABELS } from "@/lib/hospitalizationSummary";
import { plural } from "@/lib/jgpDescription";
import { YearStackBars, type StackPart } from "./YearStackBars";
import { YearIndexChart } from "./YearIndexChart";
import { JgpCodesDialog, type CodesView } from "./JgpCodesDialog";
import { PayShare } from "./PayShare";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import card from "./HospitalCard.module.css";
import styles from "./HospitalFinance.module.css";

const decimal = (value: number, digits = 1) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signedPct = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${decimal(Math.abs(value))}%`;
const pct = (value: number, digits = 0) => `${decimal(value, digits)}%`;
const lower = (text: string) => text.toLocaleLowerCase("pl-PL");

/** Kolory czterech grup pozycji umowy: ryczałt (granat), za wykonanie z JGP (jasny błękit), bez JGP (kreskowanie), poza leczeniem szpitalnym (najjaśniejszy). */
const GROUP_FILLS = [CHART_COLORS.dataStrong, CHART_COLORS.dataSoft, CHART_COLORS.dataSoft, CHART_COLORS.dataFaint];
const GROUP_SWATCH = [styles.swatchStrong, styles.swatchSoft, styles.hatch, styles.faint];
/** Jak NFZ płaci w grupie pozycji umowy (opis wiersza grupy w tabeli „Za co płaci NFZ?”). */
const GROUP_HOW = [
  "stała kwota za oddziały sieci, z dopłatami do wynagrodzeń; więcej pobytów nie daje więcej pieniędzy w tym roku",
  "za każdy pobyt w zakresach wyjętych z ryczałtu; zaćma, endoprotezy, dzieci i onkologia bez limitu",
  "za podanie leku, dobę SOR, cykl chemioterapii",
  "poradnie, badania, dializy, psychiatria, opieka paliatywna i długoterminowa, rehabilitacja, transport",
];
/** Rozliczenia grup JGP: ryczałt (ciemny) i za wykonanie (jasny). */
const PAY_PARTS = [{ key: "lump", label: "w zakresach ryczałtowych", fill: CHART_COLORS.dataStrong, dark: true }, { key: "paid", label: "za wykonanie", fill: CHART_COLORS.dataSoft }] as const;
/** Kody JGP w rozwinięciu wiersza. */
/** Udział za wykonanie, od którego oddział jest „w ryczałcie” (≤) albo „za wykonanie” (≥ 100 − próg). */
const FULL_SHARE = 5;

/**
 * Zakładka „Umowa NFZ” karty szpitala (`?widok=umowa`, docs/karta-szpitala.html): od ogółu do szczegółu — ile NFZ płaci w latach, za co płaci w roku karty,
 * ile grup JGP idzie przez ryczałt, jak NFZ płaci za oddziały i które sekcje JGP dają najwięcej pieniędzy.
 * Każda liczba stoi w jednym miejscu: przychody, wynik i marża są w zakładce „Finanse”; tu tylko udział umów NFZ w przychodach
 * ze sprzedaży. Kliknięcie słupka zmienia rok karty.
 */
export function HospitalFinanceTab({ data, finance, yearIndex, onYear }: {
  data: HospitalPageData; finance: HospitalFinance; yearIndex: number; onYear: (year: string) => void;
}) {
  return <>
    {finance.lumpIndex ? <LumpIndexSection data={data} finance={finance} yearIndex={yearIndex} onYear={onYear} /> : null}
    <MoneySection data={data} finance={finance} yearIndex={yearIndex} onYear={onYear} />
    <PaySection data={data} finance={finance} yearIndex={yearIndex} />
    <LumpSection data={data} finance={finance} yearIndex={yearIndex} onYear={onYear} />
    <WardPaySection data={data} finance={finance} yearIndex={yearIndex} />
    <SectionsPaySection data={data} finance={finance} yearIndex={yearIndex} />
    <Explain />
  </>;
}

/** Okno z pełną listą grup JGP sekcji: `open(widok, przycisk)` i element okna. Fokus wraca na przycisk, który je otworzył. */
function useCodesDialog(data: HospitalPageData, yearIndex: number) {
  const [view, setView] = useState<CodesView | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  return {
    open: (next: CodesView, button: HTMLElement) => { opener.current = button; setView(next); },
    dialog: view ? <JgpCodesDialog data={data} yearIndex={yearIndex} view={view} opener={opener} onClose={() => setView(null)} /> : null,
  };
}

type SectionProps = { data: HospitalPageData; finance: HospitalFinance; yearIndex: number };

/**
 * „Ile NFZ płaci szpitalowi?”: plan umów w latach według czterech grup i znacznik przychodów ze sprzedaży.
 * Boksy: umowy roku i ich udział w przychodach ze sprzedaży. Wynik i marża są w zakładce „Finanse” (link w boksie).
 */
function MoneySection({ data, finance, yearIndex, onYear }: SectionProps & { onYear: (year: string) => void }) {
  const totals = planTotals(finance);
  const year = data.years[yearIndex];
  const total = totals[yearIndex];
  const first = totals.findIndex((value) => value > 0);
  const last = totals.length - 1 - [...totals].reverse().findIndex((value) => value > 0);
  let jump = -1;
  for (let y = first + 1; y <= last; y++) if (jump < 0 || totals[y] - totals[y - 1] > totals[jump] - totals[jump - 1]) jump = y;
  // Przychody ze sprzedaży: ze sprawozdania z KRS (zakładka „Finanse”), gdy jest za ten rok; inaczej z dawnego pliku wyników.
  const revenues = statementRevenues(data, finance);
  const revenue = revenues[yearIndex];
  const reported = data.years.filter((_, y) => revenues[y] !== null);
  const previous = yearIndex > 0 ? totals[yearIndex - 1] : 0;
  const parts: StackPart[] = FINANCE_GROUPS.map((label, group) => ({
    key: String(group), label, fill: GROUP_FILLS[group], hatch: group === 2,
    values: data.years.map((_, y) => groupSums(finance.plan, y)[group]),
  }));
  return <section className={tabs.sec} aria-labelledby="s-umowy">
    <SectionHead id="s-umowy" question="Ile NFZ płaci szpitalowi?" context="Umowy w latach"
      helpLabel="Skąd są kwoty umów" help={[
        ["Umowy z NFZ", "— plan umów z aneksami (API NFZ „Umowy”), w czterech grupach według sposobu zapłaty."],
        "Sieć szpitali (PSZ) działa od października 2017 r., dlatego w 2017 r. ryczałt jest mały.",
        ["Znacznik roku", "— przychody ze sprzedaży ze sprawozdania finansowego (te same liczby co w zakładce „Finanse”). Bez dotacji i przychodów finansowych."],
        ["Umowy z NFZ / sprzedaż", "— plan umów podzielony przez przychody ze sprzedaży. Plan to nie wpływy: rozliczenie roku bywa wyższe albo niższe."],
        "Wynik, koszty i zobowiązania szpitala: zakładka „Finanse”.",
        "Kliknięcie słupka zmienia rok karty; szczegóły roku są w następnej sekcji.",
      ]} />
    {first >= 0 ? <p className={base.lead}>
      {last > first
        ? <>Od {data.years[first]} r. umowy z NFZ {totals[last] >= totals[first] ? "wzrosły" : "spadły"} <b>{decimal(totals[last] / totals[first])}×</b> (z {formatPln(totals[first])} w {data.years[first]} r.).</>
        : <>Umowy z NFZ są tylko za {data.years[first]} r.: <b>{formatPln(totals[first])}</b>.</>}
      {jump > 0 ? <> Największy skok: {data.years[jump]} r. (+{formatPln(totals[jump] - totals[jump - 1])}).</> : null}
    </p> : null}
    <BoxSet label="Kwoty roku" items={[
      { key: "plan", label: `Umowy z NFZ ${year}`, value: <b>{formatPln(total)}</b>, what: previous ? `${signedPct(((total - previous) / previous) * 100)} r/r` : "pierwszy rok w danych" },
      revenue ? { key: "share", label: "Umowy z NFZ / sprzedaż", value: <b>{pct((total / revenue) * 100)}</b>,
        what: `z ${formatPln(revenue)} sprzedaży` }
        : { key: "report", label: "Umowy z NFZ / sprzedaż", value: <b>—</b>, what: `brak sprawozdania za ${year} r.${reported.length ? `; jest za ${reported.join(", ")} r.` : ""}` },
    ]} />
    <YearStackBars
      years={data.years} parts={parts} selected={yearIndex} onYear={onYear} context={`Umowy z NFZ · ${data.name}`}
      marker={reported.length ? { label: "Przychody ze sprzedaży (sprawozdanie)", values: revenues } : undefined}
      ariaLabel="Umowy z NFZ w latach według sposobu zapłaty; kliknięcie roku zmienia rok karty"
    />
    <ul className={base.legend} aria-label="Legenda">
      {FINANCE_GROUPS.map((label, group) => <li key={label}><span className={`${base.swatch} ${GROUP_SWATCH[group]}`} aria-hidden />{label}</li>)}
      {reported.length ? <li><span className={`${base.swatch} ${styles.markerKey}`} aria-hidden />przychody ze sprzedaży (sprawozdanie)</li> : null}
    </ul>
  </section>;
}

/** Przychody ze sprzedaży w latach karty: sprawozdanie z KRS, a gdy go nie ma za rok — dawny plik wyników (`financial_results`). */
export function statementRevenues(data: HospitalPageData, finance: HospitalFinance): (number | null)[] {
  return data.years.map((year, y) => data.statement?.byYear[year]?.all.przychody_netto ?? finance.revenue[y]);
}

/** Różnica indeksów słowami: „o 20 pkt wolniej / szybciej niż średnia” albo „tak jak średnia”. */
function paceText(own: number, mean: number, group: string): string {
  const gap = Math.round(own - mean);
  if (Math.abs(gap) < 3) return `tak jak średnia szpitali ${group}`;
  return `o ${Math.abs(gap)} pkt ${gap > 0 ? "więcej" : "mniej"} niż średnia szpitali ${group}`;
}

/** Zmiana r/r ze znakiem i jednym miejscem po przecinku („+13,2% r/r”); bez wartości — pusty tekst. */
const changeText = (value: number | null) => value === null ? "" : ` · ${signedPct(value)} r/r`;

/**
 * „Jak rósł ryczałt?”: ryczałt PSZ szpitala w latach (2018 = 100) wobec średniej szpitali tego samego poziomu sieci i całej sieci.
 * Oś od roku bazowego (2017 r. to tylko 3 miesiące sieci). Dymek: kwota ryczałtu szpitala w roku i zmiana r/r każdej linii.
 */
function LumpIndexSection({ data, finance, yearIndex, onYear }: SectionProps & { onYear: (year: string) => void }) {
  const index = finance.lumpIndex!;
  const from = Math.max(0, data.years.indexOf(index.baseYear));
  const years = data.years.slice(from);
  const cut = <T,>(values: readonly T[]) => values.slice(from);
  const lines = [
    { key: "own", label: "Ten szpital", values: cut(index.own), tone: "primary" as const },
    { key: "level", label: `Średnia szpitali ${levelGenitive(index.level)}`, values: cut(index.levelMean), tone: "reference" as const },
    { key: "all", label: "Średnia sieci PSZ", values: cut(index.allMean), tone: "context" as const },
  ];
  const changes = lines.map((line) => yearOverYear(line.values));
  const amounts = cut(index.ownValues);
  const year = data.years[yearIndex];
  const own = index.own[yearIndex];
  const mean = index.levelMean[yearIndex];
  const levelName = levelGenitive(index.level);
  const hospitalsWord = (n: number) => `${n} ${plural(n, "szpital", "szpitale", "szpitali")}`;
  const tooltip = (y: number) => lines.map((line, i) => {
    const value = line.values[y];
    if (value === null) return <>{line.label}: brak</>;
    return <>{line.label}: <b>{Math.round(value)}</b>{i === 0 && amounts[y] ? ` · ${formatPln(amounts[y])}` : ""}{changeText(changes[i][y])}</>;
  });
  return <section className={tabs.sec} aria-labelledby="s-ryczalt-indeks">
    <SectionHead id="s-ryczalt-indeks" question="Jak rósł ryczałt?" context={`${index.baseYear} = 100`}
      helpLabel="Jak liczymy indeks ryczałtu" help={[
        ["Ryczałt", "— plan umowy z NFZ (API NFZ „Umowy”), pozycja „Ryczałt PSZ”."],
        ["Baza", `— ${index.baseYear} r., pierwszy pełny rok sieci (w 2017 r. sieć działała od października).`],
        ["Średnia", `— średnia indeksów szpitali z ryczałtem w ${index.baseYear} r.; każdy szpital waży tyle samo. Poziom sieci według bieżącego wykazu PSZ.`],
        "W dymku: kwota ryczałtu szpitala i zmiana r/r każdej linii.",
        "Spadek w 2021 r.: oddziały dziecięce wyjęte z ryczałtu (NFZ płaci za nie za każdy pobyt).",
      ]} />
    {own !== null && mean !== null && yearIndex > from ? <p className={base.lead}>
      W {year} r. indeks ryczałtu szpitala to <b>{Math.round(own)}</b> ({index.baseYear} = 100): {own >= 100 ? "wzrost" : "spadek"} o {Math.abs(Math.round(own - 100))}%.
      Średnia {index.levelCount[yearIndex]} {index.levelCount[yearIndex] === 1 ? "szpitala" : "szpitali"} {levelName}: <b>{Math.round(mean)}</b>, czyli ryczałt szpitala wzrósł {paceText(own, mean, levelName)}.
      Cała sieć: {index.allMean[yearIndex] === null ? "—" : Math.round(index.allMean[yearIndex]!)}.
    </p> : <p className={base.lead}>Ryczałt liczymy od {index.baseYear} r., pierwszego pełnego roku sieci szpitali. Wybierz późniejszy rok, żeby zobaczyć zmianę.</p>}
    <ul className={card.lineKey} aria-label="Linie wykresu">
      <li><span className={card.keySolid} aria-hidden />ten szpital</li>
      <li><span className={card.keyDot} aria-hidden />średnia szpitali {levelName} ({hospitalsWord(index.levelCount.at(-1) ?? 0)})</li>
      <li><span className={`${card.keyDot} ${styles.keyDash}`} aria-hidden />średnia całej sieci PSZ</li>
    </ul>
    <YearIndexChart
      years={years} selected={yearIndex - from} onYear={onYear} context={`Ryczałt PSZ, ${index.baseYear} = 100`} lines={lines} tooltipLines={tooltip}
      ariaLabel={`Wykres liniowy: ryczałt szpitala w latach (${index.baseYear} = 100) wobec średniej szpitali ${levelName} i całej sieci; kliknięcie roku zmienia rok karty`}
    />
  </section>;
}

/** „Za co płaci NFZ?”: cztery drogi pieniędzy i jedna tabela pozycji umowy (plan, rozliczenie grup JGP, limit, plan w latach). */
function PaySection({ data, finance, yearIndex }: SectionProps) {
  const codesDialog = useCodesDialog(data, yearIndex);
  const year = data.years[yearIndex];
  const [openGroups, setOpenGroups] = useState<Set<number>>(() => new Set([0, 1, 2, 3]));
  const [openBuckets, setOpenBuckets] = useState<Set<number>>(() => new Set());
  const plan = groupSums(finance.plan, yearIndex);
  const settled = groupSums(finance.settled, yearIndex);
  const total = plan.reduce((sum, value) => sum + value, 0) || 1;
  const hasSettled = settled[0] + settled[1] > 0;
  const firstSettled = settledYears(finance)[0];
  const settledFrom = firstSettled === undefined ? "2019" : data.years[firstSettled];
  // Największe grupy JGP pozycji umowy w roku (zagregowane podczas budowania).
  const groups = useMemo(() => new Map((finance.years[yearIndex]?.groups ?? []).map(([bucket, chips, count]) => [bucket, { chips, count }])), [finance, yearIndex]);
  const scale = plnScale(finance.plan.map((values) => values[yearIndex]));
  const toggle = (set: Set<number>, value: number) => { const next = new Set(set); if (next.has(value)) next.delete(value); else next.add(value); return next; };
  const settledCell = (group: FinanceGroup, value: number) => group >= 2 ? <span className={styles.na}>tylko plan</span> : !hasSettled ? <span className={styles.na}>od {settledFrom} r.</span> : value ? <b>{scale.format(value)}</b> : "—";
  const shares = FINANCE_GROUPS.map((name, group) => ({ name, share: (plan[group] / total) * 100 })).filter((g) => g.share >= 0.5);
  return <section className={tabs.sec} aria-labelledby="s-za-co">
    <SectionHead id="s-za-co" question="Za co płaci NFZ?" context={`Pozycje umowy, ${year}`}
      helpLabel="Jak czytać pozycje umowy" help={[
        ["Plan", "— API NFZ „Umowy” (kwota pozycji z aneksami)."],
        ["Rozliczenie", "— zestawienie świadczeń NFZ. Obejmuje tylko grupy JGP, dlatego leki, SOR, chemioterapia i świadczenia poza leczeniem szpitalnym mają sam plan."],
        ["Limit", "— stan według komunikatów NFZ i MZ. Gwiazdka (*): nie znaleźliśmy informacji o zniesieniu limitu."],
        "Kliknięcie grupy rozwija jej pozycje; kliknięcie pozycji pokazuje pozycje planu i grupy JGP.",
        "Pozycję umowy przypisujemy do grupy po kodzie produktu: ryczałt PSZ (03.0000.030.17), dopłaty (kody 999x), zakresy hospitalizacji (03.4xxx), programy lekowe, chemioterapia, SOR, poradnie (02.*), nocna opieka (01.*), rehabilitacja (05.*), transport (17.*).",
        "Rozliczone grupy JGP w zakresie bez osobnej kwoty w planie to wartość sprawozdana w ryczałcie, nie przelew.",
      ]} />
    <p className={base.lead}>
      Plan umowy na {year} r. według sposobu zapłaty: {shares.map((g, i) => <Fragment key={g.name}>{i ? ", " : ""}{g.name.charAt(0).toLocaleLowerCase("pl-PL") + g.name.slice(1)} <b>{pct(g.share)}</b></Fragment>)}.
      {hasSettled && plan[1] ? <> Za wykonanie NFZ rozliczył <b>{formatPln(settled[1])}</b>, czyli {pct((settled[1] / plan[1]) * 100)} planu tej grupy.</> : null}
      {hasSettled && settled[0] ? <> W ryczałcie szpital wykazał grupy JGP za {formatPln(settled[0])}: to miara pracy, nie przelew.</> : null}
    </p>
    <div className={`priority-table ${card.tableWrap}`}>
      <table className={`${base.table} sticky-head`}>
        <thead><tr>
          <th>Pozycja umowy</th>
          <th className={base.num}>Plan ({scale.unit})</th>
          <th className={base.num}>Rozliczone grupy JGP ({scale.unit})</th>
          <th className="col-p2">Limit</th>
          <th className="col-p3">Plan {data.years[0]}–{data.years.at(-1)}</th>
        </tr></thead>
        <tbody>
          {FINANCE_GROUPS.map((name, groupIndex) => {
            const group = groupIndex as FinanceGroup;
            // Pozycje z kwotą, która w jednostce tabeli nie zaokrągla się do zera (np. „0” mln zł).
            const visible = (value: number) => value > 0 && scale.format(value) !== "0";
            const rows = FINANCE_BUCKETS.map((bucket, i) => ({ bucket, i })).filter(({ bucket, i }) => bucket.group === group && (visible(finance.plan[i][yearIndex]) || visible(finance.settled[i][yearIndex])))
              .sort((a, b) => finance.plan[b.i][yearIndex] - finance.plan[a.i][yearIndex]);
            if (!rows.length) return null;
            const open = openGroups.has(group);
            return <Fragment key={name}>
              <tr className={styles.groupRow}>
                <td>
                  <button type="button" className={styles.rowButton} aria-expanded={open} onClick={() => setOpenGroups((set) => toggle(set, group))}>
                    <span className={styles.caret} aria-hidden>{open ? "▾" : "▸"}</span><span className={`${styles.groupSwatch} ${GROUP_SWATCH[group]}`} aria-hidden /><b>{name}</b>
                  </button>
                  <span className={styles.small}>{GROUP_HOW[group]} · {rows.length} {plural(rows.length, "pozycja", "pozycje", "pozycji")}</span>
                </td>
                <td className={base.num}><b>{scale.format(plan[group])}</b></td>
                <td className={base.num}>{settledCell(group, settled[group])}</td>
                <td className="col-p2" />
                <td className="col-p3" />
              </tr>
              {open ? rows.map(({ bucket, i }) => {
                const bucketOpen = openBuckets.has(i);
                const items = finance.items.filter(([b, y]) => b === i && y === yearIndex);
                const codes = group <= 1 ? groups.get(i) : undefined;
                return <Fragment key={bucket.key}>
                  <tr>
                    <td className={styles.indent}>
                      <button type="button" className={styles.rowButton} aria-expanded={bucketOpen} onClick={() => setOpenBuckets((set) => toggle(set, i))}>
                        <span className={styles.caret} aria-hidden>{bucketOpen ? "▾" : "▸"}</span><b>{bucket.name}</b>
                      </button>
                      <span className={styles.small}>{bucket.description}</span>
                    </td>
                    <td className={base.num}>{finance.plan[i][yearIndex] ? scale.format(finance.plan[i][yearIndex]) : "—"}</td>
                    <td className={base.num}>{settledCell(group, finance.settled[i][yearIndex])}</td>
                    <td className="col-p2"><span className={`${styles.limit} ${styles[`limit-${bucket.limit[0]}`]}`}>{bucket.limit[1]}</span></td>
                    <td className="col-p3"><Sparkline values={finance.plan[i].map((value) => value > 0 ? value : null)} /></td>
                  </tr>
                  {bucketOpen ? <>
                    {items.map(([, , nameIndex, value]) => <tr key={nameIndex} className={styles.sub}>
                      <td className={styles.indent2}>{sentenceCase(finance.names[nameIndex])}</td>
                      <td className={base.num}>{scale.format(value)}</td><td /><td className="col-p2" /><td className="col-p3" />
                    </tr>)}
                    {codes?.chips.length ? <tr className={styles.sub}><td colSpan={5} className={styles.indent2}>
                      <span className={styles.chips}>Największe grupy JGP{bucket.key === "ryczalt" ? " w ryczałcie" : ""}: <GroupChips data={data} chips={codes.chips} count={codes.count}
                        onMore={(button) => codesDialog.open({ title: bucket.name, keep: (scope, paid) => settledBucket(...finance.scopes[scope], paid) === i }, button)} /></span>
                    </td></tr> : null}
                  </> : null}
                </Fragment>;
              }) : null}
            </Fragment>;
          })}
        </tbody>
      </table>
    </div>
    {codesDialog.dialog}
  </section>;
}

/** Największe kody JGP jako linki do karty grupy z tym szpitalem, „+n” otwiera okno ze wszystkimi; `both`: grupy obecne w obu częściach oddziału (ryczałt i za wykonanie). */
function GroupChips({ data, chips, count, onMore }: { data: HospitalPageData; chips: FinanceChip[]; count: number; onMore: (button: HTMLElement) => void }) {
  return <>
    {chips.map(([code, thousands, both]) => <Link
      key={code}
      href={jgpProviderHref(code, data.key)}
      className={`${styles.chip} ${both ? styles.chipBoth : ""}`}
      title={`${code}: ${formatPln(thousands * 1000)}${both ? " · grupa także w drugiej części oddziału" : ""}`}
    >{code}</Link>)}
    {count > chips.length ? <button type="button" className={`${styles.chip} ${styles.chipMore}`} aria-haspopup="dialog" aria-label={`Pokaż wszystkie grupy JGP (${count})`} onClick={(event) => onMore(event.currentTarget)}>+{count - chips.length}</button> : null}
  </>;
}

/** Komunikat dla roku bez rozliczeń grup JGP (zestawienie świadczeń jest od 2019 r.). */
function NoSettlements({ year, from }: { year: string; from: string | null }) {
  return <p className={card.empty} role="status"><b>Brak rozliczeń grup JGP w {year} r.</b> Zestawienie świadczeń NFZ ma kwoty grup JGP {from ? `od ${from} r.` : "od 2019 r."} Wybierz późniejszy rok.</p>;
}

/** „Ile grup JGP idzie przez ryczałt?”: rozliczenia grup JGP w latach, w zakresach ryczałtowych i za wykonanie. */
function LumpSection({ data, finance, yearIndex, onYear }: SectionProps & { onYear: (year: string) => void }) {
  const shown = settledYears(finance);
  if (!shown.length) return null;
  const years = shown.map((y) => data.years[y]);
  const splits = shown.map((y) => lumpSplit(finance, y));
  const selected = shown.indexOf(yearIndex);
  const current = selected >= 0 ? splits[selected] : null;
  const first = splits[0];
  const parts: StackPart[] = PAY_PARTS.map((part) => ({ ...part, values: splits.map((split) => split[part.key]) }));
  const share = (split: { lump: number; paid: number }) => (split.paid / (split.lump + split.paid || 1)) * 100;
  return <section className={tabs.sec} aria-labelledby="s-ryczalt">
    <SectionHead id="s-ryczalt" question="Ile grup JGP idzie przez ryczałt?" context={`${years[0]}–${years.at(-1)}`}
      helpLabel="Jak dzielimy grupy JGP" help={[
        ["Podział", "— kod zakresu przy każdej grupie w zestawieniu świadczeń NFZ. Zakres z osobną kwotą w planie umowy = za wykonanie, pozostałe zakresy = ryczałt."],
        "Kliknięcie słupka zmienia rok karty.",
      ]} />
    {current ? <p className={base.lead}>
      W {data.years[yearIndex]} r. szpital wykazał grupy JGP za <b>{formatPln(current.lump + current.paid)}</b>. W zakresach ryczałtowych: <b>{formatPln(current.lump)}</b> ({pct(100 - share(current))}) —
      to miara pracy, ryczałt płaci swoją stałą kwotę. Za wykonanie: <b>{formatPln(current.paid)}</b> ({pct(share(current))}).
      {selected > 0 ? ` W ${years[0]} r. za wykonanie było ${pct(share(first))}.` : ""}
    </p> : <NoSettlements year={data.years[yearIndex]} from={years[0]} />}
    <YearStackBars
      years={years} parts={parts} selected={selected} onYear={onYear} percentLabels height={230} context="Rozliczenia grup JGP"
      ariaLabel="Rozliczenia grup JGP w latach: w zakresach ryczałtowych i za wykonanie; kliknięcie roku zmienia rok karty"
    />
    <ul className={base.legend} aria-label="Legenda">
      <li><span className={`${base.swatch} ${styles.swatchStrong}`} aria-hidden />w zakresach ryczałtowych (wartość sprawozdana)</li>
      <li><span className={`${base.swatch} ${styles.swatchSoft}`} aria-hidden />za wykonanie (finansowane odrębnie)</li>
    </ul>
  </section>;
}

/** „Jak NFZ płaci za oddziały?”: oddział (kod z zakresu umowy), kwota grup JGP, podział ryczałt / za wykonanie; rozwinięcie — zakresy i grupy JGP. */
function WardPaySection({ data, finance, yearIndex }: SectionProps) {
  const year = data.years[yearIndex];
  const rows = useMemo(() => wardRows(finance, yearIndex), [finance, yearIndex]);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const codesDialog = useCodesDialog(data, yearIndex);
  /** Okno grup JGP oddziału; `scope` = kod zakresu wybranego na start. */
  const wardCodes = (row: WardRow, button: HTMLElement, scope?: string) => {
    const scopes = row.scopes.map((item) => ({ index: finance.scopes.findIndex(([code]) => code === item.code), label: `${scopeLabel(item.name)} · ${item.paid ? "za wykonanie" : "ryczałt"} · ${item.code}`, code: item.code }));
    const own = new Set(scopes.map((item) => item.index));
    codesDialog.open({ title: row.name, scopes, scope: scopes.find((item) => item.code === scope)?.index, keep: (index) => own.has(index) }, button);
  };
  const first = settledYears(finance)[0];
  const scale = plnScale(rows.map((row) => row.lump + row.paid));
  const paidShare = (row: { lump: number; paid: number }) => (row.paid / (row.lump + row.paid || 1)) * 100;
  const lumpOnly = rows.filter((row) => paidShare(row) <= FULL_SHARE);
  const paidOnly = rows.filter((row) => paidShare(row) >= 100 - FULL_SHARE);
  const mixed = rows.length - lumpOnly.length - paidOnly.length;
  const example = rows.find((row) => paidShare(row) > FULL_SHARE && paidShare(row) < 100 - FULL_SHARE);
  const codesOf = (paid: boolean) => [...new Set(example?.scopes.filter((scope) => scope.paid === paid).flatMap((scope) => scope.chips.slice(0, 3).map(([code]) => code)))].slice(0, 4).join(", ");
  return <section className={tabs.sec} aria-labelledby="s-oddzialy-nfz">
    <SectionHead id="s-oddzialy-nfz" question="Jak NFZ płaci za oddziały?" context={`Oddziały, ${year}`}
      helpLabel="Jak czytać tabelę oddziałów" help={[
        ["Podział", "— pasek: ciemna część to ryczałt, jasna — za wykonanie. Na telefonie dotknij paska, żeby zobaczyć udziały."],
        ["R / W / obie", "— liczba grup JGP tylko w ryczałcie, tylko za wykonanie i w obu częściach oddziału."],
        "Oddział łączy się z zakresem NFZ przez kod resortowy (03.4450.260.02 → 4450); nazwa i łóżka z rejestru RPWDL.",
        ["Wszystkie grupy JGP", "— rozwiń oddział i otwórz listę z wartością każdej grupy. „+n” przy zakresie otwiera listę tego zakresu."],
        "Oddziały bez rozliczeń grupami JGP (np. intensywna terapia) nie mają wiersza.",
      ]} />
    {!rows.length ? <NoSettlements year={year} from={first === undefined ? null : data.years[first]} /> : <>
      <p className={base.lead}>
        W {year} r. {rows.length} {plural(rows.length, "oddział rozlicza", "oddziały rozliczają", "oddziałów rozlicza")} grupy JGP. Co najmniej 95% w ryczałcie: <b>{lumpOnly.length}</b> {plural(lumpOnly.length, "oddział", "oddziały", "oddziałów")},
        co najmniej 95% za wykonanie: <b>{paidOnly.length}</b>, mieszane: <b>{mixed}</b>.
        {example ? <> Przykład: <b>{lower(example.name)}</b> — {payShareText(paidShare(example))}: z {formatPln(example.lump + example.paid)} grup JGP {formatPln(example.paid)} NFZ zapłacił osobno ({codesOf(true)}), a {formatPln(example.lump)} to grupy w ryczałcie ({codesOf(false)}).</> : null}
      </p>
      <div className={`priority-table ${card.tableWrap}`}>
        <table className={`${base.table} sticky-head`}>
          <thead><tr>
            <th>Oddział</th>
            <th className={`${base.num} col-p3`}>Łóżka</th>
            <th className={base.num}>Grupy JGP ({scale.unit})</th>
            <th className={`${base.num} col-p2`}>Ryczałt</th>
            <th className={`${base.num} col-p2`}>Za wykonanie</th>
            <th>Podział</th>
            <th className={`${base.num} col-p3`}>Grupy JGP: R / W / obie</th>
          </tr></thead>
          <tbody>
            {rows.map((row) => {
              const isOpen = open.has(row.code);
              return <Fragment key={row.code}>
                <tr>
                  <td>
                    <button type="button" className={styles.rowButton} aria-expanded={isOpen} onClick={() => setOpen((set) => { const next = new Set(set); if (next.has(row.code)) next.delete(row.code); else next.add(row.code); return next; })}>
                      <span className={styles.caret} aria-hidden>{isOpen ? "▾" : "▸"}</span><b>{row.name}</b>
                    </button>
                    <span className={styles.small}>kod {row.code}{row.beds === null ? " · brak w RPWDL" : ""}</span>
                  </td>
                  <td className={`${base.num} col-p3`}>{row.beds ? row.beds : "—"}</td>
                  <td className={base.num}><b>{scale.format(row.lump + row.paid)}</b></td>
                  <td className={`${base.num} col-p2`}>{row.lump ? scale.format(row.lump) : "—"}</td>
                  <td className={`${base.num} col-p2`}>{row.paid ? scale.format(row.paid) : "—"}</td>
                  <td><PayShare paid={row.paid} total={row.lump + row.paid} /></td>
                  <td className={`${base.num} col-p3`}>{row.onlyLump} / {row.onlyPaid} / {row.both}</td>
                </tr>
                {isOpen ? <tr className={styles.sub}><td colSpan={7} className={styles.indent}>
                  <button type="button" className={styles.codesButton} aria-haspopup="dialog" onClick={(event) => wardCodes(row, event.currentTarget)}>
                    Wszystkie grupy JGP oddziału z kwotami ({row.onlyLump + row.onlyPaid + row.both})
                  </button>
                </td></tr> : null}
                {isOpen ? row.scopes.map((scope) => <tr key={`${scope.code}-${scope.paid}`} className={styles.sub}>
                  <td className={styles.indent}>
                    <span className={`${card.pay} ${scope.paid ? card.payOut : card.payLump}`}>{scope.paid ? "za każdy pobyt" : "ryczałt sieci"}</span> {scopeLabel(scope.name)}
                    <span className={styles.small}>zakres {scope.code}</span>
                  </td>
                  <td className={`${base.num} col-p3`} />
                  <td className={base.num}>{scale.format(scope.value)}</td>
                  <td className={`${base.num} col-p2`}>{scope.paid ? "" : scale.format(scope.value)}</td>
                  <td className={`${base.num} col-p2`}>{scope.paid ? scale.format(scope.value) : ""}</td>
                  <td colSpan={2}><span className={styles.chips}><GroupChips data={data} chips={scope.chips} count={scope.groups} onMore={(button) => wardCodes(row, button, scope.code)} /></span></td>
                </tr>) : null}
              </Fragment>;
            })}
          </tbody>
        </table>
      </div>
      <ul className={base.legend} aria-label="Legenda">
        <li><span className={`${card.pay} ${card.payLump}`}>ryczałt</span>zakres w ryczałcie sieci</li>
        <li><span className={`${card.pay} ${card.payOut}`}>za wykonanie</span>zakres z osobną kwotą w umowie</li>
        <li><span className={`${styles.chip} ${styles.chipBoth}`}>M13</span>ta sama grupa JGP w obu częściach oddziału</li>
      </ul>
    </>}
    {codesDialog.dialog}
  </section>;
}

/** Pozycja kwoty za pobyt na skali od ¼× do 4× (środek = średnia szpitala). */
const indexPosition = (value: number) => 50 + (Math.max(-2, Math.min(2, Math.log2(value))) / 2) * 50;
/** Sekcja z kwotą za pobyt ≥ tylu razy średnia = „droższy”, ≤ odwrotności = „tańszy”. */
const INDEX_HIGH = 1.15;
const INDEX_LOW = 0.87;
/** Sekcje z co najmniej tyloma hospitalizacjami w zdaniu o najdroższym i najtańszym pobycie. */
const INDEX_MIN_HOSP = 100;

/** „Gdzie są pieniądze?”: sekcje JGP — kwota, udziały w kwocie i w pobytach, ryczałt / za wykonanie, kwota za pobyt wobec średniej szpitala. */
function SectionsPaySection({ data, finance, yearIndex }: SectionProps) {
  const year = data.years[yearIndex];
  const rows = useMemo(() => {
    const totals = sectionTotals(data.groups, data.years);
    return sectionPayRows(finance, yearIndex, new Map([...totals].map(([letter, values]) => [letter, values[yearIndex]])));
  }, [data, finance, yearIndex]);
  const codesDialog = useCodesDialog(data, yearIndex);
  const first = settledYears(finance)[0];
  const scale = plnScale(rows.map((row) => row.value));
  const label = (letter: string) => JGP_SECTION_LABELS[letter] ?? "inne";
  const byIndex = rows.filter((row) => row.hospitalizations >= INDEX_MIN_HOSP).sort((a, b) => b.index - a.index);
  const mostlyPaid = rows.filter((row) => row.paid / (row.value || 1) >= 0.8).map((row) => row.letter);
  return <section className={tabs.sec} aria-labelledby="s-sekcje-nfz">
    <SectionHead id="s-sekcje-nfz" question="Gdzie są pieniądze?" context={`Sekcje JGP, ${year}`}
      helpLabel="Jak czytać kwoty sekcji" help={[
        ["Grupy JGP sekcji", "— kliknij wiersz, żeby zobaczyć jej grupy od największej kwoty."],
        ["Kwota", "— rozliczenia NFZ za grupy JGP sekcji. To przychód, nie zysk: kosztów leczenia nikt nie publikuje."],
        ["Pobyt wobec średniej", "— ile NFZ płaci za jeden pobyt w sekcji w porównaniu ze średnim pobytem w tym szpitalu (1,0× = średnio). Wynika z wyceny grup, długości pobytu i zabiegów."],
        ["Ryczałt / za wykonanie", "— pasek: ciemna część to ryczałt, jasna — za wykonanie. Na telefonie dotknij paska, żeby zobaczyć udziały."],
      ]} />
    {!rows.length ? <NoSettlements year={year} from={first === undefined ? null : data.years[first]} /> : <>
      <p className={base.lead}>
        Najwięcej pieniędzy daje <b>{lower(label(rows[0].letter))}</b>: {formatPln(rows[0].value)}, czyli {pct(rows[0].valueShare)} kwoty przy {pct(rows[0].hospShare)} pobytów.
        {byIndex.length > 1 ? <> Najdroższy pobyt: <b>{lower(label(byIndex[0].letter))}</b> ({decimal(byIndex[0].index)}× średniej). Najtańszy: <b>{lower(label(byIndex.at(-1)!.letter))}</b> ({decimal(byIndex.at(-1)!.index)}×).</> : null}
        {mostlyPaid.length ? <> Co najmniej 80% za wykonanie: <b>{mostlyPaid.join(", ")}</b>; w pozostałych sekcjach przeważa ryczałt.</> : null}
      </p>
      <div className={`priority-table ${card.tableWrap}`}>
        <table className={`${base.table} sticky-head`}>
          <thead><tr>
            <th>Sekcja JGP</th>
            <th className={base.num}>Kwota NFZ ({scale.unit})</th>
            <th className={`${base.num} col-p2`}>Udział w kwocie</th>
            <th className={`${base.num} col-p2`}>Udział w pobytach</th>
            <th>Ryczałt / za wykonanie</th>
            <th className="col-p2">Pobyt wobec średniej</th>
          </tr></thead>
          <tbody>
            {rows.map((row) => {
              const tone = row.index >= INDEX_HIGH ? CHART_COLORS.signal : row.index <= INDEX_LOW ? CHART_COLORS.data : CHART_COLORS.textSecondary;
              const word = row.index >= INDEX_HIGH ? "droższy" : row.index <= INDEX_LOW ? "tańszy" : "średni";
              const [a, b] = [indexPosition(1), indexPosition(row.index)];
              const openCodes = (button: HTMLElement) => codesDialog.open({ title: `${row.letter} ${label(row.letter)}`, hospitalizations: true, keep: (_scope, _paid, code) => code[0] === row.letter }, button);
              // Cały wiersz otwiera okno; klawiatura i czytnik ekranu używają przycisku z nazwą sekcji (fokus wraca na niego).
              return <tr key={row.letter} className={styles.sectionRow} onClick={(event) => {
                if (!(event.target as HTMLElement).closest("button, a, [role=dialog]")) openCodes(event.currentTarget.querySelector("button")!);
              }}>
                <td>
                  <button type="button" className={styles.sectionButton} aria-haspopup="dialog" aria-label={`${row.letter} ${label(row.letter)}: pokaż grupy JGP`} onClick={(event) => openCodes(event.currentTarget)}>
                    <b>{row.letter}</b> {label(row.letter)}{/* Twarda spacja: strzałka nie zostaje sama w nowej linii. */}<span className={styles.sectionMore} aria-hidden>{"\u00a0›"}</span>
                  </button>
                  <span className={styles.small}>{row.hospitalizations.toLocaleString("pl-PL")} hosp.</span>
                </td>
                <td className={base.num}><span className={styles.inbar} aria-hidden><i style={{ width: `${(row.value / rows[0].value) * 100}%` }} /></span><b>{scale.format(row.value)}</b></td>
                <td className={`${base.num} col-p2`}>{pct(row.valueShare, 1)}</td>
                <td className={`${base.num} col-p2`}>{pct(row.hospShare, 1)}</td>
                <td><PayShare paid={row.paid} total={row.value} /></td>
                <td className="col-p2"><span className={styles.idx} title={`Kwota za pobyt: ${decimal(row.index)}× średniej szpitala`}>
                  <span className={styles.idxBar} aria-hidden><i className={styles.mid} /><i style={{ left: `${Math.min(a, b)}%`, width: `${Math.abs(b - a)}%`, background: tone }} /></span>
                  <b style={{ color: tone }}>{decimal(row.index)}×</b> <small>{word}</small>
                </span></td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </>}
    {codesDialog.dialog}
  </section>;
}

/** „Jak czytać kwoty na tej karcie?”: słownik pojęć. */
function Explain() {
  return <section className={tabs.sec} aria-label="Jak czytać kwoty">
    <details className={styles.explain}>
      <summary>Jak czytać kwoty na tej karcie?</summary>
      <dl>
        <dt>Ryczałt sieci szpitali (PSZ)</dt><dd>Stała kwota na okres rozliczeniowy za leczenie w oddziałach, z którymi szpital wszedł do sieci. Więcej pacjentów w tym roku nie daje więcej pieniędzy w tym roku. Wpływa na ryczałt w kolejnych okresach.</dd>
        <dt>Finansowane odrębnie (za wykonanie)</dt><dd>Świadczenia, za które NFZ płaci za każdy pobyt, często bez limitu: zaćma, endoprotezy, kardiologia inwazyjna, onkologia, porody i noworodki III poziomu, leczenie dzieci.</dd>
        <dt>Wartość sprawozdana</dt><dd>Wycena grup JGP, które szpital wykazał NFZ. W oddziałach na ryczałcie to miara pracy, nie przelew.</dd>
        <dt>Plan umowy a rozliczenie</dt><dd>Plan (API NFZ „Umowy”) to kwota umowy z aneksami. Rozliczenie (zestawienie świadczeń NFZ) to wartość wykazanych świadczeń. Liczby się różnią, bo mierzą co innego.</dd>
        <dt>Limit</dt><dd>„Bez limitu”: NFZ płaci także ponad kwotę umowy. Dotyczy zaćmy, TK i MR (od kwietnia 2019 r.), endoprotezoplastyki (od 2019 r.), świadczeń dla dzieci do 18 lat (od 2021 r.) i onkologii z kartą DiLO. Gwiazdka (*): nie znaleźliśmy informacji o zniesieniu limitu.</dd>
        <dt>Ta sama grupa, dwa sposoby</dt><dd>Grupa JGP bywa w ryczałcie albo poza nim. Decyduje zakres: wiek pacjenta (poniżej 18 lat), rozpoznanie nowotworu, poziom oddziału.</dd>
      </dl>
    </details>
  </section>;
}
