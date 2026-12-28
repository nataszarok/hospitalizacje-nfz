"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Dialog } from "@/components/portal/Dialog";
import { HospitalLink } from "@/components/TableLinks";
import { ArticleToc } from "@/components/articles/ArticleToc";
import { YearPlayer } from "@/components/YearPlayer";
import { DataCard } from "@/components/portal/DataCard";
import { pageContainerClass } from "@/components/portal/PageHeader";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import {
  bucketRows, COST_SHARE_DEFAULT_BASE, costStructure, structureBaseTotal, total, LIQUIDITY_BUCKETS, liquidityByStaffShare, liquidityRange, rowsForYear, STAFF_BASES, STAFF_MEASURES, staffDistribution, staffShareOf,
  type FinanceBucket, type FinanceHospital, type FinanceReport, type FinanceRow,
  OUTSIDE_SERVICES_NOTE,
} from "@/lib/financeReport";
import { CHART_COLORS, SEVERITY_COLORS } from "@/lib/chartPalette";
import type { lossYearGroups } from "@/lib/financeHistory";
import { DEFAULT_FINANCE_STATE, financeUrlSearch, readFinanceUrlState, type FinanceUrlState } from "@/lib/financeUrlState";
import { formatCityName, formatPln } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import { hospitalHref } from "@/lib/portalLinks";
import { ridgeDomain } from "@/lib/ridge";
import { loadFinanceReport } from "@/lib/staticData";
import base from "@/components/jgp/JgpPage.module.css";
import catalog from "@/components/jgp/JgpCatalog.module.css";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import { FinanceBarRows, hospitalsText, percent, ratio, type FinanceBarRow } from "./FinanceCharts";
import { FinanceLiquidityMap, LowestLiquidityList } from "./FinanceLiquidityMap";
import { FinanceRidge } from "./FinanceRidge";
import { FinanceScatter } from "./FinanceScatter";
import { FinanceTreemap } from "./FinanceTreemap";
import styles from "./FinanceReport.module.css";

/**
 * Części raportu finansów `/finanse`: wczytanie danych i sortowanie tabeli w adresie, przewijanie do karty z adresu,
 * panel ze spisem treści, karty z opcjonalnym suwakiem lat.
 */

/** Pierwsza litera wielka (podpis miary na początku zdania). */
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export { hospitalsText } from "./FinanceCharts";

/** Kolory części struktury kosztów (od największej części). */
export const COST_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataFaint];

/** Lista szpitali w dymku: najwyżej 6, potem „i N innych”. */
export function tipList<T>(items: T[], line: (item: T) => ReactNode) {
  return [...items.slice(0, 6).map(line), ...(items.length > 6 ? [`i ${items.length - 6} innych`] : [])];
}

/** Wiersze przedziałów (np. płynność): liczba szpitali i udział, w dymku najgorsze szpitale przedziału. */
export function bucketBarRows(rows: FinanceRow[], buckets: FinanceBucket[], value: (row: FinanceRow) => number | null, format: (v: number) => string): FinanceBarRow[] {
  const { buckets: out, count } = bucketRows(rows, buckets, value);
  const max = Math.max(...out.map((b) => b.rows.length), 1);
  return out.map(({ bucket, rows: inBucket }) => ({
    key: bucket.label,
    label: bucket.label,
    value: inBucket.length / max,
    color: SEVERITY_COLORS[bucket.level],
    valueText: inBucket.length.toLocaleString("pl-PL"),
    valueSub: percent(count ? inBucket.length / count : null),
    tooltip: {
      title: bucket.label,
      context: hospitalsText(inBucket.length),
      lines: tipList(inBucket, ({ row, value: v }) => <>{row.hospital.name}: <b>{format(v)}</b></>),
    },
  }));
}

const yearsText = (n: number) => `${n} ${plural(n, "rok", "lata", "lat")}`;

