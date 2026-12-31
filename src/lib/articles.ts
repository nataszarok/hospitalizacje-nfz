import { ARTICLES_PATH } from "@/lib/dashboardNavigation";

/** Artykuł portalu: adres, tytuł i krótki opis do listy `/artykuly` i metadanych. */
export interface Article {
  slug: string;
  title: string;
  description: string;
  /** Etykieta nad tytułem, np. „Podstawy”. */
  kicker: string;
  /** Artykuł z filmem: plik, kadr podglądu i wymiary. Podgląd linku pokazuje kadr z przyciskiem odtwarzania i `og:video`. */
  video?: ArticleVideoFile;
}

/** Film w `public/`: plik MP4 i kadr JPG (poster odtwarzacza i tło obrazu podglądu linku; bez napisów filmu, bo podgląd go nie przycina). */
export interface ArticleVideoFile {
  src: string;
  poster: string;
  width: number;
  height: number;
  /** Długość w sekundach (plakietka czasu na obrazie podglądu). */
  durationSeconds: number;
}

// Adres modułu jest jeden dla menu, strony głównej i listy: `ARTICLES_PATH` w `dashboardNavigation.ts`.
export { ARTICLES_PATH };

export const articleHref = (slug: string) => `${ARTICLES_PATH}/${slug}`;

/** Lista artykułów od najnowszego. Nowy artykuł: wpis tutaj + trasa `src/app/artykuly/<slug>/page.tsx` z `articleMetadata(slug)` (podgląd linku). */
export const ARTICLES: readonly Article[] = [
  {
    slug: "karty-dilo-poz",
    title: "Ile kart DiLO wystawia Twoja przychodnia?",
    description: "W 2025 r. lekarze POZ wystawili ok. 158 tys. kart DiLO. W Pomorskiem przypada ok. 10 kart na 1000 pacjentów, w Podlaskiem i Podkarpackiem mniej niż jedna. Sprawdź swoją placówkę.",
    kicker: "Dane",
  },
  {
    slug: "kontrole-nfz-grudzien-2026",
    title: "Nowe kontrole NFZ: grudzień 2026",
    description: "41 kontroli dodanych do rejestru NFZ, 39 z oceną negatywną. Najczęstsze zarzuty: zła grupa JGP w szpitalach PSZ, powtórne pobyty przed 14 dniami i recepty na leki GLP-1 poza wskazaniami.",
    kicker: "Zestawienie",
  },
  {
    slug: "film-koszalin-h52-h53",
    title: "Koszalin: H52 i H53 miesiąc po miesiącu",
    description: "Film o rozliczeniach zabiegów kręgosłupa w Szpitalu Wojewódzkim w Koszalinie. Po pierwszej kontroli NFZ H52 spada ze 109 do 19 hospitalizacji w miesiącu, a H53 rośnie z 9 do 79.",
    kicker: "Film",
    video: { src: "/video/koszalin-h52-h53.mp4", poster: "/video/koszalin-h52-h53.jpg", width: 1920, height: 1080, durationSeconds: 230 },
  },
  {
    slug: "pytania-zabiegi-kregoslup",
    title: "Zabiegi na kręgosłupie: pytania do NFZ",
    description: "Pytania o rozliczenia H52, H53 i H55 i o kontrole NFZ. Kontrole z lat 2024–2025 badały zwykle 2022 r. i objęły co piąty miesiąc rozliczeń skontrolowanych szpitali.",
    kicker: "Pytania",
  },
  {
    slug: "historia-h55",
    title: "H55. Historia jednego kodu",
    description: "Dziewięć lat rozliczeń termolezji kręgosłupa i 25 kontroli NFZ. Kontrolerzy sprawdzili co piąty miesiąc, w którym skontrolowane szpitale rozliczały H55.",
    kicker: "Analiza",
  },
  {
    slug: "czym-sa-jgp",
    title: "Czym są grupy JGP?",
    description: "Wprowadzenie od zera na przykładzie czterech pacjentów z kamicą żółciową: od wypisu ze szpitala przez kody i grupę JGP do kwoty, którą płaci NFZ.",
    kicker: "Podstawy",
  },
];

export function findArticle(slug: string): Article {
  const article = ARTICLES.find((item) => item.slug === slug);
  if (!article) throw new Error(`Brak artykułu: ${slug}`);
  return article;
}
