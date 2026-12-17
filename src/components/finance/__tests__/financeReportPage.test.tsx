/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FinanceReportPage } from "@/components/finance/FinanceReportPage";
import { sortFinanceRows } from "@/components/finance/FinanceTable";
import { liquidityAxis, liquidityTickLabel } from "@/components/finance/FinanceScatter";
import { dumbbellDomain } from "@/components/finance/FinanceDumbbell";
import { FinanceWaffle, waffleColumns } from "@/components/finance/FinanceWaffle";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
import { FinanceHistoryReportPage } from "@/components/finance/FinanceHistoryReportPage";
import { historyRows, sortHistoryRows } from "@/components/finance/FinanceHistoryTable";
import { panelHospitals } from "@/lib/financeHistory";
import { SEVERITY_COLORS } from "@/lib/chartPalette";
import { decodeFinanceReport, FINANCE_FIELDS, LIQUIDITY_BUCKETS, liquidityDotRadius, rowsForYear, waterfallSteps, type FinanceField, type FinanceReportFile } from "@/lib/financeReport";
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
    expect(screen.getByText("Szpitale ze stratą", { selector: "dt" })).toBeInTheDocument();
    const names = within(table).getAllByRole("row").slice(2).map((tr) => tr.querySelector("td")?.textContent ?? "");
    expect(names.map((n) => n.split(/Warszawa|Katowice/)[0])).toEqual(["Szpital Alfa", "Szpital Gamma", "Szpital Beta"]);
    // Szpital bez karty: nazwa bez linku.
    expect(within(table).getByRole("link", { name: "Szpital Alfa" })).toBeInTheDocument();
    expect(within(table).queryByRole("link", { name: "Szpital Gamma" })).not.toBeInTheDocument();
    // Szacunek wynagrodzeń w kolumnie kadry.
    expect(within(table).getByTitle("Wynagrodzenia i ubezpieczenia: szacunek")).toHaveTextContent("*");
  });

  it("jedyny filtr to poziom sieci: zapisuje się w adresie i zawęża tabelę; bez wyboru roku i formy", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    expect(screen.queryByLabelText("Rok")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Forma")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Sieć szpitali (PSZ)"), { target: { value: "1" } });
    expect(window.location.search).toBe("?poziom=1");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
  });

  it("spis treści prowadzi do każdej karty raportu i do tabeli", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    const toc = screen.getAllByRole("navigation", { name: "Spis treści" })[0];
    for (const link of within(toc).getAllByRole("link")) {
      const id = link.getAttribute("href")!.slice(1);
      // Karta wzrostu kosztów wymaga dwóch lat z podziałem kosztów — fixture ją ma.
      expect(document.getElementById(id), id).not.toBeNull();
    }
  });

  it("wynik razem: tylko szpitale ze sprawozdaniem za najnowszy rok, także w roku poprzednim", async () => {
    render(<FinanceReportPage />);
    const chart = await screen.findByRole("img", { name: /Wynik netto razem w latach/ });
    // 2024: Alfa (+1 mln) i Gamma (−1 mln); 2025: Alfa, Beta, Gamma.
    expect(chart.getAttribute("aria-label")).toMatch(/2024 — 0 tys\. zł/);
    expect(within(chart).getByText("2 szpitale")).toBeInTheDocument();
    expect(within(chart).getByText("3 szpitale")).toBeInTheDocument();
  });

  it("góra kadry: jedna dla wszystkich szpitali, przełącznik miary zmienia medianę", async () => {
    render(<FinanceReportPage />);
    // Jedna góra (3 szpitale), bez gór poziomów; kadra z kontraktami: (45 + 9 + 20) / 100 = 74%.
    const set = await screen.findByRole("img", { name: /Udział kadry w kosztach operacyjnych: 3 szpitale/ });
    expect(screen.queryByRole("list", { name: /Udział kadry/ })).toBeNull();
    expect(set.querySelectorAll("circle").length).toBeGreaterThanOrEqual(3);
    const card = set.closest("article")!;
    expect(card).toHaveTextContent("Mediana: 74%");
    fireEvent.click(within(card).getByRole("button", { name: "Bez kontraktów" }));
    expect(within(card).getByRole("button", { name: "Bez kontraktów" })).toHaveAttribute("aria-pressed", "true");
    expect(card).toHaveTextContent("Mediana: 54%");
    // Podstawa: od przychodów (Alfa ma przychody 100 mln, tyle co koszty) — zmienia opis i podpis wykresu.
    fireEvent.click(within(card).getByRole("button", { name: "Od przychodów" }));
    expect(within(card).getByRole("button", { name: "Od przychodów" })).toHaveAttribute("aria-pressed", "true");
    expect(within(card).getByRole("img", { name: /Udział kadry w przychodach: 3 szpitale/ })).toBeInTheDocument();
    expect(card).toHaveTextContent("Mediana: 54%");
  });

  it("góra kadry: oś zmienia się z przełącznikami (zakres z wybranej miary i podstawy), z płynnym przejściem", async () => {
    render(<FinanceReportPage />);
    const set = await screen.findByRole("img", { name: /Udział kadry w kosztach operacyjnych/ });
    const card = set.closest("article")!;
    expect(set.closest("div[class*=wrap]")!.className).toMatch(/animate/);
    const ticks = () => [...within(card).getByRole("img", { name: /Udział kadry/ }).querySelectorAll("text")].map((t) => t.textContent).filter((t) => /^\d+%$/.test(t ?? ""));
    const before = ticks();
    expect(before.length).toBeGreaterThan(1);
    fireEvent.click(within(card).getByRole("button", { name: "Bez kontraktów" }));
    expect(ticks()).not.toEqual(before);
    fireEvent.click(within(card).getByRole("button", { name: "Z kontraktami" }));
    expect(ticks()).toEqual(before);
  });

  it("wykres kadra a płynność: przełącznik podstawy zmienia podpis osi", async () => {
    render(<FinanceReportPage />);
    const chart = await screen.findByRole("group", { name: /płynność bieżąca a udział kadry \(kadra w kosztach operacyjnych\)/ });
    const card = chart.closest("article")!;
    fireEvent.click(within(card).getByRole("button", { name: "Od przychodów" }));
    expect(within(card).getByRole("group", { name: /udział kadry \(kadra w przychodach\)/ })).toBeInTheDocument();
    expect(card).toHaveTextContent("przychodów: mediana");
  });

  it("wykres kadra a płynność: pionowe linie na granicach trzecich części szpitali", async () => {
    render(<FinanceReportPage />);
    const chart = await screen.findByRole("group", { name: /płynność bieżąca a udział kadry/ });
    // 3 szpitale po 74% kadry w kosztach: granice obu grup na 74%.
    expect(chart).toHaveTextContent("tańsza ⅓: do 74%");
    expect(chart).toHaveTextContent("najdroższa ⅓: od 74%");
  });

  it("czyta stan z adresu przy wejściu", async () => {
    window.history.replaceState(null, "", "/finanse?poziom=1");
    render(<FinanceReportPage />);
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByLabelText("Sieć szpitali (PSZ)")).toHaveValue("1");
  });

  it("mapa płynności: im niższa płynność, tym ciemniejsza i większa kropka", async () => {
    render(<FinanceReportPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Szpital Alfa, Warszawa/ })).toBeInTheDocument());
    const alfa = screen.getByRole("button", { name: /Szpital Alfa, Warszawa/ });
    const beta = screen.getByRole("button", { name: /Szpital Beta, Katowice/ });
    const gamma = screen.getByRole("button", { name: /Szpital Gamma, Katowice/ });
    expect(alfa).toHaveAttribute("fill", SEVERITY_COLORS[0]);
    expect(beta).toHaveAttribute("fill", SEVERITY_COLORS[3]);
    expect(Number(alfa.getAttribute("r"))).toBeGreaterThan(Number(gamma.getAttribute("r")));
    expect(Number(gamma.getAttribute("r"))).toBeGreaterThan(Number(beta.getAttribute("r")));
    expect(Number(beta.getAttribute("r"))).toBe(liquidityDotRadius(1.5));
    // Lista najniższej płynności: tylko szpitale z płynnością poniżej 1, od najniższej.
    const side = screen.getByRole("complementary", { name: "Najniższa płynność" });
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

