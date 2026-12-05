"use client";

import Link from "next/link";
import { SegmentedControl } from "@mantine/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CardKpis } from "@/components/jgp/CardKpis";
import explorer from "@/components/explorer/Explorer.module.css";
import { DataCard } from "@/components/portal/DataCard";
import { PageHeader } from "@/components/portal/PageHeader";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { plural } from "@/lib/jgpDescription";
import { loadWardBase, loadWardQuestions, loadWardTable } from "@/lib/staticData";
import {
  decodeWardTable, FAR_LIMIT, farthestUnits, nearestTable, questionMatches, summarizeTravel, TERYT_REGION_NAMES, travelUnit, wardInText,
  type WardBase, type WardQuestionsFile, type WardTable,
} from "@/lib/wardMap";
import { defaultWardMapState, parseWardMapState, wardMapSearchParams, type WardMapState, type WardMapView } from "@/lib/wardMapUrlState";
import { TravelDistributionChart, FarthestUnitsTable, WardMapLegend } from "./WardMapCharts";
import { WardLeafletMap } from "./WardLeafletMap";
import { WardMapSidebar } from "./WardMapSidebar";
import styles from "./WardMap.module.css";

const SOURCE = "Hospitalizacje: NFZ 2025; adresy oddziałów: RPWDL; ludność: spis 2021 i GUS BDL; czas dojazdu: OSRM, mapa OpenStreetMap (ODbL)";
const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/**
 * Mapa oddziałów (`/szpitale/mapa`): jak daleko mieszkańcy mają do najbliższego oddziału danego rodzaju.
 * Stan panelu w adresie strony (`wardMapUrlState.ts`); dane w `public/data/wards/` — tabela dojazdu pobierana dla wybranego pytania.
 */
