import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(process.cwd(), "src/components", file), "utf8");

describe("wygląd map z placówkami", () => {
  it("tło mapy oddziałów nie znika przy przybliżaniu, a leaflet.css nie nadpisuje koloru mapy", () => {
    const css = read("wardMap/WardMap.module.css");
    expect(/\.mapWrap \.map \{[^}]*background: var\(--color-background\)/.test(css)).toBe(true);
    const code = read("wardMap/WardLeafletMap.tsx") + read("wardMap/wardGridCanvas.ts");
    expect(code).toContain("leaflet-zoom-animated");
    expect(code).not.toMatch(/style\.opacity/);
  });
  it("kropka placówki ma wspólny kolor na każdej mapie, bez przezroczystości", () => {
    expect(read("wardMap/wardMapColors.ts")).toContain("on: MAP_DOT_COLORS.main");
    expect(read("hospitals/HospitalCatalogMap.tsx")).toContain("MAP_DOT_COLORS.main");
    expect(read("portal/HomeCharts.module.css")).toMatch(/\.hospitalDotPsz \{ fill: var\(--color-map-dot\); \}/);
    expect(/\.mapDot \{[^}]*opacity/.test(read("hospitals/HospitalCatalog.module.css"))).toBe(false);
  });
});
