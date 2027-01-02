"use client";

import Link from "next/link";
import { useState, type RefObject } from "react";
import { FinanceBarRows, percent, changePercent } from "@/components/finance/FinanceCharts";
import { FinanceStackBars } from "@/components/finance/FinanceStackBars";
import { FinanceYearRows } from "@/components/finance/FinanceYearRows";
import { useCompactPhone } from "@/components/CompactPhone";
import { MoreButton } from "@/components/MoreButton";
import { Dialog } from "@/components/portal/Dialog";
import { CHART_COLORS } from "@/lib/chartPalette";
import { dialogMoney as money, PAY_WORDS as words } from "@/lib/contractWords";
import { formatPln } from "@/lib/formatters";
import {
  FINANCE_BUCKETS, groupSums, planTotals, scopeLabel, sentenceCase, settledBucket, settledYears, wardRows, type FinanceChip, type FinanceGroup, type HospitalFinance, type WardRow,
} from "@/lib/hospitalFinance";
import type { HospitalPageData } from "@/lib/hospitalPage";
import { jgpProviderHref } from "@/lib/portalLinks";
import { JgpCodesDialog, type CodesView } from "./JgpCodesDialog";
import base from "@/components/jgp/JgpPage.module.css";
import card from "./HospitalCard.module.css";
import styles from "./HospitalFinance.module.css";

/** Kolory czterech sposobów zapłaty (`FINANCE_GROUPS`), jedne w całej zakładce: leczenie szpitalne błękitami, reszta skalą neutralną. */
export const WAY_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.dataSoft, CHART_COLORS.dataMid, CHART_COLORS.dataNeutral];

/** Co pokazuje okno: pozycje umowy, jedna pozycja, jeden oddział, grupy JGP. */
export type ContractView =
  | { kind: "positions" }
  | { kind: "position"; bucket: number }
  | { kind: "ward"; code: string }
  | { kind: "codes"; codes: CodesView };

type ViewProps = { data: HospitalPageData; finance: HospitalFinance; yearIndex: number; go: (view: ContractView) => void };

/**
 * Szczegóły umowy z NFZ w oknie. Przejście głębiej (pozycja → grupy JGP) zmienia treść okna, „Wróć” cofa o jeden krok;
 * zamknięcie oddaje fokus elementowi, który otworzył pierwsze okno.
 */
export function ContractDialog({ data, finance, yearIndex, start, opener, onClose }: {
  data: HospitalPageData; finance: HospitalFinance; yearIndex: number; start: ContractView; opener: RefObject<HTMLElement | null>; onClose: () => void;
}) {
  const [stack, setStack] = useState<ContractView[]>([start]);
  const view = stack.at(-1)!;
  const year = data.years[yearIndex];
  const onBack = stack.length > 1 ? () => setStack((views) => views.slice(0, -1)) : undefined;
  const props = { data, finance, yearIndex, go: (next: ContractView) => setStack((views) => [...views, next]) };
  if (view.kind === "codes") return <JgpCodesDialog data={data} yearIndex={yearIndex} view={view.codes} opener={opener} onClose={onClose} onBack={onBack} />;
  const ward = view.kind === "ward" ? wardRows(finance, yearIndex).find((row) => row.code === view.code) : undefined;
  const title = view.kind === "positions" ? `Wszystkie pozycje umowy, ${year}`
    : view.kind === "position" ? `${FINANCE_BUCKETS[view.bucket].name}, ${year}`
    : `${ward?.name ?? "Oddział"}, ${year}`;
  // Klucz: nowy widok to nowe okno (fokus na „Zamknij”, treść od góry).
  return <Dialog key={stack.length} title={title} onClose={onClose} onBack={onBack} returnFocus={opener}>
    {view.kind === "positions" ? <Positions {...props} />
      : view.kind === "position" ? <Position {...props} bucket={view.bucket} />
      : ward ? <Ward {...props} row={ward} /> : null}
  </Dialog>;
}

