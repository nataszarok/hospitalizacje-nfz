"use client";

import { createContext, useContext, type ReactNode } from "react";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import styles from "./CompactPhone.module.css";

const CompactPhoneContext = createContext(false);

/**
 * Zwarty układ telefonu (DESIGN.md 7.1b) dla wspólnych wykresów i stylów w środku: krótsze nazwy, niższe wykresy, jedna
 * lewa krawędź, arkusz dymka tylko po dotknięciu i bez paska z tytułem. Poza nim te same komponenty wyglądają jak dotąd.
 * Dziś włącza go tylko zakładka „Finanse” karty szpitala. CSS: atrybut `data-compact-phone`; kod: `useCompactPhone`.
 */
export function CompactPhone({ children }: { children: ReactNode }) {
  return <CompactPhoneContext value>
    <div className={styles.contents} data-compact-phone>{children}</div>
  </CompactPhoneContext>;
}

/** Telefon w zwartym układzie (`CompactPhone`); poza nim i na szerokim ekranie `false`. */
export function useCompactPhone(): boolean {
  const phone = useMediaQuery(PHONE_QUERY) === true;
  return useContext(CompactPhoneContext) && phone;
}
