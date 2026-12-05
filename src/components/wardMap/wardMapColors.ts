import { CHART_COLORS, REGION_PICK_COLORS } from "@/lib/chartPalette";
import type { WardDotGroup } from "@/lib/wardMap";

// Kolory mapy oddziałów wspólne dla mapy (Leaflet) i legendy.

/** Kolor wypełnienia kropki: oddział — błękit danych, oddział dla dorosłych w wariancie dla dzieci — błękit fartucha, bez oddziału — biel z obwódką. */
export const DOT_FILL: Record<WardDotGroup, string> = { on: CHART_COLORS.data, mid: CHART_COLORS.dataSoft, out: CHART_COLORS.background };
/** „Kto dokąd”: kolory porównań (bez czerwieni i pomarańczu) i neutralny; bez błękitu kropek. */
export const CATCHMENT_PALETTE = [...REGION_PICK_COLORS, CHART_COLORS.dataNeutralStrong];
/** Zasięg z suwaka na rozkładzie dojazdu: do progu — zieleń porównań (kropki placówek są błękitne), dalej — jasna szarość. */
export const REACH_IN = REGION_PICK_COLORS[1];
export const REACH_OUT = CHART_COLORS.dataNeutralFaint;
