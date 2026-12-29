"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { Dialog } from "@/components/portal/Dialog";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import { dialogMoney, isContractTrial, payWords } from "@/lib/contractTrial";
import { formatJgpName } from "@/lib/formatters";
import { codeRows, loadHospitalCodes, type HospitalCodesFile } from "@/lib/hospitalCodes";
import type { HospitalPageData } from "@/lib/hospitalPage";
import { hospitalSlug } from "@/lib/hospitalPages";
import { plural } from "@/lib/jgpDescription";
import { jgpProviderHref } from "@/lib/portalLinks";
import { PayShare } from "./PayShare";
import base from "@/components/jgp/JgpPage.module.css";
import styles from "./JgpCodesDialog.module.css";

const integer = (value: number) => Math.round(value).toLocaleString("pl-PL");
const percent = (value: number) => value > 0 && value < 0.1 ? "<0,1%" : `${value.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
/** Od tylu grup okno ma pole wyszukiwania. */
const SEARCH_FROM = 12;
/** Tyle największych grup w zdaniu o koncentracji kwoty. */
const TOP = 5;

/** Co pokazuje okno: część rozliczeń szpitala w roku karty. */
export interface CodesView {
  title: string;
  keep: (scope: number, paid: 0 | 1, code: string) => boolean;
  /** Zakresy umowy do zawężenia listy (oddział z kilkoma zakresami): indeks zakresu i nazwa. */
  scopes?: { index: number; label: string }[];
  /** Zakres wybrany przy otwarciu (kliknięcie „+n” przy zakresie). */
  scope?: number;
  /** Hospitalizacje całego szpitala pod nazwą grupy: tylko gdy okno obejmuje wszystkie rozliczenia tych grup (sekcja JGP). */
  hospitalizations?: boolean;
}

/**
 * Okno ze wszystkimi grupami JGP wybranej części rozliczeń (oddział, sekcja JGP, pozycja umowy), od największej kwoty:
 * kwota w zł, udział i sposób zapłaty. Kod prowadzi do karty grupy z tym szpitalem.
 */
export function JgpCodesDialog({ data, yearIndex, view, opener, onClose, onBack }: {
  data: HospitalPageData; yearIndex: number; view: CodesView; opener: RefObject<HTMLElement | null>; onClose: () => void; onBack?: () => void;
}) {
  const year = data.years[yearIndex];
  const slug = hospitalSlug(data.key);
  const [file, setFile] = useState<HospitalCodesFile | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [scope, setScope] = useState<number | null>(view.scope ?? null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let cancelled = false;
    loadHospitalCodes(slug)
      .then((loaded) => { if (!cancelled) setFile(loaded); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [slug, attempt]);

  const groups = useMemo(() => new Map(data.groups.map((group) => [group[0], { name: formatJgpName(group[1]), hospitalizations: group[2][yearIndex] ?? 0 }])), [data.groups, yearIndex]);
  const rows = useMemo(() => file ? codeRows(file, year, (s, paid, code) => (scope === null || s === scope) && view.keep(s, paid, code)) : [], [file, year, scope, view]);
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const lump = rows.reduce((sum, row) => sum + row.lump, 0);
  const needle = query.trim().toLocaleLowerCase("pl-PL");
  const shown = needle ? rows.filter((row) => `${row.code} ${groups.get(row.code)?.name ?? ""}`.toLocaleLowerCase("pl-PL").includes(needle)) : rows;
  const share = (value: number) => total ? (value / total) * 100 : 0;
  const scopes = view.scopes ?? [];
  const money = dialogMoney(data.key);
  // Próba: kolumna w mln zł. Inne szpitale: pełne złote.
  const column = isContractTrial(data.key) ? money.column(rows.map((row) => row.value)) : { unit: "zł", format: integer };

  return <Dialog title={`${view.title}: grupy JGP, ${year}`} onClose={onClose} onBack={onBack} returnFocus={opener}>
    {failed ? <p role="alert" className={styles.state}>
      Nie udało się wczytać grup JGP. <button type="button" className={styles.retry} onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>Spróbuj ponownie</button>
    </p> : !file ? <><LoadingStatus>Wczytywanie grup JGP</LoadingStatus><Skeleton height={280} /></> : <>
      <p className={styles.lead}>
        <b>{rows.length}</b> {plural(rows.length, "grupa JGP", "grupy JGP", "grup JGP")} za <b>{money.text(total)}</b>.
        {rows.length > TOP ? <> {TOP} największych daje <b>{Math.round(share(rows.slice(0, TOP).reduce((sum, row) => sum + row.value, 0)))}%</b> tej kwoty.</> : null}
      </p>
      {scopes.length > 1 || rows.length >= SEARCH_FROM ? <div className={styles.filters}>
        {scopes.length > 1 ? <label className={styles.field}>Zakres umowy
          <select value={scope ?? ""} onChange={(event) => setScope(event.target.value === "" ? null : Number(event.target.value))}>
            <option value="">wszystkie zakresy ({scopes.length})</option>
            {scopes.map((item) => <option key={item.index} value={item.index}>{item.label}</option>)}
          </select>
        </label> : null}
        {rows.length >= SEARCH_FROM || query ? <label className={styles.field}>Szukaj grupy
          <input type="search" value={query} placeholder="Kod lub nazwa" onChange={(event) => setQuery(event.target.value)} />
        </label> : null}
      </div> : null}
      {shown.length ? <div className={`priority-table ${styles.tableWrap}`}>
        <table className={`${base.table} sticky-head`}>
          <thead><tr>
            <th>Grupa JGP</th>
            <th className={base.num}>Wartość ({column.unit})</th>
            <th className={`${base.num} col-p2`}>Udział</th>
            <th className={styles.pay}>Ryczałt / {payWords(data.key).short}</th>
          </tr></thead>
          <tbody>
            {shown.map((row) => {
              const group = groups.get(row.code);
              return <tr key={row.code}>
                <td>
                  <Link href={jgpProviderHref(row.code, data.key, year)} className={styles.code}>{row.code}</Link> {group?.name}
                  {view.hospitalizations && group?.hospitalizations ? <span className={styles.small}>{integer(group.hospitalizations)} hosp.</span> : null}
                </td>
                <td className={`${base.num} ${styles.value}`}><b>{column.format(row.value)}</b></td>
                <td className={`${base.num} col-p2`}>{percent(share(row.value))}</td>
                <td className={styles.pay}><PayShare paid={row.paid} total={row.value} hospital={data.key} /></td>
              </tr>;
            })}
          </tbody>
        </table>
      </div> : <p role="status" className={styles.state}>{needle ? `Brak grup dla „${query.trim()}”.` : "Brak grup JGP."}</p>}
      <p className={styles.note}>
        Wartość świadczeń wykazanych NFZ (zestawienie świadczeń NFZ).{lump > 0 ? " W ryczałcie to miara pracy, nie przelew: NFZ płaci stałą kwotę." : ""}
      </p>
    </>}
  </Dialog>;
}
