import { flushSync } from "react-dom";

type TransitionDocument = Document & { startViewTransition?: (update: () => void) => { finished: Promise<unknown> } };

/**
 * Zmiana układu strony (np. pełny ekran mapy) jednym płynnym przejściem: przeglądarka przenika stary i nowy obraz strony
 * (View Transitions), więc nie widać pośrednich układów. Strona wraca przy tym na górę, bez płynnego przewijania.
 * `data-view-switch` na <html> wyłącza na ten czas własne przejścia nagłówka portalu (SiteHeader.module.css).
 * Bez wsparcia przeglądarki albo przy ograniczonym ruchu zmiana jest natychmiastowa, też bez pośrednich układów.
 */
export function switchLayout(update: () => void) {
  const root = document.documentElement;
  const apply = () => { flushSync(update); window.scrollTo({ top: 0, behavior: "instant" }); };
  const done = () => root.removeAttribute("data-view-switch");
  const doc = document as TransitionDocument;
  root.setAttribute("data-view-switch", "");
  if (!doc.startViewTransition || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    apply();
    window.setTimeout(done, 50);
    return;
  }
  doc.startViewTransition(apply).finished.then(done, done);
}
