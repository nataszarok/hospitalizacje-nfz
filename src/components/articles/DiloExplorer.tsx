"use client";

import { Select, TextInput } from "@mantine/core";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChartExpand } from "@/components/portal/ChartExpand";
import { LoadingStatus, Skeleton } from "@/components/portal/Skeleton";
import { SortableTableHeader } from "@/components/SortableTableHeader";
import {
  decodeDilo, DILO_DATA_PATH, DILO_MASKED_SIZE, DILO_SIZES, diloPlaces, diloPointSize, diloTotals, filterDilo, formatCards, formatRate, isMasked, matchPlaces, shareBelow,
  type DiloFile, type DiloProvider, type DiloSizeId,
} from "@/lib/diloArticle";
import { OTHER_POINT } from "@/lib/chartPalette";
import { cachedResource, parseMaybeGzip } from "@/lib/hospitalData";
import { plural } from "@/lib/jgpDescription";
import { sortTableRows, type SortDirection } from "@/lib/tableSort";
import { DILO_PICK_COLOR, DiloScatter } from "./DiloScatter";
import styles from "./Article.module.css";
import expandable from "./ExpandableTable.module.css";
import own from "./DiloExplorer.module.css";

/** `no-cache`: przeglądarka pyta serwer, czy plik się zmienił (304, gdy nie). Stary plik z pamięci podręcznej nie pasowałby do nowego kodu. */
export const diloResource = cachedResource<DiloProvider[]>(() =>
  fetch(DILO_DATA_PATH, { cache: "no-cache" }).then(parseMaybeGzip).then((file: DiloFile) => decodeDilo(file)));

const PAGE = 15;
const CHART_HEIGHT = 440;
const ALL = "";
/** Najwięcej pozycji na liście w jednej grupie: dalej prowadzi wpisywanie tekstu. */
const PLACE_LIMIT = 60;
const count = (value: number) => value.toLocaleString("pl-PL");
const oneDecimal = (value: number) => value.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

