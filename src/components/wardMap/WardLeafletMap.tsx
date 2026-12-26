"use client";

import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ChartTooltip, TooltipHead, TooltipNote, TooltipSection } from "@/components/ChartTooltip";
import { HospitalLink } from "@/components/TableLinks";
import { canvasColor, CHART_COLORS } from "@/lib/chartPalette";
import { formatCityName } from "@/lib/formatters";
import { hospitalHref } from "@/lib/portalLinks";
import { pointerBox, type Box } from "@/lib/tooltipPosition";
import { useColorScheme } from "@/lib/useColorScheme";
import {
  DETAIL_ZOOM, facilityBreakdown, FAR_LIMIT, latLonToLaea, OW_NAMES, powiatLabel, shownLevel, travelUnit, type NearestTable, type TravelSummary,
  type WardBase, type WardMatch, type WardQuestion, type WardTable,
} from "@/lib/wardMap";
import { wardDotLayout, wardDotRadius } from "@/lib/wardDots";
import type { WardMapState, WardMapView } from "@/lib/wardMapUrlState";
import styles from "./WardMap.module.css";
import { createGrid } from "./wardGridCanvas";
import { CLOSED_FILL, DOT_FILL } from "./wardMapColors";

const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export interface MapData {
  base: WardBase;
  table: WardTable;
  question: WardQuestion;
  matches: WardMatch[];
  nearest: NearestTable;
  summary: TravelSummary;
  state: WardMapState;
  wardNames: Record<string, string>;
  /** Próg z suwaka rozkładu (min albo km): tło dwubarwne — do progu i dalej; `null` = skala dojazdu. */
  reach: number | null;
  /** Adresy (indeksy `table.sites`) zamknięte w symulacji (kropka w kolorze sygnału). */
  closed: Set<number>;
  /** Symulacja: najbliższy adres i sumy przed zmianą (dymek tła pokazuje wartość „przed”). */
  before: { nearest: NearestTable; summary: TravelSummary } | null;
}

/** Symulacja z dymku kropki: zamknij oddział placówki, cały szpital albo przywróć placówkę. */
export type SimulateAction = "ward" | "hospital" | "restore";

/** Dymek: komórka (najechanie na tło), adres placówki (najechanie na kropkę) albo przypięty adres (kliknięcie). */
type Hover =
  | { kind: "cell"; anchor: Box; cell: number }
  | { kind: "site"; anchor: Box; match: WardMatch; site: number; pinned: boolean };

/**
 * Mapa oddziałów (Leaflet, bez kafli podkładu): tło = czas dojazdu do najbliższego adresu (`shownLevel`: w widoku kraju średnie
 * gmin, po przybliżeniu siatka komórek), granice (`wardGridCanvas.ts`), kontur kraju i kropki placówek (`wardDots.ts`: wielkość = hospitalizacje,
 * w widoku kraju rozsunięte jak w katalogu `/szpitale`, po przybliżeniu pod adresem).
 * Dymki to `ChartTooltip` (DESIGN.md 6.3): kotwica = prostokąt kropki albo punkt kursora nad tłem.
 * `overlay`: legenda w lewym dolnym rogu mapy.
 * `topOverlay`: lewy górny róg (tam mapa kraju jest pusta); dostaje przycisk „Cała Polska” (nieaktywny w widoku kraju).
 * `layoutKey`: zmiana układu strony (pełny ekran) — mapa dopasowuje się od razu, przed pierwszym obrazem nowego układu.
 * `pending`: nazwa oddziału, którego dane się wczytują; mapa pokazuje poprzedni, przygaszony.
 * `onSimulate`: przyciski symulacji w przypiętym dymku kropki (zamknij oddział / cały szpital, przywróć).
 */
