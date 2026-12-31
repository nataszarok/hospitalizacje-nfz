/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DiloArticle } from "@/components/articles/DiloArticle";
import { DiloExplorer, diloResource } from "@/components/articles/DiloExplorer";
import { DILO_SOURCES } from "@/components/articles/diloSources";
import { LIGHT_TOKENS } from "@/lib/chartPalette";
import { decodeDilo, type DiloFile } from "@/lib/diloArticle";
import { readDiloFileFromDisk } from "@/lib/diloArticleServer";

type Trace = { x: number[]; customdata?: string[]; marker?: { symbol?: string; color?: string } };
const { react, handlers } = vi.hoisted(() => ({
  react: vi.fn(),
  handlers: {} as Record<string, (event: unknown) => void>,
}));
vi.mock("@/lib/plotlyLoader", () => ({
  loadPlotly: async () => ({
    react: async (element: HTMLElement, traces: unknown, layout: unknown) => {
      Object.assign(element, { on: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler; }, removeAllListeners: () => {} });
      react(traces, layout);
    },
  }),
}));

const rows: DiloFile["rows"] = [
  [0, "001", "PRZYCHODNIA MORSKA", "SŁUPSK", 2000, 20, 0, 0],
  [0, "002", "ZDROWIE", "GDAŃSK", 12_000, 90, 0, 1],
  [1, "001", "MEDYK", "ŁOMŻA", 1000, 0, 1, 2],
  [1, "002", "BEZ KART", "SUWAŁKI", 3000, null, 0, 3],
  ...Array.from({ length: 60 }, (_, i): DiloFile["rows"][number] => [1, `1${i}`, `GABINET ${i}`, "BIAŁYSTOK", 400 + i, 5, 0, 4]),
];
const FILE: DiloFile = { version: 2, year: 2025, asOf: "2026-12-11", regions: ["Pomorskie", "Podlaskie"], counties: ["Słupsk", "Gdańsk", "łomżyński", "suwalski", "Białystok"], rows };

