"use client";

import Link from "next/link";
import { MethodDetails } from "@/components/portal/MethodDetails";
import { WARD_RULES_HREF } from "@/lib/dashboardNavigation";
import { FAR_LIMIT } from "@/lib/wardMap";
import { CHOICE_BETA } from "@/lib/wardSimulation";

/** Kotwica opisu metody: `/szpitale/mapa#metoda` otwiera zwinięty opis. */
export const WARD_METHOD_ANCHOR = "metoda";

/**
 * Opis metody mapy oddziałów pod mapą, domyślnie zwinięty: skąd dane, jak liczymy dojazd, szczyt i symulację, czego mapa nie wie.
 * `ready`: mapa jest wczytana, układ strony się nie zmieni — dopiero wtedy link z kotwicą przewija do opisu.
 * Liczby stałe modelu pochodzą z kodu. Dokładność dalszych tras: scripts/ward_map/far_table.py --check.
 */
export function WardMapMethod({ year, ready = true }: { year: number; ready?: boolean }) {
  const tenMinutes = Math.round((1 - Math.exp(-CHOICE_BETA * 10)) * 100);

  return <MethodDetails title="Jak to liczymy" id={WARD_METHOD_ANCHOR} ready={ready}>
    <h3>Skąd jedzie pacjent</h3>
    <p>Polskę dzielimy na ok. 230 tys. zamieszkanych kwadratów: 500 m w dużych miastach i obok nich, 1 km poza nimi. Liczba mieszkańców pochodzi ze spisu 2021 (GUS, Eurostat), a w gminie z bieżących danych GUS. Wewnątrz kilometra dzielimy ludzi według budynków z OpenStreetMap.</p>
    <p>Pacjenci to mieszkańcy ważeni płcią i wiekiem: tak, jak często osoby z danej grupy trafiają na ten oddział w całym kraju. To wartość oczekiwana, nie adresy prawdziwych pacjentów.</p>

    <h3>Dokąd jedzie</h3>
    <p><strong>Oddział rozpoznajemy po kodzie.</strong> Na mapie są placówki publiczne i prywatne, także spoza sieci szpitali (PSZ), które mają w rejestrze RPWDL oddział z łóżkami i umowę z NFZ na ten oddział. Pomijamy ośrodki, które mają tylko „oddział leczenia jednego dnia” albo nie mają żadnego oddziału. Gdy rejestr nie ma pasującego oddziału, zostawiamy szpitale ze zwykłą hospitalizacją, które należą do PSZ albo mają co najmniej 5% przyjęć nagłych, oraz porodówki (co najmniej 50 porodów w roku). Pełna lista oddziałów, kodów i grup JGP: <Link href={WARD_RULES_HREF}>Które oddziały liczymy</Link>.</p>
    <p>Szpital ma oddział, gdy NFZ zapłacił mu w {year} r. za co najmniej 1 hospitalizację na tym oddziale, a oddział jest w rejestrze (ten sam kod, co najmniej 1 łóżko) albo prowadzi zwykłą hospitalizację. Gdy szpital nie ma go w rejestrze, a umowa obejmuje tylko „hospitalizację planową” albo „zespół chirurgii jednego dnia”, liczymy szpital jak szpital bez oddziału. Oddział z rejestru może przyjmować tylko planowo: w okulistyce prawie wszystkie prywatne oddziały leczą w trybie jednego dnia. Hospitalizacje „&lt;5” liczymy jako 1. Adres oddziału bierzemy z rejestru RPWDL. Gdy rejestr nie ma adresu oddziału, używamy adresu szpitala albo środka miasta; dymek placówki to zaznacza.</p>

    <h3>Czas dojazdu</h3>
    <p>Czas i kilometry to najszybsza trasa samochodem po drogach z OpenStreetMap, policzona programem OSRM. Prędkość wynika z ograniczeń i rodzaju drogi, z karami za skręty i światła. Każdy kwadrat ma policzone trasy do 3 najbliższych placówek.</p>
    <p><strong>Szczyt to szacunek, nie pomiar.</strong> W 10 dużych miastach spowalniamy ruch według wskaźnika zatłoczenia TomTom Traffic Index, w innych miastach według liczby mieszkańców (nasze założenie), a na drogach krajowych i wojewódzkich według pomiaru ruchu GDDKiA 2020/21.</p>

    <h3>Symulacja zamknięcia</h3>
    <p>Po zamknięciu oddziału każdy kwadrat dostaje następną najbliższą placówkę. Gdy zamkniesz wszystkie 3 najbliższe, bierzemy trasy drogowe do dalszych placówek, policzone z siatki 3 × 3 km i poprawione dla danego kwadratu. Na 600 losowych kwadratach ten czas różnił się od pełnej trasy średnio o mniej niż 1 min, a w 95% kwadratów najwyżej o ok. 3,5 min. Gdy zamkniesz 24 najbliższe placówki, zostaje przybliżenie z linii prostej. Tak samo liczymy dojazd po ustawieniu „Min. hospitalizacji”: placówki poniżej progu pomijamy.</p>
    <p>Dokąd pojadą pacjenci, szacuje model wyboru: większy oddział (łóżka z RPWDL) przyciąga więcej osób, a każde 10 minut dalej zmniejsza szansę wyboru o ok. {tenMinutes}%. Ten spadek to nasze założenie. Gdy pod tym samym adresem zostaje oddział innego podmiotu, przejmuje on pacjentów z tego adresu.</p>

    <h3>Czego mapa nie wie</h3>
    <ul>
      <li>Czy szpital ma wolne miejsca i kadrę. Symulacja może przypisać placówce więcej pacjentów, niż jest w stanie przyjąć.</li>
      <li>Jak długo czeka się na przyjęcie i które przypadki leczy dany oddział.</li>
      <li>Jak jeżdżą osoby bez samochodu i karetki pogotowia.</li>
      <li>Czy mały oddział przyjmuje regularnie. Placówka z kilkoma hospitalizacjami w roku liczy się jak każda inna i może zaniżać dojazd, najbardziej w pytaniach o dzieci.</li>
    </ul>
    <p>„Ponad {FAR_LIMIT.min} min” to próg opisowy, nie norma prawna.</p>
  </MethodDetails>;
}
