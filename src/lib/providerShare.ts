/**
 * Wiersz wykresu udziału u świadczeniodawców (punkt = świadczeniodawca albo świadczeniodawca × grupa JGP):
 * oś X = hospitalizacje, oś Y = udział części (`part`) w hospitalizacjach. Wspólny dla widoków
 * „Tryb przyjęcia” (część = przyjęcia nagłe) i „Czas hospitalizacji” (część = pobyty wybranej długości).
 */
export interface ProviderShareRow {
  owNfz: string;
  nip: string;
  productCode: string;
  providerName: string;
  city: string;
  voivodeship: string;
  population: number;
  hospitalizations: number;
  /** Licznik udziału (oś Y). */
  part: number;
  /** Liczby do dymku, w kolejności etykiet wykresu (`detailLabels`). */
  details: number[];
}

export type ProviderShareDisplayRow = ProviderShareRow & {
  productCodes: string[];
  hospitalizationsPer100k: number;
};

const per100k = (value: number, population: number) => population > 0 ? (value / population) * 100_000 : 0;

/** Jeden punkt na świadczeniodawcę: suma grup JGP. */
export function aggregateShareRowsByProvider(rows: readonly ProviderShareRow[]): ProviderShareDisplayRow[] {
  const grouped = new Map<string, ProviderShareDisplayRow>();
  rows.forEach((row) => {
    const key = `${row.owNfz}::${row.nip}`;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, { ...row, details: [...row.details], productCodes: [row.productCode], hospitalizationsPer100k: 0 });
      return;
    }
    existing.hospitalizations += row.hospitalizations;
    existing.part += row.part;
    row.details.forEach((value, index) => { existing.details[index] = (existing.details[index] ?? 0) + value; });
    if (!existing.productCodes.includes(row.productCode)) existing.productCodes.push(row.productCode);
  });
  return [...grouped.values()].map((row) => ({ ...row, hospitalizationsPer100k: per100k(row.hospitalizations, row.population) }));
}

/** Jeden punkt na świadczeniodawcę i grupę JGP. */
export function shareRowsPerJgp(rows: readonly ProviderShareRow[]): ProviderShareDisplayRow[] {
  return rows.map((row) => ({ ...row, productCodes: [row.productCode], hospitalizationsPer100k: per100k(row.hospitalizations, row.population) }));
}

/** Udział części w hospitalizacjach, %. */
export const sharePct = (row: Pick<ProviderShareRow, "hospitalizations" | "part">) =>
  row.hospitalizations > 0 ? (row.part / row.hospitalizations) * 100 : 0;

/** Średni udział wszystkich wierszy (ważony hospitalizacjami), % — linia „średnia” na wykresie. */
export function shareMeanPct(rows: readonly Pick<ProviderShareRow, "hospitalizations" | "part">[]) {
  const hospitalizations = rows.reduce((sum, row) => sum + row.hospitalizations, 0);
  return hospitalizations ? (rows.reduce((sum, row) => sum + row.part, 0) / hospitalizations) * 100 : 0;
}
