import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import type { WardQuestionsFile } from "@/lib/wardMap";

// Reguła: scripts/ward_map/full_hospitals.py. Oddział rozpoznajemy po kodzie w RPWDL albo po zwykłej hospitalizacji.
const files = JSON.parse(gunzipSync(readFileSync("public/data/wards/questions.json.gz")).toString("utf8")) as WardQuestionsFile;
const keys = new Set(files.providers.map((provider) => provider[3]));
const row = (question: string, key: string) => files.questions[question].rows.find((r) => files.providers[r[0]][3] === key);

it("mapa oddziałów pomija ośrodki bez oddziału w rejestrze", () => {
  const names = files.providers.map((provider) => provider[0]).join("\n");
  for (const clinic of ["OKULISTYKA S.C", "OPTEGRA", "OFTALMIKA", "CENTRUM MEDYCZNE MEDICOS"]) expect(names).not.toContain(clinic);
});

it("zostają szpitale spoza sieci PSZ, które przyjmują nagłe przypadki albo porody", () => {
  const names = files.providers.map((provider) => provider[0]).join("\n");
  for (const hospital of ["G.V.M. CARINT", "SZPITAL MIEJSKI W MIASTKU", "CENTRUM MEDYCZNE UJASTEK", "MEDEOR", "W LIDZBARKU WARMIŃSKIM", "OKULISTYCZNY W KRAKOWIE"]) expect(names).toContain(hospital);
  expect(keys.size).toBe(files.providers.length);
});

it("prywatny szpital spoza PSZ z oddziałem w rejestrze ma oddział na mapie", () => {
  const wardOf = (question: string, name: string) => files.questions[question].rows.find((r) => files.providers[r[0]][0].includes(name))?.[3] ?? 0;
  expect(wardOf("okulistyka", "JASNE BŁONIA")).toBeGreaterThan(0);
  expect(wardOf("laryngologia", "MAVIT")).toBeGreaterThan(0);
  expect(wardOf("ortopedia", "MAŁOPOLSKI SZPITAL ORTOPEDYCZNO")).toBeGreaterThan(0);
});

it("szpital z samymi zabiegami jednego dnia i bez oddziału w rejestrze liczy się jak szpital bez oddziału", () => {
  const eyes = row("okulistyka", "15|6222256387")!; // Ostrów Wielkopolski
  expect([eyes[1], eyes[3]]).toEqual([0, 0]);
  expect(eyes[2]).toBeGreaterThan(0);
});
