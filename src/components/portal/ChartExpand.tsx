"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { Dialog } from "@/components/portal/Dialog";
import { PortalIcon } from "@/components/portal/PortalIcon";
import styles from "./ChartExpand.module.css";

/**
 * Powiększenie wykresu (DESIGN.md, 7, „Powiększenie wykresu”): przycisk w prawym górnym rogu wykresu otwiera okno
 * z tym samym wykresem w dużym rozmiarze. Wybór (ośrodek, rok, województwo) działa w oknie tak jak na karcie,
 * więc użytkownik nie traci kontekstu. Stopka prowadzi do eksploratora, gdy ma on odpowiedni widok.
 * `children(expanded)`: wykres; `expanded = true` w oknie (np. większa wysokość).
 */
export function ChartExpand({ title, explorer, children }: {
  title: string;
  /** Widok eksploratora z tymi samymi danymi (adres i nazwa widoku). */
  explorer?: { href: string; label: string };
  children: (expanded: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  // Okno: wspólny `Dialog` (Esc, „Zamknij”, tło; fokus wraca na przycisk powiększenia).
  return <div className={styles.frame}>
    <button ref={openerRef} type="button" className={styles.open} onClick={() => setOpen(true)} aria-label={`Powiększ wykres: ${title}`} title="Powiększ wykres">
      <PortalIcon name="expand" size={16} />
    </button>
    {children(false)}
    {open ? <Dialog title={title} size="wide" returnFocus={openerRef} closeLabel="Zamknij powiększenie" onClose={() => setOpen(false)}
      footer={explorer ? <Link href={explorer.href} className={styles.explorer}>{explorer.label} w eksploratorze <PortalIcon name="arrow" size={15} /></Link> : undefined}>
      {children(true)}
    </Dialog> : null}
  </div>;
}
