import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import type { WardQuestionsFile } from "@/lib/wardMap";

// Reguła: scripts/ward_map/full_hospitals.py. Dane mapy mają tylko pełnoprawne szpitale.
const files = JSON.parse(gunzipSync(readFileSync("public/data/wards/questions.json.gz")).toString("utf8")) as WardQuestionsFile;
const keys = new Set(files.providers.map((provider) => provider[3]));
const row = (question: string, key: string) => files.questions[question].rows.find((r) => files.providers[r[0]][3] === key);

it("mapa oddziałów pomija kliniki planowe i ośrodki jednego dnia", () => {
  const names = files.providers.map((provider) => provider[0]).join("\n");
  for (const clinic of ["OKULISTYKA S.C", "OPTEGRA", "OFTALMIKA", "CENTRUM MEDYCZNE MEDICOS"]) expect(names).not.toContain(clinic);
});

it("zostają szpitale spoza sieci PSZ, które przyjmują nagłe przypadki albo porody", () => {
  const names = files.providers.map((provider) => provider[0]).join("\n");
  for (const hospital of ["G.V.M. CARINT", "SZPITAL MIEJSKI W MIASTKU", "CENTRUM MEDYCZNE UJASTEK", "MEDEOR", "W LIDZBARKU WARMIŃSKIM", "OKULISTYCZNY W KRAKOWIE"]) expect(names).toContain(hospital);
  expect(keys.size).toBe(files.providers.length);
});

it("szpital z samymi zabiegami jednego dnia na oddziale liczy się jak szpital bez oddziału", () => {
  const rawa = files.providers.find((provider) => provider[1] === "RAWA MAZOWIECKA")!;
  const urology = row("urologia", rawa[3])!;
  expect([urology[1], urology[3]]).toEqual([0, 0]);
  expect(urology[2]).toBeGreaterThan(0);
});
