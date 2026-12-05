import { CHART_COLORS, REGION_PICK_COLORS } from "@/lib/chartPalette";
import type { WardDotGroup } from "@/lib/wardMap";

// Kolory mapy oddziałów wspólne dla mapy (Leaflet) i legendy.

/** Kolor wypełnienia kropki: oddział — błękit danych, oddział dla dorosłych w wariancie dla dzieci — błękit fartucha, bez oddziału — biel z obwódką. */
export const DOT_FILL: Record<WardDotGroup, string> = { on: CHART_COLORS.data, mid: CHART_COLORS.dataSoft, out: CHART_COLORS.background };
/** „Kto dokąd”: kolory porównań (bez czerwieni i pomarańczu) i neutralny; bez błękitu kropek. */
export const CATCHMENT_PALETTE = [...REGION_PICK_COLORS, CHART_COLORS.dataNeutralStrong];
