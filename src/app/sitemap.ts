import type { MetadataRoute } from "next";
import { ARTICLES } from "@/lib/articles";
import { HOSPITAL_PAGE_KEYS } from "@/lib/hospitalPages";
import { buildSitemap } from "@/lib/sitemap";
import { readJgpPagesIndexFromDisk } from "@/lib/staticDataServer";

// Mapa witryny budowana raz, podczas statycznego eksportu (plik /sitemap.xml).
export const dynamic = "force-static";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { groups } = await readJgpPagesIndexFromDisk();
  return buildSitemap({ jgpCodes: groups, hospitalKeys: HOSPITAL_PAGE_KEYS, articleSlugs: ARTICLES.map((article) => article.slug) });
}
