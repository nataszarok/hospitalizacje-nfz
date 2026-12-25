// Nazwa portalu w jednym miejscu: nagłówek, stopka i tytuły stron.
export const SITE_NAME = "funduszdanych.pl";
/** Adres produkcyjny (Cloudflare Pages): baza adresów w metadanych (`metadataBase`), np. obrazów podglądu linku. */
export const SITE_URL = "https://funduszdanych.pl";

/** Profile projektu poza portalem: stopka (X, YouTube, GitHub, Suppi) i pozycja menu „Wesprzyj” (profil Suppi). */
export const SITE_SOCIAL = {
  x: { label: "X @nicobogu", href: "https://x.com/nicobogu" },
  github: { label: "Kod źródłowy (GitHub)", href: "https://github.com/nataszarok/hospitalizacje-nfz" },
  youtube: { label: "YouTube @funduszdanych", href: "https://www.youtube.com/@funduszdanych" },
  suppi: { label: "Wesprzyj na Suppi", href: "https://suppi.pl/funduszdanych" },
} as const;
