import type { ReactNode } from "react";
import styles from "./PageHeader.module.css";

/**
 * Liczba w pasku nagłówka: etykieta, wartość i krótki dopisek. `unit`: słowo po liczbie w pasku faktów na telefonie
 * („693 grupy aktywne”), jak `CardKpis` na kartach.
 */
export interface PageHeaderKpi {
  label: ReactNode; value: ReactNode; unit?: string; note?: ReactNode;
  /** Wartość po zmianie (np. symulacja): wiersz w kolorze sygnału pod liczbą; liczba w boksie zostaje wartością pierwotną. */
  change?: ReactNode;
}

/**
 * Nagłówek strony modułu (np. „Hospitalizacje w Polsce”, „Grupy JGP”): kolorowy pas na całą szerokość,
 * etykieta nad tytułem, tytuł, wstęp i pola z liczbami. `children`: elementy pod liczbami (spis treści, metoda).
 * `compact`: niższy pas i mniejszy tytuł (narzędzia, w których liczy się miejsce na wykres); `actions`: przyciski obok tytułu.
 */
export function PageHeader({ eyebrow, title, lead, kpis, compact, actions, children }: {
  eyebrow: ReactNode; title: ReactNode; lead?: ReactNode; kpis?: PageHeaderKpi[]; compact?: boolean; actions?: ReactNode; children?: ReactNode;
}) {
  return <header className={`${styles.header} ${compact ? styles.compact : ""}`}>
    <div className={styles.container}>
      <span className={styles.eyebrow}>{eyebrow}</span>
      {actions ? <div className={styles.titleRow}><h1 className={styles.title}>{title}</h1><div className={styles.actions}>{actions}</div></div> : <h1 className={styles.title}>{title}</h1>}
      {lead ? <div className={styles.lead}>{lead}</div> : null}
      {kpis?.length ? <PageKpis kpis={kpis} /> : null}
      {children}
    </div>
  </header>;
}

/** Pola z liczbami nagłówka. `compact`: niskie boksy bez dopisków (pełny ekran, w którym nagłówka strony nie ma). */
export function PageKpis({ kpis, compact }: { kpis: PageHeaderKpi[]; compact?: boolean }) {
  return <dl className={`${styles.kpis} ${compact ? styles.kpisCompact : ""}`}>
    {kpis.map((kpi, i) => <div key={i}><dt>{kpi.label}</dt><dd>{kpi.value}{kpi.unit ? <em className={styles.unit}> {kpi.unit}</em> : null}</dd>{kpi.change ? <strong className={styles.change}>{kpi.change}</strong> : null}{kpi.note ? <span>{kpi.note}</span> : null}</div>)}
  </dl>;
}

/** Kontener treści o szerokości nagłówka. */
export const pageContainerClass = styles.container;
