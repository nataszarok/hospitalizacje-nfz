"use client";

import Link from "next/link";
import { SegmentedControl } from "@mantine/core";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/BottomSheet";
import catalog from "@/components/jgp/JgpCatalog.module.css";
import { HelpLines, InfoTip } from "@/components/InfoTip";
import { PortalIcon } from "@/components/portal/PortalIcon";
import { HospitalTabs } from "@/components/hospitals/HospitalTabs";
import { PageHeader, PageKpis, pageContainerClass, type PageHeaderKpi } from "@/components/portal/PageHeader";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import { WARD_RULES_HREF } from "@/lib/dashboardNavigation";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { switchLayout } from "@/lib/viewSwitch";
import { plural } from "@/lib/jgpDescription";
import { loadWardBase, loadWardFar, loadWardQuestions, loadWardTable } from "@/lib/staticData";
import {
  decodeWardFar, decodeWardTable, facilityStats, FAR_LIMIT, farthestUnits, hasRelChoice, nearestTable, needsFar, questionMatches, summarizeTravel, TERYT_REGION_NAMES, travelUnit, wardInText, wardMapSource,
  type WardBase, type WardFar, type WardMatch, type WardQuestion, type WardQuestionsFile, type WardRel, type WardTable,
} from "@/lib/wardMap";
import { closedSites, closes, closureImpact, sameClosure, type WardClosure } from "@/lib/wardSimulation";
import { defaultWardMapState, mergeWardMapState, parseWardMapState, wardMapSearchParams, type WardMapState, type WardMapView } from "@/lib/wardMapUrlState";
import { FacilityStatsTable, FarthestUnitsList, MapCornerPanel, TravelDistributionChart, WardMapLegend, WardMapNote, type DistributionSeries } from "./WardMapCharts";
import { WardLeafletMap, type SimulateAction } from "./WardLeafletMap";
import { SimulationBar, SimulationDialog } from "./WardSimulation";
import { WardMapMethod } from "./WardMapMethod";
import { WardMapSidebar, WardTravelControls } from "./WardMapSidebar";
import styles from "./WardMap.module.css";

const NONE_CLOSED: Set<number> = new Set();
const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (value: number) => `${number(value, 1)}%`;
const farShare = (summary: { far: number; total: number }) => (summary.total ? (summary.far / summary.total) * 100 : 0);
/** Podpis wymagany przez OpenStreetMap: przy mapie, z linkiem do warunków. */
const OSM_COPYRIGHT_HREF = "https://www.openstreetmap.org/copyright";
const REL_LABEL: Record<WardRel, string> = { na: "Na oddziale", all: "Wszystkie" };

/** Ustawienia w jednej linii (pasek nad mapą na telefonie): oddział z wariantem, „Gdzie rozliczone”, korki albo km. */
export function settingsSummary(question: WardQuestion, state: WardMapState): string {
  const scope = question.jLabel ?? question.variant?.replace(/\s*\(.*\)$/, "");
  return [question.wardLabel, scope, hasRelChoice(question) ? REL_LABEL[state.rel] : null,
    state.minValue > 1 ? `min. ${number(state.minValue)} hosp.` : null, state.metric === "km" ? "km drogą" : state.traffic === "peak" ? "szczyt" : "bez korków"]
    .filter(Boolean).join(" · ");
}

const OTHER_REL: Record<WardRel, WardRel> = { na: "all", all: "na" };

/**
 * Mapa oddziałów (`/szpitale/mapa`): jak daleko mieszkańcy mają do najbliższego oddziału danego rodzaju.
 * Stan panelu w adresie strony (`wardMapUrlState.ts`); dane w `public/data/wards/` — tabela dojazdu pobierana dla wybranego pytania.
 */
