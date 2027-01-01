/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { CompactPhone } from "@/components/CompactPhone";
import { FinanceStackBars } from "@/components/finance/FinanceStackBars";
import { FinanceTreemap } from "@/components/finance/FinanceTreemap";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
import { FinanceYearLines } from "@/components/finance/FinanceYearLines";
import { CHART_COLORS } from "@/lib/chartPalette";
import { formatPln } from "@/lib/formatters";
import { PHONE_QUERY } from "@/lib/useMediaQuery";

// Zwarty układ telefonu (`CompactPhone`): zmienia wspólne wykresy tylko w środku znacznika i tylko na telefonie.
const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const originalMatchMedia = window.matchMedia;
let phone = true;
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 305 });
  window.matchMedia = ((query: string) => ({
    matches: phone && query === PHONE_QUERY, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});
afterAll(() => {
  if (width) Object.defineProperty(HTMLElement.prototype, "clientWidth", width);
  window.matchMedia = originalMatchMedia;
});
beforeEach(() => { phone = true; });
afterEach(cleanup);

// Arkusz dymka stoi w portalu Mantine.
const outside = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);
const inside = (node: ReactNode) => outside(<CompactPhone>{node}</CompactPhone>);

const steps = [
  { key: "leczenie", label: "Wynik z leczenia i innych usług", delta: -10e6, from: 0, to: -10e6 },
  { key: "dotacje", label: "Pozostałe przychody operacyjne", delta: 16e6, from: -10e6, to: 6e6 },
];
const waterfall = (tone?: "result", total = 6e6) => <FinanceWaterfall steps={steps} total={total} totalLabel="Wynik netto 2025" totalVerb="Przychody minus koszty"
  label="Wynik" format={formatPln} tone={tone} shortLabels={{ leczenie: "Leczenie i inne usługi" }} shortTotal="Razem" />;
const colors = () => within(screen.getByRole("list", { name: "Wynik" })).getAllByRole("listitem")
  .map((row) => row.querySelector<HTMLElement>("[class*=waterfallBar]")?.style.background ?? row.innerHTML);

describe("CompactPhone: wodospad", () => {
  it("krótkie nazwy tylko w środku znacznika i tylko na telefonie", () => {
    inside(waterfall());
    expect(screen.getByRole("list", { name: "Wynik" })).toHaveTextContent("Leczenie i inne usługi");
    expect(screen.getByRole("list", { name: "Wynik" })).toHaveTextContent("Razem");
    cleanup();
    outside(waterfall());
    expect(screen.getByRole("list", { name: "Wynik" })).toHaveTextContent("Wynik z leczenia i innych usług");
    cleanup();
    phone = false;
    inside(waterfall());
    expect(screen.getByRole("list", { name: "Wynik" })).toHaveTextContent("Wynik netto 2025");
  });

  it("arkusz dymka otwiera `click`, nie fokus; poza znacznikiem fokus działa jak dotąd", () => {
    inside(waterfall());
    const row = () => within(screen.getByRole("list", { name: "Wynik" })).getAllByRole("listitem")[0];
    fireEvent.focus(row());
    fireEvent.mouseEnter(row());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(row());
    expect(screen.getByRole("dialog")).toHaveTextContent("Wynik z leczenia i innych usług");
    cleanup();
    outside(waterfall());
    fireEvent.focus(row());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("`tone=\"result\"`: plus błękitem, minus i ujemna suma kolorem straty; domyślnie bez koloru straty", () => {
    phone = false;
    outside(waterfall("result"));
    const plus = colors();
    cleanup();
    outside(waterfall("result", -6e6));
    const loss = colors();
    cleanup();
    outside(waterfall());
    const growth = colors();
    const css = (color: string) => { const el = document.createElement("i"); el.style.background = color; return el.style.background; };
    expect(plus).toEqual([css(CHART_COLORS.signal), css(CHART_COLORS.data), css(CHART_COLORS.dataStrong)]);
    expect(loss[2]).toBe(css(CHART_COLORS.signal));
    expect(growth).not.toContain(css(CHART_COLORS.signal));
  });
});

describe("CompactPhone: mapa kosztów, lata, słupki", () => {
  const items = [
    { key: "a", label: "Wynagrodzenia", value: 90, color: "#000", dark: true },
    { key: "b", label: "Podatki, towary i pozostałe", short: "Podatki, pozostałe", value: 2, color: "#ccc", dark: false },
  ];
  it("pola bez podpisu są na liście pod mapą, krótką nazwą", async () => {
    inside(<FinanceTreemap items={items} format={(v) => `${v} zł`} label="Struktura" />);
    expect((await screen.findByText("Podatki, pozostałe")).closest("li")).toHaveTextContent("Podatki, pozostałe2 zł2%");
    cleanup();
    outside(<FinanceTreemap items={items} format={(v) => `${v} zł`} label="Struktura" />);
    await screen.findByRole("listitem", { name: /^Wynagrodzenia/ });
    expect(screen.queryByText("Podatki, pozostałe")).not.toBeInTheDocument();
  });

  const rows = [
    { key: "2024", revenue: 900e6, costs: 912e6, net: -12e6, margin: -0.013 },
    { key: "2025", revenue: 1.2e9, costs: 1.196e9, net: 4e6, margin: 0.003 },
  ];
  const lines = <FinanceYearLines rows={rows} selected="2025" format={formatPln} label="Przychody i koszty" />;
  it("wynik lat w jednej jednostce; jednostka w nazwie wiersza, gdy oś ma inną", () => {
    const { container } = inside(lines);
    expect(screen.getByText("wynik mln zł")).toBeInTheDocument();
    expect([...container.querySelectorAll("[class*=result] b")].map((b) => b.textContent)).toEqual(["−12,0", "+4,0"]);
    cleanup();
    outside(lines);
    expect(screen.queryByText("wynik mln zł")).not.toBeInTheDocument();
  });

  it("suma nad słupkiem w jednostce osi", () => {
    const bars = <FinanceStackBars rows={[{ key: "2024", total: 60.3e6, values: [60.3e6] }, { key: "2025", total: 70.2e6, values: [70.2e6] }]}
      parts={[{ key: "a", label: "Razem", color: "#000" }]} selected="2025" format={formatPln} label="Zobowiązania" />;
    inside(bars);
    expect(screen.getByText("70,2")).toBeInTheDocument();
    cleanup();
    outside(bars);
    expect(screen.queryByText("70,2")).not.toBeInTheDocument();
  });
});
