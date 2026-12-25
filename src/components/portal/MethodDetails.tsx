"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./MethodDetails.module.css";

/**
 * Dłuższe objaśnienie na dole strony albo karty („Jak to liczymy”, „Jak czytać kwoty”): karta, domyślnie zwinięta.
 * Krótkie objaśnienie jednego pola, liczby albo wykresu to `InfoTip` („?”, DESIGN.md 6.3), nie ten komponent.
 * Treść: `h3` + akapity i listy albo słownik `dl`. Styl jest wspólny, komponent strony nie dodaje własnego.
 * `id`: kotwica; link `#id` otwiera opis i przewija do niego. `ready`: układ strony nad opisem jest już stały
 * (dane wczytane) — dopiero wtedy przewijamy.
 */
export function MethodDetails({ title, id, ready = true, children }: { title: string; id?: string; ready?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!id) return;
    const open = () => {
      if (window.location.hash !== `#${id}` || !ref.current) return;
      ref.current.open = true;
      if (ready) ref.current.scrollIntoView?.({ behavior: "instant" });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [id, ready]);
  return <details ref={ref} id={id} className={styles.box}>
    <summary>{title}</summary>
    <div className={styles.text}>{children}</div>
  </details>;
}
