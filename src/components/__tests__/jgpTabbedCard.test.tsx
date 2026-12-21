/** @vitest-environment jsdom */

import { OTHER_POINT, REGION_PICK_COLORS } from "@/lib/chartPalette";
import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { JgpPage } from "@/components/jgp/JgpPage";
import { heatRegionName } from "@/components/jgp/JgpTabbedCard";
import { buildJgpPageData } from "@/lib/jgpPage";
import { extrasFixture } from "@/lib/__tests__/fixtures/jgpCardFixture";
import { latestDatasetFixture, trendsFixture } from "@/lib/__tests__/fixtures/trendsFixture";

// Wykresy Plotly zastępujemy przyciskami: test sprawdza linie i wybór ośrodka.
vi.mock("@/components/jgp/GroupLineChart", () => ({
  GroupLineChart: ({ lines, onSelect, onHover, note, period, markers }: { lines: { key: string; name: string; values: number[]; base?: number[]; tone?: string }[]; onSelect?: (key: string) => void; onHover?: (key: string | null) => void; note?: string; period?: string; markers?: { date: string; label: string; line?: boolean; triangle?: boolean }[] }) => <ul aria-label="Linie wykresu" data-note={note ?? ""} data-period={period ?? "month"} data-markers={(markers ?? []).map((marker) => `${marker.date} ${marker.label}${marker.line ? " |" : ""}${marker.triangle ? " ▲" : ""}`).join("|")}>
    {lines.map((line) => <li key={line.key} data-tone={line.tone ?? ""} data-base={line.base ? "tak" : ""}>
      <button type="button" onClick={() => onSelect?.(line.key)} onMouseEnter={() => onHover?.(line.key)} onMouseLeave={() => onHover?.(null)}>{line.name}: {line.values.reduce((a, b) => a + b, 0)}</button>
    </li>)}
  </ul>,
}));
// Podpowiedź „?” bez Mantine: treść jako notka (sprawdzamy tekst objaśnienia).
vi.mock("@/components/InfoTip", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/InfoTip")>()),
  InfoTip: ({ label, ariaLabel }: { label: ReactNode; ariaLabel?: string }) => <span role="note" aria-label={ariaLabel}>{label}</span>,
}));
vi.mock("@/components/jgp/ProviderScatter", () => ({
  NO_CURVES: [],
  ProviderScatter: ({ points, ariaLabel, curves, yCap }: { points: { key: string; name: string; color?: string; label?: string }[]; ariaLabel: string; curves?: unknown[]; yCap?: number | null }) => <div role="group" aria-label={ariaLabel} data-curves={curves?.length ?? 0} data-cap={yCap ?? ""}>
    {points.map((point) => <span key={point.key} data-color={point.color ?? ""} data-label={point.label ?? ""}>{point.name}</span>)}
  </div>,
}));

// Mapa placówek i miast pobiera pliki danych w przeglądarce: w teście znacznik z rokiem i województwami.
vi.mock("@/components/explorer/RegionView", () => ({
  RegionView: ({ year, mode, areas }: { year: string; mode?: string; areas?: { owNfz?: string }[] }) => <div role="img" aria-label={`Mapa placówek ${year}`} data-mode={mode} data-areas={(areas ?? []).map((area) => area.owNfz).join(",")} />,
}));

const data = buildJgpPageData(trendsFixture, latestDatasetFixture, "A01", "min", 15, extrasFixture)!;
const open = (search = "") => window.history.replaceState(null, "", `/jgp/A01${search}`);
const renderCard = () => render(<JgpPage data={data} />);

beforeEach(() => open());
afterEach(cleanup);

