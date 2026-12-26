"use client";

import { NumberInput, SegmentedControl, Select } from "@mantine/core";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SidebarField as Field, SidebarSection as Section } from "@/components/explorer/ExplorerSidebar";
import explorer from "@/components/explorer/Explorer.module.css";
import { HelpLines, InfoTip } from "@/components/InfoTip";
import { defaultRel, hasRelChoice, maxFacilityValue, questionOptions, wardInText, wardOptions, type WardQuestion, type WardQuestionsFile, type WardRel } from "@/lib/wardMap";
import { defaultWardMapState, type WardMapState } from "@/lib/wardMapUrlState";
import styles from "./WardMap.module.css";

/** Lista nad arkuszem ustawień na telefonie (`BottomSheet`, z-index 401). */
const COMBOBOX = { withinPortal: true, shadow: "md", zIndex: 410, hideDetached: false } as const;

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
    ["Na oddziale:", `szpitale z oddziałem „${ward}” (co najmniej jedna hospitalizacja na tym oddziale w 2025 r.; oddział z łóżkami w rejestrze RPWDL albo zwykła hospitalizacja w umowie).`],
    ["Wszystkie:", `także szpitale bez tego oddziału, które rozliczyły jego typowe świadczenia na innym oddziale albo tylko planowo, bez oddziału w rejestrze. Typowe świadczenia to ${question.tJ?.length ?? 0} grup JGP, które w kraju w co najmniej 60% rozlicza się na oddziale „${ward}”. Dojazd: do najbliższego z tych szpitali.`],
  ]} />;
}

const WARD_HELP = "Rodzaj oddziału szpitalnego. Szpital ma oddział, gdy w 2025 r. rozliczył na nim co najmniej jedną hospitalizację (kod oddziału w zakresie umowy NFZ) i ma ten oddział z łóżkami w rejestrze RPWDL albo prowadzi zwykłą hospitalizację. Liczymy szpitale publiczne i prywatne. Pomijamy ośrodki bez oddziału, np. tylko z leczeniem jednego dnia. Oddział obejmuje kod dla dorosłych i kod dla dzieci.";
const SCOPE_HELP = "Cały oddział, wariant według wieku pacjenta (dorośli 18+, dzieci 0–17) albo wybrane świadczenia (grupy JGP).";
/** Objaśnienie „Zakres”: co liczy każda opcja z grupami JGP. */
export function scopeHelp(questions: Record<string, WardQuestion>, ward: string) {
  const services = Object.values(questions).filter((q) => q.ward === ward && q.jLabel && q.jgp?.length);
  return <HelpLines lines={[SCOPE_HELP, ...services.map((q) => [`${q.jLabel}:`, `grupy ${q.jgp!.join(", ")}${q.contracts?.length ? `, tylko w zakresach umów ${q.contracts.join(", ")} (finansowane osobno, poza ryczałtem)` : ""}.`] as [string, string])]} />;
}
/** Objaśnienie „Min. hospitalizacji”: na co wpływa próg i co liczy. */
const minHelp = (question: WardQuestion) => <HelpLines lines={[
  `Na mapie zostają placówki, które w 2025 r. miały co najmniej tyle hospitalizacji${question.jLabel ? ` „${question.jLabel}”` : ""}, ile pokazuje dymek kropki. 1 = wszystkie.`,
  "Próg zmienia wszystko na stronie: kropki, dojazd na mapie, liczby u góry, wykres, ranking i symulację. Pacjent jedzie do najbliższej placówki, która zostaje.",
  "Hospitalizacje „<5” liczymy jako 1, więc małe placówki mogą mieć ich w rzeczywistości więcej.",
]} />;
/** Tyle ms od ostatniej cyfry strona czeka z przeliczeniem. */
const MIN_DELAY = 500;

