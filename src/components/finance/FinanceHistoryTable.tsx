"use client";

import { useState, type ReactNode } from "react";
import { HelpLines, InfoTip } from "@/components/InfoTip";
import { HospitalLink } from "@/components/TableLinks";
import { median, ratioOrNull, total, type FinanceHospital } from "@/lib/financeReport";
import { formatCityName, plnScale } from "@/lib/formatters";
import table from "@/components/jgp/JgpCatalog.module.css";
import { ratio, signedPercent } from "./FinanceCharts";

const PAGE = 20;

/** Szpital panelu w tabeli: wynik razem, lata ze stratą, zmiana przychodów i płynność na początku i na końcu zakresu. */
export interface FinanceHistoryRow {
  hospital: FinanceHospital;
  net: number;
  lossYears: number;
  revenueChange: number | null;
  liquidityFrom: number | null;
  liquidityTo: number | null;
}

type SortKey = "name" | "net" | "lossYears" | "revenueChange" | "liquidityTo";
/** Domyślny kierunek: nazwa alfabetycznie, wynik i płynność od najgorszych, lata ze stratą i zmiana przychodów malejąco. */
const DEFAULT_DESC: Record<SortKey, boolean> = { name: false, net: false, lossYears: true, revenueChange: true, liquidityTo: false };

/** Wiersze tabeli z szpitali panelu (ze sprawozdaniem za każdy rok `years`). */
export function historyRows(panel: FinanceHospital[], years: string[]): FinanceHistoryRow[] {
  const from = years[0], to = years.at(-1)!;
  return panel.map((hospital) => {
    const first = hospital.years[from], last = hospital.years[to];
    const revenueFrom = first.values.przychody_netto, revenueTo = last.values.przychody_netto;
    return {
      hospital,
      net: total(years, (y) => hospital.years[y].values.wynik_netto),
      lossYears: years.filter((y) => (hospital.years[y].values.wynik_netto ?? 0) < 0).length,
      revenueChange: revenueFrom === null || revenueTo === null ? null : ratioOrNull(revenueTo - revenueFrom, revenueFrom),
      liquidityFrom: first.liquidity,
      liquidityTo: last.liquidity,
    };
  });
}

/** Wiersze w kolejności sortowania; brak wartości zawsze na końcu. */
export function sortHistoryRows(rows: FinanceHistoryRow[], key: SortKey, desc: boolean): FinanceHistoryRow[] {
  const sign = desc ? -1 : 1;
  if (key === "name") return [...rows].sort((a, b) => sign * a.hospital.name.localeCompare(b.hospital.name, "pl"));
  return [...rows].sort((a, b) => {
    const va = a[key], vb = b[key];
    if (va === null || vb === null) return va === null ? (vb === null ? 0 : 1) : -1;
    return sign * (va - vb) || a.net - b.net;
  });
}

/**
 * Tabela raportu „w latach” (DESIGN.md 7.1): szpitale ze sprawozdaniem za każdy rok zakresu. Wynik netto razem w jednej
 * jednostce z nagłówka; w wąskim kontenerze zostają szpital, wynik razem i lata ze stratą. Pierwsze 20 wierszy + „Pokaż kolejne”.
 */
export function FinanceHistoryTable({ rows, years }: { rows: FinanceHistoryRow[]; years: string[] }) {
  const [limit, setLimit] = useState(PAGE);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "net", desc: false });
  const from = years[0], to = years.at(-1)!;
  const sorted = sortHistoryRows(rows, sort.key, sort.desc);
  const scale = plnScale([median(rows.map((r) => Math.abs(r.net))) ?? 0]);
  const header = (key: SortKey, label: ReactNode, numeric = true, priority?: 2 | 3) => <th
    className={[numeric ? table.num : "", priority ? `col-p${priority}` : ""].filter(Boolean).join(" ") || undefined}
    aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
    <button type="button" className={table.sortButton} onClick={() => setSort({ key, desc: sort.key === key ? !sort.desc : DEFAULT_DESC[key] })}>
      {label}{sort.key === key ? (sort.desc ? " ↓" : " ↑") : ""}
    </button>
  </th>;
  return <section className={table.card} aria-label="Szpitale w latach">
    <div className="priority-table">
      <table className={`${table.table} sticky-head`}>
        <thead>
          <tr className={table.titleRow}>
            <th colSpan={5}>
              <span className={table.tableTitle}>Szpitale w latach {from}–{to}</span>
              <span className={table.tableCount}>{rows.length}</span>
              <InfoTip ariaLabel="Jak czytać tabelę szpitali w latach" label={<HelpLines lines={[
                `Szpitale ze sprawozdaniem za każdy rok ${from}–${to}.`,
                "Wynik razem: suma wyników netto z wszystkich lat. Lata ze stratą: ile lat wynik netto był poniżej zera.",
                `Przychody: zmiana przychodów netto ze sprzedaży od ${from} do ${to} r., w cenach bieżących.`,
                "Płynność: aktywa obrotowe podzielone przez zobowiązania krótkoterminowe, na początku i na końcu zakresu.",
              ]} />} />
            </th>
          </tr>
          <tr>
            {header("name", "Szpital", false)}
            {header("net", <>Wynik razem<br />({scale.unit})</>)}
            {header("lossYears", <>Lata<br />ze stratą</>)}
            {header("revenueChange", <>Przychody<br />{from}→{to}</>, true, 2)}
            {header("liquidityTo", <>Płynność<br />{from}→{to}</>, true, 3)}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, limit).map((row) => {
            const h = row.hospital;
            return <tr key={h.nip}>
              <td className={table.name}>
                {h.regions[0]
                  ? <HospitalLink owNfz={h.regions[0]} nip={h.nip} title={`NIP ${h.nip}`}>{h.name}</HospitalLink>
                  : <span title={`NIP ${h.nip}`}>{h.name}</span>}
                <span className={table.kind}>{formatCityName(h.city)} · {h.level}</span>
              </td>
              <td className={`${table.num} ${row.net < 0 ? table.down : ""}`}>{scale.format(row.net)}</td>
              <td className={table.num}>{row.lossYears} z {years.length}</td>
              <td className={`${table.num} col-p2`}>{signedPercent(row.revenueChange, 0)}</td>
              <td className={`${table.num} col-p3`}>{ratio(row.liquidityFrom)} → {ratio(row.liquidityTo)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    <div className={table.footer}>
      <span>Wyświetlono {Math.min(limit, sorted.length)} z {sorted.length} szpitali.</span>
      {sorted.length > limit ? <button type="button" onClick={() => setLimit((current) => current + PAGE * 5)}>Pokaż kolejne {Math.min(PAGE * 5, sorted.length - limit)}</button> : null}
    </div>
  </section>;
}
