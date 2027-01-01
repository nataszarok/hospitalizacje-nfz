import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Zdjęcie w tle tytułu (telefon): zasłona ma trzymać kontrast tekstu WCAG AA (4,5:1) w najgorszym miejscu zdjęcia —
// czarny piksel w dzień, biały (po `--photo-filter`) w nocy.
const SRC = join(__dirname, "..", "..", "..");
const globals = readFileSync(join(SRC, "app", "globals.css"), "utf8");
const home = readFileSync(join(SRC, "components", "portal", "HomePage.module.css"), "utf8");
const darkStart = globals.indexOf(':root[data-mantine-color-scheme="dark"] {');
const blocks = { light: globals.slice(0, darkStart), dark: globals.slice(darkStart) };
const veils = [...home.matchAll(/--hero-veil-top: ([\d.]+)%; --hero-veil-mid: ([\d.]+)%; --hero-veil-low: ([\d.]+)%/g)].map((m) => m.slice(1).map(Number));

const token = (theme: "light" | "dark", name: string) => {
  const hex = blocks[theme].match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`))![1];
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("zasłona zdjęcia w hero na telefonie", () => {
  it.each([["light", 0, 0], ["dark", 1, 255 * Number(blocks.dark.match(/--photo-filter\s*:\s*brightness\(([\d.]+)\)/)![1])]] as const)(
    "%s: kontrast tekstu co najmniej 4,5:1", (theme, index, pixel) => {
      const veil = veils[index];
      expect(veil).toEqual([...veil].sort((a, b) => a - b));
      const background = token(theme, "--color-background-soft").map((c) => (veil[0] / 100) * c + (1 - veil[0] / 100) * pixel);
      expect(contrast(token(theme, "--color-text"), background)).toBeGreaterThanOrEqual(4.5);
    });
});
