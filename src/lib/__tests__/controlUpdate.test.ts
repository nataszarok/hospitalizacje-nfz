import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CONTROL_GROUPS, CONTROL_TEXTS, CONTROL_UPDATE_FILE } from "@/components/articles/controlUpdateText";
import { buildControlUpdate, controlAnchor, controlDays, controlsText, decodeControls, formatDay, formatStudyPeriod, jgpTotals, PRESCRIBER_NAME, type ControlUpdateFile } from "@/lib/controlUpdate";

const COLUMNS = ["id", "name", "city", "regon", "unit", "start", "end", "grade", "topic", "findings", "amount", "historyCount", "historyAmount", "historyLast", "studyFrom", "studyTo", "jgp", "providers"];
const row = (id: string, amount: number, name: string | null = "Szpital") =>
  [id, name, name ? "Koszalin" : null, name ? "123456789" : null, "Terenowy Wydział Kontroli X", "2026-01-10", "2026-03-11", "negatywna", "Temat", ["Nieprawidłowość"], amount, 0, 0, null, "2023-01-01", "2023-12-31", null, []];

const fixture = (rows: unknown[][]): ControlUpdateFile => ({
  editions: { before: 10, after: 10 + rows.length, amountAfter: 1_000_000 },
  controls: { columns: COLUMNS, rows },
  groups: { columns: ["count", "amount", "negative"], rows: { a: [3, 900, 2] } },
});
const groups = [{ id: "a", name: "Grupa A", description: "" }, { id: "b", name: "Grupa B", description: "" }];
const text = (group: string) => ({ group, name: "Nazwa", reason: "Powód", summary: "Opis" });

describe("pomocnicze", () => {
  it("kotwica z numeru postępowania", () => {
    expect(controlAnchor("DK.TWK-VIII.4820.010.2025.S")).toBe("dk-twk-viii-4820-010-2025-s");
  });
  it("dni kontroli i data po polsku", () => {
    expect(controlDays("2026-01-10", "2026-03-11")).toBe(60);
    expect(formatDay("2026-06-05")).toBe("5.06.2026");
  });
  it("odmiana „kontrola”", () => {
    expect([1, 3, 5, 12, 22, 41].map(controlsText)).toEqual(["1 kontrola", "3 kontrole", "5 kontroli", "12 kontroli", "22 kontrole", "41 kontroli"]);
  });
  it("okres objęty kontrolą: rok, lata, miesiące, dni, brak dat", () => {
    expect(formatStudyPeriod("2023-01-01", "2023-12-31")).toBe("2023 r.");
    expect(formatStudyPeriod("2023-01-01", "2024-12-31")).toBe("2023–2024");
    expect(formatStudyPeriod("2022-04-01", "2023-12-31")).toBe("4.2022 – 12.2023");
    expect(formatStudyPeriod("2024-02-01", "2024-02-29")).toBe("2.2024 – 2.2024");
    expect(formatStudyPeriod("2022-10-01", "2023-03-15")).toBe("1.10.2022 – 15.03.2023");
    expect(formatStudyPeriod(null, null)).toBeNull();
  });
  it("suma rozliczeń JGP kontroli", () => {
    expect(jgpTotals({ provider: "12|1", estimated: false, groups: [
      { code: "N22", valuePln: 100, hospitalizations: 2, years: [["2023", 100]] },
      { code: "N24", valuePln: 50, hospitalizations: 5, years: [["2023", 50]] },
    ] })).toEqual({ valuePln: 150, hospitalizations: 7 });
  });
  it("dekoduje krotki według kolumn, nie według kolejności", () => {
    const file = fixture([row("K1", 5)]);
    file.controls.columns = [...COLUMNS].reverse();
    file.controls.rows = file.controls.rows.map((r) => [...r].reverse());
    expect(decodeControls(file)[0]).toMatchObject({ id: "K1", amount: 5, city: "Koszalin" });
  });
});

