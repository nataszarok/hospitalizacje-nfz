import { describe, expect, it } from "vitest";
import { changePercent, signedPercent } from "@/components/finance/FinanceCharts";
import { labelLines, treemapRects } from "@/components/finance/FinanceTreemap";

const item = (key: string, value: number, group?: string) => ({ key, label: key, value, color: "", dark: false, group });

describe("FinanceTreemap", () => {
  it("pola jednej grupy stoją razem, największa grupa pierwsza; pole jest proporcjonalne do kwoty", () => {
    const rects = treemapRects([item("a", 30, "x"), item("b", 30, "y"), item("c", 20, "x"), item("d", 10, "y"), item("e", 0, "x")], 400, 100);
    expect(rects.map((r) => r.key)).toEqual(["a", "c", "b", "d"]);
    rects.forEach((r) => expect(r.w * r.h).toBeCloseTo((r.value / 90) * 40_000, 5));
    const right = Math.max(...rects.filter((r) => r.group === "x").map((r) => r.x + r.w));
    expect(Math.min(...rects.filter((r) => r.group === "y").map((r) => r.x))).toBeCloseTo(right, 5);
  });

  it("podpis: liczba linii w polu; za długie słowo — bez podpisu", () => {
    expect(labelLines("Porody i noworodki", 200)).toBe(1);
    expect(labelLines("Porody i noworodki", 70)).toBe(2);
    expect(labelLines("Endoprotezoplastyka", 100)).toBeNull();
  });
});

describe("zmiana procentowa", () => {
  it("bez znaku przy zerze po zaokrągleniu; bardzo duży wzrost słowami", () => {
    expect([signedPercent(-0.0001), signedPercent(0.0001), signedPercent(-0.052), signedPercent(0.1)]).toEqual(["0,0%", "0,0%", "−5,2%", "+10,0%"]);
    expect([changePercent(46430), changePercent(5), changePercent(-1), changePercent(null)]).toEqual(["ponad 10×", "+500,0%", "−100,0%", "—"]);
  });
});
