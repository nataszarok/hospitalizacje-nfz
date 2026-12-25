import { CATALOG_DOT_RADIUS, catalogDotRadius } from "@/lib/hospitalCatalog";
import { separateDots } from "@/lib/regions";
import { DETAIL_ZOOM } from "@/lib/wardMap";

/**
 * Promień kropki w pikselach: w widoku kraju ten sam co na mapie katalogu `/szpitale` (`catalogDotRadius`, mapa o szerokości 1000),
 * po przybliżeniu rośnie, najwyżej 1,6 raza. `countryWidth`: szerokość Polski w widoku kraju, `zoomIn`: poziomy przybliżenia ponad ten widok.
 */
export function wardDotRadius(value: number, max: number, countryWidth: number, zoomIn: number): number {
  const radius = catalogDotRadius(value, max) || CATALOG_DOT_RADIUS.min;
  return Math.max(1.5, (radius * countryWidth) / 1000) * Math.min(1.6, 1 + 0.15 * Math.max(0, zoomIn));
}

/**
 * Miejsca kropek (piksele mapy przy danym przybliżeniu): w widoku kraju rozsunięte, żeby się nie zasłaniały (ten sam mechanizm
 * co mapa katalogu, `separateDots`); od `DETAIL_ZOOM` każda stoi dokładnie pod swoim adresem.
 */
export function wardDotLayout<T extends { x: number; y: number; r: number }>(dots: T[], zoom: number): T[] {
  return zoom >= DETAIL_ZOOM ? dots : separateDots(dots);
}
