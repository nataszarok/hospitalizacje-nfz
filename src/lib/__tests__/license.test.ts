import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LICENSE_ATTRIBUTION, LICENSE_EXCEPTIONS } from "@/lib/license";

/** Pliki policzone na mapie OpenStreetMap (czasy dojazdu, mapa oddziałów). */
const OSM_DATA = ["public/data/wards", "public/data/access/travel-times.json.gz"];

describe("licencja danych", () => {
  it("podpis zawiera portal, źródło danych i licencję", () => {
    expect(LICENSE_ATTRIBUTION).toBe("Źródło: funduszdanych.pl, na podstawie danych NFZ, licencja CC BY 4.0");
  });

  it("dane z OpenStreetMap w public/ wymagają wyjątku ODbL", () => {
    const hasOsmData = OSM_DATA.some((path) => existsSync(join(process.cwd(), path)));
    const hasException = LICENSE_EXCEPTIONS.some(({ text }) => text.includes("ODbL"));
    expect(hasException).toBe(hasOsmData);
  });
});