type SortKey = "name" | "patients" | "cards" | "rate";
/** Brak liczby (placówka tylko w jednym arkuszu) jest zawsze poniżej zera, czyli za znanymi wartościami przy sortowaniu malejącym. */
const SORT_VALUE: Record<SortKey, (p: DiloProvider) => string | number> = {
  name: (p) => p.name.replace(/^["„\s]+/, ""),
  patients: (p) => p.patients ?? -1,
  cards: (p) => (p.low === null ? -1 : p.low + p.high!),
  rate: (p) => p.rate ?? -1,
};

/** Adres przeglądarki: `?ow=<oddział>&miejsce=<miejscowość albo powiat>&placowka=<oddział|kod>` (link do widoku, bez dopisywania historii). */
function writeUrl(region: string | null, place: string | null, selected: string | null) {
  const url = new URL(window.location.href);
  for (const [name, value] of [["ow", region], ["miejsce", place], ["placowka", selected]] as const) {
    if (value) url.searchParams.set(name, value); else url.searchParams.delete(name);
  }
  window.history.replaceState(window.history.state, "", url);
}

/** Wybrana placówka: liczby, porównanie z oddziałem i krajem, uwaga o ukrytej albo brakującej liczbie. */
function SelectedProvider({ provider, providers, countryRate, onClear }: { provider: DiloProvider; providers: DiloProvider[]; countryRate: number; onClear: () => void }) {
  const region = useMemo(() => providers.filter((p) => p.region === provider.region), [providers, provider.region]);
  const regionTotals = useMemo(() => diloTotals(region), [region]);
  const below = provider.low === provider.high ? shareBelow(region, provider) : null;
  return <div className={own.selected}>
    <div className={own.selectedHead}>
      <div>
        <strong>{provider.name}</strong>
        <span className={styles.cellNote}>{[provider.city, provider.region, `kod ${provider.code}`].filter(Boolean).join(" · ")}</span>
      </div>
      <button type="button" className={own.clear} onClick={onClear}>Wyczyść wybór</button>
    </div>
    <dl className={own.facts}>
      <div><dt>Karty DiLO w roku</dt><dd>{formatCards(provider)}</dd></div>
      <div><dt>Pacjenci na liście</dt><dd>{provider.patients === null ? "brak danych" : count(provider.patients)}</dd></div>
      <div><dt>Karty na 1000 pacjentów</dt><dd>{formatRate(provider)}</dd></div>
    </dl>
    <p>
      Średnio w oddziale ({provider.region}): {oneDecimal(regionTotals.rate)} karty na 1000 pacjentów. W kraju: {oneDecimal(countryRate)}.
      {below !== null ? ` Mniej kart na 1000 pacjentów niż ta placówka ma ${Math.round(below)}% placówek w oddziale.` : null}
      {provider.low !== null && provider.low !== provider.high ? " NFZ nie podaje liczb od 1 do 4, dlatego dokładna liczba kart nie jest znana." : null}
      {provider.low === null ? " Placówki nie ma w wykazie wystawionych kart. Najpewniej nie wystawiła żadnej, ale NFZ nie pisze tego wprost." : null}
      {provider.patients === null ? " Placówka wystawiła karty w ciągu roku, ale w grudniu nie miała listy pacjentów." : null}
    </p>
  </div>;
}

/**
 * Przeglądarka placówek POZ w artykule o kartach DiLO: filtry → wybrana placówka → wykres → tabela. Wykres i tabela
 * pokazują ten sam zbiór; kliknięcie kropki albo nazwy wybiera placówkę. Domyślnie tabela od największych placówek:
 * sortowanie po wskaźniku stawiałoby na górze małe placówki z kilkudziesięcioma kartami.
 */
export function DiloExplorer({ regions, countryRate }: { regions: string[]; countryRate: number }) {
  const [providers, setProviders] = useState<DiloProvider[] | null>(() => diloResource.peek());
  const [failed, setFailed] = useState(false);
  const [region, setRegion] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [size, setSize] = useState<DiloSizeId | null>(null);
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: "patients", direction: "desc" });
  const [limit, setLimit] = useState(PAGE);
  const topRef = useRef<HTMLDivElement>(null);
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    let active = true;
    diloResource.load().then((loaded) => {
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      const urlRegion = params.get("ow"), urlPlace = params.get("miejsce"), urlProvider = params.get("placowka");
      if (urlRegion && regions.includes(urlRegion)) setRegion(urlRegion);
      const places = diloPlaces(loaded);
      if (urlPlace && [...places.towns, ...places.counties].some((item) => item.value === urlPlace)) setPlace(urlPlace);
      if (urlProvider && loaded.some((p) => p.key === urlProvider)) setSelectedKey(urlProvider);
      setProviders(loaded);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [regions]);

  const shown = useMemo(() => filterDilo(providers ?? [], { place, region, size, query: deferredQuery }), [providers, place, region, size, deferredQuery]);
  const placeData = useMemo(() => {
    const { towns, counties } = diloPlaces(providers ?? []);
    const inRegion = (item: { region: string }) => !region || item.region === region;
    return [{ group: "Miejscowości", items: towns.filter(inRegion) }, { group: "Powiaty", items: counties.filter(inRegion) }];
  }, [providers, region]);
  const totals = useMemo(() => diloTotals(shown), [shown]);
  const sorted = useMemo(() => sortTableRows(shown, sort.direction, SORT_VALUE[sort.key]), [shown, sort]);
  const selected = useMemo(() => providers?.find((p) => p.key === selectedKey) ?? null, [providers, selectedKey]);

  if (failed) return <p className={styles.note} role="alert">Nie udało się wczytać danych placówek. Odśwież stronę.</p>;
  if (!providers) return <div><LoadingStatus>Wczytywanie placówek POZ</LoadingStatus><Skeleton height={64} /><Skeleton height={CHART_HEIGHT} style={{ marginTop: 12 }} /></div>;

  const select = (key: string | null) => { setSelectedKey(key); writeUrl(region, place, key); };
  const changePlace = (value: string | null) => { setPlace(value); setLimit(PAGE); writeUrl(region, value, selectedKey); };
  const changeRegion = (value: string | null) => {
    // Miejscowość spoza nowego oddziału dałaby pusty wynik.
    const kept = !value || place?.split("|")[1] === value ? place : null;
    setRegion(value || null); setPlace(kept); setLimit(PAGE); writeUrl(value || null, kept, selectedKey);
  };
  const clearFilters = () => { setQuery(""); setSize(null); setRegion(null); setPlace(null); setLimit(PAGE); writeUrl(null, null, selectedKey); };
  const sortBy = (key: SortKey) => {
    setSort((now) => (now.key === key ? { key, direction: now.direction === "asc" ? "desc" : "asc" } : { key, direction: key === "name" ? "asc" : "desc" }));
    setLimit(PAGE);
  };
  const placeLabel = placeData.flatMap((group) => group.items).find((item) => item.value === place)?.label;
  const header = (key: SortKey, label: string, className?: string) =>
    <SortableTableHeader label={label} active={sort.key === key} direction={sort.direction} onSort={() => sortBy(key)} className={className} />;
  const filtered = !!place || !!region || !!size || !!query.trim();
  const narrowed = shown.length > 0 && shown.length < providers.length;
  const chart = (height: number) =>
    <DiloScatter providers={providers} shown={shown} selected={selected} countryRate={countryRate} height={height} onSelect={select} />;

  return <div ref={topRef} className={own.explorer}>
    <div className={own.filters}>
      <Select className="mantine-filter" label="Miejscowość lub powiat" placeholder="Wybierz lub wpisz, np. Słupsk" value={place} onChange={changePlace}
        data={placeData} searchable clearable maxDropdownHeight={340} selectFirstOptionOnChange nothingFoundMessage="Brak wyników"
        filter={({ options, search }) => options.flatMap((option) => {
          if (!("group" in option)) return [];
          // Po wyborze pole zawiera pełny podpis: ponowne otwarcie pokazuje całą listę, nie jedną pozycję.
          const text = option.items.some((item) => item.label === search) || search === placeLabel ? "" : search;
          const items = matchPlaces(option.items, text, PLACE_LIMIT);
          return items.length ? [{ ...option, items }] : [];
        })}
        comboboxProps={{ withinPortal: true, shadow: "md" }} />
      <TextInput className="mantine-filter" label="Nazwa placówki" placeholder="np. Medyk" type="search" value={query}
        onChange={(event) => { setQuery(event.currentTarget.value); setLimit(PAGE); }} />
      <Select className="mantine-filter" label="Oddział NFZ" value={region ?? ALL} onChange={changeRegion} allowDeselect={false}
        data={[{ value: ALL, label: "Cała Polska" }, ...regions]} comboboxProps={{ withinPortal: true, shadow: "md" }} />
      <Select className="mantine-filter" label="Wielkość placówki" value={size ?? ALL} allowDeselect={false}
        onChange={(value) => { setSize((value || null) as DiloSizeId | null); setLimit(PAGE); }}
        data={[{ value: ALL, label: "Każda" }, ...DILO_SIZES.map((item) => ({ value: item.id, label: item.label }))]} comboboxProps={{ withinPortal: true, shadow: "md" }} />
    </div>

    <p className={own.summary} aria-live="polite">
      <span>{shown.length === 0 ? "Brak placówek. Zmień tekst albo filtry." : <>
        <b>{count(shown.length)}</b> {plural(shown.length, "placówka", "placówki", "placówek")}
        {totals.patients > 0 ? <> · <b>{oneDecimal(totals.rate)}</b> karty na 1000 pacjentów</> : null}
        {filtered ? <> · w kraju {oneDecimal(countryRate)}</> : null}
      </>}</span>
      {filtered ? <button type="button" className={own.clear} onClick={clearFilters}>Wyczyść filtry</button> : null}
    </p>

    <div aria-live="polite">{selected
      ? <SelectedProvider provider={selected} providers={providers} countryRate={countryRate} onClear={() => select(null)} />
      : <p className={own.hint}>Wybierz kropkę na wykresie albo nazwę w tabeli, żeby zobaczyć placówkę na tle oddziału i kraju.</p>}</div>

    <ChartExpand title="Pacjenci i karty DiLO w placówkach POZ">{(expanded) => chart(expanded ? 620 : CHART_HEIGHT)}</ChartExpand>
    <ul className={own.legend} aria-label="Legenda wykresu" style={narrowed ? { "--dilo-point": DILO_PICK_COLOR, "--dilo-ring": DILO_PICK_COLOR } as CSSProperties : undefined}>
      {narrowed ? <>
        <li><span><i className={own.dot} style={{ width: 10, height: 10 }} />placówki z filtra ({count(shown.length)})</span></li>
        <li><span><i className={own.dot} style={{ width: 10, height: 10, background: OTHER_POINT }} />pozostałe placówki</span></li>
      </> : null}
      <li>Karty na 1000 pacjentów:{[2, 5, 10, 30].map((rate) => <span key={rate}><i className={own.dot} style={{ width: diloPointSize(rate), height: diloPointSize(rate) }} />{rate}</span>)}</li>
      <li><span><i className={own.ring} style={{ width: DILO_MASKED_SIZE + 3, height: DILO_MASKED_SIZE + 3 }} />mniej niż 5 kart</span></li>
      <li><span><i className={own.line} />średnia kraju</span></li>
      {selected ? <li><span><i className={own.star} aria-hidden>★</i>wybrana placówka</span></li> : null}
    </ul>

    <div className="priority-table">
      <table className={`${styles.table} ${own.table} sticky-head`}>
        <caption>Placówki POZ: {count(Math.min(limit, sorted.length))} z {count(sorted.length)}</caption>
        <thead><tr>
          {header("name", "Placówka")}
          {header("patients", "Pacjenci", `${styles.num} col-p2`)}
          {header("cards", "Karty DiLO", styles.num)}
          {header("rate", "Na 1000 pacjentów", styles.num)}
        </tr></thead>
        <tbody>{sorted.slice(0, limit).map((p) => <tr key={p.key} className={p === selected ? own.active : undefined}>
          <th scope="row">
            <button type="button" className={own.name} aria-pressed={p === selected} onClick={() => {
              select(p === selected ? null : p.key);
              if (p !== selected) topRef.current?.scrollIntoView?.({ block: "start" });
            }}>{p === selected ? <span className={own.star} aria-hidden>★ </span> : null}{p.name}</button>
            <span className={styles.cellNote}>{[p.city, p.region].filter(Boolean).join(" · ")}<span className="col-p2-fallback">{p.patients === null ? "" : ` · ${count(p.patients)} pacj.`}</span></span>
          </th>
          <td className={`${styles.num} col-p2`}>{p.patients === null ? "—" : count(p.patients)}</td>
          <td className={styles.num}>{p.low === null ? <span className={own.missing}>brak w wykazie</span> : formatCards(p)}</td>
          <td className={styles.num}>{formatRate(p)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {sorted.length > limit ? <button type="button" className={expandable.more} onClick={() => setLimit((now) => now + PAGE * 2)}>Pokaż kolejne {Math.min(PAGE * 2, sorted.length - limit)}</button> : null}
    {shown.some(isMasked) ? <p className={styles.tableNote}>„&lt;5” oznacza od 1 do 4 kart: NFZ nie podaje dokładnej liczby. Na wykresie takie placówki stoją na wysokości 2,5.</p> : null}
  </div>;
}
