import { CellTip } from "@/components/CellTip";
import { dialogMoney, payWords } from "@/lib/contractTrial";
import { payShareText } from "@/lib/hospitalFinance";
import styles from "./HospitalFinance.module.css";

/** Ryczałt i zapłata poza ryczałtem: pasek dwóch części i oba udziały słowami. `hospital`: klucz szpitala (nazwy i zapis kwot). */
export function PayShare({ paid, total, hospital }: { paid: number; total: number; hospital: string }) {
  const words = payWords(hospital), money = dialogMoney(hospital);
  const share = total ? (paid / total) * 100 : 0;
  // Telefon: sam pasek (tekst znika w wąskiej tabeli, DESIGN.md 7.1); dotknięcie otwiera arkusz z udziałami i kwotami.
  return <CellTip title={`Ryczałt / ${words.short}`} lines={[payShareText(share, words.short), `Ryczałt: ${money.text(total - paid)}`, `${words.Each}: ${money.text(paid)}`]}>
    <span className={styles.split} role="img" aria-label={payShareText(share, words.short)}><i style={{ width: `${100 - share}%` }} /><i style={{ width: `${share}%` }} /></span>
    <span className={styles.shareText} aria-hidden>{payShareText(share, words.short)}</span>
  </CellTip>;
}