const renderExplorer = () => render(<MantineProvider><DiloExplorer countryRate={4.6} /></MantineProvider>);
const lastTraces = () => react.mock.lastCall![0] as Trace[];

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  react.mockClear();
  diloResource.reset();
  window.history.replaceState(null, "", "/artykuly/karty-dilo-poz");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(FILE))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("DiloExplorer", () => {
  it("pokazuje największe placówki, a przewijanie tabeli dokłada kolejne; sortowanie wraca na początek", async () => {
    renderExplorer();
    const table = await screen.findByRole("table");
    // Plik z pamięci podręcznej bez pytania serwera mógłby mieć stary format.
    expect(fetch).toHaveBeenCalledWith("/data/articles/dilo-poz.json.gz", { cache: "no-cache" });
    expect(within(table).getAllByRole("row")).toHaveLength(51);
    expect(within(table).getAllByRole("rowheader")[0]).toHaveTextContent("ZDROWIE");
    const box = screen.getByRole("region", { name: /Placówki POZ/ });
    box.scrollTop = 100;
    fireEvent.scroll(box);
    expect(within(table).getAllByRole("row")).toHaveLength(65);
    fireEvent.click(within(table).getByRole("button", { name: /Pacjenci/ }));
    expect(within(table).getAllByRole("row")).toHaveLength(51);
    expect(box.scrollTop).toBe(0);
  });

  it("wyszukiwanie zawęża tabelę, a na wykresie reszta zostaje szarym tłem", async () => {
    renderExplorer();
    fireEvent.change(await screen.findByLabelText("Nazwa placówki"), { target: { value: "slupsk" } });
    await waitFor(() => expect(screen.getAllByRole("rowheader")).toHaveLength(1));
    expect(screen.getByRole("rowheader")).toHaveTextContent("PRZYCHODNIA MORSKA");
    await waitFor(() => expect(lastTraces()[1].customdata).toEqual(["Pomorskie|001"]));
    expect(lastTraces()[0].x).toHaveLength(rows.length - 2);
    expect(lastTraces()[1].marker?.color).toBe(LIGHT_TOKENS["--color-pick-1"]);
    expect(lastTraces()[0].marker?.color).toBe(LIGHT_TOKENS["--color-point-other"]);
    expect(screen.getByText("placówki z filtra (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
    await waitFor(() => expect(screen.getAllByRole("rowheader")).toHaveLength(50));
    await waitFor(() => expect(lastTraces()[1].marker?.color).toBe(LIGHT_TOKENS["--color-point-base"]));
    expect(screen.queryByText("pozostałe placówki")).toBeNull();
  });

  it("wybór powiatu z listy zawęża wykres i tabelę, zapisuje adres; „Wyczyść filtry” usuwa wybór", async () => {
    renderExplorer();
    const field = await screen.findByRole("combobox", { name: "Miejscowość lub powiat" });
    fireEvent.click(field);
    fireEvent.change(field, { target: { value: "lomzyn" } });
    fireEvent.click(await screen.findByRole("option", { name: "powiat łomżyński · Podlaskie", hidden: true }));
    await waitFor(() => expect(screen.getAllByRole("rowheader")).toHaveLength(1));
    expect(screen.getByRole("rowheader")).toHaveTextContent("MEDYK");
    expect(new URLSearchParams(window.location.search).get("miejsce")).toBe("p|Podlaskie|łomżyński");
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
    await waitFor(() => expect(screen.getAllByRole("rowheader")).toHaveLength(50));
    expect(new URLSearchParams(window.location.search).has("miejsce")).toBe(false);
  });

  it("wybór w tabeli pokazuje porównanie, gwiazdę na wykresie i adres do udostępnienia", async () => {
    renderExplorer();
    fireEvent.click(await screen.findByRole("button", { name: "ZDROWIE" }));
    expect(screen.getByText(/Mniej kart na 1000 pacjentów niż ta placówka ma 0% placówek w oddziale/)).toBeInTheDocument();
    expect(window.location.search).toContain("placowka=Pomorskie%7C002");
    await waitFor(() => expect(lastTraces()[3].customdata).toEqual(["Pomorskie|002"]));
    expect(lastTraces()[3].marker?.symbol).toBe("star");
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść wybór" }));
    expect(window.location.search).toBe("");
  });

  it("kliknięcie kropki „<5” wybiera placówkę i mówi, że liczba nie jest znana", async () => {
    renderExplorer();
    await waitFor(() => expect(lastTraces()[2].customdata).toEqual(["Podlaskie|001"]));
    handlers.plotly_click({ points: [{ curveNumber: 2, pointNumber: 0 }] });
    expect(await screen.findByText(/NFZ nie podaje liczb od 1 do 4, dlatego/)).toBeInTheDocument();
  });

  it("odczytuje miejsce i placówkę z adresu; brak w wykazie kart opisuje wprost", async () => {
    window.history.replaceState(null, "", `?miejsce=${encodeURIComponent("p|Podlaskie|suwalski")}&placowka=${encodeURIComponent("Podlaskie|002")}`);
    renderExplorer();
    expect(await screen.findByText(/Placówki nie ma w wykazie wystawionych kart/)).toBeInTheDocument();
    expect(screen.getByText("Placówki POZ (1)")).toBeInTheDocument();
  });

  it("błąd pobierania mówi, co zrobić", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    renderExplorer();
    expect(await screen.findByRole("alert")).toHaveTextContent("Odśwież stronę");
  });
});

describe("DiloArticle", () => {
  it("spis treści, przypisy i tabela oddziałów pasują do treści", async () => {
    const { container } = render(<MantineProvider><DiloArticle providers={decodeDilo(await readDiloFileFromDisk())} year={2025} title="Tytuł" kicker="Dane" /></MantineProvider>);
    for (const link of container.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
      expect(container.querySelector(link.getAttribute("href")!), link.getAttribute("href")!).not.toBeNull();
    }
    const cited = new Set([...container.querySelectorAll('a[href^="#przypis-"]')].map((link) => link.getAttribute("href")));
    expect(cited.size).toBe(DILO_SOURCES.length);
    const sections = [...container.querySelectorAll("article > section")].map((section) => section.id);
    expect(sections.indexOf("dane")).toBeLessThan(sections.indexOf("przegladarka"));
    expect(sections.at(-1)).toBe("oddzialy");
    expect(container.querySelector("#dane")).not.toHaveTextContent("NFZ nie podaje liczb od 1 do 4");
    fireEvent.click(screen.getByRole("button", { name: /co znaczy „<5”/ }));
    expect(await screen.findByText(/od 155[\s\u00a0]418 do 159[\s\u00a0]186 kart/)).toBeInTheDocument();
    const regions = screen.getByRole("table", { name: /według oddziału NFZ/ });
    expect(within(regions).getAllByRole("rowheader")).toHaveLength(16);
    expect(within(regions).getAllByRole("rowheader")[0]).toHaveTextContent("Pomorskie");
    const towns = within(screen.getByRole("table", { name: /50 miejscowości z najwyższą/ })).getAllByRole("rowheader").map((cell) => cell.firstChild?.textContent);
    expect(towns).toHaveLength(50);
    expect(new Set(towns).size).toBe(50);
    expect(towns).not.toContain("Mokotów");
    expect(towns.slice(0, 5)).toEqual(["Kościerzyna", "Reda", "Sopot", "Bydgoszcz", "Lębork"]);
    // Placówki z tekstu wskazujemy kodem: po zmianie danych akapit nie może zniknąć po cichu.
    expect(container.querySelector("#miejsca")).toHaveTextContent(/130 kart przy 1588 pacjentach, czyli 81,9 na 1000.*50,1 na 1000 \(265 kart\)/);
  });
});
