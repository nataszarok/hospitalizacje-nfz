/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DOT_SCALE_FLOOR, DOT_VALUE_FLOOR, dotRadius, dotScaleMax, MAX_DOT, RegionView } from "@/components/explorer/RegionView";
import { latestDatasetFixture, trendsFixture } from "@/lib/__tests__/fixtures/trendsFixture";
import { scaleColor, type RegionsMap } from "@/lib/jgpCard";
import { FIXED_DOT_MAX, FIXED_DOT_SCALE, FIXED_REGION_SCALE, fixedScalePosition, type CitiesMap, type FacilityYearsIndex, type FacilityYearsSection } from "@/lib/regions";

vi.mock("@/components/InfoTip", () => ({ InfoTip: ({ label, ariaLabel }: { label: string; ariaLabel?: string }) => <span role="note" aria-label={ariaLabel}>{label}</span> }));
vi.mock("@/components/TableLinks", () => ({ ProviderLink: ({ name }: { name: string }) => <span>{name}</span> }));

const regionsMap: RegionsMap = {
  version: 1, source: "test", viewBox: [1000, 946],
  regions: [["07", "mazowieckie", "M600 300l100 0 0 100-100 0z", [650, 350]], ["12", "śląskie", "M400 700l100 0 0 100-100 0z", [450, 750]]],
};
// Gliwice celowo bez punktu (jak wieś spoza słownika miast).
const citiesMap: CitiesMap = {
  version: 1, source: "test", viewBox: [1000, 946],
  cities: [["WARSZAWA", "07", 650, 350, 1_800_000, "2024"], ["KATOWICE", "12", 450, 750, 280_000, "2024"]],
};
// Placówki: 0 Alfa (Warszawa), 1 Beta (Katowice), 2 Gamma (Gliwice), 3 Delta (Katowice, bez wybranych grup w 2025).
const facilityIndex: FacilityYearsIndex = {
  version: 1, years: ["2023", "2024", "2025"],
  facilities: [["07", "111", "Szpital Alfa", "WARSZAWA"], ["12", "222", "Szpital Beta", "KATOWICE"], ["12", "333", "Szpital Gamma", "GLIWICE"], ["12", "444", "Szpital Delta", "KATOWICE"]],
  active: [0b111, 0b111, 0b100, 0b100],
  // Beta ma oddziały w dwóch miastach w 2025, w 2023 tylko w Katowicach.
  shares: { "12|222": [[["KATOWICE", 100]], null, [["KATOWICE", 60], ["RUDA ŚLĄSKA", 40]]] },
};
// P1 (A01): Beta 40 w 2023 (największa wartość okresu) i 18 w 2025, Alfa 12 w 2025. P3 (F99): Gamma 50 w 2025.
const sections: Record<string, FacilityYearsSection> = {
  A: { version: 2, products: ["P1"], rows: { product: [0, 0, 0], facility: [1, 1, 0], year: [0, 2, 2], hMin: [40, 18, 12], hSim: [40, 18, 12], dMin: [4, 3, 0], dSim: [4, 3, 0] } },
  F: { version: 2, products: ["P3"], rows: { product: [0], facility: [2], year: [2], hMin: [50], hSim: [50], dMin: [0], dSim: [0] } },
};

const loadTrends = vi.fn();
const loadStaticDataset = vi.fn();
const loadFacilityYearsSection = vi.fn((section: string) => Promise.resolve(sections[section]));
vi.mock("@/lib/staticData", () => ({
  loadTrends: () => loadTrends(),
  loadStaticDataset: (year: string) => loadStaticDataset(year),
  loadRegionsMap: () => Promise.resolve(regionsMap),
  loadCitiesMap: () => Promise.resolve(citiesMap),
  loadFacilityYearsIndex: () => Promise.resolve(facilityIndex),
  loadFacilityYearsSection: (section: string) => loadFacilityYearsSection(section),
}));

beforeEach(() => {
  loadTrends.mockResolvedValue(trendsFixture);
  loadStaticDataset.mockResolvedValue(latestDatasetFixture);
  loadFacilityYearsSection.mockClear();
});
afterEach(cleanup);

