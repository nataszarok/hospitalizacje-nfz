import { buildSearchIndex } from "@/lib/search";
import { readHospitalizationIndexFromDisk, readStaticDatasetFromDisk, readTrendsFromDisk } from "@/lib/staticDataServer";

// Indeks wyszukiwarki budowany raz, podczas statycznego eksportu (plik /szukaj.json).
export const dynamic = "force-static";

export async function GET() {
  const { latestYear } = await readHospitalizationIndexFromDisk();
  // Trendy: grupy wycofane z katalogu (mają kartę, nie ma ich w najnowszym roku).
  return Response.json(buildSearchIndex(await readStaticDatasetFromDisk(latestYear), await readTrendsFromDisk()));
}
