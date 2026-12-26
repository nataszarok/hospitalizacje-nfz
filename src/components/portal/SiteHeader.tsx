"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "@/components/BrandMark";
import {
  DASHBOARD_HREFS, DASHBOARD_TAB_NAVIGATE_EVENT, HOSPITAL_EXPLORER_PATH, HOSPITAL_VIEW_CHANGED_EVENT, HOSPITAL_VIEW_NAVIGATE_EVENT,
  hospitalNavigationFromHref, navigationFromDashboardHref, type DashboardNavigation, type HospitalNavigation,
} from "@/lib/dashboardNavigation";
import { PortalIcon } from "@/components/portal/PortalIcon";
import { SearchBox } from "@/components/search/SearchBox";
import { ThemeToggle } from "@/components/portal/ThemeToggle";
import { SITE_NAME, SITE_SOCIAL } from "@/lib/site";
import styles from "./SiteHeader.module.css";

type MenuLink = { label: string; href: string; active: string; children?: undefined };
type MenuGroup = { label: string; active: string; children: readonly { label: string; href: string; note: string }[]; href?: undefined };

/** Bieżąca pozycja listy: najdłuższy adres, którym zaczyna się ścieżka (adres zagnieżdżony należy do najdłuższego pasującego, nie do krótszego). */
export function groupPage(children: readonly { href: string }[], pathname: string): string | null {
  const matches = children.filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
  return matches.sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;
}

const links: readonly (MenuLink | MenuGroup)[] = [
  // Bez pozycji „Start”: na stronę główną prowadzi znak marki (miejsce dla przełącznika trybu nocnego).
  // Rozwijane pozycje: raporty przeglądowe (hospitalizacje i finanse szpitali) oraz strony działu „Szpitale”.
  { label: "Przegląd", active: "summary", children: [
    { label: "Hospitalizacje", href: DASHBOARD_HREFS.summary, note: "Liczby, grupy JGP, zgony, kwoty NFZ" },
    { label: "Finanse szpitali", href: DASHBOARD_HREFS.finance, note: "Wynik, koszty, zobowiązania, płynność" },
  ] },
  { label: "Grupy JGP", href: "/jgp", active: "groups" },
  { label: "Eksplorator JGP", href: DASHBOARD_HREFS.trend, active: "analyses" },
  { label: "Szpitale", active: "hospitals", children: [
    { label: "Mapa i lista szpitali", href: DASHBOARD_HREFS.hospitals, note: "Położenie, liczby, karty szpitali" },
    { label: "Mapa oddziałów", href: DASHBOARD_HREFS.wardMap, note: "Dojazd i symulacja zamknięcia" },
  ] },
  // „Porównania” (DASHBOARD_HREFS.comparison, sekcja "compare") na razie ukryte w menu; strona działa pod swoim adresem.
  { label: "Artykuły", href: DASHBOARD_HREFS.articles, active: "articles" },
  { label: "O danych", href: DASHBOARD_HREFS.methodology, active: "about" },
  // Wesprzyj: profil projektu na Suppi (strona zewnętrzna, jak w menu zarobkilekarzy.pl).
  { label: "Wesprzyj", href: SITE_SOCIAL.suppi.href, active: "support" },
];

const isExternalHref = (href: string) => /^https?:\/\//.test(href);

/** Sekcje bez pozycji w menu: na ich stronach aktywna jest pozycja nadrzędna (porównanie szpitali → Szpitale). */
const HIDDEN_SECTIONS: Record<string, string> = { compare: "hospitals" };

function sectionForPath(pathname: string) {
  if (pathname === "/") return "start";
  if (pathname.startsWith("/hospitalizacje") || pathname.startsWith(DASHBOARD_HREFS.finance)) return "summary";
  if (pathname.startsWith("/jgp")) return "groups";
  if (pathname.startsWith("/analizy")) return "analyses";
  // Strona porównania szpitali (dawny eksplorator szpitali: został sam widok Porównanie).
  if (pathname.startsWith(HOSPITAL_EXPLORER_PATH)) return "compare";
  if (pathname.startsWith("/szpitale")) return "hospitals";
  if (pathname.startsWith(DASHBOARD_HREFS.articles)) return "articles";
  if (pathname.startsWith("/o-danych")) return "about";
  return "";
}

// Na tej samej stronie (/analizy, porównanie szpitali) zmiana widoku idzie zdarzeniem, bez przeładowania — filtry zostają.
// Eksplorator ma jedną pozycję w menu; widoki wybiera się w nim samym.
function navigateInsidePage(event: React.MouseEvent<HTMLAnchorElement>, pathname: string, href: string) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const analysis = pathname === "/analizy" ? navigationFromDashboardHref(href) : null;
  const hospital = pathname === HOSPITAL_EXPLORER_PATH ? hospitalNavigationFromHref(href) : null;
  if (analysis) {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent<DashboardNavigation>(DASHBOARD_TAB_NAVIGATE_EVENT, { detail: analysis }));
  } else if (hospital) {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent<HospitalNavigation>(HOSPITAL_VIEW_NAVIGATE_EVENT, { detail: hospital }));
  }
}

