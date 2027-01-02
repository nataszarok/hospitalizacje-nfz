"use client";

import type { ComponentPropsWithoutRef } from "react";
import { useCompactPhone } from "@/components/CompactPhone";
import { plural } from "@/lib/jgpDescription";
import styles from "./MoreButton.module.css";

/**
 * „Pokaż…” — jeden przycisk do reszty treści: rozwija listę albo otwiera okno z całą listą. Telefon (zwarty układ): cała
 * szerokość, 44 px, ramka. Tekst zaczyna się od „Pokaż” i nazywa treść („Pokaż wszystkie pozycje umowy (20)”).
 * Szeroki ekran: dotychczasowy wygląd miejsca (`wideClass`).
 */
export function MoreButton({ wideClass, ...props }: { wideClass?: string } & Omit<ComponentPropsWithoutRef<"button">, "className" | "type">) {
  const compact = useCompactPhone();
  return <button type="button" className={compact ? styles.more : wideClass} {...props} />;
}

/** Wygląd przycisku dla elementów, które nie są `<button>` (np. `<summary>`). */
export const moreButtonClass = styles.more;

/** Reszta wierszy listy. Z `step` telefon dokłada porcje („Pokaż kolejnych 20 grup (10 z 426)”), bez niego pokazuje wszystkie. */
export function MoreRows({ initial, shown, total, step, words, wideClass, onChange }: {
  initial: number; shown: number; total: number; step?: number;
  /** Nazwa wierszy: „grupy” („wszystkie grupy”) i „grup” („kolejnych 20 grup”). */
  words: [all: string, many: string];
  wideClass?: string;
  onChange: (shown: number) => void;
}) {
  const compact = useCompactPhone();
  if (total <= initial) return null;
  const count = (value: number) => value.toLocaleString("pl-PL");
  const open = shown >= total;
  const next = compact && step ? Math.min(step, total - shown) : total - shown;
  const part = compact && step && next < total - shown;
  return <MoreButton wideClass={wideClass} aria-expanded={open} onClick={() => onChange(open ? initial : shown + next)}>
    {open ? "Pokaż mniej"
      : part ? <>Pokaż {plural(next, "kolejny", "kolejne", "kolejnych")} {next} {words[1]} <small>({count(shown)} z {count(total)})</small></>
        : compact ? `Pokaż wszystkie ${words[0]} (${count(total)})` : `Pokaż wszystkie (${count(total)})`}
  </MoreButton>;
}
