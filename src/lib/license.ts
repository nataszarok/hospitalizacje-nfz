import { DASHBOARD_HREFS } from "./dashboardNavigation";
import { SITE_NAME } from "./site";

/** Licencja danych i opracowań portalu w jednym miejscu: stopka i sekcja „Licencja” na `/o-danych`. */
export const CONTENT_LICENSE = {
  name: "CC BY 4.0",
  fullName: "Creative Commons Uznanie autorstwa 4.0 Międzynarodowe",
  href: "https://creativecommons.org/licenses/by/4.0/deed.pl",
} as const;

export const LICENSE_ANCHOR = "licencja";
export const LICENSE_PATH = `${DASHBOARD_HREFS.methodology}#${LICENSE_ANCHOR}`;

/** Gotowy podpis do skopiowania przez osobę, która korzysta z danych. */
export const LICENSE_ATTRIBUTION = `Źródło: ${SITE_NAME}, na podstawie danych NFZ, licencja ${CONTENT_LICENSE.name}`;

export type LicenseException = { title: string; text: string; link?: { label: string; href: string } };

/**
 * Wyjątki od `CONTENT_LICENSE`. Nowe źródło z własnymi warunkami dopisz tutaj.
 * Dane z OpenStreetMap (np. czasy dojazdu z OSRM) wymagają ODbL także dla bazy pochodnej: pilnuje tego test `license.test.ts`.
 */
export const LICENSE_EXCEPTIONS: readonly LicenseException[] = [
  {
    title: "Dane źródłowe",
    text: "Dane NFZ, GUS i rejestrów publicznych mają warunki swoich wydawców. Zbiór NFZ o hospitalizacjach JGP jest w serwisie dane.gov.pl na licencji CC0 1.0.",
  },
  {
    title: "Granice województw na mapach",
    text: "Licencja MIT, granice z rejestru PRG (GUGiK). Źródło:",
    link: { label: "ppatrzyk/polska-geojson", href: "https://github.com/ppatrzyk/polska-geojson" },
  },
  {
    title: "Czasy i odległości dojazdu (mapa oddziałów)",
    text: "Policzone na mapie © OpenStreetMap contributors. Pliki z czasami dojazdu, odległościami i konturem kraju to baza pochodna: udostępniamy je na licencji ODbL 1.0, a nie CC BY 4.0. Warunki:",
    link: { label: "openstreetmap.org/copyright", href: "https://www.openstreetmap.org/copyright" },
  },
  {
    title: "Położenie i ludność miast",
    text: "Dane z Wikidata na licencji CC0 1.0.",
  },
  {
    title: "Filmy, zdjęcia i znak portalu",
    text: "Nie są objęte tą licencją. Możesz do nich linkować.",
  },
  {
    title: "Cytaty i dokumenty innych autorów",
    text: "Prawa mają ich autorzy. Źródło podajemy przy cytacie albo w przypisie.",
  },
  {
    title: "Kod źródłowy",
    text: "Licencja dotyczy danych i treści, nie kodu portalu.",
  },
];
