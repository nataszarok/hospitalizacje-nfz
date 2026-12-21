import type { MetadataRoute } from "next";
import { robotsRules } from "@/lib/sitemap";

// Plik /robots.txt budowany podczas statycznego eksportu.
// Uwaga: „Managed robots.txt” w Cloudflare nadpisuje ten plik — ma być wyłączony.
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return robotsRules();
}