describe("liquidityAxis", () => {
  it("podziałka zawsze 0,1–8, podpisy z 2 miejscami po przecinku; zakres z marginesem obejmuje punkty poza podziałką", () => {
    const axis = liquidityAxis([0.06, 1.2, 11.2]);
    expect(axis.ticks).toEqual([0.1, 0.25, 0.5, 1, 2, 4, 8]);
    expect(axis.ticks.map(liquidityTickLabel)).toEqual(["0,10", "0,25", "0,50", "1,00", "2,00", "4,00", "8,00"]);
    expect(axis.min).toBeLessThan(0.06);
    expect(axis.min).toBeGreaterThan(0.04);
    expect(axis.max).toBeGreaterThan(11.2);
    expect(axis.max).toBeLessThan(16);
  });
  it("bez punktów poza podziałką: zakres to podziałka z małym marginesem", () => {
    const axis = liquidityAxis([0.3, 2]);
    expect(axis.min).toBeCloseTo(0.1 / 2 ** 0.15);
    expect(axis.max).toBeCloseTo(8 * 2 ** 0.15);
  });
});

describe("dumbbellDomain", () => {
  it("zakres z zapasem do pełnych 10%, w granicach 0–100%", () => {
    expect(dumbbellDomain([0.22, 0.61])).toEqual([0.1, 0.7]);
    expect(dumbbellDomain([0.02, 0.98])).toEqual([0, 1]);
  });
});

