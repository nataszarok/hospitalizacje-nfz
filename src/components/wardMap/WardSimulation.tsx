"use client";

import { useRef, type ReactNode } from "react";
import { Modal } from "@/components/portal/Modal";
import { formatCityName, shortenName } from "@/lib/formatters";
import { wardInText, type NearestTable, type WardBase, type WardQuestion, type WardQuestionsFile, type WardTable } from "@/lib/wardMap";
import { expectedComparison, type ClosureImpact, type WardClosure } from "@/lib/wardSimulation";
import { SimulationChangeMap } from "./SimulationChangeMap";
import styles from "./WardMap.module.css";

const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const cap = (text: string) => text.charAt(0).toLocaleUpperCase("pl-PL") + text.slice(1);
const changes = (n: number) => `${n} ${n === 1 ? "zmiana" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "zmiany" : "zmian"}`;

/**
 * Zamknięcie słowami: placówka, miejsce (adres zamknięcia albo miasto siedziby) i oddział albo „cały szpital”
 * („szpital”, gdy zamknięcie dotyczy jednego adresu).
 */
export function closureText(closure: WardClosure, files: Pick<WardQuestionsFile, "providers" | "questions">, places?: WardBase["places"]): { name: string; city: string; what: string } {
  const provider = files.providers.find((p) => p[3] === closure.provider);
  const question = closure.ward ? files.questions[closure.ward] : null;
  const address = closure.place !== null ? places?.[closure.place]?.label : undefined;
  return {
    name: provider?.[0] ?? closure.provider, city: address ?? (provider ? formatCityName(provider[1]) : ""),
    what: closure.ward ? (question ? wardInText(question) : closure.ward) : closure.place !== null ? "szpital" : "cały szpital",
  };
}

/**
 * Pasek symulacji nad mapą (zasady 9): tylko gdy coś zamknięto. Chip = jedno zamknięcie (✕ cofa je),
 * „Podsumowanie” otwiera okno, „Wyczyść” cofa wszystko.
 */
export function SimulationBar({ closures, files, places, onRemove, onSummary, onClear }: {
  closures: WardClosure[];
  files: Pick<WardQuestionsFile, "providers" | "questions">;
  places?: WardBase["places"];
  onRemove: (closure: WardClosure) => void;
  onSummary: () => void;
  onClear: () => void;
}) {
  if (!closures.length) return null;
  return <div className={styles.simBar} role="region" aria-label="Symulacja">
    <b>Symulacja:</b>
    <ul className={styles.simChips}>
      {closures.map((closure) => {
        const { name, city, what } = closureText(closure, files, places);
        const text = `${shortenName(name, 48)}${city ? ` (${city})` : ""} · ${what}`;
        return <li key={`${closure.provider}:${closure.ward}@${closure.place}`}>
          <button type="button" onClick={() => onRemove(closure)} title={`Cofnij tę zmianę: ${name} · ${what}`} aria-label={`Cofnij zamknięcie: ${name} · ${what}`}>
            <span aria-hidden="true">✕</span> {text}
          </button>
        </li>;
      })}
    </ul>
    <span className={styles.simActions}>
      <button type="button" onClick={onSummary}>Podsumowanie</button>
      <button type="button" onClick={onClear}>Wyczyść</button>
    </span>
  </div>;
}

/** Punkty „W skrócie” (zasady 6): te same fakty co zdanie-historia, jeden punkt = jedna myśl. */
export function impactPoints(impact: ClosureImpact, ward: string, gminaName: (k: number) => string): { label: string; text: ReactNode }[] {
  const { group } = impact; const out: { label: string; text: ReactNode }[] = [];
  const same = impact.receivers.filter((r) => r.sameAddress);
  if (same.length) out.push({ label: "Ten sam adres", text: <>zostaje {ward} innego podmiotu ({same.map((r) => shortenName(r.name, 60)).join("; ")}); przejmie {impact.sameAddress >= impact.moved - 0.5 ? "cały wolumen" : `${number(impact.sameAddress)} ${group.unit}`}.</> });
  if (!impact.affected) return out;
  const cmp = { more: "oddział przyjmował też pacjentów z dalszych miejscowości", less: "część mieszkańców już dziś jedzie do innej placówki", same: "mniej więcej tyle, ile miał oddział" }[expectedComparison(impact)];
  out.push({ label: "Kogo dotyczy", text: <>{number(impact.affected)} osób ({group.label}), dla których był to najbliższy oddział. Ten obszar ma ok. {number(impact.expected)} {group.unit} rocznie (szacunek z płci i wieku) — {cmp}.</> });
  out.push({ label: "Dojazd", text: <>średnio <b>{number(impact.before)} → {number(impact.after)} min</b> bez korków, {number(impact.beforePeak)} → {number(impact.afterPeak)} min w szczycie. Ponad 45 min będzie miało {number(impact.newFar)} osób.</> });
  if (impact.worst) out.push({ label: "Najbardziej odczuje", text: <>gmina {gminaName(impact.worst.gmina)} ({number(impact.worst.before)} → {number(impact.worst.after)} min).</> });
  return out;
}

/** Dokąd pojadą pacjenci: placówki, które przejmą pacjentów (dziś, przybędzie, zmiana obciążenia). */
export function ReceiversTable({ impact, limit = 6 }: { impact: Pick<ClosureImpact, "receivers" | "group">; limit?: number }) {
  const rows = impact.receivers.slice(0, limit);
  if (!rows.length) return null;
  return <table className={styles.simTable}>
    <thead><tr><th scope="col">Placówka</th><th scope="col">Łóżka</th><th scope="col">Dziś</th><th scope="col">Przybędzie</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.place}>
      <th scope="row" title={r.name}><b>{r.city}</b>{r.sameAddress ? " · ten sam adres" : ""}<small>{shortenName(r.name, 44)}</small></th>
      <td>{r.beds ? number(r.beds) : "—"}{r.beds ? <small>{number((r.current + r.added) / r.beds)} na łóżko po zmianie</small> : null}</td>
      <td>{number(r.current)}</td>
      <td><b>+{number(r.added)}</b>{r.current ? <small>+{number((r.added / r.current) * 100)}%</small> : null}</td>
    </tr>)}</tbody>
  </table>;
}

