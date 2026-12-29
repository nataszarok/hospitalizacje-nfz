import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bedWord } from "@/lib/jgpDescription";

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? (entry.name === "__tests__" ? [] : sources(join(dir, entry.name))) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);

describe("liczba łóżek", () => {
  it("odmiana: 1 łóżko, 2–4 łóżka (bez 12–14), pozostałe łóżek", () => {
    expect([1, 2, 4, 5, 12, 14, 21, 22, 73, 101, 112].map(bedWord)).toEqual(["łóżko", "łóżka", "łóżka", "łóżek", "łóżek", "łóżek", "łóżek", "łóżka", "łóżka", "łóżek", "łóżek"]);
  });
  it("żaden tekst nie ma stałej formy po liczbie („{n} łóżek”)", () => {
    const fixed = sources("src").filter((file) => /\}\s?(<\/\w+>)?\s?łóż(ek|ka|ko)/.test(readFileSync(file, "utf8")));
    expect(fixed).toEqual([]);
  });
});
