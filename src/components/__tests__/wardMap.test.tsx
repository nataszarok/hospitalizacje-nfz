/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CHART_COLORS } from "@/lib/chartPalette";
import { FacilityStatsTable, FarthestUnitsList, MapCornerPanel, TravelDistributionChart, WardMapLegend, type DistributionSeries } from "@/components/wardMap/WardMapCharts";
import { MinValueInput, WardMapSidebar, WardTravelControls, scopeHelp } from "@/components/wardMap/WardMapSidebar";
import { DISTRIBUTION_BINS, facilityStats, type FarUnit, type WardQuestion, type WardQuestionsFile } from "@/lib/wardMap";
import { defaultWardMapState, type WardMapState } from "@/lib/wardMapUrlState";

vi.mock("@/components/InfoTip", () => ({
  InfoTip: ({ label, ariaLabel }: { label: React.ReactNode; ariaLabel?: string }) => <><button type="button" aria-label={ariaLabel}>?</button><span role="tooltip">{label}</span></>,
  HelpLines: ({ lines }: { lines: string[] }) => <>{lines.join(" ")}</>,
}));
vi.mock("@mantine/core", () => ({
  Select: ({ id, data, value, onChange }: { id?: string; data: { value: string; label: string }[]; value: string | null; onChange: (v: string | null) => void }) => (
    <select data-testid={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
      {data.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
  SegmentedControl: ({ id, data, value, onChange, disabled }: { id?: string; data: { value: string; label: string }[]; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
    <div role="radiogroup" data-testid={id} aria-disabled={disabled}>
      {data.map((o) => <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  ),
  NumberInput: ({ id, value, onChange, onBlur, onKeyDown }: { id?: string; value: string | number; onChange: (v: string | number) => void; onBlur: () => void; onKeyDown: (e: React.KeyboardEvent) => void }) => (
    <input data-testid={id} value={value} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} onBlur={onBlur} onKeyDown={onKeyDown} />
  ),
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ActionIcon: ({ children, "aria-label": label }: { children: React.ReactNode; "aria-label"?: string }) => <button type="button" aria-label={label}>{children}</button>,
}));

afterEach(cleanup);

const BASE_QUESTION = { profile: [1, 1, 1, 1, 1, 1, 1, 1] };
const QUESTIONS: Record<string, WardQuestion> = {
  kardiologia: { ...BASE_QUESTION, rows: [], label: "Gdzie jest kardiologia", ward: "kardiologia", wardLabel: "Kardiologia", rel: "na", tJ: ["E10"] },
  ozw: { ...BASE_QUESTION, rows: [], label: "Gdzie leczą zawał", ward: "kardiologia", wardLabel: "Kardiologia", rel: "all", jLabel: "Zawał (OZW)" },
  ortopedia: { ...BASE_QUESTION, rows: [], label: "Gdzie jest ortopedia", ward: "ortopedia", wardLabel: "Chirurgia urazowo-ortopedyczna", rel: "na" },
  ortopedia_dzieci: { ...BASE_QUESTION, rows: [], label: "Gdzie leczy się dzieci", ward: "ortopedia", wardLabel: "Chirurgia urazowo-ortopedyczna", rel: "na", variant: "Dla dzieci (0–17)", variantSlug: "dzieci", kidsWard: ["4581"] },
};
const FILES: WardQuestionsFile = { version: 1, year: 2025, providers: [], wardNames: {}, questions: QUESTIONS };

function state(next: Partial<WardMapState> = {}): WardMapState {
  return { ...defaultWardMapState(QUESTIONS), ...next };
}

describe("panel mapy oddziałów", () => {
  function renderSidebar(current: WardMapState) {
    const setState = vi.fn();
    render(<WardMapSidebar files={FILES} state={current} setState={setState} />);
    return setState;
  }

  it("zmiana oddziału wybiera cały oddział i jego domyślne „Gdzie rozliczone”", () => {
    const setState = renderSidebar(state());
    fireEvent.change(screen.getByTestId("ward-map-ward"), { target: { value: "ortopedia" } });
    expect(setState).toHaveBeenCalledWith({ question: "ortopedia", rel: "na" });
  });

  it("„Zakres”: cały oddział, potem warianty, na końcu świadczenia JGP", () => {
    renderSidebar(state({ question: "kardiologia" }));
    expect([...screen.getByTestId("ward-map-scope").querySelectorAll("option")].map((o) => o.textContent)).toEqual(["Wszystkie (cały oddział)", "Zawał (OZW)"]);
  });

  it("bez typowych świadczeń nie ma „Gdzie rozliczone”; jedno pytanie oddziału — bez „Zakresu”", () => {
    renderSidebar(state({ question: "ortopedia" }));
    expect(screen.queryByTestId("ward-map-rel")).toBeNull();
    expect(screen.getByTestId("ward-map-scope")).toBeInTheDocument();
  });

  it("„Gdzie rozliczone”: tylko „Na oddziale” i „Wszystkie”, objaśnienie obu opcji", () => {
    renderSidebar(state());
    const rel = screen.getByTestId("ward-map-rel");
    expect([...rel.querySelectorAll("[role=radio]")].map((b) => b.textContent)).toEqual(["Na oddziale", "Wszystkie"]);
    const help = screen.getAllByRole("tooltip").find((t) => t.textContent?.includes("Na oddziale:"));
    expect(help?.textContent).toContain("Wszystkie:");
    expect(help?.textContent).toContain("typowe świadczenia");
  });

  it("wszystkie ustawienia widoczne od razu (bez „Więcej ustawień”); km drogą: korki wyłączone", () => {
    renderSidebar(state({ metric: "km" }));
    expect(screen.getByTestId("ward-map-traffic")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("ward-map-metric")).toBeVisible();
    // Bez „Kogo liczymy”: mapa liczy zawsze pacjentów.
    expect(screen.queryByTestId("ward-map-who")).toBeNull();
    expect(screen.queryByText("Kogo liczymy")).toBeNull();
    expect(screen.queryByText(/Więcej ustawień/)).toBeNull();
  });

  it("pasek nad mapą (komputer): pola w jednej linii, „Przywróć domyślne” wyszarzone bez zmian i przywraca ustawienia", () => {
    const setState = vi.fn();
    const { rerender } = render(<WardMapSidebar files={FILES} state={state()} setState={setState} layout="bar" />);
    expect(screen.getByRole("button", { name: "Przywróć domyślne" })).toBeDisabled();
    expect(screen.getByTestId("ward-map-rel")).toBeInTheDocument();
    // Miara i korki są w linii tytułu karty mapy (`WardTravelControls`), nie w pasku.
    expect(screen.queryByTestId("ward-map-metric")).toBeNull();
    expect(screen.queryByTestId("ward-map-traffic")).toBeNull();
    rerender(<WardMapSidebar files={FILES} state={state({ question: "ortopedia", traffic: "peak" })} setState={setState} layout="bar" />);
    fireEvent.click(screen.getByRole("button", { name: "Przywróć domyślne" }));
    const defaults = defaultWardMapState(QUESTIONS);
    expect(setState).toHaveBeenCalledWith({ question: defaults.question, rel: defaults.rel, metric: "min", traffic: "free", minValue: 1 });
  });

  it("„Min. hospitalizacji”: przelicza po przerwie w pisaniu i po Enter, pilnuje granic, puste pole = 1", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const { rerender } = render(<MinValueInput id="min" value={1} max={300} onChange={onChange} />);
    const input = screen.getByTestId("min");
    fireEvent.change(input, { target: { value: "5" } });
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.change(input, { target: { value: "50" } });
    expect(onChange).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(500); });
    expect(onChange.mock.calls).toEqual([[50]]);
    rerender(<MinValueInput id="min" value={50} max={300} onChange={onChange} />);
    fireEvent.change(input, { target: { value: "999" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith(300);
    rerender(<MinValueInput id="min" value={300} max={300} onChange={onChange} />);
    fireEvent.change(input, { target: { value: "" } });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onChange).toHaveBeenCalledTimes(2);
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(1);
    // Zmiana z zewnątrz („Przywróć domyślne”) wraca do pola.
    rerender(<MinValueInput id="min" value={1} max={300} onChange={onChange} />);
    expect(input).toHaveValue("1");
    vi.useRealTimers();
  });

  it("„Min. hospitalizacji” jest w pasku i w arkuszu; objaśnienie „Zakresu” podaje zakresy umów", () => {
    const questions = { ...QUESTIONS, endo: { ...QUESTIONS.ozw, jLabel: "Endoprotezy nielimitowane", jgp: ["H14"], contracts: ["03.4580.991.02"] } };
    render(<><WardMapSidebar files={FILES} state={state()} setState={vi.fn()} layout="bar" /><WardMapSidebar files={FILES} state={state()} setState={vi.fn()} idPrefix="sheet" />{scopeHelp(questions, "kardiologia")}</>);
    expect(screen.getByTestId("ward-map-min")).toBeInTheDocument();
    expect(screen.getByTestId("sheet-min")).toBeInTheDocument();
    expect(document.body).toHaveTextContent("grupy H14, tylko w zakresach umów 03.4580.991.02");
  });

  it("pasek: przyciski z `actions` na końcu linii, po „Przywróć domyślne” (np. pełny ekran)", () => {
    render(<WardMapSidebar files={FILES} state={state()} setState={vi.fn()} layout="bar" actions={<button type="button">Tryb pełnego ekranu</button>} />);
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons.slice(-2)).toEqual(["Przywróć domyślne", "Tryb pełnego ekranu"]);
  });

  it("arkusz na telefonie: własny przedrostek id pól (panel i arkusz są w DOM naraz)", () => {
    render(<WardMapSidebar files={FILES} state={state()} setState={vi.fn()} idPrefix="ward-map-sheet" />);
    expect(screen.getByTestId("ward-map-sheet-ward")).toBeInTheDocument();
    expect(screen.queryByTestId("ward-map-ward")).toBeNull();
  });

  it("linia tytułu mapy: miara i korki; przy km korki wyłączone", () => {
    const setState = vi.fn();
    const { rerender } = render(<WardTravelControls state={state({ traffic: "peak" })} setState={setState} />);
    fireEvent.click(screen.getByRole("radio", { name: "Km drogą" }));
    expect(setState).toHaveBeenCalledWith({ metric: "km", traffic: "free" });
    rerender(<WardTravelControls state={state({ metric: "km" })} setState={setState} />);
    expect(screen.getByTestId("ward-map-head-traffic")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Objaśnienie: miara i korki" })).toBeInTheDocument();
  });

  it("miara km ustawia ruch bez korków", () => {
    const setState = renderSidebar(state({ traffic: "peak" }));
    fireEvent.click(screen.getByRole("radio", { name: "Km drogą" }));
    expect(setState).toHaveBeenCalledWith({ metric: "km", traffic: "free" });
  });
});

describe("legenda mapy oddziałów", () => {
  it("wariant dla dzieci: oddział dla dzieci i oddział dla dorosłych, który leczy dzieci", () => {
    render(<WardMapLegend question={QUESTIONS.ortopedia_dzieci} state={state({ question: "ortopedia_dzieci" })} reach={null} onClearReach={vi.fn()} />);
    expect(screen.getByText("oddział dla dzieci")).toBeInTheDocument();
    expect(screen.getByText("oddział dla dorosłych, leczy też dzieci")).toBeInTheDocument();
  });

  it("„Na oddziale”: bez szpitali bez oddziału; „Wszystkie”: z nimi", () => {
    const { rerender } = render(<WardMapLegend question={QUESTIONS.kardiologia} state={state()} reach={null} onClearReach={vi.fn()} />);
    expect(screen.queryByText("bez oddziału, rozlicza typowe świadczenia")).toBeNull();
    rerender(<WardMapLegend question={QUESTIONS.kardiologia} state={state({ rel: "all" })} reach={null} onClearReach={vi.fn()} />);
    expect(screen.getByText("bez oddziału, rozlicza typowe świadczenia")).toBeInTheDocument();
  });

  it("zasięg z suwaka: dwa kolory i powrót do skali", () => {
    const clear = vi.fn();
    render(<WardMapLegend question={QUESTIONS.kardiologia} state={state()} reach={30} onClearReach={clear} />);
    expect(screen.getByText("do 30 min")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "× wróć do skali" }));
    expect(clear).toHaveBeenCalled();
  });

  it("tło: pięć stopni skali dojazdu", () => {
    const { container } = render(<WardMapLegend question={QUESTIONS.kardiologia} state={state()} reach={null} onClearReach={vi.fn()} />);
    expect(screen.getByText("Dojazd bez korków")).toBeInTheDocument();
    expect(container.querySelectorAll("i[style*='background']").length).toBeGreaterThanOrEqual(5);
  });
});

describe("wykresy i tabela mapy oddziałów", () => {
  it("rozkład skumulowany: dwie linie z podpisami, suwak ustawia i kasuje próg, pasek skali znika przy progu", () => {
    // „Na oddziale”: połowa do 10 min, reszta 50–60 min. „Wszystkie”: wszyscy do 10 min.
    const na = new Float64Array(DISTRIBUTION_BINS + 1); na[4] = 50; na[27] = 50;
    const all = new Float64Array(DISTRIBUTION_BINS + 1); all[4] = 100;
    const series: DistributionSeries[] = [{ key: "na", label: "Na oddziale", histogram: na, main: true }, { key: "all", label: "Wszystkie", histogram: all, main: false }];
    const onReach = vi.fn();
    const { container, rerender } = render(<TravelDistributionChart series={series} metric="min" label="mieszkańców" reach={null} onReach={onReach} />);
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-label")).toContain("Na oddziale: do 10 min 50,0%");
    expect(slider.getAttribute("aria-label")).toContain("Wszystkie: do 10 min 100,0%");
    expect(container.querySelectorAll("polyline")).toHaveLength(2);
    expect(screen.getByText("Na oddziale")).toBeInTheDocument();
    expect(screen.getByText("Wszystkie")).toBeInTheDocument();
    // Bez liczb na wykresie: wartości pokazuje dymek.
    expect([...container.querySelectorAll("svg text")].some((t) => t.textContent?.match(/\d%$/) && !/^(0|25|50|75|100)%$/.test(t.textContent))).toBe(false);
    const bandBars = () => [...container.querySelectorAll("rect")].filter((r) => r.getAttribute("height") === "5").length;
    expect(bandBars()).toBe(5);
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onReach).toHaveBeenLastCalledWith(46);
    rerender(<TravelDistributionChart series={series} metric="min" label="mieszkańców" reach={10} onReach={onReach} />);
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuetext", "do 10 min: 50,0%");
    expect(bandBars()).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Wyłącz próg ×" }));
    expect(onReach).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(screen.getByRole("slider"), { key: "Escape" });
    expect(onReach).toHaveBeenCalledTimes(3);
  });

  it("rozkład przy symulacji: linia pierwotna bez zmian, „Po zmianie” ciągła w kolorze sygnału, pod wykresem „dziś → po zmianie”", () => {
    const before = new Float64Array(DISTRIBUTION_BINS + 1); before[4] = 100;
    const after = new Float64Array(DISTRIBUTION_BINS + 1); after[4] = 60; after[27] = 40;
    const series: DistributionSeries[] = [{ key: "dzis", label: "Dziś", histogram: before, main: true }, { key: "po", label: "Po zmianie", histogram: after, main: false, change: true }];
    const { container } = render(<TravelDistributionChart series={series} metric="min" label="mieszkańców" reach={null} onReach={() => {}} />);
    const lines = [...container.querySelectorAll("polyline")];
    expect(lines.map((l) => l.getAttribute("stroke"))).toEqual([CHART_COLORS.data, CHART_COLORS.signal]);
    expect(lines.every((l) => !l.hasAttribute("stroke-dasharray"))).toBe(true);
    expect(container.querySelector("p")).toHaveTextContent("DziśPo zmianiedo 45 min: 100,0% → 60,0%");
  });

  it("rozkład w pionie (kolumna obok mapy): minuty w dół, strzałka w dół wydłuża próg, pasek skali pionowy", () => {
    const na = new Float64Array(DISTRIBUTION_BINS + 1); na[4] = 50; na[27] = 50;
    const series: DistributionSeries[] = [{ key: "na", label: "Na oddziale", histogram: na, main: true }];
    const onReach = vi.fn();
    const { container } = render(<TravelDistributionChart series={series} metric="min" label="pacjentów" reach={null} onReach={onReach} orientation="vertical" />);
    const slider = screen.getByRole("slider");
    expect(slider).toHaveAttribute("aria-orientation", "vertical");
    // Pasek skali tła wzdłuż osi minut: pionowe prostokąty szerokości 5.
    expect([...container.querySelectorAll("rect")].filter((r) => r.getAttribute("width") === "5")).toHaveLength(5);
    // Oś minut: 0 u góry, 90+ na dole.
    const minuteY = (text: string) => Number([...container.querySelectorAll("svg text")].find((t) => t.textContent === text)?.getAttribute("y"));
    expect(minuteY("0")).toBeLessThan(minuteY("90+"));
    fireEvent.keyDown(slider, { key: "ArrowDown" });
    expect(onReach).toHaveBeenLastCalledWith(46);
    fireEvent.keyDown(slider, { key: "ArrowUp" });
    expect(onReach).toHaveBeenLastCalledWith(44);
  });

  it("ranking obok mapy: nazwa z województwem i odsetkiem ponad próg, średni dojazd", () => {
    const rows: FarUnit[] = [{ kind: "pw", index: 0, name: "pow. gołdapski", context: "warmińsko-mazurskie", mean: 66.54, max: 81, farShare: 0.995 }];
    const { container } = render(<FarthestUnitsList rows={rows} metric="min" />);
    expect(container.querySelectorAll("li")).toHaveLength(1);
    expect(screen.getByText("pow. gołdapski")).toBeInTheDocument();
    expect(screen.getByText("warmińsko-mazurskie · 99,5% ponad 45 min")).toBeInTheDocument();
    expect(screen.getByText("66,5 min")).toBeInTheDocument();
  });
  it("ranking przy symulacji: średnia przed zmianą, gdy się różni", () => {
    const rows: FarUnit[] = [
      { kind: "gm", index: 0, name: "Ryczywół", context: "pow. obornicki", mean: 56.2, max: 70, farShare: 0.8 },
      { kind: "gm", index: 1, name: "Oborniki", context: "pow. obornicki", mean: 30, max: 40, farShare: 0 },
    ];
    render(<FarthestUnitsList rows={rows} metric="min" before={(kind, index) => (index === 0 ? 24.1 : 30)} />);
    expect(screen.getByText("pow. obornicki · 80,0% ponad 45 min · przed zmianą 24,1 min")).toBeInTheDocument();
    expect(screen.getByText("pow. obornicki · 0,0% ponad 45 min")).toBeInTheDocument();
  });
});

describe("pasek ustawień nad mapą (telefon)", () => {
  it("jedna linia: oddział, zakres, „Gdzie rozliczone”, korki", async () => {
    const { settingsSummary } = await import("@/components/wardMap/WardMapPage");
    expect(settingsSummary(QUESTIONS.kardiologia, state())).toBe("Kardiologia · Na oddziale · bez korków");
    expect(settingsSummary(QUESTIONS.ortopedia_dzieci, state({ question: "ortopedia_dzieci", metric: "km" }))).toBe("Chirurgia urazowo-ortopedyczna · Dla dzieci · km drogą");
  });
});

describe("kolory mapy oddziałów", () => {
  it("tylko kolory z palety DESIGN.md: zasięg = skrajne stopnie skali dojazdu, kropki = wspólne kolory placówek na mapach", async () => {
    const { REACH_IN, REACH_OUT, DOT_FILL } = await import("@/components/wardMap/wardMapColors");
    const { MAP_DOT_COLORS, TRAVEL_COLORS } = await import("@/lib/chartPalette");
    expect([REACH_IN, REACH_OUT]).toEqual([TRAVEL_COLORS[0], TRAVEL_COLORS[4]]);
    expect(DOT_FILL).toEqual({ on: MAP_DOT_COLORS.main, mid: MAP_DOT_COLORS.mid, out: MAP_DOT_COLORS.soft });
  });
});

describe("placówki w grupach (tabela pod mapą)", () => {
  // Wiersz: [świadczeniodawca, typowe na oddziale, typowe poza oddziałem, wszystkie na oddziale, oddziały, flaga].
  const question: WardQuestion = { ...QUESTIONS.kardiologia, rows: [
    [0, 40, 5, 100, [["4100", 40]], 0], [1, 10, 0, 30, [["4100", 10]], 0],
    [2, 0, 12, 0, [["4580", 12]], 0], [3, 0, 0, 0, [], 0],
  ] };

  it("z oddziałem: wszystkie hospitalizacje oddziału; bez oddziału: typowe świadczenia; puste wiersze pominięte", () => {
    expect(facilityStats(question)).toEqual([{ group: "on", count: 2, value: 130 }, { group: "out", count: 1, value: 12 }]);
  });

  it("filtr „Min. hospitalizacji” zmienia liczby grup", () => {
    expect(facilityStats(question, 31)).toEqual([{ group: "on", count: 1, value: 100 }]);
    // Świadczenia „Na oddziale”: o pozycji na mapie decyduje liczba na oddziale (3), nie suma (23).
    const services: WardQuestion = { ...question, jLabel: "Zabiegi", rows: [[0, 3, 20, 100, [], 0]] };
    expect(facilityStats(services, 10, "na")).toEqual([]);
    expect(facilityStats(services, 10, "all")).toEqual([{ group: "on", count: 1, value: 23 }]);
  });

  it("tabela: grupy, łącznie; przy „Na oddziale” grupa bez oddziału przygaszona z dopiskiem", () => {
    render(<FacilityStatsTable question={question} stats={facilityStats(question)} rel="na" valueLabel="Hospitalizacje" />);
    const rows = screen.getAllByRole("row").map((row) => row.textContent);
    expect(rows).toEqual(["PlacówkiLiczbaHospitalizacje% hosp.", "szpital z oddziałem213091,5%", "bez oddziału, rozlicza typowe świadczenianie na mapie przy „Na oddziale”1128,5%", "Łącznie3142100%"]);
  });

  it("panel w rogu mapy: pokazuje go najechanie i fokus, kliknięcie nie przypina, zjechanie i Esc chowają", () => {
    vi.useFakeTimers();
    render(<MapCornerPanel label="Placówki" title="Placówki w 2025 r." help="pomoc"><p>treść</p></MapCornerPanel>);
    const toggle = screen.getByRole("button", { name: "Placówki" });
    const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    fireEvent.click(toggle);
    expect(screen.queryByText("treść")).toBeNull();
    fireEvent.pointerEnter(toggle);
    const card = screen.getByRole("region", { name: "Placówki w 2025 r." });
    // Przejście z przycisku na kartę jej nie chowa.
    fireEvent.pointerLeave(toggle); wait(50); fireEvent.pointerEnter(card); wait(500);
    expect(screen.getByText("treść")).toBeInTheDocument();
    fireEvent.pointerLeave(card); wait(500);
    expect(screen.queryByText("treść")).toBeNull();
    fireEvent.focus(toggle);
    expect(screen.getByText("treść")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("treść")).toBeNull();
    vi.useRealTimers();
  });
});
