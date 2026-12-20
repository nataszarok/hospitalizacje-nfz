"use client";

import Link from "next/link";
import { BoxSet } from "@/components/BoxSet";
import { TooltipSection } from "@/components/ChartTooltip";
import { SectionHead } from "@/components/jgp/JgpTabbedCard";
import { percent } from "@/components/finance/FinanceCharts";
import { FinanceStackBars } from "@/components/finance/FinanceStackBars";
import { EstimateBadge } from "@/components/portal/EstimateBadge";
import { CHART_COLORS } from "@/lib/chartPalette";
import { formatDay } from "@/lib/controlsReport";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { formatPln } from "@/lib/formatters";
import {
  controlsByYear, estimateLabel, monthsLabel, periodLabel, type ControlEstimate, type HospitalControlRow, type HospitalControls,
} from "@/lib/hospitalControls";
import { plural } from "@/lib/jgpDescription";
import { jgpHref } from "@/lib/portalLinks";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import styles from "./HospitalControls.module.css";

const ESTIMATE_TITLE = "Kwota za część roku: roczna kwota z zestawienia świadczeń NFZ razy udział miesięcy objętych kontrolą (w grupach JGP według hospitalizacji).";
const count = (n: number) => `${n} ${plural(n, "kontrola", "kontrole", "kontroli")}`;
/** Udział skutków w kwocie sprawdzanych świadczeń: mały udział z jednym miejscem po przecinku. */
const shareText = (share: number) => percent(share, share < 0.1 ? 1 : 0);

/**
 * Zakładka „Kontrole” karty szpitala: kontrole NFZ podmiotu z całego rejestru (nie tylko z roku karty).
 * Skutki finansowe stoją obok szacunku kwoty, którą szpital rozliczył z NFZ w obszarze kontroli w okresie objętym kontrolą
 * (grupy JGP albo zakresy umowy z opisu kontroli) — kontrola bada próbę, więc skutki są ułamkiem tej kwoty.
 */
export function HospitalControlsTab({ controls }: { controls: HospitalControls }) {
  return <>
    <SummarySection data={controls} />
    <ListSection data={controls} />
    <SourceSection />
  </>;
}

function SummarySection({ data }: { data: HospitalControls }) {
  const { total } = data;
  const rows = controlsByYear(data);
  const first = data.controls.at(-1)!, last = data.controls[0];
  const latestFull = [...data.nfz].reverse().find((n) => n.full);
  const span = `${(first.end ?? first.start ?? "").slice(0, 4)}–${(last.end ?? "").slice(0, 4)}`;
  return <section className={tabs.sec} aria-labelledby="s-kontrole">
    <SectionHead id="s-kontrole" question="Ile kontroli i za ile?" context={`Kontrole NFZ zakończone w latach ${span}`}
      helpLabel="Jak czytać podsumowanie kontroli" help={[
        ["Skutki finansowe", "— kwota z wystąpienia pokontrolnego: zwrot świadczeń rozliczonych bez podstawy i kary umowne."],
        ["Sprawdzane świadczenia", "— szacunek kwoty, którą szpital rozliczył z NFZ w obszarze kontroli (grupy JGP albo zakresy umowy z opisu) w okresie objętym kontrolą. Zestawienie świadczeń NFZ ma kwoty roczne od 2019 r."],
        ["Skutki / sprawdzane", "— tylko kontrole rozliczeń grup JGP: kontrolerzy sprawdzają próbę rozliczonych hospitalizacji. Kontrola warunków umowy (np. personelu) nie bada próby świadczeń, więc nie liczymy dla niej udziału."],
        ["Słupek", "— skutki kontroli zakończonych w roku. W dymku: wszystkie rozliczenia szpitala z NFZ w tym roku."],
      ]} />
    <p className={base.lead}>
      NFZ zakończył w szpitalu <b>{count(total.count)}</b>{total.negative ? <>, w tym {total.negative} z oceną negatywną</> : null}. Skutki finansowe razem: <b>{formatPln(total.amount)}</b>.
      {total.checked ? <> W kontrolach rozliczeń grup JGP skutki to <b>{shareText(total.amountWithEstimate / total.checked)}</b> kwoty, którą szpital rozliczył w sprawdzanych grupach i okresach ({formatPln(total.checked)}, szacunek).</> : null}
    </p>
    <BoxSet label="Kontrole szpitala" items={[
      { key: "count", label: "Kontrole", value: <b>{total.count}</b>, what: total.negative ? `${total.negative} z oceną negatywną` : "bez ocen negatywnych" },
      { key: "amount", label: "Skutki finansowe", value: <b>{formatPln(total.amount)}</b>, what: "zwroty i kary umowne" },
      { key: "checked", label: "Sprawdzane grupy JGP", value: <b>{total.checked ? formatPln(total.checked) : "—"}</b>, what: "rozliczenia w okresach kontroli, szacunek" },
      { key: "share", label: "Skutki / sprawdzane", value: <b>{total.checked ? shareText(total.amountWithEstimate / total.checked) : "—"}</b>,
        what: latestFull ? `rozliczenia NFZ ${latestFull.year}: ${formatPln(latestFull.value)}` : undefined },
    ]} />
    <h3 className={base.chartTitle}>Skutki finansowe kontroli w latach zakończenia</h3>
    <FinanceStackBars label={`Skutki finansowe kontroli w latach ${data.years[0]}–${data.years.at(-1)}`} selected={(last.end ?? "").slice(0, 4)}
      parts={[{ key: "amount", label: "Skutki finansowe", color: CHART_COLORS.data }]}
      rows={rows.map((r) => ({ key: r.year, values: [r.amount], total: r.amount, note: r.count ? formatPln(r.amount) : undefined, sub: r.count ? count(r.count) : undefined }))}
      extra={(row) => {
        const year = rows.find((r) => r.year === row.key);
        return year?.nfz ? <TooltipSection title="Rozliczenia z NFZ w roku" rows={[
          { label: "Wszystkie świadczenia", value: formatPln(year.nfz), hint: year.full ? undefined : "rok niepełny" },
          ...(year.amount ? [{ label: "Skutki kontroli", value: `${shareText(year.amount / year.nfz)} tej kwoty` }] : []),
        ]} /> : null;
      }}
      format={formatPln} />
  </section>;
}

