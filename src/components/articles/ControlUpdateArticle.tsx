import Link from "next/link";
import { PageHeader } from "@/components/portal/PageHeader";
import { ARTICLES_PATH } from "@/lib/articles";
import { controlDays, controlsText, formatDay, formatStudyPeriod, jgpTotals, type ControlItem, type ControlJgp, type ControlUpdateData } from "@/lib/controlUpdate";
import { formatPln } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import { hospitalHref, jgpProviderHref } from "@/lib/portalLinks";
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

/** Tabela zestawienia startuje zwinięta: kontrole z kwotą powyżej progu (zł). */
export const TABLE_THRESHOLD_PLN = 300_000;

const hospitalizationsText = (n: number) => `${count(n)} ${plural(n, "hospitalizacja", "hospitalizacje", "hospitalizacji")}`;

/** Link do karty grupy JGP z kontrolowanym szpitalem i rokiem rankingu (ostatni rok okresu objętego kontrolą). */
const jgpLink = (jgp: ControlJgp, code: string, year: string) => jgpProviderHref(code, jgp.provider, year);

/**
 * Rozliczenia JGP w podsumowaniu kontroli: kwota i hospitalizacje za okres objęty kontrolą w każdej grupie, linki do kart grup
 * w latach okresu (karta pokazuje kwotę całego roku) i udział skutków finansowych kontroli w tej kwocie.
 */
function JgpSettlements({ control, jgp }: { control: ControlItem; jgp: ControlJgp }) {
  const totals = jgpTotals(jgp);
  const share = totals.valuePln > 0 ? Math.round((control.amount / totals.valuePln) * 100) : null;
  return <div className={own.settlements}>
    <p className={own.label}>Rozliczenia szpitala w okresie objętym kontrolą</p>
    <ul className={own.findings}>
      {jgp.groups.map((group) => <li key={group.code}>
        <b>{group.code}</b>: {formatPln(group.valuePln)}, {hospitalizationsText(group.hospitalizations)}. Karta grupy:{" "}
        {group.years.map(([year, value], i) => <span key={year}>{i > 0 ? ", " : null}<Link href={jgpLink(jgp, group.code, year)}>{year}</Link>{group.years.length > 1 || jgp.estimated ? ` (${formatPln(value)})` : null}</span>)}.
      </li>)}
    </ul>
    <p>
      {jgp.groups.length > 1 ? <>Razem {formatPln(totals.valuePln)}, {hospitalizationsText(totals.hospitalizations)}. </> : null}
      {share !== null ? <>Skutki finansowe kontroli to {share < 1 ? "mniej niż 1" : count(share)}% tej kwoty.</> : null}
      {jgp.estimated ? " Okres obejmuje część roku: kwotę tego roku dzielimy według liczby hospitalizacji w miesiącach okresu." : null}
    </p>
  </div>;
}

/** Karta szpitala kontrolowanego podmiotu: pierwszy świadczeniodawca o tym REGON, który ma kartę; bez karty → null. */
export function controlHospitalHref(providers: readonly string[]): string | null {
  for (const key of providers) {
    const [ow, nip] = key.split("|");
    const href = hospitalHref(ow, nip);
    if (href) return href;
  }
  return null;
}

/** „pozytywna z nieprawidłowościami” pod powodem; ocena negatywna jest domyślna i nie ma dopisku. */
const gradeNote = (grade: string) => grade === "negatywna" ? undefined : `ocena: ${grade}`;

/**
 * Artykuł-zestawienie nowych kontroli NFZ: wstęp, kwoty według rodzaju nieprawidłowości, tabela (nazwa, czas, powód, kwota)
 * i podsumowania. Wiersz tabeli prowadzi do podsumowania; podobne kontrole wskazuje grupa w tabeli i filtr nad nią.
 */
