"use client";

import { useState, type ReactNode } from "react";
import { HelpLines, InfoTip } from "@/components/InfoTip";
import { HospitalLink } from "@/components/TableLinks";
import { median, type FinanceRow } from "@/lib/financeReport";
import { formatCityName, plnScale } from "@/lib/formatters";
import { defaultFinanceSortDesc, type FinanceSortKey, type FinanceUrlState } from "@/lib/financeUrlState";
import table from "@/components/jgp/JgpCatalog.module.css";
import { percent, ratio } from "./FinanceCharts";

const PAGE = 20;

const SORT_VALUE: Record<Exclude<FinanceSortKey, "name">, (row: FinanceRow) => number | null> = {
  revenue: (r) => r.year.revenue,
  result: (r) => r.year.values.wynik_netto,
  margin: (r) => r.year.margin,
  debt: (r) => r.year.debtToRevenue,
  liquidity: (r) => r.year.liquidity,
  staff: (r) => r.year.staffShare,
};

/** Wiersze w kolejności sortowania; brak wartości zawsze na końcu. */
export function sortFinanceRows(rows: FinanceRow[], sort: FinanceUrlState["sort"]): FinanceRow[] {
  const sign = sort.desc ? -1 : 1;
  if (sort.key === "name") return [...rows].sort((a, b) => sign * a.hospital.name.localeCompare(b.hospital.name, "pl"));
  const value = SORT_VALUE[sort.key];
  return [...rows].sort((a, b) => {
    const va = value(a), vb = value(b);
    if (va === null || vb === null) return va === null ? (vb === null ? 0 : 1) : -1;
    return sign * (va - vb);
  });
}

/**
 * Tabela szpitali raportu (7 kolumn, DESIGN.md 7.1): nazwa z miastem i poziomem pod spodem, kwoty w jednej jednostce
 * z nagłówka, w wąskim kontenerze zostają szpital, przychody i wynik. Pierwsze 20 wierszy + „Pokaż kolejne”.
 */
export function FinanceTable({ rows, year, sort, onSort, missing }: {
  rows: FinanceRow[];
  year: string;
  sort: FinanceUrlState["sort"];
  onSort: (sort: FinanceUrlState["sort"]) => void;
  /** Szpitale bez sprawozdania za rok raportu (poza tabelą). */
  missing: number;
}) {
  const [limit, setLimit] = useState(PAGE);
  const sorted = sortFinanceRows(rows, sort);
  // Wspólna jednostka kolumn kwot: ta, która daje liczbę ≥ 1 dla większości wierszy (DESIGN.md 3.1, p. 3) — z mediany przychodów.
  const scale = plnScale([median(rows.map((r) => r.year.revenue)) ?? 0]);
  const amount = (value: number | null) => value === null ? "—" : scale.format(value);
  const header = (key: FinanceSortKey, label: ReactNode, numeric = true, priority?: 2 | 3) => <th
    className={[numeric ? table.num : "", priority ? `col-p${priority}` : ""].filter(Boolean).join(" ") || undefined}
    aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
    <button type="button" className={table.sortButton} onClick={() => onSort({ key, desc: sort.key === key ? !sort.desc : defaultFinanceSortDesc(key) })}>
      {label}{sort.key === key ? (sort.desc ? " ↓" : " ↑") : ""}
    </button>
  </th>;
  return <section className={table.card} aria-label="Szpitale">
    <div className="priority-table">
      <table className={`${table.table} sticky-head`}>
        <thead>
          <tr className={table.titleRow}>
            <th colSpan={7}>
              <span className={table.tableTitle}>Wszystkie szpitale, {year}</span>
              <span className={table.tableCount}>{rows.length}</span>
              <InfoTip ariaLabel="Jak czytać tabelę szpitali" label={<HelpLines lines={[
                "Przychody: netto ze sprzedaży, pozostałe operacyjne i finansowe.",
                "Marża: wynik netto jako odsetek przychodów. Zobowiązania: długo- i krótkoterminowe (bez rezerw) jako odsetek przychodów.",
                "Płynność: aktywa obrotowe podzielone przez zobowiązania krótkoterminowe.",
                "Kadra w kosztach: wynagrodzenia, ubezpieczenia i usługi obce (w nich kontrakty lekarzy i pielęgniarek) jako odsetek kosztów operacyjnych. „—”: sprawozdanie bez podziału kosztów według rodzaju.",
              ]} />} />
            </th>
          </tr>
          <tr>
            {header("name", "Szpital", false)}
            {header("revenue", <>Przychody<br />({scale.unit})</>)}
            {header("result", <>Wynik netto<br />({scale.unit})</>)}
            {header("margin", "Marża", true, 2)}
            {header("debt", <>Zobowiązania<br />/ przychody</>, true, 2)}
            {header("liquidity", "Płynność", true, 3)}
            {header("staff", <>Kadra<br />w kosztach</>, true, 3)}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, limit).map(({ hospital, year: y }) => <tr key={hospital.nip}>
            <td className={table.name}>
              {hospital.regions[0]
                ? <HospitalLink owNfz={hospital.regions[0]} nip={hospital.nip} title={`NIP ${hospital.nip}`}>{hospital.name}</HospitalLink>
                : <span title={`NIP ${hospital.nip}`}>{hospital.name}</span>}
              <span className={table.kind}>{formatCityName(hospital.city)} · {hospital.level}</span>
            </td>
            <td className={table.num}>{amount(y.revenue)}</td>
            <td className={`${table.num} ${(y.values.wynik_netto ?? 0) < 0 ? table.down : ""}`}>{amount(y.values.wynik_netto)}</td>
            <td className={`${table.num} col-p2 ${(y.margin ?? 0) < 0 ? table.down : ""}`}>{percent(y.margin, 1)}</td>
            <td className={`${table.num} col-p2`}>{percent(y.debtToRevenue)}</td>
            <td className={`${table.num} col-p3`}>{ratio(y.liquidity)}</td>
            <td className={`${table.num} col-p3`} title={y.estimated ? "Wynagrodzenia i ubezpieczenia: szacunek" : undefined}>{percent(y.staffShare)}{y.estimated ? "*" : ""}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className={table.footer}>
      <span>Wyświetlono {Math.min(limit, sorted.length)} z {sorted.length} szpitali{missing ? `; ${missing} bez sprawozdania za ${year} r.` : ""}. * szacunek wynagrodzeń i ubezpieczeń.</span>
      {sorted.length > limit ? <button type="button" onClick={() => setLimit((current) => current + PAGE * 5)}>Pokaż kolejne {Math.min(PAGE * 5, sorted.length - limit)}</button> : null}
    </div>
  </section>;
}
