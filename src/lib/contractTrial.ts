import { FINANCE_GROUPS } from "@/lib/hospitalFinance";
import { formatPln, plnScale } from "@/lib/formatters";

/**
 * Próba nowych opisów karty szpitala (sposób zapłaty NFZ, kwoty w oknach, tabela sekcji, lista oddziałów): na razie szpitale w Koszalinie i Kłobucku.
 * Po akceptacji: usuń ten warunek i dawne warianty (szukaj `isContractTrial`).
 */
const TRIAL_KEYS: ReadonlySet<string> = new Set(["16|6691044410", "12|5741778741"]);
export const isContractTrial = (key: string) => TRIAL_KEYS.has(key);

/** Nazwy zapłaty poza ryczałtem: „za każdego pacjenta” (próba) albo „za każdy pobyt”. */
export interface PayWords { groups: readonly string[]; Each: string; each: string; short: string; many: string }
const STAY: PayWords = { groups: FINANCE_GROUPS, Each: "Za każdy pobyt", each: "za każdy pobyt", short: "za pobyt", many: "za pobyty" };
const PATIENT: PayWords = {
  groups: FINANCE_GROUPS.map((name) => name.replace("Za każdy pobyt", "Za każdego pacjenta")),
  Each: "Za każdego pacjenta", each: "za każdego pacjenta", short: "za pacjenta", many: "za pacjentów",
};
export const payWords = (key: string): PayWords => isContractTrial(key) ? PATIENT : STAY;

const MLN = 1_000_000;
/** Kwota w mln zł; niezerowa, która zaokrągla się do zera — „<0,01” albo „<0,1”. */
function mln(value: number, digits: number): string {
  const text = (value / MLN).toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace("-", "−");
  return value > 0 && !/[1-9]/.test(text) ? `<${text.replace(/0$/, "1")}` : text;
}

/** Zapis kwot w oknach: `text` — kwota w zdaniu, `column` — kolumna tabeli (jednostka w nagłówku). */
export interface DialogMoney { text: (value: number) => string; column: (values: readonly number[]) => { unit: string; format: (value: number) => string } }

/** Próba: w oknach zawsze mln zł, jedna jednostka od największej do najmniejszej kwoty. */
const MLN_MONEY: DialogMoney = {
  text: (value) => `${mln(value, value >= 100 * MLN ? 0 : value >= 10 * MLN ? 1 : 2)} mln zł`,
  column: (values) => {
    const digits = Math.max(0, ...values) >= 100 * MLN ? 1 : 2;
    return { unit: "mln zł", format: (value) => mln(value, digits) };
  },
};
const SCALE_MONEY: DialogMoney = {
  text: formatPln,
  column: (values) => {
    const scale = plnScale(values);
    // Niezerowa, która zaokrągla się do zera — „<0,1” (albo „<1”), nie „0,0”.
    return { unit: scale.unit, format: (value) => {
      const text = scale.format(value);
      return value > 0 && /^[0,]+$/.test(text) ? `<${text.replace(/0$/, "1")}` : text;
    } };
  },
};
export const dialogMoney = (key: string): DialogMoney => isContractTrial(key) ? MLN_MONEY : SCALE_MONEY;
