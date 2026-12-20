"use client";

import { useMemo, useState, type ReactNode, type RefObject } from "react";
import { Dialog } from "@/components/portal/Dialog";
import { HospitalLink } from "@/components/TableLinks";
import { SortableTableHeader } from "@/components/SortableTableHeader";
import { byHospitalSize, formatDay, NEGATIVE, type Control, type ControlHospital, type ControlsReport } from "@/lib/controlsReport";
import { formatCityName, formatPln } from "@/lib/formatters";
import base from "@/components/jgp/JgpPage.module.css";
import catalog from "@/components/jgp/JgpCatalog.module.css";
import finance from "@/components/finance/FinanceReport.module.css";
import { EntityName } from "./ControlsTables";

/** Najwięcej wierszy w oknie naraz; „Pokaż kolejne” dokłada następne (przedział „bez skutków” ma kilka tysięcy kontroli). */
const DIALOG_PAGE = 200;

type ControlSortKey = "hosp" | "amount" | "end";
const CONTROL_SORTS: Record<ControlSortKey, (a: Control, b: Control) => number> = {
  hosp: byHospitalSize,
  amount: (a, b) => (b.amount ?? 0) - (a.amount ?? 0) || b.end.localeCompare(a.end),
  end: (a, b) => b.end.localeCompare(a.end),
};

/**
 * Okno z tabelą kontroli przedziału kwoty (kliknięcie wiersza wykresu „Czy kwota zależy od kilku dużych kontroli?”).
 * Domyślnie od największej liczby hospitalizacji szpitala (`byHospitalSize`): kontrole dużych szpitali na górze, podmioty
 * spoza sieci (przychodnie, apteki, recepty) na końcu. Nagłówki kolumn zmieniają kolejność (malejąco; drugie kliknięcie — rosnąco).
 */
export function ControlListDialog({ title, lead, controls, report, opener, onClose }: {
  title: ReactNode; lead?: ReactNode; controls: Control[]; report: ControlsReport;
  opener: RefObject<HTMLElement | null>; onClose: () => void;
}) {
  const [sort, setSort] = useState<{ key: ControlSortKey; desc: boolean }>({ key: "hosp", desc: true });
  const [limit, setLimit] = useState(DIALOG_PAGE);
  const sorted = useMemo(() => {
    const list = [...controls].sort(CONTROL_SORTS[sort.key]);
    return sort.desc ? list : list.reverse();
  }, [controls, sort]);
  const header = (key: ControlSortKey, label: string, className?: string) => <SortableTableHeader key={key} label={label} className={className}
    active={sort.key === key} direction={sort.desc ? "desc" : "asc"}
    onSort={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }))} />;
  return <Dialog title={title} onClose={onClose} returnFocus={opener}>
    {lead ? <p className={base.lead}>{lead}</p> : null}
    <div className={`table-wrap priority-table ${finance.dialogTable}`}>
      <table className={catalog.table}>
        <thead><tr>
          <th>Podmiot</th>
          {header("hosp", `Hosp. ${report.hospYear}`, catalog.num)}
          <th className="col-p2">Co sprawdzano</th>
          {header("end", "Koniec", `${catalog.num} col-p3`)}
          {header("amount", "Skutki", catalog.num)}
        </tr></thead>
        <tbody>
          {sorted.slice(0, limit).map((c) => <tr key={c.id}>
            <td className={catalog.name}>
              <EntityName control={c} />
              <span className={catalog.kind} title={c.id}>{c.city ? formatCityName(c.city) : "—"}{c.hospital ? ` · ${c.hospital.level}` : ""}</span>
            </td>
            <td className={catalog.num}>{c.hospital ? c.hospital.hosp.toLocaleString("pl-PL") : "—"}</td>
            <td className="col-p2">{report.kinds[c.kind]}</td>
            <td className={`${catalog.num} col-p3`}>{formatDay(c.end)}</td>
            <td className={`${catalog.num} ${c.grade === NEGATIVE ? catalog.down : ""}`}>{formatPln(c.amount ?? 0)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    {sorted.length > limit ? <div className={catalog.footer}>
      <span>Wyświetlono {limit} z {sorted.length.toLocaleString("pl-PL")} kontroli.</span>
      <button type="button" onClick={() => setLimit((n) => n + DIALOG_PAGE)}>Pokaż kolejne {Math.min(DIALOG_PAGE, sorted.length - limit)}</button>
    </div> : null}
  </Dialog>;
}

/** Okno z tabelą szpitali (np. szpitale poziomu sieci bez kontroli): od największej liczby hospitalizacji w roku `hospYear`. */
export function HospitalListDialog({ title, lead, hospitals, hospYear, opener, onClose }: {
  title: ReactNode; lead?: ReactNode; hospitals: ControlHospital[]; hospYear: string;
  opener: RefObject<HTMLElement | null>; onClose: () => void;
}) {
  return <Dialog title={title} onClose={onClose} returnFocus={opener}>
    {lead ? <p className={base.lead}>{lead}</p> : null}
    <div className={`table-wrap priority-table ${finance.dialogTable}`}>
      <table className={catalog.table}>
        <thead><tr><th>Szpital</th><th className={catalog.num}>Hospitalizacje {hospYear}</th></tr></thead>
        <tbody>
          {hospitals.map((h) => {
            const [owNfz, nip] = h.key.split("|");
            return <tr key={h.key}>
              <td className={catalog.name}>
                {h.card ? <HospitalLink owNfz={owNfz} nip={nip}>{h.name}</HospitalLink> : h.name}
                <span className={catalog.kind}>{h.city ? formatCityName(h.city) : "—"} · {h.level}</span>
              </td>
              <td className={catalog.num}>{h.hosp.toLocaleString("pl-PL")}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </Dialog>;
}
