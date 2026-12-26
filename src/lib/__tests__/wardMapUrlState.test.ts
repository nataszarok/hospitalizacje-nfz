import { describe, expect, it } from "vitest";
import type { WardQuestion } from "@/lib/wardMap";
import { defaultWardMapState, mergeWardMapState, parseWardMapState, wardMapHref, wardMapSearchParams, type WardMapState } from "@/lib/wardMapUrlState";

const q = (extra: Partial<WardQuestion>): WardQuestion => ({ label: "", ward: "", wardLabel: "", rel: "na", profile: [], rows: [], ...extra });
const QUESTIONS: Record<string, WardQuestion> = {
  kardiologia: q({ ward: "kardiologia", wardLabel: "Kardiologia", tJ: ["E10"] }),
  ozw: q({ ward: "kardiologia", wardLabel: "Kardiologia", jLabel: "Zawał (OZW)", rel: "all" }),
  ortopedia: q({ ward: "ortopedia", wardLabel: "Ortopedia" }),
  ortopedia_dzieci: q({ ward: "ortopedia", wardLabel: "Ortopedia", variant: "Dla dzieci (0–17)", variantSlug: "dzieci" }),
};
const parse = (query: string) => parseWardMapState(new URLSearchParams(query), QUESTIONS);

describe("mapa oddziałów: stan w adresie", () => {
  it("bez parametrów: kardiologia, bez korków, siatka, cała Polska", () => {
    // Mapa liczy zawsze pacjentów; dawny parametr `kto` nic nie zmienia.
    expect(defaultWardMapState(QUESTIONS).who).toBe("pat");
    expect(parse("kto=mieszkancy").who).toBe("pat");
    expect(parse("")).toEqual(defaultWardMapState(QUESTIONS));
    expect(wardMapHref(parse(""), QUESTIONS)).toBe("/szpitale/mapa");
  });
  it("oddział, wariant i świadczenia", () => {
    expect(parse("oddzial=ortopedia").question).toBe("ortopedia");
    expect(parse("oddzial=ortopedia&wariant=dzieci").question).toBe("ortopedia_dzieci");
    const ozw = parse("oddzial=kardiologia&swiadczenia=ozw");
    expect(ozw.question).toBe("ozw");
    expect(ozw.rel).toBe("all");
  });
  it("„gdzie” tylko w pytaniach z wyborem; nieznane wartości = domyślne", () => {
    expect(parse("gdzie=wszystkie").rel).toBe("all");
    expect(parse("oddzial=ortopedia&gdzie=wszystkie").rel).toBe("na");
    expect(parse("gdzie=poza").rel).toBe("na");
    expect(parse("oddzial=xyz&miara=mile&mapa=1,2,3").question).toBe("kardiologia");
    expect(parse("mapa=1,2,3").view).toBeNull();
  });
  it("korki tylko przy czasie dojazdu", () => {
    expect(parse("korki=szczyt").traffic).toBe("peak");
    expect(parse("korki=szczyt&miara=km").traffic).toBe("free");
  });
  it("jednostka tła: domyślnie auto (bez parametru), siatka w adresie", () => {
    expect(parse("").level).toBe("auto");
    expect(wardMapSearchParams(parse(""), QUESTIONS).has("jednostka")).toBe(false);
    expect(wardMapSearchParams(parse("jednostka=siatka"), QUESTIONS).get("jednostka")).toBe("siatka");
  });
  it("próg hospitalizacji: w adresie tylko powyżej 1, w granicach pytania, także po zmianie oddziału", () => {
    const questions = { a: q({ ward: "a", rows: [[0, 0, 0, 500, [], 0]] }), b: q({ ward: "b", rows: [[0, 0, 0, 40, [], 0]] }) };
    const read = (query: string) => parseWardMapState(new URLSearchParams(query), questions);
    expect(read("min=100").minValue).toBe(100);
    expect(read("min=9999").minValue).toBe(500);
    for (const bad of ["min=0", "min=-5", "min=x", "min=1.5"]) expect(read(bad).minValue).toBe(1);
    expect(wardMapSearchParams(read("min=100"), questions).get("min")).toBe("100");
    expect(wardMapSearchParams(read("min=1"), questions).has("min")).toBe(false);
    expect(mergeWardMapState(read("min=100"), { question: "b" }, questions)).toMatchObject({ question: "b", minValue: 40 });
  });
  it("zapis i odczyt dają ten sam stan", () => {
    const state: WardMapState = { question: "ortopedia_dzieci", rel: "na", metric: "min", traffic: "peak", who: "pat", level: "pw", view: { lat: 52.41, lon: 16.92, zoom: 11 }, minValue: 1, closed: [] };
    const params = wardMapSearchParams(state, QUESTIONS);
    expect(params.toString()).toBe("oddzial=ortopedia&wariant=dzieci&korki=szczyt&jednostka=powiaty&mapa=52.41%2C16.92%2C11");
    expect(parseWardMapState(params, QUESTIONS)).toEqual(state);
  });
  it("symulacja: zamknięte szpitale i oddziały w parametrze `zamkniete` (powtarzalny); błędne wartości pomijamy", () => {
    const state = parse("zamkniete=07%7C123:kardiologia&zamkniete=10%7C456,zle,07%7C123:kardiologia,07%7C9:a:b,07%7C123:kardiologia@308");
    expect(state.closed).toEqual([{ provider: "07|123", ward: "kardiologia", place: null }, { provider: "10|456", ward: null, place: null }, { provider: "07|123", ward: "kardiologia", place: 308 }]);
    const params = wardMapSearchParams(state, QUESTIONS);
    expect(params.getAll("zamkniete")).toEqual(["07|123:kardiologia", "10|456", "07|123:kardiologia@308"]);
    expect(parseWardMapState(params, QUESTIONS)).toEqual(state);
  });
});
