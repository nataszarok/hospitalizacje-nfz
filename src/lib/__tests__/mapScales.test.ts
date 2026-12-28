import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dotColor, scaleColor } from "@/lib/jgpCard";

// DESIGN.md 2.5: obszary na mapie — ciemniej = więcej w obu motywach; kropki — więcej = większy kontrast z lądem.
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
const split = css.indexOf(':root[data-mantine-color-scheme="dark"]');
const THEMES = { "dzień": css.slice(0, split), "noc": css.slice(split) };
const value = (block: string, token: string) => new RegExp(`${token}:#([0-9A-Fa-f]{6})`).exec(block)![1];
const luminance = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
  const c = parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255;
  return sum + weight * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
}, 0);
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

it("mapa placówek używa skali kropek, mapa województw skali obszarów", () => {
  expect(dotColor(1)).toContain("var(--color-dot-high) 100%");
  expect(scaleColor(1)).toContain("var(--color-scale-high) 100%");
  expect(dotColor(5)).toBe(dotColor(1));
});

describe.each(Object.entries(THEMES))("skale map: %s", (_, block) => {
  // Od „mało, dobrze” do „dużo, źle”.
  it("województwa: coraz ciemniej", () => {
    const light = ["low", "mid", "high"].map((end) => luminance(value(block, `--color-scale-${end}`)));
    for (let i = 1; i < light.length; i++) expect(light[i]).toBeLessThan(light[i - 1]);
  });
  it.each([
    ["placówki", ["low", "mid", "high"].map((end) => `--color-dot-${end}`)],
    ["płynność", ["faint", "soft", "mid", "", "strong"].map((step) => `--color-data${step && `-${step}`}`)],
  ])("kropki (%s): coraz większy kontrast z lądem", (_name, tokens) => {
    const land = value(block, "--color-background-muted");
    const steps = tokens.map((token) => contrast(value(block, token), land));
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(steps.at(-1)).toBeGreaterThan(7);
  });
  it("podpisy na obu końcach skali są czytelne", () => {
    expect(contrast(value(block, "--color-scale-low"), value(block, "--color-scale-on-low"))).toBeGreaterThan(4.5);
    expect(contrast(value(block, "--color-scale-high"), value(block, "--color-scale-on-high"))).toBeGreaterThan(4.5);
  });
});

it("podpis na skali mapy bierze kolor ze skali, nie z tekstu ani `--color-on-data` (w nocy odwracają się inaczej)", () => {
  const dir = join(process.cwd(), "src/components");
  const labels = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".module.css"))
    .flatMap((name) => [...readFileSync(join(dir, name), "utf8").matchAll(/\.(mapLabel|mapLabelDark|regionLabel|regionLabelDark)\s*\{\s*fill:\s*([^;]+);/g)]);
  expect(labels.length).toBeGreaterThanOrEqual(6);
  for (const [, , fill] of labels) expect(fill).toMatch(/^var\(--color-scale-on-(low|high)\)$/);
});
