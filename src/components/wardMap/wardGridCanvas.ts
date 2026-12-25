import type * as Leaflet from "leaflet";
import { canvasColor, CHART_COLORS, TRAVEL_COLORS } from "@/lib/chartPalette";
import { bandIndex, cellValue, shownLevel } from "@/lib/wardMap";
import type { MapData } from "./WardLeafletMap";
import { REACH_IN, REACH_OUT } from "./wardMapColors";

/** Zapas płótna z każdej strony mapy (część jej rozmiaru): przesuwanie i oddalanie nie odsłania od razu pustego brzegu. */
const PAD = 0.25;

/**
 * Tło mapy oddziałów na jednym płótnie. W czasie przybliżania płótno zostaje i skaluje się razem z mapą (jak warstwy wektorowe
 * Leafleta), a po ruchu rysuje się raz od nowa. Dzięki temu mapa nigdy nie jest pusta.
 */
export function createGrid(L: typeof Leaflet, map: Leaflet.Map, pane: HTMLElement, className: string, data: () => MapData): { redraw: () => void } {
  const canvas = L.DomUtil.create("canvas", `${className} leaflet-zoom-animated`); pane.appendChild(canvas);
  let drawn = { center: map.getCenter(), zoom: map.getZoom() };
  const redraw = () => { drawn = { center: map.getCenter(), zoom: map.getZoom() }; drawGrid(L, map, canvas, data()); };
  // Miejsce i skala płótna narysowanego dla `drawn` w widoku (`center`, `zoom`), względem początku warstw mapy.
  const follow = (center: Leaflet.LatLng, zoom: number, origin: Leaflet.Point) => {
    const scale = map.getZoomScale(zoom, drawn.zoom);
    const corner = map.project(drawn.center, zoom).subtract(map.getSize().multiplyBy((0.5 + PAD) * scale)).subtract(origin);
    L.DomUtil.setTransform(canvas, corner, scale);
  };
  map.on("zoomanim", (event) => {
    // Początek warstw po przybliżeniu: ten sam wzór co w Leaflecie (`_getNewPixelOrigin`), z obecnym przesunięciem mapy.
    const moved = L.DomUtil.getPosition(map.getPane("mapPane")!) ?? L.point(0, 0);
    const origin = map.project(event.center, event.zoom).subtract(map.getSize().divideBy(2)).add(moved).round();
    follow(event.center, event.zoom, origin);
  });
  map.on("zoom", () => follow(map.getCenter(), map.getZoom(), map.getPixelOrigin()));
  map.on("moveend resize", redraw);
  return { redraw };
}

function drawGrid(L: typeof Leaflet, map: Leaflet.Map, canvas: HTMLCanvasElement, data: MapData) {
  const { base, nearest, summary, state, reach } = data;
  const view = map.getSize(); const dpr = window.devicePixelRatio || 1;
  const size = { x: Math.round(view.x * (1 + 2 * PAD)), y: Math.round(view.y * (1 + 2 * PAD)) };
  canvas.width = size.x * dpr; canvas.height = size.y * dpr; canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
  const topLeft = map.containerPointToLayerPoint(view.multiplyBy(-PAD)); L.DomUtil.setTransform(canvas, topLeft, 1);
  const zoom = map.getZoom(); const scale = 2 ** zoom; const origin = map.getPixelOrigin().add(topLeft);
  const ctx = canvas.getContext("2d"); if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size.x, size.y);
  const X = (mx: number) => mx * scale - origin.x, Y = (my: number) => my * scale - origin.y;
  const path = (rings: [number, number][][][]) => { rings.forEach((poly) => poly.forEach((ring) => { ring.forEach(([mx, my], j) => (j ? ctx.lineTo(X(mx), Y(my)) : ctx.moveTo(X(mx), Y(my)))); ctx.closePath(); })); };
  const travel = TRAVEL_COLORS.map(canvasColor), reachIn = canvasColor(REACH_IN), reachOut = canvasColor(REACH_OUT);
  const colorOf = (v: number) => (reach === null ? travel[bandIndex(v, state.metric)] : v <= reach ? reachIn : reachOut);
  const level = shownLevel(state.level, zoom, reach);
  ctx.lineJoin = "round";
  // Ląd bez komórek ludności (lasy, wody śródlądowe): tło kraju jak na mapie katalogu `/szpitale`.
  ctx.fillStyle = canvasColor(CHART_COLORS.backgroundMuted); ctx.beginPath(); path([base.land]); ctx.fill("evenodd");
  if (level === "cell") {
    for (let i = 0; i < base.n; i++) {
      const x0 = X(base.corners[i * 8]), y0 = Y(base.corners[i * 8 + 1]);
      if (x0 < -60 || y0 < -60 || x0 > size.x + 60 || y0 > size.y + 60) continue;
      ctx.fillStyle = colorOf(cellValue(nearest, i, state));
      ctx.beginPath(); ctx.moveTo(x0, y0);
      for (let k = 1; k < 4; k++) ctx.lineTo(X(base.corners[i * 8 + k * 2]), Y(base.corners[i * 8 + k * 2 + 1]));
      ctx.closePath(); ctx.fill();
    }
  } else {
    const units = level === "gm" ? base.gminy : base.powiaty; const sums = level === "gm" ? summary.gminy : summary.powiaty;
    // Jednostki jednego stopnia w jednej ścieżce i cienki obrys w tym samym kolorze: między sąsiadami nie ma jasnych szczelin.
    const byColor = new Map<string, [number, number][][][][]>();
    units.forEach((unit, k) => {
      const a = sums[k]; if (!a.weight) return;
      const color = colorOf(a.sum / a.weight); const shapes = byColor.get(color);
      if (shapes) shapes.push(unit.rings); else byColor.set(color, [unit.rings]);
    });
    ctx.lineWidth = 0.7;
    byColor.forEach((shapes, color) => { ctx.fillStyle = color; ctx.strokeStyle = color; ctx.beginPath(); shapes.forEach(path); ctx.fill("evenodd"); ctx.stroke(); });
  }
  // Granice jak na mapie katalogu `/szpitale`: w kolorze karty, bez przezroczystości. Widok kraju w trybie `auto`: tylko województwa,
  // po przybliżeniu albo przy wybranej jednostce także powiaty i gminy (grubość według rangi).
  ctx.strokeStyle = canvasColor(CHART_COLORS.background);
  const plain = state.level === "auto" && level === "gm";
  if (zoom >= 9 || (level === "gm" && !plain)) {
    ctx.lineWidth = 0.5;
    base.gminy.forEach((g) => { ctx.beginPath(); path(g.rings); ctx.stroke(); });
  }
  if (!plain) {
    ctx.lineWidth = zoom >= 8 ? 1 : 0.6;
    base.powiaty.forEach((p) => { ctx.beginPath(); path(p.rings); ctx.stroke(); });
  }
  ctx.lineWidth = plain || zoom >= 8 ? 1.6 : 1.1;
  base.regions.forEach((rings) => { ctx.beginPath(); path([rings]); ctx.stroke(); });
}