describe("buildControlUpdate", () => {
  it("sortuje od najwyższej kwoty, liczy sumy i grupy (pusta grupa znika)", () => {
    const data = buildControlUpdate(fixture([row("K1", 100), row("K2", 300), row("K3", 50)]), groups, { K1: text("a"), K2: text("a"), K3: text("b") });
    expect(data.controls.map((control) => control.id)).toEqual(["K2", "K1", "K3"]);
    expect(data.amount).toBe(450);
    expect(data.groups.map((group) => [group.id, group.amount, group.controls.length])).toEqual([["a", 400, 2], ["b", 50, 1]]);
    expect(data.groups[0].history).toEqual({ count: 3, amount: 900, negative: 2 });
    expect(data.groups[1].history.count).toBe(0);
  });

  it("hospitalLink: false usuwa świadczeniodawców (nazwa bez linku do karty)", () => {
    const withProvider = row("K1", 1); withProvider[withProvider.length - 1] = ["09|5272523080"];
    expect(buildControlUpdate(fixture([withProvider]), groups, { K1: text("a") }).controls[0].providers).toEqual(["09|5272523080"]);
    expect(buildControlUpdate(fixture([withProvider]), groups, { K1: { ...text("a"), hospitalLink: false } }).controls[0].providers).toEqual([]);
  });

  it("osoba uprawniona bez nazwiska", () => {
    const data = buildControlUpdate(fixture([row("K1", 1, null)]), groups, { K1: text("a") });
    expect(data.controls[0].fullName).toBe(PRESCRIBER_NAME);
  });

  it("błąd, gdy kontrola nie ma tekstu albo tekst nie ma kontroli", () => {
    expect(() => buildControlUpdate(fixture([row("K1", 1)]), groups, {})).toThrow(/bez opisu K1/);
    expect(() => buildControlUpdate(fixture([row("K1", 1)]), groups, { K1: text("a"), K9: text("a") })).toThrow(/opis bez kontroli K9/);
    expect(() => buildControlUpdate(fixture([row("K1", 1)]), groups, { K1: text("x") })).toThrow(/Nieznana grupa x/);
  });
});

describe("plik artykułu z build-data", () => {
  const file = JSON.parse(gunzipSync(readFileSync(join(process.cwd(), "build-data", "articles", `${CONTROL_UPDATE_FILE}.json.gz`))).toString("utf8")) as ControlUpdateFile;

  it("każda kontrola ma tekst redakcyjny w istniejącej grupie", () => {
    const data = buildControlUpdate(file, CONTROL_GROUPS, CONTROL_TEXTS);
    expect(data.controls.length).toBe(Object.keys(CONTROL_TEXTS).length);
    expect(data.controls.length).toBe(file.editions.after - file.editions.before);
  });

  it("okres badany: początek przed końcem (kontrole bez dat w opisie mają oba pola puste)", () => {
    for (const control of decodeControls(file)) {
      expect(control.studyFrom === null).toBe(control.studyTo === null);
      if (control.studyFrom && control.studyTo) expect(control.studyFrom <= control.studyTo).toBe(true);
    }
  });

  it("rozliczenia JGP zgadzają się z plikami grup, które pokazuje karta grupy (link w artykule)", () => {
    const withJgp = decodeControls(file).filter((control) => control.jgp);
    expect(withJgp.length).toBeGreaterThan(0);
    for (const control of withJgp) {
      for (const group of control.jgp!.groups) {
        const jgpFile = JSON.parse(gunzipSync(readFileSync(join(process.cwd(), "build-data", "jgp", `${group.code}.json.gz`))).toString("utf8")) as
          { valuePln: { providers: Record<string, [string, number][]> } };
        for (const [year, value] of group.years) {
          const card = new Map(jgpFile.valuePln.providers[year]).get(control.jgp!.provider);
          expect(card === undefined ? undefined : Math.round(card)).toBe(value);
          expect(year >= control.studyFrom!.slice(0, 4) && year <= control.studyTo!.slice(0, 4)).toBe(true);
        }
        // Pełne lata: kwota za okres = suma kwot lat z karty; część roku: nie więcej niż ta suma.
        const years = group.years.reduce((total, [, value]) => total + value, 0);
        if (control.jgp!.estimated) expect(group.valuePln).toBeLessThanOrEqual(years);
        else expect(group.valuePln).toBe(years);
      }
    }
  });

  it("kontrola bez REGON (osoba uprawniona) nie ma nazwy ani adresu w pliku", () => {
    for (const control of decodeControls(file)) {
      if (control.regon === null) expect([control.name, control.city]).toEqual([null, null]);
    }
  });
});

describe("controlHospitalHref", () => {
  it("karta pierwszego świadczeniodawcy o tym REGON, który ma kartę; bez karty brak linku", async () => {
    const { controlHospitalHref } = await import("@/components/articles/ControlUpdateArticle");
    expect(controlHospitalHref(["99|0000000000", "12|6331045778"])).toBe("/szpitale/6331045778-12");
    expect(controlHospitalHref(["99|0000000000"])).toBeNull();
    expect(controlHospitalHref([])).toBeNull();
  });
});
