"use client";

import { Select } from "@mantine/core";
import Link from "next/link";
import { useState } from "react";
import styles from "./Article.module.css";
import expandable from "./ExpandableTable.module.css";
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
  /** Okres objęty kontrolą, np. „2023 r.”; brak, gdy rejestr nie podaje dat. */
  study?: string;
  reason: string;
  note?: string;
  /** Kwota w zł (próg zwinięcia) i ta sama kwota do pokazania, np. „1,2 mln zł”, „766 tys. zł”. */
  amountPln: number;
  amount: string;
  /** Rozliczenia NFZ grup JGP szpitala w okresie objętym kontrolą: kwota i linki do kart grup z wybranym szpitalem. */
  jgp?: ControlRowJgp;
}

export interface ControlRowJgp { amount: string; links: { code: string; href: string }[] }

export interface ControlFilter { id: string; name: string; count: number }

const ALL = "wszystkie";

/**
 * Tabela zestawienia kontroli (DESIGN.md 7.1): nazwa z miejscowością i grupą podobnych kontroli, czas kontroli (priorytet 2),
 * powód, kwota. Kliknięcie wiersza przechodzi do podsumowania (kotwica `#<anchor>`; podsumowanie wyróżnia `:target`).
 * Chipy nad tabelą zawężają ją do jednej grupy podobnych kontroli; na telefonie (< 640 px) zamiast chipów lista wyboru,
 * żeby filtr zajmował jedną linię (DESIGN.md 7.1b).
 * Kwota w każdej komórce z jednostką (`formatPln`), na życzenie redakcji. Tabela wszystkich kontroli startuje zwinięta:
 * tylko kontrole z kwotą powyżej `threshold`, reszta pod „Pokaż wszystkie (N)”. Wybrana grupa pokazuje wszystkie swoje kontrole.
 * Pod czasem kontroli okres objęty kontrolą; pod powodem kontroli rozliczeń JGP — kwota, którą szpital rozliczył w tych grupach
 * w okresie objętym kontrolą, z linkami do kart grup (link w wierszu nie przewija do podsumowania).
 */
export function ControlUpdateTable({ rows, filters, threshold, thresholdLabel }: {
  rows: ControlRow[]; filters: ControlFilter[];
  /** Próg zwinięcia w zł, np. 300 000. */
  threshold: number;
  /** Próg słowami do podpisu tabeli, np. „300 tys. zł”. */
  thresholdLabel: string;
}) {
  const [group, setGroup] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const inGroup = group ? rows.filter((row) => row.group === group) : rows;
  const collapsible = !group && inGroup.some((row) => row.amountPln <= threshold);
  const visible = collapsible && !expanded ? inGroup.filter((row) => row.amountPln > threshold) : inGroup;
  const caption = group
    ? `${filters.find((filter) => filter.id === group)?.name}: ${inGroup.length} z ${rows.length} kontroli`
    : collapsible && !expanded
      ? `Kontrole z kwotą powyżej ${thresholdLabel}: ${visible.length} z ${rows.length}`
      : `Nowe kontrole od najwyższej kwoty (${rows.length})`;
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
        <caption>{caption}</caption>
        <thead><tr>
          <th scope="col">Nazwa</th>
          <th scope="col" className="col-p2">Czas kontroli</th>
          <th scope="col">Powód</th>
          <th scope="col" className={styles.num}>Kwota</th>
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
          <td className="col-p2">
            {row.period}<span className={styles.cellNote}>{row.days}</span>
            {row.study ? <span className={styles.cellNote}>okres badany: {row.study}</span> : null}
          </td>
          <td>
            {row.reason}{row.note ? <span className={styles.cellNote}>{row.note}</span> : null}
            {row.jgp ? <span className={own.jgp}>
              Szpital rozliczył w {row.jgp.links.map((link, i) => <span key={link.code}>{i > 0 ? ", " : null}<Link href={link.href}>{link.code}</Link></span>)}: {row.jgp.amount}
            </span> : null}
          </td>
          <td className={styles.num}>{row.amount}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {collapsible ? <button type="button" className={expandable.more} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
      {expanded ? `Zwiń do kontroli powyżej ${thresholdLabel}` : `Pokaż wszystkie (${rows.length})`}
    </button> : null}
  </div>;
}
