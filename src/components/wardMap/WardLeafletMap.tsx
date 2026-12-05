"use client";

import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ChartTooltip, TooltipHead, TooltipKeyValue, TooltipLines, TooltipNote } from "@/components/ChartTooltip";
import { HospitalLink } from "@/components/TableLinks";
import { CHART_COLORS, TRAVEL_COLORS } from "@/lib/chartPalette";
import { formatCityName } from "@/lib/formatters";
import { hospitalHref } from "@/lib/portalLinks";
import { pointerBox, type Box } from "@/lib/tooltipPosition";
import {
  bandIndex, catchmentColors, cellValue, FAR_LIMIT, latLonToLaea, OW_NAMES, powiatLabel, travelUnit, type NearestTable, type TravelSummary,
  type WardBase, type WardLevel, type WardMatch, type WardQuestion, type WardTable,
} from "@/lib/wardMap";
import type { WardMapState, WardMapView } from "@/lib/wardMapUrlState";
import styles from "./WardMap.module.css";
import { CATCHMENT_PALETTE, DOT_FILL } from "./wardMapColors";


const number = (value: number, digits = 0) => value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits });

interface MapData {
  base: WardBase;
  table: WardTable;
  question: WardQuestion;
  matches: WardMatch[];
  nearest: NearestTable;
  summary: TravelSummary;
  state: WardMapState;
  wardNames: Record<string, string>;
}

/** Dymek: komórka (najechanie na tło), adres placówki (najechanie na kropkę) albo przypięty adres (kliknięcie). */
type Hover =
  | { kind: "cell"; anchor: Box; cell: number }
  | { kind: "site"; anchor: Box; match: WardMatch; site: number; pinned: boolean };

/** Zapytanie z wyszukiwarki albo listy: przybliż do adresu i przypnij jego dymek. */
export interface WardMapFocus { match: WardMatch; site: number; key: number }

/**
 * Mapa oddziałów (Leaflet, bez kafli podkładu): tło = czas dojazdu do najbliższego adresu (siatka komórek albo gminy / powiaty),
 * granice powiatów (gminy od przybliżenia 9), kontur kraju i kropki adresów placówek (wielkość = hospitalizacje).
 * Dymki to `ChartTooltip` (DESIGN.md 6.3): kotwica = prostokąt kropki albo punkt kursora nad tłem.
 */
