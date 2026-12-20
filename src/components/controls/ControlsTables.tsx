"use client";

import { useState } from "react";
import { HelpLines, InfoTip } from "@/components/InfoTip";
import { HospitalLink } from "@/components/TableLinks";
import { formatDay, NEGATIVE, SUBJECT_LABELS, type Control, type ControlHospitalRow, type ControlsReport } from "@/lib/controlsReport";
import { formatCityName, plnScale } from "@/lib/formatters";
import table from "@/components/jgp/JgpCatalog.module.css";
import styles from "./ControlsReport.module.css";

/** Nazwa podmiotu: szpital sieci z kartą jako link, inaczej sam tekst; osoba bez nazwy — „osoba wystawiająca recepty”. */
export function EntityName({ control }: { control: Control }) {
  const hospital = control.hospital;
  if (hospital?.card) {
    const [owNfz, nip] = hospital.key.split("|");
    return <HospitalLink owNfz={owNfz} nip={nip}>{hospital.name}</HospitalLink>;
  }
  return <>{control.name ?? "osoba wystawiająca recepty"}</>;
}

/** Zakładki sekcji tabel: szpitale z kontrolami i największe kontrole. */
export const CONTROL_TABLES = [
  { key: "szpitale", label: "Szpitale" },
  { key: "najwieksze", label: "Kontrole z największymi skutkami" },
] as const;
type ControlTable = (typeof CONTROL_TABLES)[number]["key"];

/**
 * Tabele raportu w zakładkach: szpitale z kontrolami (sieć PSZ i spoza niej) i kontrole z największymi skutkami. Każda tabela w pudełku
 * z własnym przewijaniem (`.table-wrap`), nazwy kolumn przyklejone u góry pudełka (DESIGN.md 7.1).
 */
export function ControlsTables({ hospitals, largest, report, range }: { hospitals: ControlHospitalRow[]; largest: Control[]; report: ControlsReport; range: string }) {
  const [tab, setTab] = useState<ControlTable>("szpitale");
  const counts: Record<ControlTable, number> = { szpitale: hospitals.length, najwieksze: largest.length };
  return <>
    <div className={`${table.tabs} ${styles.tabs}`} role="tablist" aria-label="Tabele">
      {CONTROL_TABLES.map((t) => <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-controls={`panel-${t.key}`} aria-selected={tab === t.key}
        className={`${table.tab} ${tab === t.key ? table.tabActive : ""}`} onClick={() => setTab(t.key)}>
        {t.label}{t.key === "szpitale" ? `, ${range}` : ""} <small>{counts[t.key].toLocaleString("pl-PL")}</small>
      </button>)}
    </div>
    <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
      {tab === "szpitale" ? <ControlHospitalsTable rows={hospitals} /> : <LargestControlsTable controls={largest} report={report} />}
    </div>
  </>;
}

/**
 * Szpitale z kontrolami, w sieci PSZ i spoza niej (DESIGN.md 7.1: 5 kolumn, nazwa z miastem i poziomem pod spodem). Od najwyższej sumy
 * skutków. Kwoty w jednej jednostce z nagłówka.
 */
export function ControlHospitalsTable({ rows }: { rows: ControlHospitalRow[] }) {
  const scale = plnScale(rows.slice(0, Math.max(1, Math.round(rows.length / 2))).map((r) => r.amount));
  return <section className={table.card} aria-label="Szpitale z kontrolami">
    <div className={styles.tableHead}>
      <span>Od najwyższych skutków finansowych. Przewiń tabelę, żeby zobaczyć kolejne szpitale.</span>
      <InfoTip ariaLabel="Jak czytać tabelę szpitali" label={<HelpLines lines={[
        "Szpital: podmiot kontrolowany, którego REGON jest w wykazie świadczeniodawców NFZ, a NIP w sieci szpitali (PSZ) albo u świadczeniodawcy z hospitalizacjami spoza sieci (poziom „poza siecią PSZ”); kontrola bez takiego REGON — po nazwie i mieście szpitala w opisie podmiotu.",
        "Kontrole: wszystkie kontrole podmiotu (świadczenia, recepty lekarzy). Negatywne: kontrole z oceną ogólną negatywną.",
        "Skutki: suma skutków finansowych kontroli (zwrot nienależnych kwot, kary umowne).",
      ]} />} />
    </div>
    <div className={`table-wrap priority-table ${styles.scroll}`}>
      <table className={table.table}>
        <thead>
          <tr>
            <th>Szpital</th>
            <th className={table.num}>Kontrole</th>
            <th className={`${table.num} col-p2`}>Negatywne</th>
            <th className={table.num}>Skutki<br />({scale.unit})</th>
            <th className={`${table.num} col-p3`}>Ostatnia</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const [owNfz, nip] = row.hospital.key.split("|");
            return <tr key={row.hospital.key}>
              <td className={table.name}>
                {row.hospital.card ? <HospitalLink owNfz={owNfz} nip={nip}>{row.hospital.name}</HospitalLink> : row.hospital.name}
                <span className={table.kind}>{row.hospital.city ? formatCityName(row.hospital.city) : "—"} · {row.hospital.level}</span>
              </td>
              <td className={table.num}>{row.count}</td>
              <td className={`${table.num} col-p2`}>{row.negative}</td>
              <td className={table.num}>{scale.format(row.amount)}</td>
              <td className={`${table.num} col-p3`}>{formatDay(row.last)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </section>;
}

/** Największe kontrole według kwoty skutków: podmiot z miastem i datą, rodzaj świadczeń, ocena, kwota. */
export function LargestControlsTable({ controls, report }: { controls: Control[]; report: ControlsReport }) {
  const scale = plnScale(controls.map((c) => c.amount ?? 0));
  return <section className={table.card} aria-label="Kontrole z największymi skutkami">
    <div className={styles.tableHead}>
      <span>Od najwyższej kwoty skutków finansowych. Przewiń tabelę, żeby zobaczyć kolejne kontrole.</span>
    </div>
    <div className={`table-wrap priority-table ${styles.scroll}`}>
      <table className={table.table}>
        <thead>
          <tr>
            <th>Podmiot</th>
            <th className="col-p2">Co sprawdzano</th>
            <th className={`${table.num} col-p3`}>Ocena</th>
            <th className={table.num}>Skutki<br />({scale.unit})</th>
          </tr>
        </thead>
        <tbody>
          {controls.map((c) => <tr key={c.id}>
            <td className={table.name}>
              <EntityName control={c} />
              <span className={table.kind} title={c.id}>{c.city ? formatCityName(c.city) : "—"} · zakończona {formatDay(c.end)}</span>
            </td>
            <td className="col-p2">{report.kinds[c.kind]}<span className={table.kind}>{SUBJECT_LABELS[report.subjects[c.subject]] ?? report.subjects[c.subject]}</span></td>
            <td className={`${table.num} col-p3 ${c.grade === NEGATIVE ? table.down : ""}`}>{c.grade === null ? "—" : report.grades[c.grade]}</td>
            <td className={table.num}>{scale.format(c.amount ?? 0)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}
