"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { PortalIcon } from "@/components/portal/PortalIcon";
import styles from "./Dialog.module.css";

/**
 * Okno modalne (DESIGN.md 7, „Okno modalne”): tytuł, przycisk „Zamknij”, treść i opcjonalna stopka.
 * Esc, „Zamknij” i kliknięcie tła zamykają okno; strona pod spodem się nie przewija; fokus na „Zamknij”,
 * po zamknięciu wraca na `returnFocus` (element, który otworzył okno; Safari nie ustawia fokusu na klikniętym przycisku),
 * a bez niego tam, gdzie był. `size`: „modal” — szerokość do 760 px, na telefonie arkusz od dołu;
 * „wide” — prawie cały ekran (powiększenie wykresu), na telefonie cały ekran.
 */
export function Dialog({ title, onClose, closeLabel = "Zamknij", size = "modal", onBack, footer, returnFocus, children }: {
  title: ReactNode;
  returnFocus?: RefObject<HTMLElement | null>;
  onClose: () => void;
  closeLabel?: string;
  size?: "modal" | "wide";
  /** Okno otwarte z innego okna: przycisk „Wróć” przed tytułem. */
  onBack?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeFn = useRef(onClose);
  useEffect(() => { closeFn.current = onClose; });

  useEffect(() => {
    const opener = returnFocus?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeFn.current(); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      opener?.focus();
    };
    // Fokus zwracamy do elementu z chwili otwarcia okna.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className={`${styles.backdrop} ${size === "wide" ? styles.wide : styles.modal}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className={styles.head}>
        {onBack ? <button type="button" className={styles.close} onClick={onBack} aria-label="Wróć"><span aria-hidden>‹</span></button> : null}
        <h2 id={titleId} className={styles.title}>{title}</h2>
        <button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label={closeLabel}>
          <PortalIcon name="close" size={18} />
        </button>
      </header>
      <div className={styles.body}>{children}</div>
      {footer ? <footer className={styles.foot}>{footer}</footer> : null}
    </section>
  </div>;
}