function ListSection({ data }: { data: HospitalControls }) {
  return <section className={tabs.sec} aria-labelledby="s-kontrole-lista">
    <SectionHead id="s-kontrole-lista" question="Co sprawdzali kontrolerzy?" context="Kontrole od najnowszej"
      helpLabel="Jak czytać listę kontroli" help={[
        "Każda kontrola: temat, okres objęty kontrolą, ocena, skutki finansowe i stwierdzone nieprawidłowości z rejestru NFZ.",
        ["Pasek", "— kwota sprawdzanych świadczeń (szacunek, cały pasek) i skutki finansowe kontroli (część w kolorze)."],
        "Kontrola bada próbę świadczeń, a skutki dotyczą błędów w próbie, więc są ułamkiem kwoty sprawdzanych świadczeń.",
      ]} />
    <ol className={styles.list}>
      {data.controls.map((c) => <ControlItem key={c.id} control={c} />)}
    </ol>
  </section>;
}

function ControlItem({ control: c }: { control: HospitalControlRow }) {
  const negative = c.grade === "negatywna";
  return <li className={styles.item}>
    <div className={styles.itemHead}>
      <span className={styles.when}>{formatDay(c.start)} – {formatDay(c.end)}</span>
      <span className={`${styles.grade} ${negative ? styles.gradeNegative : ""}`}>ocena {c.grade}</span>
    </div>
    <h3 className={styles.topic}>{c.topic}</h3>
    <p className={styles.meta}>{c.unit} · <span title="Numer postępowania kontrolnego">{c.id}</span></p>
    {c.periods.length ? <p className={styles.meta}>Okres objęty kontrolą: {c.periods.map(periodLabel).join("; ")}</p> : null}
    <div className={styles.money}>
      <div>
        <span className={styles.moneyLabel}>Skutki finansowe</span>
        <b className={styles.moneyValue}>{c.amount === null ? "—" : formatPln(c.amount)}</b>
      </div>
      <div>
        <span className={styles.moneyLabel}>Sprawdzane świadczenia {c.estimates.some((e) => e.estimated) ? <EstimateBadge title={ESTIMATE_TITLE} /> : null}</span>
        <b className={styles.moneyValue}>{c.checkedValue === null ? "—" : formatPln(c.checkedValue)}</b>
      </div>
      <div>
        <span className={styles.moneyLabel}>Skutki / sprawdzane</span>
        <b className={styles.moneyValue}>{c.share === null ? "—" : shareText(c.share)}</b>
      </div>
    </div>
    {c.share === null && c.checkedValue !== null && c.amount ? <p className={styles.note}>Opis kontroli nie wymienia grup JGP: bez udziału skutków w kwocie zakresu (np. kontrola personelu nie bada próby świadczeń).</p> : null}
    {c.share !== null ? <div className={styles.bar} role="img" aria-label={`Skutki finansowe ${formatPln(c.amount ?? 0)} wobec ${formatPln(c.checkedValue ?? 0)} sprawdzanych świadczeń`}>
      <i style={{ width: `${Math.min(1, c.share) * 100}%` }} />
    </div> : null}
    {c.estimates.length ? <ul className={styles.estimates}>
      {c.estimates.map((e, i) => <EstimateLine key={i} estimate={e} />)}
    </ul> : <p className={styles.note}>Opis kontroli nie podaje okresu objętego kontrolą: bez szacunku sprawdzanych świadczeń.</p>}
    {c.findings.length ? <div className={styles.findings}>
      <span className={styles.moneyLabel}>Stwierdzone nieprawidłowości</span>
      <ul>{c.findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
    </div> : null}
    <details className={styles.details}>
      <summary>Zakres kontroli i zalecenia</summary>
      <p className={styles.scope}>{c.scope}</p>
      {c.recommendations.length ? <>
        <span className={styles.moneyLabel}>Zalecenia pokontrolne</span>
        <ol>{c.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ol>
      </> : null}
    </details>
  </li>;
}

/** Obszar szacunku: co (grupy JGP z linkami albo zakresy umowy), okres i kwota, lata z kwotą roczną. */
function EstimateLine({ estimate: e }: { estimate: ControlEstimate }) {
  const what = e.basis === "jgp"
    ? <>{e.codes.length > 1 ? "grupy" : "grupa"} JGP {e.codes.map((code, i) => <span key={code}>{i ? ", " : ""}<Link href={jgpHref(code)!}>{code}</Link></span>)}</>
    : e.basis === "zakres" ? <span title={e.names.join("; ")}>{estimateLabel(e)}</span> : estimateLabel(e);
  return <li>
    <span className={styles.estWhat}>{what}</span>
    {e.years.map(([year, full, months]) => <span key={year} className={styles.estYear}>
      {year}: {monthsLabel(months)}{months.length < 12 ? <> z {formatPln(full)} w roku</> : null}
    </span>)}
    {e.value !== null ? <b className={styles.estValue}>{formatPln(e.value)}</b> : null}
    {e.hospitalizations ? <span className={styles.estYear}>{e.hospitalizations.toLocaleString("pl-PL")} {plural(e.hospitalizations, "hospitalizacja", "hospitalizacje", "hospitalizacji")}</span> : null}
    {e.missingYears.length ? <span className={styles.estMissing}>bez kwot za {e.missingYears.join(", ")} r. (zestawienie NFZ od 2019 r.)</span> : null}
  </li>;
}

function SourceSection() {
  return <section className={tabs.sec} aria-labelledby="s-kontrole-zrodlo">
    <SectionHead id="s-kontrole-zrodlo" question="Skąd dane?" context="Rejestr kontroli NFZ i zestawienie świadczeń" />
    <ul className={styles.source}>
      <li>Kontrole: NFZ, „Szczegółowe informacje o wynikach kontroli przeprowadzonych przez Departament Kontroli” (BIP NFZ). Szpital: REGON podmiotu kontrolowanego w wykazie świadczeniodawców NFZ.</li>
      <li>Sprawdzane świadczenia: zestawienie świadczeń NFZ (kwoty roczne od 2019 r.). Kontrola części roku: kwota roczna razy udział miesięcy objętych kontrolą; w grupach JGP udział miesięcy według hospitalizacji szpitala.</li>
      <li>Okres objęty kontrolą i obszar (grupy JGP, kody zakresów umowy) odczytujemy z opisu zakresu kontroli. Kontrola warunków (np. personel) dotyczy całego zakresu umowy, choć sprawdza tylko wybrane miesiące.</li>
      <li>Wszystkie kontrole w Polsce: <Link href={DASHBOARD_HREFS.controls}>raport „Kontrole NFZ”</Link>.</li>
    </ul>
  </section>;
}
