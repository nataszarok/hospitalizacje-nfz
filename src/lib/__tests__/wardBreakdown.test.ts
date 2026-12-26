import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { facilityBreakdown, questionOptions, wardRules, type WardQuestion, type WardQuestionsFile, type WardRow } from "@/lib/wardMap";

const base: WardQuestion = { label: "", ward: "ortopedia", wardLabel: "Ortopedia", rel: "na", profile: [], rows: [], codes: ["4580", "4581"], tJ: ["H14"] };
const siemiatycze: WardRow = [0, 370, 430, 401, [["4500", 422], ["4580", 370]], 0];

describe("dymek placówki: podział liczby", () => {
  it("szpital z oddziałem: typowe są częścią liczby, świadczenia z innych oddziałów są poza nią", () => {
    expect(facilityBreakdown(base, siemiatycze, "na")).toEqual({
      kind: "ward", plannedOnly: false, value: 401, typical: 370, split: { kind: "elsewhere", total: 430, rows: [["4500", 422], [null, 8]] },
    });
  });

  it("szpital bez oddziału: oddziały sumują się do liczby kropki", () => {
    const info = facilityBreakdown(base, [0, 0, 50, 0, [["4500", 30], ["4000", 12], ["4260", 5]], 0], "all");
    expect(info).toMatchObject({ kind: "typical", value: 50, plannedOnly: false });
    expect(info.split!.rows.reduce((sum, [, count]) => sum + count, 0)).toBe(50);
  });

  it("kod oddziału w umowie bez oddziału w rejestrze (np. okulistyka jednego dnia we Włodawie): oznaczone jako tylko planowe", () => {
    expect(facilityBreakdown(base, [0, 0, 247, 0, [["4580", 247]], 0], "all")).toMatchObject({ kind: "typical", value: 247, plannedOnly: true });
  });

  it("pytanie o świadczenia: „Na oddziale” — reszta osobno, „Wszystkie” — suma oddziałów", () => {
    const question = { ...base, tJ: undefined, jLabel: "Zabiegi" };
    expect(facilityBreakdown(question, siemiatycze, "na")).toMatchObject({ value: 370, split: { kind: "elsewhere", total: 430 } });
    expect(facilityBreakdown(question, siemiatycze, "all")).toMatchObject({ value: 800, split: { kind: "parts", total: 800 } });
  });
});

describe("zakres neurochirurgii i reguły w danych mapy", () => {
  const { questions } = JSON.parse(gunzipSync(readFileSync("public/data/wards/questions.json.gz")).toString("utf8")) as WardQuestionsFile;

  it("neurochirurgia: wszystkie, kręgosłup, mózg; grupy zakresów są rozłączne", () => {
    expect(questionOptions(questions, "neurochirurgia").map((option) => option.label)).toEqual(["Wszystkie (cały oddział)", "Zabiegi na kręgosłupie", "Zabiegi na mózgu"]);
    const spine = questions.neurochirurgia_kregoslup.jgp!; const brain = questions.neurochirurgia_mozg.jgp!;
    expect(spine).toContain("H52"); expect(spine).toContain("H55"); expect(brain).toContain("A11");
    expect(spine.filter((code) => brain.includes(code))).toEqual([]);
  });

  it("w każdej placówce części dymku zgadzają się z liczbą", () => {
    for (const question of Object.values(questions)) for (const row of question.rows) for (const rel of ["na", "all"] as const) {
      const { value, typical, split } = facilityBreakdown(question, row, rel);
      if (typical !== null) expect(typical).toBeLessThanOrEqual(value);
      if (split) expect(split.rows.reduce((sum, [, count]) => sum + count, 0)).toBe(split.kind === "parts" ? value : row[2]);
    }
  });

  it("reguły na stronie „O danych”: każdy oddział ma kody i placówki", () => {
    const rules = wardRules(questions);
    expect(rules).toHaveLength(13);
    for (const rule of rules) { expect(rule.codes.length).toBeGreaterThan(0); expect(rule.withWard).toBeGreaterThan(0); }
    const endo = rules.find((rule) => rule.ward === "ortopedia")!.scopes;
    expect(endo).toMatchObject([{ label: "Endoprotezy nielimitowane", contracts: expect.arrayContaining(["03.4580.991.02", "03.4580.231.02"]) }]);
    expect(rules.find((rule) => rule.ward === "neurochirurgia")!.scopes).toHaveLength(2);
  });
});