/**
 * Okno podsumowania symulacji (zasady 12): otwiera się po zamknięciu w dymku kropki i z paska („Podsumowanie”).
 * Tytuł, jedno zdanie, 4 liczby w zwartej liście, mapa zmiany (gdzie dojazd się wydłuży, dokąd pojadą pacjenci) z tabelą
 * przejmujących placówek, punkty „W skrócie”; „Zobacz na mapie” i „Cofnij zmianę”. Bez osobnej strony raportu.
 * Liczby dotyczą pytania na mapie i jego grupy pacjentów.
 */
export function SimulationDialog({ impact, question, closures, files, base, map, onClose, onUndo }: {
  impact: ClosureImpact;
  question: WardQuestion;
  closures: WardClosure[];
  files: Pick<WardQuestionsFile, "providers" | "questions" | "year">;
  base: WardBase;
  /** Mapa zmiany: tabela pytania, najbliższy adres przed i po, zamknięte adresy (indeksy `WardBase.places`). */
  map?: { table: Pick<WardTable, "places">; before: NearestTable; after: NearestTable; closedPlaces: number[] };
  onClose: () => void;
  onUndo: () => void;
}) {
  const mapButton = useRef<HTMLButtonElement>(null);
  const { group } = impact; const ward = wardInText(question); const year = files.year;
  const one = closures.length === 1 ? closureText(closures[0], files, base.places) : null;
  const title = one ? `Bez: ${one.what} · ${shortenName(one.name, 70)}` : `Symulacja: ${changes(closures.length)}`;
  const same = impact.receivers.filter((r) => r.sameAddress);
  const top = impact.receivers[0];
  let lead: ReactNode; let rows: [string, ReactNode, ReactNode][] = [];
  const movedRow: [string, ReactNode, ReactNode] = [`${cap(group.unit)} do przeniesienia`, number(impact.moved), `${year}${impact.closedCities.length ? ` · ${impact.closedCities.join(", ")}` : ""}`];
  if (!impact.moved) {
    lead = <>Zamknięte placówki nie mają w {year} r. hospitalizacji w pytaniu „{question.label}”. Wybierz inny oddział w panelu.</>;
  } else if (!impact.affected) {
    lead = same.length ? <>Pod tym samym adresem zostaje {ward} innego podmiotu ({same.map((r) => shortenName(r.name, 60)).join("; ")}). Nikt nie ma dalej; ten oddział przejmie pacjentów.</>
      : <>Nikomu nie wydłuża się dojazd do najbliższego oddziału.</>;
    rows = [movedRow, ...same.map((r): [string, ReactNode, ReactNode] => ["Przejmie oddział pod tym samym adresem", `+${number(r.added)}`, r.current ? `+${number((r.added / r.current) * 100)}% obciążenia` : r.city])];
  } else {
    lead = <>Dalej do najbliższego oddziału ({ward}) będzie miało <b>{number(impact.affected)} osób</b> — {group.label}.</>;
    rows = [movedRow,
      ["Ich dojazd, średnio", `${number(impact.before)} → ${number(impact.after)} min`, `w szczycie ${number(impact.beforePeak)} → ${number(impact.afterPeak)} min`],
      ["Ponad 45 min po zmianie", number(impact.newFar), `osób; w szczycie ${number(impact.newFarPeak)}`],
      ...(top ? [["Przejmie najwięcej", `+${number(top.added)}`, top.city] as [string, ReactNode, ReactNode]] : [])];
  }
  const points = impact.moved ? impactPoints(impact, ward, (k) => base.gminy[k].name) : [];

  return <Modal kicker={`Symulacja zamknięcia${one?.city ? ` · ${one.city}` : ""}`} title={title} onClose={onClose} initialFocus={mapButton}
    footer={<>
      <button ref={mapButton} type="button" className={styles.simPrimary} onClick={onClose}>Zobacz na mapie</button>
      <button type="button" className={styles.simLink} onClick={onUndo}>Cofnij zmianę</button>
    </>}>
    <p className={styles.simLead}>{lead}</p>
    {rows.length ? <dl className={styles.simKpis}>
      {rows.map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd>{value}{note ? <small>{note}</small> : null}</dd></div>)}
    </dl> : null}
    {map && impact.moved ? <section className={styles.simSection} aria-label="Dokąd pojadą pacjenci">
      <h3>Gdzie dojazd się wydłuży i dokąd pojadą pacjenci</h3>
      <SimulationChangeMap base={base} table={map.table} before={map.before} after={map.after} impact={impact} closedPlaces={map.closedPlaces} />
      <ReceiversTable impact={impact} />
    </section> : null}
    {points.length ? <section className={styles.simPoints} aria-label="W skrócie">
      <h3>W skrócie</h3>
      <ul>{points.map((p) => <li key={p.label}><b>{p.label}:</b> {p.text}</li>)}</ul>
    </section> : null}
    <p className={styles.simNote}>Grupa pacjentów: {group.label} ({group.pct}% {group.unit} tego oddziału w Polsce). Dojazd samochodem do najbliższego oddziału; „dokąd pojadą” to szacunek z łóżek i czasu dojazdu.</p>
  </Modal>;
}