/** Przychody z leczenia w latach karty: sprawozdanie z KRS, a gdy go nie ma za rok — dawny plik wyników (`financial_results`). */
export function statementRevenues(data: HospitalPageData, finance: HospitalFinance): (number | null)[] {
  return data.years.map((year, y) => data.statement?.byYear[year]?.all.przychody_netto ?? finance.revenue[y]);
}

/** Liczby roku umowy (dymek słupka „Umowy razem” i okno umowy): ryczałt, za każdego pacjenta i przychody z leczenia (przy umowach w kilku województwach: całego podmiotu). */
export function contractFacts(finance: HospitalFinance, revenues: readonly (number | null)[], y: number): { label: string; value: string; what?: string }[] {
  const total = planTotals(finance)[y], revenue = revenues[y];
  if (!total) return [];
  const [lump, paid] = groupSums(finance.plan, y);
  return [
    { label: "Ryczałt i dopłaty", value: formatPln(lump), what: `(${percent(lump / total)})` },
    { label: words.Each, value: formatPln(paid), what: `(${percent(paid / total)})` },
    {
      label: "Przychody z leczenia", value: revenue ? formatPln(revenue) : "brak sprawozdania",
      what: revenue && finance.regions[y] > 1 ? `(cały podmiot, ${finance.regions[y]} woj.)` : undefined,
    },
  ];
}

/** Pozycje umowy w roku: plan, zmiana r/r i limit; od największej w swoim sposobie zapłaty. */
function Positions({ data, finance, yearIndex, go }: ViewProps) {
  const rows = FINANCE_BUCKETS.map((bucket, i) => ({ bucket, i, value: finance.plan[i][yearIndex], before: yearIndex ? finance.plan[i][yearIndex - 1] : 0 }))
    .filter((row) => row.value > 0).sort((a, b) => a.bucket.group - b.bucket.group || b.value - a.value);
  const scale = money.column(rows.map((row) => row.value));
  const starred = rows.some((row) => row.bucket.limit[1].endsWith("*"));
  if (!rows.length) return <p className={base.lead}>W {data.years[yearIndex]} r. umowa nie ma takich pozycji.</p>;
  return <>
    <p className={base.lead}>Plan: <b>{money.text(planTotals(finance)[yearIndex])}</b>.</p>
    <p className={base.note}>
      {contractFacts(finance, statementRevenues(data, finance), yearIndex).map(({ label, value, what }) => `${label}: ${value}${what ? ` ${what}` : ""}`).join(" · ")}
    </p>
    <div className={`priority-table ${card.tableWrap}`}>
      <table className={`${base.table} ${styles.dialogTable} sticky-head`}>
        <thead><tr><th>Pozycja umowy</th><th className={base.num}>Plan ({scale.unit})</th><th className={base.num}>r/r</th><th className="col-p2">Limit</th></tr></thead>
        <tbody>{rows.map(({ bucket, i, value, before }) => <tr key={bucket.key}>
          <td>
            <button type="button" className={styles.rowButton} onClick={() => go({ kind: "position", bucket: i })}><span className={styles.groupSwatch} style={{ background: WAY_COLORS[bucket.group] }} aria-hidden /><b>{bucket.name}</b></button>
            <span className={`${styles.small} ${styles.wideOnly}`}>{bucket.description}</span><span className={styles.phoneLimit}><Limit bucket={i} /></span>
          </td>
          <td className={base.num}>{scale.format(value)}</td>
          <td className={base.num}>{before ? changePercent((value - before) / before) : "—"}</td>
          <td className="col-p2"><Limit bucket={i} /></td>
        </tr>)}</tbody>
      </table>
    </div>
    {starred ? <p className={base.note}>* Nie znaleźliśmy informacji o zniesieniu limitu.</p> : null}
  </>;
}

function Limit({ bucket }: { bucket: number }) {
  const [kind, text] = FINANCE_BUCKETS[bucket].limit;
  return <span className={`${styles.limit} ${styles[`limit-${kind}`]}`}>{text}</span>;
}

