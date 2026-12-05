"use client";

import { Autocomplete, SegmentedControl, Select } from "@mantine/core";
import { useMemo, useState } from "react";
import { SidebarField as Field, SidebarSection as Section } from "@/components/explorer/ExplorerSidebar";
import explorer from "@/components/explorer/Explorer.module.css";
import {
  defaultRel, hasRelChoice, questionOptions, searchSites, wardInText, wardOptions,
  type WardBase, type WardMatch, type WardQuestionsFile, type WardRel, type WardTable,
} from "@/lib/wardMap";
import type { WardMapState } from "@/lib/wardMapUrlState";
import styles from "./WardMap.module.css";

const COMBOBOX = { withinPortal: true, shadow: "md" } as const;
const number = (value: number) => Math.round(value).toLocaleString("pl-PL");

/**
 * Panel mapy oddziałów: oddział i wariant (albo świadczenia), „Gdzie rozliczone”, wyszukiwarka placówek, korki;
 * „Więcej ustawień” (zwinięte): miara, kogo liczymy, tło mapy. Ustawienia inne niż domyślne liczy licznik przy „Więcej ustawień”.
 */
export function WardMapSidebar({ files, state, setState, base, table, matches, onPick }: {
  files: WardQuestionsFile;
  state: WardMapState;
  setState: (next: Partial<WardMapState>) => void;
  base: WardBase | null;
  table: WardTable | null;
  matches: WardMatch[];
  onPick: (match: WardMatch, site: number) => void;
}) {
  const { questions } = files;
  const question = questions[state.question];
  const wards = useMemo(() => wardOptions(questions), [questions]);
  const options = questionOptions(questions, question.ward);
  const [query, setQuery] = useState("");
  const hits = useMemo(() => (base && table ? searchSites(query, matches, table, base) : []), [query, matches, table, base]);
  // Tekst podpowiedzi = wartość pola (Autocomplete); ten sam tekst dwa razy dostaje numer.
  const choices = useMemo(() => {
    const seen = new Map<string, number>();
    return hits.map((hit) => {
      const text = `${hit.match.provider[0]} · ${hit.place.label}`;
      const n = (seen.get(text) ?? 0) + 1; seen.set(text, n);
      return { text: n > 1 ? `${text} (${n})` : text, hit };
    });
  }, [hits]);
  const changed = [state.metric !== "min", state.who !== "all", state.level !== "cell", state.background !== "time"].filter(Boolean).length;
  const setQuestion = (pid: string) => setState({ question: pid, rel: defaultRel(questions[pid]) });

  return <div className={explorer.sidebarInner} role="region" aria-label="Ustawienia mapy">
    <Section title="Oddział">
      <Field label="Oddział" htmlFor="ward-map-ward" help="Rodzaj oddziału szpitalnego. Szpital ma oddział, gdy w 2025 r. rozliczył na nim co najmniej jedną hospitalizację (kod oddziału w zakresie umowy NFZ). Oddział obejmuje kod dla dorosłych i kod dla dzieci.">
        <Select id="ward-map-ward" value={question.ward} data={wards} searchable allowDeselect={false} comboboxProps={COMBOBOX} className="mantine-filter"
          onChange={(value) => value && setQuestion(questionOptions(questions, value)[0].value)} />
      </Field>
      {options.length > 1 ? <Field label="Zakres" htmlFor="ward-map-scope" help="Cały oddział, wariant według wieku pacjenta (dorośli 18+, dzieci 0–17) albo wybrane świadczenia (grupy JGP).">
        <Select id="ward-map-scope" value={state.question} data={options} allowDeselect={false} comboboxProps={COMBOBOX} className="mantine-filter"
          onChange={(value) => value && setQuestion(value)} />
      </Field> : null}
      {hasRelChoice(question) ? <Field label="Gdzie rozliczone" htmlFor="ward-map-rel" help={question.jLabel
        ? "Na oddziale: świadczenia rozliczone na tym oddziale. Poza: na innym oddziale szpitala. Wszędzie: bez względu na oddział."
        : `Na oddziale: szpitale z oddziałem (wszystkie jego hospitalizacje). Poza: szpitale bez oddziału, które rozliczyły typowe świadczenia oddziału na innym oddziale. Typowe świadczenia = ${question.tJ?.length ?? 0} grup JGP, które w kraju w co najmniej 60% rozliczono na oddziale. Wszędzie: jedne i drugie; dojazd do najbliższej z nich.`}>
        <SegmentedControl id="ward-map-rel" fullWidth size="xs" className="mantine-segmented" value={state.rel} onChange={(value) => setState({ rel: value as WardRel })}
          data={[{ value: "na", label: "Na oddziale" }, { value: "poza", label: "Poza" }, { value: "all", label: "Wszędzie" }]} />
      </Field> : null}
    </Section>

    <Section title="Placówka">
      <Field label="Szukaj placówki" htmlFor="ward-map-search" help={`Szuka wśród placówek z oddziałem „${wardInText(question)}” (każdy adres osobno): w nazwie, mieście siedziby i adresie oddziału. Wszystkie słowa muszą wystąpić.`}>
        <Autocomplete id="ward-map-search" value={query} onChange={setQuery} placeholder="nazwa, miasto albo ulica" comboboxProps={COMBOBOX} className="mantine-filter"
          data={choices.map((choice) => choice.text)}
          filter={({ options: items }) => items}
          renderOption={({ option }) => {
            const hit = choices.find((choice) => choice.text === option.value)?.hit;
            return hit ? <span className={styles.searchOption}><b>{hit.match.provider[0]}</b><small>{hit.place.label} · {number(hit.value)} hosp.</small></span> : option.value;
          }}
          onOptionSubmit={(value) => {
            const hit = choices.find((choice) => choice.text === value)?.hit;
            if (hit) { onPick(hit.match, hit.site); setQuery(hit.match.provider[0]); }
          }} />
      {query.trim().length >= 2 && !hits.length && table ? <p className={styles.searchEmpty}>Brak placówki z tym oddziałem.</p> : null}
      </Field>
    </Section>

    <Section title="Dojazd">
      <Field label="Korki" htmlFor="ward-map-traffic" help="Bez korków: czas przejazdu samochodem przy ruchu swobodnym. Szczyt: szacunek dla godzin szczytu (wolniejsze drogi w miastach i na wjazdach). Przy mierze „km drogą” korki nie mają znaczenia.">
        <SegmentedControl id="ward-map-traffic" fullWidth size="xs" className="mantine-segmented" value={state.traffic} disabled={state.metric === "km"}
          onChange={(value) => setState({ traffic: value as WardMapState["traffic"] })}
          data={[{ value: "free", label: "Bez korków" }, { value: "peak", label: "Szczyt" }]} />
      </Field>
      <details className={styles.more}>
        <summary>Więcej ustawień{changed ? <span className={styles.moreCount}> · {changed} zmienione</span> : null}</summary>
        <Field label="Miara" htmlFor="ward-map-metric" help="Czas dojazdu samochodem albo długość najszybszej trasy w kilometrach.">
          <SegmentedControl id="ward-map-metric" fullWidth size="xs" className="mantine-segmented" value={state.metric}
            onChange={(value) => setState(value === "km" ? { metric: "km", traffic: "free" } : { metric: "min" })}
            data={[{ value: "min", label: "Czas" }, { value: "km", label: "Km drogą" }]} />
        </Field>
        <Field label="Kogo liczymy" htmlFor="ward-map-who" help="Mieszkańcy: każda osoba ma tę samą wagę. Pacjenci: waga według płci i wieku mieszkańców gminy, tak jak w kraju korzystają z tego oddziału (szacunek).">
          <SegmentedControl id="ward-map-who" fullWidth size="xs" className="mantine-segmented" value={state.who} onChange={(value) => setState({ who: value as WardMapState["who"] })}
            data={[{ value: "all", label: "Mieszkańcy" }, { value: "pat", label: "Pacjenci" }]} />
        </Field>
        <Field label="Tło: jednostka" htmlFor="ward-map-level" help="Siatka: komórki 500 m w miastach i 1 km poza nimi. Gminy i powiaty: średni dojazd ważony ludnością.">
          <SegmentedControl id="ward-map-level" fullWidth size="xs" className="mantine-segmented" value={state.level} onChange={(value) => setState({ level: value as WardMapState["level"] })}
            data={[{ value: "cell", label: "Siatka" }, { value: "gm", label: "Gminy" }, { value: "pw", label: "Powiaty" }]} />
        </Field>
        <Field label="Tło: co pokazuje" htmlFor="ward-map-background" help="Dojazd: czas albo km do najbliższej placówki. Kto dokąd: kolor = najbliższy adres oddziału, więc granica kolorów to granica obszaru, z którego najbliżej jest do danej placówki.">
          <SegmentedControl id="ward-map-background" fullWidth size="xs" className="mantine-segmented" value={state.background} onChange={(value) => setState({ background: value as WardMapState["background"] })}
            data={[{ value: "time", label: "Dojazd" }, { value: "catch", label: "Kto dokąd" }]} />
        </Field>
      </details>
    </Section>
  </div>;
}