describe("FinanceWaffle", () => {
  it("kratka na szpital; legenda z liczbą szpitali", () => {
    const rows = rowsForYear(decodeFinanceReport(file).hospitals, "2025");
    const { container } = render(<FinanceWaffle label="Płynność" rows={rows} buckets={LIQUIDITY_BUCKETS} value={(r) => r.year.liquidity} format={String} />);
    const cells = container.querySelectorAll("[data-cell]");
    expect(cells).toHaveLength(rows.length);
    const total = [...container.querySelectorAll("li b")].reduce((a, b) => a + Number(b.textContent), 0);
    expect(total).toBe(rows.length);
  });
});

describe("waffleColumns", () => {
  it("siatka wypełnia zadaną wysokość, ostatni rząd możliwie pełny", () => {
    const cols = waffleColumns(520, 676, 230);
    expect(520 % cols).toBe(0);
    const cell = (676 - 2 * (cols - 1)) / cols;
    expect(Math.ceil(520 / cols) * (cell + 2)).toBeGreaterThan(200);
    expect(Math.ceil(520 / cols) * (cell + 2)).toBeLessThan(270);
  });
  it("mała liczba szpitali: kratka nie większa niż 28 px", () => {
    const cols = waffleColumns(27, 676, 230);
    expect((676 - 2 * (cols - 1)) / cols).toBeLessThanOrEqual(28);
  });
});

describe("FinanceWaterfall", () => {
  it("wiersz na pozycję i wiersz razem", () => {
    const steps = waterfallSteps([{ key: "a", label: "Wynagrodzenia", delta: 6 }, { key: "b", label: "Leki", delta: -1 }], 5);
    render(<FinanceWaterfall label="Przyrost" steps={steps} total={5} details={{}} format={(v) => `${v} zł`} totalLabel="Razem" />);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Wynagrodzenia+6 zł", "Leki-1 zł", "Razem+5 zł"]);
  });
});

