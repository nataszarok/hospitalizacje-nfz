import { CHART_COLORS, MAP_DOT_COLORS, TRAVEL_COLORS } from "@/lib/chartPalette";
import type { WardDotGroup } from "@/lib/wardMap";

// Kolory mapy oddziałów wspólne dla mapy (Leaflet) i legendy.

/** Kropka placówki jak na innych mapach: z oddziałem — główna, oddział dla dorosłych w wariancie dla dzieci — pośrednia, bez oddziału — jasna. */
export const DOT_FILL: Record<WardDotGroup, string> = { on: MAP_DOT_COLORS.main, mid: MAP_DOT_COLORS.mid, out: MAP_DOT_COLORS.soft };
/** Placówka zamknięta w symulacji: kolor sygnału (DESIGN.md 1.3 — to, o co pyta czytelnik), biała obwódka. */
export const CLOSED_FILL = CHART_COLORS.signal;
/**
 * Zasięg z suwaka na rozkładzie dojazdu: dwa skrajne stopnie skali dojazdu (`--color-travel-1` i `-5`, DESIGN.md 2.2):
 * do progu — jasny („blisko”), dalej — ciemny („daleko”). To samo znaczenie co na skali; kropki placówek zostają w błękicie.
 */
export const REACH_IN = TRAVEL_COLORS[0];
export const REACH_OUT = TRAVEL_COLORS[4];