describe("Karta w zakładkach — nagłówek i Przegląd", () => {
  it("pasek zakładek ma kod i nazwę grupy (widoczne po przewinięciu nagłówka karty)", () => {
    const { container } = renderCard();
    const title = container.querySelector('[role="tablist"]')!.previousElementSibling!;
    expect(title).toHaveTextContent(`A01 ${data.name}`);
    expect(title).toHaveAttribute("aria-hidden", "true");
  });

  it("nagłówek ma cztery liczby 2×2 i jeden wiersz faktów (bez kodu produktu i bez napisu „cała Polska”)", () => {
    const { container } = renderCard();
    const kpis = container.querySelector('dl[aria-label="Liczby grupy"]')!;
    expect(kpis.children).toHaveLength(4);
    expect(kpis).toHaveTextContent("Hospitalizacje 202530 hospitalizacji+100,0% r/r");
    expect(kpis).toHaveTextContent("Kwota świadczeń NFZ 20251,2 mln zł z NFZ+33,3% r/r");
    const meta = container.querySelector("header p:not([class*=desc])")!;
    expect(meta).toHaveTextContent(/Dane: 20\d\d/);
    expect(meta).not.toHaveTextContent("Produkt");
    expect(container.querySelector("header")).not.toHaveTextContent(/cała Polska|Obszar/);
  });

  it("Przegląd ma sekcje-pytania w kolejności Ile? → Gdzie? → Za ile? → Jak przyjmowani?", () => {
    renderCard();
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getAllByRole("heading", { level: 2 }).map((h) => h.textContent?.split(" ")[0])).toEqual(["Ile?", "Gdzie?", "Za", "Jak"]);
    expect(within(panel).getByRole("region", { name: "Mapa ciepła: województwa w latach" })).toBeInTheDocument();
  });

  it("„Za ile?”: liczba nad słupkiem bez jednostki, dymek i etykieta słupka z jednostką (mln / mld zł)", () => {
    renderCard();
    const cost = within(screen.getByRole("tabpanel")).getByRole("region", { name: /Za ile\?/ });
    const bars = within(cost).getAllByRole("button", { name: /^\d{4}: [\d,  ]+ (tys\.|mln|mld) zł/ });
    expect(bars.length).toBeGreaterThan(0);
    // Podpis i słupek w jednym torze: podpis tuż nad wypełnieniem.
    const track = bars[0].firstElementChild!;
    expect([...track.children].map((child) => child.className)).toEqual([expect.stringMatching(/costValue/), expect.stringMatching(/costFill/)]);
    fireEvent.mouseEnter(bars[0]);
    const unit = bars[0].getAttribute("aria-label")!.match(/(tys\.|mln|mld) zł/)![0];
    expect(within(cost).getByRole("tooltip")).toHaveTextContent(unit);
    fireEvent.mouseLeave(bars[0].parentElement!);
    expect(within(cost).queryByRole("tooltip")).toBeNull();
  });

  it("„Za ile?” ma wycenę i kwotę, bez średniej na hospitalizację; obok tryb przyjęcia bez śmiertelności", () => {
    renderCard();
    const panel = screen.getByRole("tabpanel");
    const cost = within(panel).getByRole("region", { name: /Za ile\?/ });
    const profile = within(panel).getByRole("region", { name: /Jak przyjmowani/ });
    expect(cost).toHaveTextContent("Kwota świadczeń 2025");
    expect(cost).not.toHaveTextContent("Średnio na hospitalizację");
    expect(cost).not.toHaveTextContent(/\d zł(?! )/);
    expect(cost.parentElement).toBe(profile.parentElement);
    // Tryb przyjęcia: same słupki bez tabeli; wartości w podpowiedzi i w etykiecie wiersza (fokus klawiaturą).
    expect(within(profile).queryByRole("table")).toBeNull();
    const rows = within(profile).getAllByRole("listitem");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.at(-1)).toHaveAttribute("tabindex", "0");
    expect(rows.at(-1)!.getAttribute("aria-label")).toMatch(/^2025: nagłe [\d,]+%, planowe [\d,]+%, pozostałe [\d,]+%$/);
    // Dymek `ChartTooltip` (DESIGN.md 6.3) po najechaniu na wiersz.
    fireEvent.mouseEnter(rows.at(-1)!);
    expect(screen.getByRole("tooltip")).toHaveTextContent(/2025nagłe/);
  });

  it("mapa ciepła podaje liczby na 100 tys. bez miejsc dziesiętnych", () => {
    renderCard();
    const heat = screen.getByRole("region", { name: "Mapa ciepła: województwa w latach" });
    const cells = within(heat).getAllByRole("button", { name: /^\d[\d\s\u00a0]*$/ });
    expect(cells.length).toBeGreaterThan(0);
    expect(within(heat).queryAllByRole("button", { name: /\d,\d/ })).toEqual([]);
  });

  it("kliknięcie województwa w tabeli lat zawęża kartę i trafia do adresu", () => {
    renderCard();
    const heat = screen.getByRole("region", { name: "Mapa ciepła: województwa w latach" });
    fireEvent.click(within(heat).getByRole("button", { name: "Mazowieckie" }));
    expect(window.location.search).toBe("?ow=07");
    expect(screen.getByRole("button", { name: "Usuń województwo mazowieckie" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Świadczeniodawcy/ })).toHaveTextContent("Świadczeniodawcy1");
  });
});

