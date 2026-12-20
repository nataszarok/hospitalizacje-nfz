"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChartTooltip, TooltipHead, TooltipLines } from "@/components/ChartTooltip";
import { HospitalLink } from "@/components/TableLinks";
import { FinanceLegend, hospitalsText } from "@/components/finance/FinanceCharts";
import { useFitList } from "@/components/finance/FinanceLiquidityMap";
import { CHART_COLORS } from "@/lib/chartPalette";
import { byHospitalizations, CONTROL_DOT_RADIUS, controlDotRadius, formatDay, type ControlMapRow } from "@/lib/controlsReport";
import { formatCityName, formatPln } from "@/lib/formatters";
import { catalogFacilityDots } from "@/lib/hospitalCatalog";
import type { RegionsMap } from "@/lib/jgpCard";
import { plural } from "@/lib/jgpDescription";
import { hospitalHref } from "@/lib/portalLinks";
import type { CitiesMap } from "@/lib/regions";
import { loadCitiesMap, loadRegionsMap } from "@/lib/staticData";
import { elementBox, type Box } from "@/lib/tooltipPosition";
import base from "@/components/jgp/JgpPage.module.css";
import catalog from "@/components/hospitals/HospitalCatalog.module.css";
import styles from "@/components/finance/FinanceReport.module.css";

/** Widoki mapy: szpitale bez kontroli, skutki finansowe (wielkość = kwota), liczba kontroli (wielkość = liczba). */
export const CONTROL_MAP_VIEWS = [
  { key: "bez", label: "Bez kontroli" },
  { key: "kwota", label: "Skutki" },
  { key: "liczba", label: "Liczba" },
] as const;
export type ControlMapView = (typeof CONTROL_MAP_VIEWS)[number]["key"];

/** Podmioty na mapie w widokach skutków i liczby: same szpitale albo także poradnie specjalistyczne (AOS). */
export const CONTROL_MAP_SUBJECTS = [
  { key: "szpitale", label: "Szpitale" },
  { key: "aos", label: "Szpitale i poradnie AOS" },
] as const;
export type ControlMapSubjects = (typeof CONTROL_MAP_SUBJECTS)[number]["key"];

const controlsText = (n: number) => `${n.toLocaleString("pl-PL")} ${plural(n, "kontrola", "kontrole", "kontroli")}`;

/** Wartość kropki w widoku: wielkość i kolejność upakowania w mieście (największa w środku). „Bez kontroli”: hospitalizacje szpitala bez kontroli. */
function viewValue(row: ControlMapRow, view: ControlMapView) {
  if (view === "kwota") return row.amount;
  if (view === "liczba") return row.count;
  return row.count ? 0 : row.hospital.hosp;
}

/** Największy promień kropki w widoku: liczba kontroli mniejsza (prawie każdy szpital ma kontrolę, duże kropki się zlewają). */
const VIEW_RADIUS: Record<ControlMapView, number> = { bez: 14, kwota: CONTROL_DOT_RADIUS.max, liczba: 12 };

/**
 * Mapa szpitali w rejestrze kontroli (układ jak mapa płynności i mapa katalogu): kropka = szpital (sieć PSZ i szpitale spoza
 * sieci z kontrolą) w mieście siedziby, szpitale jednego miasta upakowane wokół punktu miasta (`catalogFacilityDots`).
 * W widokach skutków i liczby drugi przełącznik dokłada poradnie specjalistyczne (AOS, `clinics`): kropka w mieście kontroli,
 * w kolorze skali neutralnej (kategoria poza główną grupą, DESIGN.md 2.2). Miasta spoza słownika miast: `places`.
 * Przełącznik nad mapą zmienia widok:
 * - „Bez kontroli”: szpital bez żadnej kontroli w kolorze danych, wielkość = hospitalizacje w roku `hospYear`; pozostałe szare, najmniejsze;
 * - „Skutki finansowe”: wielkość = suma skutków finansowych kontroli szpitala (`controlDotRadius`, pierwiastek), szpitale
 *   bez skutków najmniejsze i szare;
 * - „Liczba kontroli”: wielkość = liczba kontroli, szpitale bez kontroli najmniejsze i szare.
 * Kliknięcie kropki otwiera kartę szpitala (gdy jest). Duże kropki pod spodem, małe na wierzchu.
 */