export function WardMapPage() {
  const [files, setFiles] = useState<WardQuestionsFile | null>(null);
  const [base, setBase] = useState<WardBase | null>(null);
  const [tables, setTables] = useState<Record<string, WardTable>>({});
  const [state, setStateRaw] = useState<WardMapState | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Próg z suwaka na rozkładzie dojazdu: mapa maluje obszar do progu. Nie trafia do adresu; zapamiętany z miarą (min / km),
  // więc zmiana miary wraca do skali.
  const [reachState, setReachState] = useState<{ metric: WardMapState["metric"]; value: number } | null>(null);

  useEffect(() => {
    loadWardQuestions().then((loaded) => {
      setFiles(loaded);
      const read = () => setStateRaw(parseWardMapState(new URLSearchParams(window.location.search), loaded.questions));
      read();
      window.addEventListener("popstate", read);
    }).catch(() => setError("Nie udało się pobrać danych mapy."));
    loadWardBase().then(setBase).catch(() => setError("Nie udało się pobrać danych mapy."));
  }, []);

  const pid = state?.question;
  useEffect(() => {
    if (!files || !base || !pid || tables[pid]) return;
    loadWardTable(pid).then((file) => setTables((t) => ({ ...t, [pid]: decodeWardTable(file, files.questions[pid], base) })))
      .catch(() => setError("Nie udało się pobrać danych dojazdu."));
  }, [files, base, pid, tables]);

  const setState = useCallback((next: Partial<WardMapState>) => {
    setStateRaw((current) => {
      if (!current || !files) return current;
      const merged = { ...current, ...next };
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
  const matches = useMemo(() => (question && table && files && state ? questionMatches(question, table, files.providers, state.rel) : []), [question, table, files, state?.rel]); // eslint-disable-line react-hooks/exhaustive-deps
  const nearest = useMemo(() => (base && table && state ? nearestTable(base, table, matches, state.rel) : null), [base, table, matches]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = useMemo(() => (base && table && nearest && state ? summarizeTravel(base, table, nearest, state) : null), [base, table, nearest, state?.metric, state?.traffic, state?.who]); // eslint-disable-line react-hooks/exhaustive-deps
  const rankingLevel = state?.level === "gm" ? "gm" : "pw";
  const ranking = useMemo(() => (base && summary ? farthestUnits(base, summary, rankingLevel, TERYT_REGION_NAMES) : []), [base, summary, rankingLevel]);
  const mapData = useMemo(() => (base && table && question && nearest && summary && state && files
    ? { base, table, question, matches, nearest, summary, state, wardNames: files.wardNames, reach } : null), [base, table, question, matches, nearest, summary, state, files, reach]);

  const unit = state ? travelUnit(state.metric) : "min";
  const who = state?.who === "pat" ? "pacjentów" : "mieszkańców";
  const total = matches.reduce((s, m) => s + m.value, 0);
  const shownState = state ?? (files ? defaultWardMapState(files.questions) : null);

  return <main className={explorer.page}>
    <PageHeader
      compact
      eyebrow={<>Szpitale · dostęp · 2025</>}
      title="Mapa oddziałów"
      lead={<p>Jak daleko mieszkańcy mają do najbliższego oddziału danego rodzaju. Wybierz oddział, znajdź placówkę na mapie i sprawdź, kto ma daleko. Katalog wszystkich szpitali: <Link href={DASHBOARD_HREFS.hospitals}>Szpitale</Link>.</p>}
    />
    {error ? <p className={`${styles.error} ${explorer.workspace}`} role="alert">{error}</p> : null}
    <div className={explorer.workspace}>
      <aside className={explorer.sidebar}>
        {files && shownState ? <WardMapSidebar files={files} state={shownState} setState={setState} />
          : <Skeleton height={420} />}
      </aside>
      <section className={explorer.content} aria-label="Mapa i wyniki">
        {question && summary && state ? <>
          <h2 className={styles.question}>{question.label}</h2>
          <CardKpis strip label="Liczby dla wybranego oddziału" items={[
            { label: "Placówki", value: number(matches.length), unit: plural(matches.length, "placówka", "placówki", "placówek") },
            { label: question.kidsWard ? "Hospitalizacje dzieci" : "Hospitalizacje", value: number(total), unit: question.kidsWard ? "hospitalizacji dzieci" : "hospitalizacji" },
            { label: "Średni dojazd", value: `${number(summary.mean, 1)} ${unit}`, unit: `średnio${state.traffic === "peak" && state.metric === "min" ? " w szczycie" : ""}` },
            { label: `Ponad ${FAR_LIMIT[state.metric]} ${unit}`, value: `${number((summary.far / summary.total) * 100, 1)}%`, unit: `${who} ma ponad ${FAR_LIMIT[state.metric]} ${unit}` },
          ]} />
        </> : <Skeleton height={60} />}
        <div className={styles.mapCard}>
          {mapData ? <WardLeafletMap data={mapData} onViewChange={onViewChange} controls={<SegmentedControl size="xs" className="mantine-segmented" aria-label="Tło mapy: jednostka"
            value={mapData.state.level} onChange={(value) => setState({ level: value as WardMapState["level"] })}
            data={[{ value: "cell", label: "Siatka" }, { value: "gm", label: "Gminy" }, { value: "pw", label: "Powiaty" }]} />} />
            : <div className={styles.mapPlaceholder}><Skeleton height="100%" /><LoadingStatus>Wczytywanie mapy</LoadingStatus></div>}
          {question && state ? <WardMapLegend question={question} state={state} reach={reach} onClearReach={() => setReach(null)} /> : null}
        </div>
        {question && summary && state ? <div className={styles.cards}>
          <DataCard id="ward-map-distribution" kicker="Rozkład dojazdu" title={`Ilu ${who} ma blisko do oddziału: ${wardInText(question)}?`}
            lead={<>Linia: odsetek {who} w Polsce, którzy mają do najbliższej placówki najwyżej tyle {unit}, ile na osi poziomej. Ponad {FAR_LIMIT[state.metric]} {unit} ma {number((summary.far / summary.total) * 100, 1)}%.</>}
            source={SOURCE} estimate={false} wide>
            <TravelDistributionChart summary={summary} metric={state.metric} label={state.who === "pat" ? "pacjentów" : "mieszkańców"} reach={reach} onReach={setReach} />
          </DataCard>
          <DataCard id="ward-map-far" kicker="Gdzie najdalej" title={`${rankingLevel === "gm" ? "Gminy" : "Powiaty"} z najdłuższym średnim dojazdem`}
            lead={<>Średnia ważona {state.who === "pat" ? "oczekiwanymi pacjentami" : "ludnością"}. Najbliższa placówka może być w innym województwie: ranking nie patrzy na granice.</>}
            source={SOURCE} estimate={false} wide chartAlign="start">
            <FarthestUnitsTable rows={ranking} level={rankingLevel} metric={state.metric} who={state.who} />
          </DataCard>
        </div> : null}
        <p className={styles.method}>Hospitalizacje „&lt;5” w danych NFZ liczymy jako 1 (metoda konserwatywna). Placówka = świadczeniodawca z co najmniej 1 hospitalizacją oddziału w 2025 r.; adres oddziału z RPWDL. Czas dojazdu samochodem drogami z mapy OpenStreetMap (OSRM); „szczyt” to szacunek. <Link href={DASHBOARD_HREFS.methodology}>Metodologia</Link></p>
      </section>
    </div>
  </main>;
}
