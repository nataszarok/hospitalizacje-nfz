/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { dialogMoney } from "@/lib/contractWords";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as baseRender, screen, waitFor, within } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";
import { HospitalPage } from "@/components/hospitals/HospitalPage";
import { buildHospitalPageData, type HospitalGroupRow } from "@/lib/hospitalPage";
import { hospitalPageInput } from "@/lib/__tests__/fixtures/hospitalPageFixture";
import { contractsFixture, paymentFixture } from "@/lib/__tests__/fixtures/hospitalFinanceFixture";
import { buildHospitalCodes } from "@/lib/hospitalCodes";
import { buildHospitalFinance, wardRows } from "@/lib/hospitalFinance";
import { PHONE_QUERY } from "@/lib/useMediaQuery";
import { hospitalStatement } from "@/lib/hospitalStatement";
import { statementFileFixture } from "@/lib/__tests__/fixtures/hospitalStatementFixture";

type Tail = HospitalGroupRow extends [string, ...infer Rest] ? Rest : never;

// Wykres „Ile?” (Plotly) zapamiętuje ślady: test sprawdza linię odniesienia „Sieć PSZ”.
const react = vi.fn(async (...args: unknown[]) => {
  Object.assign(args[0] as HTMLElement, { on: () => {}, removeAllListeners: () => {}, _fullLayout: { _size: { l: 0, t: 0 }, xaxis: { l2p: () => 0, d2l: () => 0 }, yaxis: { l2p: () => 0 } } });
});
// Zakładka Finanse pobiera raport `/finanse` (porównanie z siecią PSZ).
vi.mock("@/lib/staticData", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/staticData")>()),
  loadFinanceReport: async () => (await import("@/lib/__tests__/fixtures/hospitalStatementFixture")).financeReportFixture,
}));
vi.mock("@/lib/plotlyLoader", () => ({ loadPlotly: async () => ({ react, restyle: async () => {} }) }));
// Mantine czyta preferowany motyw z `matchMedia`; jsdom go nie ma.
window.matchMedia ??= ((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as typeof window.matchMedia;
const render = (node: ReactNode) => baseRender(<MantineProvider>{node}</MantineProvider>);

afterEach(() => {
  cleanup();
  react.mockClear();
  window.history.replaceState(null, "", "/szpitale/111");
});

const data = buildHospitalPageData(hospitalPageInput)!;
// Szpital z więcej niż 10 grupami JGP w roku (sekcja „Ile grup daje większość?”) i hospitalizacjami w 5 latach („Jak długo leżą?”).
const rich = {
  ...data,
  groups: Array.from({ length: 11 }, (_, i) => [`A${String(i + 1).padStart(2, "0")}`, `ZABIEG ${i + 1}`, [15, 30], [2, 2], [2, 3], [0, 3_000_000], [1, 2], [55, 100], [4, 2], [0, 10_000_000], i % 2 === 0] as (typeof data.groups)[number]),
};
type Trace = { name: string; line?: { dash?: string; color: string } };

describe("Karta szpitala", () => {
  it("nagłówek: ścieżka do katalogu, poziom sieci, liczby roku i link do porównania z podobnymi", () => {
    render(<HospitalPage data={data} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("SZPITAL ALFA");
    expect(screen.getByRole("link", { name: "Szpitale" })).toHaveAttribute("href", "/szpitale");
    expect(screen.getByText(/sieć szpitali \(PSZ\): III stopnia/)).toBeInTheDocument();
    const kpis = within(document.querySelector<HTMLElement>('dl[aria-label="Liczby szpitala"]')!);
    expect(kpis.getByText("Hospitalizacje 2025").nextSibling).toHaveTextContent("30 hospitalizacji");
    // Telefon: pasek faktów — słowo po liczbie (ukryte na szerokim ekranie, CardKpis).
    expect(kpis.getByText("Łóżka szpitalne (stan 2026)").nextSibling).toHaveTextContent(/łóż(ko|ka|ek)$/);
    // Dopiski: zmiana r/r i udział przyjęć nagłych (2025: 30 z 30); udział hospitalizacji w grupach zabiegowych (A01 zabiegowa).
    expect(kpis.getByText("+100,0% r/r · 100% nagłych")).toBeInTheDocument();
    expect(kpis.getByText("Grupy JGP 2025").parentElement).toHaveTextContent("100% hosp. w zabiegowych");
    // Boks nie podaje miejsca szpitala w rankingu grup („w pierwszej trójce”).
    expect(kpis.getByText("Grupy JGP 2025").parentElement).not.toHaveTextContent("trójce");
    expect(screen.getByRole("link", { name: /^Porównanie z podobnymi szpitalami/ })).toHaveAttribute("href", "/szpitale/eksplorator?hospital=16%7C111&hv=c");
  });

  it("zakładki „Działalność” (aktywna) i „Struktura”; bez danych finansowych bez zakładek Finanse i Umowa NFZ", () => {
    render(<HospitalPage data={data} />);
    expect(screen.getByRole("tab", { name: "Działalność" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Struktura" })).not.toHaveAttribute("aria-disabled");
    expect(screen.getByRole("tab", { name: /Porównanie/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Działalność", "Struktura", "Porównaniewkrótce"]);
    // „Czym dysponuje?” przeniesione do zakładki „Struktura”.
    expect(screen.queryByRole("heading", { name: /Czym dysponuje/ })).not.toBeInTheDocument();
  });

  it("„Za ile leczy?”: grupa z kwotą, miejscem i śmiertelnością wobec Polski; link do karty grupy; rok zmienia tabelę i adres", () => {
    render(<HospitalPage data={data} />);
    const table = () => within(screen.getByRole("heading", { name: /Za ile leczy/ }).closest("section")!);
    const link = table().getByRole("link", { name: "A01" });
    expect(link).toHaveAttribute("href", "/jgp/A01?osrodek=16%7C111");
    const cells = within(link.closest("tr")!).getAllByRole("cell").map((cell) => cell.textContent);
    // 2025: 30 hosp., 3,0 mln zł, 2. z 3 ośrodków, 2 zgony (6,7%; Polska 2,0%), kwota nowa (w 2024 r. brak).
    expect(cells.slice(1, 5)).toEqual(["30", "3,0", "2. z 3", "6,7%"]);
    expect(cells[0]).toContain("Polska: 2,0% śmiertelności");
    // Za mało zgonów oczekiwanych (0,6) do oceny odchylenia: pusta kropka.
    expect(table().getByRole("img", { name: "za mało zgonów do oceny" })).toBeInTheDocument();
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2024" } });
    expect(window.location.search).toBe("?rok=2024");
    // 2024 bez kwot NFZ: bez kolumny kwoty i zmiany.
    expect(within(table().getByRole("link", { name: "A01" }).closest("tr")!).getAllByRole("cell")[1]).toHaveTextContent("15");
    expect(table().queryByRole("columnheader", { name: /NFZ/ })).not.toBeInTheDocument();
  });

  it("„Za ile leczy?”: 10 grup i „Pokaż wszystkie”; sortowanie po kwocie NFZ", () => {
    const many = { ...rich, groups: [...rich.groups, ...Array.from({ length: 12 }, (_, i) => [`B${String(i + 1).padStart(2, "0")}`, `INNA ${i + 1}`, [1, 1], [9, 9], [9, 9], [0, 100_000 * (i + 1)], [0, 0], [10, 10], [0, 0], [0, 1_000_000], false] as (typeof data.groups)[number])] };
    render(<HospitalPage data={many} />);
    const section = screen.getByRole("heading", { name: /Za ile leczy/ }).closest("section")!;
    expect(within(section).getAllByRole("row")).toHaveLength(11);
    // Długa tabela: nazwy kolumn przyklejone pod paskiem zakładek (DESIGN.md 7.1, pkt 7).
    expect(within(section).getByRole("table").className).toMatch(/sticky-head/);
    fireEvent.click(within(section).getByRole("button", { name: "Pokaż wszystkie (23)" }));
    expect(within(section).getAllByRole("row")).toHaveLength(24);
    fireEvent.click(within(section).getByRole("button", { name: /^NFZ/ }));
    expect(within(section).getAllByRole("row")[1]).toHaveTextContent("B01");
  });

  it("„Za ile leczy?”: plakietka „zabiegowa” tylko przy grupie zabiegowej; przełącznik zawęża tabelę i chowa „Pokaż wszystkie”", () => {
    // `rich`: 11 grup, co druga zabiegowa (A01, A03 … A11: 6), plus 12 zachowawczych B01–B12.
    const many = { ...rich, groups: [...rich.groups, ...Array.from({ length: 12 }, (_, i) => [`B${String(i + 1).padStart(2, "0")}`, `INNA ${i + 1}`, [1, 1], [9, 9], [9, 9], [0, 0], [0, 0], [10, 10], [0, 0], [0, 0], false] as (typeof data.groups)[number])] };
    render(<HospitalPage data={many} />);
    const section = within(screen.getByRole("heading", { name: /Za ile leczy/ }).closest("section")!);
    const row = (code: string) => within(section.getByRole("link", { name: code }).closest("tr")!);
    expect(row("A01").getByText("zabiegowa")).toBeInTheDocument();
    expect(row("A02").queryByText("zabiegowa")).not.toBeInTheDocument();
    const kinds = within(section.getByRole("group", { name: "Rodzaj grup JGP" }));
    expect(kinds.getByRole("button", { name: "Wszystkie" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(kinds.getByRole("button", { name: "Zabiegowe" }));
    expect(section.getAllByRole("row")).toHaveLength(7);
    expect(section.queryByRole("button", { name: /Pokaż wszystkie/ })).not.toBeInTheDocument();
    expect(section.getAllByText("zabiegowa")).toHaveLength(6);
    fireEvent.click(kinds.getByRole("button", { name: "Zachowawcze" }));
    expect(section.queryByText("zabiegowa")).not.toBeInTheDocument();
    fireEvent.click(section.getByRole("button", { name: "Pokaż wszystkie (17)" }));
    expect(section.getAllByRole("row")).toHaveLength(18);
  });

  it("przełącznik rodzaju: rodzaj bez grup w roku jest wyłączony", () => {
    render(<HospitalPage data={data} />);
    const kinds = within(screen.getByRole("group", { name: "Rodzaj grup JGP" }));
    expect(kinds.getByRole("button", { name: "Zabiegowe" })).toBeEnabled();
    expect(kinds.getByRole("button", { name: "Zachowawcze" })).toBeDisabled();
  });

  it("„Struktura” (widok=struktura): plakietka sposobu zapłaty z oboma udziałami dla oddziału częściowo w ryczałcie", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={data} />);
    expect(screen.getByRole("tab", { name: "Struktura" })).toHaveAttribute("aria-selected", "true");
    const cardiology = screen.getByText("Oddział kardiologiczny").closest("tr")!;
    // Szczegóły w dymku portalu: najechanie albo fokus, Esc zamyka.
    fireEvent.focus(within(cardiology).getByRole("button", { name: "ryczałt + za pacjentów" }));
    const detail = "100 hospitalizacji oddziału w 2025 r.: 60% w ryczałcie · 40% za pacjentów";
    expect(screen.getByText(detail)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText(detail)).not.toBeInTheDocument();
    expect(within(screen.getByText("Oddział chorób wewnętrznych").closest("tr")!).getByText("ryczałt sieci")).toBeInTheDocument();
    // Nazwa urzędowa kodu, bez nazwy z rejestru („Klinika Chorób Wewnętrznych”).
    expect(screen.queryByText("Klinika Chorób Wewnętrznych")).not.toBeInTheDocument();
  });

  it("rok bez kwot NFZ: „Kwota NFZ” wyłączona, wykres koncentracji pokazuje hospitalizacje; łóżka ze stanem rejestru", () => {
    render(<HospitalPage data={rich} />);
    expect(screen.getByText("Łóżka szpitalne (stan 2026)")).toBeInTheDocument();
    expect(screen.getByText("2 oddziały")).toBeInTheDocument();
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2024" } });
    const concentration = screen.getByRole("heading", { name: /Ile grup daje większość/ }).closest("section")!;
    expect(within(concentration).getByRole("button", { name: "Kwota NFZ" })).toBeDisabled();
    expect(within(concentration).getByRole("button", { name: "Hospitalizacje" })).toHaveAttribute("aria-pressed", "true");
  });

  it("szpital bez hospitalizacji w najnowszym roku: lista tylko lat z danymi, domyślnie ostatni z nich", () => {
    const ended = { ...data, monthly: { ...data.monthly, hospitalizations: data.monthly.hospitalizations.map((value, i) => i >= 12 ? 0 : value) } };
    render(<HospitalPage data={ended} />);
    const select = within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" });
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["2024"]);
    expect(select).toHaveValue("2024");
    expect(screen.getByText("Hospitalizacje 2024")).toBeInTheDocument();
  });

  it("„Ile?” domyślnie w latach; miesiące zapisuje adres", () => {
    render(<HospitalPage data={data} />);
    expect(screen.getByRole("heading", { name: /Ile\?/ })).toHaveTextContent("Hospitalizacje rocznie");
    fireEvent.click(screen.getByRole("button", { name: "Miesiące" }));
    expect(window.location.search).toBe("?okres=miesiace");
  });

  it("„Ile grup daje większość?”: suwak liczby grup i odpowiedź w zdaniu", () => {
    render(<HospitalPage data={rich} />);
    const section = screen.getByRole("heading", { name: /Ile grup daje większość/ }).closest("section")!;
    expect(section).toHaveTextContent(/grup JGP z 11 dają (5\d)%/);
    expect(within(section).getByRole("slider")).toHaveAttribute("aria-valuemax", "11");
    fireEvent.click(within(section).getByRole("button", { name: "Hospitalizacje" }));
    expect(section).toHaveTextContent("hospitalizacji");
  });

  it("mała placówka: bez „Ile grup daje większość?” (najwyżej 10 grup), bez „Jak długo leżą?” (mniej niż 5 lat z danymi)", () => {
    render(<HospitalPage data={data} />);
    expect(screen.queryByRole("heading", { name: /Ile grup daje większość/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Jak długo leżą/ })).not.toBeInTheDocument();
  });

  it("„Jak długo leżą?” od 5 lat z hospitalizacjami", () => {
    const years = ["2021", "2022", "2023", "2024", "2025"];
    const months = years.flatMap((year) => Array.from({ length: 12 }, (_, m) => `${year}-${String(m + 1).padStart(2, "0")}`));
    const series = months.map(() => 1);
    render(<HospitalPage data={{ ...data, years, months, monthly: { hospitalizations: series, deaths: series.map(() => 0), urgent: series }, network: null, durations: { labels: data.durations.labels, values: years.map(() => [1, 1, 1]) } }} />);
    expect(screen.getByRole("heading", { name: /Jak długo leżą/ })).toBeInTheDocument();
  });

  it("„Struktura”: części szpitala w boksach, poradnie, zasoby bez łóżek; tabele z przyklejonym nagłówkiem", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={data} />);
    const parts = within(screen.getByRole("heading", { name: /Z czego składa się szpital/ }).closest("section")!);
    // Leczenie szpitalne: interna, kardiologia i SOR (73 łóżka z 85); opieka długoterminowa: ZOL (12).
    expect(parts.getByText("Leczenie szpitalne").closest("div")).toHaveTextContent("73 łóżka · 86%2 oddziaływ tym SOR 13 (nie oddziały)");
    expect(parts.getByText("Opieka długoterminowa i paliatywna").closest("div")).toHaveTextContent("12 łóżek · 14%ZOL");
    // Miejsca bez łóżek są w sekcji budynków i na liście „Inne miejsca”, nie w częściach szpitala.
    expect(parts.queryByText(/Poza oddziałami|Bez łóżek/)).not.toBeInTheDocument();
    // Nagłówek karty: te same łóżka i oddziały co boks „Leczenie szpitalne”.
    const kpis = within(document.querySelector<HTMLElement>('dl[aria-label="Liczby szpitala"]')!);
    expect(kpis.getByText("Łóżka szpitalne (stan 2026)").parentElement).toHaveTextContent("73 łóżka2 oddziały");
    const buildings = screen.getByRole("heading", { name: /Budynki i oddziały/ }).closest("section")!;
    // Budynek bez łóżek Polna 3 (punkt pobrań) nie ma ramki: jest w kaflu „Inne miejsca”. Budynki z łóżkami rysuje przeglądarka
    // po pomiarze szerokości (jsdom ma szerokość 0) — ich układ sprawdza hospitalStructure.test.ts.
    expect(within(buildings).getByRole("button", { name: /^Inne miejsca/ })).toHaveTextContent("Polna 3, Katowice");
    for (const table of document.querySelectorAll("#panel-struktura table")) expect(table).toHaveClass("sticky-head");
  });

  it("„Struktura”: jedno „Pokaż” i zakładki list; wyszukiwarka otwiera listy i liczy trafienia w zakładkach", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={data} />);
    const details = document.querySelectorAll<HTMLDetailsElement>("#panel-struktura details");
    expect([...details].map((item) => item.open)).toEqual([false]);
    const tabCounts = () => within(screen.getByRole("tablist", { name: "Listy" })).getAllByRole("tab").map((tab) => [tab.textContent, tab.getAttribute("aria-selected")]);
    // Domyślnie oddziały.
    expect(tabCounts()).toEqual([["Oddziały3", "true"], ["Poradnie i pracownie3", "false"], ["Inne miejsca3", "false"]]);
    const search = screen.getByRole("searchbox", { name: /Szukaj oddziału/ });
    fireEvent.change(search, { target: { value: "kardiologiczna" } });
    expect(details[0].open).toBe(true);
    expect(tabCounts()).toEqual([["Oddziały1", "true"], ["Poradnie i pracownie2", "false"], ["Inne miejsca0", "false"]]);
    fireEvent.click(screen.getByRole("tab", { name: /Poradnie/ }));
    // Trafienie podświetlone (<mark>), więc nazwa jest w kilku elementach: szukamy wiersza po tekście.
    const clinic = screen.getAllByRole("row").find((row) => row.textContent?.startsWith("Poradnia kardiologiczna"))!;
    expect(clinic.querySelector("mark")).toHaveTextContent("kardiolog");
    expect(clinic.lastElementChild).toHaveTextContent("2");
    // Nowe zapytanie: pierwsza zakładka z wynikiem. „nocna pomoc” znajduje punkt nocnej i świątecznej opieki.
    fireEvent.change(search, { target: { value: "nocna pomoc" } });
    expect(screen.getByRole("tab", { name: /Inne/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("row").find((row) => row.textContent?.startsWith("Nocna i świąteczna opieka"))).toHaveTextContent("1 punkt");
    fireEvent.change(search, { target: { value: "okulistyka" } });
    expect(screen.getByText(/brak oddziału, poradni i innego miejsca/)).toBeInTheDocument();
  });

  it("„Struktura”: szpital bez oddziałów otwiera zakładkę poradni", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={{ ...data, structure: { ...data.structure!, beds: [] } }} />);
    expect(screen.queryByRole("tab", { name: /Oddziały/ })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Poradnie/ })).toHaveAttribute("aria-selected", "true");
  });

  it("„Struktura”: kompleks — budynki pod różnymi adresami w jednej ramce z nazwą i łóżkami razem, budynki tylko z ulicą", async () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    // Rzut rysuje przeglądarka po pomiarze szerokości: jsdom ma 0, więc szerokość ustawiamy na czas testu.
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    try {
      render(<HospitalPage data={{ ...data, structure: { ...data.structure!, complexes: [{ name: "Szpital Alfa", addresses: [0, 1] }] } }} />);
      const complex = await screen.findByRole("group", { name: "Kompleks Szpital Alfa: 2 budynki na jednym terenie, Katowice" });
      expect(within(complex).getByRole("heading", { name: /^Szpital Alfa · 85 łóżek/ })).toHaveTextContent("Jeden kompleks: 2 budynki na jednym terenie, Katowice");
      // Budynki kompleksu nazywa ulica (bez powtórzonej nazwy placówki i miasta).
      expect(within(complex).getByRole("group", { name: "Budynek Szpitalna 1, Katowice: 73 łóżka" })).toBeInTheDocument();
      expect(within(complex).getByRole("heading", { name: /^Szpitalna 1 · 73 łóżka/ })).not.toHaveTextContent("Katowice");
      expect(within(complex).getByRole("group", { name: "Budynek Leśna 2, Zabrze: 12 łóżek" })).toBeInTheDocument();
    } finally {
      width.mockRestore();
    }
  });

  it("„Struktura”: kompleks z jednym budynkiem z łóżkami to zwykły budynek (pozostałe adresy są w kaflach)", async () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    try {
      render(<HospitalPage data={{ ...data, structure: { ...data.structure!, complexes: [{ name: "Szpital Alfa", addresses: [0, 2] }] } }} />);
      expect(await screen.findByRole("group", { name: "Budynek Szpitalna 1, Katowice: 73 łóżka" })).toBeInTheDocument();
      expect(screen.queryByRole("group", { name: /^Kompleks/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /Polna 3/ })).not.toBeInTheDocument();
    } finally {
      width.mockRestore();
    }
  });

  it("„Struktura”: kafle miejsc bez łóżek zamiast boksów i ramek, okno z tabelą adresów", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={data} />);
    expect(screen.queryByText("Poradnie (AOS)")).not.toBeInTheDocument();
    expect(screen.queryByText("Polna 3, Katowice", { selector: "h3 small" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Podstawowa opieka zdrowotna" })).not.toBeInTheDocument();
    const tile = screen.getByRole("button", { name: /^Poradnie specjalistyczne/ });
    expect(tile).toHaveTextContent(/3 poradnieSzpitalna 1$/);
    // Kafle są na dole części „Budynki i oddziały”; od trzech kategorii rząd wypełnia szerokość karty.
    expect(screen.getByRole("region", { name: /^Budynki i oddziały/ })).toContainElement(tile);
    const list = tile.closest("ul")!;
    expect(list.style.getPropertyValue("--places-wide")).toBe(String(list.children.length));
    expect(list.children.length).toBeGreaterThan(2);
    expect(list.className).not.toMatch(/few/);
    fireEvent.click(tile);
    const dialog = screen.getByRole("dialog", { name: "Poradnie specjalistyczne (AOS)" });
    expect(within(dialog).getByRole("row", { name: /Szpitalna 1/ })).toHaveTextContent("diabetologiczna, kardiologiczna (2)");
    fireEvent.click(within(dialog).getByRole("button", { name: "Zamknij" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("„Struktura”: jeden albo dwa kafle nie rozciągają się na całą szerokość", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={{ ...data, structure: { ...data.structure!, other: [] } }} />);
    const list = screen.getByRole("button", { name: /^Poradnie specjalistyczne/ }).closest("ul")!;
    expect(list.children.length).toBeLessThan(3);
    expect(list.className).toMatch(/few/);
  });

  it("„Struktura”, jeden budynek z łóżkami: kafel w budynku z oddziałami bez powtórzonego adresu, adres w oknie; inny adres bez zmian", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={{ ...data, structure: { ...data.structure!, beds: data.structure!.beds.filter((row) => row[0] === 0) } }} />);
    const tile = screen.getByRole("button", { name: /^Poradnie specjalistyczne/ });
    expect(tile).toHaveTextContent("3 poradniew budynku szpitala");
    expect(screen.getByRole("button", { name: /^Inne miejsca/ })).toHaveTextContent("Polna 3, Katowice");
    fireEvent.click(tile);
    expect(screen.getByRole("dialog")).toHaveTextContent("3 poradnie · Szpitalna 1, Katowice");
  });

  it("„Struktura”, jeden budynek z łóżkami: linia pod adresem bez miejsc, które mają kafel", async () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    const structure = data.structure!, beds = structure.beds.filter((row) => row[0] === 0);
    const other: typeof structure.other = [[0, "npl", "Lekarz", 0], [0, "zrm", "Zespół P", 0], [0, "poz", "Punkt szczepień", 0]];
    try {
      const { unmount } = render(<HospitalPage data={{ ...data, structure: { ...structure, beds, other, clinics: [...structure.clinics, [0, "1472", []]], names: { ...structure.names, 1472: "Szkoła rodzenia" } } }} />);
      expect(await screen.findByRole("button", { name: "Bez łóżek: Szkoła rodzenia · Nocna pomoc" })).toBeInTheDocument();
      // „POZ bez lekarza” znika z linii, więc informacja jest na kaflu.
      expect(screen.getByRole("button", { name: /^Podstawowa opieka/ })).toHaveTextContent("1 punktw budynku szpitala · bez lekarza");
      unmount();
      // Kilka budynków z łóżkami: ta sama linia, kafel z ulicą budynku.
      const several = render(<HospitalPage data={{ ...data, structure: { ...structure, other } }} />);
      expect(await screen.findByRole("button", { name: "Bez łóżek: Nocna pomoc" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Podstawowa opieka/ })).toHaveTextContent(/1 punktSzpitalna 1 · bez lekarza$/);
      several.unmount();
      // Wszystko ma kafel: linii nie ma.
      render(<HospitalPage data={{ ...data, structure: { ...structure, beds, other: [] } }} />);
      expect(await screen.findByRole("group", { name: /^Budynek Szpitalna 1/ })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Bez łóżek:/ })).not.toBeInTheDocument();
    } finally {
      width.mockRestore();
    }
  });

  it("„Struktura”, kilka budynków z łóżkami: krótka linia, ulica na kaflu, w oknie budynki z oddziałami osobno", async () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    const structure = data.structure!;
    const other: typeof structure.other = [[2, "poz", "Lekarz POZ", 1], [1, "poz", "Lekarz POZ", 1], [0, "npl", "Lekarz", 0]];
    try {
      render(<HospitalPage data={{ ...data, structure: { ...structure, other } }} />);
      expect(await screen.findByRole("button", { name: "Bez łóżek: Nocna pomoc" })).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /^Bez łóżek:/ })).toHaveLength(1);
      expect(screen.getByRole("button", { name: /^Poradnie specjalistyczne/ })).toHaveTextContent(/3 poradnieSzpitalna 1$/);
      fireEvent.click(screen.getByRole("button", { name: /^Podstawowa opieka/ }));
      const rows = within(screen.getByRole("dialog")).getAllByRole("row").slice(1).map((row) => row.textContent);
      expect(rows).toEqual(["Budynek z oddziałami", expect.stringContaining("Leśna 2"), "Pozostałe adresy", expect.stringContaining("Polna 3")]);
    } finally {
      width.mockRestore();
    }
  });

  it("„Struktura”: jasny komunikat bez danych rejestru", () => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={{ ...data, structure: null }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Brak danych o oddziałach i łóżkach.");
  });

  it("śmiertelność szpitala sieci: kropkowana linia odniesienia „Sieć PSZ”; KPI z udziałem sieci", async () => {
    render(<HospitalPage data={data} />);
    expect(screen.getByText(/sieć PSZ \d/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("heading", { name: /Ile\?/ }).closest("section")!).getByRole("button", { name: "Śmiertelność" }));
    await waitFor(() => expect((react.mock.calls.at(-1)?.[1] as Trace[] | undefined)?.some((trace) => trace.name === "Sieć PSZ")).toBe(true));
    const traces = react.mock.calls.at(-1)![1] as unknown as Trace[];
    const reference = traces.find((trace) => trace.name === "Sieć PSZ" && trace.line);
    expect(reference?.line?.dash).toBe("dot");
    expect(screen.getByRole("list", { name: "Linie wykresu" })).toHaveTextContent("Sieć PSZ (wszystkie szpitale sieci w Polsce)");
  });

  it("szpital spoza sieci: bez linii odniesienia i bez udziału sieci w KPI", async () => {
    render(<HospitalPage data={{ ...data, pszLevel: null, network: null }} />);
    expect(screen.queryByText(/sieć PSZ \d/)).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("heading", { name: /Ile\?/ }).closest("section")!).getByRole("button", { name: "Śmiertelność" }));
    await waitFor(() => expect((react.mock.calls.at(-1)?.[1] as Trace[] | undefined)?.some((trace) => trace.name?.startsWith("SZPITAL ALFA"))).toBe(true));
    expect((react.mock.calls.at(-1)![1] as unknown as Trace[]).some((trace) => trace.name?.startsWith("Sieć PSZ"))).toBe(false);
    expect(screen.queryByRole("list", { name: "Linie wykresu" })).not.toBeInTheDocument();
  });

  describe("zakładka Umowa NFZ", () => {
    const finance = buildHospitalFinance(contractsFixture, paymentFixture, { nip: "111", years: [{ year: 2025, revenue: 200_000_000, net_result: 5_000_000, net_margin: null }] }, data.years)!;
    const withFinance = { ...data, finance };

    it("bez danych umów i sprawozdania: bez zakładek Umowa NFZ i Finanse, bez zakładki Grupy JGP", () => {
      render(<HospitalPage data={data} />);
      expect(screen.queryByRole("tab", { name: /Umowa NFZ/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: /Finanse/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: /Grupy JGP/ })).not.toBeInTheDocument();
    });

    const openContract = (item: typeof withFinance = withFinance) => {
      window.history.replaceState(null, "", "/szpitale/111?widok=umowa");
      return render(<HospitalPage data={item} />);
    };
    const region = (name: RegExp) => screen.getByRole("heading", { level: 2, name }).closest("section")!;

    it("zakładka w adresie (widok=umowa); sześć sekcji od ogółu do szczegółu, bez słowa „sprzedaż”", () => {
      render(<HospitalPage data={withFinance} />);
      fireEvent.click(screen.getByRole("tab", { name: "Umowa NFZ" }));
      expect(window.location.search).toBe("?widok=umowa");
      expect(screen.getByRole("tab", { name: "Umowa NFZ" })).toHaveAttribute("aria-selected", "true");
      const panel = screen.getByRole("tabpanel");
      expect(within(panel).getAllByRole("heading", { level: 2 }).map((heading) => heading.querySelector("span")?.textContent ?? heading.textContent)).toEqual([
        "Jak NFZ płaci szpitalowi?", "Ile NFZ płaci szpitalowi?", "Za co płaci NFZ?", "Czy ryczałt nadąża za leczeniem?", "Za których pacjentów NFZ płaci osobno?", "Jak NFZ płaci za oddziały?",
      ].map((question) => expect.stringContaining(question)));
      // Bez porównania umów z przychodami w procentach: umowy nie mają POZ, a sprawozdanie obejmuje cały podmiot.
      expect(panel).not.toHaveTextContent("Umowy / przychody");
      // Szpital niczego nie sprzedaje; wynik i marża są tylko w zakładce Finanse.
      expect(panel).not.toHaveTextContent(/sprzeda/i);
      expect(screen.queryByText(/^Wynik netto/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("tab", { name: "Działalność" }));
      expect(window.location.search).toBe("");
    });

    it("„Ile NFZ płaci?”: rok pod słupkiem zmienia rok karty; słupek otwiera umowę tego roku", () => {
      openContract();
      const section = region(/Ile NFZ płaci szpitalowi/);
      expect(within(section).getByRole("list", { name: "Zmiana umów od 2024 do 2025 r. według pozycji" })).toHaveTextContent("Umowy razem+84,0 mln zł");
      fireEvent.click(within(section).getByRole("button", { name: "Umowa w 2024 r.: pozycje" }));
      const dialog = screen.getByRole("dialog", { name: "Wszystkie pozycje umowy, 2024" });
      expect(within(dialog).getAllByRole("row")).toHaveLength(3);
      expect(dialog).toHaveTextContent("Plan: 86,0 mln zł.");
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.click(within(section).getByRole("button", { name: "2024" }));
      const params = new URLSearchParams(window.location.search);
      expect([params.get("rok"), params.get("widok")]).toEqual(["2024", "umowa"]);
      // 2024 to pierwszy rok i nie ma zestawienia świadczeń.
      expect(region(/Ile NFZ płaci szpitalowi/)).toHaveTextContent("2024 to pierwszy rok w danych.");
      expect(screen.getAllByText(/Brak rozliczeń grup JGP w 2024 r\./)).toHaveLength(2);
    });

    it("„Za co płaci NFZ?”: pozycja z mapy otwiera okno z planem, zapisem umowy i grupami JGP", () => {
      openContract();
      const section = region(/Za co płaci NFZ/);
      expect(section).toHaveTextContent("Największe pozycje: ryczałt sieci szpitali (PSZ) 59%, SOR i izba przyjęć 12%");
      fireEvent.click(within(section).getByRole("button", { name: "Wszystkie pozycje umowy (8)" }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Kardiologia inwazyjna/ }));
      const dialog = screen.getByRole("dialog", { name: "Kardiologia inwazyjna i KOS-zawał, 2025" });
      expect(within(dialog).getByText("Kardiologia - hospitalizacja E10, E11,E12G ,E15")).toBeInTheDocument();
      expect(within(dialog).getByRole("link", { name: "E10" })).toHaveAttribute("href", "/jgp/E10?osrodek=16%7C111");
      fireEvent.click(within(dialog).getByRole("button", { name: "Wróć" }));
      expect(screen.getByRole("dialog", { name: "Wszystkie pozycje umowy, 2025" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
    });

    it("„Czy ryczałt rośnie jak w innych szpitalach?”: indeks wobec średniej poziomu, dymek z kwotą i zmianą r/r; bez ryczałtu — bez sekcji", () => {
      const lumpIndex = { baseYear: "2024", ownValues: [93_800_000, 184_100_000], own: [100, 196], level: "III stopnia", levelMean: [100, 216], levelCount: [63, 63], allMean: [100, 229], allCount: [554, 554] };
      const { unmount } = openContract({ ...withFinance, finance: { ...finance, lumpIndex } });
      const section = region(/Czy ryczałt rośnie jak w innych szpitalach/);
      expect(section).toHaveTextContent("Od 2024 r.: +96%; średnia szpitali PSZ III stopnia: +116%.");
      expect(section).toHaveTextContent("Pobyty w ryczałcie były warte 30,0 mln zł, czyli 30% jego kwoty.");
      const year = within(section).getByRole("button", { name: "2025: Ten szpital 196, Średnia szpitali PSZ III stopnia 216, Średnia sieci PSZ 229" });
      expect(year).toHaveAttribute("aria-pressed", "true");
      fireEvent.mouseEnter(year);
      const tooltip = within(section).getByRole("tooltip");
      expect(tooltip).toHaveTextContent("Ten szpital: 196 · 184 mln zł · +96,0% r/r");
      expect(tooltip).toHaveTextContent("Średnia sieci PSZ: 229 · +129,0% r/r");
      unmount();
      openContract({ ...withFinance, finance: { ...finance, plan: finance.plan.map((values, i) => i === 0 ? values.map(() => 0) : values) } });
      expect(screen.queryByRole("heading", { name: /Czy ryczałt/ })).not.toBeInTheDocument();
      expect(region(/Jak NFZ płaci szpitalowi/)).not.toHaveTextContent("Stała kwota na rok");
    });

    it("„Za których pacjentów NFZ płaci osobno?”: rozliczenie wobec planu tych samych zakresów", () => {
      openContract();
      const section = region(/Za których pacjentów NFZ płaci osobno/);
      expect(section).toHaveTextContent("Szpital rozliczył 18,0 mln zł przy planie 20,0 mln zł (90%).");
      expect(within(section).getAllByRole("listitem")[0]).toHaveTextContent("Oddziały dziecięcebez limitu od 2021 r.11,0 mln zł92% planu");
    });

    it("dawny adres widok=finanse bez sprawozdania otwiera Umowę NFZ; oddział otwiera okno z zakresami", () => {
      window.history.replaceState(null, "", "/szpitale/111?widok=finanse");
      render(<HospitalPage data={withFinance} />);
      expect(screen.getByRole("tab", { name: "Umowa NFZ" })).toHaveAttribute("aria-selected", "true");
      const section = region(/Jak NFZ płaci za oddziały/);
      expect(section).toHaveTextContent("W całym szpitalu 63% wartości jest w ryczałcie.");
      fireEvent.click(within(section).getByRole("button", { name: /^Kardiologia: szczegóły/ }));
      const dialog = screen.getByRole("dialog", { name: "Kardiologia, 2025" });
      expect(dialog).toHaveTextContent("W ryczałcie 81%, za każdego pacjenta 19%.");
      expect(dialog).toHaveTextContent("za każdego pacjenta · zakres 03.4100.130.02");
    });

    const groupE: HospitalGroupRow = ["E53", ...(data.groups[0].slice(1) as Tail)];
    describe("wspólny układ wszystkich kart", () => {
      it("Umowa NFZ: „za każdego pacjenta” z wyjaśnieniem na stronie, bez wykresu podziału w latach, wszystkie oddziały na jednej liście", () => {
        openContract();
        const panel = screen.getByRole("tabpanel");
        expect(panel).not.toHaveTextContent(/za (każdy )?pobyt(?! pacjenta)/i);
        // Wstęp jest pierwszą sekcją zakładki.
        expect(within(panel).getAllByRole("heading", { level: 2 })[0]).toHaveTextContent("Jak NFZ płaci szpitalowi?");
        expect(region(/Jak NFZ płaci szpitalowi/)).toHaveTextContent("Stała kwota na rok");
        expect(within(panel).queryByRole("heading", { name: "Cztery sposoby zapłaty w latach" })).not.toBeInTheDocument();
        expect(region(/Za których pacjentów NFZ płaci osobno/)).toBeInTheDocument();
        const wards = region(/Jak NFZ płaci za oddziały/);
        expect(within(wards).queryByRole("heading", { name: "Podział w latach" })).not.toBeInTheDocument();
        const bar = within(within(wards).getByRole("list", { name: "Wartość grup JGP w 2025 r.: w ryczałcie i za każdego pacjenta" })).getByRole("listitem");
        fireEvent.mouseEnter(bar);
        expect(within(wards).getByRole("tooltip")).toHaveTextContent("wartość grup JGP: 48,0 mln zł");
        expect(within(wards).getByRole("tooltip")).toHaveTextContent("W ryczałcie: 30,0 mln zł");
        expect(within(wards).getByRole("tooltip")).toHaveTextContent(/Udział ryczałtu w latach: 2025\s–\s63%\./);
        fireEvent.mouseLeave(bar);
        expect(within(wards).queryByRole("button", { name: /Wszystkie oddziały/ })).not.toBeInTheDocument();
        expect(within(within(wards).getByRole("list", { name: "Oddziały według wartości grup JGP" })).getAllByRole("listitem")).toHaveLength(wardRows(finance, 1).length);
      });

      it("„Ile NFZ płaci szpitalowi?”: bez kafli i liczb nad słupkami; kwoty w dymku roku i w oknie umowy", () => {
        openContract();
        const section = region(/Ile NFZ płaci szpitalowi/);
        expect(section).not.toHaveTextContent("Umowy z NFZ 2025");
        const bar = within(within(section).getByRole("list", { name: /Umowy z NFZ razem w latach/ })).getAllByRole("listitem")[1];
        expect(bar).toHaveTextContent(/^2025$/);
        fireEvent.mouseEnter(bar);
        const tooltip = within(section).getByRole("tooltip");
        expect(tooltip).toHaveTextContent("razem 170 mln zł (+97,7% r/r)");
        expect(tooltip).toHaveTextContent(/Ryczałt i dopłaty: .* mln zł \(\d+%\)/);
        expect(tooltip).toHaveTextContent(/Za każdego pacjenta: .* mln zł \(\d+%\)/);
        expect(tooltip).toHaveTextContent("Przychody z leczenia: 200 mln zł");
        fireEvent.click(within(section).getByRole("button", { name: "Umowa w 2025 r.: pozycje" }));
        expect(screen.getByRole("dialog")).toHaveTextContent("Przychody z leczenia: 200 mln zł");
      });

      it("ryczałt: sam indeks, wartość leczenia w dymku", () => {
        const lumpIndex = { baseYear: "2024", ownValues: [93_800_000, 100_000_000], own: [100, 107], level: "III stopnia", levelMean: [100, 116], levelCount: [63, 63], allMean: [100, 129], allCount: [554, 554] };
        openContract({ ...withFinance, finance: { ...finance, lumpIndex } });
        const section = region(/Czy ryczałt rośnie jak w innych szpitalach/);
        expect(within(section).queryByRole("heading", { name: "Ryczałt a wartość leczenia" })).not.toBeInTheDocument();
        fireEvent.mouseEnter(within(section).getByRole("button", { name: /^2025: Ten szpital 107/ }));
        expect(within(section).getByRole("tooltip")).toHaveTextContent("Leczenie w ryczałcie warte: 30,0 mln zł (30% ryczałtu)");
      });

      it("POZ z planem 0 zł: wyjaśnienie tylko w dymku „?”, bez akapitu nad wykresem", () => {
        openContract({ ...withFinance, finance: { ...finance, pozWithoutPlan: [1] } });
        expect(region(/Ile NFZ płaci szpitalowi/)).not.toHaveTextContent("POZ");
      });

      /** Otwiera dymek „?” sekcji i zwraca jego treść. */
      const help = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); return screen.findByRole("tooltip"); };

      it("dymek „?” umów: tekst o POZ tylko dla szpitala z POZ; zdanie o przychodach tylko, gdy są wyższe niż umowy", async () => {
        const first = openContract({ ...withFinance, finance: { ...finance, pozWithoutPlan: [1] } });
        const tip = await help("Skąd są kwoty umów");
        expect(tip).toHaveTextContent("Umowy nie pokazują pieniędzy za POZ. Szpital prowadzi podstawową opiekę zdrowotną. NFZ płaci za nią stawkę za każdego zapisanego pacjenta, a w planie umowy wpisuje 0 zł. To jeden z powodów, dla których przychody z leczenia są wyższe niż umowy.");
        first.unmount();
        const second = openContract({ ...withFinance, finance: { ...finance, pozWithoutPlan: [1], revenue: finance.revenue.map(() => 1) } });
        const low = await help("Skąd są kwoty umów");
        expect(low).toHaveTextContent("wpisuje 0 zł.");
        expect(low).not.toHaveTextContent("To jeden z powodów");
        second.unmount();
        openContract();
        expect(await help("Skąd są kwoty umów")).not.toHaveTextContent("POZ");
      });

      it("dymek „?” pozycji umowy: te same sposoby zapłaty co w legendzie, bez klikania legendy", async () => {
        openContract();
        const legend = within(region(/Za co płaci NFZ/)).getByRole("list", { name: "Legenda" });
        const names = within(legend).getAllByRole("listitem").map((item) => item.textContent!);
        expect(within(legend).queryByRole("button")).not.toBeInTheDocument();
        const tip = await help("Jak czytać pozycje umowy");
        expect([...tip.querySelectorAll("b")].map((term) => term.textContent)).toEqual(["Prostokąt", ...names]);
        expect(tip).not.toHaveTextContent("albo sposób zapłaty, żeby");
      });

      it("umowy podmiotu w kilku województwach: przychody opisane jako cały podmiot; jedno województwo — bez zdania", () => {
        const { unmount } = openContract({ ...withFinance, finance: { ...finance, regions: [1, 9] } });
        const section = region(/Ile NFZ płaci szpitalowi/);
        expect(section).toHaveTextContent("Ten sam podmiot (NIP) ma umowy szpitalne w 9 województwach.");
        const bars = within(within(section).getByRole("list", { name: /Umowy z NFZ razem w latach/ })).getAllByRole("listitem");
        fireEvent.mouseEnter(bars[1]);
        expect(within(section).getByRole("tooltip")).toHaveTextContent("Przychody z leczenia: 200 mln zł (cały podmiot, 9 woj.)");
        unmount();
        openContract({ ...withFinance, finance: { ...finance, regions: [1, 1] } });
        expect(region(/Ile NFZ płaci szpitalowi/)).not.toHaveTextContent("podmiot");
      });

      it("okno pozycji: słupki bez liczb, kwota roku w dymku", () => {
        openContract();
        fireEvent.click(within(region(/Za co płaci NFZ/)).getByRole("button", { name: "Wszystkie pozycje umowy (8)" }));
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Kardiologia inwazyjna/ }));
        const bar = within(within(screen.getByRole("dialog")).getByRole("list", { name: /plan w latach/ })).getAllByRole("listitem")[1];
        expect(bar).toHaveTextContent(/^2025$/);
        fireEvent.mouseEnter(bar);
        expect(screen.getByRole("tooltip")).toHaveTextContent("8,00 mln zł");
      });

      it("okna: kwoty zawsze w mln zł", () => {
        openContract();
        fireEvent.click(within(region(/Jak NFZ płaci za oddziały/)).getByRole("button", { name: /^Kardiologia: szczegóły/ }));
        const dialog = screen.getByRole("dialog", { name: "Kardiologia, 2025" });
        expect(within(dialog).getByRole("columnheader", { name: "Wartość (mln zł)" })).toBeInTheDocument();
        expect(dialog).not.toHaveTextContent("tys. zł");
        expect(dialogMoney.text(464_000)).toBe("0,46 mln zł");
        expect(dialogMoney.text(900)).toBe("<0,01 mln zł");
        expect(dialogMoney.column([2_030_080, 900]).format(2_030_080)).toBe("2,03");
      });

      it("Działalność: średnia kwota na pacjenta zamiast krotności średniej", () => {
        window.history.replaceState(null, "", "/szpitale/111");
        render(<HospitalPage data={{ ...withFinance, groups: [...data.groups, groupE] }} />);
        const section = region(/Gdzie są pieniądze/);
        expect(within(section).getByRole("columnheader", { name: "Średnio na pacjenta (tys. zł)" })).toBeInTheDocument();
        expect(within(section).queryByRole("columnheader", { name: "Pobyt wobec średniej" })).not.toBeInTheDocument();
      });
    });

    describe("okno ze wszystkimi grupami JGP", () => {
      // Sekcja JGP ma wiersz, gdy szpital ma w niej hospitalizacje.
      const openTab = () => {
        window.history.replaceState(null, "", "/szpitale/111?widok=umowa");
        render(<HospitalPage data={{ ...withFinance, groups: [...data.groups, groupE] }} />);
      };
      const sectionOf = (name: RegExp) => screen.getByRole("heading", { name }).closest("section")!;
      const codes = (dialog: HTMLElement) => within(dialog).getAllByRole("link").map((link) => link.textContent);
      beforeEach(() => vi.stubGlobal("fetch", vi.fn(async (url: string) => {
        if (!String(url).endsWith("/kody.json")) throw new Error(`nieoczekiwany adres ${url}`);
        return { ok: true, json: async () => buildHospitalCodes(paymentFixture) };
      })));
      afterEach(() => vi.unstubAllGlobals());

      it("oddział: kody od największej wartości, udział i sposób zapłaty; zakres zawęża listę; Esc zamyka i oddaje fokus", async () => {
        openTab();
        const button = within(sectionOf(/Jak NFZ płaci za oddziały/)).getByRole("button", { name: /^Kardiologia: szczegóły/ });
        fireEvent.click(button);
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Wszystkie grupy JGP oddziału z kwotami (2)" }));
        const dialog = screen.getByRole("dialog", { name: /^Kardiologia: grupy JGP, 2025/i });
        await waitFor(() => expect(codes(dialog)).toEqual(["E53", "E10"]));
        const row = within(dialog).getByRole("link", { name: "E53" }).closest("tr")!;
        expect(row.textContent!.replace(/\s/g, " ")).toContain("31,00");
        expect(row).toHaveTextContent("83,8%");
        expect(within(row).getByRole("img", { name: "97% ryczałt · 3% za pacjenta" })).toBeInTheDocument();
        expect(within(dialog).getByRole("link", { name: "E53" })).toHaveAttribute("href", "/jgp/E53?osrodek=16%7C111&rok=2025");
        const select = within(dialog).getByRole("combobox", { name: "Zakres umowy" });
        fireEvent.change(select, { target: { value: "1" } });
        expect(codes(dialog)).toEqual(["E10", "E53"]);
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(button).toHaveFocus();
      });

      it("„Gdzie są pieniądze?” w Działalności: kliknięcie sekcji JGP pokazuje tylko jej grupy", async () => {
        openTab();
        expect(screen.queryByRole("heading", { name: /Gdzie są pieniądze/ })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("tab", { name: "Działalność" }));
        fireEvent.click(within(sectionOf(/Gdzie są pieniądze/)).getAllByRole("button", { name: /^E .*pokaż grupy JGP/ })[0]);
        const dialog = screen.getByRole("dialog", { name: /^E .*: grupy JGP, 2025/ });
        await waitFor(() => expect(codes(dialog)).toEqual(["E53", "E10"]));
        // Cały wiersz otwiera to samo okno; fokus wraca na przycisk z nazwą sekcji.
        fireEvent.keyDown(document, { key: "Escape" });
        const button = within(sectionOf(/Gdzie są pieniądze/)).getByRole("button", { name: /^E .*pokaż grupy JGP/ });
        fireEvent.click(button.closest("tr")!.cells[1]);
        expect(screen.getByRole("dialog", { name: /^E .*: grupy JGP, 2025/ })).toBeInTheDocument();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(button).toHaveFocus();
      });
    });
  });

  describe("zakładka Finanse (sprawozdanie z KRS)", () => {
    const statement = hospitalStatement(statementFileFixture, "111")!;
    const finance = buildHospitalFinance(contractsFixture, paymentFixture, undefined, data.years)!;
    const withStatement = { ...data, finance, statement };

    it("zakładki: Finanse przed Umową NFZ; adres widok=finanse; pięć sekcji", async () => {
      render(<HospitalPage data={withStatement} />);
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Działalność", "Struktura", "Finanse", "Umowa NFZ", "Porównaniewkrótce"]);
      fireEvent.click(screen.getByRole("tab", { name: "Finanse" }));
      expect(window.location.search).toBe("?widok=finanse");
      for (const question of ["Czy szpital pokrywa koszty?", "Na co szpital wydaje pieniądze?", "Ile szpital jest winien?", "Jak wypada na tle innych szpitali?", "Skąd te liczby?"]) {
        expect(screen.getByRole("heading", { name: new RegExp(question.replace("?", "\\?")) })).toBeInTheDocument();
      }
      // Porównanie: trzy inne szpitale (bez tego szpitala w raporcie); przyciski par miar, dwie góry naraz z opisem szpitala i mediany.
      expect(await screen.findByText(/Na tle 3 szpitali sieci PSZ/)).toBeInTheDocument();
      const measures = screen.getByRole("group", { name: "Miary" });
      expect(within(measures).getAllByRole("button").map((b) => b.textContent)).toEqual(["Wynik, kadra i usługi obce", "Płynność", "Zadłużenie"]);
      expect(within(measures).getByRole("button", { name: "Wynik, kadra i usługi obce" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("img", { name: /^Marża netto: ten szpital 2,7%, mediana sieci −2,0%/ })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: /^Kadra i usługi obce: ten szpital/ })).toBeInTheDocument();
      fireEvent.click(within(measures).getByRole("button", { name: "Płynność" }));
      expect(within(measures).getByRole("button", { name: "Płynność" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("img", { name: /^Płynność bieżąca: ten szpital 0,90/ })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: /^Płynność szybka: ten szpital 0,80, mediana sieci 0,64/ })).toBeInTheDocument();
      expect(screen.queryByRole("img", { name: /^Marża netto: ten szpital/ })).not.toBeInTheDocument();
      // Struktura kosztów jako mapa prostokątów, przyrost kosztów jako wodospad.
      expect(screen.getByRole("list", { name: "Struktura kosztów operacyjnych, 2025, udział w przychodach" })).toBeInTheDocument();
      expect(screen.getByRole("list", { name: "Przyrost kosztów według rodzaju, 2024–2025" })).toHaveTextContent("+25,0 mln zł");
    });

    it("„Na co szpital wydaje pieniądze?”: udział domyślnie od przychodów, przełącznik w nagłówku liczy od kosztów", () => {
      window.history.replaceState(null, "", "/szpitale/111?widok=finanse");
      render(<HospitalPage data={withStatement} />);
      const costs = screen.getByRole("heading", { name: /Na co szpital wydaje pieniądze/ }).closest("section")!;
      const toggle = within(costs).getByRole("group", { name: "Udział liczony od" });
      expect(within(toggle).getByRole("button", { name: "Od przychodów" })).toHaveAttribute("aria-pressed", "true");
      // 2025: przychody 220 mln zł, koszty operacyjne 210 mln zł, wynagrodzenia i składki 84 mln zł, usługi obce 60 mln zł.
      expect(costs).toHaveTextContent("W 2025 r. wynagrodzenia i składki to 38% przychodów. Razem z usługami obcymi (w tym kontrakty): 65%. Koszty operacyjne razem: 95% przychodów.");
      fireEvent.click(within(toggle).getByRole("button", { name: "Od kosztów" }));
      expect(within(toggle).getByRole("button", { name: "Od kosztów" })).toHaveAttribute("aria-pressed", "true");
      expect(costs).toHaveTextContent("W 2025 r. wynagrodzenia i składki to 40% kosztów operacyjnych. Razem z usługami obcymi (w tym kontrakty): 69%.");
      expect(costs).not.toHaveTextContent("Koszty operacyjne razem: 95% przychodów");
      expect(within(costs).getByRole("list", { name: "Struktura kosztów operacyjnych, 2025, udział w kosztach operacyjnych" })).toBeInTheDocument();
    });

    it("telefon: zwarty układ — krótkie nazwy; zobowiązania i źródła pod wspólnym przyciskiem „Pokaż…”", async () => {
      const original = window.matchMedia;
      window.matchMedia = ((query: string) => ({ ...original(query), matches: query === PHONE_QUERY })) as typeof window.matchMedia;
      try {
        window.history.replaceState(null, "", "/szpitale/111?widok=finanse");
        render(<HospitalPage data={withStatement} />);
        const section = (name: RegExp) => screen.getByRole("heading", { name }).closest("section")!;
        expect(section(/Czy szpital pokrywa koszty/).closest("[data-compact-phone]")).not.toBeNull();
        const steps = screen.getByRole("list", { name: /Od wyniku z leczenia do wyniku netto/ });
        expect(steps).toHaveTextContent("Leczenie i inne usługi−10,0 mln zł");
        expect(section(/Na co szpital wydaje/)).toHaveTextContent("Które koszty rosły od 2024 r.?");
        expect(section(/Na co szpital wydaje/)).not.toHaveTextContent("Najbardziej zmieniła się pozycja");
        expect(section(/Ile szpital jest winien/)).toHaveTextContent("Do zapłaty w ciągu roku");
        expect(await screen.findByRole("button", { name: "Wynik, kadra i usługi obce" })).toHaveTextContent("Wynik i kadra");
        expect(section(/Skąd te liczby/).querySelector("details")).not.toHaveAttribute("open");
        expect(section(/Skąd te liczby/).querySelector("summary")).toHaveTextContent(/^Pokaż źródła danych \(.+\)$/);
        const debt = within(section(/Ile szpital jest winien/)).getByRole("button", { name: /^Pokaż wszystkie zobowiązania \(\d+\)$/ });
        fireEvent.click(debt);
        const dialog = screen.getByRole("dialog", { name: /Komu szpital jest winien/ });
        expect(dialog).toHaveTextContent("Zobowiązania na koniec 2025 r.");
        // Liczba na przycisku = liczba tytułów w oknie.
        expect(within(dialog).getByRole("list", { name: /^Zobowiązania według tytułu/ }).querySelectorAll('[role="listitem"]')).toHaveLength(Number(debt.textContent!.match(/\d+/)![0]));
      } finally { window.matchMedia = original; }
    });

    it("wynik, koszty i zobowiązania roku karty; rok bez sprawozdania — brak danych i przyciski lat", () => {
      window.history.replaceState(null, "", "/szpitale/111?widok=finanse");
      const { unmount } = render(<HospitalPage data={withStatement} />);
      const result = screen.getByRole("heading", { name: /Czy szpital pokrywa koszty/ }).closest("section")!;
      expect(result).toHaveTextContent("Tak. Zysk netto w 2025 r.: 6,0 mln zł");
      expect(result).toHaveTextContent("Na samym leczeniu i usługach szpital traci 10,0 mln zł.");
      // Linie przychodów i kosztów ogółem we wszystkich latach, wynik netto nad każdym rokiem.
      const lines = within(result).getByRole("list", { name: /^Przychody i koszty w latach/ });
      expect(within(lines).getByLabelText(/^2025: przychody 220 mln zł, koszty/)).toBeInTheDocument();
      expect(within(lines).getAllByRole("listitem").length).toBeGreaterThanOrEqual(2);
      // Bez przejść między zakładkami Finanse i Umowa NFZ.
      expect(screen.queryByRole("button", { name: /Umowa NFZ →|w zakładce Finanse/ })).not.toBeInTheDocument();
      expect(within(result).getByRole("list", { name: /Od wyniku z leczenia do wyniku netto/ })).toHaveTextContent("Wynik netto 2025+6,0 mln zł");
      const costs = screen.getByRole("heading", { name: /Na co szpital wydaje pieniądze/ }).closest("section")!;
      expect(costs).toHaveTextContent("Od 2024 r. koszty operacyjne wzrosły o 25,0 mln zł (+13,5%). Najbardziej zmieniła się pozycja „wynagrodzenia”: +10,0 mln zł.");
      const debt = screen.getByRole("heading", { name: /Ile szpital jest winien/ }).closest("section")!;
      expect(debt).toHaveTextContent("Fundusz własny jest ujemny: −4,0 mln zł.");
      expect(within(debt).getByText("Płynność bieżąca").nextSibling).toHaveTextContent("0,90");
      // Wszystkie lata: zobowiązania razem (słupki bez części), płynność (aktywa obrotowe wobec zobowiązań krótkoterminowych).
      const totals = within(debt).getByRole("list", { name: /^Zobowiązania razem w latach/ });
      expect(within(totals).getAllByRole("listitem")).toHaveLength(within(debt).getAllByRole("listitem", { name: /^\d{4}: aktywa/ }).length);
      // Dymek słupka: odsetek przychodów i podział na tytuły.
      fireEvent.mouseEnter(within(totals).getAllByRole("listitem").at(-1)!);
      expect(screen.getByRole("tooltip")).toHaveTextContent("Komu szpital jest winien");
      expect(screen.getByRole("tooltip")).toHaveTextContent("rocznych przychodów");
      // Tytuły zobowiązań nie stoją pod wykresem: kliknięcie słupka otwiera okno z tytułami w latach (słupki lat obok siebie).
      expect(within(debt).queryByRole("list", { name: /^Zobowiązania według tytułu w latach/ })).not.toBeInTheDocument();
      fireEvent.click(within(debt).getByRole("button", { name: "Komu szpital jest winien w 2025 r.?" }));
      const dialog = screen.getByRole("dialog", { name: /Komu szpital jest winien\? Bilans na 31 grudnia 2025/ });
      const titles = within(dialog).getByRole("list", { name: /^Zobowiązania według tytułu w latach/ });
      expect(within(titles).getAllByRole("listitem")[0].getAttribute("aria-label")).toMatch(/^[^:]+: \d{4} /);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(within(debt).getByRole("list", { name: /^Płynność bieżąca w latach/ })).toHaveTextContent("0,90płynność");
      // Objaśnienia pojęć pod „?” przy boksach.
      expect(within(debt).getByRole("button", { name: "Czym jest fundusz własny" })).toBeInTheDocument();
      expect(within(debt).getByRole("button", { name: "Czym jest płynność bieżąca" })).toBeInTheDocument();
      unmount();
      window.history.replaceState(null, "", "/szpitale/111?widok=finanse&rok=2023");
      render(<HospitalPage data={{ ...withStatement, years: ["2023", ...withStatement.years.slice(1)] }} />);
      expect(screen.getByRole("heading", { name: /Brak danych o finansach/ })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /Czy szpital pokrywa koszty/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Pokaż 2025" }));
      expect(new URLSearchParams(window.location.search).get("rok")).toBeNull();
      expect(screen.getByRole("heading", { name: /Czy szpital pokrywa koszty/ })).toBeInTheDocument();
    });
  });
});