/** Wiersze „Ile lat szpitale kończą ze stratą?”: od największej liczby lat ze stratą; kolor ciemniej = więcej lat na minusie. */
export function lossYearBarRows(groups: ReturnType<typeof lossYearGroups>, years: string[], panelCount: number): FinanceBarRow[] {
  const range = `${years[0]}–${years.at(-1)}`;
  const max = Math.max(...groups.map((x) => x.records.length), 1);
  return groups.map((g) => {
    const net = g.records.reduce((a, r) => a + r.net, 0);
    return {
      key: String(g.lossYears),
      label: g.lossYears ? `${yearsText(g.lossYears)} ze stratą` : "bez straty",
      value: g.records.length / max,
      color: SEVERITY_COLORS[Math.round((1 - g.lossYears / years.length) * 4)],
      valueText: g.records.length.toLocaleString("pl-PL"),
      valueSub: percent(g.records.length / panelCount),
      tooltip: {
        title: g.lossYears ? `Strata w ${g.lossYears} z ${years.length} lat` : `Bez straty w latach ${range}`,
        context: `${hospitalsText(g.records.length)}; wynik razem ${formatPln(net)}`,
        lines: tipList(g.records, (r) => <>{r.hospital.name}: <b>{formatPln(r.net)}</b></>),
      },
    };
  });
}

/** Kolumna tabeli w oknie listy szpitali: nagłówek i wartość wiersza (liczby do prawej). */
export interface HospitalListColumn {
  key: string; label: ReactNode; value: (row: FinanceRow) => ReactNode; className?: (row: FinanceRow) => string | undefined;
  /** Priorytet kolumny (DESIGN.md 7.1): w wąskim oknie znika najpierw 3, potem 2. */
  priority?: 2 | 3;
}

/**
 * Okno z tabelą szpitali (np. wszystkie szpitale z przedziału po kliknięciu paska): szpital z miastem i poziomem
 * pod spodem i link do karty, liczby w kolumnach. Kolejność wierszy podaje wywołujący. Tabela w pudełku z własnym
 * przewijaniem, nazwy kolumn przyklejone u góry (DESIGN.md 7.1).
 */
