import Link from "next/link";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { CONTENT_LICENSE, LICENSE_PATH } from "@/lib/license";
import { SITE_NAME, SITE_SOCIAL } from "@/lib/site";
import styles from "./SiteFooter.module.css";

type FooterLink = { label: string; href: string };

/** Kolumny stopki. Link zewnętrzny (http…) otwiera się w nowej karcie. */
export const FOOTER_COLUMNS: readonly { title: string; links: readonly FooterLink[] }[] = [
  { title: "Serwis", links: [
    { label: "Hospitalizacje", href: DASHBOARD_HREFS.summary },
    { label: "Finanse szpitali", href: DASHBOARD_HREFS.finance },
    { label: "Grupy JGP", href: "/jgp" },
    { label: "Eksplorator JGP", href: DASHBOARD_HREFS.trend },
    { label: "Szpitale", href: DASHBOARD_HREFS.hospitals },
    { label: "Artykuły", href: DASHBOARD_HREFS.articles },
  ] },
  { title: "Projekt", links: [
    { label: "O danych", href: DASHBOARD_HREFS.methodology },
    SITE_SOCIAL.github,
  ] },
  { title: "Społeczność", links: [SITE_SOCIAL.x, SITE_SOCIAL.youtube, SITE_SOCIAL.suppi] },
];

const isExternal = (href: string) => /^https?:\/\//.test(href);

/** Stopka portalu (w `layout.tsx`, na każdej stronie): opis, kolumny linków, profile projektu (X, YouTube, GitHub, Suppi), licencja treści. */
export function SiteFooter() {
  return <footer className={styles.footer}>
    <div className={styles.inner}>
      <div className={styles.top}>
        <div className={styles.about}>
          <Link className={styles.brand} href="/">{SITE_NAME}</Link>
          <p>Portal o publicznej ochronie zdrowia w Polsce. Liczby z otwartych danych NFZ<span className={styles.aboutMore}>, dla pacjentów, dziennikarzy i wszystkich, którzy płacą składkę</span>.</p>
        </div>
        {FOOTER_COLUMNS.map((column) => <nav key={column.title} className={styles.column} aria-label={column.title}>
          <h2>{column.title}</h2>
          <ul>
            {column.links.map((link) => <li key={link.href}>
              {isExternal(link.href)
                ? <a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>
                : <Link href={link.href}>{link.label}</Link>}
            </li>)}
          </ul>
        </nav>)}
      </div>
      <div className={styles.bottom}>
        <span>© {SITE_NAME}</span>
        <span>
          Dane i opracowania: <a href={CONTENT_LICENSE.href} target="_blank" rel="license noopener noreferrer">{CONTENT_LICENSE.name}</a>,
          chyba że napisano inaczej. <Link href={LICENSE_PATH}>Zasady i wyjątki</Link>
        </span>
      </div>
    </div>
  </footer>;
}
