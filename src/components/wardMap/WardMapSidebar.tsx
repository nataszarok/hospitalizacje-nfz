"use client";

import { SegmentedControl, Select } from "@mantine/core";
import { useMemo } from "react";
import { SidebarField as Field, SidebarSection as Section } from "@/components/explorer/ExplorerSidebar";
import explorer from "@/components/explorer/Explorer.module.css";
import { HelpLines } from "@/components/InfoTip";
import { defaultRel, hasRelChoice, questionOptions, wardInText, wardOptions, type WardQuestion, type WardQuestionsFile, type WardRel } from "@/lib/wardMap";
import type { WardMapState } from "@/lib/wardMapUrlState";
import styles from "./WardMap.module.css";

const COMBOBOX = { withinPortal: true, shadow: "md" } as const;

/** Objaśnienie „Gdzie rozliczone”: co liczy każda opcja, osobno dla pytania o oddział i o świadczenia. */
export function relHelp(question: WardQuestion) {
  const ward = wardInText(question);
  if (question.jLabel) return <HelpLines lines={[
    `Które hospitalizacje „${question.jLabel}” liczymy i do jakich szpitali mierzymy dojazd.`,
    ["Na oddziale:", `tylko hospitalizacje rozliczone na oddziale „${ward}”. Szpital bez takich hospitalizacji nie jest na mapie.`],
    ["Wszystkie:", "hospitalizacje rozliczone na dowolnym oddziale szpitala (np. także na chirurgii albo internie). Na mapie są wszystkie szpitale, które je wykonują."],
  ]} />;
  return <HelpLines lines={[
    "Do jakich szpitali mierzymy dojazd.",
    ["Na oddziale:", `szpitale z oddziałem „${ward}” (co najmniej jedna hospitalizacja na tym oddziale w 2025 r.).`],
    ["Wszystkie:", `także szpitale bez tego oddziału, które rozliczyły jego typowe świadczenia na innym oddziale. Typowe świadczenia to ${question.tJ?.length ?? 0} grup JGP, które w kraju w co najmniej 60% rozlicza się na oddziale „${ward}”. Dojazd: do najbliższego z tych szpitali.`],
  ]} />;
}

/**
 * Panel mapy oddziałów: oddział i wariant (albo świadczenia), „Gdzie rozliczone”, korki;
 * „Więcej ustawień” (zwinięte): miara, kogo liczymy, tło mapy. Ustawienia inne niż domyślne liczy licznik przy „Więcej ustawień”.
 * Jednostka tła (siatka, gminy, powiaty) jest przełącznikiem na mapie.
 */
export function WardMapSidebar({ files, state, setState }: {
  files: WardQuestionsFile;
  state: WardMapState;
  setState: (next: Partial<WardMapState>) => void;
}) {
  const { questions } = files;
  const question = questions[state.question];
  const wards = useMemo(() => wardOptions(questions), [questions]);
  const options = questionOptions(questions, question.ward);
  const changed = [state.metric !== "min", state.who !== "all", state.background !== "time"].filter(Boolean).length;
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
      {hasRelChoice(question) ? <Field label="Gdzie rozliczone" htmlFor="ward-map-rel" help={relHelp(question)}>
        <SegmentedControl id="ward-map-rel" fullWidth size="xs" className="mantine-segmented" value={state.rel} onChange={(value) => setState({ rel: value as WardRel })}
          data={[{ value: "na", label: "Na oddziale" }, { value: "all", label: "Wszystkie" }]} />
      </Field> : null}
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
        <Field label="Tło mapy" htmlFor="ward-map-background" help="Dojazd: czas albo km do najbliższej placówki. Kto dokąd: kolor = najbliższy adres oddziału, więc granica kolorów to granica obszaru, z którego najbliżej jest do danej placówki.">
          <SegmentedControl id="ward-map-background" fullWidth size="xs" className="mantine-segmented" value={state.background} onChange={(value) => setState({ background: value as WardMapState["background"] })}
            data={[{ value: "time", label: "Dojazd" }, { value: "catch", label: "Kto dokąd" }]} />
        </Field>
      </details>
    </Section>
  </div>;
}
