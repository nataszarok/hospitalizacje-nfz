import Link from "next/link";
import { PageHeader } from "@/components/portal/PageHeader";
import { ARTICLES_PATH } from "@/lib/articles";
import { controlDays, controlsText, formatDay, type ControlItem, type ControlUpdateData } from "@/lib/controlUpdate";
import { formatPln, plnScale } from "@/lib/formatters";
import { ArticleToc } from "./ArticleToc";
import { ControlUpdateTable, type ControlRow } from "./ControlUpdateTable";
import styles from "./Article.module.css";
import own from "./ControlUpdate.module.css";

const TOC = [
  { id: "wstep", label: "Wstęp" },
  { id: "rodzaje", label: "Rodzaje nieprawidłowości" },
  { id: "zestawienie", label: "Zestawienie kontroli" },
  { id: "podsumowania", label: "Podsumowania kontroli" },
  { id: "zrodla", label: "Źródła i metoda" },
];

const count = (value: number) => value.toLocaleString("pl-PL");
const NO_ADDRESS = "adres niejawny";

/** Mediana kwot: wybiera wspólną jednostkę kolumny tabeli (DESIGN.md 3.1, punkt 3 — liczba ≥ 1 dla większości wierszy). */
function medianAmount(controls: readonly ControlItem[]): number {
  const sorted = controls.map((control) => control.amount).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Suma wcześniejszych skutków: kwoty poniżej 1 tys. zł słowami, bo „0 tys. zł” wygląda jak brak skutków (DESIGN.md 3.1). */
export const historyAmount = (value: number) => value <= 0 ? "brak" : value < 1000 ? "poniżej 1 tys. zł" : formatPln(value);

/** „pozytywna z nieprawidłowościami” pod powodem; ocena negatywna jest domyślna i nie ma dopisku. */
const gradeNote = (grade: string) => grade === "negatywna" ? undefined : `ocena: ${grade}`;

/**
 * Artykuł-zestawienie nowych kontroli NFZ: wstęp, kwoty według rodzaju nieprawidłowości, tabela (nazwa, czas, powód, kwota)
 * i podsumowania. Wiersz tabeli prowadzi do podsumowania; podsumowanie wskazuje podobne kontrole w zestawieniu,
 * wcześniejsze kontrole o podobnym temacie i wcześniejsze kontrole tego samego podmiotu.
 */
export function ControlUpdateArticle({ data, title, kicker }: { data: ControlUpdateData; title: string; kicker: string }) {
  const { controls, groups, editions } = data;
  const top = controls[0];
  const positive = controls.length - data.negative;
  const groupOf = new Map(groups.map((group) => [group.id, group]));
  const tableScale = plnScale([medianAmount(controls)]);
  const barScale = plnScale(groups.map((group) => group.amount));
  const maxGroup = groups[0]?.amount ?? 1;
  const largest = (id: string) => groupOf.get(id)?.controls.length ?? 0;

  const rows: ControlRow[] = controls.map((control) => {
    const group = groupOf.get(control.group)!;
    return {
      anchor: control.anchor, label: control.label, city: control.city ?? NO_ADDRESS,
      group: group.id, groupName: group.name, groupSize: group.controls.length,
      period: `${formatDay(control.start)} – ${formatDay(control.end)}`, days: `${count(controlDays(control.start, control.end))} dni`,
      reason: control.reason, note: gradeNote(control.grade), amount: tableScale.format(control.amount),
    };
  });

  return <main>
    <PageHeader
      eyebrow={<><Link href={ARTICLES_PATH}>Artykuły</Link> · {kicker}</>}
      title={title}
      lead={<p>{controlsText(controls.length)} dodanych do rejestru wyników kontroli NFZ. Zakończyły się między {formatDay(data.endFrom)} a {formatDay(data.endTo)}.</p>}
      kpis={[
        { label: "Nowe kontrole", value: count(controls.length), unit: "kontroli", note: `${count(editions.before)} → ${count(editions.after)} w rejestrze` },
        { label: "Skutki finansowe", value: formatPln(data.amount), unit: "razem", note: "wykazane przez NFZ" },
        { label: "Oceny negatywne", value: count(data.negative), unit: "negatywnych", note: `${positive} pozytywne z nieprawidłowościami` },
        { label: "Najwyższa kwota", value: formatPln(top.amount), unit: "najwyższa kwota", note: top.label },
      ]}
    />

    <div className={styles.layout}>
      <ArticleToc items={TOC} />

      <article className={`${styles.article} ${own.article}`}>
        <section id="wstep" aria-label="Wstęp">
          <p className={styles.lede}>
            W grudniowym wydaniu rejestru wyników kontroli NFZ przybyło {controlsText(controls.length)}. {data.negative} z nich ma ocenę
            negatywną. Skutki finansowe tych kontroli to razem {formatPln(data.amount)}.
          </p>
          <p>
            Najwyższą kwotę, {formatPln(top.amount)}, wykazała kontrola w {top.label} ({top.reason.toLocaleLowerCase("pl-PL")}).
            Najwięcej kontroli dotyczy szpitali z sieci PSZ: NFZ zarzucał im rozliczanie hospitalizacji w niewłaściwych grupach JGP
            ({controlsText(largest("psz"))}) i osobne rozliczanie powtórnych pobytów przed upływem 14 dni ({controlsText(largest("pobyty"))} z tej samej serii).
          </p>
          <p>
            Kontrole recept dotyczą głównie leków GLP-1 (semaglutyd, dulaglutyd) przepisywanych poza wskazaniami refundacyjnymi,
            opioidów i leków recepturowych. W aptekach NFZ najczęściej wskazywał, że leki bardzo silnie działające wydawał technik farmaceutyczny,
            a nie magister farmacji. Wcześniejsze wpisy rejestru się nie zmieniły.
          </p>
          <p className={styles.note}>
            Kwota to skutki finansowe kontroli wykazane przez NFZ, nie potwierdzona wpłata.
          </p>
        </section>

        <section id="rodzaje" aria-labelledby="rodzaje-h">
          <h2 id="rodzaje-h">Rodzaje nieprawidłowości</h2>
          <p>Podobne kontrole tworzą jedną grupę. Grupa jest też w tabeli i w każdym podsumowaniu.</p>
          <span className={own.barUnit}>Skutki finansowe ({barScale.unit})</span>
          <ul className={own.bars} aria-label="Skutki finansowe nowych kontroli według rodzaju nieprawidłowości">
            {groups.map((group) => <li key={group.id}>
              <span>{group.name} <span className={own.barCount}>· {controlsText(group.controls.length)}</span></span>
              <span className={own.barValue}>{barScale.format(group.amount)}</span>
              <span className={own.barTrack} aria-hidden><span className={own.barFill} style={{ width: `${(group.amount / maxGroup) * 100}%` }} /></span>
            </li>)}
          </ul>
        </section>

        <section id="zestawienie" aria-labelledby="zestawienie-h">
          <h2 id="zestawienie-h">Zestawienie kontroli</h2>
          <p>Kliknij wiersz, żeby przejść do podsumowania kontroli. Filtr nad tabelą pokazuje tylko kontrole podobne do siebie.</p>
          <ControlUpdateTable rows={rows} unit={tableScale.unit}
            filters={groups.map((group) => ({ id: group.id, name: group.name, count: group.controls.length }))} />
        </section>

        <section id="podsumowania" aria-labelledby="podsumowania-h">
          <h2 id="podsumowania-h">Podsumowania kontroli</h2>
          <ol className={own.summaries}>
            {controls.map((control) => {
              const group = groupOf.get(control.group)!;
              const similar = group.controls.filter((other) => other !== control);
              return <li key={control.id} id={control.anchor} className={own.summary}>
                <div className={own.summaryHead}>
                  <h3>{control.label}</h3>
                  <span className={own.amount}>{formatPln(control.amount)}</span>
                </div>
                <p className={own.meta}>
                  {control.city ?? NO_ADDRESS} · {formatDay(control.start)} – {formatDay(control.end)} ({count(controlDays(control.start, control.end))} dni) · ocena {control.grade}
                </p>
                <p>{control.summary}</p>
                <p className={own.label}>Temat kontroli</p>
                <p className={own.findings}>{control.topic}.</p>
                <p className={own.label}>Stwierdzone nieprawidłowości</p>
                <ul className={own.findings}>{control.findings.map((finding) => <li key={finding}>{finding}</li>)}</ul>
                <div className={own.similar}>
                  <p>
                    <b>{group.name}.</b>{" "}
                    {similar.length
                      ? <>Podobne w zestawieniu: {similar.map((other, i) => <span key={other.id}>{i > 0 ? ", " : null}<a href={`#${other.anchor}`}>{other.label}</a> ({formatPln(other.amount)})</span>)}.</>
                      : "Jedyna taka kontrola w zestawieniu."}
                  </p>
                  <p>
                    Wcześniej w rejestrze: {controlsText(group.history.count)} o podobnym temacie
                    {group.history.count ? <>, razem {formatPln(group.history.amount)}, {count(group.history.negative)} z oceną negatywną</> : null}.
                  </p>
                  {control.historyCount && control.historyLast ? <p>
                    Ten podmiot (ten sam REGON) miał wcześniej {controlsText(control.historyCount)}; ostatnia zakończyła się {formatDay(control.historyLast)}.
                    Skutki finansowe razem: {historyAmount(control.historyAmount)}.
                  </p> : null}
                </div>
                <p className={own.ids}>{control.fullName} · {control.id} · {control.unit}</p>
                <a className={own.back} href="#zestawienie">↑ Wróć do zestawienia</a>
              </li>;
            })}
          </ol>
        </section>

        <footer id="zrodla" className={styles.sources} aria-labelledby="zrodla-h">
          <h2 id="zrodla-h">Źródła i metoda</h2>
          <ul>
            <li>NFZ, „Szczegółowe informacje o wynikach kontroli przeprowadzonych przez Departament Kontroli Narodowego Funduszu Zdrowia” (BIP NFZ),
              arkusz w układzie z zarządzenia 122/2022/DK. Porównanie wydania z listopada i grudnia 2026 r. po numerze postępowania kontrolnego.</li>
            <li>Grupy podobnych kontroli, krótkie nazwy, powody i podsumowania: opracowanie funduszdanych.pl na podstawie tematu, zakresu,
              stwierdzonych nieprawidłowości i zaleceń pokontrolnych.</li>
            <li>Wcześniejsze kontrole o podobnym temacie: dopasowanie słów w temacie i zakresie kontroli w całym rejestrze ({count(editions.after)} kontroli,
              skutki razem {formatPln(editions.amountAfter)}). To liczby przybliżone: mogą obejmować kontrole o szerszym zakresie.
              Wcześniejsze kontrole podmiotu: ten sam numer REGON.</li>
            <li>Kontrole osób uprawnionych do wystawiania recept podajemy bez imienia i nazwiska.</li>
          </ul>
        </footer>
      </article>
    </div>
  </main>;
}