export function WardLeafletMap({ data, onViewChange, overlay, topOverlay, onSimulate, layoutKey, pending = null }: {
  data: MapData; onViewChange: (view: WardMapView | null) => void; overlay?: ReactNode; topOverlay?: (reset: ReactNode) => ReactNode;
  layoutKey?: string; pending?: string | null;
  onSimulate?: (match: WardMatch, site: number, action: SimulateAction) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const leaflet = useRef<{ L: typeof Leaflet; map: Leaflet.Map; grid: { redraw: () => void }; redrawDots: () => void; fit: () => void; resize: () => void } | null>(null);
  const dataRef = useRef(data);
  const viewRef = useRef(onViewChange);
  const [ready, setReady] = useState(false);
  const scheme = useColorScheme();
  const [hover, setHover] = useState<Hover | null>(null);
  // Nowy oddział: dymek poprzedniego znika.
  const [hoverTable, setHoverTable] = useState(data.table);
  if (hoverTable !== data.table) { setHoverTable(data.table); setHover(null); }
  const hoverRef = useRef(hover);
  useEffect(() => { hoverRef.current = hover; }, [hover]);
  useEffect(() => { viewRef.current = onViewChange; }, [onViewChange]);

  // Mapa raz: Leaflet ładujemy w przeglądarce (biblioteka czyta `window` przy imporcie).
  useEffect(() => {
    let cancelled = false; let cleanup = () => {};
    void import("leaflet").then(({ default: L }) => {
      if (cancelled || !mapRef.current) return;
      const d = dataRef.current;
      // Drobny krok przybliżenia (0,05): dopasowanie do kraju nie zaokrągla w dół o ćwierć poziomu (pusty pas wokół kraju).
      const map = L.map(mapRef.current, { zoomControl: false, attributionControl: false, preferCanvas: true, minZoom: 5, maxZoom: 15, zoomSnap: 0.05, zoomDelta: 0.5, maxBoundsViscosity: 1 });
      const bounds = L.latLngBounds(d.base.country.flat());
      // Cała Polska: kraj w tej samej wielkości i miejscu co mapa katalogu (wysokość mapy jak w katalogu, WardMap.module.css);
      // mapa ma szerokość kolumny, więc po przybliżeniu wypełnia całą kolumnę. Granice przesuwania = widok całej Polski.
      const fit = () => map.fitBounds(bounds, { padding: [6, 6], animate: false });
      // `locking`: dopasowanie zgłasza `moveend`, gdy najmniejsze przybliżenie jest jeszcze zdjęte — to nie jest widok użytkownika.
      let locking = false;
      const lock = () => {
        locking = true;
        map.setMinZoom(0); map.setMaxBounds(undefined as unknown as Leaflet.LatLngBounds); fit(); map.setMinZoom(map.getZoom()); map.setMaxBounds(map.getBounds().pad(0.02));
        locking = false;
      };
      // Najmniejsze przybliżenie = cała Polska przy obecnym rozmiarze mapy. Po zmianie rozmiaru (telefon: pierwszy pomiar
      // bywa przed ułożeniem strony, obrót ekranu) liczymy je od nowa; widok użytkownika zostaje.
      // `view`: widok użytkownika sprzed zmiany rozmiaru (invalidateSize sam przesuwa mapę i zgłasza nowy widok).
      const relock = (view: WardMapView | null) => {
        lock();
        if (view) map.setView([view.lat, view.lon], Math.max(view.zoom, map.getMinZoom()), { animate: false });
        else viewRef.current(null);
      };
      lock();
      const start = d.state.view;
      if (start) map.setView([start.lat, start.lon], start.zoom, { animate: false });

      // Ląd pod tłem: gdy płótno tła nie sięga krawędzi (oddalanie, przesuwanie), widać kolor lądu, nie pustą mapę.
      map.createPane("land").style.zIndex = "340";
      map.getPane("land")!.style.pointerEvents = "none";
      L.polygon(d.base.country, { pane: "land", renderer: L.svg({ pane: "land", padding: 2 }), fillColor: CHART_COLORS.backgroundMuted, fillOpacity: 1, stroke: false, interactive: false }).addTo(map);
      // Tło (płótno pod kropkami): siatka komórek albo średnie gmin / powiatów, granice.
      map.createPane("cells").style.zIndex = "350";
      map.getPane("cells")!.style.pointerEvents = "none";
      const grid = createGrid(L, map, map.getPane("cells")!, styles.gridCanvas, () => dataRef.current);
      // Poza Polską biel (maska: świat minus kontur kraju), bez obrysu — jak mapa katalogu `/szpitale`.
      map.createPane("mask").style.zIndex = "460";
      map.getPane("mask")!.style.pointerEvents = "none";
      L.polygon([[[85, -180], [85, 180], [-85, 180], [-85, -180]], ...d.base.country], {
        pane: "mask", renderer: L.svg({ pane: "mask", padding: 2 }), fillColor: CHART_COLORS.background, fillOpacity: 1, stroke: false, interactive: false,
      }).addTo(map);
      map.createPane("dots").style.zIndex = "470";
      const dots = L.layerGroup().addTo(map);
      // Jedno płótno kropek na całe życie mapy: przerysowanie nie zostawia pustej klatki. Wielkość kropek zależy od przybliżenia.
      const dotsRenderer = L.canvas({ pane: "dots", padding: 0.3 });
      const redrawDots = () => drawDots(L, map, dots, dotsRenderer, dataRef.current, setHover);
      map.on("zoomend", redrawDots);
      map.on("click", () => setHover(null));

      // Dymek tła: komórka pod kursorem (co najwyżej co 60 ms).
      let last = 0;
      map.on("mousemove", (event: Leaflet.LeafletMouseEvent) => {
        const now = Date.now(); if (now - last < 60) return; last = now;
        if (hoverRef.current?.kind === "site") return;
        const [E, N] = latLonToLaea(event.latlng.lat, event.latlng.lng);
        const cell = dataRef.current.base.lookup.get(Math.floor(E / 500) * 100000 + Math.floor(N / 500));
        const ev = event.originalEvent;
        setHover(cell === undefined ? null : { kind: "cell", cell, anchor: pointerBox(ev.clientX, ev.clientY) });
      });
      map.on("mouseout", () => setHover((h) => (h?.kind === "site" && h.pinned ? h : null)));
      map.on("movestart", () => setHover((h) => (h?.kind === "cell" ? null : h)));
      map.on("moveend", () => {
        if (locking) return;
        const c = map.getCenter(); const atFit = map.getZoom() <= map.getMinZoom() + 0.01;
        viewRef.current(atFit ? null : { lat: c.lat, lon: c.lng, zoom: map.getZoom() });
      });

      let lastSize = "";
      const resize = () => {
        const size = `${mapRef.current?.clientWidth}x${mapRef.current?.clientHeight}`;
        const view = dataRef.current.state.view;
        map.invalidateSize({ pan: false });
        if (size !== lastSize) { if (lastSize) relock(view); lastSize = size; }
        grid.redraw();
      };
      const observer = new ResizeObserver(resize);
      observer.observe(mapRef.current);
      leaflet.current = { L, map, grid, redrawDots, fit, resize };
      setReady(true);
      cleanup = () => { observer.disconnect(); map.remove(); leaflet.current = null; };
    });
    return () => { cancelled = true; cleanup(); };
  }, []);

  // Nowe dane albo motyw (płótno nie czyta zmiennych CSS): tło i kropki.
  useEffect(() => {
    dataRef.current = data;
    const lf = leaflet.current; if (!lf || !ready) return;
    lf.grid.redraw();
    lf.redrawDots();
  }, [data, ready, scheme]);

  useLayoutEffect(() => { leaflet.current?.resize(); }, [layoutKey]);

  // Esc zamyka przypięty dymek.
  useEffect(() => {
    if (hover?.kind !== "site" || !hover.pinned) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setHover(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hover]);

  const reset = <button type="button" className={`${styles.cornerToggle} ${styles.cornerReset}`} disabled={!data.state.view} title="Cała Polska" aria-label="Cała Polska" onClick={() => leaflet.current?.fit()}>⤢</button>;
  return <div ref={wrapRef} className={`${styles.mapWrap} ${pending ? styles.mapPending : ""}`} aria-busy={pending ? true : undefined}>
    {overlay ? <div className={styles.mapOverlay}>{overlay}</div> : null}
    {topOverlay ? <div className={styles.mapOverlayTop}>{topOverlay(reset)}</div> : null}
    {pending ? <p className={styles.mapPendingNote} role="status">Wczytuję: {pending}…</p> : null}
    <div ref={mapRef} className={styles.map} role="region" aria-label={`Mapa: ${data.question.label}. Tło — ${data.state.metric === "km" ? "km drogą" : "czas dojazdu"} do najbliższej placówki, kropki — adresy placówek.`} />
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef} onClose={hover.kind === "site" && hover.pinned ? () => setHover(null) : undefined}
      interactive={hover.kind === "site" && hover.pinned} sheetTitle="Placówka">
      {hover.kind === "cell" ? <CellTooltip data={data} cell={hover.cell} />
        : <SiteTooltip data={data} match={hover.match} site={hover.site}
          onSimulate={hover.pinned && onSimulate ? (action) => { setHover(null); onSimulate(hover.match, hover.site, action); } : undefined} />}
    </ChartTooltip> : null}
  </div>;
}

