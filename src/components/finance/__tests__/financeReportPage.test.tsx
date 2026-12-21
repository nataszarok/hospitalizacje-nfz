/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FINANCE_TOC, FinanceReportPage } from "@/components/finance/FinanceReportPage";
import { staffShareDomain } from "@/components/finance/FinanceShared";
import { latestReportRows, sortFinanceRows } from "@/components/finance/FinanceTable";
import { FinanceBarRows, FinanceYearBars } from "@/components/finance/FinanceCharts";
import { liquidityAxis, liquidityTickLabel } from "@/components/finance/FinanceScatter";
import { dumbbellDomain } from "@/components/finance/FinanceDumbbell";
import { FinanceWaffle, waffleColumns } from "@/components/finance/FinanceWaffle";
import { FinanceWaterfall } from "@/components/finance/FinanceWaterfall";
import { SEVERITY_COLORS } from "@/lib/chartPalette";
import { decodeFinanceReport, FINANCE_FIELDS, LIQUIDITY_BUCKETS, rowsForYear, waterfallSteps, type FinanceField, type FinanceReportFile } from "@/lib/financeReport";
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
  it("tabela od największej straty; szpital bez karty bez linku; szacunek wynagrodzeń", async () => {
    render(<FinanceReportPage />);
    const table = await screen.findByRole("table");
    const names = within(table).getAllByRole("row").slice(2).map((tr) => tr.querySelector("td")?.textContent ?? "");
    expect(names.map((n) => n.split(/Warszawa|Katowice/)[0])).toEqual(["Szpital Alfa", "Szpital Gamma", "Szpital Beta"]);
    // Szpital bez karty: nazwa bez linku.
    expect(within(table).getByRole("link", { name: "Szpital Alfa" })).toBeInTheDocument();
    expect(within(table).queryByRole("link", { name: "Szpital Gamma" })).not.toBeInTheDocument();
    // Szacunek wynagrodzeń w kolumnie kadry.
    expect(within(table).getByTitle("Wynagrodzenia i ubezpieczenia: szacunek")).toHaveTextContent("*");
  });

  it("bez filtrów: dawny parametr poziomu sieci w adresie nie zawęża raportu", async () => {
    window.history.replaceState(null, "", "/finanse?poziom=1");
    render(<FinanceReportPage />);
    const table = await screen.findByRole("table");
    expect(screen.queryByLabelText("Sieć szpitali (PSZ)")).not.toBeInTheDocument();
    expect(within(table).getAllByRole("row").slice(2)).toHaveLength(3);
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

  it("struktura kosztów: udział zawsze od przychodów, bez przełącznika", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    const card = screen.getByRole("heading", { name: /Na co szpitale wydają pieniądze/ }).closest("article")!;
    expect(within(card).queryByRole("group", { name: "Udział liczony od" })).not.toBeInTheDocument();
    // Kadra i usługi obce: (45 + 9 + 20) / 100 = 74% (przychody i koszty fixture są równe).
    expect(card).toHaveTextContent("W 2025 r. kadra i usługi obce (wynagrodzenia, ubezpieczenia, usługi obce) to 74% przychodów.");
    expect(card).toHaveTextContent("Koszty operacyjne razem: 100% przychodów.");
    expect(within(card).getByRole("list", { name: "Struktura kosztów operacyjnych, udział w przychodach" })).toBeInTheDocument();
    // Wstęp rozdziału liczy tak samo jak karta.
    expect(screen.getByText(/Najwięcej pochłaniają kadra i usługi obce/)).toHaveTextContent("74% przychodów w 2025 r.");
  });

  it("góra kadry: jedna dla wszystkich szpitali, domyślnie od przychodów, przełącznik miary zmienia medianę", async () => {
    render(<FinanceReportPage />);
    // Jedna góra (3 szpitale), bez gór poziomów; kadra i usługi obce: (45 + 9 + 20) / 100 = 74%.
    const set = await screen.findByRole("img", { name: /Udział: kadra i usługi obce w przychodach: 3 szpitale/ });
    expect(screen.queryByRole("list", { name: /Udział:/ })).toBeNull();
    expect(set.querySelectorAll("circle").length).toBeGreaterThanOrEqual(3);
    const card = set.closest("article")!;
    expect(card).toHaveTextContent("Mediana: 74%");
    fireEvent.click(within(card).getByRole("button", { name: "Same wynagrodzenia" }));
    expect(within(card).getByRole("button", { name: "Same wynagrodzenia" })).toHaveAttribute("aria-pressed", "true");
    expect(card).toHaveTextContent("Mediana: 54%");
    // Podstawa: od kosztów (przychody 100 mln, tyle co koszty) — zmienia opis i podpis wykresu.
    expect(within(card).getByRole("button", { name: "Od przychodów" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(card).getByRole("button", { name: "Od kosztów" }));
    expect(within(card).getByRole("button", { name: "Od kosztów" })).toHaveAttribute("aria-pressed", "true");
    expect(within(card).getByRole("img", { name: /Udział: wynagrodzenia i składki w kosztach operacyjnych: 3 szpitale/ })).toBeInTheDocument();
    expect(card).toHaveTextContent("Mediana: 54%");
  });

  it("góra kadry: stała oś ze wszystkich czterech ustawień, przełączniki przesuwają rozkład z płynnym przejściem", async () => {
    render(<FinanceReportPage />);
    const set = await screen.findByRole("img", { name: /Udział: kadra i usługi obce w przychodach/ });
    const card = set.closest("article")!;
    expect(set.closest("div[class*=wrap]")!.className).toMatch(/animate/);
    const ridge = () => within(card).getByRole("img", { name: /Udział:/ });
    const ticks = () => [...ridge().querySelectorAll("text")].map((t) => t.textContent).filter((t) => /^\d+%$/.test(t ?? ""));
    const medianX = () => ridge().querySelector("g[style*=translateX] line[class*=median]")!.parentElement!.getAttribute("style");
    const before = ticks(), medianBefore = medianX();
    expect(before.length).toBeGreaterThan(1);
    fireEvent.click(within(card).getByRole("button", { name: "Same wynagrodzenia" }));
    expect(ticks()).toEqual(before);
    expect(medianX()).not.toEqual(medianBefore);
    fireEvent.click(within(card).getByRole("button", { name: "Od kosztów" }));
    expect(ticks()).toEqual(before);
    fireEvent.click(within(card).getByRole("button", { name: "Z usługami obcymi" }));
    fireEvent.click(within(card).getByRole("button", { name: "Od przychodów" }));
    expect(medianX()).toEqual(medianBefore);
  });


  it("wykres kadra a płynność: domyślnie od przychodów, przełącznik podstawy zmienia podpis osi", async () => {
    render(<FinanceReportPage />);
    const chart = await screen.findByRole("group", { name: /płynność bieżąca a udział: kadra i usługi obce w przychodach/ });
    const card = chart.closest("article")!;
    expect(card).toHaveTextContent("(do 74% przychodów)");
    fireEvent.click(within(card).getByRole("button", { name: "Od kosztów" }));
    expect(within(card).getByRole("group", { name: /udział: kadra i usługi obce w kosztach operacyjnych/ })).toBeInTheDocument();
    expect(card).toHaveTextContent("(do 74% kosztów operacyjnych)");
  });

  it("wykres kadra a płynność: szare pola i linie skrajnych ćwiartek szpitali z podpisami", async () => {
    render(<FinanceReportPage />);
    const chart = await screen.findByRole("group", { name: /płynność bieżąca a udział:/ });
    // 3 szpitale po 74% kadry w kosztach: granice obu ćwiartek na 74%.
    expect(chart).toHaveTextContent("najniższe 25%udział do 74%");
    expect(chart).toHaveTextContent("najwyższe 25%udział od 74%");
    expect(chart.querySelectorAll("rect[class*=scatterBand]")).toHaveLength(2);
    const card = document.getElementById("finanse-kadra-karta")!;
    expect(card).toHaveTextContent("W 25% szpitali z najwyższym udziałem kadry i usług obcych płynność poniżej 1 ma");
    // Instrukcja czytania: pod wykresem (po nim w karcie), nie w kolumnie tekstu.
    const note = within(card).getByText(/^Punkt to jeden szpital/);
    expect(note.tagName).toBe("P");
    expect(note.previousElementSibling).toContainElement(chart);
    expect(note).toHaveTextContent("Szare pole po lewej to 25% szpitali z najniższym udziałem");
  });

  it("czyta sortowanie tabeli z adresu przy wejściu", async () => {
    window.history.replaceState(null, "", "/finanse?sort=nazwa");
    render(<FinanceReportPage />);
    const table = await screen.findByRole("table");
    const names = within(table).getAllByRole("row").slice(2).map((tr) => tr.querySelector("td a, td span")?.textContent ?? "");
    expect(names).toEqual(["Szpital Alfa", "Szpital Beta", "Szpital Gamma"]);
  });

  it("mapa płynności: im niższa płynność, tym większa kropka i mocniejszy kolor", async () => {
    render(<FinanceReportPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Szpital Alfa, Warszawa/ })).toBeInTheDocument());
    const alfa = screen.getByRole("button", { name: /Szpital Alfa, Warszawa/ });
    const beta = screen.getByRole("button", { name: /Szpital Beta, Katowice/ });
    const gamma = screen.getByRole("button", { name: /Szpital Gamma, Katowice/ });
    expect(alfa).toHaveAttribute("fill", SEVERITY_COLORS[0]);
    expect(beta).toHaveAttribute("fill", SEVERITY_COLORS[3]);
    expect(Number(alfa.getAttribute("r"))).toBeGreaterThan(Number(gamma.getAttribute("r")));
    expect(Number(gamma.getAttribute("r"))).toBeGreaterThan(Number(beta.getAttribute("r")));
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

describe("FinanceReportPage: historia (/finanse)", () => {
  beforeEach(() => window.history.replaceState(null, "", "/finanse"));

  it("bez filtrów; straty: kropki pierwszego i ostatniego roku, każdy rok liczy szpitale ze sprawozdaniem za ten rok", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Odsetek szpitali ze stratą według poziomu sieci" })).getAllByRole("listitem");
    // 2024: Alfa (zysk) i Gamma (strata) = 50%; 2025: Alfa i Gamma ze stratą, Beta z zyskiem = 67%.
    expect(rows[0]).toHaveTextContent("Wszystkie szpitale");
    expect(rows[0]).toHaveTextContent("67%");
    expect(rows[0]).toHaveTextContent("2024: 50%");
  });

  it("link z kotwicą (#finanse-tempo-karta): po wczytaniu danych strona przewija się do karty", async () => {
    window.history.replaceState(null, "", "/finanse#finanse-tempo-karta");
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.id); };
    try {
      render(<FinanceReportPage />);
      await screen.findByRole("table");
      await waitFor(() => expect(scrolled).toContain("finanse-tempo-karta"));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("tabela: każdy szpital raz, najnowsze sprawozdanie i kolumna Rok; bez przełącznika nad tabelą", async () => {
    render(<FinanceReportPage />);
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Rok" })).toBeInTheDocument();
    expect(within(table).getAllByRole("row").slice(2)).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /W latach/ })).not.toBeInTheDocument();
    for (const item of FINANCE_TOC) expect(document.getElementById(item.id), item.id).not.toBeNull();
  });

  it("zobowiązania: kliknięcie paska otwiera okno z tabelą wszystkich szpitali przedziału", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    // Alfa: zobowiązania 80 mln przy przychodach 100 mln (80%).
    fireEvent.click(screen.getByRole("button", { name: "Zobowiązania 60–100% przychodów: lista szpitali" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("row").slice(1).map((tr) => tr.querySelector("td")?.textContent?.split("Warszawa")[0])).toEqual(["Szpital Alfa"]);
    // Przedział bez szpitali nie jest przyciskiem.
    expect(screen.queryByRole("button", { name: "Zobowiązania ponad roczne przychody: lista szpitali" })).not.toBeInTheDocument();
  });
});

