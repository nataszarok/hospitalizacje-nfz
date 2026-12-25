import styles from "./ProceduralBadge.module.css";

/**
 * Plakietka grupy JGP zabiegowej (w katalogu NFZ nazwa kończy się „*”). Stoi przy kodzie albo nazwie grupy w tabelach;
 * grupa zachowawcza nie ma plakietki (brak plakietki = zachowawcza, objaśnienie w „?” tabeli).
 */
export function ProceduralBadge() {
  return <span className={styles.badge} title="Grupa zabiegowa: w katalogu NFZ oznaczona „*”">zabiegowa</span>;
}