/** Telefon do 639 px: `matchMedia` odpowiada „tak” tylko na zapytanie telefonu. */
function onPhone(run: () => void | Promise<void>) {
  return async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...original(query), matches: query === PHONE_QUERY })) as typeof window.matchMedia;
    try { await run(); } finally { window.matchMedia = original; }
  };
}

describe("Karta szpitala na telefonie", () => {
  const section = (name: RegExp) => screen.getByRole("heading", { name }).closest("section")!;

  it("„Ile grup daje większość?”: bez przełącznika miary, zawsze kwota NFZ; rok bez kwot — hospitalizacje", onPhone(() => {
    render(<HospitalPage data={rich} />);
    const box = section(/Ile grup daje większość/);
    expect(within(box).queryByRole("group", { name: "Miara" })).not.toBeInTheDocument();
    expect(box).toHaveTextContent("kwoty NFZ za grupy JGP");
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2024" } });
    expect(section(/Ile grup daje większość/)).toHaveTextContent("% hospitalizacji");
  }));

  it("„Jak długo leżą?”: słupki bez liczb, dotknięcie roku otwiera udziały", onPhone(() => {
    const years = ["2021", "2022", "2023", "2024", "2025"];
    const months = years.flatMap((year) => Array.from({ length: 12 }, (_, m) => `${year}-${String(m + 1).padStart(2, "0")}`));
    const series = months.map(() => 1);
    render(<HospitalPage data={{ ...data, years, months, monthly: { hospitalizations: series, deaths: series.map(() => 0), urgent: series }, network: null, durations: { labels: data.durations.labels, values: years.map(() => [1, 1, 2]) } }} />);
    const list = screen.getByRole("list", { name: "Długość pobytu w latach" });
    expect(list).not.toHaveTextContent("%");
    fireEvent.click(within(list).getByLabelText(/^2023:/));
    expect(screen.getByRole("dialog")).toHaveTextContent(/2023.*25,0%.*25,0%.*50,0%/);
  }));

  it("lista grup JGP: „Pokaż kolejne…” dokłada porcję, na końcu „Pokaż mniej”", onPhone(() => {
    const many = { ...rich, groups: Array.from({ length: 35 }, (_, i) => [`B${String(i + 1).padStart(2, "0")}`, ...rich.groups[0].slice(1)] as (typeof rich.groups)[number]) };
    render(<HospitalPage data={many} />);
    const box = section(/Za ile leczy/), rows = () => within(box).getAllByRole("row").length - 1;
    expect(rows()).toBe(10);
    fireEvent.click(within(box).getByRole("button", { name: "Pokaż kolejnych 20 grup (10 z 35)" }));
    expect(rows()).toBe(30);
    fireEvent.click(within(box).getByRole("button", { name: "Pokaż wszystkie grupy (35)" }));
    expect(rows()).toBe(35);
    fireEvent.click(within(box).getByRole("button", { name: "Pokaż mniej" }));
    expect(rows()).toBe(10);
  }));

  it("„Struktura”: jeden przycisk listy; wiersz otwiera arkusz i zostaje tym samym przyciskiem; Esc zamyka", onPhone(() => {
    window.history.replaceState(null, "", "/szpitale/111?widok=struktura");
    render(<HospitalPage data={data} />);
    const summary = section(/Oddziały i poradnie/).querySelector("summary")!;
    expect(summary).toHaveTextContent(/^Pokaż pełną listę$/);
    const row = () => within(section(/Oddziały i poradnie/)).getByRole("button", { name: /^Oddział kardiologiczny/, hidden: true });
    const before = row();
    expect(before).toHaveTextContent("60% w ryczałcie, 40% za pacjentów");
    fireEvent.click(before);
    expect(screen.getByRole("dialog", { name: "Oddział kardiologiczny" })).toHaveTextContent("Zapłata NFZ w 2025 r.");
    expect(row()).toBe(before);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  }));
});
