import { CellTip } from "@/components/CellTip";
import { formatPln } from "@/lib/formatters";
import { payShareText } from "@/lib/hospitalFinance";
import styles from "./HospitalFinance.module.css";

/** Ryczałt i za wykonanie: pasek dwóch części i oba udziały słowami. */
export function PayShare({ paid, total }: { paid: number; total: number }) {
  const share = total ? (paid / total) * 100 : 0;
  // Telefon: sam pasek (tekst znika w wąskiej tabeli, DESIGN.md 7.1); dotknięcie otwiera arkusz z udziałami i kwotami.
  return <CellTip title="Ryczałt / za wykonanie" lines={[payShareText(share), `Ryczałt: ${formatPln(total - paid)}`, `Za wykonanie: ${formatPln(paid)}`]}>
    <span className={styles.split} role="img" aria-label={payShareText(share)}><i style={{ width: `${100 - share}%` }} /><i style={{ width: `${share}%` }} /></span>
    <span className={styles.shareText} aria-hidden>{payShareText(share)}</span>
  </CellTip>;
}