function CellTooltip({ data, cell }: { data: MapData; cell: number }) {
  const { base, nearest, state, summary, table, before } = data;
  const gmina = base.gminy[base.gmina[cell]]; const powiat = base.powiaty[gmina.powiat];
  const unit = travelUnit(state.metric);
  const level = shownLevel(state.level, state.view?.zoom ?? null, data.reach);
  const place = nearest[cell * 4]; const address = place >= 0 ? base.places[table.places[place]]?.label : null;
  if (level !== "cell") {
    const a = level === "gm" ? summary.gminy[base.gmina[cell]] : summary.powiaty[gmina.powiat];
    const b = before ? (level === "gm" ? before.summary.gminy[base.gmina[cell]] : before.summary.powiaty[gmina.powiat]) : null;
    const mean = (u: { weight: number; sum: number }) => (u.weight ? u.sum / u.weight : 0);
    const meanBefore = b && Math.abs(mean(b) - mean(a)) >= 0.05 ? ` (przed: ${number(mean(b), 1)} ${unit})` : "";
    return <>
      <TooltipHead title={level === "gm" ? gmina.name : powiatLabel(powiat)} context={level === "gm" ? powiatLabel(powiat) : null} />
      <TooltipSection rows={[
        { label: "Średnio", value: `${number(mean(a), 1)} ${unit}${meanBefore}` },
        { label: "Najdalej", value: `${number(a.max)} ${unit}` },
        { label: `Ponad ${FAR_LIMIT[state.metric]} ${unit}`, value: `${number(a.weight ? (a.far / a.weight) * 100 : 0, 1)}% ${state.who === "pat" ? "pacjentów" : "mieszkańców"}` },
      ]} />
    </>;
  }
  // Symulacja: wartość przed zmianą obok, gdy się różni.
  const was = (k: number, unitText: string) => {
    const v = before ? before.nearest[cell * 4 + k] : nearest[cell * 4 + k];
    return Math.abs(v - nearest[cell * 4 + k]) > 0.4 ? ` (przed: ${number(v)} ${unitText})` : "";
  };
  return <>
    <TooltipHead title={gmina.name} context={`${powiatLabel(powiat)} · komórka ${base.size[cell] === 1 ? "500 m" : "1 km"}`} />
    <TooltipSection rows={[
      { label: "Do najbliższej", value: `${number(nearest[cell * 4 + 1])} min${was(1, "min")}` },
      { label: "W szczycie", value: `${number(nearest[cell * 4 + 2])} min${was(2, "min")}` },
      { label: "Drogą", value: `${number(nearest[cell * 4 + 3])} km${was(3, "km")}` },
      { label: "Mieszkańcy", value: `ok. ${number(base.population[cell])}` },
    ]} />
    {address ? <TooltipNote>Najbliżej: {address}</TooltipNote> : null}
  </>;
}

