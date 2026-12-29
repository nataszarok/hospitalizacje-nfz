/**
 * Miejsca bez łóżek na karcie szpitala według kategorii (zakładka „Struktura”): kafel na kategorię, a w oknie tabela
 * wszystkich adresów. Na rzucie są tylko budynki z łóżkami.
 */
import { OTHER_KINDS, POZ_PLACES, type HospitalStructure, type OtherKind, type StructureOther } from "@/lib/hospitalStructure";

/** Szpital z jednym budynkiem z łóżkami: kafel pisze „w budynku szpitala”, bo adres jest nad rzutem. */
export const isSingleBuilding = ({ beds }: Pick<HospitalStructure, "beds">) => new Set(beds.map((row) => row[0])).size === 1;

/** Kafel, gdy cała kategoria jest w budynkach z oddziałami (`single` — szpital ma jeden taki budynek); `null` — zwykły opis (adresy i miejscowości). */
export function bedBuildingsLabel(rows: PlaceRow[], single: boolean): string | null {
  if (!rows.every((row) => row.beds)) return null;
  if (single) return "w budynku szpitala";
  return rows.length === 1 ? rows[0].street : `w ${rows.length} budynkach szpitala`;
}

/** Wiersze okna: budynki z oddziałami (od największej liczby miejsc), potem pozostałe adresy w dotychczasowej kolejności. */
export const splitByBeds = (rows: PlaceRow[]) => ({
  beds: rows.filter((row) => row.beds).sort((a, b) => b.count - a.count),
  rest: rows.filter((row) => !row.beds),
});

/** Rodzaje „innych miejsc”, które mają kafel; pozostałe (nocna pomoc, dializy, sala porodowa, leczenie jednego dnia) go nie mają. */
const TILE_KINDS: readonly OtherKind[] = ["poz", "school", "zrm", "misc"];
export const hasTile = { clinic: (code: string) => clinicGroup(code) !== "other", other: (kind: OtherKind) => TILE_KINDS.includes(kind) };

/** Adres w tabeli: `count` — miejsca kategorii pod adresem, `items` — co tam jest, `beds` — budynek z łóżkami szpitala. */
export interface PlaceRow { street: string; city: string; count: number; items: string[]; beds: boolean }
export interface PlaceCategory {
  key: string;
  label: string;
  count: number;
  unit: [string, string, string];
  cities: number;
  /** Dopisek do adresów na kaflu, np. „w tym 2 bez lekarza”. */
  note?: string;
  /** POZ: żaden adres nie ma gabinetu lekarza. */
  noDoctor?: boolean;
  /** Czy liczba miejsc różni się od liczby adresów (kolumna „Liczba” w tabeli). */
  counted: boolean;
  rows: PlaceRow[];
}

const POZ_ROLES: [test: RegExp, role: string][] = [
  [/pielęgniar/i, "pielęgniarka"], [/położn/i, "położna"], [/szczepie/i, "szczepienia"], [/zabiegow/i, "gabinet zabiegowy"],
];
/** Kto przyjmuje w POZ, z nazw wpisów rejestru: „lekarz, pielęgniarka, położna”. Wpis spoza listy zostaje pod swoją nazwą. */
function pozRoles(rows: StructureOther[]): string[] {
  const roles = new Set<string>(), rest = new Set<string>();
  for (const [, , name, doctor] of rows) {
    const found = POZ_ROLES.filter(([test]) => test.test(name)).map(([, role]) => role);
    if (doctor) roles.add("lekarz");
    found.forEach((role) => roles.add(role));
    if (!doctor && !found.length) rest.add(name);
  }
  const order = ["lekarz", ...POZ_ROLES.map(([, role]) => role)];
  return [...order.filter((role) => roles.has(role)), ...rest];
}

/** Nazwy z liczbą, gdy się powtarzają: „kardiologiczna (2)”. */
function counted(names: string[]): string[] {
  const counts = new Map<string, number>();
  names.forEach((name) => counts.set(name, (counts.get(name) ?? 0) + 1));
  return [...counts].sort((a, b) => a[0].localeCompare(b[0], "pl")).map(([name, n]) => n > 1 ? `${name} (${n})` : name);
}

/** Komórki, które rejestr zapisuje między poradniami: `rehab` — pracownie rehabilitacji, `other` — szkoła rodzenia i ambulatoryjna stacja dializ. */
export type ClinicGroup = "clinics" | "rehab" | "other";
export function clinicGroup(code: string): ClinicGroup {
  // 1310–1331: działy (pracownie) fizjoterapii, kinezyterapii, masażu…; poradnia rehabilitacyjna (1300–1308) to poradnia.
  if (/^13[123]/.test(code)) return "rehab";
  return code === "1472" || code === "1642" ? "other" : "clinics";
}