export function HospitalListDialog({ title, lead, rows, columns, opener, onClose }: {
  title: ReactNode; lead?: ReactNode; rows: FinanceRow[]; columns: HospitalListColumn[];
  opener: RefObject<HTMLElement | null>; onClose: () => void;
}) {
  return <Dialog title={title} onClose={onClose} returnFocus={opener}>
    {lead ? <p className={base.lead}>{lead}</p> : null}
    <div className={`table-wrap priority-table ${styles.dialogTable}`}>
      <table className={catalog.table}>
        <thead><tr><th>Szpital</th>{columns.map((c) => <th key={c.key} className={[catalog.num, c.priority ? `col-p${c.priority}` : ""].filter(Boolean).join(" ")}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.hospital.nip}>
            <td className={catalog.name}>
              {row.hospital.regions[0]
                ? <HospitalLink owNfz={row.hospital.regions[0]} nip={row.hospital.nip}>{row.hospital.name}</HospitalLink>
                : row.hospital.name}
              <span className={catalog.kind}>{formatCityName(row.hospital.city)} · {row.hospital.level}</span>
            </td>
            {columns.map((c) => <td key={c.key} className={[catalog.num, c.priority ? `col-p${c.priority}` : "", c.className?.(row)].filter(Boolean).join(" ")}>{c.value(row)}</td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  </Dialog>;
}

/**
 * „Ile lat szpitale kończą ze stratą?”: wiersze grup (`lossYearBarRows`); kliknięcie wiersza otwiera okno z tabelą
 * wszystkich szpitali grupy — wynik netto w każdym roku i razem, od największej łącznej straty (jak przedziały zobowiązań).
 */
export function LossYearsChart({ groups, years, panelCount }: { groups: ReturnType<typeof lossYearGroups>; years: string[]; panelCount: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const rows = lossYearBarRows(groups, years, panelCount);
  const group = groups.find((g) => String(g.lossYears) === open);
  const last = years.at(-1)!;
  const signed = (v: number | null) => v === null ? "—" : formatPln(v);
  const negative = (v: number | null) => v !== null && v < 0 ? styles.negative : undefined;
  return <>
    <FinanceBarRows label="Szpitale według liczby lat ze stratą" rows={rows}
      onOpen={(key, element) => { opener.current = element; setOpen(key); }} openable={(row) => row.valueText !== "0"}
      openLabel={(row) => `${typeof row.label === "string" ? row.label : row.key}: lista szpitali`} hint="Kliknij, żeby zobaczyć wszystkie szpitale grupy." />
    {group ? <HospitalListDialog opener={opener} onClose={() => setOpen(null)}
      title={group.lossYears ? `Strata w ${group.lossYears} z ${years.length} lat, ${years[0]}–${last}` : `Bez straty w latach ${years[0]}–${last}`}
      lead={<>{hospitalsText(group.records.length)}, od największej łącznej straty. Wynik razem: <b>{formatPln(group.records.reduce((a, r) => a + r.net, 0))}</b>.</>}
      rows={group.records.map((r) => ({ hospital: r.hospital, year: r.hospital.years[last] }))}
      columns={[
        ...years.map((y, i) => ({
          key: y, label: y, priority: (i < years.length - 2 ? 2 : undefined) as 2 | undefined,
          value: (r: FinanceRow) => signed(r.hospital.years[y]?.values.wynik_netto ?? null),
          className: (r: FinanceRow) => negative(r.hospital.years[y]?.values.wynik_netto ?? null),
        })),
        { key: "net", label: "Razem", value: (r) => formatPln(total(years, (y) => r.hospital.years[y]?.values.wynik_netto ?? null)),
          className: (r) => negative(total(years, (y) => r.hospital.years[y]?.values.wynik_netto ?? null)) },
      ]} /> : null}
  </>;
}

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
      setState(readFinanceUrlState(window.location.search));
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  useScrollToHashAfterLoad(report !== null);
  const write = useCallback((next: FinanceUrlState) => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${financeUrlSearch(next)}${window.location.hash}`);
    setState(next);
  }, []);
  return { report, failed, state, write };
}

/**
 * Przewija do karty z adresu (`#finanse-tempo-karta`) po wczytaniu danych. Raport rysuje karty dopiero po pobraniu pliku,
 * więc przeglądarka przy wejściu nie znajduje kotwicy i zostaje na górze. Karty nad celem mogą jeszcze zmienić wysokość
 * (np. mapa doczytuje miasta), więc przez `HASH_SETTLE_MS` każda zmiana wysokości strony przewija ponownie do celu.
 * Przewijanie czytelnika (kółko, dotyk, klawisz) kończy to od razu.
 */
const HASH_SETTLE_MS = 3000;
function useScrollToHashAfterLoad(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const scroll = () => document.getElementById(id)?.scrollIntoView({ block: "start" });
    const frame = requestAnimationFrame(scroll);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => scroll());
    observer?.observe(document.body);
    const events = ["wheel", "touchstart", "keydown", "mousedown"] as const;
    const stop = () => {
      observer?.disconnect();
      events.forEach((e) => window.removeEventListener(e, stop));
      window.clearTimeout(timer);
    };
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    const timer = window.setTimeout(stop, HASH_SETTLE_MS);
    return () => { cancelAnimationFrame(frame); stop(); };
  }, [ready]);
}

/** Panel po lewej: spis treści raportu (przyklejony). */
export function FinanceSide({ toc }: { toc: readonly { id: string; label: string }[] }) {
  return <aside className={styles.side} aria-label="Spis treści">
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

/** Przełącznik podstawy udziału (kadry, pozycji kosztów): od kosztów operacyjnych albo od przychodów (`STAFF_BASES`). */
export function StaffBaseSwitch({ value, onChange }: { value: number; onChange: (index: number) => void }) {
  return <div className={base.segmented} role="group" aria-label="Udział liczony od">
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
  const player = slider && years.length > 1 ? <YearPlayer years={years} index={index} onIndex={setPick} compact /> : null;
  return { year, rows, allRows, player };
}

/** Suwak lat i przełączniki karty w jednym rzędzie; gdy się nie mieszczą, przełączniki schodzą pod suwak. */
function PlayerRow({ player, children }: { player: ReactNode; children: ReactNode }) {
  return <div className={styles.playerRow}>
    {player ? <div className={styles.playerSlot}>{player}</div> : null}
    <div className={styles.controlRow}>{children}</div>
  </div>;
}

const SLIDER_HELP = "Suwak nad wykresem zmienia rok; przycisk odtwarza lata po kolei. Każdy rok liczy szpitale ze sprawozdaniem za ten rok.";

/**
 * Zakres osi rozkładu udziału kadry: od najmniejszej do największej wartości ze wszystkich par miara × podstawa
 * (`STAFF_MEASURES` × `STAFF_BASES`), żeby oś nie zmieniała się z przełącznikami. `undefined` — brak wartości.
 */
export function staffShareDomain(rows: FinanceRow[]): [number, number] | undefined {
  const values = STAFF_MEASURES.flatMap((measure) => STAFF_BASES.flatMap((by) => {
    const share = staffShareOf(measure, by);
    return rows.map((r) => share(r.year)).filter((v): v is number => v !== null && Number.isFinite(v));
  })).sort((a, b) => a - b);
  return values.length ? ridgeDomain(values) : undefined;
}

/** „Ile kosztują kadra i usługi obce w poszczególnych szpitalach?”: rozkład udziału z przełącznikami miary i podstawy. */
export function StaffDistributionCard({ levels, ...props }: YearCardProps & { levels: string[] }) {
  const { year, rows, allRows, player } = useYearPick(props);
  const [measureIndex, setMeasure] = useState(0);
  const [baseIndex, setBase] = useState(COST_SHARE_DEFAULT_BASE);
  const measure = STAFF_MEASURES[measureIndex], by = STAFF_BASES[baseIndex];
  const share = staffShareOf(measure, by);
  const dist = staffDistribution(rows, levels, share);
  // Stała oś: zakres ze wszystkich czterech par miara × podstawa (z suwakiem — także ze wszystkich lat). Przełącznik
  // nie zmienia osi, tylko przesuwa rozkład w lewo albo w prawo: 80% zostaje w tym samym miejscu. Pełny zakres
  // (od najmniejszej do największej wartości), bez przycinania do percentyli.
  const domainRows = props.slider ? allRows : rows;
  const domain = useMemo(() => staffShareDomain(domainRows), [domainRows]);
  const top = [...dist.groups].sort((a, b) => (b.median ?? 0) - (a.median ?? 0));
  if (!dist.stats) return null;
  return <DataCard id="finanse-kadra-rozklad" {...FINANCE_CARD} kicker={`Koszty · ${year}`} title="Ile kosztują kadra i usługi obce w poszczególnych szpitalach?"
    lead={<>W połowie szpitali {measure.noun} to od <strong>{percent(dist.stats.q1)}</strong> do <strong>{percent(dist.stats.q3)}</strong> {by.of}. Mediana: {percent(dist.stats.median)}.</>}
    help={[
      `Udział ${by.in}: ${measure.long}. Przełączniki nad wykresem zmieniają miarę (z usługami obcymi albo same wynagrodzenia) i podstawę (koszty działalności operacyjnej albo przychody).`,
      "Przychody: z leczenia (głównie umowy z NFZ), pozostałe operacyjne i finansowe. Od przychodów udział ponad 100% znaczy, że te koszty są wyższe niż przychody szpitala.",
      "Góra: ile szpitali ma dany udział. Ciemniejszy pas: środkowa połowa szpitali. Linia kropkowana: mediana. Kropka pod górą: jeden szpital.",
      "Oś jest stała: obejmuje najmniejszy i największy udział ze wszystkich czterech ustawień przełączników. Przełącznik przesuwa rozkład po osi, więc łatwo porównać ustawienia. Filtr poziomu po lewej zawęża wykres do jednego poziomu sieci.",
      OUTSIDE_SERVICES_NOTE,
      "Same wynagrodzenia dają niższy i bardziej różny udział: część szpitali zatrudnia na etat, część na kontrakt.",
      "Najedź na kropkę, żeby zobaczyć szpital. Kliknij, żeby przypiąć dymek z linkiem do karty szpitala.",
      `Szpitale z podziałem kosztów według rodzaju: ${hospitalsText(dist.points.length)} z ${rows.length}.`,
      ...(player ? [`${SLIDER_HELP} Oś jest wspólna także dla wszystkich lat.`] : []),
    ]}
    description={<>
      {top.length > 1 ? <p>Najwyższa mediana: szpitale <b>{top[0].level}</b> ({percent(top[0].median)}). Najniższa: {top.at(-1)!.level} ({percent(top.at(-1)!.median)}).</p> : null}
      <p>{capitalize(measure.noun)} co najmniej 80% {by.of}: <b>{hospitalsText(dist.above)}</b>.</p>
      {measureIndex === 1 ? <p>Bez usług obcych szpitale z dużą liczbą kontraktów mają niski udział, choć ich kadra nie jest tańsza.</p> : null}
    </>}>
    <div className={styles.ridgeCard}>
      <PlayerRow player={player}>
        <div className={base.segmented} role="group" aria-label="Miara kosztów pracy">
          {STAFF_MEASURES.map((m, i) => <button key={m.key} type="button" aria-pressed={i === measureIndex} onClick={() => setMeasure(i)}>{m.label}</button>)}
        </div>
        <StaffBaseSwitch value={baseIndex} onChange={setBase} />
      </PlayerRow>
      <FinanceRidge label={`Udział: ${measure.noun} ${by.in}: ${hospitalsText(dist.points.length)}, ${year}`} valueLabel={`${capitalize(measure.noun)} ${by.short}`} format={(v) => percent(v)}
        size="tall" animate domain={domain} points={dist.points.map(({ row, value }) => ridgePoint(row, value))} />
    </div>
  </DataCard>;
}

/**
 * „Na co szpitale wydają pieniądze?”: struktura kosztów operacyjnych według rodzaju (mapa drzewa) w roku `year`.
 * Udział pozycji zawsze od przychodów tych samych szpitali (bez przełącznika): koszty operacyjne są bliskie przychodom,
 * więc udział od kosztów prawie się nie różni.
 */
export function CostStructureCard({ rows, year }: { rows: FinanceRow[]; year: string }) {
  const by = STAFF_BASES[COST_SHARE_DEFAULT_BASE];
  const structure = costStructure(rows);
  const sum = structureBaseTotal(structure, by);
  const share = (key: string) => sum ? (structure.parts.find((p) => p.key === key)?.value ?? 0) / sum : null;
  return <DataCard id="finanse-struktura" {...FINANCE_CARD} kicker={`Koszty · ${year}`} title="Na co szpitale wydają pieniądze?"
    lead={<>W {year} r. kadra i usługi obce (wynagrodzenia, ubezpieczenia, usługi obce) to <strong>{percent((share("staff") ?? 0) + (share("uslugi_obce") ?? 0))}</strong> {by.of}.</>}
    help={[
      "Koszty działalności operacyjnej według rodzaju. Kontrakty lekarzy i pielęgniarek są zwykle w usługach obcych, ale część szpitali księguje je w wynagrodzeniach.",
      "Udział w przychodach: z leczenia, pozostałych operacyjnych i finansowych. Pola nie sumują się do 100%: suma to koszty operacyjne wobec przychodów.",
      OUTSIDE_SERVICES_NOTE,
      "Przy rachunku kalkulacyjnym podział pochodzi z noty do sprawozdania; bez noty szpital nie wchodzi do struktury. Przychody liczą te same szpitale.",
    ]}
    description={<>
      <p>Wynagrodzenia i ubezpieczenia: <b>{percent(share("staff"))}</b>. Usługi obce, w tym kontrakty lekarzy: <b>{percent(share("uslugi_obce"))}</b>.</p>
      <p>Materiały i energia, w tym leki: <b>{percent(share("materialy_energia"))}</b>. Amortyzacja: {percent(share("amortyzacja"))}.</p>
      <p>Koszty operacyjne razem: <b>{percent(sum ? structure.total / sum : null)}</b> przychodów.</p>
      <p>Pole prostokąta to kwota.</p>
    </>}>
    <FinanceTreemap label={`Struktura kosztów operacyjnych, udział ${by.in}`} format={formatPln} base={{ total: sum, label: `Udział ${by.in}` }}
      items={structure.parts.map((p, i) => ({ key: p.key, label: p.label, value: p.value, color: COST_COLORS[i], dark: i < 2 }))} />
  </DataCard>;
}

/** „Gdzie są szpitale z problemem płynności?”: mapa płynności z listą najniższej płynności. */
export function LiquidityMapCard(props: YearCardProps) {
  const { year, rows, player } = useYearPick(props);
  return <DataCard id="finanse-mapa" {...FINANCE_CARD} fitText kicker={`Płynność · ${year}`} title="Gdzie są szpitale z problemem płynności?"
    lead={<>Im niższa płynność, tym <strong>większa kropka i mocniejszy kolor</strong>.</>}
    help={[
      "Kropka: szpital w mieście, w którym leczy, a przy placówkach w kilku miastach — w mieście siedziby; sprawozdanie obejmuje wszystkie jego placówki.",
      "Wielkość: rośnie coraz szybciej, im niższa płynność. Różnice między szpitalami z płynnością powyżej 1 są małe, a szpitale z płynnością poniżej 0,5 wyraźnie się wyróżniają.",
      `Bilans na 31 grudnia ${year} r.`,
      ...(player ? [`${SLIDER_HELP} Wielkość kropki ma jedną skalę dla wszystkich lat: od najwyższej do najniższej płynności szpitali w latach raportu.`] : []),
    ]}
    description={<LowestLiquidityList rows={rows} />}>
    {/* `#finanse-mapa-wykres`: link prosto do mapy (strona główna); do 900 px tekst karty stoi nad mapą, więc kotwica karty mapy nie pokazuje. */}
    <div id="finanse-mapa-wykres" className={`${styles.anchorTarget} ${player ? styles.ridgeCard : ""}`}>
      {player}
      <FinanceLiquidityMap rows={rows} year={year} range={player ? liquidityRange(props.list) : undefined} />
    </div>
  </DataCard>;
}

/** „Czy szpitale z większym udziałem kadry i usług obcych mają gorszą płynność?”: wykres punktowy z przełącznikiem podstawy. */
export function StaffLiquidityCard(props: YearCardProps) {
  const { year, rows, allRows, player } = useYearPick(props);
  const [baseIndex, setBase] = useState(COST_SHARE_DEFAULT_BASE);
  const by = STAFF_BASES[baseIndex];
  const share = staffShareOf(STAFF_MEASURES[0], by);
  const groups = liquidityByStaffShare(rows, share);
  const [low, mid, high] = groups.groups;
  const quarter = Math.round(groups.count / 4);
  return <DataCard id="finanse-kadra" {...FINANCE_CARD} kicker={`Płynność · kadra i usługi obce · ${year}`} title="Czy szpitale z większym udziałem kadry i usług obcych mają gorszą płynność?"
    lead={high && low ? <>W 25% szpitali z najwyższym udziałem kadry i usług obcych płynność poniżej 1 ma <strong>{percent(high.below1)}</strong> szpitali, a w 25% z najniższym: <strong>{percent(low.below1)}</strong>. Mediana płynności: {ratio(high.liquidity)} wobec {ratio(low.liquidity)}.</> : null}
    help={[
      `Oś pozioma: wynagrodzenia, ubezpieczenia i usługi obce jako odsetek ${by.of}. ${OUTSIDE_SERVICES_NOTE} Przełącznik nad wykresem zmienia podstawę: koszty działalności operacyjnej albo przychody (z leczenia, pozostałe operacyjne i finansowe).`,
      "Oś pionowa: płynność bieżąca w skali logarytmicznej: 0,5 i 2 leżą tak samo daleko od 1.",
      `Ćwiartki: szpitale z podziałem kosztów (${hospitalsText(groups.count)}) ułożone od najniższego do najwyższego udziału kadry i usług obcych i podzielone na cztery równe części. Granice ${low ? percent(low.to) : ""} i ${high ? percent(high.from) : ""} to 25. i 75. percentyl, nie norma ani próg z przepisów. Zmieniają się z rokiem, podstawą i filtrem poziomu.`,
      ...(player ? [`${SLIDER_HELP} Osie są wspólne dla wszystkich lat, punkty przesuwają się między latami.`] : []),
    ]}
    description={<>
      {mid ? <p>W środkowej połowie szpitali płynność poniżej 1 ma <b>{percent(mid.below1)}</b> szpitali (mediana {ratio(mid.liquidity)}).</p> : null}
      <p>Udział nie rozróżnia etatów i kontraktów: oba sposoby zatrudnienia wchodzą do tej samej sumy.</p>
    </>}
    note={<>Punkt to jeden szpital. Im dalej w prawo, tym większą część {by.of} pochłaniają kadra i usługi obce. Im niżej, tym gorsza płynność; pozioma linia przerywana to płynność 1.
      {high && low ? <> Szpitale ustawiono od najniższego do najwyższego udziału i podzielono na cztery równe grupy, po ok. {hospitalsText(quarter)}. Szare pole po lewej to 25% szpitali z najniższym udziałem (do {percent(low.to)} {by.of}), po prawej 25% z najwyższym (od {percent(high.from)}). Między polami: środkowa połowa szpitali.</> : null}</>}>
    <div className={styles.ridgeCard}>
      <PlayerRow player={player}><StaffBaseSwitch value={baseIndex} onChange={setBase} /></PlayerRow>
      <FinanceScatter rows={rows} year={year} axisRows={player ? allRows : undefined} share={share} shareLabel={`kadra i usługi obce ${by.in}`}
        cuts={high && low ? [
          { value: low.to, label: ["najniższe 25%", `udział do ${percent(low.to)}`], side: "left", shade: true },
          { value: high.from, label: ["najwyższe 25%", `udział od ${percent(high.from)}`], side: "right", shade: true },
        ] : []} />
    </div>
  </DataCard>;
}

/** Co znaczy płynność w każdym przedziale `LIQUIDITY_BUCKETS` (od najgorszego), dla czytelnika bez wiedzy finansowej. */
const LIQUIDITY_MEANING = [
  "Majątek obrotowy pokrywa mniej niż połowę długów na najbliższy rok. Poważny problem z płaceniem rachunków.",
  "Brakuje pieniędzy na część długów na najbliższy rok.",
  "Długi na najbliższy rok są pokryte, ale zapas jest mały.",
  "Bezpieczny zapas.",
  "Duży zapas. Bardzo wysoka wartość może też znaczyć, że pieniądze leżą bez użytku.",
];

/**
 * Objaśnienie płynności bieżącej przed pierwszą kartą o płynności: czym jest, jak się ją liczy (z przykładem w złotych)
 * i jak czytać wartości. Przedziały i kolory te same co na wykresach płynności (`LIQUIDITY_BUCKETS`, `SEVERITY_COLORS`).
 * Zwinięte na start, żeby nie zajmowało ekranu osobom, które to znają: na komputerze widać definicję i wzór, reszta po
 * rozwinięciu; na telefonie (≤ 550 px) tylko tytuł z przyciskiem.
 */
export function LiquidityExplainer({ id = "finanse-plynnosc-objasnienie" }: { id?: string }) {
  const [open, setOpen] = useState(false);
  const moreId = `${id}-wiecej`;
  return <aside id={id} className={`${styles.explainer} ${open ? styles.explainerOpen : ""}`} aria-labelledby={`${id}-title`}>
    <div className={styles.explainerHead}>
      <h3 id={`${id}-title`}>Czym jest płynność bieżąca?</h3>
      <button type="button" className={styles.explainerToggle} aria-expanded={open} aria-controls={moreId} onClick={() => setOpen(!open)}>
        {open ? "Zwiń" : "Rozwiń"}<span aria-hidden="true" className={styles.explainerChevron} />
      </button>
    </div>
    <div className={styles.explainerIntro}>
      <p>Płynność bieżąca mówi, czy szpital ma z czego zapłacić długi, które przypadają w ciągu najbliższego roku. Liczy się ją z bilansu na 31 grudnia:</p>
      <p className={styles.formula}>płynność bieżąca = aktywa obrotowe ÷ zobowiązania krótkoterminowe</p>
    </div>
    <div id={moreId} className={styles.explainerMore}>
      <ul className={styles.explainerTerms}>
        <li><b>Aktywa obrotowe:</b> pieniądze na koncie, należności (np. zapłata od NFZ za wykonane świadczenia) i zapasy leków i materiałów.</li>
        <li><b>Zobowiązania krótkoterminowe:</b> długi do zapłaty w ciągu roku: faktury dostawców, wynagrodzenia, podatki i składki, raty kredytów.</li>
      </ul>
      <p><b>Przykład:</b> płynność 0,8 znaczy, że na każde 100 zł do zapłaty w ciągu roku szpital ma 80 zł w pieniądzach, należnościach i zapasach. Brakujące 20 zł musi pożyczyć, dostać od właściciela albo zapłacić po terminie.</p>
      <ul className={styles.explainerScale} aria-label="Jak czytać wartości płynności">
        {LIQUIDITY_BUCKETS.map((b, i) => <li key={b.label}>
          <span className={styles.explainerSwatch} style={{ background: SEVERITY_COLORS[b.level] }} aria-hidden="true" />
          <b>{b.label}</b>
          <span>{LIQUIDITY_MEANING[i]}</span>
        </li>)}
      </ul>
      <p className={styles.explainerNote}>Najważniejsza granica to 1: poniżej niej długi na najbliższy rok są większe niż majątek, z którego można je spłacić. W analizie finansowej za bezpieczny poziom przyjmuje się zwykle 1,2–2. Bilans pokazuje stan w jednym dniu, więc płynność nie mówi, czy szpital płaci w terminie.</p>
    </div>
  </aside>;
}