export function WardLeafletMap({ data, onViewChange, focus }: { data: MapData; onViewChange: (view: WardMapView | null) => void; focus: WardMapFocus | null }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const leaflet = useRef<{ L: typeof Leaflet; map: Leaflet.Map; grid: { redraw: () => void }; redrawDots: () => void; fit: () => void } | null>(null);
  const dataRef = useRef(data);
  const colorsRef = useRef<Map<number, string> | null>(null);
  const viewRef = useRef(onViewChange);
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  const hoverRef = useRef(hover);
  useEffect(() => { hoverRef.current = hover; }, [hover]);
  useEffect(() => { viewRef.current = onViewChange; }, [onViewChange]);

  // Mapa raz: Leaflet ładujemy w przeglądarce (biblioteka czyta `window` przy imporcie).
  useEffect(() => {
    let cancelled = false; let cleanup = () => {};
    void import("leaflet").then(({ default: L }) => {
      if (cancelled || !mapRef.current) return;
      const d = dataRef.current;
      const map = L.map(mapRef.current, { zoomControl: false, attributionControl: false, preferCanvas: true, minZoom: 5, maxZoom: 15, zoomSnap: 0.25, zoomDelta: 0.5, maxBoundsViscosity: 1 });
      const bounds = L.latLngBounds(d.base.country.flat());
      const fit = () => map.fitBounds(bounds, { padding: [6, 6], animate: false });
      const lock = () => { map.setMinZoom(0); map.setMaxBounds(undefined as unknown as Leaflet.LatLngBounds); fit(); map.setMinZoom(map.getZoom()); map.setMaxBounds(bounds.pad(0.06)); };
      lock();
      const start = d.state.view;
      if (start) map.setView([start.lat, start.lon], start.zoom, { animate: false });

      // Tło (płótno pod kropkami): siatka komórek albo średnie gmin / powiatów, granice.
      map.createPane("cells").style.zIndex = "350";
      map.getPane("cells")!.style.pointerEvents = "none";
      const canvas = L.DomUtil.create("canvas", styles.gridCanvas); map.getPane("cells")!.appendChild(canvas);
      const grid = { redraw: () => drawGrid(L, map, canvas, dataRef.current, colorsRef.current) };
      map.on("moveend zoomend resize", grid.redraw);
      map.on("zoomstart", () => { canvas.style.opacity = "0"; });
      // Poza Polską biel (maska: świat minus kontur kraju), kontur grafitem.
      map.createPane("mask").style.zIndex = "460";
      map.getPane("mask")!.style.pointerEvents = "none";
      L.polygon([[[85, -180], [85, 180], [-85, 180], [-85, -180]], ...d.base.country], {
        pane: "mask", renderer: L.svg({ pane: "mask", padding: 2 }), fillColor: CHART_COLORS.background, fillOpacity: 1, color: CHART_COLORS.text, weight: 1.2, interactive: false,
      }).addTo(map);
      map.createPane("dots").style.zIndex = "470";
      const dots = L.layerGroup().addTo(map);
      // Wielkość kropek zależy od przybliżenia.
      const redrawDots = () => drawDots(L, map, dots, dataRef.current, setHover);
      map.on("zoomend", redrawDots);
      map.on("click", () => setHover(null));

      // Przyciski: przybliż, oddal, cała Polska (jeden pasek).
      const Bar = L.Control.extend({
        onAdd() {
          const bar = L.DomUtil.create("div", `leaflet-bar ${styles.zoomBar}`);
          ([["+", "Przybliż", () => map.zoomIn()], ["−", "Oddal", () => map.zoomOut()], ["⤢", "Cała Polska", fit]] as const).forEach(([text, title, fn]) => {
            const button = L.DomUtil.create("button", "", bar); button.type = "button"; button.title = title; button.setAttribute("aria-label", title); button.textContent = text;
            L.DomEvent.on(button, "click", (event) => { L.DomEvent.stop(event); fn(); });
          });
          L.DomEvent.disableClickPropagation(bar);
          return bar;
        },
      });
      new Bar({ position: "topleft" }).addTo(map);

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
        const c = map.getCenter(); const atFit = map.getZoom() <= map.getMinZoom() + 0.01;
        viewRef.current(atFit ? null : { lat: c.lat, lon: c.lng, zoom: map.getZoom() });
      });

      const observer = new ResizeObserver(() => { map.invalidateSize(); grid.redraw(); });
      observer.observe(mapRef.current);
      leaflet.current = { L, map, grid, redrawDots, fit };
      setReady(true);
      cleanup = () => { observer.disconnect(); map.remove(); leaflet.current = null; };
    });
    return () => { cancelled = true; cleanup(); };
  }, []);

  // Nowe dane: tło i kropki.
  useEffect(() => {
    dataRef.current = data;
    const lf = leaflet.current; if (!lf || !ready) return;
    colorsRef.current = data.state.background === "catch" ? catchmentColors(data.base, data.nearest, CATCHMENT_PALETTE) : null;
    lf.grid.redraw();
    lf.redrawDots();
  }, [data, ready]);

  useEffect(() => {
    const lf = leaflet.current; if (!lf || !ready || !focus) return;
    const [, place] = data.table.sites[focus.site]; const p = data.base.places[data.table.places[place]];
    lf.map.setView([p.lat, p.lon], Math.max(lf.map.getZoom(), 11), { animate: false });
    // Po przesunięciu: kotwica dymka = kropka w nowym miejscu.
    const point = lf.map.latLngToContainerPoint([p.lat, p.lon]); const box = lf.map.getContainer().getBoundingClientRect();
    setHover({ kind: "site", match: focus.match, site: focus.site, pinned: true, anchor: { left: box.left + point.x - 8, top: box.top + point.y - 8, width: 16, height: 16 } });
    // Tylko nowe zapytanie (klucz), nie każda zmiana danych.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key, ready]);

  // Esc zamyka przypięty dymek.
  useEffect(() => {
    if (hover?.kind !== "site" || !hover.pinned) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setHover(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hover]);

  return <div ref={wrapRef} className={styles.mapWrap}>
    <div ref={mapRef} className={styles.map} role="region" aria-label={`Mapa: ${data.question.label}. Tło — ${data.state.metric === "km" ? "km drogą" : "czas dojazdu"} do najbliższej placówki, kropki — adresy placówek.`} />
    {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef} onClose={hover.kind === "site" && hover.pinned ? () => setHover(null) : undefined} sheetTitle="Placówka">
      {hover.kind === "cell" ? <CellTooltip data={data} cell={hover.cell} /> : <SiteTooltip data={data} match={hover.match} site={hover.site} />}
    </ChartTooltip> : null}
  </div>;
}

function CellTooltip({ data, cell }: { data: MapData; cell: number }) {
  const { base, nearest, state, summary, table } = data;
  const gmina = base.gminy[base.gmina[cell]]; const powiat = base.powiaty[gmina.powiat];
  const unit = travelUnit(state.metric);
  const place = nearest[cell * 4]; const address = place >= 0 ? base.places[table.places[place]]?.label : null;
  if (state.level !== "cell") {
    const a = state.level === "gm" ? summary.gminy[base.gmina[cell]] : summary.powiaty[gmina.powiat];
    return <>
      <TooltipHead title={state.level === "gm" ? gmina.name : powiatLabel(powiat)} context={state.level === "gm" ? powiatLabel(powiat) : null} />
      <TooltipKeyValue label="Średnio" value={`${number(a.weight ? a.sum / a.weight : 0, 1)} ${unit}`} />
      <TooltipKeyValue label="Najdalej" value={`${number(a.max)} ${unit}`} />
      <TooltipKeyValue label={`Ponad ${FAR_LIMIT[state.metric]} ${unit}`} value={`${number(a.weight ? (a.far / a.weight) * 100 : 0, 1)}% ${state.who === "pat" ? "pacjentów" : "mieszkańców"}`} />
    </>;
  }
  return <>
    <TooltipHead title={gmina.name} context={`${powiatLabel(powiat)} · komórka ${base.size[cell] === 1 ? "500 m" : "1 km"}`} />
    <TooltipKeyValue label="Do najbliższej" value={`${number(nearest[cell * 4 + 1])} min`} />
    <TooltipKeyValue label="W szczycie" value={`${number(nearest[cell * 4 + 2])} min`} />
    <TooltipKeyValue label="Drogą" value={`${number(nearest[cell * 4 + 3])} km`} />
    <TooltipKeyValue label="Mieszkańcy" value={`ok. ${number(base.population[cell])}`} />
    {address ? <TooltipNote>Najbliżej: {address}</TooltipNote> : null}
  </>;
}

function SiteTooltip({ data, match, site }: { data: MapData; match: WardMatch; site: number }) {
  const { base, table, question, state, wardNames } = data;
  const [, place, share, kind] = table.sites[site]; const p = base.places[table.places[place]];
  const [name, city, owNfz, key] = match.provider; const nip = key.split("|")[1];
  const wards = question.rows[match.row][4];
  const kocEstimate = question.rows[match.row][5] === 1;
  const scope = question.jLabel ? { na: "na oddziale", poza: "poza oddziałem", all: "wszędzie" }[state.rel] : question.rows[match.row][3] ? null : "typowe świadczenia, szpital bez oddziału";
  return <>
    <TooltipHead title={name} context={`${p.label} · ${OW_NAMES[owNfz] ?? formatCityName(city)}`} />
    <TooltipKeyValue label={kocEstimate ? "Porody (szacunek)" : question.kidsWard ? "Hospitalizacje dzieci 2025" : "Hospitalizacje 2025"} value={number(match.value * share)} />
    {share < 0.999 ? <TooltipNote>Część placówki pod tym adresem ({number(share * 100)}% według łóżek); cała placówka: {number(match.value)}.</TooltipNote> : null}
    {scope ? <TooltipNote>{scope}</TooltipNote> : null}
    {/* Lista oddziałów: przy pytaniu o oddział — tylko typowe świadczenia oddziału (grupy `tJ`), nie wszystkie hospitalizacje. */}
    {wards.length ? <><TooltipNote>{question.jLabel ? "Według oddziału szpitala:" : "Typowe świadczenia oddziału według oddziału szpitala:"}</TooltipNote>
      <TooltipLines lines={wards.map(([ward, count]) => `${wardNames[ward] ?? ward}: ${number(count)}`)} /></> : null}
    {kind ? <TooltipNote>{kind === 1 ? "Adres szpitala (oddział bez adresu w RPWDL)" : "Punkt miasta (placówka bez adresu w RPWDL)"}</TooltipNote> : null}
    {hospitalHref(owNfz, nip) ? <TooltipNote><HospitalLink owNfz={owNfz} nip={nip}>Karta szpitala →</HospitalLink></TooltipNote> : null}
  </>;
}

/** Promień kropki: pierwiastek z udziału wolumenu; rośnie z przybliżeniem (cała Polska: małe kropki). */
const dotRadius = (share: number, zoom: number) => (2.5 + 9 * Math.sqrt(share)) * Math.max(0.6, Math.min(1.5, 0.6 + 0.15 * (zoom - 6)));

function drawDots(L: typeof Leaflet, map: Leaflet.Map, layer: Leaflet.LayerGroup, data: MapData, setHover: Dispatch<SetStateAction<Hover | null>>) {
  layer.clearLayers();
  const renderer = L.canvas({ pane: "dots", padding: 0.3 });
  const max = Math.max(1, ...data.matches.map((m) => m.value)); const zoom = map.getZoom();
  // Mniejsze kropki na wierzchu.
  for (const match of [...data.matches].reverse()) for (const site of match.sites) {
    const [, place, share] = data.table.sites[site]; const p = data.base.places[data.table.places[place]];
    const radius = dotRadius((match.value * share) / max, zoom);
    const marker = L.circleMarker([p.lat, p.lon], {
      renderer, radius, fillColor: DOT_FILL[match.group], fillOpacity: 1, weight: 1.5,
      color: match.group === "out" ? CHART_COLORS.data : CHART_COLORS.background,
      dashArray: data.question.rows[match.row][5] === 1 ? "3 2" : undefined,
    });
    const anchor = (): Box => {
      const point = map.latLngToContainerPoint([p.lat, p.lon]); const box = map.getContainer().getBoundingClientRect();
      return { left: box.left + point.x - radius, top: box.top + point.y - radius, width: radius * 2, height: radius * 2 };
    };
    // Najechanie pokazuje dymek, kliknięcie go przypina (link do karty szpitala); przypięty dymek zostaje przy najechaniu na inne kropki.
    marker.on("mouseover", () => setHover((h) => (h?.kind === "site" && h.pinned ? h : { kind: "site", match, site, pinned: false, anchor: anchor() })));
    marker.on("mouseout", () => setHover((h) => (h?.kind === "site" && h.pinned ? h : null)));
    marker.on("click", (event) => { L.DomEvent.stopPropagation(event); setHover({ kind: "site", match, site, pinned: true, anchor: anchor() }); });
    layer.addLayer(marker);
  }
}

function drawGrid(L: typeof Leaflet, map: Leaflet.Map, canvas: HTMLCanvasElement, data: MapData, colors: Map<number, string> | null) {
  const { base, nearest, summary, state } = data;
  const size = map.getSize(); const dpr = window.devicePixelRatio || 1;
  canvas.width = size.x * dpr; canvas.height = size.y * dpr; canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
  const topLeft = map.containerPointToLayerPoint([0, 0]); L.DomUtil.setPosition(canvas, topLeft);
  const scale = 2 ** map.getZoom(); const origin = map.getPixelOrigin().add(topLeft);
  const ctx = canvas.getContext("2d"); if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size.x, size.y);
  const X = (mx: number) => mx * scale - origin.x, Y = (my: number) => my * scale - origin.y;
  const path = (rings: [number, number][][][]) => { rings.forEach((poly) => poly.forEach((ring) => { ring.forEach(([mx, my], j) => (j ? ctx.lineTo(X(mx), Y(my)) : ctx.moveTo(X(mx), Y(my)))); ctx.closePath(); })); };
  const colorOf = (v: number) => TRAVEL_COLORS[bandIndex(v, state.metric)];
  if (state.level === "cell" || state.background === "catch") {
    for (let i = 0; i < base.n; i++) {
      const x0 = X(base.corners[i * 8]), y0 = Y(base.corners[i * 8 + 1]);
      if (x0 < -60 || y0 < -60 || x0 > size.x + 60 || y0 > size.y + 60) continue;
      ctx.fillStyle = colors ? colors.get(nearest[i * 4]) ?? CHART_COLORS.dataNeutral : colorOf(cellValue(nearest, i, state));
      ctx.beginPath(); ctx.moveTo(x0, y0);
      for (let k = 1; k < 4; k++) ctx.lineTo(X(base.corners[i * 8 + k * 2]), Y(base.corners[i * 8 + k * 2 + 1]));
      ctx.closePath(); ctx.fill();
    }
  } else {
    const units = state.level === "gm" ? base.gminy : base.powiaty; const sums = state.level === "gm" ? summary.gminy : summary.powiaty;
    units.forEach((unit, k) => {
      const a = sums[k]; if (!a.weight) return;
      ctx.fillStyle = colorOf(a.sum / a.weight); ctx.beginPath(); path(unit.rings); ctx.fill("evenodd");
    });
  }
  ctx.lineJoin = "round"; ctx.strokeStyle = CHART_COLORS.textSecondary;
  if (map.getZoom() >= 9 || (state.level as WardLevel) === "gm") {
    ctx.globalAlpha = 0.35; ctx.lineWidth = 0.6;
    base.gminy.forEach((g) => { ctx.beginPath(); path(g.rings); ctx.stroke(); });
  }
  ctx.globalAlpha = 0.55; ctx.lineWidth = map.getZoom() >= 8 ? 1.2 : 0.7;
  base.powiaty.forEach((p) => { ctx.beginPath(); path(p.rings); ctx.stroke(); });
  ctx.globalAlpha = 1;
  canvas.style.opacity = "1";
}
