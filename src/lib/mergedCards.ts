import type { HospitalContractsFile } from "@/lib/hospitalFinance";
import type { HospitalPaymentFile } from "@/lib/hospitalPage";

// Karta łącząca świadczeniodawców jednego podmiotu (`MERGED_CARD_KEYS`): pliki danych mają ich osobno, karta sumuje.

/** Wspólny słownik wielu plików: dodaje wpis raz (klucz `id`) i zwraca jego indeks. */
function dictionary<T>(id: (item: T) => string) {
  const items: T[] = [];
  const indexes = new Map<string, number>();
  return {
    items,
    add(item: T) {
      const key = id(item);
      let index = indexes.get(key);
      if (index === undefined) { index = items.length; indexes.set(key, index); items.push(item); }
      return index;
    },
  };
}

/** Suma wierszy o tych samych indeksach; wartość jest w ostatniej kolumnie. */
function sumRows<R extends number[]>(rows: R[]): R[] {
  const sums = new Map<string, R>();
  for (const row of rows) {
    const key = row.slice(0, -1).join("|");
    const sum = sums.get(key);
    if (sum) sum[sum.length - 1] += row[row.length - 1]; else sums.set(key, [...row] as R);
  }
  return [...sums.values()];
}

const present = <T,>(files: (T | null | undefined)[]) => files.filter((file): file is T => file != null);
const allYears = (files: { years: string[] }[]) => [...new Set(files.flatMap((file) => file.years))].sort();

/** Rozliczenia według zakresów umowy: ten sam zakres i ta sama grupa JGP u obu świadczeniodawców to jeden wiersz. */
export function mergePayments(list: (HospitalPaymentFile | null | undefined)[]): HospitalPaymentFile | null {
  const files = present(list);
  if (files.length < 2) return files[0] ?? null;
  const years = allYears(files);
  const scopes = dictionary<[string, string]>(([code]) => code);
  const codes = dictionary<string>((code) => code);
  const hosp: HospitalPaymentFile["hosp"] = [], value: HospitalPaymentFile["value"] = [], jgp: NonNullable<HospitalPaymentFile["jgp"]> = [];
  for (const file of files) {
    const year = file.years.map((item) => years.indexOf(item));
    const scope = file.scopes.map(scopes.add);
    const code = (file.codes ?? []).map(codes.add);
    for (const [y, s, paid, amount] of file.hosp) hosp.push([year[y], scope[s], paid, amount]);
    for (const [y, s, paid, amount] of file.value) value.push([year[y], scope[s], paid, amount]);
    for (const [y, s, paid, c, amount] of file.jgp ?? []) jgp.push([year[y], scope[s], paid, code[c], amount]);
  }
  return { years, scopes: scopes.items, hosp: sumRows(hosp), value: sumRows(value), codes: codes.items, jgp: sumRows(jgp) };
}

/** Umowy: każda umowa zostaje osobno, wspólny jest słownik produktów. */
export function mergeContracts(list: (HospitalContractsFile | null | undefined)[]): HospitalContractsFile | null {
  const files = present(list);
  if (files.length < 2) return files[0] ?? null;
  const years = allYears(files);
  const products = dictionary<[string, string]>(([code]) => code);
  const agreements: HospitalContractsFile["agreements"] = [], plans: HospitalContractsFile["plans"] = [];
  for (const file of files) {
    const offset = agreements.length;
    const product = file.products.map(products.add);
    for (const [y, ...rest] of file.agreements) agreements.push([years.indexOf(file.years[y]), ...rest]);
    for (const [agreement, p, units, price] of file.plans) plans.push([agreement + offset, product[p], units, price]);
  }
  return { years, agreements, products: products.items, plans };
}
