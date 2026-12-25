/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canvasColor, CHART_COLORS, CHART_COLORS_LIGHT, plotlyReact, plotlyRestyle, resolveChartColors, TRAVEL_COLORS } from "@/lib/chartPalette";

// Tryb nocny (DESIGN.md 2.5): komponenty dostają `var(--color-…)`, Plotly — wartości aktywnego motywu.
afterEach(() => { document.documentElement.removeAttribute("style"); });

describe("resolveChartColors", () => {
  it("bez arkusza CSS podstawia jasne wartości tokenów, także w szablonach dymków", () => {
    const figure = { marker: { color: [CHART_COLORS.data, CHART_COLORS.signal] }, hovertemplate: `<span style="color:${CHART_COLORS.textTertiary}">x</span>` };
    expect(resolveChartColors(figure)).toEqual({
      marker: { color: [CHART_COLORS_LIGHT.data, CHART_COLORS_LIGHT.signal] },
      hovertemplate: `<span style="color:${CHART_COLORS_LIGHT.textTertiary}">x</span>`,
    });
  });

  it("czyta wartość tokenu z aktywnego motywu (zmienna na <html>)", () => {
    document.documentElement.style.setProperty("--color-data", "#7FA6E6");
    expect(resolveChartColors({ line: { color: CHART_COLORS.data } })).toEqual({ line: { color: "#7FA6E6" } });
  });

  it("nie zmienia liczb, tablic typowanych ani napisów bez zmiennych", () => {
    const typed = new Float64Array([1, 2]);
    const result = resolveChartColors({ x: typed, y: [1, null], name: "A01" });
    expect(result.x).toBe(typed);
    expect(result.y).toEqual([1, null]);
    expect(result.name).toBe("A01");
  });
});

describe("plotlyReact / plotlyRestyle", () => {
  it("przekazują Plotly figurę z wartościami kolorów", () => {
    const plotly = { react: vi.fn(), restyle: vi.fn() };
    const element = document.createElement("div");
    plotlyReact(plotly, element, [{ marker: { color: CHART_COLORS.data } }], { paper_bgcolor: CHART_COLORS.background }, { responsive: true });
    expect(plotly.react).toHaveBeenCalledWith(element, [{ marker: { color: CHART_COLORS_LIGHT.data } }], { paper_bgcolor: CHART_COLORS_LIGHT.background }, { responsive: true });
    plotlyRestyle(plotly, element, { "line.color": [CHART_COLORS.signal] }, [2]);
    expect(plotly.restyle).toHaveBeenCalledWith(element, { "line.color": [CHART_COLORS_LIGHT.signal] }, [2]);
  });
});

describe("kolory na płótnie", () => {
  it("`canvasColor` podstawia wartość tokenu, także w skali dojazdu mapy oddziałów", () => {
    expect(canvasColor(CHART_COLORS.background)).toBe("#FFFFFF");
    expect(TRAVEL_COLORS.map(canvasColor).every((color) => /^#[0-9A-F]{6}$/i.test(color))).toBe(true);
  });

  it("mapy oddziałów nie dają płótnu zmiennych CSS (czarna mapa)", () => {
    for (const file of ["WardLeafletMap.tsx", "SimulationChangeMap.tsx"]) {
      const source = readFileSync(join(process.cwd(), "src/components/wardMap", file), "utf8");
      expect(source, file).not.toMatch(/ctx\.(fillStyle|strokeStyle) = (CHART_COLORS|TRAVEL_COLORS|CLOSED_FILL|DOT_FILL)/);
    }
  });
});