/** Pole progu: przelicza po krótkiej przerwie w pisaniu, po Enter i po wyjściu z pola. Puste pole = 1. */
export function MinValueInput({ id, value, max, onChange }: { id: string; value: number; max: number; onChange: (value: number) => void }) {
  const [text, setText] = useState<string | number>(value); const [shown, setShown] = useState(value);
  if (shown !== value) { setShown(value); setText(value); }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = (raw: string | number) => {
    clearTimeout(timer.current);
    const next = Math.min(max, Math.max(1, Math.round(Number(raw)) || 1));
    setText(next); if (next !== value) onChange(next);
  };
  return <NumberInput id={id} className="mantine-filter" hideControls inputMode="numeric" value={text} min={1} max={max} step={10} startValue={10} allowDecimal={false} allowNegative={false} clampBehavior="blur"
    onChange={(raw) => { setText(raw); clearTimeout(timer.current); if (raw !== "") timer.current = setTimeout(() => commit(raw), MIN_DELAY); }}
    onBlur={() => commit(text)} onKeyDown={(event) => { if (event.key === "Enter") commit(text); }} />;
}

const METRIC_HELP = "Czas dojazdu samochodem albo długość najszybszej trasy w kilometrach.";
const TRAFFIC_HELP = "Bez korków: czas przejazdu samochodem przy ruchu swobodnym. Szczyt: szacunek dla godzin szczytu (wolniejsze drogi w miastach i na wjazdach). Przy mierze „km drogą” korki nie mają znaczenia.";

/** Pole paska nad mapą: etykieta jak w filtrach katalogu `/szpitale` (mała, szara), „?” i kontrolka. */
function BarField({ label, htmlFor, help, wide, narrow, children }: { label: string; htmlFor: string; help: ReactNode; wide?: boolean; narrow?: boolean; children: ReactNode }) {
  return <div className={`${styles.barField} ${wide ? styles.barFieldWide : narrow ? styles.barFieldNarrow : ""}`}>
    <div className={styles.barLabelRow}>
      <label className={styles.barLabel} htmlFor={htmlFor}>{label}</label>
      <InfoTip label={help} ariaLabel={`Objaśnienie: ${label}`} />
    </div>
    {children}
  </div>;
}

/**
 * Ustawienia mapy oddziałów: oddział i wariant (albo świadczenia), „Gdzie rozliczone”, miara, korki — wszystko widoczne od razu. Liczymy zawsze pacjentów (`who: "pat"`).
 * `layout="bar"`: pasek nad mapą, jak filtry katalogu `/szpitale` (komputer), z „Przywróć domyślne”; bez miary i korków —
 * te są w linii tytułu mapy (`WardTravelControls`);
 * `layout="panel"`: sekcje jak panel eksploratora (arkusz na telefonie). Jednostka tła (siatka, gminy, powiaty) jest przełącznikiem na mapie.
 */
