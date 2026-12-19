"use client";

import { useMantineColorScheme } from "@mantine/core";
import { PortalIcon } from "@/components/portal/PortalIcon";
import { useColorScheme } from "@/lib/useColorScheme";
import styles from "./SiteHeader.module.css";

/**
 * Przełącznik trybu nocnego (DESIGN.md 2.5). Bez wyboru użytkownika motyw idzie za ustawieniem systemu
 * (`prefers-color-scheme`); kliknięcie zapisuje wybór w localStorage (Mantine). Obie ikony są w HTML,
 * CSS pokazuje właściwą według atrybutu na <html>, więc pierwszy obraz strony nie miga.
 */
export function ThemeToggle() {
  const { setColorScheme } = useMantineColorScheme();
  // Stan z atrybutu na <html> (`useSyncExternalStore`): przy hydratacji wartość z serwera, potem prawdziwa — bez niezgodności HTML.
  const dark = useColorScheme() === "dark";
  return <button
    type="button"
    className={styles.themeToggle}
    aria-pressed={dark}
    aria-label="Tryb nocny"
    title={dark ? "Tryb dzienny" : "Tryb nocny"}
    onClick={() => setColorScheme(dark ? "light" : "dark")}
  >
    <PortalIcon name="moon" size={18} className={styles.themeMoon} />
    <PortalIcon name="sun" size={18} className={styles.themeSun} />
  </button>;
}
