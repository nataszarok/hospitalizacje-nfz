"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArticleToc } from "@/components/articles/ArticleToc";
import { YearPlayer } from "@/components/YearPlayer";
import { DataCard } from "@/components/portal/DataCard";
import { pageContainerClass } from "@/components/portal/PageHeader";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import {
  filterHospitals, liquidityByStaffShare, liquidityRange, rowsForYear, STAFF_BASES, STAFF_MEASURES, staffDistribution, staffShareOf,
  type FinanceHospital, type FinanceReport, type FinanceRow,
} from "@/lib/financeReport";
import { DEFAULT_FINANCE_STATE, financeUrlSearch, readFinanceUrlState, type FinanceUrlState } from "@/lib/financeUrlState";
import { formatCityName } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import { hospitalHref } from "@/lib/portalLinks";
import { ridgeDomain } from "@/lib/ridge";
import { loadFinanceReport } from "@/lib/staticData";
import base from "@/components/jgp/JgpPage.module.css";
import catalog from "@/components/jgp/JgpCatalog.module.css";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import { percent, ratio } from "./FinanceCharts";
import { FinanceLiquidityMap, LowestLiquidityList } from "./FinanceLiquidityMap";
import { FinanceRidge } from "./FinanceRidge";
import { FinanceScatter } from "./FinanceScatter";
import styles from "./FinanceReport.module.css";

/**
 * Części wspólne raportów finansów: `/finanse` (stan na koniec najnowszego roku) i `/finanse/w-latach` (te same szpitale
 * w kolejnych latach). Wczytanie danych i filtr poziomu sieci w adresie, panel boczny, karty z opcjonalnym suwakiem lat.
 */

export const hospitalsText = (n: number) => `${n.toLocaleString("pl-PL")} ${plural(n, "szpital", "szpitale", "szpitali")}`;

/** Karta raportu: tekst 25%, wykres 75%; źródło jest jedno, w przypisie na dole strony. */
export const FINANCE_CARD = { estimate: false, source: null, layout: "aside" as const };

