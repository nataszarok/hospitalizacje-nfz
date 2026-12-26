import Link from "next/link";
import type { ReactNode } from "react";
import styles from "@/components/jgp/JgpCatalog.module.css";
import own from "./HospitalCatalog.module.css";
import { DASHBOARD_HREFS, WARD_MAP_PATH } from "@/lib/dashboardNavigation";

export type HospitalTab = "map" | "list" | "wards";

/**
 * Zakładki działu „Szpitale”: mapa szpitali i lista (`/szpitale`) oraz mapa oddziałów (`/szpitale/mapa`), wspólne dla obu stron.
 * `active`: `null` = katalog przed odczytem szerokości okna (zakładkę wyróżnia wtedy CSS, `autoTab…`).
 * `onSelect`: katalog zmienia widok bez zmiany strony; bez niego (mapa oddziałów) zakładki katalogu są linkami.
 */
export function HospitalTabs({ active, count, onSelect }: { active: HospitalTab | null; count?: string; onSelect?: (tab: "map" | "list") => void }) {
  const catalogTab = (tab: "map" | "list", label: ReactNode, auto: string) => onSelect
    ? <button type="button" className={`${styles.tab} ${own.tabButton} ${active === tab ? styles.tabActive : active === null ? auto : ""}`} role="tab" aria-selected={active === tab} onClick={() => onSelect(tab)}>{label}</button>
    : <Link className={`${styles.tab} ${own.tabLink}`} role="tab" aria-selected={false} href={`${DASHBOARD_HREFS.hospitals}?widok=${tab === "map" ? "mapa" : "lista"}`}>{label}</Link>;
  return <div className={styles.tabs} role="tablist" aria-label="Szpitale: widoki">
    {catalogTab("map", "Mapa szpitali", own.autoTabMap)}
    {catalogTab("list", <>Lista{count ? <> <small>{count}</small></> : null}</>, own.autoTabList)}
    <Link className={`${styles.tab} ${own.tabLink} ${active === "wards" ? styles.tabActive : ""}`} role="tab" aria-selected={active === "wards"} href={WARD_MAP_PATH}>Mapa oddziałów</Link>
  </div>;
}
