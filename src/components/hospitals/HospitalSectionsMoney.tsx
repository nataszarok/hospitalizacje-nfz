"use client";

import { useMemo, useRef, useState } from "react";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { CHART_COLORS } from "@/lib/chartPalette";
import { isContractTrial, payWords } from "@/lib/contractTrial";
import { formatPln, plnScale } from "@/lib/formatters";
import { sectionPayRows, type HospitalFinance, type SectionPayRow } from "@/lib/hospitalFinance";
import { sectionTotals, type HospitalPageData } from "@/lib/hospitalPage";
import { JGP_SECTION_LABELS } from "@/lib/hospitalizationSummary";
import { JgpCodesDialog, type CodesView } from "./JgpCodesDialog";
import { PayShare } from "./PayShare";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import card from "./HospitalCard.module.css";
import styles from "./HospitalFinance.module.css";

const decimal = (value: number, digits = 1) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (value: number, digits = 0) => `${decimal(value, digits)}%`;
const lower = (text: string) => text.toLocaleLowerCase("pl-PL");

/** Pozycja kwoty za pobyt na skali od ¼× do 4× (środek = średnia szpitala). */
const indexPosition = (value: number) => 50 + (Math.max(-2, Math.min(2, Math.log2(value))) / 2) * 50;
/** Sekcja z kwotą za pobyt ≥ tylu razy średnia = „droższy”, ≤ odwrotności = „tańszy”. */
const INDEX_HIGH = 1.15;
const INDEX_LOW = 0.87;
/** Sekcje z co najmniej tyloma hospitalizacjami w zdaniu o najdroższym i najtańszym pobycie. */
const INDEX_MIN_HOSP = 100;

/** Sekcje widoczne przed „Pokaż wszystkie”. */
const SECTIONS_SHOWN = 8;

/**
 * „Gdzie są pieniądze?” w zakładce „Działalność”: sekcje JGP — kwota, udziały w kwocie i w pobytach, ryczałt / za pobyt, kwota za pobyt
 * wobec średniej szpitala. Obok „Co leczy?” (te same sekcje według pobytów) i „Za ile leczy?” (grupy sekcji).
 * Rok bez rozliczeń grup JGP (przed 2019) — bez sekcji.
 */