export function WardMapPage() {
  const [files, setFiles] = useState<WardQuestionsFile | null>(null);
  const [base, setBase] = useState<WardBase | null>(null);
  const [tables, setTables] = useState<Record<string, WardTable>>({});
  // `wanted`: ustawienia z panelu i adresu. `state` (niżej): stan, który strona pokazuje — przy zmianie oddziału zostaje poprzedni,
  // aż wczyta się tabela dojazdu nowego (mapa i liczby nie znikają, zmieniają się raz).
  const [wanted, setStateRaw] = useState<WardMapState | null>(null);
  const [held, setHeld] = useState<WardMapState | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Próg z suwaka na rozkładzie dojazdu: mapa maluje obszar do progu. Nie trafia do adresu; zapamiętany z miarą (min / km),
  // więc zmiana miary wraca do skali.
  const [reachState, setReachState] = useState<{ metric: WardMapState["metric"]; value: number } | null>(null);
  // Telefon: panel w arkuszu od dołu (otwiera go pasek ustawień nad mapą). Zmiany w arkuszu to szkic:
  // strona przelicza się dopiero po „Pokaż wyniki”; zamknięcie bez tego przycisku odrzuca szkic.
  const [draft, setDraft] = useState<WardMapState | null>(null);
  const sheetOpen = draft !== null;
  // Kolumna obok mapy (szeroki ekran): rozkład w pionie. Poniżej 900 px kolumna jest pod mapą — rozkład poziomo, na szerokość karty.
  // Kierunku rysunku CSS nie wyrazi, stąd hook (DESIGN.md: układ w CSS, hook tylko do tego, czego CSS nie wyrazi).
  const narrow = useMediaQuery("(max-width: 900px)") === true;
  // Tryb pełnego ekranu (jak tryb analizy eksploratora): bez nagłówka strony i portalu, mapa na całą szerokość okna.
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-explorer-focus", focus);
    return () => document.documentElement.removeAttribute("data-explorer-focus");
  }, [focus]);
  const toggleFocus = () => switchLayout(() => setFocus(!focus));
  // Symulacja (zasady 12): okno podsumowania otwiera zamknięcie w dymku kropki i „Podsumowanie” w pasku nad mapą.
  // `undo`: zamknięcia sprzed ostatniej zmiany („Cofnij zmianę” w oknie).
  const [simOpen, setSimOpen] = useState(false);
  const [undo, setUndo] = useState<WardClosure[] | null>(null);

  useEffect(() => {
    loadWardQuestions().then((loaded) => {
      setFiles(loaded);
      const read = () => setStateRaw(parseWardMapState(new URLSearchParams(window.location.search), loaded.questions));
      read();
      window.addEventListener("popstate", read);
    }).catch(() => setError("Nie udało się pobrać danych mapy."));
    loadWardBase().then(setBase).catch(() => setError("Nie udało się pobrać danych mapy."));
  }, []);

  const wantedId = wanted?.question;
  useEffect(() => {
    if (!files || !base || !wantedId || tables[wantedId]) return;
    loadWardTable(wantedId).then((file) => setTables((t) => ({ ...t, [wantedId]: decodeWardTable(file, files.questions[wantedId], base) })))
      .catch(() => setError("Nie udało się pobrać danych dojazdu."));
  }, [files, base, wantedId, tables]);
  const loaded = wanted !== null && Boolean(tables[wanted.question]);
  if (loaded && held !== wanted) setHeld(wanted);
  const state = loaded ? wanted : held ?? wanted;
  const pid = state?.question;
  const pendingQuestion = files && wanted && state && wanted.question !== state.question ? files.questions[wanted.question] : null;

  const setState = useCallback((next: Partial<WardMapState>) => {
    setStateRaw((current) => {
      if (!current || !files) return current;
      const merged = mergeWardMapState(current, next, files.questions);
      const query = wardMapSearchParams(merged, files.questions).toString();
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
      return merged;
    });
  }, [files]);
  const onViewChange = useCallback((view: WardMapView | null) => setState({ view }), [setState]);

  const question = files && state ? files.questions[state.question] : null;
  const reach = reachState && state && reachState.metric === state.metric ? reachState.value : null;
  const setReach = useCallback((value: number | null) => setReachState(value === null || !state ? null : { metric: state.metric, value }), [state]);
  const table = pid ? tables[pid] ?? null : null;
  // Placówki po filtrze „Min. hospitalizacji”.
  const minWanted = state?.minValue ?? 1;
  const matchesWanted = useMemo(() => (question && table && files && state ? questionMatches(question, table, files.providers, state.rel, minWanted) : []), [question, table, files, state?.rel, minWanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const closures = useMemo(() => state?.closed ?? [], [state?.closed]);
  // Adresy pytania zamknięte w symulacji: dojazd liczymy bez nich (mapa, liczby w nagłówku, rozkład, ranking).
  const closedWanted = useMemo(() => (question && table && files ? closedSites(question, table, files.providers, closures) : NONE_CLOSED), [question, table, files, closures]);
  // Wszystkie najbliższe adresy komórki zamknięte albo poniżej progu: trasy do dalszych oddziałów (osobny plik, ok. 8 MB).
  // Do wczytania strona pokazuje stan bez zamknięć i bez progu oraz komunikat, nie przybliżone liczby.
  const [far, setFar] = useState<WardFar | null>(null);
  const [farFailed, setFarFailed] = useState(false);
  const farNeeded = useMemo(() => {
    if (!table || !state || !question || !files) return false;
    const filtered = minWanted > 1;
    return needsFar(table, matchesWanted, state.rel, closedWanted, filtered)
      || (filtered && hasRelChoice(question) && needsFar(table, questionMatches(question, table, files.providers, OTHER_REL[state.rel], minWanted), OTHER_REL[state.rel], NONE_CLOSED, true));
  }, [table, matchesWanted, closedWanted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!farNeeded || far || farFailed || !base) return;
    loadWardFar().then((buffer) => setFar(decodeWardFar(buffer, base))).catch(() => setFarFailed(true));
  }, [farNeeded, far, farFailed, base]);
  const farPending = farNeeded && !far && !farFailed;
  const closed = farPending ? NONE_CLOSED : closedWanted;
  const minValue = farPending ? 1 : minWanted;
  const matches = useMemo(() => (minValue === minWanted ? matchesWanted : question && table && files && state ? questionMatches(question, table, files.providers, state.rel) : []), [matchesWanted, minValue, minWanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const closedShown = matches.reduce((n, m) => n + m.sites.filter((si) => closed.has(si)).length, 0);
  // Placówka zamknięta pod wszystkimi adresami; hospitalizacje zamkniętych adresów (do przeniesienia).
  const fullyClosed = matches.filter((m) => m.sites.length && m.sites.every((si) => closed.has(si))).length;
  const movedTotal = table ? matches.reduce((s, m) => s + m.sites.reduce((a, si) => a + (closed.has(si) ? m.value * table.sites[si][2] : 0), 0), 0) : 0;
  const nearest = useMemo(() => (base && table && state ? nearestTable(base, table, matches, state.rel, closed, far) : null), [base, table, matches, closed, far]); // eslint-disable-line react-hooks/exhaustive-deps
  const nearestBefore = useMemo(() => (base && table && state && closedShown ? nearestTable(base, table, matches, state.rel, undefined, far) : null), [base, table, matches, closedShown, far]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = useMemo(() => (base && table && nearest && state ? summarizeTravel(base, table, nearest, state) : null), [base, table, nearest, state?.metric, state?.traffic, state?.who]); // eslint-disable-line react-hooks/exhaustive-deps
  // Druga linia rozkładu: przy symulacji — stan przed zmianą; inaczej ta sama miara przy drugiej opcji „Gdzie rozliczone”.
  const beforeSummary = useMemo(() => (base && table && nearestBefore && state ? summarizeTravel(base, table, nearestBefore, state) : null), [base, table, nearestBefore, state?.metric, state?.traffic, state?.who]); // eslint-disable-line react-hooks/exhaustive-deps
  const otherRel: WardRel | null = question && hasRelChoice(question) && state && !closedShown ? OTHER_REL[state.rel] : null;
  const otherSummary = useMemo(() => {
    if (!otherRel || !question || !table || !files || !base || !state) return null;
    const other = questionMatches(question, table, files.providers, otherRel, minValue);
    return summarizeTravel(base, table, nearestTable(base, table, other, otherRel, undefined, far), state);
  }, [otherRel, minValue, far, question, table, files, base, state?.metric, state?.traffic, state?.who]); // eslint-disable-line react-hooks/exhaustive-deps
  const series: DistributionSeries[] = summary && state ? beforeSummary ? [
    { key: "dzis", label: "Dziś", histogram: beforeSummary.histogram, main: true },
    { key: "po", label: "Po zmianie", histogram: summary.histogram, main: false, change: true },
  ] : [
    { key: state.rel, label: REL_LABEL[state.rel], histogram: summary.histogram, main: true },
    ...(otherSummary && otherRel ? [{ key: otherRel, label: REL_LABEL[otherRel], histogram: otherSummary.histogram, main: false }] : []),
  ].sort((a, b) => (a.key === "na" ? -1 : 1) - (b.key === "na" ? -1 : 1)) : [];
  const rankingLevel = state?.level === "gm" ? "gm" : "pw";
  const ranking = useMemo(() => (base && summary ? farthestUnits(base, summary, rankingLevel, TERYT_REGION_NAMES, 15) : []), [base, summary, rankingLevel]);
  // Symulacja: średnia jednostki rankingu przed zmianą (wiersz pokazuje ją, gdy się różni).
  const rankingBefore = useCallback((kind: "gm" | "pw", index: number) => {
    const unit = beforeSummary ? (kind === "gm" ? beforeSummary.gminy : beforeSummary.powiaty)[index] : null;
    return unit?.weight ? unit.sum / unit.weight : null;
  }, [beforeSummary]);
  const mapData = useMemo(() => (base && table && question && nearest && summary && state && files
    ? { base, table, question, matches, nearest, summary, state, wardNames: files.wardNames, reach, closed,
      before: nearestBefore && beforeSummary ? { nearest: nearestBefore, summary: beforeSummary } : null } : null),
  [base, table, question, matches, nearest, summary, state, files, reach, closed, nearestBefore, beforeSummary]);
  // Mapa zmiany w oknie: zamknięte adresy widoczne w pytaniu (indeksy `base.places`).
  const closedPlaces = useMemo(() => (table ? [...new Set(matches.flatMap((m) => m.sites.filter((si) => closed.has(si)).map((si) => table.places[table.sites[si][1]])))] : []), [table, matches, closed]);
  // Wynik symulacji liczymy tylko dla otwartego okna (pełny przegląd komórek).
  const impact = useMemo(() => (simOpen && !farPending && base && table && question && state && nearest
    ? closureImpact(base, table, question, matches, state.rel, closed, { before: nearestBefore ?? nearest, after: nearest }, far) : null),
  [simOpen, farPending, far, base, table, question, matches, closed, nearest, nearestBefore]); // eslint-disable-line react-hooks/exhaustive-deps

  const setClosures = useCallback((next: WardClosure[]) => {
    setUndo(closures); setState({ closed: next });
    if (!next.length) setSimOpen(false);
  }, [closures, setState]);
  const onSimulate = useCallback((match: WardMatch, site: number, action: SimulateAction) => {
    if (!question || !table) return;
    const provider = match.provider[3]; const place = table.places[table.sites[site][1]];
    if (action === "restore") {
      // Przywrócenie nie otwiera okna (zasady 12.4): zdejmuje zamknięcia, które obejmują ten adres.
      setClosures(closures.filter((c) => !closes(c, provider, question, place)));
      return;
    }
    // Placówka z kilkoma adresami w pytaniu: zamknięcie tylko pod klikniętym adresem.
    const closure: WardClosure = { provider, ward: action === "hospital" ? null : question.ward, place: match.sites.length > 1 ? place : null };
    // Zamknięcie szpitala obejmuje zamknięte oddziały tej placówki (pod tym adresem albo wszędzie).
    const rest = closures.filter((c) => !sameClosure(c, closure)
      && !(action === "hospital" && c.provider === provider && (closure.place === null || c.place === closure.place)));
    setClosures([...rest, closure]);
    setSimOpen(true);
  }, [closures, question, table, setClosures]);

  const unit = state ? travelUnit(state.metric) : "min";
  const peak = state?.traffic === "peak" && state.metric === "min";
  const who = state?.who === "pat" ? "pacjentów" : "mieszkańców";
  const total = matches.reduce((s, m) => s + m.value, 0);
  const stats = useMemo(() => (question && state ? facilityStats(question, minValue, state.rel) : []), [question, minValue, state?.rel]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownState = wanted ?? (files ? defaultWardMapState(files.questions) : null);

  // Symulacja: w boksie zostaje liczba pierwotna (przed zmianą), pod nią wiersz „po zmianie” z różnicą.
  const sim = closedShown > 0;
  const orig = beforeSummary ?? summary;
  const signed = (value: number, digits: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${number(Math.abs(value), digits)}`;
  const farPct = (s: { far: number; total: number }) => (s.far / s.total) * 100;
  const kpis: PageHeaderKpi[] = question && summary && orig && state ? [
    { label: "Placówki", value: number(matches.length), unit: plural(matches.length, "placówka", "placówki", "placówek"), note: minValue > 1 ? `min. ${number(minValue)} hospitalizacji w 2025` : "z hospitalizacjami w 2025",
      change: !sim ? undefined : fullyClosed ? `po zmianie: ${number(matches.length - fullyClosed)} (${signed(-fullyClosed, 0)})`
        : `zamknięte adresy: ${number(closedShown)}` },
    { label: question.ward === "porody" ? "Porody 2025" : question.kidsWard ? "Hospitalizacje dzieci 2025" : "Hospitalizacje 2025", value: number(total),
      unit: question.ward === "porody" ? "porodów" : question.kidsWard ? "hospitalizacji dzieci" : "hospitalizacji", note: wardInText(question),
      change: sim ? `do przeniesienia: ${number(movedTotal)}` : undefined },
    { label: "Średni dojazd", value: `${number(orig.mean, 1)} ${unit}`, unit: `średnio${peak ? " w szczycie" : ""}`, note: `do najbliższej placówki${peak ? ", szczyt" : ""}`,
      change: beforeSummary ? `po zmianie: ${number(summary.mean, 1)} ${unit} (${signed(Number(summary.mean.toFixed(1)) - Number(orig.mean.toFixed(1)), 1)})` : undefined },
    { label: `Ponad ${FAR_LIMIT[state.metric]} ${unit}`, value: `${number(farPct(orig), 1)}%`, unit: `${who} ma ponad ${FAR_LIMIT[state.metric]} ${unit}`,
      note: state.who === "pat" ? `ok. ${number(orig.far)} pacjentów rocznie` : `ok. ${number(orig.far / 1e6, 1)} mln osób`,
      change: beforeSummary ? `po zmianie: ${number(farPct(summary), 1)}% (${signed(Number(farPct(summary).toFixed(1)) - Number(farPct(orig).toFixed(1)), 1)} pp.)` : undefined },
  ] : [0, 1, 2, 3].map(() => ({ label: "\u00a0", value: "…" }));

  const unitControl = shownState ? <SegmentedControl size="xs" className="mantine-segmented" aria-label="Tło mapy: jednostka"
    value={shownState.level} onChange={(value) => setState({ level: value as WardMapState["level"] })}
    data={[{ value: "auto", label: "Auto" }, { value: "cell", label: "Siatka" }, { value: "gm", label: "Gminy" }, { value: "pw", label: "Powiaty" }]} /> : null;

  const focusButton = <button type="button" className={styles.focusButton} aria-pressed={focus} aria-label={focus ? "Zakończ tryb pełnego ekranu" : "Tryb pełnego ekranu"}
    title={focus ? "Zakończ tryb pełnego ekranu: pokaż nagłówek strony" : "Tryb pełnego ekranu: schowaj nagłówek strony i daj mapie całą szerokość okna"}
    onClick={toggleFocus}><PortalIcon name={focus ? "collapse" : "expand"} size={18} /></button>;
  const legend = question && state ? <WardMapLegend question={question} state={state} reach={reach} onClearReach={() => setReach(null)} closed={closedShown > 0} /> : null;

  const statsPanel = (reset: ReactNode) => question && state ? <MapCornerPanel actions={reset} label="Placówki" title="Placówki w 2025 r." help={<HelpLines lines={question.jLabel ? [
            `Szpitale, które w 2025 r. rozliczyły świadczenia „${question.jLabel}”, według miejsca rozliczenia.`,
            "Hospitalizacje: tylko te świadczenia (grupy JGP).",
          ] : [
            `Szpitale z oddziałem: rozliczyły na oddziale „${wardInText(question)}” co najmniej jedną hospitalizację. Liczymy wszystkie hospitalizacje oddziału.`,
            ...(question.tJ?.length ? [`Bez oddziału: szpitale bez tego oddziału, które rozliczyły jego typowe świadczenia (${question.tJ.length} grup JGP) na innym oddziale, np. na chirurgii urazowo-ortopedycznej, albo tylko planowo, bez oddziału w rejestrze. Liczymy tylko te świadczenia.`] : []),
            "Hospitalizacje „<5” liczymy jako 1.",
            ...(minValue > 1 ? [`Bez placówek, które mają mniej niż ${number(minValue)} hospitalizacji (filtr „Min. hospitalizacji”).`] : []),
            "Szpitale publiczne i prywatne z oddziałem w rejestrze RPWDL. Bez ośrodków, które mają tylko leczenie jednego dnia.",
          ]} />}>
    <FacilityStatsTable question={question} stats={stats} rel={state.rel}
      valueLabel={question.ward === "porody" ? "Porody" : question.kidsWard ? "Hosp. dzieci" : "Hosp."} />
  </MapCornerPanel> : null;

  return <main className={`${catalog.page} ${focus ? styles.focus : ""} ${focus && sim ? styles.focusSim : ""}`}>
    {focus ? null : <PageHeader
      eyebrow={<>Szpitale · dojazd · {files?.year ?? 2025}</>}
      title="Mapa oddziałów"
      lead={<p>Gdzie są oddziały szpitalne i jak długo jedzie się do najbliższego. Wybierz oddział i sprawdź, kto ma daleko. Kliknij kropkę, aby zobaczyć, co się zmieni po zamknięciu oddziału. <Link href={WARD_RULES_HREF}>Które oddziały liczymy</Link>.</p>}
      kpis={kpis}
    />}
    <div className={`${pageContainerClass} ${styles.body}`}>
      {focus ? <PageKpis kpis={kpis} compact /> : <HospitalTabs active="wards" />}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {/* Komputer: pasek ustawień jak filtry katalogu, na końcu pełny ekran. Telefon: podsumowanie + arkusz z panelem (zmiany po „Pokaż wyniki”). */}
      <div className={styles.barSlot}>
        {files && shownState ? <WardMapSidebar files={files} state={shownState} setState={setState} layout="bar" actions={focusButton} /> : <Skeleton height={62} />}
      </div>
      {question && files && state ? <div className={styles.settingsBar}>
        <span>{settingsSummary(pendingQuestion ?? question, wanted ?? state)}</span>
        <button type="button" onClick={() => setDraft(wanted ?? state)} aria-haspopup="dialog" aria-expanded={sheetOpen}>Ustawienia</button>
        {focusButton}
      </div> : null}
      {draft && files ? <BottomSheet title="Ustawienia mapy" onClose={() => setDraft(null)}>
        <WardMapSidebar files={files} state={draft} setState={(next) => setDraft((current) => (current ? mergeWardMapState(current, next, files.questions) : current))} idPrefix="ward-map-sheet" />
        <div className={styles.sheetApply}>
          <button type="button" onClick={() => { setState(draft); setDraft(null); }}>Pokaż wyniki</button>
        </div>
      </BottomSheet> : null}

      {/* Karta mapy jak mapa katalogu `/szpitale`: po lewej (3/4) tytuł z przełącznikami i mapa (cała Polska w tej samej wielkości
          i miejscu), legenda w lewym dolnym rogu mapy, schowany panel placówek (z oddziałem, bez oddziału, łącznie) w lewym górnym;
          po prawej (1/4) rozkład dojazdu w pionie, od poziomu tytułu do dołu mapy. Pod nimi ranking „Gdzie najdalej” w kolumnach. */}
      <section className={styles.mapCard} aria-label="Mapa">
        <div className={styles.mapGrid}>
          <div className={styles.mapColumn}>
            <div className={styles.mapHead}>
              {question ? <h2 className={styles.question}>{question.label}</h2> : <Skeleton height={30} width="50%" />}
              <div className={styles.mapHeadControls}>
                {shownState ? <WardTravelControls state={shownState} setState={setState} /> : null}
                {unitControl}
              </div>
            </div>
            {files ? <SimulationBar closures={closures} files={files} places={base?.places} onRemove={(c) => setClosures(closures.filter((x) => !sameClosure(x, c)))}
              onSummary={() => setSimOpen(true)} onClear={() => setClosures([])} /> : null}
            {farPending ? <p className={styles.simStatus} role="status">Wczytuję trasy do dalszych oddziałów…</p> : null}
            {farNeeded && farFailed ? <p className={styles.simStatus} role="alert">Nie udało się pobrać tras do dalszych oddziałów. Tam, gdzie pominięto albo zamknięto wszystkie 3 najbliższe, czas jest przybliżony z linii prostej. Odśwież stronę, aby spróbować ponownie.</p> : null}
            {mapData ? <WardLeafletMap data={mapData} onViewChange={onViewChange} overlay={<div className={styles.legendWide}>{legend}</div>} topOverlay={statsPanel} layoutKey={focus ? "focus" : "page"} pending={pendingQuestion?.label ?? null} onSimulate={onSimulate} />
              : <div className={styles.mapPlaceholder}><Skeleton height="100%" /><LoadingStatus>Wczytywanie mapy</LoadingStatus></div>}
            {/* Wąski ekran: legenda pod mapą (w rogu mapy zasłaniałaby kraj). */}
            <div className={styles.legendNarrow}>{legend}</div>
            {state && mapData ? <WardMapNote state={state} reach={reach} /> : null}
          </div>
          <aside className={styles.mapSide} aria-label="Rozkład dojazdu">
            <div className={styles.mapSideInner} id="ward-map-distribution">
              {question && summary && state ? <>
                <h3>Ilu {who} ma blisko? <InfoTip ariaLabel="Objaśnienie: rozkład dojazdu" label={<HelpLines lines={[
                  `Odsetek ${who} w Polsce, którzy mają do najbliższej placówki (${wardInText(question)}) najwyżej tyle ${unit}, ile na osi ${narrow ? "poziomej" : "pionowej"}.`,
                  ...(otherSummary ? [
                    ["Na oddziale:", "dojazd tylko do szpitali z oddziałem."] as [string, string],
                    ["Wszystkie:", "dojazd do wszystkich szpitali, które leczą te przypadki (także na innym oddziale)."] as [string, string],
                    `Ponad ${FAR_LIMIT[state.metric]} ${unit}: ${percent(farShare(state.rel === "na" ? summary : otherSummary))} na oddziale, ${percent(farShare(state.rel === "na" ? otherSummary : summary))} wszystkie.`,
                  ] : [`Ponad ${FAR_LIMIT[state.metric]} ${unit} ma ${percent(farShare(summary))}.`]),
                  "Kliknij albo przeciągnij po wykresie: mapa pokaże obszar do wybranego progu.",
                ]} />} /></h3>
                <p className={styles.sideNote}>Odsetek {who} z dojazdem do najbliższej placówki najwyżej tyle {unit}.</p>
                <TravelDistributionChart series={series} metric={state.metric} label={who} reach={reach} onReach={setReach} orientation={narrow ? "horizontal" : "vertical"} />
              </> : <Skeleton height="100%" />}
            </div>
          </aside>
        </div>
        <div className={styles.bottomGrid}>
        <div className={styles.ranking}>
          <h3>Gdzie najdalej <InfoTip ariaLabel="Objaśnienie: Gdzie najdalej" label={<HelpLines lines={[
            `${rankingLevel === "gm" ? "Gminy" : "Powiaty"} z najdłuższym średnim dojazdem do najbliższej placówki, ważonym oczekiwanymi pacjentami.`,
            "Najbliższa placówka może być w innym województwie: ranking nie patrzy na granice.",
            "Tło mapy „Gminy” zmienia ranking na gminy.",
          ]} />} /></h3>
          <p className={styles.sideNote}>{rankingLevel === "gm" ? "Gminy" : "Powiaty"} z najdłuższym średnim dojazdem{peak ? " w szczycie" : ""}.</p>
          {state ? <FarthestUnitsList rows={ranking} metric={state.metric} before={beforeSummary ? rankingBefore : undefined} /> : <Skeleton height={200} />}
        </div>
        </div>
      </section>
      {impact && question && files && base && closures.length ? <SimulationDialog impact={impact} question={question} closures={closures} files={files} base={base}
        map={table && nearest ? { table, before: nearestBefore ?? nearest, after: nearest, closedPlaces } : undefined}
        onClose={() => setSimOpen(false)} onUndo={() => { setSimOpen(false); setState({ closed: undo ?? [] }); setUndo(null); }} /> : null}
      <p className={styles.method}>Źródła: {wardMapSource(files?.year ?? 2025)}, dane mapy <a href={OSM_COPYRIGHT_HREF} target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a> (ODbL). Hospitalizacje „&lt;5” w danych NFZ liczymy jako 1 (metoda konserwatywna). Szczyt to szacunek.</p>
      <WardMapMethod year={files?.year ?? 2025} ready={mapData !== null} />
    </div>
  </main>;
}
