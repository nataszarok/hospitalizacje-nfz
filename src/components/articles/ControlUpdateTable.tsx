"use client";

import { Select } from "@mantine/core";
import { useState } from "react";
import styles from "./Article.module.css";
import own from "./ControlUpdate.module.css";

/** Wiersz tabeli zestawienia: pola gotowe do pokazania (liczy je komponent serwerowy). */
export interface ControlRow {
  anchor: string;
  label: string;
  city: string;
  group: string;
  groupName: string;
  /** Liczba kontroli tej grupy w zestawieniu (podobne kontrole). */
  groupSize: number;
  period: string;
  days: string;
  reason: string;
  note?: string;
  amount: string;
}

export interface ControlFilter { id: string; name: string; count: number }

const ALL = "wszystkie";

/**
 * Tabela zestawienia kontroli (DESIGN.md 7.1): nazwa z miejscowością i grupą podobnych kontroli, czas kontroli (priorytet 2),
 * powód, kwota. Kliknięcie wiersza przechodzi do podsumowania (kotwica `#<anchor>`; podsumowanie wyróżnia `:target`).
 * Chipy nad tabelą zawężają ją do jednej grupy podobnych kontroli; na telefonie (< 640 px) zamiast chipów lista wyboru,
 * żeby filtr zajmował jedną linię (DESIGN.md 7.1b).
 */
export function ControlUpdateTable({ rows, filters, unit }: { rows: ControlRow[]; filters: ControlFilter[]; unit: string }) {
  const [group, setGroup] = useState<string | null>(null);
  const visible = group ? rows.filter((row) => row.group === group) : rows;
  return <div>
    <div className={own.filters} role="group" aria-label="Rodzaj nieprawidłowości">
      <button type="button" className={own.chip} aria-pressed={group === null} onClick={() => setGroup(null)}>Wszystkie ({rows.length})</button>
      {filters.map((filter) => <button key={filter.id} type="button" className={own.chip} aria-pressed={group === filter.id}
        onClick={() => setGroup(group === filter.id ? null : filter.id)}>{filter.name} ({filter.count})</button>)}
    </div>
    <Select
      className={`${own.filterSelect} mantine-filter`}
      label="Rodzaj nieprawidłowości"
      value={group ?? ALL}
      onChange={(value) => setGroup(value && value !== ALL ? value : null)}
      data={[{ value: ALL, label: `Wszystkie (${rows.length})` }, ...filters.map((filter) => ({ value: filter.id, label: `${filter.name} (${filter.count})` }))]}
      allowDeselect={false}
      comboboxProps={{ withinPortal: true, shadow: "md" }}
    />
    <div className="priority-table">
      <table className={`${styles.table} ${own.table} sticky-head`}>
        <caption>{group ? `${filters.find((filter) => filter.id === group)?.name}: ${visible.length} z ${rows.length} kontroli` : `Nowe kontrole od najwyższej kwoty (${rows.length})`}</caption>
        <thead><tr>
          <th scope="col">Nazwa</th>
          <th scope="col" className="col-p2">Czas kontroli</th>
          <th scope="col">Powód</th>
          <th scope="col" className={styles.num}>Kwota ({unit})</th>
        </tr></thead>
        {/* Kliknięcie wiersza = kliknięcie linku nazwy: przeglądarka przewija do podsumowania i ustawia `:target`. */}
        <tbody>{visible.map((row) => <tr key={row.anchor} className={own.row} onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) return;
          event.currentTarget.querySelector("a")?.click();
        }}>
          <th scope="row">
            <a href={`#${row.anchor}`}>{row.label}</a>
            <span className={styles.cellNote}>{row.city}</span>
            <span className={own.group}>{row.groupName}{row.groupSize > 1 ? ` · ${row.groupSize}` : ""}</span>
          </th>
          <td className="col-p2">{row.period}<span className={styles.cellNote}>{row.days}</span></td>
          <td>{row.reason}{row.note ? <span className={styles.cellNote}>{row.note}</span> : null}</td>
          <td className={styles.num}>{row.amount}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}