export function SectionsMoneySection({ data, finance, yearIndex }: { data: HospitalPageData; finance: HospitalFinance; yearIndex: number }) {
  const year = data.years[yearIndex];
  const rows = useMemo(() => {
    const totals = sectionTotals(data.groups, data.years);
    return sectionPayRows(finance, yearIndex, new Map([...totals].map(([letter, values]) => [letter, values[yearIndex]])));
  }, [data, finance, yearIndex]);
  const [view, setView] = useState<CodesView | null>(null);
  const [all, setAll] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, SECTIONS_SHOWN);
  const scale = plnScale(rows.map((row) => row.value));
  const trial = isContractTrial(data.key), words = payWords(data.key);
  /** Średnia kwota na jeden pobyt: sekcji i całego szpitala (tys. zł). */
  const average = (value: number, hospitalizations: number) => `${decimal(value / hospitalizations / 1000)} tys. zł`;
  const sum = (get: (row: SectionPayRow) => number) => rows.reduce((all, row) => all + get(row), 0);
  const topAverage = Math.max(...rows.map((row) => row.value / row.hospitalizations));
  const label = (letter: string) => JGP_SECTION_LABELS[letter] ?? "inne";
  const byIndex = rows.filter((row) => row.hospitalizations >= INDEX_MIN_HOSP).sort((a, b) => b.index - a.index);
  const mostlyPaid = rows.filter((row) => row.paid / (row.value || 1) >= 0.8).map((row) => row.letter);
  return <section className={tabs.sec} aria-labelledby="s-sekcje-nfz">
    <SectionHead id="s-sekcje-nfz" question="Gdzie są pieniądze?" context={`Sekcje JGP, ${year}`}
      helpLabel="Jak czytać kwoty sekcji" help={[
        ["Grupy JGP sekcji", "— kliknij wiersz, żeby zobaczyć jej grupy od największej kwoty."],
        ["Kwota", "— rozliczenia NFZ za grupy JGP sekcji. To przychód, nie zysk: kosztów leczenia nikt nie publikuje."],
        trial ? ["Średnio na pacjenta", "— kwota sekcji podzielona przez liczbę pobytów w szpitalu. Pacjent, który wraca, liczy się ponownie. To wartość leczenia według cennika NFZ: w ryczałcie nie jest przelewem. Kwota zależy od wyceny grup JGP, np. operacja kosztuje więcej niż obserwacja."]
          : ["Pobyt wobec średniej", "— ile NFZ płaci za jeden pobyt w sekcji w porównaniu ze średnim pobytem w tym szpitalu (1,0× = średnio). Wynika z wyceny grup, długości pobytu i zabiegów."],
        [`Ryczałt / ${words.short}`, `— pasek: ciemna część to ryczałt (stała kwota na rok), jasna — zapłata ${words.each}. Na telefonie dotknij paska, żeby zobaczyć udziały.`],
      ]} />
      <p className={base.lead}>
        Najwięcej pieniędzy daje <b>{lower(label(rows[0].letter))}</b>: {formatPln(rows[0].value)}, czyli {pct(rows[0].valueShare)} kwoty przy {pct(rows[0].hospShare)} pobytów.
        {trial && byIndex.length > 1 ? <> Leczenie jednego pacjenta jest warte średnio {average(sum((row) => row.value), sum((row) => row.hospitalizations))}. Najwięcej: <b>{lower(label(byIndex[0].letter))}</b> ({average(byIndex[0].value, byIndex[0].hospitalizations)}). Najmniej: <b>{lower(label(byIndex.at(-1)!.letter))}</b> ({average(byIndex.at(-1)!.value, byIndex.at(-1)!.hospitalizations)}).</>
          : byIndex.length > 1 ? <> Najdroższy pobyt: <b>{lower(label(byIndex[0].letter))}</b> ({decimal(byIndex[0].index)}× średniej). Najtańszy: <b>{lower(label(byIndex.at(-1)!.letter))}</b> ({decimal(byIndex.at(-1)!.index)}×).</> : null}
        {mostlyPaid.length ? <> Co najmniej 80% {words.each}: <b>{mostlyPaid.join(", ")}</b>; w pozostałych sekcjach przeważa ryczałt.</> : null}
      </p>
      <div className={`priority-table ${card.tableWrap}`}>
        <table className={`${base.table} sticky-head`}>
          <thead><tr>
            <th>Sekcja JGP</th>
            <th className={base.num}>Wartość ({scale.unit})</th>
            <th className={`${base.num} col-p2`}>Udział w kwocie</th>
            <th className={`${base.num} col-p2`}>Udział w pobytach</th>
            <th>Ryczałt / {words.short}</th>
            {trial ? <th className={`${base.num} col-p2`}>Średnio na pacjenta (tys. zł)</th> : <th className="col-p2">Pobyt wobec średniej</th>}
          </tr></thead>
          <tbody>
            {shown.map((row) => {
              const tone = row.index >= INDEX_HIGH ? CHART_COLORS.signal : row.index <= INDEX_LOW ? CHART_COLORS.data : CHART_COLORS.textSecondary;
              const word = row.index >= INDEX_HIGH ? "droższy" : row.index <= INDEX_LOW ? "tańszy" : "średni";
              const [a, b] = [indexPosition(1), indexPosition(row.index)];
              const openCodes = (button: HTMLElement) => { opener.current = button; setView({ title: `${row.letter} ${label(row.letter)}`, hospitalizations: true, keep: (_scope, _paid, code) => code[0] === row.letter }); };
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
                <td><PayShare paid={row.paid} total={row.value} hospital={data.key} /></td>
                {trial ? <td className={`${base.num} col-p2`}><span className={styles.inbar} aria-hidden><i style={{ width: `${(row.value / row.hospitalizations / topAverage) * 100}%` }} /></span><span className={styles.averageValue}>{decimal(row.value / row.hospitalizations / 1000)}</span></td>
                : <td className="col-p2"><span className={styles.idx} title={`Kwota za pobyt: ${decimal(row.index)}× średniej szpitala`}>
                  <span className={styles.idxBar} aria-hidden><i className={styles.mid} /><i style={{ left: `${Math.min(a, b)}%`, width: `${Math.abs(b - a)}%`, background: tone }} /></span>
                  <b style={{ color: tone }}>{decimal(row.index)}×</b> <small>{word}</small>
                </span></td>}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    {rows.length > SECTIONS_SHOWN ? <button type="button" className={card.more} onClick={() => setAll((value) => !value)}>{all ? "Pokaż mniej" : `Pokaż wszystkie (${rows.length})`}</button> : null}
    {view ? <JgpCodesDialog data={data} yearIndex={yearIndex} view={view} opener={opener} onClose={() => setView(null)} /> : null}
  </section>;
}