describe("FinanceReportPage: okna, legenda mapy i kolejność", () => {
  beforeEach(() => window.history.replaceState(null, "", "/finanse"));

  it("lata ze stratą: kliknięcie wiersza otwiera okno z wynikiem każdego roku", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    // Panel: Alfa (strata 2025) i Gamma (strata 2024 i 2025).
    fireEvent.click(screen.getByRole("button", { name: "2 lata ze stratą: lista szpitali" }));
    const dialog = screen.getByRole("dialog", { name: /Strata w 2 z 2 lat/ });
    expect(within(dialog).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Szpital", "2024", "2025", "Razem"]);
    expect(within(dialog).getAllByRole("row").slice(1)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "bez straty: lista szpitali" })).not.toBeInTheDocument();
  });

  it("legenda mapy: wybór grupy wyszarza pozostałe kropki, drugie kliknięcie wraca do wszystkich", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    const map = document.getElementById("finanse-mapa-karta")!;
    await waitFor(() => expect(map.querySelectorAll("circle").length).toBeGreaterThan(0));
    // Kotwica samej mapy (link ze strony głównej) leży w karcie mapy i obejmuje mapę.
    expect(map).toContainElement(document.getElementById("finanse-mapa-wykres"));
    expect(document.getElementById("finanse-mapa-wykres")!.querySelector("circle")).not.toBeNull();
    const fills = () => [...map.querySelectorAll("circle")].map((c) => c.getAttribute("fill"));
    const all = fills();
    const pick = within(map).getByRole("button", { name: /poniżej 0,5/ });
    fireEvent.click(pick);
    expect(pick).toHaveAttribute("aria-pressed", "true");
    // Alfa (0,25) w kolorze, Beta i Gamma szare.
    expect(new Set(fills()).size).toBe(2);
    fireEvent.click(pick);
    expect(pick).toHaveAttribute("aria-pressed", "false");
    expect(fills()).toEqual(all);
  });

  it("straty: bez suwaka lat; kropki pierwszego i ostatniego roku", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    const card = document.getElementById("finanse-straty-karta")!;
    expect(within(card).queryByRole("slider")).not.toBeInTheDocument();
    expect(within(card).getByText("Wynik · 2024–2025")).toBeInTheDocument();
  });

  it("historia: rozdziały w kolejności wynik → koszty → zobowiązania, spis treści w kolejności kart", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.id).filter(Boolean)).toEqual(["wynik-title", "koszty-title", "zobowiazania-title"]);
    const ids = FINANCE_TOC.map((t) => t.id);
    const onPage = [...document.querySelectorAll("[id]")].map((el) => el.id).filter((id) => ids.includes(id as (typeof ids)[number]));
    expect(onPage).toEqual(ids);
  });

  it("płynność: objaśnienie przed pierwszą kartą płynności, skala z przedziałami wykresów", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    const box = screen.getByRole("complementary", { name: "Czym jest płynność bieżąca?" });
    expect(box.nextElementSibling?.id).toBe("finanse-plynnosc-lata-karta");
    expect(box).toHaveTextContent("aktywa obrotowe ÷ zobowiązania krótkoterminowe");
    expect(within(within(box).getByRole("list", { name: "Jak czytać wartości płynności" })).getAllByRole("listitem")).toHaveLength(5);
    // Zwinięte na start; przycisk rozwija resztę objaśnienia.
    const toggle = within(box).getByRole("button", { name: "Rozwiń" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(within(box).getByRole("button", { name: "Zwiń" })).toHaveAttribute("aria-expanded", "true");
  });

  it("tempo kosztów i przychodów: słupki rok do roku i różnica temp pod rokiem", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    const card = document.getElementById("finanse-tempo-karta")!;
    const chart = within(card).getByRole("img", { name: /Zmiana przychodów z leczenia i kosztów operacyjnych/ });
    expect(chart.getAttribute("aria-label")).toMatch(/2025 wobec 2024: przychody z leczenia [+−]?[\d,]+%, koszty operacyjne/);
    expect(chart).toHaveTextContent(/(koszty|przychody) szybciej/);
  });

  it("wstępy rozdziałów: wniosek z liczb, nie opis kart", async () => {
    render(<FinanceReportPage />);
    await screen.findByRole("table");
    const lead = (id: string) => document.getElementById(id)!.nextElementSibling!.textContent;
    // 2025: Alfa i Gamma ze stratą z trzech szpitali (67%); Gamma ze stratą w 2024 i 2025.
    expect(lead("wynik-title")).toMatch(/^Ponad połowa szpitali kończy rok ze stratą\. W 2025 r\. stratę netto ma 67% szpitali/);
    expect(lead("wynik-title")).toMatch(/1 szpital ma stratę w każdym roku 2024–2025\.$/);
    expect(lead("koszty-title")).toMatch(/^Od 2024 r\. koszty operacyjne wzrosły o/);
    expect(lead("zobowiazania-title")).toMatch(/^Strata zmniejsza kapitał własny/);
  });
});

