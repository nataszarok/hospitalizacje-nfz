/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FarthestUnitsTable, TravelDistributionChart, WardMapLegend } from "@/components/wardMap/WardMapCharts";
import { WardMapSidebar } from "@/components/wardMap/WardMapSidebar";
import { DISTRIBUTION_BINS, type FarUnit, type TravelSummary, type WardQuestion, type WardQuestionsFile } from "@/lib/wardMap";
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
  Autocomplete: ({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) => <input data-testid={id} value={value} onChange={(e) => onChange(e.target.value)} />,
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
    render(<WardMapSidebar files={FILES} state={current} setState={setState} base={null} table={null} matches={[]} onPick={vi.fn()} />);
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

  it("km drogą: korki wyłączone; licznik zmienionych ustawień przy „Więcej ustawień”", () => {
    renderSidebar(state({ metric: "km", who: "pat" }));
    expect(screen.getByTestId("ward-map-traffic")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/2 zmienione/)).toBeInTheDocument();
  });

  it("miara km ustawia ruch bez korków", () => {
    const setState = renderSidebar(state({ traffic: "peak" }));
    fireEvent.click(screen.getByRole("radio", { name: "Km drogą" }));
    expect(setState).toHaveBeenCalledWith({ metric: "km", traffic: "free" });
  });
});

describe("legenda mapy oddziałów", () => {
  it("wariant dla dzieci: oddział dla dzieci i oddział dla dorosłych, który leczy dzieci", () => {
    render(<WardMapLegend question={QUESTIONS.ortopedia_dzieci} state={state({ question: "ortopedia_dzieci" })} />);
    expect(screen.getByText("oddział dla dzieci")).toBeInTheDocument();
    expect(screen.getByText("oddział dla dorosłych, leczy też dzieci")).toBeInTheDocument();
  });

  it("„Poza” przy pytaniu o oddział: tylko szpitale bez oddziału", () => {
    render(<WardMapLegend question={QUESTIONS.kardiologia} state={state({ rel: "poza" })} />);
    expect(screen.queryByText("szpital z oddziałem")).toBeNull();
    expect(screen.getByText("bez oddziału, rozlicza typowe świadczenia")).toBeInTheDocument();
  });

  it("tło: pięć stopni skali dojazdu albo „Kto dokąd”", () => {
    const { container, rerender } = render(<WardMapLegend question={QUESTIONS.kardiologia} state={state()} />);
    expect(screen.getByText("Dojazd bez korków")).toBeInTheDocument();
    expect(container.querySelectorAll("i[style*='background']").length).toBeGreaterThanOrEqual(5);
    rerender(<WardMapLegend question={QUESTIONS.kardiologia} state={state({ background: "catch" })} />);
    expect(screen.getByText("Kto dokąd")).toBeInTheDocument();
  });
});

describe("wykresy i tabela mapy oddziałów", () => {
  it("rozkład skumulowany: opis z odsetkami na progach skali", () => {
    // Połowa do 10 min, reszta 50–60 min.
    const histogram = new Float64Array(DISTRIBUTION_BINS + 1); histogram[4] = 50; histogram[27] = 50;
    const summary: TravelSummary = { gminy: [], powiaty: [], bands: [50, 0, 0, 0, 50], total: 100, mean: 30, far: 50, histogram };
    render(<TravelDistributionChart summary={summary} metric="min" label="mieszkańcy" />);
    const label = screen.getByRole("img").getAttribute("aria-label") ?? "";
    expect(label).toContain("do 10 min 50,0%");
    expect(label).toContain("ponad 45 min 50,0% mieszkańcy");
  });

  it("ranking: przyklejone nagłówki, kolumna „Najdalej” znika pierwsza (DESIGN.md 7.1)", () => {
    const rows: FarUnit[] = [{ kind: "pw", index: 0, name: "pow. gołdapski", context: "warmińsko-mazurskie", mean: 66.54, max: 81, farShare: 0.995 }];
    const { container } = render(<FarthestUnitsTable rows={rows} level="pw" metric="min" who="all" />);
    expect(container.querySelector("table")).toHaveClass("sticky-head");
    expect(screen.getByText("Najdalej (min)")).toHaveClass("col-p2");
    expect(screen.getByText("66,5")).toBeInTheDocument();
    expect(screen.getByText("99,5%")).toBeInTheDocument();
  });
});
