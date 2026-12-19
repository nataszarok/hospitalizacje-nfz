"use client";

import { useSyncExternalStore } from "react";

export type ColorScheme = "light" | "dark";

/** Aktywny motyw z atrybutu na <html> (ustawia go Mantine: skrypt w <head> i przełącznik `ThemeToggle`). */
export function currentColorScheme(): ColorScheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-mantine-color-scheme") === "dark" ? "dark" : "light";
}

function subscribe(onChange: () => void) {
  if (typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mantine-color-scheme"] });
  return () => observer.disconnect();
}

/**
 * Motyw jako stan Reacta. Wykresy Plotly dodają go do zależności efektu rysowania: Plotly nie czyta zmiennych CSS,
 * więc po zmianie motywu figurę trzeba narysować ponownie z nowymi wartościami (`plotlyReact`). Na serwerze: jasny.
 */
export function useColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribe, currentColorScheme, () => "light");
}
