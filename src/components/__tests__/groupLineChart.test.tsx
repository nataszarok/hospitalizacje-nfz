/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CHART_COLORS_LIGHT } from "@/lib/chartPalette";
import { GroupLineChart, bandFill, markerLabelOnLeft, markerLabelRows, type ChartBand, type ChartLine, type ChartMarker } from "@/components/jgp/GroupLineChart";

// Po narysowaniu wykres podpina zdarzenia Plotly do elementu: zapamiętujemy obsługę zdarzeń.
// Osie z `_fullLayout`: x = indeks miesiąca × 10 px (daty przez `d2l`), y = 200 − wartość; marginesy 0.
type Handler = (event?: unknown) => void;
const handlers: Record<string, Handler[]> = {};
let monthIndex: Map<string, number> = new Map();
const react = vi.fn(async (plot: HTMLElement) => {
  Object.assign(plot, {
    on: (name: string, fn: Handler) => { (handlers[name] ??= []).push(fn); },
    removeAllListeners: (name: string) => { handlers[name] = []; },
    _fullLayout: {
      _size: { l: 0, t: 0 },
      xaxis: { l2p: (v: number) => v * 10, d2l: (v: string) => monthIndex.get(v) ?? 0 },
      yaxis: { l2p: (v: number) => 200 - v },
    },
  });
});
const restyle = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
vi.mock("@/lib/plotlyLoader", () => ({
  loadPlotly: async () => ({ react, restyle }),
}));
afterEach(() => { cleanup(); react.mockClear(); restyle.mockClear(); for (const key of Object.keys(handlers)) delete handlers[key]; });

// Trzy miesiące 2023 (rok niepełny) i dwanaście 2024.
const months = ["2023-10", "2023-11", "2023-12", ...Array.from({ length: 12 }, (_, i) => `2024-${String(i + 1).padStart(2, "0")}`)];
monthIndex = new Map(months.map((month, i) => [`${month}-01`, i]));
const values = months.map((_, i) => i + 1);
type Trace = { mode: string; x: string[]; y: (number | null)[]; hoverinfo?: string; opacity: number };
type Layout = { height: number; xaxis: { ticklabelmode?: string; range?: string[] }; annotations: { text: string; x?: string }[]; shapes: { type: string; x0?: string; x1?: string; fillcolor?: string; line?: { dash?: string } }[] };

async function draw(lines: ChartLine[], props: { period?: "month" | "year"; selectedLabel?: string; onSelect?: (key: string) => void; bands?: ChartBand[]; markers?: ChartMarker[]; missing?: boolean[] } = {}) {
  render(<GroupLineChart months={months} lines={lines} valueLabel="hosp." ariaLabel="wykres" height={300} {...props} />);
  await waitFor(() => expect(react).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByRole("img", { name: "wykres" }).onmousemove).toBeTruthy());
  const [plot, traces, layout] = react.mock.calls.at(-1) as unknown as [HTMLElement, Trace[], Layout];
  return { plot, traces, layout };
}
// Kursor w pikselach wykresu (x = indeks miesiąca × 10, y = 200 − wartość).
const hoverAt = (clientX: number, clientY: number) => fireEvent.mouseMove(screen.getByRole("img", { name: "wykres" }), { clientX, clientY });

