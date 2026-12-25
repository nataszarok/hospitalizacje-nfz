/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { StayTab } from "@/components/StayTab";
import type { ReferencePayload, StayRow } from "@/lib/types";

const react = vi.fn(async (plot: HTMLElement) => { Object.assign(plot, { on: () => {}, removeAllListeners: () => {} }); });
vi.mock("plotly.js-dist-min", () => ({ default: { react: (...args: unknown[]) => react(...(args as [HTMLElement])), restyle: vi.fn() } }));
afterEach(() => { cleanup(); react.mockClear(); });
vi.mock("@mantine/core", () => ({
  SegmentedControl: ({ value }: { value: string }) => <div data-testid="segmented-control">{value}</div>,
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
}));

const reference: ReferencePayload = {
  analysisYear: "2025", defaultProductCode: "P1", products: [{ code: "P1", jgpCode: "A01", name: "Grupa", label: "A01 — Grupa" }],
  regions: [{ owNfz: "07", name: "Mazowieckie" }], cities: ["WARSZAWA"], durations: ["0 dni", "1-2 dni"],
};
const row = (nip: string, hospitalizations: number, stay: number): StayRow => ({
  owNfz: "07", nip, productCode: "P1", providerName: `Szpital ${nip}`, city: "WARSZAWA", voivodeship: "Mazowieckie", population: 1_000_000,
  hospitalizations, stayHospitalizations: stay,
});
type Trace = { mode: string; x?: number[]; y?: number[]; hovertemplate?: string };
type Layout = { annotations: { text: string }[]; xaxis: { title: { text: string } }; yaxis: { title: { text: string } } };

async function draw(durations: string[]) {
  render(<StayTab reference={reference} data={{ rows: [row("1", 100, 40), row("2", 300, 20)] }} durations={durations}
    loading={false} error={null} selectedProducts={["P1"]} axisMode="total" setAxisMode={() => {}} highlightAreas={[]}
    displayMode="combined" setDisplayMode={() => {}} />);
  await waitFor(() => expect(react).toHaveBeenCalled());
  const [, traces, layout] = react.mock.calls.at(-1) as unknown as [HTMLElement, Trace[], Layout];
  return { points: traces.find((trace) => trace.mode === "markers" && trace.hovertemplate)!, layout };
}

describe("StayTab — udział pobytów wybranej długości", () => {
  it("oś X: hospitalizacje, oś Y: udział wybranych przedziałów, średnia ważona", async () => {
    const { points, layout } = await draw(["0 dni"]);
    expect(points.x).toEqual([100, 300]);
    expect(points.y).toEqual([40, 20 / 3]);
    expect(layout.xaxis.title.text).toContain("Liczba hospitalizacji");
    expect(layout.yaxis.title.text).toContain("Pobyty 0 dni (%)");
    // (40 + 20) / 400 = 15%.
    expect(layout.annotations.map((a) => a.text)).toEqual(["średnia: 15,0%"]);
    expect(points.hovertemplate).toContain("Pozostałe pobyty");
  });

  it("wybór przedziałów w panelu zmienia podpis osi Y i kolumnę tabeli", async () => {
    const { layout } = await draw(["0 dni", "1-2 dni"]);
    expect(layout.yaxis.title.text).toContain("Pobyty 0 dni, 1-2 dni (%)");
    expect(screen.getByRole("columnheader", { name: /Pobyty 0 dni, 1-2 dni/ })).toBeTruthy();
  });
});
