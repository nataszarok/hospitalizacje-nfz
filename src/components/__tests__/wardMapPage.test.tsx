/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WardMapPage } from "@/components/wardMap/WardMapPage";
import { decodeWardBase, type WardQuestion, type WardTableFile } from "@/lib/wardMap";
import type { WardMapState } from "@/lib/wardMapUrlState";

// Zmiana oddziału: mapa zostaje na stronie (ten sam komponent), z poprzednimi liczbami, aż wczyta się tabela dojazdu nowego.
const mock = vi.hoisted(() => ({ mounts: 0, tables: new Map<string, (file: unknown) => void>(), setState: null as null | ((next: object) => void) }));

vi.mock("@/lib/staticData", () => ({
  loadWardBase: async () => base, loadWardQuestions: async () => ({ version: 1, year: 2025, wardNames: {}, providers: [["SZPITAL A", "WARSZAWA", "07", "07|1"]], questions: QUESTIONS }),
  loadWardTable: (id: string) => new Promise((resolve) => mock.tables.set(id, resolve)), loadWardFar: vi.fn(),
}));
vi.mock("@/components/wardMap/WardLeafletMap", async () => {
  const { useEffect } = await import("react");
  return { WardLeafletMap: ({ data, pending, topOverlay }: { data: { question: WardQuestion }; pending?: string | null; topOverlay?: (reset: ReactNode) => ReactNode }) => {
    useEffect(() => { mock.mounts += 1; }, []);
    return <div data-testid="map" data-pending={pending ?? ""}>{data.question.label}{topOverlay?.(<button type="button">Cała Polska</button>)}</div>;
  } };
});
vi.mock("@/components/wardMap/WardMapSidebar", () => ({
  WardMapSidebar: ({ state, setState }: { state: WardMapState; setState: (next: object) => void }) => { mock.setState = setState; return <p data-testid="panel">{state.question}</p>; },
  WardTravelControls: () => null,
}));
vi.mock("@/components/wardMap/WardMapCharts", () => ({
  FacilityStatsTable: () => null, FarthestUnitsList: () => null, TravelDistributionChart: () => null, WardMapLegend: () => null,
  WardMapNote: () => null,
  MapCornerPanel: ({ label, actions }: { label: string; actions?: ReactNode }) => <div>{label}{actions}</div>,
}));
vi.mock("@/components/InfoTip", () => ({ InfoTip: () => null, HelpLines: () => null }));
vi.mock("@mantine/core", () => ({ SegmentedControl: () => null }));

const question = (label: string, ward: string): WardQuestion => ({ label, ward, wardLabel: label, rel: "na", profile: [1, 1, 1, 1, 1, 1, 1, 1], rows: [[0, 100, 0, 120, [], 0]] });
const QUESTIONS = { kardiologia: question("Gdzie jest kardiologia", "kardiologia"), neurologia: question("Gdzie jest neurologia", "neurologia") };
const cell = Buffer.alloc(11); cell.writeUInt16LE(2500, 0); cell.writeUInt16LE(1650, 2); cell.writeUInt8(2, 4); cell.writeUInt32LE(1000, 7);
const RINGS = [[[190000, 520000, 10, 0, 0, 10]]];
const base = decodeWardBase({
  version: 1, source: "test", nCells: 1, cells: cell.toString("base64"), country: RINGS[0].map((ring) => [ring]), regions: [RINGS],
  gminy: [["1465011", "Warszawa", 0, 1000, [125, 125, 125, 125, 125, 125, 125, 125], RINGS]], powiaty: [["1465", "Warszawa", RINGS]], places: [[21, 52.2, "Szpitalna 1", "SZPITAL A"]],
});
const tableFile = (minutes: number): WardTableFile => ({
  version: 1, K: 1, places: [0], sites: [[0, 0, 1, 0, 30]], near: Buffer.from([0, 0, minutes, minutes, minutes]).toString("base64"),
});

afterEach(() => { cleanup(); mock.tables.clear(); window.history.replaceState(null, "", "/"); });

describe("strona mapy oddziałów", () => {
  it("przy zmianie oddziału mapa nie znika: pokazuje poprzedni, przygaszony, potem zmienia się raz", async () => {
    render(<WardMapPage />);
    await act(async () => {});
    await act(async () => { mock.tables.get("kardiologia")!(tableFile(12)); });
    expect(screen.getByTestId("map")).toHaveTextContent("Gdzie jest kardiologia");
    expect(screen.getByText("12,0 min")).toBeInTheDocument();

    await act(async () => { mock.setState!({ question: "neurologia" }); });
    // Panel pokazuje nowy wybór od razu; mapa i liczby zostają do wczytania danych.
    expect(screen.getByTestId("panel")).toHaveTextContent("neurologia");
    expect(screen.getByTestId("map")).toHaveTextContent("Gdzie jest kardiologia");
    expect(screen.getByTestId("map")).toHaveAttribute("data-pending", "Gdzie jest neurologia");
    expect(screen.getByText("12,0 min")).toBeInTheDocument();

    await act(async () => { mock.tables.get("neurologia")!(tableFile(31)); });
    expect(screen.getByTestId("map")).toHaveTextContent("Gdzie jest neurologia");
    expect(screen.getByTestId("map")).toHaveAttribute("data-pending", "");
    expect(screen.getByText("31,0 min")).toBeInTheDocument();
    expect(mock.mounts).toBe(1);
  });

  it("pełny ekran: liczby nagłówka stoją nad mapą, zakładki działu wracają po wyjściu", async () => {
    render(<WardMapPage />);
    await act(async () => {});
    await act(async () => { mock.tables.get("kardiologia")!(tableFile(12)); });
    expect(screen.getByRole("tab", { name: "Mapa oddziałów" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Mapa szpitali" })).toHaveAttribute("href", "/szpitale?widok=mapa");
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Tryb pełnego ekranu" })[0]); });
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByText("12,0 min")).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Zakończ tryb pełnego ekranu" })[0]); });
    expect(screen.getByRole("tab", { name: "Mapa oddziałów" })).toBeInTheDocument();
  });

  it("„Min. hospitalizacji” w adresie: mapa bez małych placówek, próg w dopisku boksu", async () => {
    window.history.replaceState(null, "", "/?min=60");
    render(<WardMapPage />);
    await act(async () => {});
    await act(async () => { mock.tables.get("kardiologia")!(tableFile(12)); });
    expect(screen.getByText("min. 60 hospitalizacji w 2025")).toBeInTheDocument();
  });
});