describe("Karta w zakładkach — mapa „Gdzie?”: województwa / miasta i oś lat", () => {
  const section = () => screen.getByRole("region", { name: /Gdzie\?/ });

  it("przełącznik pokazuje mapę placówek eksploratora z wybranymi województwami; tabela lat zostaje", () => {
    open("?ow=07");
    renderCard();
    const toggle = within(section()).getByRole("group", { name: "Mapa" });
    expect(within(toggle).getByRole("button", { name: "Województwa" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(toggle).getByRole("button", { name: "Miasta" }));
    const cities = within(section()).getByRole("img", { name: /^Mapa placówek \d{4}$/ });
    expect(cities).toHaveAttribute("data-mode", "cities");
    expect(cities).toHaveAttribute("data-areas", "07");
    expect(within(section()).getByRole("region", { name: "Mapa ciepła: województwa w latach" })).toBeInTheDocument();
  });

  it("tryb mapy jest w adresie (mapa=miasta); województwa bez parametru", () => {
    open("?mapa=miasta");
    renderCard();
    expect(within(section()).getByRole("img", { name: /^Mapa placówek/ })).toBeInTheDocument();
    fireEvent.click(within(section()).getByRole("button", { name: "Województwa" }));
    expect(window.location.search).toBe("");
    fireEvent.click(within(section()).getByRole("button", { name: "Miasta" }));
    expect(window.location.search).toBe("?mapa=miasta");
  });

  it("oś lat zmienia tylko rok mapy (bez zmiany roku karty w adresie); zmiana roku karty ustawia rok mapy", () => {
    renderCard();
    const slider = within(section()).getByRole("slider", { name: "Rok" });
    fireEvent.change(slider, { target: { value: "0" } });
    expect(screen.getByRole("heading", { name: /Gdzie\?.*mapa 2024/ })).toBeInTheDocument();
    expect(window.location.search).toBe("");
    // Rok karty to nadal 2025: kliknięcie go w tabeli wraca z mapą do 2025.
    fireEvent.click(within(section()).getByRole("button", { name: "2025" }));
    expect(screen.getByRole("heading", { name: /Gdzie\?.*mapa 2025/ })).toBeInTheDocument();
  });
});

describe("Karta w zakładkach — Ośrodki", () => {
  it("filtr województw z mapy jest widoczny w Ośrodkach; „Pokaż całą Polskę” go usuwa", () => {
    open("?widok=osrodki&ow=07");
    renderCard();
    const bar = screen.getByRole("status");
    expect(bar).toHaveTextContent(/Świadczeniodawcy z: woj\. mazowieckie ✕1 z \d+ świadczeniodawc/);
    fireEvent.click(within(bar).getByRole("button", { name: "Pokaż całą Polskę" }));
    expect(window.location.search).toBe("?widok=osrodki");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });


  it("zakładka zapisuje się w adresie jako widok=osrodki", () => {
    renderCard();
    fireEvent.click(screen.getByRole("tab", { name: /Świadczeniodawcy/ }));
    expect(window.location.search).toBe("?widok=osrodki");
    expect(screen.getByRole("tab", { name: /Świadczeniodawcy/ })).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("list", { name: "Linie wykresu" })).getAllByRole("listitem").map((item) => item.textContent))
      .toEqual(["1. Szpital Beta: 28", "2. Szpital Alfa: 17"]);
  });

  it("kliknięcie linii wybiera ośrodek, drugie kliknięcie zdejmuje wybór; pod wykresem nie ma paska ośrodka", () => {
    open("?widok=osrodki");
    renderCard();
    expect(screen.queryByText(/Najedź na linię albo wiersz rankingu/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2. Szpital Alfa: 17" }));
    expect(window.location.search).toBe("?osrodek=07%7C111");
    expect(screen.queryByRole("button", { name: "Szczegóły" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Szpital Alfa: 17/ }));
    expect(window.location.search).toBe("?widok=osrodki");
  });

  it("ranking: kolumna NFZ z kwotą rozliczeń w roku z przycisku roku, wspólna jednostka w nagłówku", () => {
    open("?widok=osrodki");
    renderCard();
    const ranking = () => screen.getByRole("region", { name: /Lista świadczeniodawców/ });
    expect(within(ranking()).getByRole("columnheader", { name: "NFZ (tys. zł)" })).toBeInTheDocument();
    expect(within(ranking()).getByRole("row", { name: /Szpital Beta/ })).toHaveTextContent("700");
    expect(within(ranking()).getByRole("row", { name: /Szpital Alfa/ })).toHaveTextContent("500");
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2024" } });
    // 2024: kwota tylko dla Alfy; Beta bez kwoty („—”).
    expect(within(ranking()).getByRole("row", { name: /Szpital Alfa/ })).toHaveTextContent("300");
    expect(within(ranking()).getByRole("row", { name: /Szpital Beta/ })).toHaveTextContent("—");
  });

  it("ranking sortuje się po kolumnie: pierwsze kliknięcie rosnąco, drugie malejąco; bez wyboru kolejność rankingu", () => {
    open("?widok=osrodki");
    renderCard();
    const ranking = () => screen.getByRole("region", { name: /Lista świadczeniodawców/ });
    const names = () => within(ranking()).getAllByRole("row").slice(1).map((row) => row.textContent?.match(/Szpital (Alfa|Beta)/)?.[0]);
    expect(names()).toEqual(["Szpital Beta", "Szpital Alfa"]);
    const nfz = within(ranking()).getByRole("button", { name: /NFZ/ });
    fireEvent.click(nfz);
    expect(within(ranking()).getByRole("columnheader", { name: /NFZ/ })).toHaveAttribute("aria-sort", "ascending");
    expect(names()).toEqual(["Szpital Alfa", "Szpital Beta"]);
    fireEvent.click(nfz);
    expect(names()).toEqual(["Szpital Beta", "Szpital Alfa"]);
  });

  it("link z wybranym ośrodkiem otwiera zakładkę Ośrodki", () => {
    open("?osrodek=12%7C222");
    renderCard();
    expect(screen.getByRole("tab", { name: /Świadczeniodawcy/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("list", { name: "Linie wykresu" }).querySelector('[data-tone="selected"]')).toHaveTextContent("Szpital Beta");
  });

  it("ranking: struktura, kliknięcie wiersza wybiera ośrodek", () => {
    open("?widok=osrodki");
    renderCard();
    // Struktura na wspólnych słupkach 100% (`ShareBars`): udziały w etykiecie wiersza i w dymku.
    expect(within(screen.getByRole("list", { name: /^Udział największych w hospitalizacjach/ })).getByRole("listitem", { name: /^\d{4}: 3 największe 100,0%/ })).toBeInTheDocument();
    const rows = within(screen.getByRole("region", { name: /^Lista świadczeniodawców/ })).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    fireEvent.click(rows[1]);
    expect(window.location.search).toBe("?osrodek=07%7C111");
    expect(rows[1]).toHaveAttribute("aria-selected", "true");
  });

  it("Jak leczą?: przy mniej niż 30 zgonach śmiertelność jako punkty bez granic lejka", () => {
    open("?widok=osrodki");
    renderCard();
    expect(screen.getByRole("group", { name: /udział przyjęć nagłych/ })).toBeInTheDocument();
    const mortality = screen.getByRole("group", { name: /Wykres punktowy: 2 świadczeniodawcy, śmiertelność/ });
    expect(mortality).toHaveAttribute("data-curves", "0");
    expect(within(mortality).getAllByText(/Szpital/)).toHaveLength(2);
    expect(screen.queryByRole("group", { name: /granicami odchyleń/ })).not.toBeInTheDocument();
    // Objaśnienie w ikonie „?” przy tytule, nie w akapicie pod wykresem.
    const help = screen.getByRole("note", { name: "Jak czytać wykres śmiertelności" });
    expect(help).toHaveTextContent(/^Punkt to świadczeniodawca/);
    expect(help).not.toHaveTextContent(/Bez lejka|Bez linii średniej|<5/);
    expect(help).toHaveTextContent("Kliknięcie punktu wybiera świadczeniodawcę.");
    expect(screen.queryByText(/^Bez granic lejka/)).not.toBeInTheDocument();
  });

  it("Jak leczą? przy wybranym województwie: wszystkie ośrodki, wybrane w kolorze, reszta szara", () => {
    open("?widok=osrodki&ow=07");
    renderCard();
    const urgent = screen.getByRole("group", { name: /udział przyjęć nagłych/ });
    expect(within(urgent).getByText("Szpital Alfa")).toHaveAttribute("data-color", REGION_PICK_COLORS[0]);
    expect(within(urgent).getByText("Szpital Beta").getAttribute("data-color")).toBe(OTHER_POINT);
    expect(screen.getByRole("list", { name: "Legenda województw" })).toHaveTextContent("mazowieckiepozostali świadczeniodawcy");
  });
});

describe("Karta w zakładkach — wybór roku, opis i rodzina", () => {
  it("rok na pasku zmienia liczby i ranking oraz trafia do adresu", () => {
    const { container } = renderCard();
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2024" } });
    expect(window.location.search).toBe("?rok=2024");
    expect(container.querySelector('dl[aria-label="Liczby grupy"]')).toHaveTextContent("Hospitalizacje 202415 hospitalizacji");
    fireEvent.click(screen.getByRole("tab", { name: /Świadczeniodawcy/ }));
    const rows = within(screen.getByRole("region", { name: /^Lista świadczeniodawców/ })).getAllByRole("row").slice(1);
    // Kolumny: ośrodek (miejsce w kraju w drugiej linii), hospitalizacje w roku karty, …
    expect(rows.map((row) => within(row).getAllByRole("cell")[1].textContent)).toEqual(["10", "5"]);
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2025" } });
    expect(window.location.search).toBe("?widok=osrodki");
  });

  it("odczytuje rok z adresu i ignoruje rok spoza danych", () => {
    open("?rok=2024");
    renderCard();
    expect(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" })).toHaveValue("2024");
    cleanup();
    open("?rok=1999");
    renderCard();
    expect(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" })).toHaveValue("2025");
  });

  it("opis z danych NFZ z wierszem źródła i sekcja rodziny z udziałami w latach", () => {
    const withFamily = { ...data, description: { sentences: ["Opis grupy testowej."], source: "Źródło: NFZ, statystyki JGP 2024." }, family: { id: "t", name: "Rodzina testowa", variants: [
      { code: "A01", name: "STAŁY PRODUKT", values: [8, 8, 9] },
      { code: "A02", name: "INNY WARIANT", values: [2, 8, 1] },
    ] } };
    render(<JgpPage data={withFamily} />);
    // Źródło opisu w „?”, nie w treści nagłówka.
    expect(screen.getByRole("note", { name: "Źródło opisu grupy" })).toHaveTextContent("Źródło: NFZ, statystyki JGP 2024.");
    const section = screen.getByRole("region", { name: /Jak wygląda rodzina\?/ });
    expect(section).toHaveTextContent("A01: 90% hospitalizacji rodziny w 2025 r. (w 2023 r.: 80%)");
    // Wspólne słupki 100% (`ShareBars`): wiersz z udziałami w dymku, suma rodziny po prawej, ta grupa w ramce.
    const row = within(section).getByRole("listitem", { name: "2024: A01 stały produkt 50,0%, A02 inny wariant 50,0%" });
    expect(row).toHaveTextContent("16");
    expect(row.querySelector("[class*=outlined]")).toHaveStyle({ width: "50%" });
    // Nazwy wariantów: w legendzie (na telefonie znikają) i w „?”.
    expect(within(section).getByRole("note", { name: "Jak czytać rodzinę wariantów" })).toHaveTextContent("A02 — inny wariant.");
  });
});

describe("Karta w zakładkach — Gdzie?", () => {
  const heat = () => screen.getByRole("region", { name: "Mapa ciepła: województwa w latach" });

  it("kliknięcie roku w mapie ciepła zmienia rok mapy i karty", () => {
    renderCard();
    fireEvent.click(within(heat()).getByRole("button", { name: "2024" }));
    expect(window.location.search).toBe("?rok=2024");
    expect(within(heat()).getByRole("button", { name: "2024" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { name: /Gdzie\?.*mapa 2024/ })).toBeInTheDocument();
  });

  it("kliknięcie komórki wybiera rok i województwo; przycisk prowadzi do Ośrodków, drugi czyści wybór", () => {
    renderCard();
    const row = within(heat()).getByRole("button", { name: "Mazowieckie" }).closest("tr")!;
    fireEvent.click(within(row).getAllByRole("button")[1]);
    expect(window.location.search).toBe("?ow=07&rok=2024");
    // Wybór w pasku filtra nad kartą (także w Przeglądzie); „Cała Polska” go usuwa.
    expect(screen.getByRole("button", { name: "Pokaż całą Polskę" }).closest("[role=status]")).toHaveTextContent(/woj\. mazowieckie ✕1 z \d+/);
    fireEvent.click(screen.getByRole("button", { name: "Pokaż całą Polskę" }));
    expect(window.location.search).toBe("?rok=2024");
    fireEvent.click(within(row).getAllByRole("button")[2]);
    fireEvent.click(screen.getByRole("button", { name: "Świadczeniodawcy w województwie mazowieckie →" }));
    expect(screen.getByRole("tab", { name: /Świadczeniodawcy/ })).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?widok=osrodki&ow=07");
  });
});

describe("Karta w zakładkach — wybrany ośrodek przy wybranych województwach", () => {
  it("znacznik wybranego ośrodka w tabeli; w legendzie tylko w powiększeniu; województwa w kolorach mapy", () => {
    open("?osrodek=07%7C111&ow=07&ow=12");
    renderCard();
    const rows = within(screen.getByRole("region", { name: /^Lista świadczeniodawców/ })).getAllByRole("row").slice(1);
    const alfa = rows.find((row) => row.textContent?.includes("Szpital Alfa"))!;
    expect(within(alfa).getByRole("img", { name: "wybrany świadczeniodawca" })).toBeInTheDocument();
    // Na karcie legenda ma tylko województwa; wybrany ośrodek jest w legendzie pod wykresem w powiększeniu.
    const regionLegend = screen.getByRole("list", { name: "Legenda województw" });
    expect(regionLegend).not.toHaveTextContent("wybrany świadczeniodawca");
    fireEvent.click(screen.getAllByRole("button", { name: /^Powiększ wykres:/ })[0]);
    expect(within(screen.getByRole("dialog")).getByRole("list", { name: "Legenda" })).toHaveTextContent("wybrany świadczeniodawca: Szpital Alfa");
    fireEvent.keyDown(document, { key: "Escape" });
    const urgent = screen.getByRole("group", { name: /udział przyjęć nagłych/ });
    expect(within(urgent).getByText("Szpital Alfa")).toHaveAttribute("data-label", "");
    expect(within(urgent).getByText("Szpital Beta")).toHaveAttribute("data-color", REGION_PICK_COLORS[1]);
    const lines = screen.getByRole("list", { name: "Linie wykresu" });
    expect(lines.querySelector('[data-tone="selected"]')).toHaveTextContent("Szpital Alfa");
  });
});

describe("Karta w zakładkach — zmiana województw a wybrany ośrodek", () => {
  it("ośrodek przestaje być wybrany, gdy jego województwo przestaje być aktywne", () => {
    open("?osrodek=07%7C111&ow=07");
    renderCard();
    fireEvent.click(screen.getByRole("tab", { name: /Przegląd/ }));
    const heat = screen.getByRole("region", { name: "Mapa ciepła: województwa w latach" });
    fireEvent.click(within(heat).getByRole("button", { name: "Mazowieckie" }));
    fireEvent.click(within(heat).getByRole("button", { name: "Śląskie" }));
    expect(window.location.search).toBe("?ow=12");
    cleanup();
    open("?osrodek=07%7C111&ow=07");
    renderCard();
    fireEvent.click(screen.getByRole("tab", { name: /Przegląd/ }));
    fireEvent.click(screen.getByRole("button", { name: "Pokaż całą Polskę" }));
    expect(window.location.search).toBe("");
    cleanup();
    // Odznaczenie województwa ośrodka (bez wyboru innego) też go odznacza.
    open("?osrodek=07%7C111&ow=07");
    renderCard();
    fireEvent.click(screen.getByRole("tab", { name: /Przegląd/ }));
    fireEvent.click(within(screen.getByRole("region", { name: "Mapa ciepła: województwa w latach" })).getByRole("button", { name: "Mazowieckie" }));
    expect(window.location.search).toBe("");
    cleanup();
    // Ośrodek wybrany bez filtra województw zostaje, gdy dodajemy jego województwo.
    open("?osrodek=07%7C111");
    renderCard();
    fireEvent.click(screen.getByRole("tab", { name: /Przegląd/ }));
    fireEvent.click(within(screen.getByRole("region", { name: "Mapa ciepła: województwa w latach" })).getByRole("button", { name: "Mazowieckie" }));
    expect(window.location.search).toBe("?osrodek=07%7C111&ow=07");
  });
});

describe("Karta w zakładkach — miary w „Ile?”", () => {
  it("przycisk miary zmienia tytuł sekcji; śmiertelność i % nagłych to udziały (mianownik = hospitalizacje)", () => {
    renderCard();
    const heading = () => screen.getByRole("heading", { level: 2, name: /^Ile\?/ });
    const chart = () => screen.getByRole("list", { name: "Linie wykresu" });
    expect(heading()).toHaveTextContent("Ile? Hospitalizacje miesięcznie");
    expect(chart().querySelector("li")).toHaveAttribute("data-base", "");
    const group = screen.getByRole("group", { name: "Miara" });
    fireEvent.click(within(group).getByRole("button", { name: "Śmiertelność" }));
    expect(heading()).toHaveTextContent("Ile? Śmiertelność miesięcznie");
    expect(chart().querySelector("li")).toHaveAttribute("data-base", "tak");
    // Przypis wykresu jest w objaśnieniu „?” przy tytule (jak na karcie szpitala), nie pod osią.
    expect(chart()).toHaveAttribute("data-note", "");
    expect(screen.getByRole("note", { name: "Jak czytać wykres „Ile?”" })).toHaveTextContent("Zgony w szpitalu / hospitalizacje");
    fireEvent.click(within(group).getByRole("button", { name: "% nagłych" }));
    expect(heading()).toHaveTextContent("Ile? Udział przyjęć nagłych miesięcznie");
    expect(screen.getByRole("button", { name: "% nagłych" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Karta w zakładkach — okres w „Ile?” (miesiące albo lata)", () => {
  it("przełącznik w nagłówku sekcji zmienia okres wykresu, tytuł i objaśnienie; okres zostaje po zmianie zakładki", () => {
    renderCard();
    const heading = () => screen.getByRole("heading", { level: 2, name: /^Ile\?/ });
    const chart = () => screen.getByRole("list", { name: "Linie wykresu" });
    const toggle = () => screen.getByRole("group", { name: "Okres na wykresie" });
    expect(chart()).toHaveAttribute("data-period", "month");
    expect(within(toggle()).getByRole("button", { name: "Miesiące" })).toHaveAttribute("aria-pressed", "true");
    // Przełącznik stoi w nagłówku sekcji, w miejscu etykiety zakresu (bez dodatkowego wiersza nad wykresem).
    expect(heading().parentElement).toContainElement(toggle());
    fireEvent.click(within(toggle()).getByRole("button", { name: "Lata" }));
    expect(chart()).toHaveAttribute("data-period", "year");
    expect(window.location.search).toBe("?okres=lata");
    expect(heading()).toHaveTextContent("Ile? Hospitalizacje rocznie");
    fireEvent.click(screen.getByRole("tab", { name: /Świadczeniodawcy/ }));
    expect(chart()).toHaveAttribute("data-period", "year");
    expect(heading()).toHaveTextContent(/^Ile\? Hospitalizacje rocznie/);
    fireEvent.click(within(toggle()).getByRole("button", { name: "Miesiące" }));
    expect(chart()).toHaveAttribute("data-period", "month");
    expect(window.location.search).toBe("?widok=osrodki");
  });

  it("odczytuje okres z adresu (`okres=lata`) i ignoruje nieznaną wartość", () => {
    open("?okres=lata");
    renderCard();
    expect(screen.getByRole("list", { name: "Linie wykresu" })).toHaveAttribute("data-period", "year");
    cleanup();
    open("?okres=tygodnie");
    renderCard();
    expect(screen.getByRole("list", { name: "Linie wykresu" })).toHaveAttribute("data-period", "month");
  });
});

describe("Karta w zakładkach — linie województw w „Ile?”", () => {
  it("nie zmieniają się po zmianie roku (wszystkie lata, ośrodki ze wszystkich lat)", () => {
    open("?ow=07");
    renderCard();
    const before = screen.getByRole("list", { name: "Linie wykresu" }).textContent;
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2024" } });
    expect(screen.getByRole("list", { name: "Linie wykresu" }).textContent).toBe(before);
    expect(before).toBe("Mazowieckie: 17");
  });
});

describe("Karta w zakładkach — powiększenie wykresów", () => {
  it("Przegląd i wykres liniowy ośrodków nie mają powiększenia", () => {
    renderCard();
    expect(within(screen.getByRole("tabpanel")).queryByRole("button", { name: /^Powiększ wykres:/ })).not.toBeInTheDocument();
  });

  it("w Ośrodkach powiększenie mają tylko oba wykresy punktowe; okno prowadzi do „Tryb przyjęcia” albo „Kto leczy”", () => {
    open("?widok=osrodki");
    renderCard();
    const buttons = screen.getAllByRole("button", { name: /^Powiększ wykres:/ });
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      `Powiększ wykres: A01: udział przyjęć nagłych u świadczeniodawców, ${data.year}`,
      `Powiększ wykres: A01: śmiertelność, ${data.year}`,
    ]);
    fireEvent.click(buttons[0]);
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: /Tryb przyjęcia w eksploratorze/ })).toHaveAttribute("href", `/analizy?t=a&jgp=A01&y=${data.year}`);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(buttons[1]);
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: /Kto leczy w eksploratorze/ })).toHaveAttribute("href", `/analizy?t=k&jgp=A01&y=${data.year}`);
  });
});

describe("Karta w zakładkach — reguły telefonu jak na karcie szpitala (DESIGN.md 7.1a, 7.1b)", () => {
  it("przypisy sekcji są w objaśnieniu „?” przy tytule, nie w akapicie pod wykresem", () => {
    const { container } = renderCard();
    for (const id of ["s-ile", "s-gdzie", "s-koszt", "s-profil"]) {
      const section = container.querySelector(`#${id}`)!.closest("section")!;
      expect(within(section).getAllByRole("note", { name: /^Jak czytać/ }).length).toBeGreaterThan(0);
      expect(section.querySelector("p[class*='note']")).toBeNull();
    }
    fireEvent.click(screen.getByRole("tab", { name: /Świadczeniodawcy/ }));
    for (const id of ["s-czas", "s-kto"]) {
      const section = container.querySelector(`#${id}`)!.closest("section")!;
      expect(within(section).getAllByRole("note", { name: /^Jak czytać/ }).length).toBeGreaterThan(0);
      expect(section.querySelector("p[class*='note']")).toBeNull();
    }
  });

  it("zmiana wyceny: stawka bieżąca przy tytule i w „Za ile?” (zmiana w roku katalogu), znaczniki wszystkich zmian na wykresie „Ile?” (bez reakcji w danych testowych: trójkąty)", () => {
    const changed = buildJgpPageData(trendsFixture, latestDatasetFixture, "A01", "min", 15, {
      ...extrasFixture, valuationChanges: [
        { kod_jgp: "A01", od: "2024-07-01", pkt_hospitalizacja: 8207, pkt_przed: 7900 },
        { kod_jgp: "A01", od: "2025-07-01", pkt_hospitalizacja: 13507, pkt_przed: 8207 },
      ],
    })!;
    const { container } = render(<JgpPage data={changed} />);
    const meta = container.querySelector("header p:not([class*=desc])")!;
    expect(meta).toHaveTextContent("Wycena 13 507 pkt od lipca 2025 (wcześniej 8207 pkt, +64,6%)");
    const cost = container.querySelector("#s-koszt")!.closest("section")!;
    expect(within(cost).getByLabelText("Wycena i kwota")).toHaveTextContent("13 507 pkt");
    expect(within(cost).getByLabelText("Wycena i kwota")).toHaveTextContent("od lipca 2025, wcześniej 8207 pkt");
    const chart = container.querySelector("#s-ile")!.closest("section")!.querySelector('[aria-label="Linie wykresu"]')!;
    // Znaczniki wszystkich zmian w zakresie wykresu, także z poprzednich lat.
    expect(chart.getAttribute("data-markers")).toBe("2024-06-16 wycena +3,9% ▲|2025-06-16 wycena +64,6% ▲");
  });

  it("wycena przy tytule i w „Za ile?” zmienia się z rokiem karty", () => {
    const changed = buildJgpPageData(trendsFixture, latestDatasetFixture, "A01", "min", 15, {
      ...extrasFixture, valuationChanges: [
        { kod_jgp: "A01", od: "2024-07-01", pkt_hospitalizacja: 8207, pkt_przed: 7900 },
        { kod_jgp: "A01", od: "2025-07-01", pkt_hospitalizacja: 13507, pkt_przed: 8207 },
      ],
    })!;
    const { container } = render(<JgpPage data={changed} />);
    fireEvent.change(within(screen.getByRole("group", { name: "Rok karty" })).getByRole("combobox", { name: "Rok" }), { target: { value: "2024" } });
    expect(container.querySelector("header p:not([class*=desc])")).toHaveTextContent("Wycena 8207 pkt od lipca 2024 (wcześniej 7900 pkt, +3,9%)");
    const cost = container.querySelector("#s-koszt")!.closest("section")!;
    expect(within(cost).getByLabelText("Wycena i kwota")).toHaveTextContent("Wycena 2024");
    expect(within(cost).getByLabelText("Wycena i kwota")).toHaveTextContent("od lipca 2024, wcześniej 7900 pkt");
  });

  it("bez zmiany w ciągu roku: wycena z katalogu i wykres bez znaczników", () => {
    const { container } = renderCard();
    expect(container.querySelector("header p:not([class*=desc])")).toHaveTextContent(/^Wycena 8207 pkt\s*Dane:/);
    expect(container.querySelector("#s-ile")!.closest("section")!.querySelector('[aria-label="Linie wykresu"]')!.getAttribute("data-markers")).toBe("");
  });

  it("„Za ile?”: wycena i kwota w zestawie boksów (`BoxSet`)", () => {
    const { container } = renderCard();
    const section = container.querySelector("#s-koszt")!.closest("section")!;
    expect(within(section).getByLabelText("Wycena i kwota").tagName).toBe("DL");
  });

  it("druga linia nazwy ośrodka: województwo w osobnym elemencie (znika na telefonie) i w `title`", () => {
    open("?widok=osrodki");
    const { container } = renderCard();
    const small = container.querySelector("td small")!;
    expect(small.querySelector("span")).not.toBeNull();
    expect(small.getAttribute("title")).toMatch(/, /);
  });

  it("nazwa województwa w mapie ciepła łamie się tylko na łączniku: „Zachodniopomorskie” ma miękki łącznik", () => {
    expect(heatRegionName("Zachodniopomorskie")).toBe("Zachodnio­pomorskie");
    expect(heatRegionName("Kujawsko-Pomorskie")).toBe("Kujawsko-Pomorskie");
    expect(heatRegionName("Mazowieckie")).toBe("Mazowieckie");
  });
});