/** Pozycja umowy: plan w latach, pozycje planu roku i największe grupy JGP z przejściem do pełnej listy. */
function Position({ data, finance, yearIndex, go, bucket }: ViewProps & { bucket: number }) {
  const compact = useCompactPhone();
  const { name, description, group } = FINANCE_BUCKETS[bucket];
  const values = finance.plan[bucket];
  const before = yearIndex ? values[yearIndex - 1] : 0;
  const items = finance.items.filter(([b, y]) => b === bucket && y === yearIndex);
  const codes = (finance.years[yearIndex]?.groups ?? []).find(([b]) => b === bucket);
  const settled = finance.settled[bucket][yearIndex];
  const itemScale = money.column(items.map(([, , , value]) => value));
  return <>
    <p className={base.lead}>
      {sentenceStart(description).replace(/\.$/, "")}. Plan: <b>{money.text(values[yearIndex])}</b>{before ? ` (${changePercent((values[yearIndex] - before) / before)} r/r)` : ""}. <Limit bucket={bucket} />
    </p>
    <h3 className={base.chartTitle}>Plan w latach</h3>
    <FinanceStackBars rows={data.years.map((key, y) => ({ key, values: [values[y] || null], total: values[y] || null }))}
      parts={[{ key: "plan", label: "Plan", color: WAY_COLORS[group] }]} selected={data.years[yearIndex]} format={money.text} unit="mln zł" label={`${name}: plan w latach`} />
    {items.length ? <div className={`priority-table ${card.tableWrap}`}>
      <table className={`${base.table} ${styles.dialogTable} sticky-head`}>
        <thead><tr><th>Zapis w umowie</th><th className={base.num}>Plan ({itemScale.unit})</th></tr></thead>
        <tbody>{items.map(([, , nameIndex, value]) => <tr key={nameIndex}><td>{sentenceCase(finance.names[nameIndex])}</td><td className={base.num}>{itemScale.format(value)}</td></tr>)}</tbody>
      </table>
    </div> : null}
    {(group as FinanceGroup) > 1 ? <p className={base.note}>NFZ nie rozlicza tej pozycji grupami JGP. Znamy tylko plan.</p> : codes ? <>
      <h3 className={base.chartTitle}>Największe grupy JGP</h3>
      <p className={base.lead}>{group === 0 ? "Wartość grup JGP wykazanych w ryczałcie" : "Rozliczone grupy JGP"}: <b>{money.text(settled)}</b>.</p>
      <div className={styles.dialogRow}><GroupChips data={data} chips={codes[1]} /></div>
      <MoreButton wideClass={styles.codesButton} onClick={() => go({ kind: "codes", codes: { title: name, keep: (scope, paid) => settledBucket(...finance.scopes[scope], paid) === bucket } })}>{compact ? "Pokaż wszystkie grupy JGP" : "Wszystkie grupy JGP z kwotami"} ({codes[2]})</MoreButton>
    </> : null}
  </>;
}

const sentenceStart = (text: string) => text.charAt(0).toLocaleUpperCase("pl-PL") + text.slice(1);

