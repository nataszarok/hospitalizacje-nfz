import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { ControlUpdateFile } from "@/lib/controlUpdate";

// Odczyt podczas budowania (statyczny eksport); tylko dla komponentów serwerowych.
// Plik: `scripts/articles/build_control_update.py`.
export async function readControlUpdateFileFromDisk(name: string): Promise<ControlUpdateFile> {
  const file = join(process.cwd(), "build-data", "articles", `${name}.json.gz`);
  return JSON.parse(gunzipSync(await readFile(file)).toString("utf8")) as ControlUpdateFile;
}
