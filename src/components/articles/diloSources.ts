import type { ArticleSource } from "./jgpIntroSources";

/** Źródła artykułu o kartach DiLO. Kolejność = numer przypisu. Każde sprawdzone przy pisaniu tekstu. */
export const DILO_SOURCES = [
  {
    id: "mz",
    title: "Medycyna Praktyczna, „Coraz więcej kart DiLO”",
    note: "karty wydane w 2025 r.: 440 067 razem, w tym 157 842 w POZ, 202 376 w poradniach specjalistycznych i 79 849 w szpitalach",
    href: "https://ochronazdrowia.mp.pl/aktualnosci/397982,coraz-wiecej-kart-dilo",
  },
  {
    id: "dane",
    title: "Centrala NFZ, zestawienie „Dane_DiLO_2025” (stan na 11 grudnia 2026 r., plik XML)",
    note: "liczba pacjentów na listach aktywnych lekarzy POZ i liczba kart DiLO wystawionych w POZ według świadczeniodawcy",
  },
  {
    id: "nfz",
    title: "NFZ, „Masz podejrzenie nowotworu? Sprawdź czym jest szybka ścieżka onkologiczna i karta DiLO”",
    note: "czym jest karta, kto może ją wystawić, termin pierwszej wizyty (14 dni) i diagnostyki (7 tygodni), kolejna karta przy drugim nowotworze, przejście na e-DiLO",
    href: "https://www.nfz.gov.pl/aktualnosci/aktualnosci-centrali/masz-podejrzenie-nowotworu-sprawdz-czym-jest-szybka-sciezka-onkologiczna-i-karta-dilo,8976.html",
  },
  {
    id: "raport",
    title: "NFZ, interaktywny raport „Diagnostyka i Leczenie Onkologiczne” (Zdrowe Dane), statystyki regionalne za 2025 r., stan na 3 grudnia 2026 r.",
    note: "liczba kart i udział POZ, poradni specjalistycznych i szpitali według województwa, liczba kart na mieszkańca według powiatu",
    href: "https://shiny.nfz.gov.pl/app/dilo_dash",
  },
] as const satisfies readonly ArticleSource[];

export type DiloSourceId = (typeof DILO_SOURCES)[number]["id"];

/** Karty DiLO wydane w 2025 r. według miejsca (źródło „mz”). */
export const DILO_CARDS_BY_PLACE = { year: 2025, total: 440_067, poz: 157_842, specialist: 202_376, hospital: 79_849 } as const;

/** Powiat z największą liczbą kart (POZ, poradnie i szpitale razem) na mieszkańca w 2025 r. (źródło „raport”; `rate`, `country`: na 1000 osób). */
export const DILO_COUNTY_RECORD = { county: "kościerski", cards: 2099, poz: 1392, rate: 29.1, country: 11.8 } as const;
