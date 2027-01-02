"use client";

import { Portal } from "@mantine/core";
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./BottomSheet.module.css";

/**
 * Arkusz od dołu na telefonie (DESIGN.md 6.3): objaśnienie „?” (`InfoTip`) i dymek danych (np. rzut w zakładce „Struktura”).
 * Pełna szerokość z marginesem 8 px, do 60% wysokości; tytuł i „Zamknij”; dotknięcie tła zamyka.
 * `bare`: bez paska z tytułem — nazwa obiektu stoi w treści, „Zamknij” w jej pierwszej linii (tytuł zostaje w `aria-label`).
 * Otwieraj na `click`, nie na `pointerdown`: tło arkusza otwartego przy dotknięciu przejmuje `click` i od razu go zamyka.
 */
export function BottomSheet({ id, title, onClose, sheetData, bare = false, children }: { id?: string; title: ReactNode; onClose: () => void; sheetData?: string; bare?: boolean; children: ReactNode }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return <Portal>
    <div className={styles.backdrop} onClick={onClose} aria-hidden="true" />
    <section id={id} role="dialog" aria-modal="false" aria-label={typeof title === "string" ? title : undefined} className={`${styles.sheet} ${bare ? styles.bare : ""}`} data-tooltip-sheet={sheetData}>
      <header className={styles.head}>
        {bare ? null : <b>{title}</b>}
        <button type="button" className={styles.close} onClick={onClose}>Zamknij</button>
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  </Portal>;
}
