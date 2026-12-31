import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { DILO_DATA_PATH, type DiloFile } from "@/lib/diloArticle";

/** Odczyt podczas budowania (statyczny eksport); tylko dla komponentów serwerowych. */
export async function readDiloFileFromDisk(): Promise<DiloFile> {
  const file = join(process.cwd(), "public", ...DILO_DATA_PATH.split("/").filter(Boolean));
  return JSON.parse(gunzipSync(await readFile(file)).toString("utf8")) as DiloFile;
}
