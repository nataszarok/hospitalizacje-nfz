import { CHART_COLORS, TRAVEL_COLORS } from "@/lib/chartPalette";
import type { WardDotGroup } from "@/lib/wardMap";

// Kolory mapy oddziałów wspólne dla mapy (Leaflet) i legendy.

/** Kolor wypełnienia kropki: oddział — błękit danych, oddział dla dorosłych w wariancie dla dzieci — błękit fartucha, bez oddziału — biel z obwódką. */
export const DOT_FILL: Record<WardDotGroup, string> = { on: CHART_COLORS.data, mid: CHART_COLORS.dataSoft, out: CHART_COLORS.background };
/** Placówka zamknięta w symulacji: kolor sygnału (DESIGN.md 1.3 — to, o co pyta czytelnik), biała obwódka. */
export const CLOSED_FILL = CHART_COLORS.signal;
/**
 * Zasięg z suwaka na rozkładzie dojazdu: dwa skrajne stopnie skali dojazdu (`--color-travel-1` i `-5`, DESIGN.md 2.2):
 * do progu — jasny („blisko”), dalej — ciemny („daleko”). To samo znaczenie co na skali; kropki placówek zostają w błękicie.
 */
export const REACH_IN = TRAVEL_COLORS[0];
export const REACH_OUT = TRAVEL_COLORS[4];