/** Oddział: wartość grup JGP w latach, zakresy umowy i pełna lista grup JGP. */
function Ward({ data, finance, yearIndex, go, row }: ViewProps & { row: WardRow }) {
  const compact = useCompactPhone();
  const years = settledYears(finance);
  const history = years.map((y) => wardRows(finance, y).find((ward) => ward.code === row.code));
  const total = row.lump + row.paid;
  const scale = money.column(row.scopes.map((scope) => scope.value));
  const count = row.onlyLump + row.onlyPaid + row.both;
  const openCodes = (start?: string) => {
    const scopes = row.scopes.map((scope) => ({
      index: finance.scopes.findIndex(([code]) => code === scope.code), label: `${scopeLabel(scope.name)} · ${scope.paid ? words.each : "ryczałt"} · ${scope.code}`, code: scope.code,
    }));
    const own = new Set(scopes.map((scope) => scope.index));
    go({ kind: "codes", codes: { title: row.name, scopes, scope: scopes.find((scope) => scope.code === start)?.index, keep: (index) => own.has(index) } });
  };
  return <>
    <p className={base.lead}>
      Wartość grup JGP: <b>{money.text(total)}</b>. W ryczałcie {percent(row.lump / (total || 1))}, {words.each} {percent(row.paid / (total || 1))}.{row.beds ? ` Łóżka: ${row.beds}.` : ""}
    </p>
    <FinanceYearRows years={years.map((y) => data.years[y])} selected={data.years[yearIndex]} format={money.text} label={`${row.name}: wartość grup JGP w latach`} items={[
      { key: "lump", label: "W ryczałcie", color: WAY_COLORS[0], values: history.map((ward) => ward?.lump || null) },
      { key: "paid", label: words.Each, color: WAY_COLORS[1], values: history.map((ward) => ward?.paid || null) },
    ]} />
    <div className={styles.dialogRow}><MoreButton wideClass={styles.codesButton} onClick={() => openCodes()}>{compact ? "Pokaż wszystkie grupy JGP" : "Wszystkie grupy JGP oddziału z kwotami"} ({count})</MoreButton></div>
    <div className={`priority-table ${card.tableWrap}`}>
      <table className={`${base.table} ${styles.dialogTable} sticky-head`}>
        <thead><tr><th>Zakres umowy</th><th className={base.num}>Wartość ({scale.unit})</th><th className="col-p2">Największe grupy JGP</th></tr></thead>
        <tbody>{row.scopes.map((scope) => <tr key={`${scope.code}-${scope.paid}`}>
          <td>
            <button type="button" className={styles.rowButton} aria-label={`${scopeLabel(scope.name)}: grupy JGP zakresu`} onClick={() => openCodes(scope.code)}><b>{sentenceStart(scopeLabel(scope.name))}</b></button>
            <span className={styles.small}>{scope.paid ? words.each : "ryczałt sieci"} · zakres {scope.code}</span>
          </td>
          <td className={base.num}>{scale.format(scope.value)}</td>
          <td className="col-p2"><span className={styles.chips}><GroupChips data={data} chips={scope.chips.slice(0, 4)} /></span></td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}

/** Największe kody JGP jako linki do karty grupy z tym szpitalem; ramka = grupa w obu częściach oddziału. */
function GroupChips({ data, chips }: { data: HospitalPageData; chips: FinanceChip[] }) {
  return <>{chips.map(([code, thousands, both]) => <Link key={code} href={jgpProviderHref(code, data.key)} className={`${styles.chip} ${both ? styles.chipBoth : ""}`}
    title={`${code}: ${money.text(thousands * 1000)}${both ? " · grupa także w drugiej części oddziału" : ""}`}>{code}</Link>)}</>;
}

/** Oddziały jako paski: ryczałt (ciemny) i zapłata poza ryczałtem (jasny); wiersz otwiera okno oddziału. */
export function WardBars({ rows, onOpen, stacked, max: top }: { stacked?: boolean; max?: number; rows: WardRow[]; onOpen: (code: string, opener: HTMLElement) => void }) {
  const max = top ?? Math.max(1, ...rows.map((row) => row.lump + row.paid));
  return <FinanceBarRows stacked={stacked} label="Oddziały według wartości grup JGP" onOpen={onOpen} hint="Kliknij, żeby zobaczyć zakresy umowy i grupy JGP."
    openLabel={(bar) => `${rows.find((row) => row.code === bar.key)?.name}: szczegóły`}
    rows={rows.map((row) => {
      const total = row.lump + row.paid;
      return {
        key: row.code, label: row.name, value: total / max, color: WAY_COLORS[0],
        parts: [{ value: row.lump / max, color: WAY_COLORS[0] }, { value: row.paid / max, color: WAY_COLORS[1] }],
        valueText: formatPln(total), valueSub: `ryczałt ${percent(row.lump / (total || 1))}`,
        tooltip: { title: row.name, context: row.beds ? `łóżka: ${row.beds}` : undefined, lines: [<>W ryczałcie: <b>{formatPln(row.lump)}</b></>, <>{words.Each}: <b>{formatPln(row.paid)}</b></>] },
      };
    })} />;
}
