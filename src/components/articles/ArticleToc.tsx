import styles from "./Article.module.css";

export interface ArticleTocItem { id: string; label: string }

/**
 * Spis treści artykułu (DESIGN.md 7.2). Szeroki ekran: przyklejona lista obok tekstu.
 * Do 1100 px: zwinięty `<details>` nad tekstem, żeby tekst zaczynał się na pierwszym ekranie telefonu.
 * Lista jest w HTML dwa razy; CSS pokazuje jedną wersję (bez JS, bez przesunięcia układu po załadowaniu).
 */
export function ArticleToc({ items, title = "W tym tekście", className }: {
  items: readonly ArticleTocItem[];
  /** Nagłówek listy, np. „W tym raporcie” (raport z wykresami w tym samym układzie). */
  title?: string;
  /** Dodatkowa klasa (np. spis w przyklejonej kolumnie strony, która sama jest przyklejona). */
  className?: string;
}) {
  const list = <ol>{items.map((item) => <li key={item.id}><a href={`#${item.id}`}>{item.label}</a></li>)}</ol>;
  return <nav className={`${styles.toc} ${className ?? ""}`} aria-label="Spis treści">
    <div className={styles.tocWide}>
      <span className={styles.tocTitle}>{title}</span>
      {list}
    </div>
    <details className={styles.tocNarrow}>
      <summary>{title} <span>{items.length} części</span></summary>
      {list}
    </details>
  </nav>;
}
