/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinanceYearLines, yearLinesDomain } from "../FinanceYearLines";
import { formatPln } from "@/lib/formatters";

afterEach(cleanup);

const rows = [
  { key: "2022", revenue: 180e6, costs: 190e6, net: -10e6, margin: -10 / 180 },
  { key: "2023", revenue: 200e6, costs: 205e6, net: -5e6, margin: -0.025 },
  { key: "2024", revenue: null, costs: null, net: null, margin: null },
  { key: "2025", revenue: 400e6, costs: 380e6, net: 20e6, margin: 0.05 },
];

describe("FinanceYearLines", () => {
  it("oś kwot: −6% / +10% rozpiętości, bez zejścia poniżej zera", () => {
    expect(yearLinesDomain([100, 200])).toEqual([94, 210]);
    expect(yearLinesDomain([1, 100])[0]).toBe(0);
  });

  it("dwie linie z punktami; brak roku przerywa linię; wynik netto i marża nad każdym rokiem", () => {
    const { container } = render(<FinanceYearLines rows={rows} selected="2025" format={formatPln} label="Przychody i koszty" />);
    const paths = container.querySelectorAll("path");
    expect(paths).toHaveLength(2);
    // Przerwa w 2024: dwa odcinki (dwa „M”) w każdej linii.
    paths.forEach((p) => expect(p.getAttribute("d")!.match(/M/g)).toHaveLength(2));
    expect(container.querySelectorAll("circle")).toHaveLength(6);
    const years = within(screen.getByRole("list", { name: "Przychody i koszty" })).getAllByRole("listitem");
    expect(years).toHaveLength(4);
    expect(years[1]).toHaveTextContent("−5,0 mln złstrata netto · −2,5%");
    expect(years[3]).toHaveTextContent("+20,0 mln złzysk netto · 5,0%");
    expect(years[2]).toHaveTextContent("—");
    // Oś kwot: przy podziałce same liczby, jednostka nad osią (DESIGN.md 3.1).
    const texts = [...container.querySelectorAll("svg text")].map((t) => t.textContent ?? "");
    expect(texts).toContain("mln zł");
    expect(texts.filter((t) => t !== "mln zł").every((t) => /^[\d\s,]+$/.test(t))).toBe(true);
  });

  it("rok inny niż wybrany to przycisk, który wybiera rok; dymek pokazuje zmianę r/r", () => {
    const onPick = vi.fn();
    render(<FinanceYearLines rows={rows} selected="2025" onPick={onPick} format={formatPln} label="Przychody i koszty" />);
    expect(screen.queryByRole("button", { name: "2025" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "2022" }));
    expect(onPick).toHaveBeenCalledWith("2022");
    fireEvent.mouseEnter(screen.getAllByRole("listitem")[1]);
    expect(document.body).toHaveTextContent("Przychody ogółem: 200 mln zł (+11,1% r/r)");
  });
});
