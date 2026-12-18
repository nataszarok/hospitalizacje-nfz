/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FinanceYearRows } from "../FinanceYearRows";
import { formatPln } from "@/lib/formatters";

afterEach(cleanup);

const years = ["2023", "2024", "2025"];
const items = [
  { key: "a", label: "Kredyty", values: [10e6, 20e6, 40e6] },
  { key: "b", label: "Dostawcy", values: [5e6, null, 10e6] },
  { key: "c", label: "Pusta", values: [null, 0, null] },
];

describe("FinanceYearRows", () => {
  it("wiersz na pozycję z kwotą; słupki lat na wspólnej skali; kwota i zmiana roku wybranego", () => {
    const { container } = render(<FinanceYearRows items={items} years={years} selected="2025" format={formatPln} label="Tytuły" />);
    const rows = within(screen.getByRole("list", { name: "Tytuły" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Kredyty40,0 mln zł+20,0 mln zł");
    // Brak kwoty w roku poprzednim: bez zmiany.
    expect(rows[1]).toHaveTextContent(/Dostawcy10,0 mln zł$/);
    // Wspólna skala: największa kwota (40 mln) = 100%, 10 mln = 25%.
    const heights = [...container.querySelectorAll("[role=listitem] i")].map((i) => (i as HTMLElement).style.height);
    expect(heights).toEqual(["25%", "50%", "100%", "12.5%", "0%", "25%"]);
  });

  it("dymek wiersza: kwoty wszystkich lat ze zmianą r/r", () => {
    render(<FinanceYearRows items={items} years={years} selected="2025" format={formatPln} label="Tytuły" />);
    fireEvent.mouseEnter(screen.getAllByRole("listitem")[0]);
    expect(document.body).toHaveTextContent("2024: 20,0 mln zł (+100,0% r/r)");
  });

  it("odsetki: zmiana w punktach procentowych, kontekst i dopisek roku w dymku", () => {
    render(<FinanceYearRows items={[{ key: "I", label: "I stopnia", values: [0.4, 0.5, 0.6], context: "10 szpitali", detail: ["4 z 10", "5 z 10", "6 z 10"] }]}
      years={years} selected="2025" format={(v) => `${Math.round(v * 100)}%`} change={(a, b) => `+${Math.round((a - b) * 100)} pp`} label="Straty" />);
    const row = screen.getAllByRole("listitem")[0];
    expect(row).toHaveTextContent("I stopnia60%+10 pp");
    fireEvent.mouseEnter(row);
    expect(screen.getByRole("tooltip")).toHaveTextContent("10 szpitali");
    expect(screen.getByRole("tooltip")).toHaveTextContent("2024: 50% · 5 z 10 (+10 pp r/r)");
  });
});