function SiteTooltip({ data, match, site, onSimulate }: { data: MapData; match: WardMatch; site: number; onSimulate?: (action: SimulateAction) => void }) {
  const { base, table, question, state, wardNames } = data;
  const [, place, share, kind] = table.sites[site]; const p = base.places[table.places[place]];
  const [name, city, owNfz, key] = match.provider; const nip = key.split("|")[1];
  const info = facilityBreakdown(question, question.rows[match.row], state.rel);
  const kocEstimate = question.rows[match.row][5] === 1;
  const closed = data.closed.has(site);
  // Placówka z kilkoma adresami w pytaniu: zamknięcie dotyczy tego adresu.
  const here = match.sites.length > 1 ? " pod tym adresem" : "";
  const ward = question.wardLabel;
  const what = kocEstimate ? "Porody (szacunek)" : question.ward === "porody" ? "Porody 2025"
    : info.kind === "typical" ? "Typowe świadczenia 2025"
    : `${question.kidsWard ? "Hospitalizacje dzieci" : "Hospitalizacje"}${info.kind === "ward" || state.rel === "na" ? " na oddziale" : ""} 2025`;
  const splitTitle = !info.split ? "" : info.split.kind === "parts" ? "Na których oddziałach"
    : `${info.kind === "ward" ? "Typowe świadczenia" : "Te same świadczenia"} na innych oddziałach (poza liczbą wyżej)`;
  return <>
    <TooltipHead title={name} context={`${p.label} · ${OW_NAMES[owNfz] ?? formatCityName(city)}`} />
    <TooltipSection rows={[
      { label: what, value: number(match.value * share) },
      // Część liczby wyżej; przy kilku adresach liczba dotyczy adresu, a podział znamy tylko dla całej placówki.
      ...(info.typical !== null && share >= 0.999 ? [{ label: "w tym typowe świadczenia", value: number(info.typical) }] : []),
    ]} />
    {share < 0.999 ? <TooltipNote>Część placówki pod tym adresem ({number(share * 100)}% według łóżek); cała placówka: {number(match.value)}.</TooltipNote> : null}
    {question.jLabel && question.ward !== "porody" ? <TooltipNote>{question.jLabel}</TooltipNote> : null}
    {info.kind === "typical" ? <TooltipNote>Szpital bez oddziału „{ward}”: leczy podobne przypadki na innych oddziałach albo tylko planowo.</TooltipNote> : null}
    {info.split ? <TooltipSection title={splitTitle}
      rows={info.split.rows.map(([code, count]) => ({ label: code === null ? "pozostałe oddziały" : wardNames[code] ?? code, value: number(count) }))} /> : null}
    {info.kind === "typical" || info.typical !== null ? <TooltipNote>Typowe świadczenia: grupy JGP, które w kraju rozlicza głównie ten oddział.</TooltipNote> : null}
    {kind ? <TooltipNote>{kind === 1 ? "Adres szpitala (oddział bez adresu w RPWDL)" : "Punkt miasta (placówka bez adresu w RPWDL)"}</TooltipNote> : null}
    {hospitalHref(owNfz, nip) ? <TooltipNote><HospitalLink owNfz={owNfz} nip={nip}>Karta szpitala →</HospitalLink></TooltipNote> : null}
    {closed ? <TooltipNote><span className={styles.tipClosed}>Zamknięte w symulacji</span></TooltipNote> : null}
    {/* Symulacja (zasady 12): przyciski tylko w przypiętym dymku; najechanie podpowiada kliknięcie. */}
    {onSimulate ? <div className={styles.tipActions}>
      {closed ? <button type="button" onClick={() => onSimulate("restore")}>Przywróć placówkę</button> : <>
        <button type="button" onClick={() => onSimulate("ward")}>{match.group === "out" ? "Wyłącz te świadczenia" : "Zamknij oddział"}{here}</button>
        <button type="button" onClick={() => onSimulate("hospital")}>{here ? "Zamknij szpital pod tym adresem" : "Zamknij cały szpital"}</button>
      </>}
    </div> : closed ? null : <TooltipNote>Kliknij kropkę, aby zamknąć placówkę w symulacji.</TooltipNote>}
  </>;
}