/** Nazwa bez powtarzanego słowa: „Poradnia kardiologiczna” → „kardiologiczna”, „Dział (pracownia) masażu leczniczego” → „masaż leczniczy”. */
export function clinicShortName(name = "Poradnia"): string {
  const short = name.replace(/^Poradnia (?=\S)/, "").replace(/^Dział \(pracownia\) (.*)$/, (_, rest: string) => rest.replace(/terapii/, "terapia").replace("masażu leczniczego", "masaż leczniczy"));
  return short.charAt(0).toLowerCase() + short.slice(1);
}

/**
 * Sześć kategorii w stałej kolejności; wiersze od miejscowości z największą liczbą miejsc. Nocna pomoc, dializy, sala porodowa
 * i leczenie jednego dnia nie mają kafla: prawie zawsze są w budynku z oddziałami (linia pod adresem i lista „Inne miejsca”).
 */
export function placeCategories(structure: Pick<HospitalStructure, "addresses" | "beds" | "clinics" | "other" | "names">): PlaceCategory[] {
  const bedAddresses = new Set(structure.beds.map((row) => row[0]));
  const category = (key: string, label: string, unit: [string, string, string], perAddress: boolean, items: Map<number, string[]>, counts: Map<number, number>): PlaceCategory | null => {
    if (!items.size) return null;
    const inCity = new Map<string, number>();
    const rows = [...items].map(([addr, names]): PlaceRow => {
      const [street, city] = structure.addresses[addr], count = perAddress ? 1 : counts.get(addr) ?? 1;
      inCity.set(city, (inCity.get(city) ?? 0) + count);
      return { street, city, count, items: names, beds: bedAddresses.has(addr) };
    }).sort((a, b) => inCity.get(b.city)! - inCity.get(a.city)! || a.city.localeCompare(b.city, "pl") || b.count - a.count || a.street.localeCompare(b.street, "pl"));
    return { key, label, unit, count: rows.reduce((sum, row) => sum + row.count, 0), cities: inCity.size, counted: rows.some((row) => row.count > 1), rows };
  };
  const byAddress = <T extends readonly [number, ...unknown[]]>(rows: T[]) => {
    const out = new Map<number, T[]>();
    rows.forEach((row) => out.set(row[0], [...(out.get(row[0]) ?? []), row]));
    return out;
  };
  const build = <T extends readonly [number, ...unknown[]]>(key: string, label: string, unit: [string, string, string], perAddress: boolean, rows: Map<number, T[]>, describe: (rows: T[]) => string[]) =>
    category(key, label, unit, perAddress, new Map([...rows].map(([addr, list]) => [addr, describe(list)])), new Map([...rows].map(([addr, list]) => [addr, list.length])));

  const clinics = (group: ClinicGroup) => byAddress(structure.clinics.filter(([, code]) => clinicGroup(code) === group));
  const other = (kind: OtherKind) => byAddress(structure.other.filter((row) => row[1] === kind));
  const poz = other("poz"), doctors = [...poz.values()].filter((rows) => rows.some((row) => row[3] > 0)).length;
  const care = build("poz", "Podstawowa opieka (POZ)", POZ_PLACES[doctors ? "doctor" : "nurse"].unit, true, poz, pozRoles);
  // Liczba na kaflu to przychodnie z gabinetem lekarza; adresy bez lekarza (np. sam punkt szczepień) osobno w dopisku.
  if (care && !doctors) care.noDoctor = true;
  if (care && doctors && doctors < care.count) {
    care.note = `w tym ${care.count - doctors} bez lekarza`;
    care.count = doctors;
  }
  return [
    build("clinics", "Poradnie specjalistyczne (AOS)", ["poradnia", "poradnie", "poradni"], false, clinics("clinics"),
      (rows) => counted(rows.map(([, code]) => clinicShortName(structure.names[code])))),
    build("rehab", "Rehabilitacja ambulatoryjna", ["pracownia", "pracownie", "pracowni"], false, clinics("rehab"),
      (rows) => counted(rows.map(([, code]) => clinicShortName(structure.names[code])))),
    care,
    build("school", OTHER_KINDS.school.label, OTHER_KINDS.school.unit, true, other("school"), (rows) => counted(rows.map((row) => row[2]))),
    build("zrm", OTHER_KINDS.zrm.label, OTHER_KINDS.zrm.unit, false, other("zrm"), (rows) => counted(rows.map((row) => row[2]))),
    build("misc", "Inne miejsca", OTHER_KINDS.misc.unit, false, other("misc"), (rows) => counted(rows.map((row) => row[2]))),
  ].filter((entry): entry is PlaceCategory => entry !== null);
}
