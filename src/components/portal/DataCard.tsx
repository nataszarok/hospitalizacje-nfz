import Link from "next/link";
import type { ReactNode } from "react";
import { PortalIcon } from "@/components/portal/PortalIcon";
import styles from "./DataCard.module.css";
import { EstimateBadge } from "./EstimateBadge";
import { HelpLines, InfoTip } from "@/components/InfoTip";

export const HOSPITALIZATION_SOURCE = "Dane NFZ o hospitalizacjach";

export interface DataCardProps {
  id: string;
  kicker: string;
  title: string;
  lead?: ReactNode;
  children: ReactNode;
  /** Opis pod wykresem: jak czytać wykres i co stoi za liczbami. */
  description?: ReactNode;
  /**
   * Instrukcja czytania wykresu (co znaczy punkt, pole, linia): kursywą pod wykresem, na całej szerokości karty.
   * W układzie `aside` oddziela instrukcję od treści w kolumnie po lewej (wniosek i opis zostają przy tytule).
   */
  note?: ReactNode;
  href?: string;
  cta?: string;
  /** Źródło w stopce; `null` — bez źródła (np. raport ze wspólnym źródłem na dole strony). Bez źródła, plakietki i linku karta nie ma stopki. */
  source?: string | null;
  /** Objaśnienie pod „?” za tytułem (DESIGN.md 6.3): treść pomocnicza, która nie mieści się obok wykresu. */
  help?: (string | [term: string, text: string])[];
  /** Dane z estymacją wartości „<5” (znacznik „Szacunek”). */
  estimate?: boolean;
  wide?: boolean;
  /** `start`: wykres od góry (karty obok siebie z listami mają wiersze na tej samej wysokości). */
  chartAlign?: "center" | "start";
  headingLevel?: 2 | 3;
  /**
   * `aside`: tekst (etykieta, tytuł, wniosek, opis) w wąskiej kolumnie po lewej (25%), wykres obok (75%); stopka pod obiema.
   * Karta zajmuje cały wiersz (raport: jedna karta = jeden wiersz). Do 900 px tekst nad wykresem.
   */
  layout?: "stack" | "aside";
  /**
   * Tylko `aside`: wysokość karty wyznacza wykres, a kolumna tekstu jest do niej przycięta (np. lista obok mapy pokazuje
   * tyle wierszy, ile się mieści — `useFitList`). Do 900 px (tekst nad wykresem) bez przycięcia.
   */
  fitText?: boolean;
  /**
   * Tylko `aside`, odwrotnie niż `fitText`: wysokość karty wyznacza kolumna tekstu, a wykres jest do niej przycięty
   * (np. długa lista wierszy przewijana w swoim pudełku). Do 900 px bez przycięcia — wykres sam ogranicza wysokość.
   */
  fitChart?: boolean;
}

/** Karta z wykresem: pytanie, liczba, wykres, opis i stopka ze źródłem oraz linkiem do pełnego widoku. */
export function DataCard({ id, kicker, title, lead, children, description, note, href, cta, source = HOSPITALIZATION_SOURCE, help, estimate = true, wide = false, chartAlign = "center", headingLevel = 3, layout = "stack", fitText = false, fitChart = false }: DataCardProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const heading = <Heading id={id} className={styles.title}>{title}{help?.length ? <> <InfoTip ariaLabel={`Jak czytać: ${title}`} label={<HelpLines lines={help} />} /></> : null}</Heading>;
  const footer = estimate || source || (href && cta) ? <footer className={`${styles.footer} ${layout === "aside" ? styles.asideFooter : ""}`}>
    {estimate ? <EstimateBadge /> : null}
    {source ? <span className={styles.source}>{source}</span> : null}
    {href && cta ? <Link className={styles.link} href={href}>{cta} <PortalIcon name="arrow" size={16} /></Link> : null}
  </footer> : null;
  if (layout === "aside") return <article id={`${id}-karta`} className={`${styles.card} ${styles.aside}`} aria-labelledby={id}>
    <div className={`${styles.asideText} ${fitText ? styles.asideTextFit : ""}`}>
      <span className={styles.kicker}>{kicker}</span>
      {heading}
      {lead ? <p className={styles.lead}>{lead}</p> : null}
      {description ? <div className={styles.description}>{description}</div> : null}
    </div>
    <div className={`${styles.chart} ${styles.asideChart} ${fitChart ? styles.asideChartFit : ""}`}>{children}</div>
    {note ? <p className={`${styles.note} ${styles.asideNote}`}>{note}</p> : null}
    {footer}
  </article>;
  return <article className={`${styles.card} ${wide ? styles.wide : ""} ${chartAlign === "start" ? styles.alignStart : ""}`} aria-labelledby={id}>
    <span className={styles.kicker}>{kicker}</span>
    {heading}
    {lead ? <p className={styles.lead}>{lead}</p> : null}
    <div className={`${styles.chart} ${chartAlign === "start" ? styles.chartStart : ""}`}>{children}</div>
    {note ? <p className={styles.note}>{note}</p> : null}
    {description ? <div className={styles.description}>{description}</div> : null}
    {footer}
  </article>;
}

/** Legenda wykresu: kolorowe kwadraty z etykietami. */
/** `align="start"`: legenda do lewej (przy tekście, nie pod wykresem). */
export function Legend({ items, align = "center" }: { items: { label: string; color: string; border?: string }[]; align?: "center" | "start" }) {
  return <div className={`${styles.legend} ${align === "start" ? styles.legendStart : ""}`} aria-hidden="true">
    {items.map((item) => <span key={item.label}><i style={{ background: item.color, border: item.border ? `1px solid ${item.border}` : undefined }} />{item.label}</span>)}
  </div>;
}
