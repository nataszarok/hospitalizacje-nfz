import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// DESIGN.md 2.5: skale map nie odwracają się w nocy — ciemniej = więcej, dalej, gorzej w obu motywach.
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
const split = css.indexOf(':root[data-mantine-color-scheme="dark"]');
const THEMES = { "dzień": css.slice(0, split), "noc": css.slice(split) };
const value = (block: string, token: string) => new RegExp(`${token}:#([0-9A-Fa-f]{6})`).exec(block)![1];
const luminance = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
  const c = parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255;
  return sum + weight * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
}, 0);
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe.each(Object.entries(THEMES))("skale map: %s", (_, block) => {
  // Od „mało, blisko, dobrze” do „dużo, daleko, źle”.
  it.each([
    ["województwa i kropki", ["--color-scale-low", "--color-scale-mid", "--color-scale-high"]],
    ["dojazd", [1, 2, 3, 4, 5].map((k) => `--color-travel-${k}`)],
    ["płynność", [5, 4, 3, 2, 1].map((k) => `--color-severity-${k}`)],
    ["zmiana dojazdu", ["--color-change-1", "--color-change-2"]],
  ])("%s: coraz ciemniej", (_name, tokens) => {
    const light = tokens.map((token) => luminance(value(block, token)));
    for (let i = 1; i < light.length; i++) expect(light[i]).toBeLessThan(light[i - 1]);
  });
  it("podpisy na obu końcach skali są czytelne", () => {
    expect(contrast(value(block, "--color-scale-low"), value(block, "--color-scale-on-low"))).toBeGreaterThan(4.5);
    expect(contrast(value(block, "--color-scale-high"), value(block, "--color-scale-on-high"))).toBeGreaterThan(4.5);
  });
});

it("w nocy główna kropka placówki jest jaśniejsza niż każde tło mapy (wygląda tak samo w katalogu i na mapie oddziałów)", () => {
  const dot = luminance(value(THEMES.noc, "--color-map-dot"));
  for (const token of ["--color-background-muted", ...[1, 2, 3, 4, 5].map((k) => `--color-travel-${k}`)]) expect(luminance(value(THEMES.noc, token))).toBeLessThan(dot);
});

it("w nocy kropki pozostałych grup nie są ciemniejsze niż tło mapy (bez obwódki byłyby niewidoczne)", () => {
  for (const dot of ["--color-map-dot-soft", "--color-data-mid"]) for (const ground of ["--color-background-muted", "--color-travel-1"]) {
    expect(luminance(value(THEMES.noc, dot))).toBeGreaterThan(luminance(value(THEMES.noc, ground)));
  }
});

it("podpis na skali mapy bierze kolor ze skali, nie z tekstu ani `--color-on-data` (w nocy odwracają się inaczej)", () => {
  const dir = join(process.cwd(), "src/components");
  const labels = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".module.css"))
    .flatMap((name) => [...readFileSync(join(dir, name), "utf8").matchAll(/\.(mapLabel|mapLabelDark|regionLabel|regionLabelDark)\s*\{\s*fill:\s*([^;]+);/g)]);
  expect(labels.length).toBeGreaterThanOrEqual(6);
  for (const [, , fill] of labels) expect(fill).toMatch(/^var\(--color-scale-on-(low|high)\)$/);
});
