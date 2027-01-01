/** Zapis zakładki „Umowa NFZ” i okien karty szpitala: nazwy zapłaty poza ryczałtem i kwoty w mln zł. */

/** NFZ płaci osobno za leczenie każdej osoby (grupy JGP poza ryczałtem). Bez „za pobyt”: czytelnik nie wie, o jaki pobyt chodzi. */
export const PAY_WORDS = { Each: "Za każdego pacjenta", each: "za każdego pacjenta", short: "za pacjenta", many: "za pacjentów" } as const;

const MLN = 1_000_000;
/** Kwota w mln zł; niezerowa, która zaokrągla się do zera — „<0,01” albo „<0,1”. */
function mln(value: number, digits: number): string {
  const text = (value / MLN).toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace("-", "−");
  return value > 0 && !/[1-9]/.test(text) ? `<${text.replace(/0$/, "1")}` : text;
}

/** Zapis kwot w oknach: `text` — kwota w zdaniu, `column` — kolumna tabeli (jednostka w nagłówku). */
export interface DialogMoney { text: (value: number) => string; column: (values: readonly number[]) => { unit: string; format: (value: number) => string } }

/** W oknach zawsze mln zł: jedna jednostka od największej do najmniejszej kwoty. */
export const dialogMoney: DialogMoney = {
  text: (value) => `${mln(value, value >= 100 * MLN ? 0 : value >= 10 * MLN ? 1 : 2)} mln zł`,
  column: (values) => {
    const digits = Math.max(0, ...values) >= 100 * MLN ? 1 : 2;
    return { unit: "mln zł", format: (value) => mln(value, digits) };
  },
};

/** Zmiana kwoty między latami: wzrost co najmniej 1,1 raza jako „5,7×”, mniejszy wzrost i każdy spadek w procentach („spadły” + „o 40%”). */
export function changeText(from: number, to: number): { verb: string; amount: string | null } {
  const ratio = to / from, percent = Math.round(Math.abs(ratio - 1) * 100);
  if (!percent) return { verb: "prawie się nie zmieniły", amount: null };
  if (ratio >= 1.1) return { verb: "wzrosły", amount: `${ratio.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×` };
  return { verb: ratio > 1 ? "wzrosły" : "spadły", amount: `o ${percent}%` };
}
