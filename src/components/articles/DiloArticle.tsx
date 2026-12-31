import Link from "next/link";
import { InfoTip } from "@/components/InfoTip";
import { PageHeader } from "@/components/portal/PageHeader";
import { ARTICLES_PATH } from "@/lib/articles";
import { diloRegions, diloSizes, diloTotals, diloTowns, formatCards, formatRate, type DiloProvider } from "@/lib/diloArticle";
import { plural } from "@/lib/jgpDescription";
import { ArticleToc } from "./ArticleToc";
import { DiloExplorer } from "./DiloExplorer";
import { DILO_CARDS_BY_PLACE, DILO_COUNTY_RECORD, DILO_SOURCES, type DiloSourceId } from "./diloSources";
import styles from "./Article.module.css";
import own from "./DiloExplorer.module.css";

const TOC = [
  { id: "wstep", label: "Najważniejsze liczby" },
  { id: "karta", label: "Czym jest karta DiLO" },
  { id: "dane", label: "Co jest w danych" },
  { id: "przegladarka", label: "Sprawdź placówkę" },
  { id: "oddzialy", label: "Różnice między oddziałami" },
  { id: "miejsca", label: "Gdzie kart jest najwięcej" },
  { id: "wielkosc", label: "Czy wielkość ma znaczenie" },
  { id: "granice", label: "Czego dane nie mówią" },
  { id: "przypisy", label: "Źródła" },
];

/** Tabela miejscowości: przy mniejszej liczbie pacjentów o wyniku decyduje jedna przychodnia. */
const TOWN_MIN_PATIENTS = 20_000;
const TOWN_ROWS = 50;
/** Placówki opisane w tekście (oddział|kod). */
const KRYNICA = "Pomorskie|000368", KAPUSCISKA = "Kujawsko-pomorskie|20002152";

const count = (value: number) => Math.round(value).toLocaleString("pl-PL");
const decimal = (value: number) => value.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = (value: number, digits = 0) =>
  value.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: "exceptZero" });
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;
const thousands = (value: number) => `${Math.round(value / 1000).toLocaleString("pl-PL")} tys.`;
const millions = (value: number) => `${decimal(value / 1_000_000)} mln`;

function Ref({ id }: { id: DiloSourceId }) {
  const n = DILO_SOURCES.findIndex((source) => source.id === id) + 1;
  return <sup className={styles.ref}><a href={`#przypis-${n}`} aria-label={`Przypis ${n}`}>{n}</a></sup>;
}

