/* Makieta /szpitale/mapa (docs/mapa-oddzialow.html): mapa Leaflet z podkładem, komórki ludności, adresy szpitali,
   czas dojazdu bez korków i w szczycie, symulacja zamknięcia i raport o wpływie zmiany.
   Dane: mapa-oddzialow-dane/baza.js (komórki, gminy, powiaty, adresy), mapa-oddzialow-dane/<pytanie>.js (najbliższe adresy),
   <script id="mock-data"> (pytania i placówki z plików NFZ 2025). Skrypty: docs/mapa-oddzialow-skrypty/kraj/. */
(() => {
  "use strict";
  const BZ = window.MAPA_BAZA; const M = JSON.parse(document.getElementById("mock-data").textContent);
  const $ = (id) => document.getElementById(id);
  const int = (v) => Math.round(v).toLocaleString("pl-PL");
  const num = (v, d = 1) => Number(v).toLocaleString("pl-PL", { maximumFractionDigits: d, minimumFractionDigits: d });
  const pct = (v) => `${num(v, 1)}%`;
  const titleCase = (s) => s.toLowerCase().replace(/(^|[\s\-("„.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(Im|W|Z|Nr|Sp|I|Ze|Na|Dla|O|Oo)\b\.?/g, (m) => m.toLowerCase());
  // Placówki to kategorie, nie wartości: białe kółko z grafitową obwódką (na oddziale), skala neutralna z DESIGN.md
  // (poza oddziałem), sygnał tylko dla zamkniętych. Tło (wartości) zostaje w błękitach.
  // Placówki = błękit danych (DESIGN.md: główna seria); grupy „poza oddziałem” jaśniejsze; zamknięte = sygnał.
  // Tło (czas dojazdu) = osobna skala zieleni szarej (propozycja tokenów w mapa-oddzialow-zasady.md), żeby kropki się nie zlewały.
  const C = { on: "#2856A3", mid: "#9DB4DB", out: "#FFFFFF", mixed: "#2856A3" };
  const INK = "#1B3D78", SIGNAL = "#C65D2E";

  // ---------- Geometria: EPSG:3035 → WGS84 (odwrotność LAEA, Snyder) ----------
  const A = 6378137, E2 = 0.0066943800229, EE = Math.sqrt(E2);
  const qf = (phi) => { const s = Math.sin(phi); return (1 - E2) * (s / (1 - E2 * s * s) - 1 / (2 * EE) * Math.log((1 - EE * s) / (1 + EE * s))); };
  const PHI0 = 52 * Math.PI / 180, LAM0 = 10 * Math.PI / 180, QP = qf(Math.PI / 2), B1 = Math.asin(qf(PHI0) / QP), RQ = A * Math.sqrt(QP / 2);
  const DDf = A * Math.cos(PHI0) / (Math.sqrt(1 - E2 * Math.sin(PHI0) ** 2) * RQ * Math.cos(B1));
  function inv(E, N) {
    const x = E - 4321000, y = N - 3210000; const rho = Math.hypot(x / DDf, DDf * y); const Cc = 2 * Math.asin(rho / (2 * RQ));
    const bp = Math.asin(Math.cos(Cc) * Math.sin(B1) + DDf * y * Math.sin(Cc) * Math.cos(B1) / rho);
    const lam = LAM0 + Math.atan2(x * Math.sin(Cc), DDf * rho * Math.cos(B1) * Math.cos(Cc) - DDf * DDf * y * Math.sin(B1) * Math.sin(Cc));
    const e4 = E2 * E2, e6 = e4 * E2;
    const phi = bp + (E2 / 3 + 31 * e4 / 180 + 517 * e6 / 5040) * Math.sin(2 * bp) + (23 * e4 / 360 + 251 * e6 / 3780) * Math.sin(4 * bp) + (761 * e6 / 45360) * Math.sin(6 * bp);
    return [phi * 180 / Math.PI, lam * 180 / Math.PI];
  }
  // Rzut Web Mercator na poziomie 0 (256 px): punkty liczymy raz, przy przesunięciu mapy tylko skalujemy
  const merc = (lat, lon) => { const s = Math.sin(lat * Math.PI / 180); return [128 + lon / 360 * 256, 128 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) * 256]; };

  // ---------- Komórki ----------
  const raw = Uint8Array.from(atob(BZ.cells), (c) => c.charCodeAt(0)); const dv = new DataView(raw.buffer);
  const NC = BZ.nCells; const CG = new Uint16Array(NC), CP = new Float32Array(NC), CS = new Uint8Array(NC), CX = new Float64Array(NC * 8);
  const CE = new Float64Array(NC), CN = new Float64Array(NC);  // środek w EPSG:3035 (m), do zapasu „linia prosta”
  for (let i = 0; i < NC; i++) {
    const o = i * 11; const e = dv.getUint16(o, true), n = dv.getUint16(o + 2, true), s = dv.getUint8(o + 4);
    CG[i] = dv.getUint16(o + 5, true); CP[i] = dv.getUint32(o + 7, true); CS[i] = s;
    const E0 = e * 500 * s, N0 = n * 500 * s, w = 500 * s; CE[i] = E0 + w / 2; CN[i] = N0 + w / 2;
    [[E0, N0], [E0 + w, N0], [E0 + w, N0 + w], [E0, N0 + w]].forEach(([E, N], k) => { const [la, lo] = inv(E, N); const [mx, my] = merc(la, lo); CX[i * 8 + k * 2] = mx; CX[i * 8 + k * 2 + 1] = my; });
  }
  // Gminy i powiaty: pierścienie (delta, 1e-4°) → Mercator 0
  const dec = (r) => { const out = []; let x = r[0], y = r[1]; out.push(merc(y / 1e4, x / 1e4)); for (let k = 2; k < r.length; k += 2) { x += r[k]; y += r[k + 1]; out.push(merc(y / 1e4, x / 1e4)); } return out; };
  // Nazwa gminy z rodzajem, gdy ta sama nazwa ma gmina miejska i wiejska (np. m. Łęczyca i gm. Łęczyca)
  const GM = BZ.gminy.map(([kod, name, pw, pop, groups, geom]) => ({ kod, name, pw, pop, groups, rings: geom.map((p) => p.map(dec)) }));
  const dupl = new Map(); GM.forEach((g) => dupl.set(g.name + g.pw, (dupl.get(g.name + g.pw) ?? 0) + 1));
  GM.forEach((g) => { if (dupl.get(g.name + g.pw) > 1) g.name = `${g.kod.endsWith("1") ? "m." : "gm."} ${g.name}`; });
  const PW = BZ.powiaty.map(([kod, name, geom]) => ({ kod, name, rings: geom.map((p) => p.map(dec)), city: kod[2] === "6" }));
  const OW_NAME = { "02": "dolnośląskie", "04": "kujawsko-pomorskie", "06": "lubelskie", "08": "lubuskie", "10": "łódzkie", "12": "małopolskie", "14": "mazowieckie", "16": "opolskie", "18": "podkarpackie", "20": "podlaskie", "22": "pomorskie", "24": "śląskie", "26": "świętokrzyskie", "28": "warmińsko-mazurskie", "30": "wielkopolskie", "32": "zachodniopomorskie" };
  const pwLabel = (p) => `${p.city ? "m." : "pow."} ${p.name}`;
  const PL = BZ.places.map(([lon, lat, label, owner]) => { const m = merc(lat, lon); return { lon, lat, label, owner, m }; });
  // Położenie adresu w EPSG:3035 (zapas „linia prosta”), liczone przybliżeniem lokalnym względem komórek
  const fwd = (lon, lat) => { // przybliżenie: szukamy E,N metodą Newtona na inv()
    let E = 4321000 + (lon - 10) * 111320 * Math.cos(lat * Math.PI / 180), N = 3210000 + (lat - 52) * 111000;
    for (let it = 0; it < 4; it++) { const [la, lo] = inv(E, N); E += (lon - lo) * 111320 * Math.cos(lat * Math.PI / 180); N += (lat - la) * 111000; }
    return [E, N];
  };
  PL.forEach((p) => { [p.E, p.N] = fwd(p.lon, p.lat); });

  // ---------- Pytania ----------
  const PRESETS = M.presets; const PROV = M.providers;
  const Q = window.MAPA_PYTANIA = window.MAPA_PYTANIA || {};
  function loadPreset(pid) {
    return new Promise((res, rej) => {
      if (Q[pid]?.ready) return res(Q[pid]);
      if (Q[pid]) return res(prep(pid));
      const s = document.createElement("script"); s.src = `mapa-oddzialow-dane/${pid}.js`;
      s.onload = () => res(prep(pid)); s.onerror = () => rej(new Error(`Brak pliku mapa-oddzialow-dane/${pid}.js`)); document.head.appendChild(s);
    });
  }
  function prep(pid) {
    const q = Q[pid]; if (q.ready) return q;
    const b = Uint8Array.from(atob(q.near), (c) => c.charCodeAt(0)); q.nb = b; q.dv = new DataView(b.buffer); q.ready = true;
    if (q.nearOff) { const o = Uint8Array.from(atob(q.nearOff), (c) => c.charCodeAt(0)); q.nbOff = o; q.dvOff = new DataView(o.buffer); }
    const pr = PRESETS[pid];
    // wskaźnik pacjentów gminy: profil pytania (8 grup) / ludność Polski w grupach × struktura gminy
    const nat = new Array(8).fill(0); GM.forEach((g) => g.groups.forEach((v, k) => { nat[k] += v; }));
    const rate = pr.profile.map((v, k) => v / nat[k]);
    q.gmRate = new Float32Array(GM.length); GM.forEach((g, k) => { q.gmRate[k] = g.pop ? g.groups.reduce((s, v, j) => s + v * rate[j], 0) / g.pop : 0; });
    q.byPlace = q.places.map(() => []); q.sites.forEach((s, si) => q.byPlace[s[1]].push(si));
    return q;
  }
  const MIN_OF = () => 1;  // bez progu: każda placówka z co najmniej 1 hospitalizacją (decyzja 3.12.2026)
  const volume = (pr, r) => pr.jLabel ? r[3] + r[4] : r[5];

  // ---------- Stan ----------
  const state = { pid: "kardiologia", rel: "na", metric: "min", traffic: "free", who: "all", level: "cell", view: "time",
                  closedWard: new Set(), closedHosp: new Set(), report: false, simpop: false };
  const relOf = (pr) => pr.rel === "na" || pr.rel === "poza" || pr.rel === "all" ? pr.rel : "na";
  const siteOpen = (pid, row, st = state) => { const prov = PRESETS[pid].rows[row][0]; return !st.closedHosp.has(prov) && !st.closedWard.has(`${pid}|${prov}`); };
  const anyClosed = (st = state) => st.closedWard.size + st.closedHosp.size > 0;

  // Najbliższy otwarty adres komórek: [adres lokalny, min bez korków, min szczyt, km]; zapas: linia prosta × 1,3 przy 60 km/h
  /** Najbliższy otwarty adres dla każdej komórki: [adres, min bez korków, min szczyt, km]. Liczą się tylko placówki widoczne w pytaniu (filtr „Gdzie rozliczone”). */
  function nearest(pid, st) {
    const q = Q[pid]; const act = new Set(matches(pid, st).map((x) => x.ri));
    const open = q.places.map((_, lp) => q.byPlace[lp].some((si) => act.has(q.sites[si][0]) && siteOpen(pid, q.sites[si][0], st)));
    const pr = PRESETS[pid];
    if (!q.nbOff || st.rel === "na") return scanNear(q, q.nb, q.dv, open);
    const b = scanNear(q, q.nbOff, q.dvOff, open);
    if (st.rel === "poza") return b;
    const a = scanNear(q, q.nb, q.dv, open);  // „wszędzie”: krótszy czas z dwóch list
    for (let i = 0; i < NC; i++) if (b[i * 4 + 1] < a[i * 4 + 1]) for (let k = 0; k < 4; k++) a[i * 4 + k] = b[i * 4 + k];
    return a;
  }
  function scanNear(q, nb, dv, open) {
    const K = q.K; const res = new Float32Array(NC * 4);
    let openList = null;
    for (let i = 0; i < NC; i++) {
      let got = false;
      for (let k = 0; k < K; k++) {
        const o = (i * K + k) * 5; const lp = dv.getUint16(o, true);
        if (nb[o + 2] === 255 && nb[o + 3] === 255) continue;
        if (open[lp]) { res[i * 4] = lp; res[i * 4 + 1] = nb[o + 2]; res[i * 4 + 2] = nb[o + 3]; res[i * 4 + 3] = nb[o + 4]; got = true; break; }
      }
      if (!got) {
        openList = openList || q.places.map((g, lp) => [lp, PL[g]]).filter(([lp]) => open[lp]);
        let best = Infinity, bl = -1; for (const [lp, p] of openList) { const d = Math.hypot(p.E - CE[i], p.N - CN[i]); if (d < best) { best = d; bl = lp; } }
        const km = best / 1000 * 1.3; res[i * 4] = bl; res[i * 4 + 1] = Math.min(255, km); res[i * 4 + 2] = Math.min(255, km * 1.3); res[i * 4 + 3] = Math.min(255, km);
      }
    }
    return res;
  }
  const valOf = (nr, i, st) => st.metric === "km" ? nr[i * 4 + 3] : st.traffic === "peak" ? nr[i * 4 + 2] : nr[i * 4 + 1];
  const weightOf = (pid, i, st) => st.who === "pat" ? CP[i] * Q[pid].gmRate[CG[i]] : CP[i];
  // Tło (wartości): skala błękitów z DESIGN.md (--color-data-muted → soft → mid → data → strong). Najjaśniejszy token
  // #E4EAF4 pomijamy: na szarym podkładzie wygląda jak „biała plama”. Próg „daleko” = granica ostatniego stopnia.
  const BLUES = ["#E3ECE9", "#C7D7D2", "#A9BCB7", "#7F9893", "#4F6964"];  // skala dojazdu: zieleń szara, jasna = blisko
  const BANDS = { min: [[10, BLUES[0]], [20, BLUES[1]], [30, BLUES[2]], [45, BLUES[3]], [Infinity, BLUES[4]]],
                  km: [[10, BLUES[0]], [20, BLUES[1]], [35, BLUES[2]], [50, BLUES[3]], [Infinity, BLUES[4]]] };
  const FAR = { min: 45, km: 50 };
  const U = (st = state) => st.metric === "km" ? "km" : "min";
  const bandIdx = (v, st = state) => BANDS[st.metric].findIndex(([l]) => v <= l);
  const bandLabel = (k, st = state) => { const b = BANDS[st.metric]; const lo = k ? b[k - 1][0] : 0; return b[k][0] === Infinity ? `> ${lo} ${U(st)}` : `${lo ? lo + "–" : "≤ "}${b[k][0]} ${U(st)}`; };

  function summarize(pid, nr, st) {
    const g = GM.map(() => ({ w: 0, s: 0, far: 0, max: 0 })), p = PW.map(() => ({ w: 0, s: 0, far: 0, max: 0 }));
    const bands = BANDS[st.metric].map(() => 0); let tot = 0, sum = 0, far = 0; const hist = new Float64Array(46);
    for (let i = 0; i < NC; i++) {
      const v = valOf(nr, i, st), w = weightOf(pid, i, st); if (!w) continue; const gm = CG[i], pw = GM[gm].pw;
      for (const a of [g[gm], p[pw]]) { a.w += w; a.s += v * w; if (v > FAR[st.metric]) a.far += w; if (v > a.max) a.max = v; }
      bands[bandIdx(v, st)] += w; tot += w; sum += v * w; if (v > FAR[st.metric]) far += w;
      hist[Math.min(45, Math.max(0, Math.ceil(v / 2) - 1))] += w;
    }
    return { g, p, bands, tot, mean: sum / tot, far, hist };
  }

  const cache = {};  // wynik ostatniego render(): najbliższe adresy, sumy; czyta go warstwa siatki
  // ---------- Mapa Leaflet ----------
  const map = L.map("m-map", { zoomControl: false, preferCanvas: true, minZoom: 5, maxZoom: 16, zoomSnap: 0.25, maxBoundsViscosity: 1 }).setView([52.1, 19.3], 6);
  // Podkład: Esri World Light Gray Canvas (jasnoszary, bez klucza) + warstwa nazw nad danymi — kolory danych zostają czytelne
  const BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/";
  const ATTR = 'Podkład: Esri, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  // Kafle tylko w prostokącie Polski (poza nim nic się nie ładuje, także w trakcie oddalania); podkład przygaszony
  const basemap = (m) => { const bounds = PL_BOUNDS.pad(0.04);
    L.tileLayer(BASE + "World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: ATTR, bounds, opacity: 0.7 }).addTo(m);
    m.createPane("labels"); m.getPane("labels").style.zIndex = 450; m.getPane("labels").style.pointerEvents = "none";
    L.tileLayer(BASE + "World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "labels", bounds }).addTo(m);
    // Drogi nad tłem dojazdu (tło ich nie zasłania): przezroczyste kafle Esri World Transportation, od przybliżenia 8
    m.createPane("roads"); m.getPane("roads").style.zIndex = 360; m.getPane("roads").style.pointerEvents = "none";
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, minZoom: 8, pane: "roads", bounds, opacity: 0.55 }).addTo(m); };
  // Tylko Polska: maska (świat minus kontur PRG) nad podkładem i nazwami, kontur kraju; mapa nie wyjeżdża daleko poza kraj
  const PL_RINGS = BZ.panstwo.flatMap((p) => p.map((r) => { const out = []; let x = r[0], y = r[1]; out.push([y / 1e4, x / 1e4]); for (let k = 2; k < r.length; k += 2) { x += r[k]; y += r[k + 1]; out.push([y / 1e4, x / 1e4]); } return out; }));
  const PL_BOUNDS = L.latLngBounds(PL_RINGS.flat());
  basemap(map);
  function mask(m) {
    m.createPane("mask"); m.getPane("mask").style.zIndex = 460; m.getPane("mask").style.pointerEvents = "none";
    L.polygon([[[85, -180], [85, 180], [-85, 180], [-85, -180]], ...PL_RINGS], { pane: "mask", renderer: L.svg({ pane: "mask", padding: 2 }), fillColor: "#FFFFFF", fillOpacity: 1, color: "#253B3A", weight: 1.4, interactive: false }).addTo(m);
  }
  mask(map);
  /** Cała Polska w oknie mapy; najmniejsze przybliżenie = to dopasowanie (dalej oddalić się nie da), przesuwanie tylko wokół kraju. */
  const fitPoland = (m = map) => { m.fitBounds(PL_BOUNDS, { padding: [6, 6], animate: false }); };
  function lockPoland(m) { m.setMinZoom(0); m.setMaxBounds(null); fitPoland(m); m.setMinZoom(m.getZoom()); m.setMaxBounds(PL_BOUNDS.pad(0.06)); }
  lockPoland(map);
  // Jeden pasek przycisków: +, −, cała Polska (ta sama wielkość i styl co przyciski Leaflet)
  const HOME_SVG = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  L.Control.Zoom3 = L.Control.extend({ options: { position: "topleft" }, onAdd(m) {
    const bar = L.DomUtil.create("div", "leaflet-bar leaflet-control-zoom m-zoom");
    [["+", "Przybliż", () => m.zoomIn()], ["−", "Oddal", () => m.zoomOut()], [HOME_SVG, "Cała Polska", () => fitPoland(m)]].forEach(([html, t, fn]) => {
      const a = L.DomUtil.create("a", "", bar); a.href = "#"; a.title = t; a.setAttribute("role", "button"); a.setAttribute("aria-label", t); a.innerHTML = html;
      L.DomEvent.on(a, "click", (e) => { L.DomEvent.preventDefault(e); fn(); });
    });
    L.DomEvent.disableClickPropagation(bar); return bar; } });
  new L.Control.Zoom3().addTo(map);
  if (window.matchMedia?.("(max-width: 800px)")?.matches) document.querySelector(".m-filters").open = false;  // telefon: panel zwinięty
  map.createPane("cells"); map.getPane("cells").style.zIndex = 350; map.getPane("cells").style.pointerEvents = "none";
  const Grid = L.Layer.extend({
    onAdd(m) { this._c = L.DomUtil.create("canvas", "m-grid"); m.getPane("cells").appendChild(this._c); m.on("moveend zoomend resize", this.redraw, this); m.on("zoomstart", () => { this._c.style.opacity = 0; }); this.redraw(); },
    onRemove(m) { this._c.remove(); m.off("moveend zoomend resize", this.redraw, this); },
    redraw() {
      if (!this._map || !cache.nr) return; const m = this._map; const size = m.getSize(); const c = this._c; const dpr = window.devicePixelRatio || 1;
      c.width = size.x * dpr; c.height = size.y * dpr; c.style.width = `${size.x}px`; c.style.height = `${size.y}px`;
      const tl = m.containerPointToLayerPoint([0, 0]); L.DomUtil.setPosition(c, tl);
      const z = m.getZoom(), sc = 256 * 2 ** z / 256, po = m.getPixelOrigin().add(tl);
      const ctx = c.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size.x, size.y);
      const X = (mx) => mx * sc - po.x, Y = (my) => my * sc - po.y;
      ctx.globalAlpha = 0.75;  // tło przepuszcza drogi i zabudowę z podkładu (siatka, gminy i powiaty tak samo)
      const { nr, sum, before } = cache;
      if (state.level === "cell") {
        for (let i = 0; i < NC; i++) {
          const x0 = X(CX[i * 8]), y0 = Y(CX[i * 8 + 1]); if (x0 < -60 || y0 < -60 || x0 > size.x + 60 || y0 > size.y + 60) continue;
          ctx.fillStyle = cellColor(i, nr); ctx.beginPath(); ctx.moveTo(x0, y0);
          for (let k = 1; k < 4; k++) ctx.lineTo(X(CX[i * 8 + k * 2]), Y(CX[i * 8 + k * 2 + 1])); ctx.closePath(); ctx.fill();
        }
      } else {
        const units = state.level === "gm" ? GM : PW; const agg = state.level === "gm" ? sum.g : sum.p; 
        units.forEach((u, k) => {
          const a = agg[k]; if (!a.w) return; const mean = a.s / a.w;
          ctx.fillStyle = state.reach != null ? reachColor(mean) : BANDS[state.metric][bandIdx(mean)][1];
          ctx.beginPath(); u.rings.forEach((poly) => poly.forEach((r) => { r.forEach(([mx, my], j) => j ? ctx.lineTo(X(mx), Y(my)) : ctx.moveTo(X(mx), Y(my))); ctx.closePath(); })); ctx.fill("evenodd");
        });
      }
      ctx.globalAlpha = 1;
      // obrysy: powiaty (cienko), gminy przy dużym przybliżeniu
      ctx.lineJoin = "round";
      if (z >= 9 || state.level === "gm") { ctx.strokeStyle = "rgba(83,108,104,.35)"; ctx.lineWidth = 0.6; GM.forEach((u) => { ctx.beginPath(); u.rings.forEach((poly) => poly.forEach((r) => { r.forEach(([mx, my], j) => j ? ctx.lineTo(X(mx), Y(my)) : ctx.moveTo(X(mx), Y(my))); ctx.closePath(); })); ctx.stroke(); }); }
      ctx.strokeStyle = "rgba(37,59,58,.55)"; ctx.lineWidth = z >= 8 ? 1.2 : 0.7;
      PW.forEach((u) => { ctx.beginPath(); u.rings.forEach((poly) => poly.forEach((r) => { r.forEach(([mx, my], j) => j ? ctx.lineTo(X(mx), Y(my)) : ctx.moveTo(X(mx), Y(my))); ctx.closePath(); })); ctx.stroke(); });
      c.style.opacity = 1;
    },
  });
  const DIFF = [[0.5, "rgba(0,0,0,0)", "bez zmiany"], [5, "#F6D7C6", "+0,5–5"], [15, "#EFA27F", "+5–15"], [30, "#D9693F", "+15–30"], [Infinity, "#9E3A16", "> +30"]];
  const diffColor = (d) => DIFF.find(([l]) => d <= l)[1];
  // Zasięg z wykresu rozkładu (suwak): do progu — zieleń z REGION_PICK_COLORS (kropki placówek są błękitne), dalej — szarość
  const REACH_IN = "#1A9850", REACH_OUT = "#D5DDDB";
  const reachColor = (v) => v <= state.reach ? REACH_IN : REACH_OUT;
  function cellColor(i, nr) {
    if (state.reach != null) return reachColor(valOf(nr, i, state));
    if (state.view === "catch") return SITE_COL(nr[i * 4]);
    return BANDS[state.metric][bandIdx(valOf(nr, i, state))][1];
  }
  // „Kto dokąd”: REGION_PICK_COLORS (DESIGN.md 2.3, bez czerwieni i pomarańczu) + błękit danych i neutralny;
  // kolor obszaru dobierany tak, żeby sąsiednie obszary się różniły (kolorowanie zachłanne grafu sąsiedztwa).
  const PAL = ["#7B3FA0", "#1A9850", "#D6338A", "#B88A00", "#0097A7", "#9A5B13", "#8FA6A1"];  // bez błękitu (kropki placówek)
  let COLORS = new Map(); const SITE_COL = (lp) => COLORS.get(lp) ?? PAL[(lp * 5) % PAL.length];
  const SUB = new Map();  // komórka 500 m (E, N) → indeks komórki; komórki 1 km zajmują 4 pola
  for (let i = 0; i < NC; i++) { const s = CS[i], e0 = Math.round((CE[i] - 250 * s) / 500), n0 = Math.round((CN[i] - 250 * s) / 500); for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) SUB.set((e0 + a) * 100000 + n0 + b, i); }
  function recolor(nr) {
    const adj = new Map(), size = new Map(); const add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
    SUB.forEach((i, key) => { const a = nr[i * 4]; size.set(a, (size.get(a) ?? 0) + 1); for (const d of [100000, 1]) { const j = SUB.get(key + d); if (j === undefined) continue; const b = nr[j * 4]; if (a !== b) { add(a, b); add(b, a); } } });
    COLORS = new Map(); const used = new Map(PAL.map((c) => [c, 0]));
    [...size.keys()].sort((a, b) => size.get(b) - size.get(a)).forEach((lp) => {
      const taken = new Set([...(adj.get(lp) ?? [])].map((k) => COLORS.get(k)));
      const c = PAL.filter((x) => !taken.has(x)).sort((x, y) => used.get(x) - used.get(y))[0] ?? PAL[lp % PAL.length]; COLORS.set(lp, c); used.set(c, used.get(c) + 1);
    });
  }
  const grid = new Grid().addTo(map);
  // Rozmiar mapy zmienia się z układem strony (telefon, rozwinięty panel, raport): przelicz mapę i płótno siatki
  if (window.ResizeObserver) new ResizeObserver(() => { map.invalidateSize(); lockPoland(map); grid.redraw(); }).observe(document.getElementById("m-map"));
  // Dymek po najechaniu: komórka (siatka) albo jej gmina / powiat — czas do najbliższego adresu, adres, ludność
  const hoverTip = L.tooltip({ direction: "top", offset: [0, -6], className: "m-hover", opacity: 1 });
  let hoverT = 0;
  map.on("mousemove", (e) => {
    const now = Date.now(); if (now - hoverT < 60 || !cache.nr) return; hoverT = now;
    const [E, N] = fwd(e.latlng.lng, e.latlng.lat); const i = SUB.get(Math.floor(E / 500) * 100000 + Math.floor(N / 500));
    if (i === undefined) { map.closeTooltip(hoverTip); return; }
    const g = GM[CG[i]], p = PW[g.pw], q = Q[state.pid]; const nr = cache.nr; const lp = nr[i * 4];
    const where = lp >= 0 ? PL[q.places[lp]].label : "—"; const mean = (a) => a.w ? a.s / a.w : 0;
    let h = `<b>${g.name}</b> · ${pwLabel(p)}<br>`;
    if (state.level === "cell") h += `Komórka ${CS[i] === 1 ? "500 m" : "1 km"}: ok. ${int(CP[i])} mieszk.<br>Do najbliższej: <b>${num(nr[i * 4 + 1], 0)} min</b> (szczyt ${num(nr[i * 4 + 2], 0)}) · ${num(nr[i * 4 + 3], 0)} km<br><span class="sub">${where}</span>`;
    else { const a = state.level === "gm" ? cache.sum.g[CG[i]] : cache.sum.p[g.pw];
      h += `${state.level === "gm" ? "Gmina" : "Powiat"}: średnio <b>${num(mean(a), 1)} ${U()}</b>, najdalej ${num(a.max, 0)} ${U()}<br>&gt; ${FAR[state.metric]} ${U()}: ${pct(a.w ? a.far / a.w * 100 : 0)} ${state.who === "pat" ? "pacjentów" : "mieszkańców"}`; }
    if (cache.before) { const d = valOf(nr, i, state) - valOf(cache.before, i, state); if (d > 0.4) h += `<br><b style="color:#C65D2E">+${num(d, 0)} ${U()} po zamknięciu</b>`; }
    hoverTip.setLatLng(e.latlng).setContent(h); if (!map.hasLayer(hoverTip)) hoverTip.addTo(map);
  });
  map.on("mouseout", () => map.closeTooltip(hoverTip));
  const dots = L.layerGroup().addTo(map);
  const renderer = L.canvas({ padding: 0.3 });

  // ---------- Panel ----------
  // Nazwa oddziału w tekstach (raport, symulacja): z wariantem, np. „chirurgia urazowo-ortopedyczna dla dzieci”
  const wardTxt = (pr) => `${pr.wardLabel}${pr.variant ? ` ${pr.variant.replace(/\s*\(.*\)$/, "")}` : ""}`.toLowerCase();
  const WARDS = [...new Set(Object.values(PRESETS).map((p) => p.wardLabel))];
  // Drugie pole: cały oddział, potem warianty oddziału (`variant`, np. dla dorosłych / dla dzieci), na końcu świadczenia JGP
  const optsFor = (ward) => Object.entries(PRESETS).filter(([, p]) => p.wardLabel === ward).sort((a, b) => (a[1].jLabel ? 2 : a[1].variant ? 1 : 0) - (b[1].jLabel ? 2 : b[1].variant ? 1 : 0));
  function fillSelects() {
    const pr = PRESETS[state.pid];
    $("m-ward").innerHTML = WARDS.map((w) => `<option${w === pr.wardLabel ? " selected" : ""}>${w}</option>`).join("");
    $("m-jgp").innerHTML = optsFor(pr.wardLabel).map(([k, p]) => `<option value="${k}"${k === state.pid ? " selected" : ""}>${p.jLabel ?? p.variant ?? "Wszystkie (cały oddział)"}</option>`).join("");
  }
  $("m-ward").addEventListener("change", (e) => { setPreset(optsFor(e.target.value)[0][0]); });
  $("m-jgp").addEventListener("change", (e) => { setPreset(e.target.value); });
  const seg = (id, key, after) => $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || b.disabled) return; state[key] = b.dataset.v; after?.(); render(); });
  seg("m-rel", "rel"); seg("m-metric", "metric", () => { if (state.metric === "km") state.traffic = "free"; }); seg("m-traffic", "traffic"); seg("m-level", "level"); seg("m-view", "view");
  async function setPreset(pid) {
    state.pid = pid; state.rel = relOf(PRESETS[pid]); fillSelects(); $("m-status").textContent = "Wczytywanie danych pytania…";
    await loadPreset(pid); $("m-status").textContent = ""; render();
  }

  // ---------- Placówki (kropki) ----------
  function evaluate(pr, r, st = state) {
    const [, , , on, off, oAll] = r;
    if (!pr.jLabel) {
      // pytanie o oddział: „na oddziale” = szpitale z oddziałem (wszystkie hospitalizacje oddziału); „poza” = szpitale bez oddziału,
      // które rozliczają typowe świadczenia oddziału (np. neurochirurgię na ortopedii); „wszędzie” = jedne i drugie
      // wariant dla dzieci (`kidsWard`): oddział dla dzieci (r[8] = 2) ciemny, oddział dla dorosłych, który leczy też dzieci, jasny
      const on = pr.kidsWard && r[8] !== 2 ? "mid" : "on";
      if (!pr.tJ || st.rel === "na") return { value: oAll, group: on };
      if (st.rel === "poza") return { value: oAll > 0 ? 0 : off, group: "out" };
      return oAll > 0 ? { value: oAll, group: on } : { value: off, group: "out" };
    }
    const value = st.rel === "na" ? on : st.rel === "poza" ? off : on + off; let group = "on";
    if (st.rel === "poza" || (st.rel === "all" && on === 0)) group = oAll > 0 ? "mid" : "out";
    if (st.rel === "all" && on > 0 && off > 0) group = "mixed";
    return { value, group };
  }
  function matches(pid, st = state) {
    const pr = PRESETS[pid]; const q = Q[pid]; const min = MIN_OF(pr);
    const byRow = new Map(); q.sites.forEach((s, si) => { if (!byRow.has(s[0])) byRow.set(s[0], []); byRow.get(s[0]).push(si); });
    return pr.rows.map((r, ri) => ({ ri, r, prov: PROV[r[0]], ...evaluate(pr, r, st), sites: byRow.get(ri) ?? [] })).filter((x) => x.value >= min).sort((a, b) => b.value - a.value);
  }
  /** Promień kropki: pierwiastek z udziału wolumenu, rośnie z przybliżeniem (cała Polska: małe kropki). */
  const dotR = (share) => (2.5 + 9 * Math.sqrt(share)) * Math.max(0.6, Math.min(1.5, 0.6 + 0.15 * (map.getZoom() - 6)));
  map.on("zoomend", () => { if (cache.list) renderDots(cache.list); });
  function renderDots(list) {
    cache.list = list;
    dots.clearLayers(); const pr = PRESETS[state.pid]; const q = Q[state.pid]; const mx = Math.max(1, ...list.map((x) => x.value));
    for (const x of list) {
      const open = siteOpen(state.pid, x.ri);
      for (const si of x.sites) {
        const s = q.sites[si]; const pl = PL[q.places[s[1]]]; const r = dotR(x.value * s[2] / mx);
        const est = x.r[8] === 1;
        const mk = L.circleMarker([pl.lat, pl.lon], { renderer, radius: r, color: open ? (x.group === "on" || x.group === "mixed" ? "#FFFFFF" : C.on) : "#FFFFFF", weight: open ? 1.5 : 2, dashArray: est && open ? "3 2" : null, fillColor: open ? C[x.group] : SIGNAL, fillOpacity: 0.95 });
        mk.bindTooltip(`<b>${titleCase(x.prov[0]).slice(0, 70)}</b><br>${pl.label}<br>${int(x.value * s[2])} ${est ? "porodów (szacunek: szpital w programie KOC — porody rozliczane poza JGP, brak ich w danych o hospitalizacjach; liczba z łóżek położniczych)" : "hospitalizacji"}${s[3] ? ` · <i>${s[3] === 1 ? "adres szpitala" : "punkt miasta"}</i>` : ""}${open ? "" : "<br><b style='color:#C65D2E'>zamknięte w symulacji</b>"}`, { direction: "top", sticky: false });
        mk.on("click", () => openPopup(x, si, mk)); dots.addLayer(mk);
      }
    }
  }
  function openPopup(x, si, mk) {
    const pr = PRESETS[state.pid]; const q = Q[state.pid]; const s = q.sites[si]; const pl = PL[q.places[s[1]]];
    const wardKey = `${state.pid}|${x.r[0]}`; const wardClosed = state.closedWard.has(wardKey), hospClosed = state.closedHosp.has(x.r[0]);
    const wards = x.r[6].map(([w, h]) => `${(M.wardNames[w] ?? w)} ${int(h)}`).join(" · ");
    const others = q.byPlace[s[1]].map((sj) => q.sites[sj][0]).filter((ri) => ri !== x.ri).map((ri) => titleCase(PROV[pr.rows[ri][0]][0]));
    const otherHtml = others.length ? `<span class="m-pop-note">Pod tym adresem jest też ${wardTxt(pr)} innego podmiotu: ${[...new Set(others)].join("; ")}. Po zamknięciu jednego z nich dojazd się nie zmienia.</span>` : "";
    const html = `<div class="m-pop"><b>${titleCase(x.prov[0])}</b><span>${pl.label} · ${OW_NAME[String(x.prov[2]).padStart(2, "0")] ?? ""}</span>
      <span>${int(x.value)} hospitalizacji${pr.kidsWard ? " dzieci (0–17 lat)" : ""}${pr.jLabel ? ` (${{ na: "na oddziale", poza: "poza oddziałem", all: "wszędzie" }[state.rel]})` : !x.r[5] ? ` typowych świadczeń oddziału (${pr.wardLabel.toLowerCase()}), szpital bez tego oddziału` : ""}${wards ? ` · ${wards}` : ""}</span>
      ${otherHtml}<div class="m-pop-btns">
        <button type="button" data-a="ward">${wardClosed ? "Przywróć" : "Zamknij"} ${pr.jLabel || !x.r[5] ? "świadczenia" : "oddział"}</button>
        <button type="button" data-a="hosp" class="warn">${hospClosed ? "Przywróć szpital" : "Zamknij cały szpital"}</button></div>
      <small>„Cały szpital” działa we wszystkich pytaniach.</small></div>`;
    const pop = L.popup({ maxWidth: 300 }).setLatLng([pl.lat, pl.lon]).setContent(html).openOn(map);
    pop.getElement().addEventListener("click", (e) => {
      const a = e.target.closest("button")?.dataset.a; if (!a) return;
      const closing = a === "ward" ? !wardClosed : !hospClosed;
      if (a === "ward") { wardClosed ? state.closedWard.delete(wardKey) : state.closedWard.add(wardKey); lastChange = closing ? () => state.closedWard.delete(wardKey) : null; }
      else { hospClosed ? state.closedHosp.delete(x.r[0]) : state.closedHosp.add(x.r[0]); lastChange = closing ? () => state.closedHosp.delete(x.r[0]) : null; }
      state.simpop = closing;  // zamknięcie → okno podsumowania nad mapą; przywrócenie → bez okna
      map.closePopup(); render();
    });
  }

  // ---------- Wyszukiwarka placówek ----------
  // Szuka wśród placówek wybranego pytania (każdy adres osobno): nazwa podmiotu, miasto siedziby, adres oddziału.
  // Wszystkie słowa zapytania muszą wystąpić (bez polskich znaków i wielkości liter). Placówka spoza pytania: podpowiedź,
  // w których oddziałach ją mamy (klik przełącza oddział).
  const fold = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const mark = (text, words) => { let h = esc(text); const f = fold(text);
    const spans = []; words.forEach((w) => { const k = f.indexOf(w); if (k >= 0) spans.push([k, k + w.length]); });
    if (!spans.length) return h; spans.sort((a, b) => b[0] - a[0]); let t = text; spans.forEach(([a, b]) => { t = `${t.slice(0, a)}\u0001${t.slice(a, b)}\u0002${t.slice(b)}`; });
    return esc(t).replace(/\u0001/g, "<mark>").replace(/\u0002/g, "</mark>"); };
  let qHits = [], qAct = -1;
  function search(text) {
    const words = fold(text).split(/[\s,.]+/).filter((w) => w.length >= 2); const box = $("m-qlist"); const inp = $("m-q");
    if (!words.length) { box.hidden = true; inp.setAttribute("aria-expanded", "false"); return; }
    const q = Q[state.pid]; const pr = PRESETS[state.pid]; const ok = (hay) => words.every((w) => hay.includes(w));
    qHits = [];
    for (const x of matches(state.pid)) for (const si of x.sites) {
      const pl = PL[q.places[q.sites[si][1]]]; const name = titleCase(x.prov[0]);
      if (ok(fold(`${name} ${x.prov[1]} ${pl.label}`))) qHits.push({ x, si, name, sub: `${pl.label} · ${int(x.value * q.sites[si][2])} ${pid2unit(state.pid)}`, open: siteOpen(state.pid, x.ri) });
    }
    qHits.sort((a, b) => b.x.value - a.x.value); qHits = qHits.slice(0, 8);
    // poza pytaniem: ten sam podmiot w innych oddziałach
    const inQ = new Set(pr.rows.map((r) => r[0])); const elsewhere = new Map();
    if (qHits.length < 8) Object.entries(PRESETS).forEach(([pid, p]) => { if (p.jLabel) return; p.rows.forEach((r) => {
      if (inQ.has(r[0])) return; const pv = PROV[r[0]]; if (!ok(fold(`${pv[0]} ${pv[1]}`))) return;
      const e = elsewhere.get(r[0]) ?? { pv, wards: [] }; e.wards.push([pid, wardTxt(p)]); elsewhere.set(r[0], e); }); });
    const other = [...elsewhere.values()].slice(0, 8 - qHits.length);
    qAct = qHits.length ? 0 : -1;
    box.innerHTML = (qHits.length ? qHits.map((h, k) => `<button type="button" role="option" data-q="${k}" class="${k === qAct ? "act" : ""}${h.open ? "" : " off"}"><b>${mark(h.name, words)}</b><small>${mark(h.sub, words)}${h.open ? "" : " · zamknięte w symulacji"}</small></button>`).join("")
      : `<p>Brak placówki z oddziałem „${wardTxt(pr)}”${pr.jLabel ? ` (${pr.jLabel})` : ""} dla „${esc(text)}”.</p>`) +
      other.map((e) => `<button type="button" role="option" data-qp="${e.wards[0][0]}" data-qn="${esc(fold(e.pv[0]).slice(0, 40))}"><b>${mark(titleCase(e.pv[0]), words)}</b><small>Nie ma tego oddziału. Ma: ${e.wards.map((w) => w[1]).join(", ")} → przełącz</small></button>`).join("");
    box.hidden = false; inp.setAttribute("aria-expanded", "true");
  }
  const pid2unit = (pid) => pid === "porody" ? "porodów" : "hospitalizacji";
  function pick(h) {
    $("m-qlist").hidden = true; $("m-q").value = h.name; $("m-q").setAttribute("aria-expanded", "false");
    const q = Q[state.pid]; const pl = PL[q.places[q.sites[h.si][1]]];
    map.setView([pl.lat, pl.lon], Math.max(map.getZoom(), 11)); setTimeout(() => openPopup(h.x, h.si), 300);
  }
  $("m-q").addEventListener("input", (e) => search(e.target.value));
  $("m-q").addEventListener("focus", (e) => { if (e.target.value) search(e.target.value); });
  $("m-q").addEventListener("keydown", (e) => {
    const n = qHits.length; if (!n || $("m-qlist").hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); qAct = (qAct + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      $("m-qlist").querySelectorAll("[data-q]").forEach((b, k) => b.classList.toggle("act", k === qAct)); }
    else if (e.key === "Enter" && qAct >= 0) { e.preventDefault(); pick(qHits[qAct]); }
    else if (e.key === "Escape") $("m-qlist").hidden = true;
  });
  $("m-qlist").addEventListener("mousedown", (e) => e.preventDefault());  // klik nie zabiera fokusu przed wyborem
  $("m-qlist").addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.q !== undefined) { pick(qHits[Number(b.dataset.q)]); return; }
    if (b.dataset.qp) { const t = $("m-q").value; await setPreset(b.dataset.qp); search(t); if (qHits.length === 1) pick(qHits[0]); }
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".m-search")) $("m-qlist").hidden = true; });

  /** „Więcej ustawień”: licznik ustawień innych niż domyślne (widać, że coś zmieniono, gdy sekcja jest zwinięta). */
  function advCount() {
    const pr = PRESETS[state.pid]; const n = [state.metric !== "min", state.level !== "cell", state.view !== "time"].filter(Boolean).length;
    $("m-adv-n").textContent = n ? `${n} zmienione` : "";
  }
  // Telefon: panel filtrów i boksy pod mapą zwinięte (otwiera je czytelnik)
  if (window.matchMedia?.("(max-width: 800px)")?.matches) document.querySelectorAll(".m-box").forEach((d) => { d.open = false; });

  // ---------- Render ----------
  function render() {
    const pid = state.pid, pr = PRESETS[pid], q = Q[pid]; if (!q?.ready) return;
    const nr = nearest(pid, state); const sum = summarize(pid, nr, state);
    const before = anyClosed() ? nearest(pid, { ...state, closedWard: new Set(), closedHosp: new Set() }) : null;
    const sumB = before ? summarize(pid, before, state) : null;
    Object.assign(cache, { nr, sum, before, sumB }); if (state.view === "catch") recolor(nr);
    const list = matches(pid);
    // przyciski
    const on = (id, v) => document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle("on", b.dataset.v === v));
    on("m-rel", state.rel); on("m-metric", state.metric); on("m-traffic", state.traffic); on("m-level", state.level); on("m-view", state.view);
    $("m-rel-f").hidden = !(pr.jLabel || pr.tJ);
    $("m-rel-tip").innerHTML = pr.tJ && !pr.jLabel ? tip("Typowe świadczenia oddziału", [
      `Grupy JGP, które w kraju w co najmniej 60% rozliczono na oddziale (${wardTxt(pr)}): ${pr.tJ.length} grup, np. ${pr.tJ.slice(0, 6).join(", ")}.`,
      ["Na oddziale", "= szpitale z tym oddziałem (wszystkie jego hospitalizacje)."],
      ["Poza", "= szpitale bez tego oddziału, które rozliczyły te grupy na innym oddziale (np. neurochirurgia na ortopedii)."],
      ["Wszędzie", "= jedne i drugie; czas dojazdu do najbliższej z nich."],
    ]) : pr.jLabel ? tip("Gdzie rozliczone", [["Na oddziale", `= świadczenia rozliczone na oddziale (${pr.wardLabel.toLowerCase()}).`], ["Poza", "= na innym oddziale tego szpitala."], ["Wszędzie", "= bez względu na oddział."]]) : "";
    document.querySelectorAll("#m-traffic button").forEach((b) => { b.disabled = state.metric === "km"; });
    // nagłówek i KPI
    const total = list.reduce((s, x) => s + x.value, 0); const allJ = pr.rows.reduce((s, r) => s + r[3] + r[4], 0), offJ = pr.rows.reduce((s, r) => s + r[4], 0);
    const whoCap = state.who === "pat" ? "Pacjenci" : "Mieszkańcy";
    const kp = [["Placówki", int(list.length), "z hospitalizacjami w 2025"], ["Hospitalizacje", int(total), "2025, po filtrach"],
      pr.jLabel ? ["Poza oddziałem", pct(offJ / allJ * 100), `wszystkich: ${int(allJ)}`] : ["Średnio", `${num(sum.mean)} ${U()}`, `${state.who === "pat" ? "pacjent" : "mieszkaniec"} do najbliższej${state.traffic === "peak" && state.metric === "min" ? ", szczyt" : ""}`],
      [`${whoCap} > ${FAR[state.metric]} ${U()}`, pct(sum.far / sum.tot * 100), state.who === "pat" ? `ok. ${int(sum.far)} pacjentów rocznie` : `ok. ${num(sum.far / 1e6, 1)} mln osób`]];
    $("m-kpis").innerHTML = kp.map(([a, b, c]) => `<div class="m-kpi"><small>${a}</small><b>${b}</b><span>${c}</span></div>`).join("");
    renderDots(list); grid.redraw();
    legend(); ranking(sum); hist(sum); simCtl(); simPop(); advCount(); url();
    if (state.report) report();
  }
  /** Legenda obok mapy (szeroki ekran) albo pod nią (telefon): dwie grupy — placówki i tło. */
  function legend() {
    const lg = $("m-legend");
    const dotsL = PRESETS[state.pid].jLabel ? [[C.on, "na oddziale (także częściowo)"], [C.mid, "poza oddziałem, placówka ma oddział"], [C.out, "placówka bez oddziału"]] : [...(PRESETS[state.pid].kidsWard ? [[C.on, "oddział dla dzieci"], [C.mid, "oddział dla dorosłych, leczy też dzieci"]] : [[C.on, "placówka z oddziałem"]]), ...(PRESETS[state.pid].tJ && state.rel !== "na" ? [[C.out, "bez oddziału, rozlicza typowe świadczenia"]] : [])].filter((d) => state.rel !== "poza" || !PRESETS[state.pid].tJ || d[0] === C.out);
    const dots = dotsL.map(([c, l]) => `<span><i class="dot" style="background:${c};border:1.5px solid ${c === "#2856A3" ? "#fff" : "#2856A3"};box-shadow:0 0 0 1px #2856A3"></i>${l}</span>`).join("") +
      (state.pid === "porody" ? `<span><i class="dot" style="background:#2856A3;border:1.5px dashed #fff;box-shadow:0 0 0 1px #2856A3"></i>porody szacowane (program KOC)</span>` : "") +
      `<span><i class="dot" style="background:${SIGNAL};border:1.5px solid #fff;box-shadow:0 0 0 1px ${SIGNAL}"></i>zamknięte w symulacji</span>` +
      `<span class="lg-note">Wielkość kropki = hospitalizacje 2025</span>`;
    let bg;
    if (state.reach != null) bg = `<b class="lg-h">Zasięg z wykresu</b><span><i style="background:${REACH_IN}"></i>do ${state.reach} ${U()}</span><span><i style="background:${REACH_OUT}"></i>dalej</span><button type="button" class="m-link" data-reach-clear>× wróć do skali</button>`;
    else if (state.view === "catch") bg = `<b class="lg-h">Kto dokąd ${tip("Jak czytać tło mapy", ["Kolor komórki = najbliższy otwarty adres oddziału. Granica kolorów = granica obszaru, z którego pacjenci mają najbliżej do danej placówki."])}</b><span class="lg-note">Kolor = najbliższy adres oddziału</span>`;
    else bg = `<b class="lg-h">${state.metric === "km" ? "Km drogą" : state.traffic === "peak" ? "Dojazd w szczycie" : "Dojazd bez korków"} ${tip("Jak czytać tło mapy", [
        ["Kolor", `= ${state.metric === "km" ? "km drogą" : state.traffic === "peak" ? "czas dojazdu samochodem w szczycie (szacunek, sekcja 5)" : "czas dojazdu samochodem bez korków"} do najbliższego adresu z tym oddziałem (OSRM, mapa OpenStreetMap).`],
        ["Jednostka:", state.level === "cell" ? "komórka 500 m w miastach, 1 km poza nimi." : `${state.level === "gm" ? "gmina" : "powiat"} — średnia ważona ${state.who === "pat" ? "oczekiwanymi pacjentami" : "ludnością"}.`],
        ["Kropka", "= adres oddziału z RPWDL; wielkość = hospitalizacje 2025."],
      ])}</b>` + BANDS[state.metric].map(([, c], k) => `<span><i style="background:${c}"></i>${bandLabel(k)}</span>`).join("");
    const h = `<div class="lg-g"><b class="lg-h">Placówki</b>${dots}</div><div class="lg-g">${bg}</div>`;
    lg.innerHTML = h;
  }
  function listHtml(list) {
    const mx = Math.max(1, ...list.map((x) => x.value));
    $("m-list").innerHTML = `<h4>Cała Polska · ${int(list.length)} placówek</h4>` + list.slice(0, 12).map((x) => {
      const q = Q[state.pid]; const pl = x.sites.length ? PL[q.places[q.sites[x.sites[0]][1]]] : null; const open = siteOpen(state.pid, x.ri);
      return `<button type="button" class="m-row${open ? "" : " off"}" data-ri="${x.ri}"><span><b>${titleCase(x.prov[0]).slice(0, 48)}</b><small>${pl ? pl.label : titleCase(x.prov[1])}</small></span><span class="n">${int(x.value)}</span><i style="width:${x.value / mx * 100}%;background:${C[x.group]}"></i></button>`;
    }).join("");
  }
  $("m-list")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ri]"); if (!b) return; const ri = Number(b.dataset.ri); const x = matches(state.pid).find((y) => y.ri === ri); if (!x?.sites.length) return;
    const q = Q[state.pid]; const pl = PL[q.places[q.sites[x.sites[0]][1]]]; map.setView([pl.lat, pl.lon], 12); setTimeout(() => openPopup(x, x.sites[0]), 350);
  });
  function ranking(sum) {
    const units = state.level === "gm" ? GM.map((g, k) => ({ name: g.name, sub: pwLabel(PW[g.pw]), a: sum.g[k], pop: g.pop })) : PW.map((p, k) => ({ name: pwLabel(p), sub: OW_NAME[p.kod.slice(0, 2)], a: sum.p[k], pop: 0 }));
    const rows = units.filter((u) => u.a.w > 0).map((u) => ({ ...u, mean: u.a.s / u.a.w, max: u.a.max, far: u.a.far / u.a.w })).sort((a, b) => b.mean - a.mean).slice(0, 10);
    const mx = Math.max(1, ...rows.map((r) => r.max));
    $("m-far-h").textContent = `Gdzie najdalej: ${state.level === "gm" ? "gminy" : "powiaty"} z najdłuższym średnim ${state.metric === "km" ? "dystansem" : "dojazdem"}${state.traffic === "peak" && state.metric === "min" ? " w szczycie" : ""}`;
    $("m-far-tip").innerHTML = tip("Jak czytać ranking", [
      ["Średnio", `= przeciętny ${state.who === "pat" ? "pacjent (średnia ważona oczekiwanymi pacjentami)" : "mieszkaniec (średnia ważona ludnością)"}; pasek pełny.`],
      ["Najdalej", "= najdalsza komórka w jednostce; pasek pusty."],
      [`> ${FAR[state.metric]} ${U()}`, `= odsetek ${state.who === "pat" ? "pacjentów" : "mieszkańców"} jednostki z dłuższym dojazdem.`],
      "Najbliższa placówka może być w innym województwie: ranking nie patrzy na granice.",
    ]);
    $("m-rtab").innerHTML = `<span class="h">${state.level === "gm" ? "Gmina" : "Powiat"}</span><span class="h n">&gt; ${FAR[state.metric]} ${U()}</span><span class="h">średnio ▮ · najdalej ▯</span><span class="h n">${U()}</span>` +
      rows.map((r) => `<span>${r.name} <small>${r.sub ?? ""}</small></span><span class="n">${pct(r.far * 100)}</span><span class="bars"><i style="width:${r.mean / mx * 100}%"></i><i class="mx" style="width:${r.max / mx * 100}%"></i></span><span class="n">${num(r.mean, 0)} · ${num(r.max, 0)}</span>`).join("");
  }
  // ---------- Objaśnienie „?” (makieta InfoTip, DESIGN.md 6.3) ----------
  /** Ikona „?” tuż za tytułem; treść w akapitach: tekst albo [pogrubione, reszta]. Obsługa: delegowane zdarzenia niżej. */
  const tip = (label, lines) => `<span class="m-tipw"><button type="button" class="m-info" aria-label="${label}" aria-expanded="false">?</button><span class="m-itip" role="tooltip" hidden><span class="m-tiph"><b>${label}</b><button type="button" class="m-tipx" data-tipx>Zamknij</button></span>${lines.map((l) => `<span class="m-tipp">${Array.isArray(l) ? `<b>${l[0]}</b> ${l[1]}` : l}</span>`).join("")}</span></span>`;
  let tipOpen = null, tipPinned = false, tipTimer = 0, tipSkipFocus = false;
  const PHONE_TIP = "(max-width: 639px)";
  function showTip(btn, pin) {
    if (tipOpen && tipOpen !== btn) hideTip();
    const t = btn.nextElementSibling; t.hidden = false; btn.setAttribute("aria-expanded", "true"); tipOpen = btn; tipPinned = pin;
    const phone = window.matchMedia?.(PHONE_TIP)?.matches; t.classList.toggle("sheet", !!phone); document.body.classList.toggle("m-tipdim", !!phone);
    if (phone) { t.style.left = t.style.top = ""; return; }
    // pod ikoną od jej lewej krawędzi; bez miejsca — nad; 8 px od krawędzi okna; strzałka wskazuje ikonę
    const r = btn.getBoundingClientRect(), w = Math.min(460, window.innerWidth - 32); t.style.width = `${w}px`;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)); const h = t.offsetHeight;
    const below = r.bottom + 8 + h <= window.innerHeight - 8; t.classList.toggle("up", !below);
    t.style.left = `${left}px`; t.style.top = `${below ? r.bottom + 8 : r.top - 8 - h}px`; t.style.setProperty("--ax", `${r.left + r.width / 2 - left}px`);
  }
  function hideTip(focus) {
    if (!tipOpen) return; const btn = tipOpen; btn.nextElementSibling.hidden = true; btn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("m-tipdim"); tipOpen = null; tipPinned = false; if (focus) { tipSkipFocus = true; btn.focus(); tipSkipFocus = false; }
  }
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".m-info");
    if (btn) { e.preventDefault(); e.stopPropagation(); if (tipOpen === btn && tipPinned) hideTip(); else showTip(btn, true); return; }  // w <summary> nie zwija boksu
    if (e.target.closest("[data-tipx]")) { e.preventDefault(); hideTip(true); return; }
    if (tipOpen && !e.target.closest(".m-itip")) hideTip();
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && tipOpen) hideTip(true); });
  document.addEventListener("mouseover", (e) => {
    if (window.matchMedia?.(PHONE_TIP)?.matches) return; const btn = e.target.closest(".m-info"); const inTip = e.target.closest(".m-itip");
    clearTimeout(tipTimer);
    if (btn && tipOpen !== btn) tipTimer = setTimeout(() => showTip(btn, false), 150);
    else if (!btn && !inTip && tipOpen && !tipPinned) tipTimer = setTimeout(() => hideTip(), 200);
  });
  document.addEventListener("focusin", (e) => { if (tipSkipFocus) return; const btn = e.target.closest?.(".m-info"); if (btn && tipOpen !== btn) showTip(btn, false); });
  window.addEventListener("scroll", () => { if (tipOpen && !tipPinned) hideTip(); }, { passive: true });

  // ---------- Rozkład skumulowany ----------
  const HN = 45;  // przedziały co 2 min (km), ostatni = ponad 90
  /**
   * Rozkład skumulowany: odsetek osób, które mają do najbliższej placówki najwyżej x min (km).
   * series: [{ h: wagi w przedziałach co 2, color, dash, label }]; ostatnia seria = główna (kropki na progach skali tła).
   */
  function cumSvg(series, st = state, opt = {}) {
    const Wd = 640, H = 190, Lm = 40, R = 12, T = 10, B = 34, F = FAR[st.metric], u = U(st);
    const xs = (v) => Lm + Math.min(v, HN * 2) / (HN * 2) * (Wd - Lm - R), ys = (p) => T + (H - T - B) * (1 - p / 100);
    const cums = series.map((se) => { const tot = se.h.reduce((a, v) => a + v, 0) || 1; let c = 0; return [0, ...Array.from({ length: HN }, (_, k) => (c += se.h[k]) / tot * 100)]; });
    let s = "";
    for (const p of [0, 25, 50, 75, 100]) s += `<line x1="${Lm}" x2="${Wd - R}" y1="${ys(p)}" y2="${ys(p)}" stroke="#E6EFEC"/><text x="${Lm - 4}" y="${ys(p) + 4}" text-anchor="end" font-size="10" fill="#6C827E">${p}%</text>`;
    // pasek skali tła pod osią: te same progi i kolory co legenda mapy
    let lo = 0; BANDS[st.metric].forEach(([l, c]) => { const hi = Math.min(l, HN * 2); s += `<rect x="${xs(lo)}" y="${H - B + 3}" width="${xs(hi) - xs(lo)}" height="5" fill="${c}"/>`; lo = hi; });
    for (let v = 0; v <= HN * 2; v += 10) s += `<text x="${xs(v)}" y="${H - B + 20}" text-anchor="middle" font-size="10" fill="#6C827E">${v === HN * 2 ? `${v}+` : v}</text>`;
    s += `<text x="${Wd - R}" y="${H - 2}" text-anchor="end" font-size="10" fill="#6C827E">${u} do najbliższej placówki</text>`;
    s += `<line x1="${xs(F)}" x2="${xs(F)}" y1="${T}" y2="${H - B}" stroke="#6C827E" stroke-dasharray="3 3"/><text x="${xs(F) + 4}" y="${ys(4)}" font-size="10" fill="#6C827E">${F} ${u}</text>`;
    series.forEach((se, j) => {
      const pts = cums[j].map((p, k) => `${xs(k * 2).toFixed(1)},${ys(p).toFixed(1)}`).join(" ");
      if (j === series.length - 1) s += `<polygon points="${xs(0)},${ys(0)} ${pts} ${xs(HN * 2)},${ys(0)}" fill="${se.color}" opacity="0.08"/>`;
      s += `<polyline points="${pts}" fill="none" stroke="${se.color}" stroke-width="${j === series.length - 1 ? 2.2 : 1.6}"${se.dash ? ` stroke-dasharray="${se.dash}"` : ""} stroke-linejoin="round"/>`;
    });
    // kropki z wartością na progach (główna seria); etykieta nad linią, przy 100% — pod
    const main = cums[cums.length - 1];
    MARKS[st.metric].forEach((m) => { const p = cumAt(main, m); s += `<circle cx="${xs(m)}" cy="${ys(p)}" r="3.2" fill="#fff" stroke="${series[series.length - 1].color}" stroke-width="1.8"/><text x="${xs(m) - 5}" y="${ys(p) + (p > 92 ? 15 : -7)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#253B3A">${num(p, 0)}%</text>`; });
    // próg zasięgu (suwak): pionowa linia, uchwyt, wartość; mapa maluje obszar do progu
    if (opt.reach != null) {
      const xr = xs(opt.reach), p = cumAt(main, opt.reach), lab = `do ${opt.reach} ${u}: ${pct(p)}`; const lw = lab.length * 6.1 + 12;
      const lx = xr + lw + 8 > Wd - R ? xr - lw - 6 : xr + 6;
      s += `<line x1="${xr}" x2="${xr}" y1="${T}" y2="${H - B}" stroke="#1B3D78" stroke-width="1.6"/><circle cx="${xr}" cy="${ys(p)}" r="4.5" fill="#1B3D78"/>` +
        `<rect x="${lx}" y="${T}" width="${lw}" height="18" rx="4" fill="#1B3D78"/><text x="${lx + 6}" y="${T + 13}" font-size="11" font-weight="600" fill="#fff">${lab}</text>` +
        `<rect x="${xr - 7}" y="${H - B - 16}" width="14" height="16" rx="3" fill="#fff" stroke="#1B3D78" stroke-width="1.4"/><path d="M${xr - 2} ${H - B - 12}v8M${xr + 2} ${H - B - 12}v8" stroke="#1B3D78" stroke-width="1.2"/>`;
    }
    // dymek: niewidoczne paski co 2 min
    for (let k = 1; k <= HN; k++) s += `<rect x="${xs(k * 2 - 2)}" y="${T}" width="${xs(2) - xs(0)}" height="${H - T - B}" fill="transparent"><title>≤ ${k * 2} ${u}: ${series.map((se, j) => `${se.label} ${pct(cums[j][k])}`).join(" · ")}</title></rect>`;
    if (opt.interactive) s += `<rect class="m-cumhit" x="${Lm}" y="${T}" width="${Wd - Lm - R}" height="${H - T - B + 20}" fill="transparent" data-lm="${Lm}" data-pw="${Wd - Lm - R}" data-w="${Wd}"/>`;
    return { svg: `<svg viewBox="0 0 ${Wd} ${H}" style="width:100%;height:auto;touch-action:pan-y" ${opt.interactive ? `tabindex="0" class="m-cum" aria-valuemin="0" aria-valuemax="${HN * 2}" ${opt.reach != null ? `aria-valuenow="${opt.reach}"` : ""} role="slider" aria-label="Próg dojazdu: pokaż na mapie obszar do wybranego czasu"` : 'role="img"'} aria-label="Rozkład skumulowany: ${MARKS[st.metric].map((m) => `do ${m} ${u} ${pct(cumAt(main, m))}`).join(", ")}">${s}</svg>`, cums };
  }
  const MARKS = { min: [10, 20, 30, 45], km: [10, 20, 35, 50] };
  /** Wartość skumulowana dla progu v (przedziały co 2: próg nieparzysty liniowo między przedziałami). */
  const cumAt = (c, v) => { const k = v / 2, lo = Math.floor(k), hi = Math.min(c.length - 1, Math.ceil(k)); return c[lo] + (c[hi] - c[lo]) * (k - lo); };
  /** Rozkład dojazdu pod mapą: wszyscy w Polsce, skumulowany. Po zamknięciu druga linia „przed”. Zmianę dla dotkniętych pokazuje raport. */
  function hist(sum) {
    const what = state.metric === "km" ? "km drogą" : state.traffic === "peak" ? "czas w szczycie" : "czas bez korków";
    const whoL = state.who === "pat" ? "pacjentów (szacunek)" : "mieszkańców";
    const sim = !!cache.sumB;
    const series = sim ? [{ h: cache.sumB.hist, color: "#8FA39E", dash: "4 3", label: "przed" }, { h: sum.hist, color: "#2856A3", label: "po zmianie" }] : [{ h: sum.hist, color: "#2856A3", label: whoL }];
    const { svg, cums } = cumSvg(series, state, { reach: state.reach, interactive: true });
    const F = FAR[state.metric], main = cums[cums.length - 1];
    $("m-hist-h").textContent = `Ilu ${whoL} ma blisko: ${what} do najbliższej placówki`;
    $("m-hist-tip").innerHTML = tip("Jak czytać rozkład", [
      ["Linia", `= odsetek ${whoL} w Polsce, którzy mają do najbliższej placówki najwyżej tyle ${U()}, ile na osi poziomej (rozkład skumulowany).`],
      ["Kropki", `pokazują progi skali tła: ${MARKS[state.metric].map((m) => `do ${m} ${U()} — ${pct(cumAt(main, m))}`).join(", ")}. Ponad ${F} ${U()} ma ${pct(100 - cumAt(main, F))}.`],
      ["Pasek pod osią", "ma kolory tła mapy."],
      ["Suwak:", `kliknij albo przeciągnij po wykresie (klawiatura: strzałki). Mapa maluje na zielono obszar, z którego jest najwyżej tyle ${U()}; reszta szara.`],
      ...(sim ? [["Po zamknięciu", `linia przerywana = przed zmianą. W skali kraju linie prawie się pokrywają. Zmianę dla osób z dalszą drogą pokazuje raport („Raport →”).`]] : []),
    ]);
    const hint = `<p class="m-cumhint">${state.reach != null ? `Na mapie: obszar, z którego do najbliższej placówki jest najwyżej ${state.reach} ${U()} (${pct(cumAt(main, state.reach))} ${whoL}). <button type="button" class="m-link" data-reach-clear>× wróć do skali</button>` : "Kliknij albo przeciągnij po wykresie: mapa pokaże obszar do wybranego czasu."}</p>`;
    $("m-hist").innerHTML = hint + (sim ? `<div class="m-histleg"><span><i style="background:#8FA39E"></i>przed zmianą</span><span><i style="background:#2856A3"></i>po zmianie</span></div>` : "") + svg;
  }
  // Suwak progu: wskaźnik albo dotyk na wykresie → state.reach (pełne min/km); mapa przerysowana w następnej klatce
  let reachRaf = 0, reachDrag = false;
  function setReach(v) {
    const t = v == null ? null : Math.max(1, Math.min(HN * 2, Math.round(v)));
    if (t === state.reach) return; state.reach = t; hist(cache.sum); legend();
    cancelAnimationFrame(reachRaf); reachRaf = requestAnimationFrame(() => grid.redraw());
  }
  const reachAt = (e) => { const r = $("m-hist").querySelector("svg.m-cum").getBoundingClientRect(); const hit = $("m-hist").querySelector(".m-cumhit"); const W = +hit.dataset.w, Lm = +hit.dataset.lm, PW = +hit.dataset.pw;
    return ((e.clientX - r.left) / r.width * W - Lm) / PW * HN * 2; };
  $("m-hist").addEventListener("pointerdown", (e) => { if (!e.target.closest(".m-cum")) return; reachDrag = true; setReach(reachAt(e)); e.preventDefault(); });
  window.addEventListener("pointermove", (e) => { if (reachDrag && $("m-hist").querySelector(".m-cum")) setReach(reachAt(e)); });
  window.addEventListener("pointerup", () => { if (reachDrag) { reachDrag = false; $("m-hist").querySelector(".m-cum")?.focus({ preventScroll: true }); } });
  $("m-hist").addEventListener("keydown", (e) => {
    if (!e.target.closest(".m-cum")) return; const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (d) { setReach((state.reach ?? FAR[state.metric]) + d); e.preventDefault(); $("m-hist").querySelector(".m-cum")?.focus({ preventScroll: true }); }
    else if (e.key === "Escape" && state.reach != null) setReach(null);
  });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-reach-clear]")) setReach(null); });

  /** Raport: osoby z grupy pacjentów, którym zamknięcie wydłuża dojazd — rozkład skumulowany przed i po. */
  function affectedChart(pid, nr, nb, st) {
    const TG = targetGroup(pid); const hb = new Float64Array(HN + 1), ha = new Float64Array(HN + 1);
    let w = 0, sb = 0, sa = 0, fb = 0, fa = 0; const F = FAR.min; const bin = (v) => Math.min(HN, Math.max(0, Math.ceil(v / 2) - 1));
    for (let i = 0; i < NC; i++) {
      const a = nr[i * 4 + 1], b = nb[i * 4 + 1]; if (a <= b + 0.4) continue; const wt = CP[i] * TG.share[CG[i]]; if (!wt) continue;
      hb[bin(b)] += wt; ha[bin(a)] += wt; w += wt; sb += b * wt; sa += a * wt; if (b > F) fb += wt; if (a > F) fa += wt;
    }
    if (!w) return "";
    const { svg } = cumSvg([{ h: hb, color: "#8FA39E", dash: "4 3", label: "przed" }, { h: ha, color: "#2856A3", label: "po" }], { ...st, metric: "min" });
    return `<div class="m-histleg"><span><i style="background:#8FA39E"></i>przed: średnio ${num(sb / w)} min</span><span><i style="background:#2856A3"></i>po: średnio ${num(sa / w)} min</span></div>${svg}`;
  }

  // ---------- Symulacja ----------
  function closedLabel() {
    const out = [];
    state.closedHosp.forEach((p) => out.push({ t: `✕ ${titleCase(PROV[p][0]).slice(0, 60)} (${titleCase(PROV[p][1])}) — cały szpital`, k: `h${p}` }));
    state.closedWard.forEach((key) => { const [pid, p] = key.split("|"); out.push({ t: `✕ ${titleCase(PROV[Number(p)][0]).slice(0, 60)} (${titleCase(PROV[Number(p)][1])}) · ${wardTxt(PRESETS[pid])}`, k: `w${key}` }); });
    return out;
  }
  // ---------- Grupa pacjentów pytania ----------
  // Grupa = najmniejszy zestaw grup płeć × wiek, który daje ≥ 80% hospitalizacji pytania w Polsce (np. porody: kobiety 18–44).
  // Wszystkie liczby symulacji i raportu mówią o tej grupie, żeby opowiadały jedną historię.
  const AGE = ["0–17", "18–44", "45–64", "65+"];
  function targetGroup(pid) {
    const pr = PRESETS[pid]; const tot = pr.profile.reduce((a, b) => a + b, 0); const order = pr.profile.map((v, k) => [k, v]).sort((a, b) => b[1] - a[1]);
    const sel = []; let acc = 0; for (const [k, v] of order) { if (acc >= 0.8 * tot) break; sel.push(k); acc += v; }
    let label;
    if (sel.length >= 6) { sel.splice(0, sel.length, 0, 1, 2, 3, 4, 5, 6, 7); acc = tot; label = "mieszkańcy"; }  // prawie wszyscy: cała ludność
    else {
      const both = AGE.map((_, a) => sel.includes(a) && sel.includes(a + 4)); const parts = [];
      const ages = (list) => list.map((a) => AGE[a]).join(", ");
      const bothA = AGE.map((_, a) => a).filter((a) => both[a]), men = sel.filter((k) => k < 4 && !both[k]), women = sel.filter((k) => k >= 4 && !both[k - 4]).map((k) => k - 4);
      if (bothA.length) parts.push(`osoby ${ages(bothA)}`); if (women.length) parts.push(`kobiety ${ages(women)}`); if (men.length) parts.push(`mężczyźni ${ages(men)}`);
      label = parts.join(", ");
    }
    const share = new Float32Array(GM.length); GM.forEach((g, k) => { share[k] = g.pop ? sel.reduce((a, j) => a + g.groups[j], 0) / g.pop : 0; });
    return { sel, label, share, pct: Math.round(acc / tot * 100), unit: pid === "porody" ? "porodów" : "hospitalizacji" };
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const HUFF_BETA = 0.08;  // spadek wyboru z czasem dojazdu: exp(−0,08 · 10 min) ≈ 0,45
  /** Łóżka oddziału pod adresem (suma podmiotów; RPWDL). raw = true: bez zastępczej mediany (0 = brak danych). */
  function bedsOf(pid) {
    const q = Q[pid]; if (q._beds) return q._beds;
    const known = q.sites.map((s) => s[4] || 0).filter((b) => b > 0).sort((a, b) => a - b); const med = known.length ? known[known.length >> 1] : 20;
    const at = q.places.map((_, lp) => q.byPlace[lp].reduce((a, si) => a + (q.sites[si][4] || 0), 0));
    return (q._beds = (lp, raw) => raw ? at[lp] : (at[lp] || med));
  }
  /**
   * Wynik zamknięcia dla pytania, w grupie pacjentów pytania (czas bez korków albo w szczycie wg st.traffic):
   * moved — hospitalizacje zamkniętych placówek w 2025; affected — osoby z grupy, którym wydłuża się dojazd;
   * patients — oczekiwani pacjenci rocznie z ich komórek; before/after — ich średni dojazd; newFar — osoby z grupy, które
   * po zmianie mają > 45 min (wcześniej ≤ 45); worst — gmina z największym wzrostem średniej; recv — dokąd trafią pacjenci.
   */
  function impact(pid, st0) {
    const q = Q[pid], pr = PRESETS[pid]; const st = { ...st0, metric: "min", rel: pid === state.pid ? st0.rel : relOf(pr) }; const T = targetGroup(pid);
    const nr = nearest(pid, st), nb = nearest(pid, { ...st, closedWard: new Set(), closedHosp: new Set() });
    let affected = 0, sb = 0, sa = 0, newFar = 0, patients = 0, residents = 0; const flows = new Map(); const gmInc = GM.map(() => ({ w: 0, b: 0, a: 0, n: 0 }));
    for (let i = 0; i < NC; i++) {
      const a = valOf(nr, i, st), b = valOf(nb, i, st), t = CP[i] * T.share[CG[i]], pat = CP[i] * q.gmRate[CG[i]];
      if (a > b + 0.4) {
        affected += t; sb += b * t; sa += a * t; patients += pat; residents += CP[i];
        const g = gmInc[CG[i]]; g.w += t; g.b += b * t; g.a += a * t; g.n += t;
        if (a > FAR.min && b <= FAR.min) newFar += t;
      }
    }
    const list = matches(pid, st); let moved = 0; const closedCities = new Set();
    // Wolumen zamkniętych placówek według adresu. Gdy pod tym samym adresem zostaje oddział innego podmiotu
    // (np. Sanok: dwa podmioty z kardiologią w jednym budynku), przejmuje go ten oddział — dojazd mieszkańców się nie zmienia.
    const movedAt = new Map();
    list.forEach((x) => { if (siteOpen(pid, x.ri, st)) return; moved += x.value; closedCities.add(titleCase(x.prov[1]));
      x.sites.forEach((si) => { const lp = q.sites[si][1]; movedAt.set(lp, (movedAt.get(lp) ?? 0) + x.value * q.sites[si][2]); }); });
    const openAt = (lp) => q.byPlace[lp].filter((si) => siteOpen(pid, q.sites[si][0], st));
    let sameAddr = 0; const direct = new Map(); movedAt.forEach((v, lp) => { if (openAt(lp).length) { sameAddr += v; direct.set(lp, v); } });
    // Dokąd pojadą: model wyboru szpitala (Huff). Mieszkańcy komórki wybierają spośród K = 3 najbliższych adresów z prawdopodobieństwem
    // ∝ łóżka × exp(−β · czas bez korków), β = 0,08 / min. Przed zmianą: część komórki, która wybiera zamknięty adres; po zmianie ci pacjenci
    // dzielą się między otwarte adresy z listy komórki w tych samych proporcjach (gdy żadnego nie ma — najbliższy otwarty adres).
    const closedLp = new Set([...movedAt.keys()].filter((lp) => !openAt(lp).length));
    const bedsAt = bedsOf(pid);
    for (let i = 0; i < NC && closedLp.size; i++) {
      const pat = CP[i] * q.gmRate[CG[i]]; if (!pat) continue;
      let uAll = 0, uClosed = 0; const alt = [];
      for (let k = 0; k < q.K; k++) {
        const o = (i * q.K + k) * 5; if (q.nb[o + 2] === 255 && q.nb[o + 3] === 255) continue; const lp = q.dv.getUint16(o, true);
        const u = bedsAt(lp) * Math.exp(-HUFF_BETA * q.nb[o + 2]); uAll += u;
        if (closedLp.has(lp)) uClosed += u; else if (openAt(lp).length) alt.push([lp, u]);
      }
      if (!uClosed) continue; const lost = pat * uClosed / uAll;
      const ua = alt.reduce((a, [, u]) => a + u, 0);
      if (ua) alt.forEach(([lp, u]) => flows.set(lp, (flows.get(lp) ?? 0) + lost * u / ua));
      else { const lp = nr[i * 4]; flows.set(lp, (flows.get(lp) ?? 0) + lost); }
    }
    const ftot = [...flows.values()].reduce((a, v) => a + v, 0); const viaFlows = moved - sameAddr;
    const lps = new Set([...flows.keys(), ...direct.keys()]);
    const recv = [...lps].map((lp) => {
      const sis = openAt(lp); const x = sis.length ? list.find((y) => y.ri === q.sites[sis[0]][0]) : null;
      const cur = x ? x.value * q.sites[sis[0]][2] : 0; const add = (direct.get(lp) ?? 0) + (ftot ? viaFlows * (flows.get(lp) ?? 0) / ftot : 0);
      return { lp, name: x ? titleCase(x.prov[0]) : PL[q.places[lp]].label, place: PL[q.places[lp]].label, cur, add, same: direct.has(lp), beds: bedsAt(lp, true) };
    }).filter((y) => y.add > 0).sort((a, b) => b.add - a.add);
    const gms = gmInc.map((g, k) => ({ k, g: GM[k], w: g.w, b: g.b / (g.w || 1), a: g.a / (g.w || 1) })).filter((x) => x.w >= 1);
    const worst = gms.filter((x) => x.w >= 100).sort((x, y) => (y.a - y.b) - (x.a - x.b))[0] ?? null;
    return { T, moved, sameAddr, closedCities: [...closedCities], affected, residents, patients, before: affected ? sb / affected : 0, after: affected ? sa / affected : 0,
             newFar, worst, gms, recv,
             // zgodność ze starszymi opisami w dokumencie
             farther: affected, extra: affected ? (sa - sb) / affected : 0, patFar: patients };
  }
  /** Jedno zdanie-historia dla zmiany w pytaniu (używa go panel symulacji i raport). */
  function story(x, pk) {
    const r = x, T = r.T; const where = r.closedCities.join(", "); const ward = PRESETS[x.pid ?? state.pid] ? wardTxt(PRESETS[x.pid ?? state.pid]) : "";
    let t = `Zamykany oddział (${ward}${where ? `; ${where}` : ""}) miał w 2025 r. ${int(r.moved)} ${T.unit}. `;
    const same = r.recv.filter((y) => y.same);
    if (same.length) t += `Pod tym samym adresem (${same.map((y) => y.place).join("; ")}) zostaje ${ward} innego podmiotu: ${same.map((y) => y.name).join("; ")}. ` +
      `${r.sameAddr >= r.moved - 0.5 ? "Cały wolumen" : `${int(r.sameAddr)} ${T.unit}`} przejmie ten oddział (${same.map((y) => `+${int(y.add)}${y.cur ? `, +${num(y.add / y.cur * 100, 0)}%` : ""}`).join("; ")}). `;
    if (!r.affected) return t + `Najbliższy oddział dla mieszkańców się nie zmienia, więc nikt nie ma dalej — zmienia się tylko obciążenie oddziału, który zostaje${same.length ? "" : " (sprawdź, czy wybrano właściwy oddział)"}.`;
    // Oczekiwane (z płci i wieku mieszkańców) a wolumen oddziału: dwie różne liczby, zdanie mówi, co z porównania wynika.
    const ratio = r.moved ? r.patients / r.moved : 1;
    const cmp = ratio < 0.8 ? `Oddział miał więcej, więc przyjmował też pacjentów z dalszych miejscowości.`
      : ratio > 1.25 ? `Oddział miał mniej, więc część mieszkańców już dziś jedzie do innej placówki.`
      : `To mniej więcej tyle, ile miał oddział.`;
    return t + `Dla ${int(r.affected)} osób z grupy pacjentów (${T.label}, ${T.pct}% pacjentów oddziału) był to najbliższy oddział. ` +
      `Mieszkańcy tych miejscowości mają rocznie ok. ${int(r.patients)} ${T.unit} (szacunek z płci i wieku). ${cmp} ` +
      `Po zmianie ich dojazd do najbliższego oddziału wydłuży się średnio z ${num(r.before)} do ${num(r.after)} min${pk ? ` (w szczycie z ${num(pk.before)} do ${num(pk.after)} min)` : ""}; ${int(r.newFar)} osób z tej grupy będzie miało ponad 45 min. ` +
      (r.worst ? `Najbardziej odczuje to gmina ${r.worst.g.name} (${num(r.worst.b)} → ${num(r.worst.a)} min). ` : "") +
      (r.recv.length ? `Pacjentów przejmą głównie: ${r.recv.slice(0, 3).map((y) => `${y.place.split(",").pop().trim()} (+${int(y.add)})`).join(", ")}.` : "");
  }
  /** Krótka nazwa placówki do tabel (pełna w title): typowe skróty nazw publicznych szpitali. */
  const shortName = (nm) => nm.replace(/Samodzielny Publiczny/gi, "SP").replace(/Zespół Opieki Zdrowotnej|Zakład Opieki Zdrowotnej/gi, "ZOZ")
    .replace(/Wojewódzki/gi, "Woj.").replace(/Specjalistyczny/gi, "Spec.").replace(/\s+im\.\s.*$/i, "").replace(/\bsp\.?\s*z\s*o\.?\s*o\.?/gi, "").replace(/\s{2,}/g, " ").trim();
  /** Raport, „W skrócie”: te same fakty co story(), jeden punkt = jedna myśl. */
  function storyPoints(r, pk, ward) {
    const T = r.T, out = []; const same = r.recv.filter((y) => y.same);
    out.push(`<b>Zmiana:</b> ${ward} (${r.closedCities.join(", ") || "—"}) — ${int(r.moved)} ${T.unit} w 2025 r. do przeniesienia.`);
    if (same.length) out.push(`<b>Ten sam adres:</b> zostaje ${ward} innego podmiotu (${same.map((y) => shortName(y.name)).join("; ")}); przejmie ${r.sameAddr >= r.moved - 0.5 ? "cały wolumen" : `${int(r.sameAddr)} ${T.unit}`}.`);
    if (!r.affected) { out.push("<b>Dojazd:</b> najbliższy oddział dla mieszkańców się nie zmienia. Zmienia się tylko obciążenie oddziału, który zostaje."); return out; }
    const ratio = r.moved ? r.patients / r.moved : 1;
    const cmp = ratio < 0.8 ? "oddział przyjmował też pacjentów z dalszych miejscowości" : ratio > 1.25 ? "część mieszkańców już dziś jedzie do innej placówki" : "mniej więcej tyle, ile miał oddział";
    out.push(`<b>Kogo dotyczy:</b> ${int(r.affected)} osób (${T.label}), dla których był to najbliższy oddział. Ten obszar ma ok. ${int(r.patients)} ${T.unit} rocznie (szacunek) — ${cmp}.`);
    out.push(`<b>Dojazd:</b> średnio <b>${num(r.before, 0)} → ${num(r.after, 0)} min</b> bez korków${pk ? `, ${num(pk.before, 0)} → ${num(pk.after, 0)} min w szczycie` : ""}. Ponad 45 min będzie miało ${int(r.newFar)} osób.`);
    if (r.worst) out.push(`<b>Najbardziej odczuje:</b> gmina ${r.worst.g.name} (${num(r.worst.b, 0)} → ${num(r.worst.a, 0)} min).`);
    if (r.recv.length) out.push(`<b>Dokąd pojadą:</b> ${r.recv.slice(0, 3).map((y) => `${y.place.split(",").pop().trim()} (+${int(y.add)})`).join(", ")}.`);
    return out;
  }
  function kpis(r, pk) {
    const T = r.T;
    return [[`${cap(T.unit)} do przeniesienia`, int(r.moved), `2025 · ${r.closedCities.join(", ") || "—"}`],
      [`${cap(T.label)} z dalszą drogą`, int(r.affected), `oczekiwane: ok. ${int(r.patients)} ${T.unit} rocznie`],
      ["Ich dojazd, średnio", r.affected ? `${num(r.before, 0)} → ${num(r.after, 0)} min` : "bez zmian", r.affected ? (pk ? `w szczycie ${num(pk.before, 0)} → ${num(pk.after, 0)} min` : "bez korków") : (r.sameAddr ? "oddział zostaje pod tym samym adresem" : "")],
      ["Ponad 45 min po zmianie", int(r.newFar), `osób z tej grupy${pk ? `; w szczycie ${int(pk.newFar)}` : ""}`],
      ["Najbardziej dotknięta gmina", r.worst ? r.worst.g.name : "—", r.worst ? `${num(r.worst.b, 0)} → ${num(r.worst.a, 0)} min` : ""]]
      .map(([a, b, c]) => `<div class="m-kpi"><small>${a}</small><b>${b}</b><span>${c}</span></div>`).join("");
  }
  /** Panel „Symulacja”: lista zamkniętych (✕ cofa), podsumowanie, raport, przykłady. */
  function simCtl() {
    // Pasek nad mapą: tylko gdy coś zamknięto. Przykłady symulacji są w tekście dokumentu (linki #przyklad-…).
    const cl = closedLabel(); const bar = $("m-sim-ctl"); bar.hidden = !cl.length; if (!cl.length) { bar.innerHTML = ""; return; }
    bar.innerHTML = `<b>Symulacja:</b><div class="m-chips">${cl.map((c) => `<button type="button" class="on" data-k="${c.k}" title="Cofnij tę zmianę">${c.t}</button>`).join("")}</div>
      <button type="button" class="m-link" data-simpop>Podsumowanie</button><button type="button" class="m-link" data-report>Raport →</button><button type="button" class="m-link" data-clear>Wyczyść</button>`;
  }

  /**
   * Okno podsumowania nad mapą: otwiera się po zamknięciu w dymku kropki (albo „Podsumowanie” w panelu).
   * Krótko: jedno zdanie, 4 liczby, link do raportu. Pełna historia i tabele są w raporcie.
   */
  function simPop() {
    const box = $("m-simpop");
    const show = (v) => { box.hidden = !v; $("m-simpop-bg").hidden = !v; document.body.classList.toggle("m-modal-open", v); if (v) box.querySelector("[data-report]")?.focus({ preventScroll: true }); };
    if (!state.simpop || !anyClosed()) { show(false); return; }
    const r = impact(state.pid, { ...state, traffic: "free" }), pk = impact(state.pid, { ...state, traffic: "peak" }); r.pid = state.pid;
    const T = r.T; const ward = wardTxt(PRESETS[state.pid]); const cl = closedLabel();
    const one = cl.length === 1 ? (state.closedHosp.size ? { p: [...state.closedHosp][0], w: "cały szpital" } : { p: Number([...state.closedWard][0].split("|")[1]), w: wardTxt(PRESETS[[...state.closedWard][0].split("|")[0]]) }) : null;
    const title = one ? `Bez: ${one.w} · ${titleCase(PROV[one.p][0])}` : `Symulacja: ${cl.length} ${cl.length < 5 ? "zmiany" : "zmian"}`;
    const same = r.recv.filter((y) => y.same);
    let lead, rows;
    if (!r.moved) {
      lead = `Zamknięte placówki nie mają w 2025 r. hospitalizacji w pytaniu „${PRESETS[state.pid].label}”. Wybierz inny oddział w panelu.`; rows = [];
    } else if (!r.affected) {
      lead = same.length ? `Pod tym samym adresem zostaje ${ward} innego podmiotu (${same.map((y) => y.name).join("; ")}). Nikt nie ma dalej; ten oddział przejmie pacjentów.`
        : `Nikomu nie wydłuża się dojazd do najbliższego oddziału.`;
      rows = [[`${cap(T.unit)} do przeniesienia`, int(r.moved), "2025"], ...same.map((y) => [`Przejmie oddział pod tym samym adresem`, `+${int(y.add)}`, y.cur ? `+${num(y.add / y.cur * 100, 0)}% obciążenia` : ""])];
    } else {
      lead = `Dalej do najbliższego oddziału (${ward}) będzie miało ${int(r.affected)} osób — ${T.label}.`;
      const top = r.recv[0];
      rows = [[`${cap(T.unit)} do przeniesienia`, int(r.moved), "2025"],
        ["Ich dojazd, średnio", `${num(r.before, 0)} → ${num(r.after, 0)} min`, `w szczycie ${num(pk.before, 0)} → ${num(pk.after, 0)} min`],
        ["Ponad 45 min po zmianie", int(r.newFar), `osób; w szczycie ${int(pk.newFar)}`],
        top ? ["Przejmie najwięcej", `+${int(top.add)}`, top.place.split(",").pop().trim()] : null].filter(Boolean);
    }
    // Okno modalne (DESIGN.md: min(760px, 94vw), tło, Esc / Zamknij / tło zamykają; telefon: arkusz od dołu)
    const pts = r.moved && r.affected ? storyPoints(r, pk, ward).slice(1) : [];
    box.innerHTML = `<header><span class="m-kicker">Symulacja · wstępne podsumowanie</span><h4 id="m-simpop-h">${title}</h4><button type="button" class="x" data-simpop-close aria-label="Zamknij okno">Zamknij</button></header>
      <p class="lead">${lead}</p>
      ${rows.length ? `<dl>${rows.map(([a, b, c]) => `<div><dt>${a}</dt><dd>${b}${c ? `<small>${c}</small>` : ""}</dd></div>`).join("")}</dl>` : ""}
      ${pts.length ? `<ul class="r-points">${pts.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}
      <div class="acts"><button type="button" class="m-btn" data-report>Pełny raport dla regionu →</button><button type="button" class="m-link" data-simpop-close>Zobacz na mapie</button><button type="button" class="m-link" data-undo>Cofnij zmianę</button></div>`;
    show(true);
  }
  let lastChange = null;  // ostatnia zmiana (do „Cofnij” w oknie)
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.simpop && !$("m-simpop").hidden && !tipOpen) { state.simpop = false; simPop(); } });
  document.addEventListener("click", (e) => {
    if (e.target.id === "m-simpop-bg") { state.simpop = false; simPop(); return; }  // tło okna zamyka okno
    const b = e.target.closest("[data-report],[data-clear],[data-example],[data-k],[data-simpop],[data-simpop-close],[data-undo]"); if (!b || !b.closest("#makieta-app")) return;
    if (b.dataset.report !== undefined) { state.report = true; state.simpop = false; report(); return; }
    if (b.dataset.simpop !== undefined) { state.simpop = true; simPop(); return; }
    if (b.dataset.simpopClose !== undefined) { state.simpop = false; simPop(); return; }
    if (b.dataset.undo !== undefined) { if (lastChange) lastChange(); else { state.closedWard.clear(); state.closedHosp.clear(); } lastChange = null; state.simpop = false; render(); return; }
    if (b.dataset.clear !== undefined) { state.closedWard.clear(); state.closedHosp.clear(); state.simpop = false; render(); return; }
    if (b.dataset.k) { const k = b.dataset.k; k[0] === "h" ? state.closedHosp.delete(Number(k.slice(1))) : state.closedWard.delete(k.slice(1)); render(); return; }
    if (b.dataset.example) example(b.dataset.example);
  });
  async function example(name) {
    state.closedWard.clear(); state.closedHosp.clear();
    const byCity = (pid, city) => PRESETS[pid].rows.filter((r) => PROV[r[0]][1] === city).map((r) => r[0]);
    if (name === "bialystok") { byCity("neurochirurgia", "BIAŁYSTOK").forEach((p) => state.closedWard.add(`neurochirurgia|${p}`)); await setPreset("neurochirurgia"); map.setView([53.2, 22.9], 8); }
    else { ["laryngologia", "porody", "ginekologia"].forEach((pid) => byCity(pid, "ŁĘCZYCA").forEach((p) => state.closedWard.add(`${pid}|${p}`))); await setPreset("laryngologia"); map.setView([52.06, 19.2], 9); }
    state.view = "time"; state.simpop = true; render();
  }

  /** Zmiana adresu bez przeładowania; przy pliku lokalnym przeglądarka może odmówić — wtedy bez zmiany adresu. */
  function setHash(h) { try { history.replaceState(null, "", h); } catch (e) { /* file:// */ } }
  // ---------- Raport o wpływie zmiany ----------
  let rmap = null;
  async function report() {
    const pg = $("m-report"); pg.hidden = false; $("m-page").hidden = true; setHash("#raport");
    const cl = closedLabel(); if (!cl.length) { pg.innerHTML = `<p>Brak zmian w symulacji.</p><button type="button" class="m-btn" data-back>← Wróć do mapy</button>`; return; }
    // pytania, których dotyczy zmiana: zamknięte oddziały + przy zamkniętym szpitalu wszystkie pytania, w których ten szpital jest
    const pids = new Set([...state.closedWard].map((k) => k.split("|")[0]));
    state.closedHosp.forEach((p) => Object.entries(PRESETS).forEach(([pid, pr]) => { if (pr.rows.some((r) => r[0] === p)) pids.add(pid); }));
    pg.innerHTML = `<p class="note">Liczenie raportu…</p>`;
    for (const pid of pids) await loadPreset(pid);
    const st = { ...state }; const rows = [...pids].map((pid) => { const r = impact(pid, { ...st, traffic: "free" }); r.pid = pid; return { pid, pr: PRESETS[pid], r, p: impact(pid, { ...st, traffic: "peak" }) }; });
    const main = rows.find((x) => x.pid === state.pid) ?? rows[0];
    // obszar: gminy, w których grupie pacjentów wydłuża się dojazd (pytanie główne)
    const gms = main.r.gms.filter((x) => x.a - x.b >= 0.5).sort((x, y) => (y.a - y.b) * Math.sqrt(y.w) - (x.a - x.b) * Math.sqrt(x.w));
    const owSet = new Set(gms.map((x) => x.g.kod.slice(0, 2)));
    const pwAgg = new Map(); gms.forEach((x) => { const p = x.g.pw; const a = pwAgg.get(p) ?? { w: 0, b: 0, a: 0 }; a.w += x.w; a.b += x.b * x.w; a.a += x.a * x.w; pwAgg.set(p, a); });
    const TL = main.r.T.label;
    const nr = nearest(main.pid, { ...st, metric: "min", traffic: "free" }), nb = nearest(main.pid, { ...st, metric: "min", traffic: "free", closedWard: new Set(), closedHosp: new Set() });
    const ward = wardTxt(main.pr), where = main.r.closedCities.join(", ") || "—";
    const pwRows = [...pwAgg.entries()].sort((a, b) => (b[1].a - b[1].b) / b[1].w - (a[1].a - a[1].b) / a[1].w).slice(0, 10);
    let n = 0; const sec = (title, lead, tipHtml = "") => `<h3 class="r-h"><span class="r-n">${++n}</span>${title}${tipHtml ? ` ${tipHtml}` : ""}</h3>${lead ? `<p class="r-sl">${lead}</p>` : ""}`;
    const T = main.r.T, U_ = T.unit;
    pg.innerHTML = `<div class="r-head"><button type="button" class="m-link" data-back>← Wróć do mapy</button><button type="button" class="m-link" data-print>Drukuj / PDF</button><button type="button" class="m-link" data-phone-preview>Podgląd na telefonie</button></div>
      <div class="r-top-grid">
        <div class="r-intro"><span class="m-kicker">Szpitale · mapa oddziałów · raport symulacji</span>
          <h2>Zamknięcie: ${ward} · ${where} ${tip("Jak czytać raport", [
            ["Jedna grupa:", `liczby dotyczą grupy pacjentów oddziału — ${T.label} (${T.pct}% pacjentów tego oddziału w Polsce) — z komórek, którym zamknięcie wydłuża dojazd do najbliższego oddziału.`],
            ["Dojazd:", "OSRM na mapie OpenStreetMap, samochodem. Szczyt: miasta według TomTom Traffic Index, drogi krajowe i wojewódzkie według pomiaru ruchu GDDKiA (szacunek)."],
            ["Oczekiwane " + U_ + ":", "ludność gminy według płci i wieku × krajowy wskaźnik dla tej grupy. To nie są pacjenci zamykanego oddziału."],
            ["Model nie zna", "wolnych łóżek ani wyboru pacjenta; „dokąd pojadą” to szacunek z łóżek i czasu dojazdu."],
          ])}</h2>
          <p class="r-lead">Region: ${[...owSet].map((o) => OW_NAME[o]).join(", ") || "—"} · dane NFZ 2025 · ${cl.length > 1 ? `${cl.length} zmiany: ` : ""}${cl.map((c) => c.t.replace("✕ ", "")).join("; ")}</p>
          <section class="r-sum"><h3 class="r-h">W skrócie</h3><ul class="r-points">${storyPoints(main.r, main.p, ward).map((x) => `<li>${x}</li>`).join("")}</ul></section>
        </div>
        <aside class="r-side" aria-label="Najważniejsze liczby"><div class="m-boxset"><div class="m-kpis r-kpis">${kpis(main.r, main.p)}</div></div></aside>
      </div>
      <div class="r-main">
        <div class="r-left">
          <section class="r-sec">${sec("Gdzie dojazd wydłuży się najbardziej", "Kolor = o ile minut dłużej po zamknięciu (bez korków). Podpisy: przejmujące placówki.")}
            <div id="r-map" class="r-map"></div>
            <div class="m-legend">${DIFF.slice(1).map(([, c, l]) => `<span><i style="background:${c}"></i>${l} min</span>`).join("")}<span><i class="dot" style="background:${SIGNAL}"></i>zamknięte</span><span><i class="dot" style="background:#fff;border:1.5px solid ${INK}"></i>przejmie pacjentów</span></div></section>
          ${main.r.affected ? `<section class="r-sec">${sec(`Jak zmieni się dojazd ${int(main.r.affected)} osób`, "Linia = odsetek osób z dalszą drogą, które mają do najbliższego oddziału najwyżej tyle minut (bez korków).")}${affectedChart(main.pid, nr, nb, st)}</section>` : ""}
        </div>
        <section class="r-sec r-right">${sec("Dokąd pojadą pacjenci", `${cap(U_)} zamkniętego oddziału (${int(main.r.moved)} w 2025) według łóżek i czasu dojazdu.`, tip("Jak liczymy „dokąd pojadą”", [
            ["Model wyboru:", "mieszkańcy komórki wybierają jeden z 3 najbliższych adresów z prawdopodobieństwem ∝ łóżka oddziału × exp(−0,08 · minuty bez korków). Większy oddział przyciąga więcej, każde 10 min dalej zmniejsza szansę o ok. 55%."],
            ["Kto się przenosi:", "pacjenci, którzy wybierali zamknięty adres. Wybierają spośród pozostałych adresów w tych samych proporcjach."],
            ["Skala:", `liczby przeskalowane do ${int(main.r.moved)} ${U_} zamkniętego oddziału w 2025 r. Ten sam adres (oddział innego podmiotu) przejmuje swój wolumen w całości.`],
            ["Łóżka:", "RPWDL, oddział pod adresem. Na łóżko = hospitalizacje rocznie na łóżko po zmianie."],
          ]))}
          <table class="r-tab"><tr><th>Placówka</th><th>Łóżka</th><th>Dziś</th><th>Przybędzie</th><th>Zmiana</th></tr>
          ${main.r.recv.slice(0, 12).map((x) => `<tr><td title="${x.name}"><b>${x.place.split(",").pop().trim()}</b>${x.same ? " · ten sam adres" : ""}<small>${shortName(x.name)}</small></td><td>${x.beds ? int(x.beds) : "—"}${x.beds ? `<small>${num((x.cur + x.add) / x.beds, 0)} / łóżko</small>` : ""}</td><td>${int(x.cur)}</td><td><b>+${int(x.add)}</b></td><td>${x.cur ? `+${num(x.add / x.cur * 100, 0)}%` : "—"}</td></tr>`).join("")}</table>
        <div class="r-sub">${sec("Gminy z największą zmianą", `Średni dojazd osób z dalszą drogą (${TL}), bez korków.`)}
          <table class="r-tab"><tr><th>Gmina</th><th>Dojazd</th><th>Osoby</th></tr>
          ${gms.slice(0, 10).map((x) => `<tr><td>${x.g.name}<small>${pwLabel(PW[x.g.pw])}</small></td><td><b>${num(x.b, 0)} → ${num(x.a, 0)}</b> min</td><td>${int(x.w)}</td></tr>`).join("")}</table></div></section>
      </div>
      <div class="r-main r-main-2">

        <section class="r-sec">${sec("Powiaty", `Średni dojazd osób z dalszą drogą w powiecie, bez korków.`)}
          <table class="r-tab"><tr><th>Powiat</th><th>Dojazd</th><th>Osoby</th></tr>
          ${pwRows.map(([p, a]) => `<tr><td>${pwLabel(PW[p])}</td><td><b>${num(a.b / a.w, 0)} → ${num(a.a / a.w, 0)}</b> min</td><td>${int(a.w)}</td></tr>`).join("")}</table></section>
      </div>
      ${rows.length > 1 ? `<section class="r-sec">${sec("Inne oddziały, których dotyczy zmiana", "Zamknięty szpital albo kilka oddziałów: każdy oddział ma swoją grupę pacjentów.")}
        <div class="r-scroll"><table class="r-tab"><tr><th>Oddział</th><th>Grupa</th><th>Do przeniesienia</th><th>Z dalszą drogą</th><th>Dojazd (szczyt)</th><th>Ponad 45 min</th></tr>
        ${rows.map((x) => `<tr><td>${x.pr.label}</td><td>${x.r.T.label}</td><td>${int(x.r.moved)}</td><td>${int(x.r.affected)}</td><td>${num(x.r.before, 0)} → ${num(x.r.after, 0)} (${num(x.p.before, 0)} → ${num(x.p.after, 0)}) min</td><td>${int(x.r.newFar)}</td></tr>`).join("")}</table></div></section>` : ""}
      <div class="r-phone" id="r-phone" hidden></div>
`;
    // mapa raportu: komórki z wydłużeniem
    if (rmap) { rmap.remove(); rmap = null; }
    rmap = L.map("r-map", { zoomControl: false, preferCanvas: true, attributionControl: true }); new L.Control.Zoom3().addTo(rmap);
    basemap(rmap); mask(rmap);
    const pts = []; const lay = L.layerGroup().addTo(rmap); const rr = L.canvas();
    for (let i = 0; i < NC; i++) { const d = nr[i * 4 + 1] - nb[i * 4 + 1]; if (d < 0.5) continue; const ll = [0, 1, 2, 3].map((k) => { const [mx, my] = [CX[i * 8 + k * 2], CX[i * 8 + k * 2 + 1]]; return [Math.atan(Math.sinh(Math.PI * (1 - my / 128))) * 180 / Math.PI, (mx - 128) / 256 * 360]; });
      pts.push(...ll); L.polygon(ll, { renderer: rr, stroke: false, fillColor: diffColor(d), fillOpacity: 0.75 }).addTo(lay); }
    // Placówki na mapie raportu: zamknięte (sygnał) i wszystkie, które przejmą pacjentów (z liczbą); pozostałe pomijamy
    const q = Q[main.pid]; const recvBy = new Map(main.r.recv.filter((x) => x.add >= 0.5).map((x) => [x.lp, x]));
    matches(main.pid, st).forEach((x) => x.sites.forEach((si) => {
      const lp = q.sites[si][1]; const pl = PL[q.places[lp]]; const open = siteOpen(main.pid, x.ri, st); const rc = open ? recvBy.get(lp) : null;
      if (open && !rc) return;
      const mk = L.circleMarker([pl.lat, pl.lon], { renderer: rr, radius: open ? 7 : 9, color: open ? INK : "#FFFFFF", weight: 2, fillColor: open ? "#FFFFFF" : SIGNAL, fillOpacity: 1 }).addTo(lay);
      mk.bindTooltip(open ? `<b>+${int(rc.add)}</b> ${pl.label.split(",").pop().trim()}${rc.cur ? ` (+${num(rc.add / rc.cur * 100, 0)}%)` : ""}` : `<b>zamknięte</b> · ${pl.label.split(",").pop().trim()}`,
        { permanent: true, direction: open ? "right" : "top", offset: open ? [8, 0] : [0, -8], className: open ? "r-lab" : "r-lab r-lab-off" });
      pts.push([pl.lat, pl.lon]);
    }));
    if (pts.length) rmap.fitBounds(L.latLngBounds(pts).pad(0.15)); else rmap.setView([52, 19], 6);
    pg.scrollIntoView({ block: "start" });
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-back]")) { state.report = false; $("m-report").hidden = true; $("m-page").hidden = false; setHash("#makieta"); map.invalidateSize(); render(); }
    if (e.target.closest("[data-print]")) window.print();
    // Podgląd na telefonie: ta sama strona w ramce 390 px, tryb „tylko raport” ze stanem symulacji w adresie
    if (e.target.closest("[data-phone-preview]")) {
      const box = $("r-phone"); if (!box) return;
      if (!box.hidden) { box.hidden = true; box.innerHTML = ""; return; }
      const st = encodeURIComponent(JSON.stringify({ pid: state.pid, w: [...state.closedWard], h: [...state.closedHosp] }));
      box.innerHTML = `<div class="frame"><iframe title="Raport na telefonie (390 px)" src="${location.pathname}?solo=raport#stan=${st}"></iframe></div><button type="button" class="m-btn" data-phone-preview>Zamknij podgląd</button>`;
      box.hidden = false;
    }
  });
  function url() {
    const pr = PRESETS[state.pid]; const p = [`oddzial=${encodeURIComponent(pr.wardLabel.toLowerCase())}`];
    if (pr.variant) p.push(`wariant=${state.pid.split("_")[1]}`);
    if (pr.jLabel) p.push(`swiadczenia=${state.pid}`, `gdzie=${state.rel}`); if (state.metric === "km") p.push("miara=km"); if (state.traffic === "peak") p.push("korki=szczyt");
    if (state.who === "pat") p.push("kto=pacjenci"); if (state.level !== "cell") p.push(`jednostka=${state.level === "gm" ? "gminy" : "powiaty"}`);
    if (anyClosed()) p.push(`zamkniete=${[...state.closedHosp].map((x) => `s${x}`).concat([...state.closedWard].map((k) => k.replace("|", "-"))).join(",")}`);
    const c = map.getCenter(); if (map.getZoom() > 6) p.push(`mapa=${c.lat.toFixed(2)},${c.lng.toFixed(2)},${map.getZoom()}`);
    $("m-url").textContent = `funduszdanych.pl/szpitale/mapa${state.report ? "/raport" : ""}?${p.join("&")}`;
  }
  map.on("moveend", url);

  // Dla sekcji dokumentu (5, 6): wyniki liczone tym samym silnikiem
  window.MAPA = { loadPreset, impact, story, summarize, nearest, PRESETS, PROV, GM, PW, CG, CP, state, pwLabel, render, map };
  // Adresy przykładów (linki z dokumentu): #przyklad-leczyca, #przyklad-leczyca-raport, #przyklad-bialystok
  fillSelects(); setPreset(state.pid).then(async () => {
    const h = location.hash;
    // #widok-lat,lon,zoom — otwiera mapę w danym miejscu (link z dokumentu, test)
    const v = h.match(/^#widok-([\d.]+),([\d.]+),([\d.]+)$/); if (v) { map.setView([Number(v[1]), Number(v[2])], Number(v[3])); return; }
    // Tryb „tylko raport” (podgląd na telefonie): strona pokazuje sam raport symulacji ze stanu w adresie
    if (new URLSearchParams(location.search).get("solo") === "raport" && h.startsWith("#stan=")) {
      const sv = JSON.parse(decodeURIComponent(h.slice(6))); document.documentElement.classList.add("solo");
      sv.w.forEach((k) => state.closedWard.add(k)); sv.h.forEach((p) => state.closedHosp.add(p)); await setPreset(sv.pid);
      const rep = $("m-report"); document.body.prepend(rep); [...document.body.children].forEach((c) => { if (c !== rep && c.tagName !== "SCRIPT") c.style.display = "none"; });
      state.report = true; render(); await report(); window.scrollTo(0, 0); return;
    }
    if (h === "#przyklad-krasnystaw-raport") { PRESETS.porody.rows.filter((r) => PROV[r[0]][1] === "KRASNYSTAW").forEach((r) => state.closedWard.add(`porody|${r[0]}`)); await setPreset("porody"); state.view = "time"; state.report = true; render(); report(); return; }
    if (h.startsWith("#przyklad-")) { await example(h.includes("bialystok") ? "bialystok" : "leczyca"); if (h.endsWith("-raport")) { state.report = true; report(); } }
    else if (h === "#raport") setHash("#makieta");
  });
})();
