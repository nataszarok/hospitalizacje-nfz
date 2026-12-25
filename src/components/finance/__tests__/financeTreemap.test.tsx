/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FinanceTreemap } from "@/components/finance/FinanceTreemap";

// Mapa drzewa rysuje prostokąty dopiero po pomiarze szerokości kontenera (`useElementWidth`).
const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
beforeAll(() => Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 600 }));
afterAll(() => { if (width) Object.defineProperty(HTMLElement.prototype, "clientWidth", width); });
afterEach(cleanup);

const items = [
  { key: "a", label: "Wynagrodzenia", value: 60, color: "#000", dark: true },
  { key: "b", label: "Materiały", value: 40, color: "#ccc", dark: false },
];
const zl = (v: number) => `${v} zł`;

describe("FinanceTreemap", () => {
  it("bez podstawy: udział od sumy pól, w dymku „Udział w kosztach”", async () => {
    render(<FinanceTreemap items={items} format={zl} label="Struktura" />);
    const cell = await screen.findByRole("listitem", { name: "Wynagrodzenia: 60%, 60 zł" });
    fireEvent.mouseEnter(cell);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Udział w kosztach: 60,0%");
  });

  it("podstawa (np. przychody): udział od podanej kwoty, podpis w dymku z podstawy", async () => {
    render(<FinanceTreemap items={items} format={zl} label="Struktura" base={{ total: 120, label: "Udział w przychodach" }} />);
    const cell = await screen.findByRole("listitem", { name: "Wynagrodzenia: 50%, 60 zł" });
    expect(screen.getByRole("listitem", { name: "Materiały: 33%, 40 zł" })).toBeInTheDocument();
    fireEvent.mouseEnter(cell);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Udział w przychodach: 50,0%");
  });
});
