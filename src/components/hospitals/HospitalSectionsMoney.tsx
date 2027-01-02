"use client";

import { useMemo, useRef, useState } from "react";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { useCompactPhone } from "@/components/CompactPhone";
import { PAY_WORDS as words } from "@/lib/contractWords";
import { formatPln, plnScale } from "@/lib/formatters";
import { sectionPayGroups, sectionPayRows, type HospitalFinance, type SectionPayRow } from "@/lib/hospitalFinance";
import { sectionTotals, type HospitalPageData } from "@/lib/hospitalPage";
import { JGP_SECTION_LABELS } from "@/lib/hospitalizationSummary";
import { JgpCodesDialog, type CodesView } from "./JgpCodesDialog";
import { PayShare } from "./PayShare";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import { MoreRows } from "@/components/MoreButton";
import card from "./HospitalCard.module.css";
import styles from "./HospitalFinance.module.css";

const decimal = (value: number, digits = 1) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (value: number, digits = 0) => `${decimal(value, digits)}%`;
const lower = (text: string) => text.toLocaleLowerCase("pl-PL");

/** Sekcje z co najmniej tyloma hospitalizacjami w zdaniu o największej i najmniejszej średniej kwocie. */
const INDEX_MIN_HOSP = 100;

/** Sekcje widoczne przed „Pokaż wszystkie”. */
const SECTIONS_SHOWN = 8;

/**
 * „Gdzie są pieniądze?” w zakładce „Działalność”: sekcje JGP — kwota, udziały w kwocie i w pobytach, ryczałt / za pacjenta i średnia
 * kwota na pacjenta. Obok „Co leczy?” (te same sekcje według pobytów) i „Za ile leczy?” (grupy sekcji).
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
  const compact = useCompactPhone();
  const opener = useRef<HTMLElement | null>(null);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, SECTIONS_SHOWN);
  const scale = plnScale(rows.map((row) => row.value));
  /** Średnia kwota na jeden pobyt: sekcji i całego szpitala (tys. zł). */
  const average = (value: number, hospitalizations: number) => `${decimal(value / hospitalizations / 1000)} tys. zł`;
  const sum = (get: (row: SectionPayRow) => number) => rows.reduce((all, row) => all + get(row), 0);
  const topAverage = Math.max(...rows.map((row) => row.value / row.hospitalizations));
  const label = (letter: string) => JGP_SECTION_LABELS[letter] ?? "inne";
  const byIndex = rows.filter((row) => row.hospitalizations >= INDEX_MIN_HOSP).sort((a, b) => b.index - a.index);
  const pay = sectionPayGroups(rows);
  return <section className={tabs.sec} aria-labelledby="s-sekcje-nfz">
    <SectionHead id="s-sekcje-nfz" question="Gdzie są pieniądze?" context={`Sekcje JGP, ${year}`}
      helpLabel="Jak czytać kwoty sekcji" help={[
        ["Wartość", "— grupy JGP sekcji według cennika NFZ. To nie zysk: dane NFZ nie podają kosztów leczenia. W ryczałcie to miara pracy, nie przelew."],
        ["Średnio na pacjenta", "— kwota sekcji podzielona przez liczbę pobytów w szpitalu. Pacjent, który wraca, liczy się ponownie. Kwota zależy od wyceny grup JGP, np. operacja ma wyższą wycenę niż obserwacja."],
        [`Ryczałt / ${words.short}`, `— pasek: ciemna część to ryczałt (stała kwota na rok), jasna — zapłata ${words.each}. Dotknięcie paska pokazuje udziały.`],
        "Wybierz wiersz, żeby zobaczyć grupy JGP sekcji od największej kwoty.",
      ]} />
      {compact ? <p className={base.lead}>
        W {year} r. najwięcej daje <b>{lower(label(rows[0].letter))}</b>: {formatPln(rows[0].value)} ({pct(rows[0].valueShare)} kwoty, {pct(rows[0].hospShare)} pobytów).
        {byIndex.length > 1 ? <> Średnio na pacjenta: <b>{average(sum((row) => row.value), sum((row) => row.hospitalizations))}</b>, od {decimal(byIndex.at(-1)!.value / byIndex.at(-1)!.hospitalizations / 1000)} ({lower(label(byIndex.at(-1)!.letter))}) do {decimal(byIndex[0].value / byIndex[0].hospitalizations / 1000)} ({lower(label(byIndex[0].letter))}).</> : null}
      </p> : <p className={base.lead}>
        Najwięcej pieniędzy daje <b>{lower(label(rows[0].letter))}</b>: {formatPln(rows[0].value)}, czyli {pct(rows[0].valueShare)} kwoty przy {pct(rows[0].hospShare)} pobytów.
        {byIndex.length > 1 ? <> Leczenie jednego pacjenta jest warte średnio {average(sum((row) => row.value), sum((row) => row.hospitalizations))}. Najwięcej: <b>{lower(label(byIndex[0].letter))}</b> ({average(byIndex[0].value, byIndex[0].hospitalizations)}). Najmniej: <b>{lower(label(byIndex.at(-1)!.letter))}</b> ({average(byIndex.at(-1)!.value, byIndex.at(-1)!.hospitalizations)}).</> : null}
        {pay.paid.length ? <> Co najmniej 80% {words.each}: <b>{pay.paid.join(", ")}</b>.{pay.mixed.length ? <> Od 50% do 80%: <b>{pay.mixed.join(", ")}</b>.</> : null}{pay.lump.length ? " W pozostałych sekcjach przeważa ryczałt." : null}</> : null}
      </p>}
      <ul className={card.payKey} aria-label="Kolory paska"><li><i className={styles.swatchStrong} aria-hidden />ryczałt</li><li><i className={styles.swatchSoft} aria-hidden />{words.each}</li></ul>
      <div className={`priority-table ${card.tableWrap}`}>
        <table className={`${base.table} sticky-head`}>
          <thead><tr>
            <th>Sekcja JGP</th>
            <th className={base.num}>Wartość ({scale.unit})</th>
            <th className={`${base.num} col-p2`}>Udział w kwocie</th>
            <th className={`${base.num} col-p2`}>Udział w pobytach</th>
            <th>Ryczałt / {words.short}</th>
            <th className={`${base.num} col-p2`}>Średnio na pacjenta (tys. zł)</th>
          </tr></thead>
          <tbody>
            {shown.map((row) => {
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
                <td><PayShare paid={row.paid} total={row.value} /></td>
                <td className={`${base.num} col-p2`}><span className={styles.inbar} aria-hidden><i style={{ width: `${(row.value / row.hospitalizations / topAverage) * 100}%` }} /></span><span className={styles.averageValue}>{decimal(row.value / row.hospitalizations / 1000)}</span></td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    <MoreRows initial={SECTIONS_SHOWN} shown={all ? rows.length : SECTIONS_SHOWN} total={rows.length} words={["sekcje", "sekcji"]} wideClass={card.more} onChange={(shown) => setAll(shown >= rows.length)} />
    {view ? <JgpCodesDialog data={data} yearIndex={yearIndex} view={view} opener={opener} onClose={() => setView(null)} /> : null}
  </section>;
}
