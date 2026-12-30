import { formatCityName } from "@/lib/formatters";
import pagesIndex from "../../build-data/hospitals/index.json";

/**
 * Szpitale z kartą `/szpitale/<NIP>-<OW>`: lista z `scripts/build_hospital_index.py` (sieć szpitali PSZ i próbka
 * świadczeniodawców z małą liczbą danych). Klucz świadczeniodawcy: „OW NFZ|NIP”. NIP z hospitalizacjami w kilku
 * OW NFZ ma kilka kart, dlatego adres ma NIP i OW.
 */
export const HOSPITAL_PAGE_KEYS: readonly string[] = (pagesIndex.pages as [string, string, string][]).map(([key]) => key);
const PAGE_KEYS = new Set(HOSPITAL_PAGE_KEYS);

/**
 * Części szpitala z innego OW NFZ pokazane na jednej karcie (`scripts/karty_polaczone.csv`): klucz części → klucz karty.
 * Część nie ma swojej strony: linki prowadzą do karty szpitala, a dawny adres przekierowuje `public/_redirects`.
 */
export const MERGED_CARD_KEYS: ReadonlyMap<string, string> = new Map(pagesIndex.merged as [string, string][]);

/** Klucze świadczeniodawców karty: klucz karty i jej części. */
export const cardProviderKeys = (key: string): string[] => [key, ...[...MERGED_CARD_KEYS].filter(([, card]) => card === key).map(([part]) => part)];

const CARDS_BY_NIP = new Map<string, number>();
for (const key of HOSPITAL_PAGE_KEYS) CARDS_BY_NIP.set(key.split("|")[1], (CARDS_BY_NIP.get(key.split("|")[1]) ?? 0) + 1);

/**
 * Tytuł karty: nazwa szpitala, a gdy podmiot ma kilka kart — z miastem („American Heart of Poland S.A. · Ustroń”). Nazwa
 * z danych NFZ bywa nazwą całej spółki albo szpitala z innego miasta. Miasta z nazwy (też w odmianie) nie powtarzamy.
 */
export function hospitalCardTitle(key: string, name: string, city: string, cards = CARDS_BY_NIP.get(key.split("|")[1]) ?? 0): string {
  const word = city.split(/[\s-]/)[0].toLocaleUpperCase("pl-PL");
  // Bez dwóch ostatnich liter: „Lublin” pasuje do „w Lublinie”, a „Polanica” nie pasuje do „Poland”.
  const stem = word.slice(0, Math.max(3, word.length - 2));
  return cards < 2 || !stem || name.toLocaleUpperCase("pl-PL").includes(stem) ? name : `${name} · ${formatCityName(city)}`;
}

/** Fragment adresu karty: „<NIP>-<OW>”, np. „6691044410-16”. */
export const hospitalSlug = (key: string) => {
  const [owNfz, nip] = key.split("|");
  return `${nip}-${owNfz}`;
};

/** Adres karty szpitala albo `null`, gdy szpital nie ma karty (wtedy bez linku). */
export function hospitalCardHref(owNfz: string, nip: string): string | null {
  const own = `${owNfz}|${nip}`;
  const key = MERGED_CARD_KEYS.get(own) ?? own;
  return PAGE_KEYS.has(key) ? `/szpitale/${hospitalSlug(key)}` : null;
}

/** Klucz „OW|NIP” karty z fragmentu adresu „<NIP>-<OW>” albo `null`. */
export function hospitalPageKey(slug: string): string | null {
  const match = /^(\d{10})-(\d{2})$/.exec(slug);
  const key = match ? `${match[2]}|${match[1]}` : null;
  return key && PAGE_KEYS.has(key) ? key : null;
}