function drawDots(L: typeof Leaflet, map: Leaflet.Map, layer: Leaflet.LayerGroup, renderer: Leaflet.Canvas, data: MapData, setHover: Dispatch<SetStateAction<Hover | null>>) {
  layer.clearLayers();
  const zoom = map.getZoom(); const { base, table } = data;
  // Mniejsze kropki na wierzchu; zamknięte w symulacji na samej górze.
  const items = [...data.matches].reverse().flatMap((match) => match.sites.map((site) => ({ match, site })));
  const country = L.latLngBounds(base.country.flat());
  const width = map.project(country.getNorthEast(), map.getMinZoom()).x - map.project(country.getSouthWest(), map.getMinZoom()).x;
  const max = Math.max(1, ...data.matches.map((m) => m.value));
  const at = wardDotLayout(items.map(({ match, site }) => {
    const [, place, share] = table.sites[site]; const p = base.places[table.places[place]]; const { x, y } = map.project([p.lat, p.lon], zoom);
    return { x, y, r: wardDotRadius(match.value * share, max, width, zoom - map.getMinZoom()) };
  }), zoom);
  const dots = items.map((item, i) => ({ ...item, ...at[i], closed: data.closed.has(item.site) })).sort((a, b) => Number(a.closed) - Number(b.closed));
  const signal = canvasColor(CLOSED_FILL), outline = canvasColor(CHART_COLORS.background);
  const fill = { on: canvasColor(DOT_FILL.on), mid: canvasColor(DOT_FILL.mid), out: canvasColor(DOT_FILL.out) };
  // Widok kraju: kropki są rozsunięte, więc bez obwódki — na skali dojazdu byłaby widoczna, a w katalogu ginie w tle.
  // Pod adresami kropki zachodzą na siebie: obwódka je rozdziela.
  const spread = zoom < DETAIL_ZOOM;
  for (const { match, site, closed, x, y, r } of dots) {
    const radius = closed ? Math.max(r, 5) : r; const spot = map.unproject([x, y], zoom);
    const estimated = data.question.rows[match.row][5] === 1;
    const ringed = !spread || closed || estimated;
    const marker = L.circleMarker(spot, {
      renderer, radius: ringed ? radius : Math.max(2.4, radius - 0.5), fillColor: closed ? signal : fill[match.group], fillOpacity: 1,
      stroke: ringed, weight: 1, color: outline,
      dashArray: estimated ? "3 2" : undefined,
    });
    const anchor = (): Box => {
      const point = map.latLngToContainerPoint(spot); const box = map.getContainer().getBoundingClientRect();
      return { left: box.left + point.x - radius, top: box.top + point.y - radius, width: radius * 2, height: radius * 2 };
    };
    // Najechanie pokazuje dymek, kliknięcie go przypina (link do karty szpitala); przypięty dymek zostaje przy najechaniu na inne kropki.
    marker.on("mouseover", () => setHover((h) => (h?.kind === "site" && h.pinned ? h : { kind: "site", match, site, pinned: false, anchor: anchor() })));
    marker.on("mouseout", () => setHover((h) => (h?.kind === "site" && h.pinned ? h : null)));
    marker.on("click", (event) => { L.DomEvent.stopPropagation(event); setHover({ kind: "site", match, site, pinned: true, anchor: anchor() }); });
    layer.addLayer(marker);
  }
}