export function ControlsHospitalMap({ rows: hospitalRows, clinics = [], places = [], range, hospYear }: {
  rows: ControlMapRow[]; clinics?: ControlMapRow[]; places?: [string, number, number][]; range: string; hospYear: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<ControlMapView>("bez");
  const [subjects, setSubjects] = useState<ControlMapSubjects>("szpitale");
  const withClinics = view !== "bez" && subjects === "aos" && clinics.length > 0;
  const rows = useMemo(() => withClinics ? [...hospitalRows, ...clinics] : hospitalRows, [withClinics, hospitalRows, clinics]);
  const [maps, setMaps] = useState<{ regions: RegionsMap; cities: CitiesMap } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadRegionsMap(), loadCitiesMap()])
      .then(([regions, cities]) => { if (!cancelled) setMaps({ regions, cities }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const max = useMemo(() => Math.max(0, ...rows.map((r) => viewValue(r, view))), [rows, view]);
  const { dots, missing } = useMemo(() => {
    if (!maps) return { dots: [], missing: 0 };
    // `latest` > 0 dla każdego szpitala: kropka jest także przy zerze (najmniejsza).
    const mapRows = rows.filter((r) => r.hospital.city).map((row) => ({ key: row.hospital.key, city: row.hospital.city!, latest: viewValue(row, view) + 1e-6, row }));
    const cities = [...maps.cities.cities, ...places.map(([name, x, y]) => [name, "", x, y] as [string, string, number, number])];
    return catalogFacilityDots(mapRows, cities, (value) => controlDotRadius(value, max, VIEW_RADIUS[view]));
  }, [maps, rows, view, max, places]);
  const ordered = useMemo(() => [...dots].sort((a, b) => b.r - a.r), [dots]);
  const [hover, setHover] = useState<{ row: ControlMapRow; anchor: Box } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, height] = maps?.regions.viewBox ?? [1000, 946];
  const open = (row: ControlMapRow) => {
    if (row.clinic) return;
    const [ow, nip] = row.hospital.key.split("|");
    const href = row.hospital.card ? hospitalHref(ow, nip) : null;
    if (href) router.push(href);
  };
  const highlighted = (row: ControlMapRow) => view === "bez" ? row.count === 0 : viewValue(row, view) > 0;
  const sizeLegend = sizeSamples(max, view).map((value) => ({
    label: view === "kwota" ? formatPln(value) : view === "liczba" ? controlsText(value) : `${value.toLocaleString("pl-PL")} hosp.`,
    color: CHART_COLORS.data, size: controlDotRadius(value, max, VIEW_RADIUS[view]) * 1.2,
  }));
  const label = { bez: "szpitale bez kontroli", kwota: "skutki finansowe", liczba: "liczba kontroli" }[view];
  const color = (row: ControlMapRow) => !highlighted(row) ? CHART_COLORS.dataNeutralFaint : row.clinic ? CHART_COLORS.dataNeutralStrong : CHART_COLORS.data;
  const cardText = (row: ControlMapRow) => row.clinic ? null : row.hospital.card ? "Kliknij, aby otworzyć kartę szpitala" : "Szpital bez karty";

  return <div className={styles.mapBlock}>
    <div className={base.segmented} role="group" aria-label="Widok mapy">
      {CONTROL_MAP_VIEWS.map((v) => <button key={v.key} type="button" aria-pressed={v.key === view} onClick={() => setView(v.key)}>{v.label}</button>)}
    </div>
    {view !== "bez" && clinics.length ? <div className={base.segmented} role="group" aria-label="Podmioty na mapie">
      {CONTROL_MAP_SUBJECTS.map((v) => <button key={v.key} type="button" aria-pressed={v.key === subjects} onClick={() => setSubjects(v.key)}>{v.label}</button>)}
    </div> : null}
    <div ref={wrapRef} className={catalog.mapWrap} onMouseLeave={() => setHover(null)}>
      {maps ? <svg className={catalog.map} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Mapa: ${withClinics ? "szpitale i poradnie" : "szpitale"}, ${label}, ${range}`}>
        {maps.regions.regions.map(([code, name, path]) => <path key={code} d={path} className={styles.mapRegion}><title>{name}</title></path>)}
        {ordered.map((dot) => {
          const { row } = dot.row;
          const on = highlighted(row);
          return <circle
            key={dot.row.key}
            cx={dot.x}
            cy={dot.y}
            r={dot.r}
            fill={color(row)}
            fillOpacity={on ? 0.75 : 1}
            stroke={CHART_COLORS.background}
            strokeWidth={1.2}
            className={styles.mapDot}
            role={row.clinic ? undefined : "button"}
            tabIndex={0}
            aria-label={`${row.hospital.name}, ${formatCityName(row.hospital.city ?? "")}: ${row.count ? `${controlsText(row.count)}, skutki ${formatPln(row.amount)}` : "bez kontroli"}`}
            onClick={() => open(row)}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(row); } }}
            onMouseEnter={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
            onMouseLeave={() => setHover(null)}
            onFocus={(event) => setHover({ row, anchor: elementBox(event.currentTarget) })}
            onBlur={() => setHover(null)}
          />;
        })}
      </svg> : <div className={catalog.mapPlaceholder} role="status" aria-label={failed ? undefined : "Wczytywanie mapy"}>{failed ? "Nie udało się wczytać mapy." : null}</div>}
      {hover ? <ChartTooltip anchor={hover.anchor} container={wrapRef}>
        <TooltipHead title={hover.row.hospital.name} context={`${formatCityName(hover.row.hospital.city ?? "")} · ${hover.row.hospital.level}`} />
        <TooltipLines lines={(hover.row.count ? [
          <>{hover.row.clinic ? "Kontrole AOS" : "Kontrole"}: <b>{hover.row.count.toLocaleString("pl-PL")}</b>{hover.row.negative ? `, negatywne: ${hover.row.negative}` : ""}</>,
          <>Skutki finansowe: <b>{formatPln(hover.row.amount)}</b></>,
          <>Ostatnia kontrola: {formatDay(hover.row.last)}</>,
          cardText(hover.row),
        ] : [<>Bez kontroli w latach {range}</>, <>Hospitalizacje w {hospYear} r.: <b>{hover.row.hospital.hosp.toLocaleString("pl-PL")}</b></>, cardText(hover.row)]).filter((line) => line !== null)} />
      </ChartTooltip> : null}
      <FinanceLegend items={[...sizeLegend, ...withClinics ? [{ label: "poradnia AOS", color: CHART_COLORS.dataNeutralStrong, size: CONTROL_DOT_RADIUS.min * 2 }] : [], {
        label: { bez: "z kontrolą", kwota: "bez skutków finansowych", liczba: "bez kontroli" }[view], color: CHART_COLORS.dataNeutralFaint, size: CONTROL_DOT_RADIUS.min * 1.2,
      }]} />
    </div>
    {missing ? <p className={catalog.mapNote}>{withClinics ? `${missing.toLocaleString("pl-PL")} ${plural(missing, "podmiot", "podmioty", "podmiotów")}` : hospitalsText(missing)} bez punktu: miasto spoza słownika miast (zwykle wieś).</p> : null}
  </div>;
}

/** Trzy przykładowe wartości legendy wielkości: okrągłe liczby do największej wartości widoku. */
export function sizeSamples(max: number, view: ControlMapView): number[] {
  if (max <= 0) return [];
  const steps = view === "kwota" ? [100_000, 1_000_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000, 100_000_000]
    : view === "bez" ? [1_000, 5_000, 10_000, 20_000, 50_000] : [1, 5, 10, 20, 50, 100];
  const fit = steps.filter((s) => s <= max);
  return fit.length <= 3 ? fit : [fit[0], fit[Math.floor(fit.length / 2)], fit.at(-1)!];
}

/** Szpitale sieci PSZ bez kontroli w rejestrze (lista obok mapy, przycięta do jej wysokości): od największej liczby hospitalizacji. */
export function UncontrolledList({ rows, hospYear }: { rows: ControlMapRow[]; hospYear: string }) {
  const list = useMemo(() => rows.filter((r) => r.count === 0 && r.hospital.psz).sort((a, b) => byHospitalizations(a.hospital, b.hospital)), [rows]);
  const listRef = useFitList();
  return <aside className={`${catalog.mapSide} ${styles.lowest}`} aria-label="Szpitale bez kontroli">
    <h4>Bez kontroli ({list.length}) · hosp. {hospYear}</h4>
    <ol ref={listRef} className={`${catalog.mapList} ${styles.lowestList}`}>
      {list.map((r) => {
        const [ow, nip] = r.hospital.key.split("|");
        // Sama nazwa w jednej linii (miasto w podpowiedzi): kolumna miasta łamała długie nazwy na wiele linii.
        const title = `${r.hospital.name}${r.hospital.city ? `, ${formatCityName(r.hospital.city)}` : ""}`;
        return <li key={r.hospital.key}>
          {r.hospital.card
            ? <HospitalLink owNfz={ow} nip={nip} title={title}>{r.hospital.name}</HospitalLink>
            : <span title={title}>{r.hospital.name}</span>}
          <b title={`Hospitalizacje w ${hospYear} r.`}>{r.hospital.hosp.toLocaleString("pl-PL")}</b>
        </li>;
      })}
    </ol>
  </aside>;
}
