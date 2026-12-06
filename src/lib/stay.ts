import type { ProviderShareRow } from "@/lib/providerShare";
import type { StayRow } from "@/lib/types";

/**
 * Przedziały długości pobytu, których udział pokazuje widok „Czas hospitalizacji” (oś Y).
 * Bez wyboru: najkrótszy przedział z danych (pobyty „0 dni”) — wszystkie przedziały dałyby zawsze 100%.
 */
export function stayDurationsOrDefault(selected: readonly string[], available: readonly string[]): string[] {
  const allowed = new Set(available);
  const valid = selected.filter((value) => allowed.has(value));
  return valid.length ? available.filter((value) => valid.includes(value)) : available.slice(0, 1);
}

/** Podpis wybranych przedziałów w kolejności z danych, np. „0 dni” albo „0 dni, 1-2 dni”. */
export function stayDurationsLabel(durations: readonly string[]): string {
  return durations.join(", ");
}

/** Wiersz widoku na wiersz wspólnego wykresu udziału: część = pobyty z wybranych przedziałów, w dymku też pozostałe. */
export function stayShareRow(row: StayRow): ProviderShareRow {
  return {
    owNfz: row.owNfz, nip: row.nip, productCode: row.productCode, providerName: row.providerName, city: row.city,
    voivodeship: row.voivodeship, population: row.population, hospitalizations: row.hospitalizations,
    part: row.stayHospitalizations, details: [row.stayHospitalizations, row.hospitalizations - row.stayHospitalizations],
  };
}

/** Suma hospitalizacji i pobytów z wybranych przedziałów (pasek liczb). */
export function stayTotals(rows: readonly StayRow[]) {
  return rows.reduce((sum, row) => ({
    hospitalizations: sum.hospitalizations + row.hospitalizations,
    stayHospitalizations: sum.stayHospitalizations + row.stayHospitalizations,
  }), { hospitalizations: 0, stayHospitalizations: 0 });
}
