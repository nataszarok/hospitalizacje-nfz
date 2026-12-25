/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { ThemeToggle } from "@/components/portal/ThemeToggle";
import { useColorScheme } from "@/lib/useColorScheme";

beforeAll(() => {
  // jsdom nie ma matchMedia (Mantine sprawdza nim ustawienie systemu): system w trybie jasnym.
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList);
});
afterEach(() => { cleanup(); localStorage.clear(); document.documentElement.removeAttribute("data-mantine-color-scheme"); });

describe("ThemeToggle", () => {
  it("włącza i wyłącza tryb nocny, zapamiętuje wybór i ustawia atrybut motywu na <html>", () => {
    render(<MantineProvider defaultColorScheme="auto"><ThemeToggle /></MantineProvider>);
    const button = screen.getByRole("button", { name: "Tryb nocny" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "dark");
    expect(localStorage.getItem("mantine-color-scheme-value")).toBe("dark");
    expect(button).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button);
    expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "light");
    expect(localStorage.getItem("mantine-color-scheme-value")).toBe("light");
  });
});

describe("useColorScheme", () => {
  it("śledzi atrybut motywu (wykresy Plotly rysują się ponownie po zmianie)", async () => {
    const { result } = renderHook(() => useColorScheme());
    expect(result.current).toBe("light");
    await act(async () => { document.documentElement.setAttribute("data-mantine-color-scheme", "dark"); });
    expect(result.current).toBe("dark");
  });
});