/** Raport z pliku finansów i filtr poziomu sieci zapisany w adresie (`poziom`, sortowanie tabeli). */
export function useFinanceReport() {
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<FinanceUrlState>(DEFAULT_FINANCE_STATE);
  useEffect(() => {
    let cancelled = false;
    loadFinanceReport().then((data) => {
      if (cancelled) return;
      setReport(data);
      setState(readFinanceUrlState(window.location.search, data.levels.length));
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const write = useCallback((next: FinanceUrlState) => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${financeUrlSearch(next)}${window.location.hash}`);
    setState(next);
  }, []);
  const view = useMemo(() => {
    if (!report) return null;
    const level = state.level === null ? "" : report.levels[state.level] ?? "";
    return { level, list: filterHospitals(report.hospitals, level) };
  }, [report, state.level]);
  return { report, failed, state, write, view };
}

/** Panel po lewej: filtr poziomu sieci PSZ i spis treści raportu (przyklejone). */
export function FinanceSide({ levels, state, write, toc }: {
  levels: string[]; state: FinanceUrlState; write: (next: FinanceUrlState) => void; toc: readonly { id: string; label: string }[];
}) {
  return <aside className={styles.side} aria-label="Ustawienia i spis treści">
    <label className={styles.sideFilter}>
      <span className={catalog.label}>Sieć szpitali (PSZ)</span>
      <select value={state.level ?? ""} disabled={!levels.length} onChange={(event) => write({ ...state, level: event.target.value === "" ? null : Number(event.target.value) })}>
        <option value="">wszystkie poziomy</option>
        {levels.map((level, i) => <option key={level} value={i}>{level}</option>)}
      </select>
    </label>
    <ArticleToc items={[...toc]} title="W tym raporcie" className={styles.toc} />
  </aside>;
}

/** Strona przed wczytaniem danych: szkielet układu albo komunikat błędu. */
export function FinanceLoading({ header, side, failed }: { header: ReactNode; side: ReactNode; failed: boolean }) {
  return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side}
      <div className={styles.content}>
        {failed ? <p role="alert">Nie udało się pobrać danych finansów. Odśwież stronę.</p> : <>
          <LoadingStatus>Wczytywanie raportu finansów</LoadingStatus>
          <Skeleton height={340} />
          <Skeleton height={340} />
        </>}
      </div>
    </div>
  </main>;
}

/** Szpital jako kropka na górze rozkładu: nazwa, miasto i poziom w dymku, link do karty. */
function ridgePoint(row: FinanceRow, value: number) {
  const h = row.hospital;
  return { key: h.nip, name: h.name, value, context: `${formatCityName(h.city)} · ${h.level}`, href: h.regions[0] ? hospitalHref(h.regions[0], h.nip) : null };
}

/** Przełącznik podstawy udziału kadry: od kosztów operacyjnych albo od przychodów (`STAFF_BASES`). */
function StaffBaseSwitch({ value, onChange }: { value: number; onChange: (index: number) => void }) {
  return <div className={base.segmented} role="group" aria-label="Udział kadry liczony od">
    {STAFF_BASES.map((b, i) => <button key={b.key} type="button" aria-pressed={i === value} onClick={() => onChange(i)}>{b.label}</button>)}
  </div>;
}

/** Karta z wykresem jednego roku. `slider`: suwak lat (rok startowy — najnowszy), bez niego zawsze najnowszy rok. */
interface YearCardProps { list: FinanceHospital[]; years: string[]; slider?: boolean }

/** Rok karty z suwakiem: indeks w latach raportu (`null` = najnowszy), wiersze roku i suwak (gdy `slider`). */
function useYearPick({ list, years, slider }: YearCardProps) {
  const [pick, setPick] = useState<number | null>(null);
  const index = slider ? pick ?? years.length - 1 : years.length - 1;
  const year = years[index] ?? "";
  const rows = useMemo(() => rowsForYear(list, year), [list, year]);
  const allRows = useMemo(() => slider ? years.flatMap((y) => rowsForYear(list, y)) : rows, [list, years, rows, slider]);
  const player = slider && years.length > 1 ? <YearPlayer years={years} index={index} onIndex={setPick} /> : null;
  return { year, rows, allRows, player };
}

const SLIDER_HELP = "Suwak nad wykresem zmienia rok; przycisk odtwarza lata po kolei. Każdy rok liczy szpitale ze sprawozdaniem za ten rok.";

/** „Ile kosztuje kadra w poszczególnych szpitalach?”: rozkład udziału kadry z przełącznikami miary i podstawy. */
export function StaffDistributionCard({ levels, ...props }: YearCardProps & { levels: string[] }) {
  const { year, rows, allRows, player } = useYearPick(props);
  const [measureIndex, setMeasure] = useState(0);
  const [baseIndex, setBase] = useState(0);
  const measure = STAFF_MEASURES[measureIndex], by = STAFF_BASES[baseIndex];
  const share = staffShareOf(measure, by);
  const dist = staffDistribution(rows, levels, share);
  // Oś z wybranej miary i podstawy: przełącznik zmienia zakres osi tak, żeby rozkład wypełnił wykres. Z suwakiem zakres
  // jest ze wszystkich lat (oś nie skacze przy odtwarzaniu). Pełny zakres (od najmniejszej do największej wartości),
  // bez przycinania do percentyli: każdy szpital stoi na osi przy swojej wartości.
  const shares = (props.slider ? allRows : rows).map((r) => share(r.year))
    .filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  const domain = shares.length ? ridgeDomain(shares) : undefined;
  const top = [...dist.groups].sort((a, b) => (b.median ?? 0) - (a.median ?? 0));
  if (!dist.stats) return null;
  return <DataCard id="finanse-kadra-rozklad" {...FINANCE_CARD} kicker={`Koszty · ${year}`} title="Ile kosztuje kadra w poszczególnych szpitalach?"
    lead={<>W połowie szpitali kadra to od <strong>{percent(dist.stats.q1)}</strong> do <strong>{percent(dist.stats.q3)}</strong> {by.of}. Mediana: {percent(dist.stats.median)}.</>}
    help={[
      `Udział ${by.in}: ${measure.long}. Przełączniki nad wykresem zmieniają miarę (z kontraktami albo bez) i podstawę (koszty działalności operacyjnej albo przychody).`,
      "Przychody: ze sprzedaży, pozostałe operacyjne i finansowe. Od przychodów udział ponad 100% znaczy, że kadra kosztuje więcej, niż szpital ma przychodów.",
      "Góra: ile szpitali ma dany udział. Ciemniejszy pas: środkowa połowa szpitali. Linia kropkowana: mediana. Kropka pod górą: jeden szpital.",
      "Oś obejmuje wszystkie szpitale, od najmniejszego do największego udziału, i zmienia się z przełącznikami: zakres zawsze pasuje do wybranej miary i podstawy. Filtr poziomu po lewej zawęża wykres do jednego poziomu sieci.",
      "Usługi obce to zwykle kontrakty lekarzy i pielęgniarek. Bez nich udział jest niższy i bardziej różny: część szpitali zatrudnia na etat, część na kontrakt.",
      "Najedź na kropkę, żeby zobaczyć szpital. Kliknij, żeby przypiąć dymek z linkiem do karty szpitala.",
      `Szpitale z podziałem kosztów według rodzaju: ${hospitalsText(dist.points.length)} z ${rows.length}.`,
      ...(player ? [`${SLIDER_HELP} Oś jest wspólna także dla wszystkich lat.`] : []),
    ]}
    description={<>
      {top.length > 1 ? <p>Najwyższa mediana: szpitale <b>{top[0].level}</b> ({percent(top[0].median)}). Najniższa: {top.at(-1)!.level} ({percent(top.at(-1)!.median)}).</p> : null}
      <p>Kadra co najmniej 80% {by.of}: <b>{hospitalsText(dist.above)}</b>.</p>
      {measureIndex === 1 ? <p>Bez usług obcych szpitale z dużą liczbą kontraktów mają niski udział, choć kadra kosztuje je tyle samo.</p> : null}
    </>}>
    <div className={styles.ridgeCard}>
      {player}
      <div className={styles.controlRow}>
        <div className={base.segmented} role="group" aria-label="Miara kosztów kadry">
          {STAFF_MEASURES.map((m, i) => <button key={m.key} type="button" aria-pressed={i === measureIndex} onClick={() => setMeasure(i)}>{m.label}</button>)}
        </div>
        <StaffBaseSwitch value={baseIndex} onChange={setBase} />
      </div>
      <FinanceRidge label={`Udział kadry ${by.in}: ${hospitalsText(dist.points.length)}, ${year}`} valueLabel={`Kadra ${by.short}`} format={(v) => percent(v)}
        size="tall" animate domain={domain} points={dist.points.map(({ row, value }) => ridgePoint(row, value))} />
    </div>
  </DataCard>;
}

/** „Gdzie są szpitale z problemem płynności?”: mapa płynności z listą najniższej płynności. */
export function LiquidityMapCard(props: YearCardProps) {
  const { year, rows, player } = useYearPick(props);
  return <DataCard id="finanse-mapa" {...FINANCE_CARD} fitText kicker={`Płynność · ${year}`} title="Gdzie są szpitale z problemem płynności?"
    lead={<>Im niższa płynność, tym <strong>większa i ciemniejsza</strong> kropka.</>}
    help={[
      "Kropka: szpital w mieście siedziby; sprawozdanie obejmuje wszystkie jego placówki.",
      "Wielkość: rośnie coraz szybciej, im niższa płynność. Różnice między szpitalami z płynnością powyżej 1 są małe, a szpitale z płynnością poniżej 0,5 wyraźnie się wyróżniają.",
      `Bilans na 31 grudnia ${year} r.`,
      ...(player ? [`${SLIDER_HELP} Wielkość kropki ma jedną skalę dla wszystkich lat: od najwyższej do najniższej płynności szpitali w latach raportu.`] : []),
    ]}
    description={<LowestLiquidityList rows={rows} />}>
    {player ? <div className={styles.ridgeCard}>
      {player}
      <FinanceLiquidityMap rows={rows} year={year} range={liquidityRange(props.list)} />
    </div> : <FinanceLiquidityMap rows={rows} year={year} />}
  </DataCard>;
}

/** „Czy szpitale z droższą kadrą mają gorszą płynność?”: wykres punktowy z przełącznikiem podstawy udziału kadry. */
export function StaffLiquidityCard(props: YearCardProps) {
  const { year, rows, allRows, player } = useYearPick(props);
  const [baseIndex, setBase] = useState(0);
  const by = STAFF_BASES[baseIndex];
  const share = staffShareOf(STAFF_MEASURES[0], by);
  const groups = liquidityByStaffShare(rows, share);
  const [low, , high] = groups.groups;
  return <DataCard id="finanse-kadra" {...FINANCE_CARD} kicker={`Płynność · kadra · ${year}`} title="Czy szpitale z droższą kadrą mają gorszą płynność?"
    lead={high && low ? <>Kadra ponad <strong>{percent(high.from)}</strong> {by.of}: mediana płynności <strong>{ratio(high.liquidity)}</strong> ({percent(high.below1)} poniżej 1). Kadra do {percent(low.to)}: <strong>{ratio(low.liquidity)}</strong> ({percent(low.below1)} poniżej 1).</> : null}
    help={[
      `Oś pozioma: wynagrodzenia, ubezpieczenia i usługi obce jako odsetek ${by.of}. Przełącznik nad wykresem zmienia podstawę: koszty działalności operacyjnej albo przychody (ze sprzedaży, pozostałe operacyjne i finansowe).`,
      "Oś pionowa: płynność bieżąca w skali logarytmicznej: 0,5 i 2 leżą tak samo daleko od 1.",
      `Grupy we wniosku: szpitale ułożone od najniższego do najwyższego udziału kadry i podzielone na trzy równe części (${hospitalsText(groups.count)} z podziałem kosztów, po ok. ${Math.round(groups.count / 3)}). Granice ${low ? percent(low.to) : ""} i ${high ? percent(high.from) : ""} to nie norma ani próg z przepisów: wynikają z danych (33. i 67. percentyl) i zmieniają się z rokiem, podstawą i filtrem poziomu.`,
      "Pionowe linie przerywane: granice tańszej i najdroższej trzeciej części szpitali.",
      ...(player ? [`${SLIDER_HELP} Osie są wspólne dla wszystkich lat, punkty przesuwają się między latami.`] : []),
    ]}
    description={<>
      <p>Punkt: szpital. Im dalej w prawo, tym większą część {by.of} pochłania kadra. Im niżej, tym gorsza płynność.</p>
      <p>Udział kadry nie rozróżnia etatów i kontraktów: oba sposoby zatrudnienia wchodzą do tej samej sumy.</p>
    </>}>
    <div className={styles.ridgeCard}>
      {player}
      <StaffBaseSwitch value={baseIndex} onChange={setBase} />
      <FinanceScatter rows={rows} year={year} axisRows={player ? allRows : undefined} share={share} shareLabel={`kadra ${by.in}`}
        cuts={high && low ? [{ value: low.to, label: `tańsza ⅓: do ${percent(low.to)}`, side: "left" }, { value: high.from, label: `najdroższa ⅓: od ${percent(high.from)}`, side: "right" }] : []} />
    </div>
  </DataCard>;
}
