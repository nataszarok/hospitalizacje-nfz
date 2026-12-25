import base from "@/components/jgp/JgpPage.module.css";

/**
 * Części słupków 100% wspólne dla kart (karta grupy JGP, karta szpitala): ta sama kolejność, nazwy i kolory (DESIGN.md 2.2).
 * Tryb przyjęcia: nagłe — tryb 2 i 3, planowe — tryb 6, pozostałe — inne tryby.
 */
export const ADMISSION_PARTS = [
  { key: "urgent", label: "nagłe", className: base.segmentUrgent },
  { key: "planned", label: "planowe", className: base.segmentPlanned },
  { key: "other", label: "pozostałe", className: base.segmentOther },
] as const;

/** Rodzaj grupy JGP: zabiegowa (w katalogu NFZ nazwa z „*”) albo zachowawcza. Kolory jak w strukturze szpitala. */
export const KIND_PARTS = [
  { key: "procedural", label: "zabiegowe", className: base.segmentProcedural },
  { key: "conservative", label: "zachowawcze", className: base.segmentConservative, dark: true },
] as const;