const tableRows = (name: RegExp) => within(screen.getByRole("region", { name })).getAllByRole("row").slice(1);
const cellText = (row: HTMLElement, column: number) => within(row).getAllByRole("cell")[column].textContent;
it("tryb z zewnątrz (`mode` + `onModeChange`): przełącznik zostaje i zgłasza wybór", async () => {
  const onModeChange = vi.fn();
  const view = (mode: "regions" | "cities") => <RegionView productCodes={["P1"]} year="2025" method="min" mode={mode} onModeChange={onModeChange} />;
  const { rerender } = render(view("regions"));
  fireEvent.click(await screen.findByRole("button", { name: "Miasta" }));
  expect(onModeChange).toHaveBeenCalledWith("cities");
  expect(screen.getByRole("button", { name: "Miasta" })).toHaveAttribute("aria-pressed", "false");
  rerender(view("cities"));
  expect(screen.getByRole("button", { name: "Miasta" })).toHaveAttribute("aria-pressed", "true");
});

const openCities = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Miasta" }));
  return screen.findByRole("group", { name: /Mapa placówek/ });
};

describe("RegionView", () => {
  it("startuje od województw: mapa i tabela województw w roku z panelu", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    expect(await screen.findByRole("heading", { name: /Województwa na 100 tys\. mieszkańców/ })).toBeInTheDocument();
    expect(screen.getByRole("note", { name: "Jak czytać mapę" })).toHaveTextContent("wspólny dla wszystkich lat");
    const map = screen.getByRole("group", { name: /Mapa województw/ });
    expect(within(map).getAllByRole("button").map((shape) => shape.getAttribute("aria-label")?.split(":")[0])).toEqual(["Mazowieckie", "Śląskie"]);
    expect(tableRows(/Województwa · 2025/).map((row) => cellText(row, 1))).toEqual(["Śląskie", "Mazowieckie"]);
    expect(screen.queryByRole("region", { name: /Miasta · / })).not.toBeInTheDocument();
  });

  it("dodanie kodu przelicza mapę i tabelę; paski są proporcjonalne do wartości", async () => {
    const { rerender } = render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    const labels = () => within(screen.getByRole("group", { name: /Mapa województw/ })).getAllByRole("button").map((shape) => shape.getAttribute("aria-label"));
    await screen.findByRole("region", { name: /Województwa · 2025/ });
    const before = labels();
    rerender(<RegionView productCodes={["P1", "P3"]} year="2025" method="min" />);
    expect(labels()).not.toEqual(before);
    const rows = tableRows(/Województwa · 2025/).map((row) => ({
      value: Number(cellText(row, 2)!.replace(/\s/g, "").replace(",", ".")),
      share: Number(row.querySelector<HTMLElement>("[aria-hidden][style*='--share']")!.style.getPropertyValue("--share")),
    }));
    expect(rows[0].share).toBe(1);
    for (const row of rows) expect(row.share).toBeCloseTo(row.value / rows[0].value, 1);
  });

  it("skala stała: dodanie kodu powiększa i przyciemnia, a wybór innych kodów nie zmienia skali", async () => {
    const view = (codes: string[], mode: "regions" | "cities") => <RegionView productCodes={codes} year="2025" method="min" regionScale="fixed" mode={mode} />;
    const { rerender } = render(view(["P1"], "regions"));
    const shape = () => screen.getByRole("button", { name: /^Śląskie:/ });
    await screen.findByRole("group", { name: /Mapa województw/ });
    for (const codes of [["P1"], ["P1", "P3"]]) {
      rerender(view(codes, "regions"));
      const per100k = Number(/: ([\d\s,]+) na 100/.exec(shape().getAttribute("aria-label")!)![1].replace(/\s/g, "").replace(",", "."));
      // Kolor zależy tylko od wartości województwa (podpis jest zaokrąglony do 0,1).
      const share = (fill: string) => Number(/mid\) ([\d.]+)%|high\) ([\d.]+)%/.exec(fill)!.slice(1).find(Boolean));
      expect(Math.abs(share(shape().getAttribute("fill")!) - share(scaleColor(fixedScalePosition(per100k, FIXED_REGION_SCALE))))).toBeLessThan(5);
    }
    expect(screen.getByText("Na 100 tys. mieszkańców, skala stała")).toBeInTheDocument();
    rerender(view(["P1"], "cities"));
    const beta = await screen.findByRole("button", { name: /^Szpital Beta/ });
    // Promień i kolor zależą tylko od liczby hospitalizacji (18), nie od pozostałych placówek ani kodów.
    const before = [beta.getAttribute("r"), beta.getAttribute("fill")];
    expect(Number(before[0])).toBeCloseTo(dotRadius(18, FIXED_DOT_MAX));
    expect(before[1]).toBe(scaleColor(fixedScalePosition(18, FIXED_DOT_SCALE)));
    rerender(view(["P1", "P3"], "cities"));
    const after = await screen.findByRole("button", { name: /^Szpital Beta/ });
    expect([after.getAttribute("r"), after.getAttribute("fill")]).toEqual(before);
  });

  it("rok mapy i tabeli przychodzi z panelu (oś czasu jest w panelu, nie w widoku)", async () => {
    const { rerender } = render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    await screen.findByRole("region", { name: /Województwa · 2025/ });
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    rerender(<RegionView productCodes={["P1"]} year="2024" method="min" />);
    expect(await screen.findByRole("region", { name: /Województwa · 2024/ })).toBeInTheDocument();
  });

  it("kliknięcie województwa dodaje je do obszarów (do 5) albo usuwa", async () => {
    const onAreasChange = vi.fn();
    const { rerender } = render(<RegionView productCodes={["P1"]} year="2025" method="min" areas={[{ kind: "city", city: "KRAKÓW" }]} onAreasChange={onAreasChange} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Śląskie:/ }));
    expect(onAreasChange).toHaveBeenLastCalledWith([{ kind: "city", city: "KRAKÓW" }, { kind: "region", owNfz: "12" }]);
    rerender(<RegionView productCodes={["P1"]} year="2025" method="min" areas={[{ kind: "city", city: "KRAKÓW" }, { kind: "region", owNfz: "12" }]} onAreasChange={onAreasChange} />);
    expect(screen.getByRole("button", { name: /^Śląskie:/ })).toHaveAttribute("aria-pressed", "true");
    const current = tableRows(/Województwa · 2025/).find((row) => row.getAttribute("aria-current") === "true");
    fireEvent.click(within(current!).getByRole("button", { name: "Śląskie" }));
    expect(onAreasChange).toHaveBeenLastCalledWith([{ kind: "city", city: "KRAKÓW" }]);
    onAreasChange.mockClear();
    const five = ["01", "02", "03", "04", "05"].map((owNfz) => ({ kind: "region" as const, owNfz }));
    rerender(<RegionView productCodes={["P1"]} year="2025" method="min" areas={five} onAreasChange={onAreasChange} />);
    fireEvent.click(screen.getByRole("button", { name: /^Śląskie:/ }));
    expect(onAreasChange).not.toHaveBeenCalled();
  });

  it("miasta: kropki tylko placówek z ≥ 10 hospitalizacjami wybranych grup, w skali wspólnej dla lat", async () => {
    const { rerender } = render(<RegionView productCodes={["P1", "P3"]} year="2025" method="min" />);
    const map = await openCities();
    expect(loadFacilityYearsSection.mock.calls.map(([section]) => section).sort()).toEqual(["A", "F"]);
    // 2025: Beta 18 i Alfa 12; Delta bez wybranych grup — bez kropki; Gamma bez miasta w słowniku — bez kropki.
    expect(within(map).getAllByRole("button").map((dot) => dot.getAttribute("aria-label")?.split(" (")[0]).sort()).toEqual(["Szpital Alfa", "Szpital Beta"]);
    // Największa wartość placówki w okresie to 50 (Gamma 2025, bez kropki): mniej niż próg skali, więc skala kończy się na progu.
    expect(Number(within(map).getByRole("button", { name: /^Szpital Beta/ }).getAttribute("r"))).toBeCloseTo(dotRadius(18, DOT_SCALE_FLOOR));
    expect(tableRows(/Miasta · 2025/).map((row) => cellText(row, 1))).toEqual(["Gliwice", "Katowice", "Warszawa"]);
    expect(cellText(tableRows(/Miasta · 2025/)[0], 3)).toBe("—");
    rerender(<RegionView productCodes={["P1", "P3"]} year="2023" method="min" />);
    const map2023 = await screen.findByRole("group", { name: /Mapa placówek: hospitalizacje w 2023/ });
    expect(Number(within(map2023).getByRole("button", { name: /^Szpital Beta/ }).getAttribute("r"))).toBeCloseTo(dotRadius(40, DOT_SCALE_FLOOR));
    expect(within(map2023).queryByRole("button", { name: /^Szpital Alfa/ })).not.toBeInTheDocument();
    expect(dotRadius(50, 50)).toBe(MAX_DOT);
  });

  it("skala kropek: pole ∝ hospitalizacjom (5 × więcej = 5 × większe pole); koniec skali nie niżej niż próg", () => {
    const area = (value: number) => dotRadius(value, 8_000) ** 2;
    expect(area(500) / area(100)).toBeCloseTo(5);
    expect(dotScaleMax(100)).toBe(DOT_SCALE_FLOOR);
    expect(dotScaleMax(8_000)).toBe(8_000);
    // Koniec skali rośnie z dużą grupą: max(największa placówka, próg).
    expect(dotScaleMax(8_512)).toBe(8_512);
    // Największa kropka grupy ze 100 hospitalizacjami jest mniejsza niż największa kropka dużej grupy.
    expect(dotRadius(100, dotScaleMax(100))).toBeLessThan(dotRadius(8_000, dotScaleMax(8_000)));
  });

  it("skala kropek: poniżej 25 hospitalizacji jedna wielkość (jak 25); kropka nie mniejsza niż minimum", () => {
    expect(dotRadius(10, 500)).toBe(dotRadius(DOT_VALUE_FLOOR, 500));
    expect(dotRadius(24, 500)).toBe(dotRadius(DOT_VALUE_FLOOR, 500));
    expect(dotRadius(26, 500)).toBeGreaterThan(dotRadius(DOT_VALUE_FLOOR, 500));
    // Duża grupa (B18, ok. 8 500): kropka 25 hospitalizacji ma najmniejszy promień.
    expect(dotRadius(DOT_VALUE_FLOOR, 8_512)).toBe(2);
    expect(dotRadius(0, 500)).toBe(0);
  });

  it("legenda: kolory i wielkość kropek w jednym układzie", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" areas={[{ kind: "city", city: "KATOWICE" }]} />);
    await openCities();
    expect(screen.getByText(/Kolor: wobec mediany roku/)).toBeInTheDocument();
    expect(screen.getByText("Wielkość: hospitalizacje")).toBeInTheDocument();
    expect(screen.getByText("Obszary")).toBeInTheDocument();
    expect(screen.getAllByText("Katowice").length).toBeGreaterThan(0);
    // Mapa miast: legenda w rogu mapy, w układzie dla dwóch grup (wielkość nad kolorem).
    expect(screen.getByText("Wielkość: hospitalizacje").closest("[class*='mapLegend']")!.className).toMatch(/mapLegendCities/);
  });

  it("kolor kropki: hospitalizacje placówki wobec mediany placówek w roku mapy", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    const map = await openCities();
    const alfa = within(map).getByRole("button", { name: /^Szpital Alfa/ });
    const beta = within(map).getByRole("button", { name: /^Szpital Beta/ });
    expect(alfa.getAttribute("fill")).toMatch(/^color-mix\(in srgb, var\(--color-scale-/);
    expect(alfa.getAttribute("fill")).not.toBe(beta.getAttribute("fill"));
    expect(beta).not.toHaveAttribute("opacity");
  });

  it("wybrane obszary mają obwódkę w kolorze wyróżnienia, pozostałe kropki są przygaszone; tabela miast tylko z obszarów", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" areas={[{ kind: "region", owNfz: "07" }]} />);
    const map = await openCities();
    const alfa = within(map).getByRole("button", { name: /^Szpital Alfa/ });
    // Kropka w wybranym obszarze: skala w barwie obszaru (fiolet), nie niebieska skala reszty mapy; bez osobnej obwódki.
    expect(alfa.getAttribute("class")).not.toMatch(/facilityDotArea/);
    expect(alfa.getAttribute("fill")).toContain("var(--color-pick-1)");
    expect(within(map).getByRole("button", { name: /^Szpital Beta/ })).toHaveAttribute("opacity", "0.3");
    expect(tableRows(/Miasta · 2025/).map((row) => cellText(row, 1))).toEqual(["Warszawa"]);
  });

  it("najechanie na kropkę pokazuje podpowiedź i nie zmienia tabeli miast", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    const map = await openCities();
    fireEvent.mouseEnter(within(map).getByRole("button", { name: /^Szpital Beta/ }), { clientX: 10, clientY: 10 });
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("Szpital Beta");
    expect(tip).toHaveTextContent("Hospitalizacje 2025: 18");
    expect(tip).toHaveTextContent("Katowice · Śląskie");
    expect(tip).toHaveTextContent(/× mediany roku/);
    // Śmiertelność placówki: 3 zgony na 18 hospitalizacji.
    expect(tip).toHaveTextContent("Śmiertelność: 16,7% (3 zgony na 18 hosp.)");
    expect(screen.getByRole("region", { name: /Miasta · 2025/ })).toBeInTheDocument();
    fireEvent.mouseLeave(within(map).getByRole("button", { name: /^Szpital Beta/ }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("dymek placówki z oddziałami w kilku miastach pokazuje szacunek udziałów w roku mapy; inne placówki bez tej linii", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    const map = await openCities();
    fireEvent.focus(within(map).getByRole("button", { name: /^Szpital Beta/ }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Oddziały w miastach (szacunek udziału w hospitalizacjach 2025 z liczby łóżek): Katowice 60%, Ruda Śląska 40%");
    fireEvent.focus(within(map).getByRole("button", { name: /^Szpital Alfa/ }));
    expect(screen.getByRole("tooltip")).not.toHaveTextContent("Oddziały w miastach");
  });

  it("dymek kropki to wspólny `ChartTooltip` (pozycja z kropki, może wyjść poza mapę); działa też z klawiatury", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    const map = await openCities();
    const dot = within(map).getByRole("button", { name: /^Szpital Beta/ });
    fireEvent.focus(dot);
    const tip = screen.getByRole("tooltip");
    expect(tip.className).toMatch(/tooltip/);
    expect(tip).toHaveAttribute("data-ready", "true");
    fireEvent.blur(dot);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("kliknięcie kropki pokazuje placówki miasta z wyróżnioną placówką; można dodać miasto do obszarów i wrócić", async () => {
    const onAreasChange = vi.fn();
    render(<RegionView productCodes={["P1"]} year="2025" method="min" onAreasChange={onAreasChange} />);
    fireEvent.click(within(await openCities()).getByRole("button", { name: /^Szpital Beta/ }));
    const panel = await screen.findByRole("region", { name: "Katowice · 2025" });
    expect(await within(panel).findByText("Szpital Beta")).toBeInTheDocument();
    expect(within(panel).getByText("Szpital Beta").closest("tr")).toHaveAttribute("aria-current", "true");
    // Wybrana placówka: pasek w kolorze sygnału, jak w tabeli ośrodków karty JGP.
    expect(within(panel).getByText("Szpital Beta").closest("tr")!.className).toMatch(/facilitySelected/);
    fireEvent.click(within(panel).getByRole("button", { name: "Dodaj miasto do obszaru analizy" }));
    expect(onAreasChange).toHaveBeenCalledWith([{ kind: "city", city: "KATOWICE" }]);
    fireEvent.click(within(panel).getByRole("button", { name: "← Wszystkie miasta" }));
    expect(screen.getByRole("region", { name: /Miasta · 2025/ })).toBeInTheDocument();
  });

  it("kliknięcie miasta w tabeli też pokazuje jego placówki", async () => {
    render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    await openCities();
    fireEvent.click(within(screen.getByRole("region", { name: /Miasta · 2025/ })).getByRole("button", { name: "Warszawa" }));
    expect(await screen.findByText("Szpital Alfa")).toBeInTheDocument();
  });

  it("prosi o wybór produktu i pokazuje błąd pobierania", async () => {
    render(<RegionView productCodes={[]} year="2025" method="min" />);
    expect(screen.getByText("Wybierz co najmniej jeden produkt.")).toBeInTheDocument();
    cleanup();
    loadTrends.mockRejectedValueOnce(new Error("Brak trendów."));
    render(<RegionView productCodes={["P1"]} year="2025" method="min" />);
    expect(await screen.findByText("Brak trendów.")).toBeInTheDocument();
  });
});
