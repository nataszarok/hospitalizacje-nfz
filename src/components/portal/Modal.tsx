"use client";

import { Portal } from "@mantine/core";
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import styles from "./Modal.module.css";

/**
 * Okno modalne (DESIGN.md 7, „Okno modalne”): szerokość `min(760px, 94vw)`, przyciemnione tło; Esc, „Zamknij” i tło zamykają.
 * Telefon (< 640 px): arkusz od dołu do 88% wysokości. Fokus trafia na „Zamknij” (albo `initialFocus`), po zamknięciu
 * wraca do elementu, który miał go wcześniej. Strona pod oknem się nie przewija.
 */
export function Modal({ kicker, title, onClose, children, footer, initialFocus }: {
  kicker?: ReactNode;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Przyciski na dole okna. */
  footer?: ReactNode;
  /** Element, który dostaje fokus po otwarciu (np. główny przycisk). */
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeFn = useRef(onClose);
  useEffect(() => { closeFn.current = onClose; }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); closeFn.current(); } };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    (initialFocus?.current ?? closeRef.current)?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <Portal>
    <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className={styles.head}>
          <div>
            {kicker ? <span className={styles.kicker}>{kicker}</span> : null}
            <h2 id={titleId} className={styles.title}>{title}</h2>
          </div>
          <button ref={closeRef} type="button" className={styles.close} onClick={onClose}>Zamknij</button>
        </header>
        <div className={styles.body}>{children}</div>
        {footer ? <footer className={styles.foot}>{footer}</footer> : null}
      </section>
    </div>
  </Portal>;
}
