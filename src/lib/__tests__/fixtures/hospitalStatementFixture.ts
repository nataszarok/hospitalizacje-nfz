import { deriveFinanceYear, FINANCE_FIELDS, type FinanceField, type FinanceHospital, type FinanceReport } from "@/lib/financeReport";
import { STATEMENT_FIELDS, type StatementFile, type StatementField } from "@/lib/hospitalStatement";

/** Rok sprawozdania: pola podane wprost, pozostałe `null`. */
export const statementValues = (values: Partial<Record<StatementField, number>>) =>
  Object.fromEntries(STATEMENT_FIELDS.map((f) => [f, values[f] ?? null])) as Record<StatementField, number | null>;

const y2024 = statementValues({
  przychody_netto: 180_000_000, pozostale_przychody_operacyjne: 10_000_000, przychody_finansowe: 0,
  koszty_operacyjne: 185_000_000, pozostale_koszty_operacyjne: 1_000_000, koszty_finansowe: 1_000_000, wynik_netto: 3_000_000,
  wynagrodzenia: 60_000_000, ubezpieczenia_swiadczenia: 12_000_000, uslugi_obce: 50_000_000, materialy_energia: 50_000_000, amortyzacja: 10_000_000,
  podatki_oplaty: 2_000_000, pozostale_koszty_rodzajowe: 1_000_000,
  aktywa: 150_000_000, aktywa_obrotowe: 40_000_000, fundusz_wlasny: 20_000_000, zobowiazania_dlugoterminowe: 10_000_000, zobowiazania_krotkoterminowe: 40_000_000,
  zobowiazania_dostawy_uslugi: 25_000_000, kredyty_pozyczki: 10_000_000, zobowiazania_publicznoprawne: 8_000_000, zobowiazania_wynagrodzenia: 5_000_000,
  srodki_pieniezne: 5_000_000, rezerwy: 10_000_000, wynik_sprzedazy: -5_000_000,
});
const y2025 = statementValues({
  przychody_netto: 200_000_000, pozostale_przychody_operacyjne: 20_000_000, przychody_finansowe: 0,
  koszty_operacyjne: 210_000_000, pozostale_koszty_operacyjne: 2_000_000, koszty_finansowe: 1_000_000, wynik_netto: 6_000_000,
  wynagrodzenia: 70_000_000, ubezpieczenia_swiadczenia: 14_000_000, uslugi_obce: 60_000_000, materialy_energia: 52_000_000, amortyzacja: 11_000_000,
  podatki_oplaty: 2_000_000, pozostale_koszty_rodzajowe: 1_000_000,
  aktywa: 160_000_000, aktywa_obrotowe: 45_000_000, zapasy: 5_000_000, fundusz_wlasny: -4_000_000, wynik_lat_ubieglych: -30_000_000, zobowiazania_dlugoterminowe: 5_000_000, zobowiazania_krotkoterminowe: 50_000_000,
  zobowiazania_dostawy_uslugi: 32_000_000, kredyty_pozyczki: 5_000_000, zobowiazania_publicznoprawne: 9_000_000, zobowiazania_wynagrodzenia: 6_000_000,
  srodki_pieniezne: 4_000_000, rezerwy: 10_000_000, wynik_sprzedazy: -10_000_000,
});

/** Plik sprawozdań: szpital „111” za 2024 i 2025 (kolumny w kolejności pliku). */
export const statementFileFixture: StatementFile = {
  version: 1,
  fields: [...STATEMENT_FIELDS],
  hospitals: { "111": ["0000000111", "porownawczy", { "2024": STATEMENT_FIELDS.map((f) => y2024[f]), "2025": STATEMENT_FIELDS.map((f) => y2025[f]) }, []] },
};

const reportYear = (values: Partial<Record<FinanceField, number>>) =>
  deriveFinanceYear(Object.fromEntries(FINANCE_FIELDS.map((f) => [f, values[f] ?? null])) as Record<FinanceField, number | null>);
const hospital = (nip: string, level: string, margin: number, liquidity: number): FinanceHospital => ({
  nip, name: `Szpital ${nip}`, city: "MIASTO", level, form: "SP ZOZ", regions: [],
  years: { "2025": reportYear({ przychody_netto: 100, pozostale_przychody_operacyjne: 0, przychody_finansowe: 0, wynik_netto: margin * 100, koszty_operacyjne: 100,
    wynagrodzenia: 50, ubezpieczenia_swiadczenia: 10, uslugi_obce: 20, aktywa_obrotowe: liquidity * 10, zapasy: liquidity * 2, zobowiazania_krotkoterminowe: 10, zobowiazania_dlugoterminowe: 0,
    zobowiazania_dostawy_uslugi: 10 }) },
});

/** Raport `/finanse`: trzy inne szpitale i ten sam szpital „111” (pomijany w porównaniu). */
export const financeReportFixture: FinanceReport = {
  levels: ["I stopnia", "III stopnia"], years: ["2025"], latest: "2025",
  hospitals: [hospital("201", "I stopnia", -0.05, 0.5), hospital("202", "III stopnia", 0.01, 1.2), hospital("203", "III stopnia", -0.02, 0.8), hospital("111", "III stopnia", 0.5, 9)],
};
