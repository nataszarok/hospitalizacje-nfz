import Link from "next/link";
import { DASHBOARD_HREFS, WARD_RULES_ANCHOR } from "@/lib/dashboardNavigation";
import type { WardRule } from "@/lib/wardMap";
import styles from "./AboutDataPage.module.css";

const integer = (value: number) => value.toLocaleString("pl-PL");

/**
 * „O danych”: które oddziały i placówki liczy mapa oddziałów. Decyzje są robocze, więc sekcja mówi też, co jeszcze sprawdzamy.
 * Tabela i grupy JGP pochodzą z danych mapy (`wardRules`); reguły: scripts/ward_map/full_hospitals.py i ward_counts.py.
 */
export function WardRulesSection({ rules, year }: { rules: WardRule[]; year: number }) {
  const scopes = rules.flatMap((rule) => rule.scopes.map((scope) => ({ ...scope, ward: rule.label })));
  return <section className={styles.card} id={WARD_RULES_ANCHOR} aria-labelledby="mapa-oddzialow-h">
    <h2 id="mapa-oddzialow-h">Mapa oddziałów: które oddziały liczymy</h2>
    <p><strong>Wersja robocza.</strong> To nasze tymczasowe decyzje. Sprawdzamy je i będziemy poprawiać. Mapa: <Link href={DASHBOARD_HREFS.wardMap}>Mapa oddziałów</Link>.</p>

    <h3>Liczymy</h3>
    <ul>
      <li><strong>Oddział z rejestru.</strong> Rejestr RPWDL ma w placówce oddział o danym kodzie, z co najmniej 1 łóżkiem, a NFZ zapłacił za co najmniej 1 hospitalizację na nim w {year} r.</li>
      <li><strong>Oddział ze zwykłą hospitalizacją.</strong> Rejestr nie ma pasującego kodu, ale umowa z NFZ obejmuje zwykłą hospitalizację na tym oddziale, nie tylko planową.</li>
      <li><strong>Szpitale publiczne i prywatne.</strong> Przynależność do sieci szpitali (PSZ) nie jest warunkiem.</li>
      <li><strong>Porodówki</strong> z co najmniej 50 porodami w roku. Porody z programu KOC szacujemy z liczby łóżek, bo nie ma ich w danych o hospitalizacjach.</li>
    </ul>

    <h3>Nie liczymy jako oddział</h3>
    <ul>
      <li><strong>Leczenia jednego dnia.</strong> Rejestr ma dla niego osobny kod (4670, dla dzieci 4671). Placówki, która ma tylko taki oddział, nie ma na mapie.</li>
      <li><strong>Umowy tylko planowej</strong> („hospitalizacja planowa”, „zespół chirurgii jednego dnia”), gdy rejestr nie ma tego oddziału. Taki szpital widać tylko przy ustawieniu „Wszystkie”, jako szpital bez oddziału.</li>
      <li><strong>Oddziałów dla dzieci</strong> w kardiologii, neurologii, neurochirurgii, urologii i chirurgii ogólnej. W laryngologii, okulistyce i ortopedii liczymy oddziały dla dorosłych i dla dzieci razem, a dzieci można wybrać osobno.</li>
      <li><strong>Pozostałych rodzajów oddziałów</strong>, np. chirurgii naczyniowej, onkologicznej i plastycznej. Nie ma ich jeszcze na mapie.</li>
    </ul>

    <h3>Oddziały na mapie</h3>
    <table className={`sticky-head ${styles.table}`}>
      <thead><tr><th scope="col">Oddział</th><th scope="col">Kody NFZ</th><th scope="col">Z oddziałem</th><th scope="col">Bez oddziału</th></tr></thead>
      <tbody>{rules.map((rule) => <tr key={rule.ward}><th scope="row">{rule.label}</th><td>{rule.codes.join(", ")}</td><td>{integer(rule.withWard)}</td><td>{rule.without ? integer(rule.without) : "—"}</td></tr>)}</tbody>
    </table>
    <p className={styles.tableNote}>Liczba placówek w {year} r. „Bez oddziału”: szpitale, które leczą typowe przypadki tego oddziału na innym oddziale. Typowe świadczenia to grupy JGP, które w kraju w co najmniej 60% rozlicza się na danym oddziale (co najmniej 200 hospitalizacji na nim).</p>

    {scopes.length ? <>
      <h3>Zakresy: grupy JGP</h3>
      <ul>{scopes.map((scope) => <li key={scope.label}><strong>{scope.ward}, {scope.label}:</strong> {scope.jgp.join(", ")}{scope.contracts ? `, tylko w zakresach umów ${scope.contracts.join(", ")}` : ""}.</li>)}</ul>
      <p>Zabiegi na kręgosłupie obejmują grupę H55 (zabiegi przezskórne, głównie termolezja, czyli leczenie bólu). Pomijamy wszczepienie stymulatorów A04 i HK11, bo jedna grupa obejmuje rdzeń kręgowy, mózg albo nerwy.</p>
      <p>Endoprotezy nielimitowane to te, które NFZ finansuje osobno, poza ryczałtem szpitala, głównie biodra i kolana. Limity zniesiono w kwietniu 2019 r. Nie wliczamy endoprotez rozliczanych w ryczałcie (zakres 03.4580.999.17), głównie barku i łokcia.</p>
    </> : null}

    <h3>Do sprawdzenia</h3>
    <ul>
      <li><strong>Bardzo małe oddziały.</strong> Domyślnie nie ma dolnego progu, więc oddział z 1 hospitalizacją w roku liczy się tak samo jak duży i może zaniżać dojazd. Próg można ustawić na mapie w polu „Min. hospitalizacji”.</li>
      <li><strong>Prywatne oddziały z kilkoma łóżkami.</strong> Są w rejestrze jako oddziały, ale często leczą tylko planowo i bez noclegu, najczęściej w okulistyce.</li>
      <li><strong>Szpitale spoza rejestru.</strong> Gdy rejestr nie ma żadnego pasującego oddziału, zostawiamy szpitale ze zwykłą hospitalizacją, które są w PSZ albo mają co najmniej 5% przyjęć nagłych. Oba warunki to nasze założenia.</li>
      <li><strong>Różne daty.</strong> Hospitalizacje są z {year} r., a rejestr pokazuje stan późniejszy. Oddział mógł w tym czasie powstać, zniknąć albo zmienić adres.</li>
      <li><strong>Wybór grup JGP</strong> w zakresach zabiegów i próg 60% dla typowych świadczeń.</li>
    </ul>
  </section>;
}
