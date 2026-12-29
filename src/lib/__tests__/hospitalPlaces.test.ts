import { describe, expect, it } from "vitest";
import { bedBuildingsLabel, clinicGroup, clinicShortName, placeCategories, splitByBeds } from "@/lib/hospitalPlaces";

const categories = placeCategories({
  addresses: [["Szpitalna 1", "Zgorzelec"], ["Polna 2", "Bogatynia"], ["Leśna 3", "Zgorzelec"], ["Szkolna 4", "Trójca"]],
  names: { "1100": "Poradnia kardiologiczna", "1020": "Poradnia diabetologiczna", "1310": "Dział (pracownia) fizjoterapii", "1472": "Szkoła rodzenia" },
  beds: [[0, 0, "hospital_4xxx", "4000", "Interna", 10, 0, []]],
  clinics: [[1, "1100", []], [0, "1100", []], [0, "1100", []], [0, "1020", []], [2, "1310", []], [0, "1472", []]],
  other: [
    [1, "poz", "Poradnia lekarza POZ", 1], [1, "poz", "Gabinet położnej POZ", 0], [1, "poz", "Gabinet Pielęgniarki POZ", 0],
    [0, "poz", "Poradnia lekarza POZ", 1], [2, "poz", "Poradnia Lekarza POZ", 1], [3, "poz", "Punkt szczepień", 0],
    [0, "npl", "Lekarz", 0], [0, "npl", "Pielęgniarka", 0], [0, "zrm", "P1", 0], [0, "zrm", "P2", 0], [0, "dialysis", "Stacja dializ", 18],
    [0, "delivery", "Sala porodowa", 0], [0, "day", "Oddział jednego dnia", 4], [3, "misc", "Punkt pobrań", 0],
  ],
});
const get = (key: string) => categories.find((category) => category.key === key)!;

describe("placeCategories", () => {
  it("sześć kategorii w stałej kolejności; nocna pomoc, dializy, sala porodowa i leczenie jednego dnia bez kafla", () =>
    expect(categories.map((category) => category.key)).toEqual(["clinics", "rehab", "poz", "zrm", "misc"]));
  it("poradnie: liczba poradni, wiersz na adres z nazwami; budynek z łóżkami oznaczony", () => {
    expect(get("clinics")).toMatchObject({ count: 4, cities: 2, counted: true });
    expect(get("clinics").rows).toEqual([
      { street: "Szpitalna 1", city: "Zgorzelec", count: 3, items: ["diabetologiczna", "kardiologiczna (2)"], beds: true },
      { street: "Polna 2", city: "Bogatynia", count: 1, items: ["kardiologiczna"], beds: false },
    ]);
  });
  it("rehabilitacja osobno; szkoła rodzenia i stacja dializ nie są poradnią", () => {
    expect(get("rehab")).toMatchObject({ count: 1, rows: [{ street: "Leśna 3", items: ["fizjoterapia"] }] });
    expect(["1300", "1310", "1331", "1340", "1472", "1642"].map(clinicGroup)).toEqual(["clinics", "rehab", "rehab", "clinics", "other", "other"]);
    expect(["Dział (pracownia) masażu leczniczego dla dzieci", "Dział (pracownia) krioterapii", "Poradnia"].map(clinicShortName)).toEqual(["masaż leczniczy dla dzieci", "krioterapia", "poradnia"]);
  });
  it("POZ: liczba przychodni z lekarzem, adres bez lekarza w dopisku i w tabeli", () => {
    expect(get("poz")).toMatchObject({ count: 3, note: "w tym 1 bez lekarza", unit: ["przychodnia", "przychodnie", "przychodni"], cities: 3, counted: false });
    expect(get("poz").rows.map((row) => row.city)).toEqual(["Zgorzelec", "Zgorzelec", "Bogatynia", "Trójca"]);
    expect(get("poz").rows[2].items).toEqual(["lekarz", "pielęgniarka", "położna"]);
    expect(get("poz").rows[3].items).toEqual(["szczepienia"]);
  });
  it("zespoły ratownictwa: liczba wpisów, nie adresów", () => expect(get("zrm")).toMatchObject({ count: 2, counted: true }));
});

describe("budynki z łóżkami na kaflu i w oknie", () => {
  const row = (street: string, count: number, beds: boolean) => ({ street, city: "Zgorzelec", count, items: [], beds });
  it("kafel: ulica jednego budynku, liczba budynków albo zwykły opis przy adresach bez łóżek", () => {
    expect(bedBuildingsLabel([row("Lubańska 11/12", 3, true)], false)).toBe("Lubańska 11/12");
    expect(bedBuildingsLabel([row("Lubańska 11/12", 3, true)], true)).toBe("w budynku szpitala");
    expect(bedBuildingsLabel([row("A 1", 3, true), row("B 2", 1, true)], false)).toBe("w 2 budynkach szpitala");
    expect(bedBuildingsLabel([row("A 1", 3, true), row("B 2", 1, false)], false)).toBeNull();
    expect(bedBuildingsLabel([row("B 2", 1, false)], true)).toBeNull();
  });
  it("okno: budynki z oddziałami od największej liczby miejsc, potem pozostałe w swojej kolejności", () => {
    const { beds, rest } = splitByBeds([row("A", 1, true), row("B", 9, false), row("C", 5, true), row("D", 12, false)]);
    expect([beds, rest].map((rows) => rows.map(({ street }) => street))).toEqual([["C", "A"], ["B", "D"]]);
  });
});
