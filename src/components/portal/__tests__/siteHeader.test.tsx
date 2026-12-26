/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { SiteHeader as Header } from "@/components/portal/SiteHeader";

// Przełącznik motywu (ThemeToggle) czyta motyw z MantineProvider.
const SiteHeader = () => <MantineProvider><Header /></MantineProvider>;
// jsdom nie ma matchMedia (Mantine sprawdza nim ustawienie systemu).
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList;
}
import {
  DASHBOARD_TAB_NAVIGATE_EVENT, HOSPITAL_VIEW_CHANGED_EVENT, HOSPITAL_VIEW_NAVIGATE_EVENT,
} from "@/lib/dashboardNavigation";

const navigation = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname, useRouter: () => ({ push: vi.fn() }) }));

function openPage(pathname: string, search = "") {
  navigation.pathname = pathname;
  window.history.replaceState(null, "", `${pathname}${search}`);
}

const nav = () => screen.getByRole("navigation", { name: "Nawigacja portalu" });
const click = (element: HTMLElement) => {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  act(() => { element.dispatchEvent(event); });
  return event;
};

beforeEach(() => openPage("/"));
afterEach(cleanup);

describe("SiteHeader", () => {
  it("O danych prowadzi do /o-danych; bez Eksploratora szpitali i (na razie) bez Porównań", () => {
    render(<SiteHeader />);
    expect(screen.queryByRole("link", { name: "Eksplorator szpitali" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Porównania" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "O danych" })).toHaveAttribute("href", "/o-danych");
    // Strona główna: bez pozycji „Start” w menu, prowadzi do niej znak marki.
    expect(screen.queryByRole("link", { name: "Start" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /strona główna/ })).toHaveAttribute("href", "/");
  });

  it("ma siedem pozycji w kolejności od podsumowania do szczegółów, na końcu Wesprzyj; Artykuły prowadzą do /artykuly", () => {
    render(<SiteHeader />);
    const items = [...nav().querySelectorAll(":scope > a, :scope > div > button")].map((item) => item.textContent?.trim());
    expect(items).toEqual(["Przegląd", "Grupy JGP", "Eksplorator JGP", "Szpitale", "Artykuły", "O danych", "Wesprzyj"]);
    expect(screen.getByRole("link", { name: "Artykuły" })).toHaveAttribute("href", "/artykuly");
  });

  it("Wesprzyj prowadzi do profilu projektu na Suppi i nie przechwytuje kliknięcia", () => {
    render(<SiteHeader />);
    const link = screen.getByRole("link", { name: "Wesprzyj" });
    expect(link).toHaveAttribute("href", "https://suppi.pl/funduszdanych");
    expect(link).not.toHaveAttribute("aria-current");
    expect(click(link).defaultPrevented).toBe(false);
  });

  it("Przegląd rozwija listę raportów: Hospitalizacje i Finanse szpitali; Esc zamyka listę", () => {
    render(<SiteHeader />);
    const button = screen.getByRole("button", { name: "Przegląd" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: /^Hospitalizacje/ })).toHaveAttribute("href", "/hospitalizacje");
    expect(screen.getByRole("link", { name: /^Finanse szpitaliWynik/ })).toHaveAttribute("href", "/finanse");
    expect(screen.queryByRole("link", { name: /^Finanse szpitali w latach/ })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it.each([["/hospitalizacje", /^Hospitalizacje/], ["/finanse", /^Finanse szpitaliWynik/]])("na %s Przegląd jest aktywny, a raport oznaczony w liście", (pathname, name) => {
    openPage(pathname);
    render(<SiteHeader />);
    expect(screen.getByRole("button", { name: "Przegląd" }).className).toMatch(/linkActive/);
    expect(screen.getByRole("link", { name, hidden: true })).toHaveAttribute("aria-current", "page");
    // Jedna pozycja oznaczona.
    expect(screen.getAllByRole("link", { hidden: true }).filter((a) => a.getAttribute("aria-current") === "page")).toHaveLength(1);
  });

  it("Szpitale rozwijają listę: mapa i lista szpitali oraz mapa oddziałów", () => {
    render(<SiteHeader />);
    fireEvent.click(screen.getByRole("button", { name: "Szpitale" }));
    expect(screen.getByRole("button", { name: "Szpitale" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: /^Mapa i lista szpitali/ })).toHaveAttribute("href", "/szpitale");
    expect(screen.getByRole("link", { name: /^Mapa oddziałów/ })).toHaveAttribute("href", "/szpitale/mapa");
  });

  it.each([
    ["/szpitale", /^Mapa i lista szpitali/],
    ["/szpitale/6691044410-16", /^Mapa i lista szpitali/],
    ["/szpitale/mapa", /^Mapa oddziałów/],
    // Porównanie szpitali nie ma pozycji w menu: aktywne są Szpitale.
    ["/szpitale/eksplorator", /^Mapa i lista szpitali/],
  ])("na %s Szpitale są aktywne, a strona oznaczona w liście", (pathname, name) => {
    openPage(pathname);
    render(<SiteHeader />);
    expect(screen.getByRole("button", { name: "Szpitale" }).className).toMatch(/linkActive/);
    expect(screen.getAllByRole("link", { hidden: true }).filter((a) => a.getAttribute("aria-current") === "page")).toEqual([screen.getByRole("link", { name, hidden: true })]);
  });

  it.each([
    ["/o-danych", "", "O danych"],
    ["/artykuly", "", "Artykuły"],
  ])("na %s%s oznacza aktywną pozycję %s", (pathname, search, label) => {
    openPage(pathname, search);
    render(<SiteHeader />);
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
  });

  it("Eksplorator JGP to jeden link do /analizy, bez menu widoków", () => {
    openPage("/analizy", "?t=k");
    render(<SiteHeader />);
    const link = screen.getByRole("link", { name: "Eksplorator JGP" });
    expect(link).toHaveAttribute("href", "/analizy");
    expect(link).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: /Eksplorator JGP/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Kto leczy|Tryb przyjęcia|Gdzie|W czasie/ })).not.toBeInTheDocument();
  });

  it.each(["/jgp", "/jgp/E10"])("na %s oznacza aktywną pozycję Grupy JGP", (pathname) => {
    openPage(pathname);
    render(<SiteHeader />);
    expect(screen.getByRole("link", { name: "Grupy JGP" })).toHaveAttribute("href", "/jgp");
    expect(screen.getByRole("link", { name: "Grupy JGP" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Eksplorator JGP" })).not.toHaveAttribute("aria-current");
  });

  it("na /analizy wraca do pierwszego widoku zdarzeniem zamiast przeładowania strony", () => {
    openPage("/analizy", "?t=g");
    const listener = vi.fn();
    window.addEventListener(DASHBOARD_TAB_NAVIGATE_EVENT, listener);
    render(<SiteHeader />);
    const event = click(screen.getByRole("link", { name: "Eksplorator JGP" }));
    window.removeEventListener(DASHBOARD_TAB_NAVIGATE_EVENT, listener);
    expect(event.defaultPrevented).toBe(true);
    expect(listener.mock.calls[0][0].detail).toEqual({ tab: "trend" });
  });

  it("na stronie porównania szpitali pozycja „Mapa i lista szpitali” prowadzi do katalogu zwykłą nawigacją (bez zdarzenia widoku)", () => {
    openPage("/szpitale/eksplorator");
    const listener = vi.fn();
    window.addEventListener(HOSPITAL_VIEW_NAVIGATE_EVENT, listener);
    render(<SiteHeader />);
    const link = screen.getByRole("link", { name: /^Mapa i lista szpitali/ });
    expect(link).toHaveAttribute("aria-current", "page");
    const event = click(link);
    window.removeEventListener(HOSPITAL_VIEW_NAVIGATE_EVENT, listener);
    expect(listener).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("po zdarzeniu widoku porównania oznacza Szpitale (Porównania bez pozycji w menu)", () => {
    openPage("/szpitale/eksplorator");
    render(<SiteHeader />);
    act(() => { window.dispatchEvent(new CustomEvent(HOSPITAL_VIEW_CHANGED_EVENT, { detail: { view: "comparison" } })); });
    expect(screen.getByRole("button", { name: "Szpitale" }).className).toMatch(/linkActive/);
  });

  it("przełącza menu mobilne", () => {
    render(<SiteHeader />);
    fireEvent.click(screen.getByRole("button", { name: "Otwórz menu" }));
    expect(screen.getByRole("button", { name: "Zamknij menu" })).toHaveAttribute("aria-expanded", "true");
  });

  it("ma ten sam układ na stronie głównej i na podstronach (wyszukiwarka, przełącznik motywu, menu)", () => {
    const layout = () => ({
      search: screen.getAllByRole("search").length,
      links: screen.getByRole("navigation", { name: "Nawigacja portalu" }).textContent,
      theme: screen.getAllByRole("button", { name: "Tryb nocny" }).length,
    });
    render(<SiteHeader />);
    const home = layout();
    cleanup();
    openPage("/szpitale/eksplorator");
    render(<SiteHeader />);
    expect(layout()).toEqual(home);
    expect(home.search).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Szukaj" }));
    expect(screen.getByRole("button", { name: "Zamknij wyszukiwarkę" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("search")).toHaveLength(2);
  });
});