describe("GroupLineChart — okres", () => {
  it("domyślnie miesiące: kropka na miesiąc i linia średniej 3M; Plotly nie rysuje dymka", async () => {
    const { traces } = await draw([{ key: "pl", name: "Polska", values }]);
    const [markers, line] = traces;
    expect(markers.x).toHaveLength(15);
    expect(line.y[2]).toBe(2);
    expect(markers.hoverinfo).toBe("none");
  });

  it("`activeOnly`: bez zer przed i po okresie aktywności; średnia 3M liczy się od pierwszego aktywnego miesiąca", async () => {
    const active = months.map((_, i) => i >= 2 && i <= 5 ? 10 * i : 0);
    const { traces } = await draw([{ key: "s", name: "Szpital", values: active, activeOnly: true }]);
    const [markers, line] = traces;
    expect(markers.y).toEqual([null, null, 20, 30, 40, 50, ...Array(9).fill(null)]);
    expect(line.y.slice(0, 4)).toEqual([null, null, 20, 25]);
    cleanup();
    react.mockClear();
    const yearly = await draw([{ key: "s", name: "Szpital", values: months.map((_, i) => i >= 3 ? 1 : 0), activeOnly: true }], { period: "year" });
    expect(yearly.traces[0].y).toEqual([null, 12]);
  });

  it("`activeYearsOnly`: rok bez hospitalizacji to przerwa (null), nie zero; oś miesięcy ma stały zakres wszystkich lat", async () => {
    // Hospitalizacje tylko w 2023 r.; śmiertelność (udział) z mianownikiem hospitalizacji.
    const hosp = months.map((_, i) => i < 3 ? 4 : 0);
    const deaths = months.map((_, i) => i === 1 ? 2 : 0);
    const { traces, layout } = await draw([{ key: "s", name: "Szpital", values: hosp, activeYearsOnly: true }]);
    expect(traces[0].y).toEqual([4, 4, 4, ...Array(12).fill(null)]);
    expect(traces[1].y).toEqual([4, 4, 4, ...Array(12).fill(null)]);
    expect(layout.xaxis.range).toEqual(["2023-09-16", "2024-12-16"]);
    cleanup();
    react.mockClear();
    const rate = await draw([{ key: "s", name: "Szpital", values: deaths, base: hosp, activeYearsOnly: true }], { period: "year" });
    expect(rate.traces[0].y).toEqual([(2 / 12) * 100, null]);
  });

  it("lata: suma roku w połowie roku, ta sama wysokość, rok niepełny z liczbą miesięcy w dymku", async () => {
    const { traces, layout } = await draw([{ key: "pl", name: "Polska", values }], { period: "year" });
    const [markers, line] = traces;
    expect(markers.x).toEqual(["2023-07-01", "2024-07-01"]);
    expect(markers.y).toEqual([6, 114]);
    expect(line.y).toEqual([6, 114]);
    expect(layout.height).toBe(300);
    expect(layout.xaxis).toMatchObject({ ticklabelmode: "period", range: ["2023-01-01", "2024-12-31"] });
    hoverAt(0, 194);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Polska2023 (3 mies.)6 hosp.");
    expect(screen.getByRole("tooltip")).not.toHaveTextContent("średnia 3M");
  });

  it("lata dla udziału: procent z sum roku, nie średnia procentów miesięcy; dymek z liczbami", async () => {
    const base = months.map(() => 10);
    const { traces } = await draw([{ key: "pl", name: "Polska", values, base }], { period: "year" });
    // 2023: 6 / 30; 2024: 114 / 120.
    expect(traces[0].y).toEqual([20, 95]);
    // Punkt roku 2024 stoi 1 lipca (w osi testu miesiąc 9 → x = 90).
    hoverAt(90, 105);
    expect(screen.getByRole("tooltip")).toHaveTextContent("95,0% (114 hosp. z 120 hosp.)");
  });
});

