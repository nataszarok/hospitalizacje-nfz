/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeControlsReport } from "@/lib/controlsReport";
import { controlsReportFixture, controlsReportOutsideFixture } from "@/lib/__tests__/fixtures/controlsFixture";

window.matchMedia ??= ((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as typeof window.matchMedia;

// `fixture.outside`: raport ze szpitalem spoza sieci PSZ i poradnią AOS.
const fixture = vi.hoisted(() => ({ outside: false }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/kontrole" }));
vi.mock("@/lib/staticData", () => ({
  loadControlsReport: () => Promise.resolve(decodeControlsReport(fixture.outside ? controlsReportOutsideFixture : controlsReportFixture)),
  loadRegionsMap: () => Promise.resolve({ version: 1, viewBox: [1000, 946], regions: [["02", "kujawsko-pomorskie", "M0 0L10 10Z"], ["16", "zachodniopomorskie", "M0 0L5 5Z"]] }),
  loadCitiesMap: () => Promise.resolve({ version: 1, source: "test", viewBox: [1000, 946], cities: [["KOSZALIN", "16", 200, 100, 1, "2024"], ["TORUŃ", "02", 500, 300, 1, "2024"]] }),
}));

const { ControlsReportPage } = await import("@/components/controls/ControlsReportPage");

afterEach(() => { cleanup(); fixture.outside = false; });

describe("ControlsReportPage", () => {
  it("po wczytaniu: rozdziały, szpital sieci z kartą jako link, osoba bez nazwiska", async () => {
    render(<MantineProvider><ControlsReportPage /></MantineProvider>);
    expect(await screen.findByRole("heading", { name: /Ile kontroli przeprowadza NFZ/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Jakie nieprawidłowości znajdują kontrolerzy/ })).toBeTruthy();
    // Szpital z kartą ma link; szpital bez karty — sama nazwa.
    expect(screen.getAllByRole("link", { name: "SZPITAL A" })[0].getAttribute("href")).toBe("/szpitale/6691044410-16");
    expect(screen.queryByRole("link", { name: "Szpital B" })).toBeNull();
    expect(screen.getByText(/wydanie 9/)).toBeTruthy();
  });

  it("box szpitali bez kontroli, mapa z przełącznikiem widoku i lista bez kontroli", async () => {
    render(<MantineProvider><ControlsReportPage /></MantineProvider>);
    await screen.findByRole("heading", { name: /Ile kontroli przeprowadza NFZ/ });
    expect(screen.getAllByText("Szpitale bez kontroli").length).toBeGreaterThan(0);
    expect(screen.getByText("z 3 w sieci PSZ")).toBeTruthy();
    const list = screen.getByRole("complementary", { name: "Szpitale bez kontroli" });
    // Klucz 02|333 nie ma karty w indeksie kart, więc lista pokazuje samą nazwę.
    expect(within(list).getByText("Szpital C")).toBeTruthy();
    const dots = await screen.findAllByRole("button", { name: /Szpital C, Toruń: bez kontroli/ });
    expect(dots).toHaveLength(1);
    // „Bez kontroli”: kropka szpitala bez kontroli rośnie z hospitalizacjami, szpitale z kontrolą najmniejsze.
    expect(Number(dots[0].getAttribute("r"))).toBeGreaterThan(Number(screen.getByRole("button", { name: /SZPITAL A, Koszalin/ }).getAttribute("r")));
    expect(within(list).getByText("12 000")).toBeTruthy();
    const views = screen.getByRole("group", { name: "Widok mapy" });
    fireEvent.click(within(views).getByRole("button", { name: "Skutki" }));
    expect(within(views).getByRole("button", { name: "Skutki" }).getAttribute("aria-pressed")).toBe("true");
    // Wielkość kropki: szpital z wyższą sumą skutków ma większy promień.
    const a = screen.getByRole("button", { name: /SZPITAL A, Koszalin/ }), b = screen.getByRole("button", { name: /Szpital B, Toruń/ });
    expect(Number(a.getAttribute("r"))).toBeGreaterThan(Number(b.getAttribute("r")));
  });

  it("legenda wykresu w latach skupia na jednym rodzaju i zmienia opis", async () => {
    render(<MantineProvider><ControlsReportPage /></MantineProvider>);
    await screen.findByRole("heading", { name: /Ile kontroli przeprowadza NFZ/ });
    const legend = screen.getByRole("list", { name: /Legenda: kliknij/ });
    fireEvent.click(within(legend).getByRole("button", { name: "recepty" }));
    expect(within(legend).getByRole("button", { name: "recepty" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Kontrole ordynacji/)).toBeTruthy();
    expect(screen.getByText(/Recepty: w 2025 r\./)).toBeTruthy();
    fireEvent.click(within(legend).getByRole("button", { name: "recepty" }));
    expect(screen.queryByText(/Kontrole ordynacji/)).toBeNull();
  });

  it("przedział kwoty: skromny dymek, kliknięcie otwiera okno z tabelą kontroli", async () => {
    render(<MantineProvider><ControlsReportPage /></MantineProvider>);
    await screen.findByRole("heading", { name: /Ile kontroli przeprowadza NFZ/ });
    const rows = screen.getByRole("list", { name: "Kontrole według kwoty skutków" });
    fireEvent.mouseEnter(within(rows).getByText("1 mln zł i więcej").closest("[role=listitem]")!);
    const tip = screen.getByRole("tooltip");
    expect(within(tip).queryByRole("table")).toBeNull();
    expect(within(tip).getByText(/Kliknij, żeby zobaczyć kontrole przedziału/)).toBeTruthy();
    fireEvent.click(within(rows).getByRole("button", { name: "1 mln zł i więcej: tabela kontroli" }));
    const dialog = screen.getByRole("dialog");
    const table = within(dialog).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: /Hosp\. 2025/ }).getAttribute("aria-sort")).toBe("descending");
    expect(within(table).getByText("SZPITAL A")).toBeTruthy();
    expect(within(table).getByText("30 000")).toBeTruthy();
  });

  it("poziom sieci: okno ze szpitalami bez kontroli i ich hospitalizacjami", async () => {
    render(<MantineProvider><ControlsReportPage /></MantineProvider>);
    await screen.findByRole("heading", { name: /Ile kontroli przeprowadza NFZ/ });
    const rows = screen.getByRole("list", { name: "Szpitale bez kontroli według poziomu sieci" });
    expect(within(rows).queryByRole("button", { name: "III stopnia: szpitale bez kontroli" })).toBeNull();
    fireEvent.click(within(rows).getByRole("button", { name: "I stopnia: szpitale bez kontroli" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Szpital C")).toBeTruthy();
    expect(within(dialog).getByText("12 000")).toBeTruthy();
  });

  it("tabele w zakładkach i karta skutków wobec sprawdzanych świadczeń", async () => {
    render(<MantineProvider><ControlsReportPage /></MantineProvider>);
    await screen.findByRole("heading", { name: /Ile kontroli przeprowadza NFZ/ });
    const tabs = screen.getByRole("tablist", { name: "Tabele" });
    expect(within(tabs).getByRole("tab", { name: /^Szpitale, / }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(within(tabs).getByRole("tab", { name: /Kontrole z największymi skutkami/ }));
    expect(screen.getByRole("tabpanel").querySelector("section")?.getAttribute("aria-label")).toBe("Kontrole z największymi skutkami");
    const card = screen.getByRole("heading", { name: /Jaką część sprawdzanych świadczeń szpitale oddają/ }).closest("article")!;
    // K1: 7 mln zł skutków z 25 mln zł rozliczonych w sprawdzanych grupach JGP; K3 (skutki wyższe niż szacunek) poza wykresem.
    expect(within(card).getAllByText("28,0%").length).toBeGreaterThan(0);
  });

  it("szpital spoza sieci PSZ na mapie i w tabeli; przełącznik dokłada poradnie AOS w widoku skutków", async () => {
    fixture.outside = true;
    render(<MantineProvider><ControlsReportPage /></MantineProvider>);
    await screen.findByRole("heading", { name: /Ile kontroli przeprowadza NFZ/ });
    // Liczba szpitali sieci bez kontroli nie obejmuje szpitali spoza sieci.
    expect(screen.getByText("z 3 w sieci PSZ")).toBeTruthy();
    // W widoku „Bez kontroli” nie ma przełącznika podmiotów; szpital spoza sieci (z kontrolą) jest szarą kropką.
    expect(screen.queryByRole("group", { name: "Podmioty na mapie" })).toBeNull();
    expect(await screen.findByRole("button", { name: /SZPITAL D, Miastko/ })).toBeTruthy();
    const views = screen.getByRole("group", { name: "Widok mapy" });
    fireEvent.click(within(views).getByRole("button", { name: "Skutki" }));
    const subjects = screen.getByRole("group", { name: "Podmioty na mapie" });
    expect(screen.queryByLabelText(/Poradnia P, Miastko/)).toBeNull();
    fireEvent.click(within(subjects).getByRole("button", { name: "Szpitale i poradnie AOS" }));
    // Poradnia: kropka w punkcie miasta z `places`, bez linku do karty (nie jest przyciskiem).
    const clinic = screen.getByLabelText(/Poradnia P, Miastko: 2 kontrole/);
    expect(clinic.getAttribute("role")).toBeNull();
    expect(screen.getByText("poradnia AOS")).toBeTruthy();
    // Tabela szpitali: szpital spoza sieci z poziomem „poza siecią PSZ”.
    const table = screen.getByRole("region", { name: "Szpitale z kontrolami" });
    expect(within(table).getByText(/poza siecią PSZ/)).toBeTruthy();
  });
});
