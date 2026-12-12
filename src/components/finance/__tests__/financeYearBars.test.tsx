/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinanceYearBars } from "../FinanceYearBars";
import { formatPln } from "@/lib/formatters";

afterEach(cleanup);

const rows = [
  { key: "2024", sales: 180e6, otherRevenue: 20e6, operatingCosts: 190e6, otherCosts: 15e6, net: -5e6, margin: -0.025 },
  { key: "2025", sales: 300e6, otherRevenue: 100e6, operatingCosts: 350e6, otherCosts: 30e6, net: 20e6, margin: 0.05 },
];

describe("FinanceYearBars", () => {
  it("para słupków na rok: wysokość od wspólnej skali, wynik netto i marża nad parą", () => {
    render(<FinanceYearBars rows={rows} selected="2025" format={formatPln} label="Przychody i koszty" />);
    const years = within(screen.getByRole("list", { name: "Przychody i koszty" })).getAllByRole("listitem");
    expect(years).toHaveLength(2);
    // Największy słupek (przychody 2025: 400 mln zł) ma 100%, przychody 2024 (200 mln zł) — 50%.
    expect(within(years[1]).getByLabelText("Przychody: 400 mln zł")).toHaveStyle({ height: "100%" });
    expect(within(years[0]).getByLabelText("Przychody: 200 mln zł")).toHaveStyle({ height: "50%" });
    expect(years[0]).toHaveTextContent("−5,0 mln złstrata netto · −2,5%");
    expect(years[1]).toHaveTextContent("+20,0 mln złzysk netto · 5,0%");
  });

  it("rok inny niż wybrany to przycisk, który wybiera rok; dymek pokazuje zmianę r/r", () => {
    const onPick = vi.fn();
    render(<FinanceYearBars rows={rows} selected="2025" onPick={onPick} format={formatPln} label="Przychody i koszty" />);
    expect(screen.queryByRole("button", { name: "2025" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "2024" }));
    expect(onPick).toHaveBeenCalledWith("2024");
    fireEvent.mouseEnter(screen.getAllByRole("listitem")[1]);
    expect(document.body).toHaveTextContent("Przychody: 400 mln zł (+100,0% r/r)");
  });
});
