import type { MetadataRoute } from "next";
import { articleHref, ARTICLES_PATH } from "@/lib/articles";
import { DASHBOARD_HREFS, HOSPITAL_EXPLORER_PATH } from "@/lib/dashboardNavigation";
import { hospitalSlug } from "@/lib/hospitalPages";
import { SITE_URL } from "@/lib/site";

/**
 * Strony modułów (bez parametrów: adresy z `?…` to widoki tych samych stron, mają canonical bez parametrów).
 * Nowy moduł z własną stroną dopisz tutaj.
 */
export const SITEMAP_STATIC_PATHS: readonly string[] = [
  "/",
  DASHBOARD_HREFS.summary,
  DASHBOARD_HREFS.finance,
  DASHBOARD_HREFS.trend,
  "/jgp",
  DASHBOARD_HREFS.hospitals,
  HOSPITAL_EXPLORER_PATH,
  DASHBOARD_HREFS.wardMap,
  ARTICLES_PATH,
  DASHBOARD_HREFS.methodology,
];

export interface SitemapSources {
  /** Kody grup z kartą `/jgp/[kod]` (`build-data/jgp/index.json`). */
  jgpCodes: readonly string[];
  /** Klucze „OW|NIP” szpitali z kartą (`HOSPITAL_PAGE_KEYS`). */
  hospitalKeys: readonly string[];
  /** Slugi artykułów (`ARTICLES`). */
  articleSlugs: readonly string[];
}

/** Pełny adres strony; strona główna bez końcowego ukośnika, jak `og:url`. */
export const absoluteUrl = (path: string) => (path === "/" ? SITE_URL : `${SITE_URL}${path}`);

/** Wpisy `sitemap.xml`: strony modułów, artykuły, karty grup JGP i karty szpitali. */
export function buildSitemap({ jgpCodes, hospitalKeys, articleSlugs }: SitemapSources): MetadataRoute.Sitemap {
  const paths = [
    ...SITEMAP_STATIC_PATHS,
    ...articleSlugs.map(articleHref),
    ...jgpCodes.map((code) => `/jgp/${encodeURIComponent(code)}`),
    ...hospitalKeys.map((key) => `/szpitale/${hospitalSlug(key)}`),
  ];
  return [...new Set(paths)].map((path) => ({ url: absoluteUrl(path) }));
}

/** Reguły `robots.txt`: cały portal dostępny dla robotów, adres mapy witryny. */
export function robotsRules(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/" }], sitemap: absoluteUrl("/sitemap.xml") };
}
