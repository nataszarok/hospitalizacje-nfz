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
    id: "wasko",
    title: "TVN24, „Coraz większe opóźnienia w onkologii”, 12 marca 2026 r. (posiedzenie w Sejmie)",
    note: "wypowiedź dyrektora NIZP PZH – PIB o udziale kart z POZ i ze szpitali w województwach",
    href: "https://tvn24.pl/zdrowie/coraz-wieksze-opoznienia-w-onkologii-skala-problemu-jest-znacznie-wieksza-st8944826",
  },
] as const satisfies readonly ArticleSource[];

export type DiloSourceId = (typeof DILO_SOURCES)[number]["id"];

/** Karty DiLO wydane w 2025 r. według miejsca (źródło „mz”). */
export const DILO_CARDS_BY_PLACE = { year: 2025, total: 440_067, poz: 157_842, specialist: 202_376, hospital: 79_849 } as const;
