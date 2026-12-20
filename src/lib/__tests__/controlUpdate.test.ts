import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CONTROL_GROUPS, CONTROL_TEXTS, CONTROL_UPDATE_FILE } from "@/components/articles/controlUpdateText";
import { buildControlUpdate, controlAnchor, controlDays, controlsText, decodeControls, formatDay, PRESCRIBER_NAME, type ControlUpdateFile } from "@/lib/controlUpdate";

const COLUMNS = ["id", "name", "city", "regon", "unit", "start", "end", "grade", "topic", "findings", "amount", "historyCount", "historyAmount", "historyLast"];
const row = (id: string, amount: number, name: string | null = "Szpital") =>
  [id, name, name ? "Koszalin" : null, name ? "123456789" : null, "Terenowy Wydział Kontroli X", "2026-01-10", "2026-03-11", "negatywna", "Temat", ["Nieprawidłowość"], amount, 0, 0, null];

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

  it("kontrola bez REGON (osoba uprawniona) nie ma nazwy ani adresu w pliku", () => {
    for (const control of decodeControls(file)) {
      if (control.regon === null) expect([control.name, control.city]).toEqual([null, null]);
    }
  });
});

describe("historyAmount", () => {
  it("małe kwoty słowami, większe według formatPln", async () => {
    const { historyAmount } = await import("@/components/articles/ControlUpdateArticle");
    expect([0, 186.67, 166_828.61].map(historyAmount)).toEqual(["brak", "poniżej 1 tys. zł", "167 tys. zł"]);
  });
});
