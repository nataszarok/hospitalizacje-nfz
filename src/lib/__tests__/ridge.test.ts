import { describe, expect, it } from "vitest";
import { jitter, niceTicks, quantile, ridgeDensity, ridgeDomain, smoothArea } from "@/lib/ridge";

describe("góry rozkładu (ridge)", () => {
  it("kwantyl z interpolacją liniową", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([], 0.5)).toBe(0);
  });

  it("histogram bez wygładzenia: wartości poza zakresem w skrajnych przedziałach", () => {
    expect(ridgeDensity([0.5, 0.5, 0.5, -10, 10], 0, 1, 10, 0)).toEqual([1, 0, 0, 0, 0, 3, 0, 0, 0, 1]);
  });

  it("wygładzenie zachowuje sumę z dala od brzegu i jest symetryczne", () => {
    const d = ridgeDensity([0.5, 0.5, 0.5], 0, 1, 20);
    expect(d.reduce((a, v) => a + v, 0)).toBeCloseTo(3);
    expect(d[10]).toBeGreaterThan(d[11]);
    expect(d[9]).toBeCloseTo(d[11]);
  });

  it("zakres osi: od najmniejszej do największej wartości (bez przycinania), poszerzony o ten szpital i medianę, z marginesem 4%", () => {
    const sorted = Array.from({ length: 101 }, (_, i) => i);
    expect(ridgeDomain(sorted)).toEqual([0 - 100 * 0.04, 100 + 100 * 0.04]);
    // Szpital skrajny nie jest przycinany do końca osi.
    expect(ridgeDomain([...sorted, 300])[1]).toBeGreaterThan(300);
    expect(ridgeDomain([])).toEqual([0, 1]);
    const [lo] = ridgeDomain(sorted, [-50, null]);
    expect(lo).toBeLessThan(-50);
  });

  it("okrągła podziałka: krok 1, 2 albo 5 × 10^n w zakresie", () => {
    expect(niceTicks(0.43, 0.91, 5)).toEqual([0.5, 0.6, 0.7, 0.8, 0.9]);
    expect(niceTicks(-0.28, 0.17, 5)).toEqual([-0.2, -0.1, 0, 0.1]);
    expect(niceTicks(3, 115, 3)).toEqual([50, 100]);
  });

  it("przesunięcie kropki: stałe dla klucza, w zakresie 0–1", () => {
    expect(jitter("123")).toBe(jitter("123"));
    for (const key of ["a", "b", "5260250995", "6691044410"]) {
      expect(jitter(key)).toBeGreaterThanOrEqual(0);
      expect(jitter(key)).toBeLessThanOrEqual(1);
    }
  });

  it("gładka ścieżka: zaczyna i kończy na podstawie, punkty kontrolne nie schodzą pod podstawę", () => {
    const d = smoothArea([[0, 50], [10, 10], [20, 50]], 50);
    expect(d.startsWith("M0.0,50.0")).toBe(true);
    expect(d.endsWith("L20.0,50.0 Z")).toBe(true);
    const ys = [...d.matchAll(/[\d.]+,([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys)).toBeLessThanOrEqual(50);
  });
});

describe("szerokość wygładzenia", () => {
  it("mała grupa dostaje szersze jądro niż duża o tym samym rozrzucie; nie mniej niż minimum", async () => {
    const { ridgeSigma } = await import("@/lib/ridge");
    const spread = (n: number) => Array.from({ length: n }, (_, i) => i / (n - 1));
    expect(ridgeSigma(spread(20), 0, 1)).toBeGreaterThan(ridgeSigma(spread(500), 0, 1));
    expect(ridgeSigma([0.5, 0.5, 0.5], 0, 1)).toBe(1.4);
  });
});
