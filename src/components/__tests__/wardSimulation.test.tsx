/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReceiversTable, SimulationBar, SimulationDialog } from "@/components/wardMap/WardSimulation";
import type { WardBase, WardQuestion, WardQuestionsFile } from "@/lib/wardMap";
import type { ClosureImpact } from "@/lib/wardSimulation";

vi.mock("@mantine/core", () => ({ Portal: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

afterEach(cleanup);

const PORODY: WardQuestion = { label: "Gdzie są porodówki", ward: "porody", wardLabel: "Porody", rel: "na", profile: [0, 0, 0, 0, 0, 1, 0, 0], rows: [] };
const FILES: WardQuestionsFile = {
  version: 1, year: 2025, wardNames: {}, questions: { porody: PORODY },
  providers: [["SZPITAL POWIATOWY W KRASNYMSTAWIE", "KRASNYSTAW", "03", "03|2"], ["SZPITAL W ZAMOŚCIU", "ZAMOŚĆ", "03", "03|1"]],
};
const GROUP = { groups: [5], label: "kobiety 18–44", pct: 92, share: new Float32Array([1]), unit: "porodów" };
const IMPACT: ClosureImpact = {
  group: GROUP, moved: 612, sameAddress: 0, closedCities: ["Krasnystaw"], affected: 8300, expected: 540,
  before: 12.4, after: 31.6, beforePeak: 14, afterPeak: 36.2, newFar: 420, newFarPeak: 1100,
  gminy: [{ gmina: 0, people: 2100, before: 9, after: 34 }], worst: { gmina: 0, people: 2100, before: 9, after: 34 },
  receivers: [{ place: 0, name: "SZPITAL W ZAMOŚCIU", city: "Zamość", current: 1500, added: 400, sameAddress: false, beds: 40 },
    { place: 1, name: "SZPITAL W CHEŁMIE", city: "Chełm", current: 900, added: 212, sameAddress: false, beds: 30 }],
};
const dialog = (impact: ClosureImpact, extra: Partial<Parameters<typeof SimulationDialog>[0]> = {}) => render(<SimulationDialog impact={impact} question={PORODY}
  closures={[{ provider: "03|2", ward: "porody", place: null }]} files={FILES} base={{ gminy: [{ name: "Krasnystaw" }], places: [] } as unknown as WardBase} onClose={() => {}} onUndo={() => {}} {...extra} />);

describe("symulacja: pasek nad mapą", () => {
  it("bez zamknięć nic nie pokazuje", () => {
    const { container } = render(<SimulationBar closures={[]} files={FILES} onRemove={() => {}} onSummary={() => {}} onClear={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("chip na zamknięcie (✕ cofa je), „Podsumowanie”, „Wyczyść”", () => {
    const onRemove = vi.fn(), onSummary = vi.fn(), onClear = vi.fn();
    render(<SimulationBar closures={[{ provider: "03|2", ward: "porody", place: null }, { provider: "03|1", ward: null, place: null }]} files={FILES} onRemove={onRemove} onSummary={onSummary} onClear={onClear} />);
    expect(screen.getByRole("button", { name: "Cofnij zamknięcie: SZPITAL POWIATOWY W KRASNYMSTAWIE · porody" })).toHaveTextContent("(Krasnystaw) · porody");
    fireEvent.click(screen.getByRole("button", { name: "Cofnij zamknięcie: SZPITAL W ZAMOŚCIU · cały szpital" }));
    expect(onRemove).toHaveBeenCalledWith({ provider: "03|1", ward: null, place: null });
    fireEvent.click(screen.getByRole("button", { name: "Podsumowanie" }));
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść" }));
    expect(onSummary).toHaveBeenCalled();
    expect(onClear).toHaveBeenCalled();
  });
});

describe("symulacja: okno podsumowania", () => {
  it("tytuł, zdanie, 4 liczby i punkty „W skrócie”", () => {
    dialog(IMPACT);
    expect(screen.getByRole("dialog", { name: "Bez: porody · SZPITAL POWIATOWY W KRASNYMSTAWIE" })).toBeInTheDocument();
    expect(screen.getByText(/^Dalej do/)).toHaveTextContent("Dalej do najbliższego oddziału (porody) będzie miało 8300 osób — kobiety 18–44.");
    const kpis = [...document.querySelectorAll("dl > div")].map((d) => d.textContent);
    expect(kpis).toEqual([
      "Porodów do przeniesienia6122025 · Krasnystaw",
      "Ich dojazd, średnio12 → 32 minw szczycie 14 → 36 min",
      "Ponad 45 min po zmianie420osób; w szczycie 1100",
      "Przejmie najwięcej+400Zamość",
    ]);
    const points = screen.getByRole("region", { name: "W skrócie" });
    expect(points).toHaveTextContent("Kogo dotyczy: 8300 osób (kobiety 18–44)");
    expect(points).toHaveTextContent("mniej więcej tyle, ile miał oddział");
    expect(points).toHaveTextContent("Najbardziej odczuje: gmina Krasnystaw (9 → 34 min).");
    expect(points).not.toHaveTextContent("Dokąd pojadą");
  });
  it("ten sam adres: nikt nie ma dalej, oddział pod tym adresem przejmie pacjentów", () => {
    dialog({ ...IMPACT, affected: 0, sameAddress: 612, worst: null, gminy: [], receivers: [{ ...IMPACT.receivers[0], name: "OŚRODEK KARDIOLOGII", added: 612, current: 300, sameAddress: true }] });
    expect(screen.getByText(/Pod tym samym adresem/)).toHaveTextContent("Pod tym samym adresem zostaje porody innego podmiotu (OŚRODEK KARDIOLOGII). Nikt nie ma dalej");
    expect(screen.getByText("Przejmie oddział pod tym samym adresem").parentElement).toHaveTextContent("+612+204% obciążenia");
  });
  it("brak hospitalizacji w pytaniu; kilka zmian w tytule; przyciski", () => {
    const onClose = vi.fn(), onUndo = vi.fn();
    dialog({ ...IMPACT, moved: 0, affected: 0, receivers: [] }, { closures: [{ provider: "03|2", ward: "kardiologia", place: null }, { provider: "03|1", ward: null, place: null }], onClose, onUndo });
    expect(screen.getByRole("dialog", { name: "Symulacja: 2 zmiany" })).toBeInTheDocument();
    expect(screen.getByText(/nie mają w 2025 r\./)).toHaveTextContent("w pytaniu „Gdzie są porodówki”. Wybierz inny oddział w panelu.");
    expect(document.querySelector("dl")).toBeNull();
    expect(screen.getByRole("button", { name: "Zobacz na mapie" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Cofnij zmianę" }));
    expect(onUndo).toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
  it("zamknięcie pod jednym adresem: adres w pasku i w nagłówku okna", () => {
    const places = [{ label: "Sanatoryjna 34, Kowanówko" }] as unknown as WardBase["places"];
    render(<SimulationBar closures={[{ provider: "03|2", ward: "porody", place: 0 }]} files={FILES} places={places} onRemove={() => {}} onSummary={() => {}} onClear={() => {}} />);
    expect(screen.getByRole("region", { name: "Symulacja" })).toHaveTextContent("(Sanatoryjna 34, Kowanówko) · porody");
    cleanup();
    dialog(IMPACT, { closures: [{ provider: "03|2", ward: null, place: 0 }], base: { gminy: [{ name: "Krasnystaw" }], places } as unknown as WardBase });
    expect(screen.getByText("Symulacja zamknięcia · Sanatoryjna 34, Kowanówko")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Bez: szpital · SZPITAL POWIATOWY W KRASNYMSTAWIE" })).toBeInTheDocument();
  });
  it("tabela „Dokąd pojadą”: miasto, łóżka, dziś, przybędzie", () => {
    render(<ReceiversTable impact={IMPACT} />);
    expect([...document.querySelectorAll("tbody tr")].map((r) => r.textContent)).toEqual([
      "ZamośćSZPITAL W ZAMOŚCIU4048 na łóżko po zmianie1500+400+27%",
      "ChełmSZPITAL W CHEŁMIE3037 na łóżko po zmianie900+212+24%",
    ]);
  });
});
