/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FinanceYearBars } from "../FinanceCharts";

describe("FinanceYearBars: kwoty", () => {
  it("jedna jednostka nad wykresem, przy słupkach same liczby (DESIGN.md 3.1, p. 3)", () => {
    const { container } = render(<FinanceYearBars pln selected="2025" label="Wynik netto"
      items={[{ year: "2024", value: 764_000_000, note: "" }, { year: "2025", value: -1_900_000_000, note: "" }]} />);
    const texts = [...container.querySelectorAll("text")].map((t) => t.textContent);
    expect(texts.filter((t) => t === "mld zł")).toHaveLength(1);
    expect(texts).toContain("0,8");
    expect(texts).toContain("−1,9");
    expect(texts.some((t) => /\d.*(mln|mld) zł/.test(t ?? ""))).toBe(false);
    // Opis dla czytnika ekranu: pełne kwoty z jednostką.
    expect(screen.getByRole("img", { name: /2024 — 764 mln zł, 2025 — −1,9 mld zł/ })).toBeInTheDocument();
  });
});
