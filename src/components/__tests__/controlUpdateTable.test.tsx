/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render as baseRender, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ControlUpdateTable, type ControlRow } from "@/components/articles/ControlUpdateTable";

// Mantine czyta preferowany motyw z `matchMedia` i obserwuje rozmiar elementów; jsdom nie ma ani jednego, ani drugiego.
window.matchMedia ??= ((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as typeof window.matchMedia;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
// Lista wyboru grup (Mantine `Select`, telefon) wymaga MantineProvider, jak w layout.tsx.
const render = (node: ReactNode) => baseRender(<MantineProvider>{node}</MantineProvider>);

afterEach(cleanup);

const row = (anchor: string, group: string, label: string): ControlRow => ({
  anchor, label, city: "Miasto", group, groupName: `Grupa ${group}`, groupSize: 2, period: "1.01.2026 – 2.02.2026", days: "32 dni", reason: "Powód", amount: "100",
});
const rows = [row("k1", "a", "Szpital A"), row("k2", "a", "Szpital B"), row("k3", "b", "Apteka C")];
const filters = [{ id: "a", name: "Grupa a", count: 2 }, { id: "b", name: "Grupa b", count: 1 }];

describe("ControlUpdateTable", () => {
  it("kolumny: nazwa, czas kontroli, powód, kwota z jednostką; grupa przy nazwie", () => {
    render(<ControlUpdateTable rows={rows} filters={filters} unit="tys. zł" />);
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Nazwa", "Czas kontroli", "Powód", "Kwota (tys. zł)"]);
    expect(screen.getByRole("rowheader", { name: /Szpital A/ })).toHaveTextContent("Grupa a · 2");
  });

  it("kliknięcie wiersza = kliknięcie linku do podsumowania (kotwica)", () => {
    render(<ControlUpdateTable rows={rows} filters={filters} unit="tys. zł" />);
    const link = screen.getByRole("link", { name: "Apteka C" });
    expect(link).toHaveAttribute("href", "#k3");
    const clicked = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", clicked);
    fireEvent.click(within(screen.getByRole("row", { name: /Apteka C/ })).getByText("Powód"));
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("chip zawęża tabelę do podobnych kontroli, drugie kliknięcie wraca do wszystkich", () => {
    render(<ControlUpdateTable rows={rows} filters={filters} unit="tys. zł" />);
    const chip = screen.getByRole("button", { name: "Grupa a (2)" });
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);
    fireEvent.click(chip);
    expect(screen.getAllByRole("rowheader")).toHaveLength(3);
  });
});