describe("FinanceHistoryReportPage (/finanse/w-latach)", () => {
  beforeEach(() => window.history.replaceState(null, "", "/finanse/w-latach"));

  it("te same szpitale w każdym roku: lata ze stratą, tabela od największej łącznej straty, link do raportu rocznego", async () => {
    render(<FinanceHistoryReportPage />);
    const table = await screen.findByRole("table");
    expect(screen.getByRole("heading", { level: 1, name: "Finanse szpitali w latach" })).toBeInTheDocument();
    // Beta nie ma sprawozdania za 2024: poza panelem (2 szpitale).
    expect(screen.getByText("Te same szpitale", { selector: "dt" }).parentElement).toHaveTextContent("2 szpitale");
    const lossYears = screen.getByRole("list", { name: "Szpitale według liczby lat ze stratą" });
    expect(within(lossYears).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["2 lata ze stratą1" + "50%", "1 rok ze stratą1" + "50%", "bez straty0" + "0%"]);
    const names = within(table).getAllByRole("row").slice(2).map((tr) => tr.querySelector("td")?.textContent?.split(/Warszawa|Katowice/)[0]);
    expect(names).toEqual(["Szpital Alfa", "Szpital Gamma"]);
    expect(within(table).getAllByRole("row")[2]).toHaveTextContent("1 z 2");
    expect(screen.getAllByRole("link", { name: /^Finanse szpitali/ })[0]).toHaveAttribute("href", "/finanse");
    // Straty według poziomu sieci w latach: wiersz na poziom, zmiana w punktach procentowych.
    const levels = screen.getByRole("list", { name: "Odsetek szpitali ze stratą według poziomu sieci w latach" });
    expect(within(levels).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(levels.textContent).toMatch(/pp/);
  });

  it("kadra, mapa i wykres punktowy mają suwak; zmiana roku zmienia rok karty i listę najniższej płynności", async () => {
    render(<FinanceHistoryReportPage />);
    await screen.findByRole("table");
    const sliders = screen.getAllByRole("slider", { name: "Rok" });
    expect(sliders).toHaveLength(3);
    const mapCard = document.getElementById("finanse-mapa-karta")!;
    const lowest = () => within(mapCard).getByRole("complementary", { name: "Najniższa płynność" }).textContent;
    // 2025: Alfa (0,25) i Gamma (0,5) poniżej 1; 2024: nikt (płynność 1,5).
    expect(lowest()).toContain("Szpital Alfa");
    fireEvent.change(within(mapCard).getByRole("slider", { name: "Rok" }), { target: { value: "0" } });
    expect(within(mapCard).getByText("Płynność · 2024")).toBeInTheDocument();
    expect(lowest()).not.toContain("Szpital Alfa");
  });

  it("raport roczny nie ma suwaków i linkuje do raportu w latach", async () => {
    window.history.replaceState(null, "", "/finanse");
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    expect(screen.queryByRole("slider", { name: "Rok" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Finanse szpitali w latach" })).toHaveAttribute("href", "/finanse/w-latach");
  });
});

describe("FinanceHistoryTable", () => {
  it("wiersz: wynik razem, lata ze stratą, zmiana przychodów; sortowanie z brakami na końcu", () => {
    const report = decodeFinanceReport(file);
    const rows = historyRows(panelHospitals(report.hospitals, report.years), report.years);
    const alfa = rows.find((r) => r.hospital.name === "Szpital Alfa")!;
    expect(alfa).toMatchObject({ net: -7_000_000, lossYears: 1, revenueChange: 0, liquidityFrom: 1.5, liquidityTo: 0.25 });
    expect(sortHistoryRows(rows, "lossYears", true).map((r) => r.hospital.name)).toEqual(["Szpital Gamma", "Szpital Alfa"]);
    const withGap = [...rows, { ...alfa, revenueChange: null }];
    expect(sortHistoryRows(withGap, "revenueChange", true).at(-1)!.revenueChange).toBeNull();
  });
});
