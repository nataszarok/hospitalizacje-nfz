"use client";

import { Fragment, useRef, useState, type CSSProperties } from "react";
import { useCompactPhone } from "@/components/CompactPhone";
import { Dialog } from "@/components/portal/Dialog";
import { bedBuildingsLabel, isSingleBuilding, placeCategories, splitByBeds, type PlaceCategory } from "@/lib/hospitalPlaces";
import type { HospitalStructure } from "@/lib/hospitalStructure";
import { plural } from "@/lib/jgpDescription";
import base from "@/components/jgp/JgpPage.module.css";
import styles from "./HospitalPlaces.module.css";

const integer = (value: number) => value.toLocaleString("pl-PL");
const where = ({ rows, cities, note }: PlaceCategory) => rows.length === 1 ? `${rows[0].street}, ${rows[0].city}`
  : `${integer(rows.length)} ${plural(rows.length, "adres", "adresy", "adresów")} · ${integer(cities)} ${plural(cities, "miejscowość", "miejscowości", "miejscowości")}${note ? ` · ${note}` : ""}`;
const total = ({ count, unit }: PlaceCategory) => `${integer(count)} ${plural(count, ...unit)}`;

/** Kafle w rzędzie na średnim ekranie według liczby kategorii: rzędy bez samotnego kafla. Szeroki ekran — jeden rząd. */
const MEDIUM_COLUMNS: Record<number, number> = { 4: 2 };

/** Miejsca bez łóżek: kafel na kategorię (liczba, adresy), kliknięcie otwiera okno z tabelą wszystkich adresów. */
export function HospitalPlaces({ structure }: { structure: HospitalStructure }) {
  const compact = useCompactPhone();
  const [open, setOpen] = useState<PlaceCategory | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const categories = placeCategories(structure);
  if (!categories.length) return null;
  // Adres budynku jest nad rzutem i w oknie, więc na kaflu nie powtarzamy go w każdej kategorii.
  const single = isSingleBuilding(structure);
  const tileWhere = (category: PlaceCategory) => `${bedBuildingsLabel(category.rows, single) ?? where(category)}${category.noDoctor ? " · bez lekarza" : ""}`;
  return <div className={styles.places}>
    <h3 className={styles.title}>Miejsca bez łóżek <span className={styles.hint}>· wybierz, aby zobaczyć adresy</span></h3>
    <ul className={`${styles.tiles}${categories.length < 3 ? ` ${styles.few}` : ""}`} style={{ "--places-wide": categories.length, "--places-medium": MEDIUM_COLUMNS[categories.length] ?? 3 } as CSSProperties}>
      {categories.map((category) => <li key={category.key}>
        <button type="button" aria-haspopup="dialog" onClick={(event) => { opener.current = event.currentTarget; setOpen(category); }}>
          <span className={styles.label}>{compact ? category.label.replace("Poradnie specjalistyczne (AOS)", "Poradnie specjalistyczne") : category.label}</span>
          <span className={styles.value}><b>{integer(category.count)}</b> {plural(category.count, ...category.unit)}</span>
          <span className={styles.where}>{tileWhere(category)}</span>
        </button>
      </li>)}
    </ul>
    {open ? <Dialog title={open.label} returnFocus={opener} onClose={() => setOpen(null)}>
      <p className={styles.lead}><b>{total(open)}</b> · {where(open)}</p>
      <PlacesTable category={open} />
    </Dialog> : null}
  </div>;
}

/** Budynki z oddziałami i pozostałe adresy mają osobne nagłówki, gdy kategoria ma jedne i drugie. */
function PlacesTable({ category }: { category: PlaceCategory }) {
  const { beds, rest } = splitByBeds(category.rows);
  const split = beds.length > 0 && rest.length > 0;
  const groups = split ? [{ title: beds.length === 1 ? "Budynek z oddziałami" : "Budynki z oddziałami", rows: beds }, { title: "Pozostałe adresy", rows: rest }] : [{ title: null, rows: category.rows }];
  const described = category.rows.some((row) => row.items.length);
  return <table className={`${base.table} ${styles.table} sticky-head ${category.cities === 1 ? styles.oneCity : ""}`}>
    <thead><tr><th className={styles.cityCol}>Miejscowość</th><th>Adres</th>{described ? <th className={styles.items}>Co tam jest</th> : null}{category.counted ? <th className={base.num}>Liczba</th> : null}</tr></thead>
    <tbody>
      {groups.map(({ title, rows }) => <Fragment key={title ?? "all"}>
      {title ? <tr><th colSpan={4} scope="colgroup" className={styles.group}>{title}</th></tr> : null}
      {rows.map((row, i) => <tr key={`${row.city}|${row.street}`}>
        {/* Miejscowość tylko w pierwszym wierszu grupy; dla czytnika ekranu w każdym. */}
        <td className={`${styles.city} ${styles.cityCol}`}>{rows[i - 1]?.city === row.city ? <span className={styles.repeat}>{row.city}</span> : row.city}</td>
        <td><b className={styles.street}>{row.street}</b>{row.beds && !split ? <small>budynek z oddziałami</small> : null}{row.items.length ? <small className={styles.phoneItems}>{row.items.join(", ")}</small> : null}</td>
        {described ? <td className={styles.items}>{row.items.join(", ")}</td> : null}
        {category.counted ? <td className={base.num}>{row.count}</td> : null}
      </tr>)}
      </Fragment>)}
    </tbody>
  </table>;
}
