/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinanceStackBars } from "../FinanceStackBars";
import { formatPln } from "@/lib/formatters";

afterEach(cleanup);

const parts = [{ key: "a", label: "Kredyty", color: "#000" }, { key: "b", label: "Dostawcy", color: "#111" }, { key: "c", label: "Pusta", color: "#222" }];
const rows = [
  { key: "2024", values: [10e6, 30e6, null], total: 40e6, note: "40,0 mln zł", sub: "20% przychodów" },
  { key: "2025", values: [10e6, 50e6, 0], total: 60e6, note: "60,0 mln zł", sub: "25% przychodów" },
];

describe("FinanceStackBars", () => {
  it("słupek z części, suma nad słupkiem, legenda tylko z częściami z kwotą", () => {
    const { container } = render(<FinanceStackBars rows={rows} parts={parts} selected="2025" format={formatPln} label="Zobowiązania" />);
    expect(container.querySelectorAll("rect[fill]")).toHaveLength(4);
    expect(within(screen.getByRole("list", { name: "Zobowiązania" })).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual(["40,0 mln zł20% przychodów2024", "60,0 mln zł25% przychodów2025"]);
    expect(container.textContent).not.toContain("Pusta");
    // Oś od zera z podpisem „0”.
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toContain("0");
  });

  it("inny rok wybiera przycisk; dymek: części od największej i zmiana sumy r/r", () => {
    const onPick = vi.fn();
    render(<FinanceStackBars rows={rows} parts={parts} selected="2025" onPick={onPick} format={formatPln} label="Zobowiązania" />);
    fireEvent.click(screen.getByRole("button", { name: "2024" }));
    expect(onPick).toHaveBeenCalledWith("2024");
    fireEvent.mouseEnter(screen.getAllByRole("listitem")[1]);
    expect(document.body).toHaveTextContent("razem 60,0 mln zł (+50,0% r/r)");
    expect(document.body.textContent!.indexOf("Dostawcy")).toBeLessThan(document.body.textContent!.lastIndexOf("Kredyty"));
  });

  it("oś kwot: przy podziałce same liczby, jednostka nad osią", () => {
    const { container } = render(<FinanceStackBars rows={rows} parts={parts} selected="2025" format={formatPln} label="Zobowiązania" />);
    const texts = [...container.querySelectorAll("svg text")].map((t) => t.textContent ?? "");
    expect(texts).toContain("mln zł");
    expect(texts.filter((t) => t !== "mln zł").every((t) => /^[\d\s,]+$/.test(t))).toBe(true);
    expect(texts.length).toBeGreaterThan(5);
  });

  it("bez liczby nad słupkiem: suma, dopisek i `extra` w dymku; słupek otwiera szczegóły roku", () => {
    const onOpen = vi.fn();
    const plain = rows.map((r) => ({ ...r, note: undefined }));
    render(<FinanceStackBars rows={plain} parts={parts.slice(0, 1)} selected="2025" format={formatPln} label="Zobowiązania"
      extra={(r) => <p>podział {r.key}</p>} hint="Kliknij słupek." onOpen={onOpen} openLabel={(r) => `Szczegóły ${r.key}`} />);
    expect(screen.getByRole("list", { name: "Zobowiązania" })).not.toHaveTextContent("mln zł");
    fireEvent.mouseEnter(screen.getAllByRole("listitem")[1]);
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("razem 60,0 mln zł");
    expect(tip).toHaveTextContent("25% przychodów");
    expect(tip).toHaveTextContent("podział 2025");
    expect(tip).toHaveTextContent("Kliknij słupek.");
    fireEvent.click(screen.getByRole("button", { name: "Szczegóły 2024" }));
    expect(onOpen).toHaveBeenCalledWith("2024", expect.any(HTMLElement));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("legenda z wyborem: jedna część od zera, pozostałe pozycje przygaszone, dymek z udziałem w roku", () => {
    const onFocus = vi.fn();
    const { container, rerender } = render(<FinanceStackBars rows={rows} parts={parts} selected="2025" format={formatPln} label="Zobowiązania" onFocus={onFocus} />);
    fireEvent.click(screen.getByRole("button", { name: "Kredyty" }));
    expect(onFocus).toHaveBeenCalledWith("a");
    rerender(<FinanceStackBars rows={rows} parts={parts} selected="2025" format={formatPln} label="Zobowiązania" onFocus={onFocus} focus="a" />);
    expect(container.querySelectorAll("rect[fill]")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Kredyty" })).toHaveAttribute("aria-pressed", "true");
    // Oś z wartości wybranej części (10 mln), nie z sumy (60 mln).
    const ticks = [...container.querySelectorAll("svg text")].map((t) => t.textContent ?? "");
    expect(ticks).not.toContain("60");
    fireEvent.mouseEnter(screen.getAllByRole("listitem").find((li) => li.textContent?.includes("2025"))!);
    expect(document.body).toHaveTextContent("Udział w roku: 17% z 60,0 mln zł");
    fireEvent.click(screen.getByRole("button", { name: "Kredyty" }));
    expect(onFocus).toHaveBeenLastCalledWith(null);
  });
});

