import { describe, expect, it } from "vitest";
import { catalogDotRadius } from "@/lib/hospitalCatalog";
import { wardDotLayout, wardDotRadius } from "@/lib/wardDots";
import { DETAIL_ZOOM, shownLevel } from "@/lib/wardMap";

describe("kropki mapy oddziałów", () => {
  it("w widoku kraju mają wielkość kropek katalogu, po przybliżeniu rosną najwyżej 1,6 raza", () => {
    expect(wardDotRadius(500, 1000, 1000, 0)).toBeCloseTo(catalogDotRadius(500, 1000));
    expect(wardDotRadius(500, 1000, 700, 0)).toBeCloseTo(catalogDotRadius(500, 1000) * 0.7);
    expect(wardDotRadius(500, 1000, 1000, 9)).toBeCloseTo(catalogDotRadius(500, 1000) * 1.6);
    expect(wardDotRadius(0, 1000, 1000, 0)).toBeGreaterThan(0);
  });
  it("w widoku kraju nie zachodzą na siebie, od DETAIL_ZOOM stoją dokładnie pod adresem", () => {
    const dots = [{ x: 100, y: 100, r: 8 }, { x: 102, y: 100, r: 5 }, { x: 100, y: 100, r: 5 }, { x: 300, y: 300, r: 5 }];
    const spread = wardDotLayout(dots, 6.4);
    for (let i = 0; i < spread.length; i++) for (let j = 0; j < i; j++) {
      expect(Math.hypot(spread[i].x - spread[j].x, spread[i].y - spread[j].y)).toBeGreaterThanOrEqual(spread[i].r + spread[j].r - 0.01);
    }
    expect(spread[3]).toEqual(dots[3]);
    expect(wardDotLayout(dots, DETAIL_ZOOM)).toEqual(dots);
  });
});

describe("jednostka tła (auto)", () => {
  it("kraj: gminy; po przybliżeniu albo z progiem: siatka; wybrana jednostka zostaje", () => {
    expect(shownLevel("auto", null, null)).toBe("gm");
    expect(shownLevel("auto", DETAIL_ZOOM - 0.1, null)).toBe("gm");
    expect(shownLevel("auto", DETAIL_ZOOM, null)).toBe("cell");
    expect(shownLevel("auto", null, 30)).toBe("cell");
    expect(shownLevel("pw", 10, 30)).toBe("pw");
    expect(shownLevel("cell", null, null)).toBe("cell");
  });
});
