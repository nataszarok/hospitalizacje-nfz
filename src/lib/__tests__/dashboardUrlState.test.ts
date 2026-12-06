import { describe, expect, it } from "vitest";
import { dashboardUrlSearch, readDashboardUrlState, readFocusParam, type DashboardUrlState } from "@/lib/dashboardUrlState";
import type { ReferencePayload } from "@/lib/types";

const reference: ReferencePayload = {
  analysisYear: "2024",
  defaultProductCode: "P1",
  products: [
    { code: "P1", jgpCode: "A01", name: "One", label: "A01 — One" },
    { code: "P2", jgpCode: "A02", name: "Two", label: "A02 — Two" },
    { code: "P3", jgpCode: null, name: "Legacy", label: "Legacy" },
  ],
  regions: [
    { owNfz: "07", name: "Mazowieckie" },
    { owNfz: "12", name: "Małopolskie" },
  ],
  cities: ["Warszawa", "Kraków"],
  durations: ["0-1", "2-3"],
};

const defaults: DashboardUrlState = {
  selectedProducts: ["P1"],
  durations: [],
  method: "min",
  minHosp: 0,
  axisMode: "total",
  admissionAxisMode: "total",
  geoMode: "regions",
  highlightedRegions: [],
  highlightedCities: [],
  activeTab: "trend",
  areas: [],
};

describe("dashboard URL state", () => {
  it("keeps the default state out of the URL", () => {
    expect(dashboardUrlSearch(reference, defaults)).toBe("");
  });

  it("serializes products by short JGP code", () => {
    expect(dashboardUrlSearch(reference, { ...defaults, selectedProducts: ["P1", "P2"] })).toBe("?jgp=A01&jgp=A02");
  });

  it("round-trips a non-default state", () => {
    const state: DashboardUrlState = {
      selectedProducts: ["P2"],
      durations: ["0-1", "2-3"],
      method: "sim",
      minHosp: 25,
      axisMode: "per_100k",
      admissionAxisMode: "per_100k",
      stayAxisMode: "per_100k",
      funnel: true,
      focus: true,
      geoMode: "cities",
      highlightedRegions: ["07"],
      highlightedCities: ["Warszawa"],
      activeTab: "admissions",
      areas: [{ kind: "region", owNfz: "12" }, { kind: "city", city: "Warszawa" }],
    };
    expect(readDashboardUrlState(reference, dashboardUrlSearch(reference, state))).toEqual(state);
  });

  it("lejek „Kto leczy” jako lj=1; bez lejka parametru nie ma", () => {
    expect(dashboardUrlSearch(reference, { ...defaults, funnel: true })).toBe("?lj=1");
    expect(dashboardUrlSearch(reference, { ...defaults, funnel: false })).toBe("");
    expect(readDashboardUrlState(reference, "?lj=1").funnel).toBe(true);
    expect(readDashboardUrlState(reference, "").funnel).toBe(false);
  });

  it("tryb analizy jako pelny=1; bez trybu parametru nie ma", () => {
    expect(dashboardUrlSearch(reference, { ...defaults, focus: true })).toBe("?pelny=1");
    expect(dashboardUrlSearch(reference, { ...defaults, focus: false })).toBe("");
    expect(readDashboardUrlState(reference, "?pelny=1").focus).toBe(true);
    expect(readFocusParam("?t=k&pelny=1")).toBe(true);
    expect(readFocusParam("?pelny=0")).toBe(false);
  });

  it("serializes analysis areas as repeated ow and mc", () => {
    expect(dashboardUrlSearch(reference, { ...defaults, areas: [{ kind: "region", owNfz: "07" }] })).toBe("?ow=07");
    expect(dashboardUrlSearch(reference, { ...defaults, areas: [{ kind: "city", city: "Kraków" }] })).toBe("?mc=Krak%C3%B3w");
    expect(dashboardUrlSearch(reference, { ...defaults, areas: [{ kind: "region", owNfz: "07" }, { kind: "region", owNfz: "12" }, { kind: "city", city: "Kraków" }] }))
      .toBe("?ow=07&ow=12&mc=Krak%C3%B3w");
    expect(readDashboardUrlState(reference, "?mc=Krak%C3%B3w&ow=07").areas).toEqual([{ kind: "region", owNfz: "07" }, { kind: "city", city: "Kraków" }]);
  });

  it("drops unknown areas and keeps at most five", () => {
    expect(readDashboardUrlState(reference, "?ow=99").areas).toEqual([]);
    expect(readDashboardUrlState(reference, "?mc=Gdynia&ow=07").areas).toEqual([{ kind: "region", owNfz: "07" }]);
  });

  it("still reads legacy full product-code links", () => {
    expect(readDashboardUrlState(reference, "?p=P2").selectedProducts).toEqual(["P2"]);
  });

  it("falls back to legacy p= for products without JGP code", () => {
    expect(dashboardUrlSearch(reference, { ...defaults, selectedProducts: ["P3"] })).toBe("?p=P3");
  });

  it("preserves intentionally empty product selection", () => {
    expect(dashboardUrlSearch(reference, { ...defaults, selectedProducts: [] })).toBe("?jgp=-");
    expect(readDashboardUrlState(reference, "?jgp=-").selectedProducts).toEqual([]);
  });

  it("drops unknown values and limits highlighted areas", () => {
    const state = readDashboardUrlState(reference, "?jgp=BAD&jgp=A02&d=BAD&d=0-1&r=07&r=12&r=BAD&c=Warszawa&c=BAD");
    expect(state.selectedProducts).toEqual(["P2"]);
    expect(state.durations).toEqual(["0-1"]);
    expect(state.highlightedRegions).toEqual(["07", "12"]);
    expect(state.highlightedCities).toEqual(["Warszawa"]);
  });

  it("sanitizes negative, fractional and invalid minHosp", () => {
    expect(readDashboardUrlState(reference, "?n=-10").minHosp).toBe(0);
    expect(readDashboardUrlState(reference, "?n=12.9").minHosp).toBe(12);
    expect(readDashboardUrlState(reference, "?n=abc").minHosp).toBe(0);
  });

  it("uses safe defaults for invalid enums", () => {
    const state = readDashboardUrlState(reference, "?m=bad&x=bad&ax=bad&g=bad&t=bad");
    expect(state).toMatchObject({
      method: "min",
      axisMode: "total",
      admissionAxisMode: "total",
      geoMode: "regions",
      activeTab: "trend",
    });
  });
});
