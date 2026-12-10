import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOSPITAL_CATALOG_STATE, matchesHospitalVolume, hasActiveHospitalFilters, hospitalCatalogUrlSearch, legacyHospitalExplorerRedirect, readHospitalCatalogUrlState,
} from "@/lib/hospitalCatalogUrlState";

describe("stan katalogu szpitali w adresie", () => {
  it("bez parametrów: bez progu i sortowanie po hospitalizacjach", () => {
    expect(readHospitalCatalogUrlState("")).toEqual(DEFAULT_HOSPITAL_CATALOG_STATE);
    expect(hospitalCatalogUrlSearch(DEFAULT_HOSPITAL_CATALOG_STATE)).toBe("");
    expect(hasActiveHospitalFilters(DEFAULT_HOSPITAL_CATALOG_STATE)).toBe(false);
  });

  it("zapisuje i odczytuje filtry oraz sortowanie", () => {
    const state = { view: null, query: "koszalin", region: "16", city: "", psz: 2, volume: { bound: "min" as const, value: 1000 }, sort: { key: "mortality" as const, desc: false } };
    const search = hospitalCatalogUrlSearch(state);
    expect(search).toBe("?q=koszalin&woj=16&siec=2&min=1000&sort=smiertelnosc&kier=rosnaco");
    expect(readHospitalCatalogUrlState(search)).toEqual(state);
    expect(readHospitalCatalogUrlState("?siec=tak").psz).toBe("in");
    expect(readHospitalCatalogUrlState("?siec=nie").psz).toBe("out");
    // Nieznane wartości wracają do domyślnych.
    expect(readHospitalCatalogUrlState("?woj=abc&min=7&max=3&siec=x")).toEqual(DEFAULT_HOSPITAL_CATALOG_STATE);
  });

  it("próg hospitalizacji: `min` albo `max`, jeden naraz; „najwyżej” bez szpitali bez hospitalizacji w roku", () => {
    const small = { ...DEFAULT_HOSPITAL_CATALOG_STATE, volume: { bound: "max" as const, value: 5000 } };
    expect(hospitalCatalogUrlSearch(small)).toBe("?max=5000");
    expect(readHospitalCatalogUrlState("?max=5000")).toEqual(small);
    expect(hasActiveHospitalFilters(small)).toBe(true);
    // Oba w adresie: wygrywa `min`.
    expect(readHospitalCatalogUrlState("?min=1000&max=5000").volume).toEqual({ bound: "min", value: 1000 });
    expect([0, 999, 1000].map((latest) => matchesHospitalVolume(latest, { bound: "min", value: 1000 }))).toEqual([false, false, true]);
    expect([0, 1, 1000, 1001].map((latest) => matchesHospitalVolume(latest, { bound: "max", value: 1000 }))).toEqual([false, true, true, false]);
    expect(matchesHospitalVolume(0, null)).toBe(true);
  });

  it("widok mapy i miasto (wybór kropki): miasto filtruje listę, więc to filtr", () => {
    const state = { ...DEFAULT_HOSPITAL_CATALOG_STATE, view: "map" as const, city: "BIAŁYSTOK" };
    const search = hospitalCatalogUrlSearch(state);
    expect(search).toBe("?widok=mapa&miasto=BIA%C5%81YSTOK");
    expect(readHospitalCatalogUrlState(search)).toEqual(state);
    expect(readHospitalCatalogUrlState("?miasto=Koszalin").city).toBe("KOSZALIN");
    expect(hasActiveHospitalFilters(state)).toBe(true);
    expect(hasActiveHospitalFilters({ ...DEFAULT_HOSPITAL_CATALOG_STATE, view: "map" })).toBe(false);
    // Wybrana lista zostaje w adresie (domyślny widok zależy od ekranu).
    expect(hospitalCatalogUrlSearch({ ...DEFAULT_HOSPITAL_CATALOG_STATE, view: "list" })).toBe("?widok=lista");
    expect(readHospitalCatalogUrlState("?widok=lista").view).toBe("list");
  });

  it("dawne adresy profilu przekierowuje do eksploratora szpitali, katalogu nie", () => {
    expect(legacyHospitalExplorerRedirect("?hospital=16%7C6691044410&hv=c", "/szpitale/eksplorator")).toBe("/szpitale/eksplorator?hospital=16%7C6691044410&hv=c");
    expect(legacyHospitalExplorerRedirect("?pd=12", "/szpitale/eksplorator")).toBe("/szpitale/eksplorator?pd=12");
    expect(legacyHospitalExplorerRedirect("?q=koszalin", "/szpitale/eksplorator")).toBeNull();
  });
});
