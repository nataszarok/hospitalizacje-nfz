/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FinanceReportPage } from "@/components/finance/FinanceReportPage";
import { sortFinanceRows } from "@/components/finance/FinanceTable";
import { SEVERITY_COLORS } from "@/lib/chartPalette";
import { decodeFinanceReport, FINANCE_FIELDS, liquidityDotRadius, rowsForYear, type FinanceField, type FinanceReportFile } from "@/lib/financeReport";
import type { RegionsMap } from "@/lib/jgpCard";
import type { CitiesMap } from "@/lib/regions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/finanse" }));
vi.mock("@/components/InfoTip", () => ({
  InfoTip: ({ ariaLabel }: { ariaLabel?: string }) => <span role="note" aria-label={ariaLabel} />,
  HelpLines: () => null,
}));

type Values = Partial<Record<FinanceField, number>>;
const row = (v: Values) => FINANCE_FIELDS.map((f) => v[f] ?? null);
const base: Values = {
  przychody_netto: 100_000_000, koszty_operacyjne: 100_000_000, amortyzacja: 5_000_000, materialy_energia: 20_000_000, uslugi_obce: 20_000_000,
  wynagrodzenia: 45_000_000, ubezpieczenia_swiadczenia: 9_000_000, aktywa_obrotowe: 30_000_000, zobowiazania_krotkoterminowe: 20_000_000,
};
// Alfa (NIP i OW szpitala z kartą): płynność 0,25, luka 60 mln, strata. Beta: płynność 1,5, zysk. Gamma (spółka, poziom 1): płynność 0,5, luka 20 mln, bez karty.
const file: FinanceReportFile = {
  version: 1, fields: [...FINANCE_FIELDS], levels: ["I stopnia", "II stopnia"], years: ["2024", "2025"], latest: "2025",
  hospitals: [
    ["6691044410", "Szpital Alfa", "WARSZAWA", 0, "SP ZOZ", ["16"], { "2024": row({ ...base, wynik_netto: 1_000_000 }), "2025": row({ ...base, wynik_netto: -8_000_000, zobowiazania_krotkoterminowe: 80_000_000, aktywa_obrotowe: 20_000_000 }) }, []],
    ["222", "Szpital Beta", "KATOWICE", 0, "SP ZOZ", ["12"], { "2025": row({ ...base, wynik_netto: 2_000_000 }) }, ["2025"]],
    ["333", "Szpital Gamma", "KATOWICE", 1, "spółka", [], { "2024": row({ ...base, wynik_netto: -1_000_000 }), "2025": row({ ...base, wynik_netto: -3_000_000, zobowiazania_krotkoterminowe: 40_000_000 }) }, []],
  ],
};
const regionsMap: RegionsMap = { version: 1, source: "test", viewBox: [1000, 946], regions: [["07", "mazowieckie", "M600 300l100 0 0 100-100 0z", [650, 350]]] };
const citiesMap: CitiesMap = { version: 1, source: "test", viewBox: [1000, 946], cities: [["WARSZAWA", "07", 650, 350, 1_800_000, "2024"], ["KATOWICE", "12", 450, 750, 280_000, "2024"]] };

vi.mock("@/lib/staticData", () => ({
  loadFinanceReport: () => Promise.resolve(decodeFinanceReport(file)),
  loadRegionsMap: () => Promise.resolve(regionsMap),
  loadCitiesMap: () => Promise.resolve(citiesMap),
}));

beforeEach(() => window.history.replaceState(null, "", "/finanse"));
afterEach(cleanup);

describe("FinanceReportPage", () => {
  it("pokazuje najnowszy rok: KPI, odsetek strat i tabelę od największej straty", async () => {
    render(<FinanceReportPage />);
    const table = await screen.findByRole("table");
    expect(screen.getByText("Szpitale ze stratą")).toBeInTheDocument();
    const names = within(table).getAllByRole("row").slice(2).map((tr) => tr.querySelector("td")?.textContent ?? "");
    expect(names.map((n) => n.split(/Warszawa|Katowice/)[0])).toEqual(["Szpital Alfa", "Szpital Gamma", "Szpital Beta"]);
    // Szpital bez karty: nazwa bez linku.
    expect(within(table).getByRole("link", { name: "Szpital Alfa" })).toBeInTheDocument();
    expect(within(table).queryByRole("link", { name: "Szpital Gamma" })).not.toBeInTheDocument();
    // Szacunek wynagrodzeń w kolumnie kadry.
    expect(within(table).getByTitle("Wynagrodzenia i ubezpieczenia: szacunek")).toHaveTextContent("*");
  });

  it("filtr formy i rok zapisują się w adresie i zawężają tabelę", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Forma"), { target: { value: "spółka" } });
    expect(window.location.search).toBe("?forma=spolka");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Rok"), { target: { value: "2024" } });
    expect(window.location.search).toBe("?rok=2024&forma=spolka");
  });

  it("czyta stan z adresu przy wejściu", async () => {
    window.history.replaceState(null, "", "/finanse?poziom=1");
    render(<FinanceReportPage />);
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByLabelText("Sieć szpitali (PSZ)")).toHaveValue("1");
  });

  it("mapa płynności: im gorsza płynność, tym ciemniejsza kropka; większa luka = większa kropka", async () => {
    render(<FinanceReportPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Szpital Alfa, Warszawa/ })).toBeInTheDocument());
    const alfa = screen.getByRole("button", { name: /Szpital Alfa, Warszawa/ });
    const beta = screen.getByRole("button", { name: /Szpital Beta, Katowice/ });
    const gamma = screen.getByRole("button", { name: /Szpital Gamma, Katowice/ });
    expect(alfa).toHaveAttribute("fill", SEVERITY_COLORS[0]);
    expect(beta).toHaveAttribute("fill", SEVERITY_COLORS[3]);
    expect(Number(alfa.getAttribute("r"))).toBeGreaterThan(Number(gamma.getAttribute("r")));
    expect(Number(gamma.getAttribute("r"))).toBeGreaterThan(Number(beta.getAttribute("r")));
    expect(Number(beta.getAttribute("r"))).toBe(liquidityDotRadius(0, 1));
    // Panel największej luki: tylko szpitale z luką, od największej.
    const side = screen.getByRole("complementary", { name: "Największa luka płynności" });
    expect(within(side).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringMatching(/^Szpital Alfa/), expect.stringMatching(/^Szpital Gamma/)]);
  });
});

describe("sortFinanceRows", () => {
  const rows = rowsForYear(decodeFinanceReport(file).hospitals, "2025");
  it("sortuje liczby w obu kierunkach, nazwę alfabetycznie", () => {
    expect(sortFinanceRows(rows, { key: "liquidity", desc: false }).map((r) => r.hospital.nip)).toEqual(["6691044410", "333", "222"]);
    expect(sortFinanceRows(rows, { key: "result", desc: true }).map((r) => r.hospital.nip)).toEqual(["222", "333", "6691044410"]);
    expect(sortFinanceRows(rows, { key: "name", desc: true }).map((r) => r.hospital.nip)).toEqual(["333", "222", "6691044410"]);
  });
});
