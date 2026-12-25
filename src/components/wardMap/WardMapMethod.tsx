"use client";

import { useEffect, useRef } from "react";
import { FAR_LIMIT } from "@/lib/wardMap";
import { CHOICE_BETA } from "@/lib/wardSimulation";
import styles from "./WardMap.module.css";

/** Kotwica opisu metody: `/szpitale/mapa#metoda` otwiera zwinięty opis. */
export const WARD_METHOD_ANCHOR = "metoda";

/**
 * Opis metody mapy oddziałów pod mapą, domyślnie zwinięty: skąd dane, jak liczymy dojazd, szczyt i symulację, czego mapa nie wie.
 * `ready`: mapa jest wczytana, układ strony się nie zmieni — dopiero wtedy link z kotwicą przewija do opisu.
 * Liczby stałe modelu pochodzą z kodu. Dokładność dalszych tras: scripts/ward_map/far_table.py --check.
 */
export function WardMapMethod({ year, ready = true }: { year: number; ready?: boolean }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const open = () => {
      if (window.location.hash !== `#${WARD_METHOD_ANCHOR}` || !ref.current) return;
      ref.current.open = true;
      if (ready) ref.current.scrollIntoView?.({ behavior: "instant" });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [ready]);
  const tenMinutes = Math.round((1 - Math.exp(-CHOICE_BETA * 10)) * 100);

  return <details ref={ref} id={WARD_METHOD_ANCHOR} className={styles.methodBox}>
    <summary>Jak to liczymy</summary>
    <div className={styles.methodText}>
      <h3>Skąd jedzie pacjent</h3>
      <p>Polskę dzielimy na ok. 230 tys. zamieszkanych kwadratów: 500 m w dużych miastach i obok nich, 1 km poza nimi. Liczba mieszkańców pochodzi ze spisu 2021 (GUS, Eurostat), a w gminie z bieżących danych GUS. Wewnątrz kilometra dzielimy ludzi według budynków z OpenStreetMap.</p>
      <p>Pacjenci to mieszkańcy ważeni płcią i wiekiem: tak, jak często osoby z danej grupy trafiają na ten oddział w całym kraju. To wartość oczekiwana, nie adresy prawdziwych pacjentów.</p>

      <h3>Dokąd jedzie</h3>
      <p>Placówka jest na mapie, gdy NFZ zapłacił jej w {year} r. za co najmniej 1 hospitalizację na tym oddziale. Hospitalizacje „&lt;5” liczymy jako 1. Adres oddziału bierzemy z rejestru RPWDL. Gdy rejestr nie ma adresu oddziału, używamy adresu szpitala albo środka miasta; dymek placówki to zaznacza.</p>

      <h3>Czas dojazdu</h3>
      <p>Czas i kilometry to najszybsza trasa samochodem po drogach z OpenStreetMap, policzona programem OSRM. Prędkość wynika z ograniczeń i rodzaju drogi, z karami za skręty i światła. Każdy kwadrat ma policzone trasy do 3 najbliższych placówek.</p>
      <p><strong>Szczyt to szacunek, nie pomiar.</strong> W 10 dużych miastach spowalniamy ruch według wskaźnika zatłoczenia TomTom Traffic Index, w innych miastach według liczby mieszkańców (nasze założenie), a na drogach krajowych i wojewódzkich według pomiaru ruchu GDDKiA 2020/21.</p>

      <h3>Symulacja zamknięcia</h3>
      <p>Po zamknięciu oddziału każdy kwadrat dostaje następną najbliższą placówkę. Gdy zamkniesz wszystkie 3 najbliższe, bierzemy trasy drogowe do dalszych placówek, policzone z siatki 3 × 3 km i poprawione dla danego kwadratu. Na 600 losowych kwadratach ten czas różnił się od pełnej trasy średnio o mniej niż 1 min, a w 95% kwadratów najwyżej o ok. 3,5 min. Gdy zamkniesz 24 najbliższe placówki, zostaje przybliżenie z linii prostej.</p>
      <p>Dokąd pojadą pacjenci, szacuje model wyboru: większy oddział (łóżka z RPWDL) przyciąga więcej osób, a każde 10 minut dalej zmniejsza szansę wyboru o ok. {tenMinutes}%. Ten spadek to nasze założenie. Gdy pod tym samym adresem zostaje oddział innego podmiotu, przejmuje on pacjentów z tego adresu.</p>

      <h3>Czego mapa nie wie</h3>
      <ul>
        <li>Czy szpital ma wolne miejsca i kadrę. Symulacja może przypisać placówce więcej pacjentów, niż jest w stanie przyjąć.</li>
        <li>Jak długo czeka się na przyjęcie i które przypadki leczy dany oddział.</li>
        <li>Jak jeżdżą osoby bez samochodu i karetki pogotowia.</li>
        <li>Czy mały oddział przyjmuje regularnie. Placówka z kilkoma hospitalizacjami w roku liczy się jak każda inna i może zaniżać dojazd, najbardziej w pytaniach o dzieci.</li>
      </ul>
      <p>„Ponad {FAR_LIMIT.min} min” to próg opisowy, nie norma prawna.</p>
    </div>
  </details>;
}