describe("wspólne części raportów finansów", () => {
  it("najnowsze sprawozdanie każdego szpitala (rok w wierszu)", () => {
    const report = decodeFinanceReport(file);
    expect(latestReportRows(report.hospitals, report.years).map((r) => [r.hospital.name, r.reportYear])).toEqual([["Szpital Alfa", "2025"], ["Szpital Beta", "2025"], ["Szpital Gamma", "2025"]]);
    const only2024 = report.hospitals.map((h) => ({ ...h, years: { "2024": h.years["2024"] } })).filter((h) => h.years["2024"]);
    expect(latestReportRows(only2024, report.years).every((r) => r.reportYear === "2024")).toBe(true);
  });

  it("słupki lat: dopisek z kilku części idzie w osobnych liniach pod rokiem", () => {
    const { container } = render(<FinanceYearBars items={[{ year: "2024", value: 5, note: ["mediana 0,98", "z 527 szpitali"] }, { year: "2025", value: 4, note: "jedna linia" }]}
      selected="2025" format={String} label="test" />);
    const texts = [...container.querySelectorAll("text")];
    const y = (t: string) => Number(texts.find((el) => el.textContent === t)!.getAttribute("y"));
    expect(y("z 527 szpitali")).toBeGreaterThan(y("mediana 0,98"));
    expect(y("jedna linia")).toBe(y("mediana 0,98"));
  });

  it("wiersze z oknem: przycisk tylko w wierszach `openable`", () => {
    const onOpen = vi.fn();
    const row = (key: string, n: number) => ({ key, label: key, value: n / 2, color: "#000", valueText: String(n), tooltip: { title: key, lines: [] } });
    render(<FinanceBarRows label="test" rows={[row("a", 2), row("b", 0)]} onOpen={onOpen} openable={(r) => r.valueText !== "0"} openLabel={(r) => `${r.key}: lista`} />);
    fireEvent.click(screen.getByRole("button", { name: "a: lista" }));
    expect(onOpen).toHaveBeenCalledWith("a", expect.any(HTMLElement));
    expect(screen.queryByRole("button", { name: "b: lista" })).not.toBeInTheDocument();
  });

  it("zakres osi udziału kadry: od najmniejszej do największej wartości ze wszystkich par miara × podstawa", () => {
    const rows = rowsForYear(decodeFinanceReport(file).hospitals, "2025");
    // Najmniejszy: same wynagrodzenia, 54%; największy: z usługami obcymi, 74% (przychody = koszty). Margines 4% rozpiętości.
    const [lo, hi] = staffShareDomain(rows)!;
    expect(lo).toBeCloseTo(0.54 - 0.2 * 0.04);
    expect(hi).toBeCloseTo(0.74 + 0.2 * 0.04);
    expect(staffShareDomain([])).toBeUndefined();
  });
});