export function SiteHeader() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [currentSection, setCurrentSection] = useState<string>("");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  // Rozwinięta grupa menu zamyka się po kliknięciu poza menu i klawiszem Esc.
  useEffect(() => {
    if (!openGroup) return;
    const onPointer = (event: PointerEvent) => { if (!navRef.current?.contains(event.target as Node)) setOpenGroup(null); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpenGroup(null); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [openGroup]);
  const headerRef = useRef<HTMLElement>(null);

  // Wysokość nagłówka w `--atlas-header-height`: przypięte elementy stron (np. nagłówek tabeli) stają pod nim.
  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver === "undefined") return;
    const sync = () => document.documentElement.style.setProperty("--atlas-header-height", `${Math.floor(header.getBoundingClientRect().height)}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  // Strony są właścicielami swojego stanu; nagłówek tylko odzwierciedla aktywną sekcję i widok.
  useEffect(() => {
    const syncNavigation = () => {
      setIsOpen(false);
      setSearchOpen(false);
      setOpenGroup(null);
      setCurrentSection(sectionForPath(pathname));
    };
    syncNavigation();
    const onHospitalChange = (event: Event) => {
      if ((event as CustomEvent<HospitalNavigation>).detail.view === "comparison") setCurrentSection("compare");
    };
    window.addEventListener("popstate", syncNavigation);
    window.addEventListener("hashchange", syncNavigation);
    window.addEventListener(HOSPITAL_VIEW_CHANGED_EVENT, onHospitalChange);
    return () => {
      window.removeEventListener("popstate", syncNavigation);
      window.removeEventListener("hashchange", syncNavigation);
      window.removeEventListener(HOSPITAL_VIEW_CHANGED_EVENT, onHospitalChange);
    };
  }, [pathname]);

  const section = currentSection || sectionForPath(pathname);
  const current = HIDDEN_SECTIONS[section] ?? section;

  return <header ref={headerRef} className={styles.header}>
    <div className={styles.inner}>
      <Link className={styles.brand} href="/" onClick={() => { setIsOpen(false); setCurrentSection("start"); }} aria-label={`${SITE_NAME} — strona główna`}>
        <span className={styles.brandSymbol}><BrandMark /></span>
        <span className={styles.brandText}>{SITE_NAME}</span>
      </Link>
      <nav ref={navRef} id="portal-navigation" className={`${styles.nav} ${isOpen ? styles.navOpen : ""}`} aria-label="Nawigacja portalu">
        {links.map(({ href, label, active, children }) => children ? <div key={active} className={styles.group}>
          <button
            type="button"
            className={`${styles.link} ${styles.groupButton} ${current === active ? styles.linkActive : ""}`}
            aria-expanded={openGroup === active}
            aria-controls={`menu-${active}`}
            onClick={() => setOpenGroup((open) => open === active ? null : active)}
          >{label}<PortalIcon name="chevron" size={16} className={styles.groupChevron} /></button>
          <div id={`menu-${active}`} className={`${styles.groupMenu} ${openGroup === active ? styles.groupMenuOpen : ""}`}>
            {children.map((child) => <Link
              key={child.href}
              href={child.href}
              className={`${styles.groupLink} ${child.href === groupPage(children, pathname) ? styles.groupLinkActive : ""}`}
              aria-current={child.href === groupPage(children, pathname) ? "page" : undefined}
              onClick={() => { setIsOpen(false); setOpenGroup(null); setCurrentSection(active); }}
            >{child.label}<small>{child.note}</small></Link>)}
          </div>
        </div> : isExternalHref(href) ? <a key={active} href={href} className={styles.link}>{label}</a> : <Link
          key={active}
          href={href}
          className={`${styles.link} ${current === active ? styles.linkActive : ""}`}
          aria-current={current === active ? "page" : undefined}
          onClick={(event) => {
            setIsOpen(false);
            navigateInsidePage(event, pathname, href);
            setCurrentSection(active);
          }}
        >{label}</Link>)}
      </nav>
      <div className={styles.end}>
        {/* Ten sam nagłówek na każdej stronie: pole wyszukiwania także na głównej (obok pola w hero). */}
        <div className={styles.searchInline}><SearchBox variant="header" /></div>
        <button
          type="button"
          className={styles.searchButton}
          aria-label={searchOpen ? "Zamknij wyszukiwarkę" : "Szukaj"}
          aria-expanded={searchOpen}
          aria-controls="header-search"
          onClick={() => { setSearchOpen((open) => !open); setIsOpen(false); }}
        ><PortalIcon name={searchOpen ? "close" : "search"} size={20} /></button>
        <ThemeToggle />
        <button type="button" className={styles.menuButton} aria-label={isOpen ? "Zamknij menu" : "Otwórz menu"} aria-expanded={isOpen} aria-controls="portal-navigation" onClick={() => setIsOpen((open) => !open)}><PortalIcon name={isOpen ? "close" : "menu"} size={22} /></button>
      </div>
    </div>
    {searchOpen ? <div id="header-search" className={styles.searchPanel}><SearchBox variant="header" autoFocus onNavigate={() => setSearchOpen(false)} /></div> : null}
  </header>;
}
