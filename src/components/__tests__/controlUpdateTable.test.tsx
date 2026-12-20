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

const row = (anchor: string, group: string, label: string, amountPln: number, amount: string): ControlRow => ({
  anchor, label, city: "Miasto", group, groupName: `Grupa ${group}`, groupSize: 2, period: "1.01.2026 – 2.02.2026", days: "32 dni", reason: "Powód", amountPln, amount,
});
const rows = [
  row("k1", "a", "Szpital A", 1_196_172, "1,2 mln zł"),
  row("k2", "a", "Szpital B", 320_000, "320 tys. zł"),
  row("k3", "b", "Apteka C", 53_384, "53 tys. zł"),
];
const props = { rows, filters: [{ id: "a", name: "Grupa a", count: 2 }, { id: "b", name: "Grupa b", count: 1 }], threshold: 300_000, thresholdLabel: "300 tys. zł" };

describe("ControlUpdateTable", () => {
  it("pod czasem kontroli okres badany; pod powodem rozliczenia JGP z linkami do kart grup", () => {
    const jgpRow: ControlRow = { ...rows[0], study: "2023 r.", jgp: { amount: "6,1 mln zł", links: [
      { code: "H31E", href: "/jgp/H31E?osrodek=07%7C1&rok=2023" }, { code: "H31F", href: "/jgp/H31F?osrodek=07%7C1&rok=2023" },
    ] } };
    render(<ControlUpdateTable {...props} rows={[jgpRow, ...rows.slice(1)]} />);
    const tableRow = screen.getByRole("row", { name: /Szpital A/ });
    expect(tableRow).toHaveTextContent("okres badany: 2023 r.");
    expect(tableRow).toHaveTextContent("Szpital rozliczył w H31E, H31F: 6,1 mln zł");
    expect(within(tableRow).getByRole("link", { name: "H31F" })).toHaveAttribute("href", "/jgp/H31F?osrodek=07%7C1&rok=2023");
    expect(screen.getByRole("row", { name: /Szpital B/ })).not.toHaveTextContent("okres badany");
  });

  it("kolumny: nazwa, czas kontroli, powód, kwota (jednostka w komórce); grupa przy nazwie", () => {
    render(<ControlUpdateTable {...props} />);
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Nazwa", "Czas kontroli", "Powód", "Kwota"]);
    expect(screen.getByRole("row", { name: /Szpital A/ })).toHaveTextContent("1,2 mln zł");
    expect(screen.getByRole("rowheader", { name: /Szpital A/ })).toHaveTextContent("Grupa a · 2");
  });

  it("kliknięcie wiersza = kliknięcie linku do podsumowania (kotwica)", () => {
    render(<ControlUpdateTable {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Pokaż wszystkie (3)" }));
    const link = screen.getByRole("link", { name: "Apteka C" });
    expect(link).toHaveAttribute("href", "#k3");
    const clicked = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", clicked);
    fireEvent.click(within(screen.getByRole("row", { name: /Apteka C/ })).getByText("Powód"));
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("chip zawęża tabelę do podobnych kontroli, drugie kliknięcie wraca do wszystkich", () => {
    render(<ControlUpdateTable {...props} />);
    const chip = screen.getByRole("button", { name: "Grupa a (2)" });
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);
    fireEvent.click(chip);
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);
  });

  it("startuje zwinięta do kontroli powyżej progu; przycisk pokazuje i zwija resztę", () => {
    render(<ControlUpdateTable {...props} />);
    expect(screen.getAllByRole("rowheader").map((cell) => cell.querySelector("a")?.textContent)).toEqual(["Szpital A", "Szpital B"]);
    expect(screen.getByText("Kontrole z kwotą powyżej 300 tys. zł: 2 z 3")).toBeInTheDocument();
    const more = screen.getByRole("button", { name: "Pokaż wszystkie (3)" });
    fireEvent.click(more);
    expect(screen.getAllByRole("rowheader")).toHaveLength(3);
    expect(more).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Zwiń do kontroli powyżej 300 tys. zł" }));
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);
  });

  it("wybrana grupa pokazuje wszystkie swoje kontrole, także poniżej progu, bez przycisku", () => {
    render(<ControlUpdateTable {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Grupa b (1)" }));
    expect(screen.getByRole("link", { name: "Apteka C" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pokaż wszystkie/ })).toBeNull();
  });
});
