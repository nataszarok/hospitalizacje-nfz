import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { ARTICLES } from "@/lib/articles";
import { buildSitemap, robotsRules, SITEMAP_STATIC_PATHS } from "@/lib/sitemap";

const APP_DIR = join(__dirname, "..", "..", "app");

/** Ścieżki stron `page.tsx` bez segmentów dynamicznych, np. „/szpitale/eksplorator”. */
function staticPagePaths(dir = APP_DIR): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name.startsWith("[") || name === "__tests__" ? [] : staticPagePaths(full);
    if (name !== "page.tsx") return [];
    const route = relative(APP_DIR, dir).split(sep).filter(Boolean).join("/");
    return [`/${route}`];
  });
}

describe("buildSitemap", () => {
  it("daje pełne adresy stron modułów, artykułów, kart JGP i kart szpitali", () => {
    const urls = buildSitemap({ jgpCodes: ["E53G"], hospitalKeys: ["16|6691044410"], articleSlugs: ["czym-sa-jgp"] }).map((entry) => entry.url);
    expect(urls).toContain("https://funduszdanych.pl");
    expect(urls).toContain("https://funduszdanych.pl/szpitale/eksplorator");
    expect(urls).toContain("https://funduszdanych.pl/artykuly/czym-sa-jgp");
    expect(urls).toContain("https://funduszdanych.pl/jgp/E53G");
    expect(urls).toContain("https://funduszdanych.pl/szpitale/6691044410-16");
    expect(urls).toHaveLength(SITEMAP_STATIC_PATHS.length + 3);
  });

  it("nie zawiera adresów z parametrami ani powtórzeń", () => {
    const urls = buildSitemap({ jgpCodes: ["A01", "A01"], hospitalKeys: [], articleSlugs: [] }).map((entry) => entry.url);
    expect(urls.some((url) => url.includes("?"))).toBe(false);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("obejmuje każdą stronę bez segmentu dynamicznego i każdy artykuł", () => {
    const urls = new Set(buildSitemap({ jgpCodes: [], hospitalKeys: [], articleSlugs: ARTICLES.map((article) => article.slug) })
      .map((entry) => entry.url.replace("https://funduszdanych.pl", "") || "/"));
    for (const path of staticPagePaths()) expect(urls, path).toContain(path);
  });
});

describe("robotsRules", () => {
  it("dopuszcza cały portal i wskazuje mapę witryny", () => {
    expect(robotsRules()).toEqual({ rules: [{ userAgent: "*", allow: "/" }], sitemap: "https://funduszdanych.pl/sitemap.xml" });
  });
});