export function WardMapSidebar({ files, state, setState, idPrefix = "ward-map", layout = "panel", actions }: {
  files: WardQuestionsFile;
  state: WardMapState;
  setState: (next: Partial<WardMapState>) => void;
  /** Przedrostek id pól: pasek na komputerze i arkusz na telefonie są w DOM naraz. */
  idPrefix?: string;
  layout?: "bar" | "panel";
  /** Pasek: przyciski na końcu linii, po „Przywróć domyślne” (np. pełny ekran). */
  actions?: ReactNode;
}) {
  const { questions } = files;
  const question = questions[state.question];
  const wards = useMemo(() => wardOptions(questions), [questions]);
  const options = questionOptions(questions, question.ward);
  const setQuestion = (pid: string) => setState({ question: pid, rel: defaultRel(questions[pid]) });
  const id = (name: string) => `${idPrefix}-${name}`;

  const ward = <Select id={id("ward")} value={question.ward} data={wards} searchable allowDeselect={false} comboboxProps={COMBOBOX} className="mantine-filter"
    onChange={(value) => value && setQuestion(questionOptions(questions, value)[0].value)} />;
  const scope = options.length > 1 ? <Select id={id("scope")} value={state.question} data={options} allowDeselect={false} comboboxProps={COMBOBOX} className="mantine-filter"
    onChange={(value) => value && setQuestion(value)} /> : null;
  const rel = hasRelChoice(question) ? <SegmentedControl id={id("rel")} fullWidth size="xs" className="mantine-segmented" value={state.rel} onChange={(value) => setState({ rel: value as WardRel })}
    data={[{ value: "na", label: "Na oddziale" }, { value: "all", label: "Wszystkie" }]} /> : null;
  const metric = <SegmentedControl id={id("metric")} fullWidth size="xs" className="mantine-segmented" value={state.metric}
    onChange={(value) => setState(value === "km" ? { metric: "km", traffic: "free" } : { metric: "min" })}
    data={[{ value: "min", label: "Czas" }, { value: "km", label: "Km drogą" }]} />;
  const traffic = <SegmentedControl id={id("traffic")} fullWidth size="xs" className="mantine-segmented" value={state.traffic} disabled={state.metric === "km"}
    onChange={(value) => setState({ traffic: value as WardMapState["traffic"] })}
    data={[{ value: "free", label: "Bez korków" }, { value: "peak", label: "Szczyt" }]} />;

  const minValue = <MinValueInput id={id("min")} value={state.minValue} max={maxFacilityValue(question, state.rel)} onChange={(value) => setState({ minValue: value })} />;

  if (layout === "bar") {
    const defaults = defaultWardMapState(questions);
    const changed = state.question !== defaults.question || state.rel !== defaults.rel || state.metric !== defaults.metric || state.traffic !== defaults.traffic || state.minValue !== defaults.minValue;
    return <div className={styles.bar} role="region" aria-label="Ustawienia mapy">
      <BarField label="Oddział" htmlFor={id("ward")} help={WARD_HELP} wide>{ward}</BarField>
      {scope ? <BarField label="Zakres" htmlFor={id("scope")} help={scopeHelp(questions, question.ward)} wide>{scope}</BarField> : null}
      {rel ? <BarField label="Gdzie rozliczone" htmlFor={id("rel")} help={relHelp(question)}>{rel}</BarField> : null}
      <BarField label="Min. hospitalizacji" htmlFor={id("min")} help={minHelp(question)} narrow>{minValue}</BarField>
      <div className={styles.barActions}>
        <button type="button" className={styles.barReset} disabled={!changed}
          onClick={() => setState({ question: defaults.question, rel: defaults.rel, metric: defaults.metric, traffic: defaults.traffic, minValue: defaults.minValue })}>Przywróć domyślne</button>
        {actions}
      </div>
    </div>;
  }

  return <div className={explorer.sidebarInner} role="region" aria-label="Ustawienia mapy">
    <Section title="Oddział">
      <Field label="Oddział" htmlFor={id("ward")} help={WARD_HELP}>{ward}</Field>
      {scope ? <Field label="Zakres" htmlFor={id("scope")} help={scopeHelp(questions, question.ward)}>{scope}</Field> : null}
      {rel ? <Field label="Gdzie rozliczone" htmlFor={id("rel")} help={relHelp(question)}>{rel}</Field> : null}
      <Field label="Min. hospitalizacji" htmlFor={id("min")} help={minHelp(question)}>{minValue}</Field>
    </Section>
    <Section title="Dojazd">
      <Field label="Miara" htmlFor={id("metric")} help={METRIC_HELP}>{metric}</Field>
      <Field label="Korki" htmlFor={id("traffic")} help={TRAFFIC_HELP}>{traffic}</Field>
    </Section>
  </div>;
}

/** Miara i korki w linii tytułu karty mapy (komputer). Na telefonie są w arkuszu ustawień (`layout="panel"`). */
export function WardTravelControls({ state, setState }: { state: WardMapState; setState: (next: Partial<WardMapState>) => void }) {
  return <div className={styles.travelControls}>
    <SegmentedControl id="ward-map-head-metric" size="xs" className="mantine-segmented" aria-label="Miara" value={state.metric}
      onChange={(value) => setState(value === "km" ? { metric: "km", traffic: "free" } : { metric: "min" })}
      data={[{ value: "min", label: "Czas" }, { value: "km", label: "Km drogą" }]} />
    <SegmentedControl id="ward-map-head-traffic" size="xs" className="mantine-segmented" aria-label="Korki" value={state.traffic} disabled={state.metric === "km"}
      onChange={(value) => setState({ traffic: value as WardMapState["traffic"] })}
      data={[{ value: "free", label: "Bez korków" }, { value: "peak", label: "Szczyt" }]} />
    <InfoTip ariaLabel="Objaśnienie: miara i korki" label={<HelpLines lines={[["Czas albo km:", METRIC_HELP], ["Korki:", TRAFFIC_HELP]]} />} />
  </div>;
}