export function ControlUpdateArticle({ data, title, kicker }: { data: ControlUpdateData; title: string; kicker: string }) {
  const { controls, groups, editions } = data;
  const top = controls[0];
  const positive = controls.length - data.negative;
  const groupOf = new Map(groups.map((group) => [group.id, group]));
  const maxGroup = groups[0]?.amount ?? 1;
  const largest = (id: string) => groupOf.get(id)?.controls.length ?? 0;

  const rows: ControlRow[] = controls.map((control) => {
    const group = groupOf.get(control.group)!;
    return {
      anchor: control.anchor, label: control.label, city: control.city ?? NO_ADDRESS,
      group: group.id, groupName: group.name, groupSize: group.controls.length,
      period: `${formatDay(control.start)} – ${formatDay(control.end)}`, days: `${count(controlDays(control.start, control.end))} dni`,
      study: formatStudyPeriod(control.studyFrom, control.studyTo) ?? undefined,
      reason: control.reason, note: gradeNote(control.grade), amountPln: control.amount, amount: formatPln(control.amount),
      jgp: control.jgp ? {
        amount: formatPln(jgpTotals(control.jgp).valuePln),
        links: control.jgp.groups.map((group) => ({ code: group.code, href: jgpLink(control.jgp!, group.code, group.years.at(-1)![0]) })),
      } : undefined,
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
          <p>Podobne kontrole tworzą jedną grupę. Grupa jest też w tabeli, a filtr nad tabelą pokazuje tylko jej kontrole.</p>
          <ul className={own.bars} aria-label="Skutki finansowe nowych kontroli według rodzaju nieprawidłowości">
            {groups.map((group) => <li key={group.id}>
              <span>{group.name} <span className={own.barCount}>· {controlsText(group.controls.length)}</span></span>
              <span className={own.barValue}>{formatPln(group.amount)}</span>
              <span className={own.barTrack} aria-hidden><span className={own.barFill} style={{ width: `${(group.amount / maxGroup) * 100}%` }} /></span>
            </li>)}
          </ul>
        </section>

        <section id="zestawienie" aria-labelledby="zestawienie-h">
          <h2 id="zestawienie-h">Zestawienie kontroli</h2>
          <p>
            Tabela pokazuje najpierw kontrole z kwotą powyżej {formatPln(TABLE_THRESHOLD_PLN)}; pozostałe są pod przyciskiem „Pokaż wszystkie”.
            Kliknij wiersz, żeby przejść do podsumowania kontroli. Filtr nad tabelą pokazuje tylko kontrole podobne do siebie.
            Pod czasem kontroli jest okres, który NFZ badał. Przy kontrolach rozliczeń JGP podajemy kwotę, którą szpital rozliczył
            w tych grupach w badanym okresie; link prowadzi do karty grupy z tym szpitalem.
          </p>
          <ControlUpdateTable rows={rows} threshold={TABLE_THRESHOLD_PLN} thresholdLabel={formatPln(TABLE_THRESHOLD_PLN)}
            filters={groups.map((group) => ({ id: group.id, name: group.name, count: group.controls.length }))} />
        </section>

        <section id="podsumowania" aria-labelledby="podsumowania-h">
          <h2 id="podsumowania-h">Podsumowania kontroli</h2>
          <ol className={own.summaries}>
            {controls.map((control) => {
              const hospital = controlHospitalHref(control.providers);
              return <li key={control.id} id={control.anchor} className={own.summary}>
                <div className={own.summaryHead}>
                  {/* Nazwa placówki z kartą szpitala jest linkiem do karty; pozostałe podmioty bez linku. */}
                  <h3>{hospital ? <Link href={hospital} title="Karta szpitala">{control.label}</Link> : control.label}</h3>
                  <span className={own.amount}>{formatPln(control.amount)}</span>
                </div>
                <p className={own.meta}>
                  {control.city ?? NO_ADDRESS} · {formatDay(control.start)} – {formatDay(control.end)} ({count(controlDays(control.start, control.end))} dni)
                  {formatStudyPeriod(control.studyFrom, control.studyTo) ? <> · okres badany: {formatStudyPeriod(control.studyFrom, control.studyTo)}</> : null} · ocena {control.grade}
                </p>
                <p>{control.summary}</p>
                <p className={own.label}>Temat kontroli</p>
                <p className={own.findings}>{control.topic}.</p>
                <p className={own.label}>Stwierdzone nieprawidłowości</p>
                <ul className={own.findings}>{control.findings.map((finding) => <li key={finding}>{finding}</li>)}</ul>
                {control.jgp ? <JgpSettlements control={control} jgp={control.jgp} /> : null}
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
            <li>Okres badany: okres objęty kontrolą z opisu zakresu przedmiotowego kontroli. Gdy obszary kontroli mają różne okresy,
              podajemy okres od najwcześniejszej do najpóźniejszej daty.</li>
            <li>Rozliczenia JGP: kwoty rozliczone przez NFZ kontrolowanemu szpitalowi w grupach JGP wymienionych w zakresie kontroli,
              w okresie objętym kontrolą (NFZ, zestawienie świadczeń; te same kwoty są na kartach grup JGP). Szpital ustalamy po REGON
              z wykazu świadczeniodawców NFZ. Kontrola obejmuje próbę hospitalizacji, więc kwota to górna granica tego, co kontrola mogła sprawdzić.</li>
            <li>Kontrole osób uprawnionych do wystawiania recept podajemy bez imienia i nazwiska.</li>
          </ul>
        </footer>
      </article>
    </div>
  </main>;
}
