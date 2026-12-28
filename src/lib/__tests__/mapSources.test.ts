import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { placeCityDots } from "@/lib/regions";

const SRC = join(process.cwd(), "src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__"))
  .map((file) => ({ file: relative(SRC, join(SRC, file)), text: readFileSync(join(SRC, file), "utf8") }));
/** Pliki, w których wzorzec występuje w kodzie (bez komentarzy). */
const using = (pattern: RegExp) => files
  .filter(({ text }) => pattern.test(text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")))
  .map(({ file }) => file).sort();

// Poprawka miasta albo punktu ma trafić na każdą mapę: jedno źródło danych i jedna funkcja położenia kropek.
describe("wspólne źródło map", () => {
  it("pliki granic i punktów miast czytają tylko wspólne funkcje ładowania", () => {
    const loaders = ["lib/staticData.ts", "lib/staticDataServer.ts"];
    expect(using(/cities-map\.json/)).toEqual(loaders);
    expect(using(/regions-map\.json/)).toEqual(loaders);
  });

  it("kropki w miastach układa tylko placeCityDots", () => {
    expect(using(/\b(packCircles|separateDots)\(/)).toEqual(["lib/regions.ts"]);
    expect(using(/\.cities\.map\(\(\w+\) => \[\w+\[0\]/)).toEqual([]);
  });

  it("placeCityDots: największa kropka w punkcie miasta, przy równej wartości kolejność z `order`, miasto bez punktu w `missing`", () => {
    const items = [{ id: 2, city: "A", value: 5 }, { id: 1, city: "A", value: 5 }, { id: 3, city: "A", value: 9 }, { id: 4, city: "B", value: 1 }];
    const { dots, missing } = placeCityDots(items, [["A", "07", 100, 200]], (value) => value, (a, b) => a.id - b.id);
    expect(missing).toBe(1);
    expect(dots.map((dot) => dot.item.id)).toEqual([3, 1, 2]);
    expect(dots[0]).toMatchObject({ x: 100, y: 200, r: 9 });
  });
});