/** Artykuł o kartach DiLO wystawionych w POZ: czym jest karta, co zawiera zestawienie NFZ, przeglądarka placówek i różnice między oddziałami. */
export function DiloArticle({ providers, year, title, kicker }: { providers: DiloProvider[]; year: number; title: string; kicker: string }) {
  const total = diloTotals(providers);
  const regions = diloRegions(providers);
  const sizes = diloSizes(providers);
  const top = regions[0], lowest = regions.slice(-3).reverse();
  const listed = providers.filter((p) => p.patients !== null);
  const both = listed.filter((p) => p.low !== null).length;
  const masked = providers.filter((p) => p.low !== p.high).length;
  const towns = diloTowns(providers, TOWN_MIN_PATIENTS).slice(0, TOWN_ROWS);
  const krynica = providers.find((p) => p.key === KRYNICA), kapusciska = providers.find((p) => p.key === KAPUSCISKA);
  const place = DILO_CARDS_BY_PLACE;
  const regionNames = regions.map((r) => r.region).sort((a, b) => a.localeCompare(b, "pl"));

  return <main>
    <PageHeader
      eyebrow={<><Link href={ARTICLES_PATH}>Artykuły</Link> · {kicker}</>}
      title={title}
      lead={<p>Dane NFZ o kartach szybkiej ścieżki onkologicznej z {year} r. dla {count(total.providers)} placówek podstawowej opieki zdrowotnej.</p>}
    />
    <div className={styles.layout}>
      <ArticleToc items={TOC} />
      <article className={styles.article}>
        <section id="wstep" aria-label="Najważniejsze liczby">
          <p className={styles.lede}>
            W {year} r. lekarze POZ wystawili ok. {thousands(place.poz)} kart DiLO.<Ref id="mz" /> To średnio {decimal(total.rate)} karty na 1000 osób zapisanych do lekarza POZ (rodzinnego).<Ref id="dane" />
            Różnice między oddziałami NFZ są duże: {top.region} ma {decimal(top.rate)}, a {lowest[0].region} i {lowest[1].region} mniej niż jedną.
          </p>
          <p>
            NFZ zestawił liczbę kart i liczbę pacjentów dla każdej placówki POZ. Możesz sprawdzić swoją przychodnię
            w <a href="#przegladarka">przeglądarce placówek</a>. Najpierw wyjaśniamy, czym jest karta i co te liczby znaczą.
          </p>
        </section>

        <section id="karta" aria-labelledby="karta-h">
          <h2 id="karta-h">Czym jest karta DiLO?</h2>
          <p>
            DiLO to karta diagnostyki i leczenia onkologicznego, nazywana też zieloną kartą. Otwiera szybką ścieżkę: pierwsza wizyta
            u specjalisty powinna odbyć się w ciągu 14 dni od wystawienia karty, a diagnostyka powinna trwać do 7 tygodni.<Ref id="nfz" />
          </p>
          <p>
            Karta nie jest rozpoznaniem raka. Pacjent powinien ją dostać już wtedy, gdy lekarz podejrzewa nowotwór. Kartę wystawia lekarz POZ,
            lekarz specjalista w poradni albo lekarz w szpitalu, jeśli pracuje w ramach umowy z NFZ.<Ref id="nfz" />
          </p>
          <p>
            W {place.year} r. wydano {count(place.total)} kart. Lekarze POZ wystawili {percent(place.poz, place.total)} z nich,
            poradnie specjalistyczne {percent(place.specialist, place.total)}, a szpitale {percent(place.hospital, place.total)}.<Ref id="mz" />
            {" "}Ten artykuł dotyczy tylko kart z POZ.
          </p>
        </section>

        <section id="dane" aria-labelledby="dane-h">
          <h2 id="dane-h">Co jest w danych?</h2>
          <p>Zestawienie NFZ podaje dla każdej placówki POZ dwie liczby.<Ref id="dane" /> Trzecią liczymy sami.</p>
          <dl className={styles.glossary}>
            <div><dt>Pacjenci na liście</dt><dd>Osoby zapisane do lekarzy POZ placówki w grudniu {year} r. Razem {millions(total.patients)}.</dd></div>
            <div><dt>Karty DiLO <InfoTip ariaLabel="Objaśnienie: co znaczy „&lt;5”" label={`NFZ nie podaje liczb od 1 do 4. W zestawieniu jest wtedy „<5”. Dotyczy to ${count(masked)} placówek, dlatego sumę znamy jako zakres: od ${count(total.low)} do ${count(total.high)} kart. Ministerstwo Zdrowia podało ${count(place.poz)}, czyli liczbę z tego zakresu.`} /></dt><dd>Karty wystawione w placówce w całym {year} r. Karta to nie to samo co pacjent: jedna osoba może dostać kolejną kartę, np. przy drugim nowotworze.</dd></div>
            <div><dt>Karty na 1000 pacjentów</dt><dd>Karty podzielone przez pacjentów z listy, razy 1000. Dzięki temu można zestawić małą przychodnię z dużą.</dd></div>
          </dl>
          <p>
            Placówka to tutaj świadczeniodawca z umową z jednym oddziałem NFZ. Sieć przychodni może więc mieć jeden wiersz dla wielu adresów
            i osobny wiersz w każdym oddziale.
          </p>
        </section>

        <section id="przegladarka" aria-labelledby="przegladarka-h">
          <h2 id="przegladarka-h">Sprawdź placówkę</h2>
          <p>
            Wybierz miejscowość albo cały powiat, żeby wyróżnić placówki na wykresie. Możesz też wpisać nazwę placówki.
          </p>
          <p>
            Każda kropka to jedna placówka. Im dalej w prawo, tym więcej pacjentów. Im wyżej, tym więcej kart. Im większa kropka, tym więcej
            kart na 1000 pacjentów. Placówki nad kropkowaną linią mają ten wskaźnik wyższy niż średnia kraju.
          </p>
          <DiloExplorer regions={regionNames} countryRate={total.rate} />
          <p className={styles.tableNote}>
            Osie wykresu są logarytmiczne: równe odstępy oznaczają wzrost tyle samo razy, nie o tyle samo. Wykres pokazuje placówki, które mają
            obie liczby ({count(both)}) i co najmniej 300 pacjentów. Pozostałe są w tabeli.
          </p>
        </section>

        <section id="oddzialy" aria-labelledby="oddzialy-h">
          <h2 id="oddzialy-h">Różnice między oddziałami NFZ</h2>
          <p>
            Najwięcej kart POZ na 1000 pacjentów mają oddziały {top.region} ({decimal(top.rate)}) i {regions[1].region} ({decimal(regions[1].rate)}).
            Najmniej mają: {lowest.map((r) => `${r.region} (${decimal(r.rate)})`).join(", ")}. W oddziale {lowest[0].region} {percent(lowest[0].fewOrNone, lowest[0].providers)} placówek
            wystawiło mniej niż 5 kart albo nie ma ich w wykazie kart.
          </p>
          <div className="priority-table">
            <table className={`${styles.table} ${own.regions} sticky-head`}>
              <caption>Karty DiLO z POZ w {year} r. według oddziału NFZ</caption>
              <thead><tr>
                <th scope="col">Oddział NFZ</th>
                <th scope="col">Karty na 1000 pacjentów</th>
              </tr></thead>
              <tbody>{regions.map((r) => <tr key={r.region}>
                <th scope="row">{r.region}</th>
                <td><span className={own.barCell}>
                  <span className={own.track} aria-hidden><span className={own.fill} style={{ width: `${(r.rate / top.rate) * 100}%` }} /></span>
                  <span className={styles.num}>{decimal(r.rate)}</span>
                </span></td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className={styles.tableNote}>
            Wartości „&lt;5” liczymy jako 2,5 karty.
          </p>
          <p>
            Mniej kart z POZ nie znaczy, że pacjenci w ogóle nie dostają kart. W {place.year} r. w Podkarpackiem z POZ pochodziło 10% kart,
            a ze szpitali 40%. W Lubelskiem było to 14% i 37%, a w Lubuskiem 23% i 34%. W Podlaskiem 63% kart wydały poradnie specjalistyczne.
            Najwyższy udział POZ mają Kujawsko-pomorskie (54%), Pomorskie (53%) i Dolnośląskie (47%).<Ref id="raport" /> Różnica dotyczy więc także tego, na którym etapie pacjent dostaje kartę.
          </p>
        </section>

        <section id="miejsca" aria-labelledby="miejsca-h">
          <h2 id="miejsca-h">Gdzie kart jest najwięcej?</h2>
          <p>
            Wśród miejscowości, w których na listach POZ jest co najmniej {count(TOWN_MIN_PATIENTS)} osób, na pierwszym miejscu
            jest {towns[0].town}: {decimal(towns[0].rate)} karty na 1000 pacjentów, czyli {decimal(towns[0].rate / total.rate)} raza tyle, ile wynosi średnia kraju.
          </p>
          <div className={`priority-table ${own.townScroll}`} role="region" aria-label="Miejscowości z najwyższą liczbą kart, lista przewijana" tabIndex={0}>
            <table className={`${styles.table} ${own.towns} sticky-head`}>
              <caption>{towns.length} miejscowości z najwyższą liczbą kart DiLO z POZ na 1000 pacjentów w {year} r.</caption>
              <thead><tr>
                <th scope="col">Miejscowość</th>
                <th scope="col" className={`${styles.num} col-p2`}>Pacjenci</th>
                <th scope="col" className={`${styles.num} col-p2`}>Karty DiLO</th>
                <th scope="col" className={styles.num}>Na 1000 pacjentów</th>
                <th scope="col" className={styles.num}>Różnica od średniej kraju</th>
              </tr></thead>
              <tbody>{towns.map((t) => <tr key={`${t.region}|${t.town}`}>
                <th scope="row">{t.town}<span className={styles.cellNote}>{t.region} · {t.providers} {plural(t.providers, "placówka", "placówki", "placówek")}<span className="col-p2-fallback"> · {count(t.patients)} pacj. · karty: {formatCards(t)}</span></span></th>
                <td className={`${styles.num} col-p2`}>{count(t.patients)}</td>
                <td className={`${styles.num} col-p2`}>{formatCards(t)}</td>
                <td className={styles.num}>{decimal(t.rate)}</td>
                <td className={styles.num}>{signed(Math.round((t.rate / total.rate - 1) * 100))}%<span className={styles.cellNote}>{signed(t.rate - total.rate, 1)} karty</span></td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className={styles.tableNote}>
            Średnia kraju: {decimal(total.rate)} karty na 1000 pacjentów. Tabela obejmuje tylko miejscowości z co najmniej {count(TOWN_MIN_PATIENTS)} pacjentów na listach. Liczy się adres świadczeniodawcy, a nie pacjenta. Sieć przychodni
            z wieloma adresami jest przypisana do jednego miasta, a sieci z siedzibą w innym województwie pomijamy. Dzielnice największych miast łączymy z miastem.
          </p>
          <p>
            Powiat {DILO_COUNTY_RECORD.county} jest na pierwszym miejscu w Polsce także wtedy, gdy liczymy razem karty z POZ, poradni i szpitali. W {place.year} r. było
            ich {count(DILO_COUNTY_RECORD.cards)}, czyli {decimal(DILO_COUNTY_RECORD.rate)} na 1000 mieszkańców. Średnia kraju to {decimal(DILO_COUNTY_RECORD.country)}.
            Lekarze POZ wystawili w tym powiecie {count(DILO_COUNTY_RECORD.poz)} z tych kart.<Ref id="raport" />
          </p>
          {krynica && kapusciska ? <p>
            Pojedyncza placówka może mieć jeszcze wyższy wynik. Jedyna placówka POZ z adresem w Krynicy Morskiej wystawiła {formatCards(krynica)} kart
            przy {count(krynica.patients!)} pacjentach, czyli {formatRate(krynica)} na 1000. Przychodnia „Kapuściska” w Bydgoszczy ma {formatRate(kapusciska)} na 1000
            ({formatCards(kapusciska)} kart).
          </p> : null}
          <p>
            Z tych danych nie wynika, skąd biorą się tak wysokie liczby. Możliwe powody to starsi pacjenci, badania przesiewowe
            albo zwyczaj, że kartę wystawia lekarz POZ, a nie specjalista. Wysoki wynik nie jest dowodem nieprawidłowości ani lepszej opieki.
          </p>
        </section>

        <section id="wielkosc" aria-labelledby="wielkosc-h">
          <h2 id="wielkosc-h">Czy wielkość placówki ma znaczenie?</h2>
          <p>
            Mniejsze niż położenie. Placówki z co najmniej 10 000 pacjentów wystawiają średnio {decimal(sizes[3].rate)} karty na 1000 pacjentów,
            a placówki do 2500 pacjentów {decimal(sizes[0].rate)}. Między oddziałami NFZ ta różnica jest kilkunastokrotna.
          </p>
          <div className="priority-table">
            <table className={`${styles.table} ${own.sizes} sticky-head`}>
              <caption>Karty DiLO z POZ w {year} r. według liczby pacjentów na liście</caption>
              <thead><tr>
                <th scope="col">Wielkość placówki</th>
                <th scope="col" className={styles.num}>Placówki</th>
                <th scope="col" className={styles.num}>Karty na 1000 pacjentów</th>
              </tr></thead>
              <tbody>{sizes.map((size) => <tr key={size.id}>
                <th scope="row">{size.label}</th><td className={styles.num}>{count(size.providers)}</td><td className={styles.num}>{decimal(size.rate)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p>
            W małej placówce wynik jednego roku jest niepewny. Przy 1500 pacjentach średnia kraju to ok. {count(total.rate * 1.5)} kart rocznie,
            więc kilka kart więcej albo mniej mocno zmienia wskaźnik.
          </p>
        </section>

        <section id="granice" aria-labelledby="granice-h">
          <h2 id="granice-h">Czego te dane nie mówią?</h2>
          <ul>
            <li><b>Nie oceniają jakości opieki.</b> Nie wiadomo, ile kart było potrzebnych, a ilu pacjentów z podejrzeniem nowotworu nie dostało karty.</li>
            <li><b>Nie podają wieku pacjentów.</b> Nowotwory częściej dotyczą osób starszych. Placówka z młodszymi pacjentami może mieć mniej kart z tego powodu.</li>
            <li><b>Nie pokazują drogi pacjenta.</b> Gdy lekarz POZ kieruje do poradni, a kartę wystawia specjalista, tej karty nie ma w zestawieniu.</li>
            <li><b>Nie mówią, ile podejrzeń się potwierdziło.</b> Zestawienie liczy wystawione karty, nie rozpoznania.</li>
            <li><b>Porównują dwa różne okresy.</b> Karty są z całego roku, a pacjenci z grudnia. Placówka, która w ciągu roku zyskała lub straciła wielu pacjentów, może mieć zniekształcony wskaźnik.</li>
          </ul>
          <p className={styles.note}>
            Masz objawy, które Cię niepokoją? Zapytaj lekarza POZ o dalszą diagnostykę. O wystawieniu karty DiLO decyduje lekarz, nie trzeba składać wniosku.<Ref id="nfz" />
          </p>
        </section>

        <footer id="przypisy" className={styles.sources} aria-labelledby="przypisy-h">
          <h2 id="przypisy-h">Źródła</h2>
          <ol className={styles.footnotes}>
            {DILO_SOURCES.map((source, i) => <li key={source.id} id={`przypis-${i + 1}`}>
              {"href" in source ? <a href={source.href} target="_blank" rel="noreferrer">{source.title}</a> : source.title}
              . <span>Potwierdza: {source.note}.</span>
            </li>)}
          </ol>
          <p className={styles.tableNote}>
            Obliczenia własne. Karty placówki, która w ciągu roku zmieniła nazwę, są zsumowane. {count(listed.length - both)} placówek z listą pacjentów
            nie ma w wykazie kart, a {count(providers.length - listed.length)} placówek z kartami nie ma na grudniowych listach.
          </p>
        </footer>
      </article>
    </div>
  </main>;
}