describe("GroupLineChart — dymek HTML", () => {
  it("najechanie pokazuje nazwę, miejscowość, miesiąc, wartość i średnią 3M; zjechanie chowa dymek", async () => {
    await draw([{ key: "a", name: "Szpital A", detail: "Koszalin · OW Zachodniopomorskie", values }]);
    hoverAt(30, 196);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Szpital AKoszalin · OW Zachodniopomorskie · sty 20244 hosp.średnia 3M: 3 hosp.");
    // Dymek obok kropki: środek (30, 196), znacznik 14 px, strefa ochronna 12 px.
    expect(tooltip.dataset.placement).toBe("right");
    expect(parseFloat(tooltip.style.left)).toBeCloseTo(30 + 7 + 12);
    fireEvent.mouseLeave(screen.getByRole("img", { name: "wykres" }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});

describe("GroupLineChart — wybrany ośrodek", () => {
  const name = "SZPITAL WOJEWÓDZKI IM. MIKOŁAJA KOPERNIKA W KOSZALINIE";
  const lines: ChartLine[] = [
    { key: "a", name: "Inny ośrodek", values: values.map((v) => v + 100) },
    { key: "b", name, values, tone: "selected" },
  ];

  it("bez wybranego ośrodka wszystkie linie mają dymek", async () => {
    const { traces } = await draw(lines.map((line) => ({ ...line, tone: undefined })));
    expect(traces.slice(0, 4).map((trace) => trace.hoverinfo)).toEqual(["none", "none", "none", "none"]);
  });

  it("z wybranym ośrodkiem pozostałe linie są przygaszone, ale reagują na najechanie", async () => {
    const { traces } = await draw(lines);
    // Serie: inny ośrodek (kropki, średnia), wybrany (kropki, średnia).
    expect(traces.slice(0, 4).map((trace) => trace.hoverinfo)).toEqual(["none", "none", "none", "none"]);
    expect(traces[0].opacity).toBeLessThan(0.5);
    hoverAt(0, 199);
    expect(screen.getByRole("tooltip")).toHaveTextContent(name);
  });

  it("najechanie na linię tła podświetla samą linię na niebiesko, bez kropek serii; wybrana linia ma też kropki", async () => {
    await draw(lines);
    const overlay = () => restyle.mock.calls.at(-1)![1] as { y: unknown[][]; "line.color": string[] };
    hoverAt(30, 96);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Inny ośrodek");
    expect(overlay()["line.color"][0]).toBe(CHART_COLORS_LIGHT.data);
    expect(overlay().y[0]).toHaveLength(months.length);
    expect(overlay().y[1]).toEqual([null]);
    hoverAt(30, 196);
    expect(overlay().y[1]).toHaveLength(months.length);
  });

  it("kliknięcie przy innej linii wybiera ją; kliknięcie z dala od linii nic nie robi", async () => {
    const onSelect = vi.fn();
    const { plot } = await draw(lines, { onSelect });
    // Linia „Inny ośrodek”: miesiąc 5 → wartość 106 → piksel (50, 94).
    fireEvent.click(plot, { clientX: 52, clientY: 96 });
    expect(onSelect).toHaveBeenLastCalledWith("a");
    fireEvent.click(plot, { clientX: 50, clientY: 194 });
    expect(onSelect).toHaveBeenLastCalledWith("b");
    onSelect.mockClear();
    fireEvent.click(plot, { clientX: 50, clientY: 150 });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("telefon: dotknięcie linii wybiera ją (Plotly przechwytuje dotyk, bez kliknięcia); kliknięcie zastępcze nie cofa wyboru", async () => {
    const onSelect = vi.fn();
    const { plot } = await draw(lines, { onSelect });
    const touch = { pointerType: "touch", clientX: 50, clientY: 112 };
    // Palec 18 px pod kropką (50, 94): poza zasięgiem kursora (12 px), w zasięgu dotyku (24 px).
    fireEvent.pointerDown(plot, touch);
    fireEvent.pointerUp(plot, touch);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith("a");
    fireEvent.click(plot, { clientX: 50, clientY: 112 });
    expect(onSelect).toHaveBeenCalledTimes(1);
    // Kursor w tym samym miejscu nie trafia (po czasie kliknięcia zastępczego).
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5_000);
    fireEvent.click(plot, { clientX: 50, clientY: 112 });
    expect(onSelect).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    // Przesunięcie palca (przewijanie, powiększanie) nie wybiera.
    fireEvent.pointerDown(plot, touch);
    fireEvent.pointerUp(plot, { ...touch, clientX: 90 });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("najechanie i kliknięcie: linia najbliżej kursora, także gdy kropki linii się nakładają; dymek znika po kliknięciu", async () => {
    const onSelect = vi.fn();
    // „c” ma kropki w tych samych miesiącach co „a”, 3 jednostki niżej (kropki się nakładają); „a” jest pierwsza na liście.
    const overlapping: ChartLine[] = [lines[0], { key: "c", name: "Krótka linia", values: values.map((v, i) => i >= 4 && i <= 6 ? v + 97 : 0), activeOnly: true }];
    const { plot } = await draw(overlapping, { onSelect });
    // Miesiąc 5: „a” = 106 (y 94), „c” = 103 (y 97). Kursor na kropce „c”.
    hoverAt(50, 97);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Krótka linia");
    fireEvent.click(plot, { clientX: 50, clientY: 97 });
    expect(onSelect).toHaveBeenLastCalledWith("c");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    // Odcinek średniej między kropkami też jest trafieniem.
    hoverAt(45, 94.5);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Inny ośrodek");
  });

  it("podpis wybranej linii stoi przy jej ostatnim punkcie, także gdy linia kończy się wcześniej", async () => {
    const short: ChartLine = { key: "s", name: "Ośrodek zamknięty", values: values.map((v, i) => i <= 4 ? v : 0), activeOnly: true, tone: "selected" };
    const { layout } = await draw([short], { selectedLabel: "Ośrodek zamknięty" });
    expect(layout.annotations[0]).toMatchObject({ text: "Ośrodek zamknięty", x: `${months[4]}-01` });
  });

  it("długą nazwę w podpisie łamie na linie, bez skracania", async () => {
    const { layout } = await draw(lines, { selectedLabel: name });
    expect(layout.annotations[0].text).toBe("SZPITAL WOJEWÓDZKI IM. MIKOŁAJA<br>KOPERNIKA W KOSZALINIE");
  });
});

describe("GroupLineChart — pasma i znaczniki", () => {
  it("pasmo okresu: prostokąt od połowy miesiąca przed `from` do połowy `to`, pod danymi, z podpisem", async () => {
    const { layout } = await draw([{ key: "pl", name: "Polska", values }], { bands: [{ from: "2024-01", to: "2024-06", label: "okres objęty kontrolą" }] });
    const band = layout.shapes.find((shape) => shape.type === "rect")!;
    expect(band).toMatchObject({ x0: "2023-12-16", x1: "2024-06-16", fillcolor: CHART_COLORS_LIGHT.dataFaint });
    expect(layout.annotations.map((item) => item.text)).toContain("okres objęty kontrolą");
  });

  it("znacznik zdarzenia: pionowa linia kropkowana w dniu zdarzenia, z podpisem", async () => {
    const { layout } = await draw([{ key: "pl", name: "Polska", values }], { markers: [{ date: "2024-03-15", label: "koniec kontroli" }] });
    const marker = layout.shapes.find((shape) => shape.type === "line" && shape.x0 === "2024-03-15")!;
    expect(marker.line?.dash).toBe("dot");
    expect(layout.annotations.find((item) => item.text === "koniec kontroli")?.x).toBe("2024-03-15");
  });

  it("trójkąt na osi czasu: sam (bez linii i podpisu) albo pod linią, która kończy się nad nim", async () => {
    const values = months.map((_, i) => i + 1);
    const { layout } = await draw([{ key: "pl", name: "Polska", values }], { markers: [
      { date: "2024-03-15", label: "wycena +3,1%", line: false, triangle: true, title: "Zmiana wyceny", details: ["917 → 945 pkt"] },
      { date: "2024-06-15", label: "wycena +329,5%", triangle: true },
      { date: "2024-08-15", label: "przejście do A66" },
    ] });
    const lines = layout.shapes.filter((shape) => shape.type === "line" && shape.line?.dash === "dot") as { x0?: string; y0?: number }[];
    expect(lines.map((shape) => shape.x0)).toEqual(["2024-06-15", "2024-08-15"]);
    expect(lines[0].y0).toBeGreaterThan(0);
    expect(lines[1].y0).toBe(0);
    const texts = layout.annotations.map((item) => item.text);
    expect(texts).toContain("wycena +329,5%");
    expect(texts).not.toContain("wycena +3,1%");
    expect(layout.annotations.filter((item) => item.text === "▲").map((item) => item.x)).toEqual(["2024-03-15", "2024-06-15"]);
  });

  it("miesiące spoza źródła (`missing`): zero to przerwa w linii, wartość dodatnia zostaje", async () => {
    const values: number[] = months.map((_, i) => i < 3 ? 0 : 5);
    values[2] = 2;
    const missing = months.map((_, i) => i < 3);
    const { traces } = await draw([{ key: "pl", name: "Polska", values }], { missing });
    expect(traces[0].y.slice(0, 4)).toEqual([null, null, 2, 5]);
  });

  it("podpis znacznika przechodzi na lewą stronę linii, gdy na prawo się nie mieści", () => {
    const range = ["2017-01-01", "2025-12-31"];
    const marker = { date: "2024-02-06", label: "1. kontrola (H55)" };
    // Szeroki wykres: na prawo od lutego 2024 r. jest ok. 135 px — podpis (ok. 125 px) się mieści.
    expect(markerLabelOnLeft(marker, range, 600)).toBe(false);
    // Telefon: ok. 60 px — podpis po lewej.
    expect(markerLabelOnLeft(marker, range, 270)).toBe(true);
    // Szerokość nieznana: reguła ostatnich 20% osi.
    expect(markerLabelOnLeft(marker, range, 0)).toBe(false);
    expect(markerLabelOnLeft({ ...marker, date: "2025-08-04" }, range, 0)).toBe(true);
  });

  it("podpisy znaczników: niezachodzące w jednym wierszu, zachodzące wiersz niżej; bez szerokości — każdy w osobnym", () => {
    const range = ["2017-01-01", "2025-12-31"];
    const markers = [
      { date: "2017-06-16", label: "wycena +6,3%" },
      { date: "2019-06-16", label: "wycena +3,0%" },
      { date: "2019-12-17", label: "wycena +10,0%" },
      { date: "2025-06-16", label: "wycena +329,5%" },
    ];
    // 900 px: 2017 i 2019 daleko od siebie (wiersz 0); XII 2019 zachodzi na VII 2019 (wiersz 1); 2025 po lewej linii, wolny.
    expect(markerLabelRows(markers, range, 900)).toEqual([0, 0, 1, 0]);
    expect(markerLabelRows(markers, range, 0)).toEqual([0, 1, 2, 3]);
  });

  it("pasmo z kolorem: wypełnienie przezroczyste, krycie domyślne albo własne", () => {
    expect(bandFill("#F2C200")).toBe("rgba(242, 194, 0, 0.1)");
    expect(bandFill("#F2C200", 0.35)).toBe("rgba(242, 194, 0, 0.35)");
  });

  it("pasma są też w widoku lat", async () => {
    const { layout } = await draw([{ key: "pl", name: "Polska", values }], { period: "year", bands: [{ from: "2024-01", to: "2024-12" }] });
    expect(layout.shapes.filter((shape) => shape.type === "rect")).toHaveLength(1);
  });
});

describe("GroupLineChart — telefon: nazwa wybranej linii nad wykresem", () => {
  afterEach(() => { Reflect.deleteProperty(window, "matchMedia"); });

  it("bez podpisu na wykresie; nazwa nad wykresem, „✕” zdejmuje wybór", async () => {
    window.matchMedia = ((query: string) => ({ matches: query === "(max-width: 639px)", media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    const onSelect = vi.fn();
    const chosen: ChartLine[] = [{ key: "a", name: "Inny", values }, { key: "b", name: "Szpital Beta", values, tone: "selected" }];
    const { layout } = await draw(chosen, { selectedLabel: "Szpital Beta", onSelect });
    expect(layout.annotations.map((item) => item.text)).not.toContain("Szpital Beta");
    expect(screen.getByText("Szpital Beta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Usuń wybór: Szpital Beta" }));
    expect(onSelect).toHaveBeenCalledWith("b");
  });
});

describe("GroupLineChart — dotyk bez wyboru linii", () => {
  it("dotknięcie przy punkcie pokazuje dymek z wartością (wykres bez `onSelect`)", async () => {
    const { plot } = await draw([{ key: "pl", name: "Polska", values }]);
    const touch = { pointerType: "touch", clientX: 50, clientY: 200 - values[5] };
    fireEvent.pointerDown(plot, touch);
    fireEvent.pointerUp(plot, touch);
    expect(await screen.findByText(/średnia 3M/)).toBeInTheDocument();
  });
});
