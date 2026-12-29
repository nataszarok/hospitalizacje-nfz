"use client";

import { payWords } from "@/lib/contractTrial";
import { useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { BoxSet } from "@/components/BoxSet";
import { useElementWidth } from "@/lib/useElementWidth";
import { ChartTooltip, TooltipHead } from "@/components/ChartTooltip";
import { HelpLines, InfoTip, INFO_TIP_PHONE_QUERY } from "@/components/InfoTip";
import { CHART_COLORS } from "@/lib/chartPalette";
import { formatPln } from "@/lib/formatters";
import { wardPaymentStatus, type HospitalPageData, type WardPaymentStatus } from "@/lib/hospitalPage";
import {
  CONTRACT_BADGES, GROUP_ORDER, OTHER_KINDS, acuteSummary, PLAN, STRUCTURE_GROUPS, STRUCTURE_PARTS, clinicEntries, fieldsShown, groupOf, highlightParts, inset,
  buildingName, isKidsWard, isLightColor, layoutBuildings, matchesSearch, placesFit, planName, rowColumns, roomLabel, searchWords, shortPlaceName, squarifyRatio,
  otherEntries, placeOnlyNames, splitByComplex, wardEntries, type ContractPay, type HospitalStructure, type StructureBed, type StructureGroup, type StructurePart,
} from "@/lib/hospitalStructure";
import type { Box } from "@/lib/tooltipPosition";
import { plural } from "@/lib/jgpDescription";
import { useMediaQuery } from "@/lib/useMediaQuery";
import base from "@/components/jgp/JgpPage.module.css";
import tabs from "@/components/jgp/JgpTabs.module.css";
import card from "./HospitalCard.module.css";
import styles from "./HospitalStructure.module.css";

const integer = (value: number) => Math.round(value).toLocaleString("pl-PL");
const percent = (value: number, total: number, digits = 0) => `${((value / (total || 1)) * 100).toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
const HATCH = `repeating-linear-gradient(45deg, ${CHART_COLORS.backgroundMuted} 0 3px, ${CHART_COLORS.borderStrong} 3px 5px)`;
const swatch = (group: StructureGroup) => STRUCTURE_GROUPS[group].color === "hatch" ? HATCH : STRUCTURE_GROUPS[group].color;
const PART_SWATCH: Record<StructurePart, string> = {
  acute: `linear-gradient(90deg, ${CHART_COLORS.dataStrong}, ${CHART_COLORS.data} 40%, ${CHART_COLORS.dataSoft})`,
  psych: STRUCTURE_GROUPS.psych.color, rehab: STRUCTURE_GROUPS.rehab.color, care: STRUCTURE_GROUPS.care.color,
};
/** Zasoby bez łóżek z „Zaplecza” (miejsca z łóżkami są na rzucie). */

/** Dymek danych: szeroki ekran — `ChartTooltip` przy obiekcie; telefon — arkusz od dołu (DESIGN.md 6.3). */
interface Tip { anchor: Box; title: string; body: ReactNode }
function useDataTip() {
  const phone = useMediaQuery(INFO_TIP_PHONE_QUERY) === true;
  const [tip, setTip] = useState<Tip | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const open = (element: Element, title: string, body: ReactNode) => { const r = element.getBoundingClientRect(); setTip({ anchor: { left: r.left, top: r.top, width: r.width, height: r.height }, title, body }); };
  // Szeroki ekran: najechanie; telefon: `click` (arkusz otwarty przy dotknięciu traci `click` na rzecz swojego tła).
  const handlers = (title: string, body: () => ReactNode) => phone
    ? { onClick: (event: { currentTarget: Element }) => open(event.currentTarget, title, body()) }
    : { onMouseEnter: (event: { currentTarget: Element }) => open(event.currentTarget, title, body()), onMouseLeave: () => setTip(null) };
  return { phone, container, handlers, tip, close: () => setTip(null) };
}

function DataTip({ tip, phone, container, onClose }: { tip: Tip | null; phone: boolean; container: RefObject<HTMLDivElement | null>; onClose: () => void }) {
  if (!tip) return null;
  // Telefon: `ChartTooltip` pokazuje arkusz od dołu z tytułem w pasku (DESIGN.md 6.3).
  return <ChartTooltip anchor={tip.anchor} container={container} kind="area" onClose={onClose} sheetTitle={tip.title}>
    {phone ? tip.body : <><TooltipHead title={tip.title} /><div className={styles.tipBody}>{tip.body}</div></>}
  </ChartTooltip>;
}

/** Zakładka „Struktura”: części szpitala, rzut budynków, oddziały i poradnie z wyszukiwarką. */
export function HospitalStructureTab({ data, yearIndex }: { data: HospitalPageData; yearIndex: number }) {
  const structure = data.structure;
  if (!structure) return <section className={tabs.sec} aria-labelledby="s-struktura">
    <div className={tabs.secHead}><h2 id="s-struktura" className={tabs.secTitle}><span className={tabs.q}>Z czego składa się szpital?</span></h2></div>
    <p className={styles.empty} role="status">
      <b>Brak danych o oddziałach i łóżkach.</b> Rejestr RPWDL nie ma profilu tego świadczeniodawcy (stan {data.rpwdlYear ? `z ${data.rpwdlYear} r.` : "bieżący"}), np. gdy już nie działa.
    </p>
  </section>;
  return <>
    <PartsSection structure={structure} />
    <PlanSection data={data} structure={structure} />
    <ListsSection data={data} structure={structure} yearIndex={yearIndex} />
  </>;
}

function Head({ id, title, context, help, helpLabel, tools }: { id: string; title: string; context?: string; help: (string | [string, string])[]; helpLabel: string; tools?: ReactNode }) {
  return <div className={`${tabs.secHead} ${styles.head}`}>
    <h2 id={id} className={tabs.secTitle}>
      <span className={tabs.q}>{title}</span>{context ? <> <span className={`${tabs.ctx} ${styles.context}`}>{context}</span></> : null}{" "}
      <InfoTip ariaLabel={helpLabel} label={<HelpLines lines={help} />} />
    </h2>
    {tools}
  </div>;
}

// ── Z czego składa się szpital? ──────────────────────────────────────────────────────────────────────────────────

function PartsSection({ structure }: { structure: HospitalStructure }) {
  const { container, handlers, tip, phone, close } = useDataTip();
  const total = structure.beds.reduce((sum, row) => sum + row[5], 0);
  const manyBuildings = new Set(structure.beds.map((row) => row[0])).size > 1;
  const parts = STRUCTURE_PARTS.map(({ key, label }) => {
    const rows = structure.beds.filter((row) => STRUCTURE_GROUPS[groupOf(row[3], row[2])].part === key);
    return { key, label, rows, beds: rows.reduce((sum, row) => sum + row[5], 0) };
  }).filter((part) => part.beds > 0);
  const groupBeds = (rows: StructureBed[], group: StructureGroup) => rows.filter((row) => groupOf(row[3], row[2]) === group).reduce((sum, row) => sum + row[5], 0);
  const reg = structure.registry, out = structure.outpatient;
  return <section className={tabs.sec} aria-labelledby="s-czesci">
    <Head id="s-czesci" title="Z czego składa się szpital?" helpLabel="Jak czytać strukturę" help={[
      [`${integer(total)} łóżek`, `— wszystkie łóżka szpitala w rejestrze RPWDL${reg ? `, pod ${reg.locations} ${plural(reg.locations, "adresem", "adresami", "adresami")} w ${reg.cities} ${plural(reg.cities, "mieście", "miastach", "miastach")}` : ""}.`],
      ["Pasek", "dzieli łóżka na części szpitala. W leczeniu szpitalnym odcienie to rodzaje oddziałów — te same co na rzucie."],
      ["SOR, izba przyjęć i blok", "mają łóżka, ale nie są oddziałami. Liczymy je w leczeniu szpitalnym (kreskowanie)."],
      ["Poradnie", "nie mają łóżek, więc są tylko w osobnym boksie, nie w pasku."],
    ]} />
    <div ref={container} className={styles.relative}>
      <div className={styles.bar} role="img" aria-label={`Łóżka według części szpitala: ${parts.map((part) => `${part.label} ${integer(part.beds)}`).join(", ")}`}>
        {parts.map((part) => <span key={part.key} className={styles.barPart} style={{ flex: part.beds }}>
          {GROUP_ORDER.filter((group) => STRUCTURE_GROUPS[group].part === part.key).map((group) => {
            const beds = groupBeds(part.rows, group);
            return beds ? <i key={group} style={{ flex: beds, background: swatch(group) }} {...handlers(STRUCTURE_GROUPS[group].label, () => <>
              <span className={styles.muted}>{part.label}</span><br />{integer(beds)} łóżek · {percent(beds, total, 1)} wszystkich łóżek
              {beds !== part.beds ? <><br /><span className={styles.muted}>Cała część: {integer(part.beds)} łóżek ({percent(part.beds, total, 1)})</span></> : null}
            </>)} /> : null;
          })}
        </span>)}
      </div>
      <DataTip tip={tip} phone={phone} container={container} onClose={close} />
    </div>
    <BoxSet label="Części szpitala" items={[
      ...parts.map((part) => {
        const wards = part.rows.filter((row) => groupOf(row[3], row[2]) !== "support");
        // Leczenie szpitalne: te same liczby co nagłówek karty (`acuteSummary`).
        const codes = part.key === "acute" ? acuteSummary(structure).wards : new Set(wards.map((row) => row[3])).size;
        const names = [...new Set(wards.map((row) => planName(structure, row)))];
        const support = Object.entries(part.rows.filter((row) => groupOf(row[3], row[2]) === "support").reduce<Record<string, number>>((acc, row) => {
          const name = planName(structure, row); acc[name] = (acc[name] ?? 0) + row[5]; return acc;
        }, {}));
        const addresses = [...new Set(part.rows.map((row) => structure.addresses[row[0]][0]))];
        return {
          key: part.key,
          label: <><i style={{ background: PART_SWATCH[part.key] }} aria-hidden />{part.label}</>,
          value: <><b>{integer(part.beds)}</b> łóżek · {percent(part.beds, total)}</>,
          what: part.key !== "acute" && names.length <= 2 ? names.join(", ") : `${codes} ${plural(codes, "oddział", "oddziały", "oddziałów")}`,
          sub: [
            ...(support.length ? [`w tym ${support.map(([name, beds]) => `${name} ${beds}`).join(", ")} (nie oddziały)`] : []),
            ...(manyBuildings ? [addresses.join(" · ")] : []),
          ],
        };
      }),
      ...(out ? [{
        key: "aos", className: styles.aos,
        label: <><i className={styles.ring} aria-hidden />Poradnie (AOS)</>,
        value: <><b>{integer(out.cells)}</b> {plural(out.cells, "poradnia", "poradnie", "poradni")}</>,
        what: `${integer(out.fields)} ${plural(out.fields, "dziedzina", "dziedziny", "dziedzin")} · w ${integer(out.locations)} ${plural(out.locations, "lokalizacji", "lokalizacjach", "lokalizacjach")}`,
      }] : []),
    ]} />
  </section>;
}

// ── Budynki i oddziały ────────────────────────────────────────────────────────────────────────────────────────────────

/** Pomiar podpisów (canvas, 11 px Inter): podpis tylko, gdy cała nazwa się mieści. */
function useMeasure() {
  const canvas = useRef<CanvasRenderingContext2D | null>(null);
  return (text: string, bold: boolean) => {
    canvas.current ??= typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    if (!canvas.current) return text.length * 6.4;
    canvas.current.font = `${bold ? 600 : 400} 11px Inter, sans-serif`;
    return canvas.current.measureText(text).width;
  };
}

function PlanSection({ data, structure }: { data: HospitalPageData; structure: HospitalStructure }) {
  const [mode, setMode] = useState<"group" | "kids">("group");
  const { container, handlers, tip, phone, close } = useDataTip();
  const measure = useMeasure();
  const { ref, width } = useElementWidth();
  const buildings = useMemo(() => {
    const byAddr = new Map<number, StructureBed[]>();
    structure.beds.forEach((row) => byAddr.set(row[0], [...(byAddr.get(row[0]) ?? []), row]));
    return [...byAddr].map(([addr, rows]) => ({ addr, rows, beds: rows.reduce((sum, row) => sum + row[5], 0) }));
  }, [structure]);
  // Kompleks (budynki na jednym terenie): wspólna ramka z własnym rzutem, w tej samej skali łóżek co reszta.
  const split = useMemo(() => splitByComplex(buildings, structure.complexes), [buildings, structure.complexes]);
  const complexOf = new Map(split.complexes.flatMap((complex, i) => complex.addresses.map((addr) => [addr, i] as const)));
  const complexWidth = width - 2 * (PLAN.complexPad + 1);
  const lines = width ? layoutBuildings(split.rest, width) : [];
  const colorOf = (row: StructureBed) => {
    if (mode === "kids") return isKidsWard(row[3]) ? CHART_COLORS.data : CHART_COLORS.dataFaint;
    const color = STRUCTURE_GROUPS[groupOf(row[3], row[2])].color;
    return color === "hatch" ? "url(#hatch)" : color;
  };
  const present = GROUP_ORDER.filter((group) => structure.beds.some((row) => groupOf(row[3], row[2]) === group));
  const nameOf = (site: string) => phone ? shortPlaceName(site, data.name) : site;
  const roomTip = (row: StructureBed) => {
    const group = STRUCTURE_GROUPS[groupOf(row[3], row[2])];
    const [street, city] = structure.addresses[row[0]];
    return <>
      {structure.names[row[3]] && structure.names[row[3]] !== row[4] ? <><span className={styles.muted}>{structure.names[row[3]]}</span><br /></> : null}
      {integer(row[5])} łóżek{row[6] ? ` (w tym ${row[6]} intensywnej terapii)` : ""}<br />
      {structure.sites[row[1]] ? `${structure.sites[row[1]]}, ` : ""}{street}, {city}<br />
      <span className={styles.muted}>{STRUCTURE_PARTS.find((part) => part.key === group.part)!.label} · {group.label.split(" (")[0]}{isKidsWard(row[3]) ? " · dla dzieci" : ""}</span>
    </>;
  };
  // Miejsca bez łóżek w budynku (poradnie, POZ, nocna pomoc…): linia w nagłówku ramki, poza skalą łóżek.
  const placesOf = (addr: number) => ({
    clinics: structure.clinics.filter((row) => row[0] === addr),
    other: structure.other.filter((row) => row[0] === addr),
  });
  const hasPlaces = (addr: number) => structure.clinics.some((row) => row[0] === addr) || structure.other.some((row) => row[0] === addr);
  const bedAddresses = new Set(buildings.map((building) => building.addr));
  const placeOnlyAll = [...new Set([...structure.clinics.map((row) => row[0]), ...structure.other.map((row) => row[0])])].filter((addr) => !bedAddresses.has(addr)).sort((a, b) => a - b);
  const placeOnly = placeOnlyAll.filter((addr) => !complexOf.has(addr));
  const Places = ({ addr }: { addr: number }) => {
    const { clinics, other } = placesOf(addr);
    if (!clinics.length && !other.length) return null;
    const [street, city] = structure.addresses[addr];
    const kinds = [...new Set(other.map((row) => row[1]))];
    const parts = [...(clinics.length ? [`Poradnie ${clinics.length}`] : []), ...kinds.map((kind) => `${OTHER_KINDS[kind].short} ${other.filter((row) => row[1] === kind).length}`)];
    // Dymek: poradnie według nazwy (z liczbą, gdy kilka), potem rodzaje miejsc bez łóżek.
    const clinicNames = new Map<string, number>();
    // Bez powtarzanego słowa „Poradnia”: „diabetologiczna, kardiologiczna (2)…”.
    clinics.forEach(([, code]) => { const name = (structure.names[code] ?? "Poradnia").replace(/^Poradnia (?=\S)/, ""); clinicNames.set(name, (clinicNames.get(name) ?? 0) + 1); });
    const body = () => <>
      {clinics.length ? <p className={styles.tipPara}><b>Poradnie ({clinics.length}):</b> {[...clinicNames].map(([name, n]) => n > 1 ? `${name} (${n})` : name).join(", ")}</p> : null}
      {kinds.map((kind) => {
        const rows = other.filter((row) => row[1] === kind);
        const label = kind === "misc" ? rows.map((row) => row[2]).join(", ") : OTHER_KINDS[kind].label;
        const units = rows.reduce((sum, row) => sum + row[3], 0);
        return <p key={kind} className={styles.tipPara}><b>{label}:</b> {rows.length} {plural(rows.length, ...OTHER_KINDS[kind].unit)}{units && OTHER_KINDS[kind].capacity ? `, ${units} ${plural(units, ...OTHER_KINDS[kind].capacity!)}` : ""}</p>;
      })}
      <span className={styles.muted}>Bez łóżek · {street}, {city}</span>
    </>;
    const label = parts.join(" · ");
    return <button type="button" className={styles.placesLine} aria-label={`Bez łóżek: ${label}`} {...handlers("Poradnie i miejsca bez łóżek", body)}>{label}</button>;
  };
  const header = (addr: number, names: string[], beds: number | null, w: number) => {
    const [street, city] = structure.addresses[addr];
    // Budynek w kompleksie: nazwa i miasto są w nagłówku kompleksu, budynek (z łóżkami albo bez) nazywa sama ulica.
    const inComplex = complexOf.has(addr);
    const full = inComplex ? street : buildingName(names, city, data.name);
    const lead = beds !== null ? `${integer(beds)} łóżek` : inComplex ? "" : city;
    return <h3>
      <span className={styles.place} title={(phone && full !== nameOf(full)) || beds === null ? full : undefined}>{nameOf(full) || street}</span>
      {/* Telefon (DESIGN.md 7.1b): łóżka w drugiej linii, ulica tylko w szerokim budynku; pełny adres w `title`. */}
      {/* Miejsca bez łóżek: szeroki ekran — trzecia linia; telefon — w drugiej linii zamiast ulicy (najwyżej 2 linie). */}
      {phone ? <small className={styles.phoneLine} title={`${street}, ${city}`}>
        <span>{lead}{beds !== null && w >= 200 && !hasPlaces(addr) && !inComplex ? ` · ${street}` : ""}</span>
        {hasPlaces(addr) ? <>{lead ? <span aria-hidden> · </span> : null}<Places addr={addr} /></> : null}
      </small>
        : <>{beds !== null ? <> <span className={styles.beds}>· {integer(beds)} łóżek</span></> : null}{inComplex ? null : <small title={`${street}, ${city}`}>{street}, {city}</small>}<Places addr={addr} /></>}
    </h3>;
  };
  const placeFrame = (addr: number) => <div key={`p${addr}`} className={`${styles.building} ${styles.small}`}>
    {header(addr, placeOnlyNames(structure, addr), null, 0)}
  </div>;
  /** Wiersze budynków i budynki bez łóżek (rzut całego szpitala albo jednego kompleksu; `rowWidth` — szerokość kontenera). */
  const renderPlan = (rows: typeof lines, places: number[], rowWidth: number) => {
    // Wolne miejsce w ostatnim wierszu (krótsza resztka w skali łóżek) zajmują budynki bez łóżek: w kolumnach po co najmniej
    // `minBuilding` i w kilku rzędach, jeśli mieszczą się w wysokości wiersza (`placesFit`). Bez miejsca — osobny wiersz.
    const last = rows.at(-1) ?? [];
    const free = rowWidth - 1 - last.reduce((sum, item) => sum + item.width + PLAN.buildingGap, 0);
    const placeInLast = last.length > 0 && placesFit(places.length, free, last[0].height);
    return <>
      {rows.map((line, l) => <div key={l} className={styles.row} style={{ gridTemplateColumns: rowColumns(line.map((item) => item.width), l === rows.length - 1 && placeInLast) }}>
        {line.map(({ building, width: w, plan, height: h }) => {
          // Rzut w skali łóżek; ramka małego budynku jest szersza (`PLAN.minBuilding`) — miejsce na nagłówek.
          const inner = { w: plan - 2 * PLAN.pad - 2, h: h - 2 * PLAN.pad };
          const wings = GROUP_ORDER.map((group) => ({ group, rows: building.rows.filter((row) => groupOf(row[3], row[2]) === group).sort((a, b) => b[5] - a[5]) })).filter((wing) => wing.rows.length);
          const wingRects = squarifyRatio(wings.map((wing) => ({ ...wing, value: wing.rows.reduce((sum, row) => sum + row[5], 0) })), 0, 0, inner.w, inner.h, PLAN.wingRatio);
          const [street, city] = structure.addresses[building.addr];
          const siteBeds = new Map<string, number>();
          building.rows.forEach((row) => { const site = structure.sites[row[1]]; if (site) siteBeds.set(site, (siteBeds.get(site) ?? 0) + row[5]); });
          return <div key={building.addr} className={styles.building}>
            {header(building.addr, [...siteBeds].sort((a, b) => b[1] - a[1]).map(([site]) => site), building.beds, w)}
            <svg width={inner.w + 2 * PLAN.pad} height={h} viewBox={`0 0 ${inner.w + 2 * PLAN.pad} ${h}`} role="img" aria-label={`Budynek ${street}, ${city}: ${integer(building.beds)} łóżek`}>
              <defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill={CHART_COLORS.backgroundMuted} /><line x1="0" y1="0" x2="0" y2="7" stroke={CHART_COLORS.borderStrong} strokeWidth="2.5" /></pattern></defs>
              {wingRects.flatMap((wing0) => {
                const wing = inset({ ...wing0, x: wing0.x + PLAN.pad, y: wing0.y + PLAN.pad }, PLAN.wingGap);
                return squarifyRatio(wing0.rows.map((row) => ({ row, value: row[5] })), wing.x, wing.y, wing.w, wing.h, PLAN.roomRatio).map((room0, r) => {
                  const room = inset(room0, PLAN.roomGap);
                  const row = room.row;
                  const color = colorOf(row);
                  const name = planName(structure, row);
                  const label = roomLabel(room, name, row[5], measure);
                  const dark = color.startsWith("url") || isLightColor(color);
                  return <g key={`${wing0.group}-${r}`} className={styles.room} {...handlers(row[4], () => roomTip(row))}>
                    <rect x={room.x} y={room.y} width={room.w} height={room.h} rx={2.5} fill={color} />
                    {label === "two" ? <text x={room.x + 6} y={room.y + 15} className={dark ? styles.labelDark : styles.label}>{name}<tspan x={room.x + 6} dy={14} className={styles.labelBeds}>{row[5]} łóżek</tspan></text>
                      : label === "one" ? <text x={room.x + 6} y={room.y + room.h / 2 + 4} className={dark ? styles.labelDark : styles.label}>{name}<tspan className={styles.labelBeds}> {row[5]}</tspan></text> : null}
                  </g>;
                });
              })}
            </svg>
          </div>;
        })}
        {l === rows.length - 1 && placeInLast ? <div className={styles.placeStack}>{places.map(placeFrame)}</div> : null}
      </div>)}
      {/* Budynki bez łóżek (poradnie, POZ, punkty): w wolnym miejscu ostatniego wiersza, a bez miejsca — w osobnym wierszu. */}
      {places.length && !placeInLast ? <div className={styles.placeRow}>{places.map(placeFrame)}</div> : null}
    </>;
  };
  return <section className={tabs.sec} aria-labelledby="s-rzut">
    <Head id="s-rzut" title="Budynki i oddziały" context="· wielkość według łóżek" helpLabel="Jak czytać budynki" help={[
      ["Ramka", "to budynek pod jednym adresem. Prostokąt w ramce to oddział albo inne miejsce z łóżkami: SOR, izba przyjęć, ZOL, hospicjum."],
      ["Wielkość prostokąta", "odpowiada liczbie łóżek. Skala jest wspólna dla wszystkich budynków: 50 łóżek ma to samo pole w każdej ramce. Dlatego ostatni wiersz może być krótszy."],
      ["Kolor", "pokazuje rodzaj oddziału; oddziały jednego rodzaju stoją obok siebie. Błękity to leczenie szpitalne, szarości z zielenią — psychiatria, rehabilitacja i opieka długoterminowa. Kreskowanie: SOR, izba przyjęć, blok (nie oddziały). Oddział z pododdziałem (np. udarowym) ma dwa prostokąty."],
      ...(split.complexes.length ? [["Ramka kompleksu", "— budynki pod różnymi adresami na jednym terenie szpitala (np. wejścia od innych ulic). Nagłówek kompleksu podaje nazwę i łóżka wszystkich budynków razem."] as [string, string]] : []),
      ["Linia pod adresem", "— miejsca bez łóżek w tym budynku: poradnie specjalistyczne, gabinety lekarza rodzinnego (POZ), nocna pomoc, ratownictwo, dializy. Nie zajmują miejsca na rzucie. Budynek bez łóżek ma tylko nagłówek."],
      ["Brak podpisu", "— oddział jest za mały na nazwę. Dotknij go albo najedź kursorem."],
    ]} tools={<div className={base.segmented} role="group" aria-label="Kolor oddziałów">
      <button type="button" aria-pressed={mode === "group"} onClick={() => setMode("group")}>Rodzaj<span className={styles.long}> oddziału</span></button>
      <button type="button" aria-pressed={mode === "kids"} onClick={() => setMode("kids")}>Dzieci<span className={styles.long}> / dorośli</span></button>
    </div>} />
    <ul className={styles.legend} aria-label="Legenda">
      {mode === "kids" ? <>
        <li><i style={{ background: CHART_COLORS.data }} />Oddziały dla dzieci</li><li><i style={{ background: CHART_COLORS.dataFaint }} />Dorośli</li>
      </> : STRUCTURE_PARTS.map(({ key, label }) => {
        const groups = present.filter((group) => STRUCTURE_GROUPS[group].part === key);
        if (!groups.length) return null;
        return key === "acute"
          ? [<li key="h" className={styles.legendHead}>{label}:</li>, ...groups.map((group) => <li key={group}><i style={{ background: swatch(group) }} />{STRUCTURE_GROUPS[group].short}</li>)]
          : <li key={key}><i style={{ background: swatch(groups[0]) }} />{groups.map((group) => STRUCTURE_GROUPS[group].short).join(", ")}</li>;
      })}
    </ul>
    <div ref={container} className={styles.relative}><div ref={ref} className={styles.site}>
      {width ? split.complexes.map((complex, i) => {
        const [, city] = structure.addresses[complex.addresses[0]];
        const places = placeOnlyAll.filter((addr) => complexOf.get(addr) === i);
        const count = complex.buildings.length + places.length;
        const where = `${count} ${plural(count, "budynek", "budynki", "budynków")} na jednym terenie, ${city}`;
        return <div key={`c${i}`} className={styles.complex} role="group" aria-label={`Kompleks ${complex.name}: ${where}`}>
          <h3 className={styles.complexHead}>
            <span className={styles.place} title={phone && complex.name !== nameOf(complex.name) ? complex.name : undefined}>{nameOf(complex.name)}</span>
            {phone ? <small>{integer(complex.beds)} łóżek · {where}</small>
              : <> <span className={styles.beds}>· {integer(complex.beds)} łóżek</span><small>Jeden kompleks: {where}</small></>}
          </h3>
          <div className={styles.site}>{renderPlan(layoutBuildings(complex.buildings, complexWidth, width), places, complexWidth)}</div>
        </div>;
      }) : null}
      {renderPlan(lines, placeOnly, width)}
    </div><DataTip tip={tip} phone={phone} container={container} onClose={close} /></div>
  </section>;
}

// ── Oddziały i poradnie ──────────────────────────────────────────────────────────────────────────────────────────

const PAYMENT_BADGES: Record<WardPaymentStatus, { label: string; tone: "lump" | "mixed" | "out" }> = {
  ryczalt: { label: "ryczałt sieci", tone: "lump" }, czesciowo: { label: "ryczałt + za pobyty", tone: "mixed" }, poza: { label: "za każdy pobyt", tone: "out" },
};
const TONE_CLASS: Record<string, string> = { lump: card.payLump, mixed: card.payMixed, out: card.payOut, other: card.payOther, none: card.payNone };
const TONE_ORDER = ["lump", "mixed", "out", "other", "none"];

/** Opis plakietki z umów: rodzaj umowy (umowa sieci albo osobna) i kwota. */
function contractDetail(pay: ContractPay, year: string) {
  if (pay[0] === "none") return `Umowy z NFZ na ${year} r. nie wymieniają tego oddziału ani poradni. Może być finansowany w ramach innego świadczenia (np. opieki kompleksowej) albo nie mieć umowy z NFZ.`;
  return pay[1].map(([type, psz, amount]) => `${type} (${psz ? "umowa sieci szpitali" : "osobna umowa"}): ${amount ? formatPln(amount) : "bez kwoty"}`).join("; ") + ` — ${year} r.`;
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  return <>{highlightParts(text, words).map(([part, hit], i) => hit ? <mark key={i} className={styles.mark}>{part}</mark> : <span key={i}>{part}</span>)}</>;
}

function Fields({ fields, words }: { fields: string[]; words: string[] }) {
  const { shown, rest } = fieldsShown(fields, words);
  return <>{shown.map((field, i) => <span key={field}>{i ? ", " : ""}<Highlight text={field} words={words} /></span>)}{rest.length ? <> <span className={styles.rest} title={rest.join(", ")}>i {rest.length} {plural(rest.length, "inna", "inne", "innych")}</span></> : null}</>;
}

type ListTab = "wards" | "clinics" | "other";

function ListsSection({ data, structure, yearIndex }: { data: HospitalPageData; structure: HospitalStructure; yearIndex: number }) {
  const phone = useMediaQuery(INFO_TIP_PHONE_QUERY) === true;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  // Wybrana zakładka listy; `null` — domyślna (przy wyszukiwaniu: pierwsza z wynikami). Nowe zapytanie wraca do domyślnej.
  const [chosen, setChosen] = useState<ListTab | null>(null);
  const [sheet, setSheet] = useState<{ title: string; body: ReactNode } | null>(null);
  const words = useMemo(() => searchWords(query), [query]);
  const year = data.years[yearIndex];
  const wards = useMemo(() => wardEntries(structure), [structure]);
  const clinics = useMemo(() => clinicEntries(structure), [structure]);
  const others = useMemo(() => otherEntries(structure), [structure]);
  const total = structure.beds.reduce((sum, row) => sum + row[5], 0);
  const manyBuildings = new Set(structure.beds.map((row) => row[0])).size > 1;
  const manyClinicAddresses = new Set(structure.clinics.map((row) => row[0])).size > 1;
  const searching = words.length > 0;
  const wardHits = wards.filter((entry) => matchesSearch([entry.name, ...entry.fields], words));
  const clinicHits = clinics.filter((entry) => matchesSearch([entry.name, ...entry.fields], words));
  const clinicCount = clinicHits.reduce((sum, entry) => sum + entry.count, 0);
  const otherHits = others.filter((entry) => matchesSearch([entry.name, OTHER_KINDS[entry.kind].label, ...(OTHER_KINDS[entry.kind].search ?? [])], words));
  const otherCount = otherHits.reduce((sum, entry) => sum + entry.count, 0);
  const wardCount = wards.filter((entry) => !entry.support).length;

  const pay = payWords(data.key);
  const payLabel = (status: WardPaymentStatus) => PAYMENT_BADGES[status].label.replace("za każdy pobyt", pay.each).replace("za pobyty", pay.many);
  // Plakietka: oddział z pobytami JGP — udział hospitalizacji w ryczałcie; inne — pozycje umów NFZ.
  const badge = (code: string, support: boolean): { label: string; tone: string; detail: string; share?: string } | null => {
    const jgp = support ? null : wardPaymentStatus(code, data.wardPayment, yearIndex);
    if (jgp) {
      const paid = Math.round(jgp.paidPct);
      const share = `${100 - paid}% w ryczałcie · ${paid}% ${pay.many}`;
      return { ...PAYMENT_BADGES[jgp.status], label: payLabel(jgp.status), detail: `${integer(jgp.total)} hospitalizacji oddziału w ${year} r.: ${share}`, share: jgp.status === "czesciowo" ? share : undefined };
    }
    const item = structure.pay[code]?.[yearIndex];
    return item ? { ...CONTRACT_BADGES[item[0]], detail: contractDetail(item, year) } : null;
  };
  const Badge = ({ code, support }: { code: string; support: boolean }) => {
    const shown = badge(code, support);
    if (!shown) return null;
    const className = `${card.pay} ${TONE_CLASS[shown.tone]}`;
    return <span className={styles.payWrap}>
      {phone ? <button type="button" className={className} onClick={() => setSheet({ title: shown.label, body: shown.detail })}>{shown.label}</button>
        : <span className={className} title={shown.detail}>{shown.label}</span>}
      {shown.share ? <small className={card.payShare}>{shown.share}</small> : null}
    </span>;
  };
  const wardHitCount = wardHits.filter((entry) => !entry.support).length;
  const tabList: { key: ListTab; label: string; short?: string; count: number; total: number }[] = [
    { key: "wards" as const, label: "Oddziały", count: searching ? wardHitCount : wardCount, total: wards.length },
    { key: "clinics" as const, label: "Poradnie", count: searching ? clinicCount : structure.clinics.length, total: clinics.length },
    { key: "other" as const, label: "Inne miejsca", short: "Inne", count: searching ? otherCount : structure.other.length, total: others.length },
  ].filter((entry) => entry.total > 0);
  const hits: Record<ListTab, number> = { wards: wardHits.length, clinics: clinicHits.length, other: otherHits.length };
  // Domyślnie oddziały; bez oddziałów — poradnie. Przy wyszukiwaniu pierwsza zakładka z wynikiem.
  const fallback = (searching ? tabList.find((entry) => hits[entry.key] > 0) : tabList.find((entry) => entry.count > 0)) ?? tabList[0];
  const tab: ListTab = chosen && tabList.some((entry) => entry.key === chosen) ? chosen : fallback?.key ?? "wards";
  const summaryText = searching
    ? `„${query.trim()}”: ${wardHitCount + clinicCount + otherCount} ${plural(wardHitCount + clinicCount + otherCount, "wynik", "wyniki", "wyników")}`
    : [wardCount ? `${wardCount} ${plural(wardCount, "oddział", "oddziały", "oddziałów")} · ${integer(total)} łóżek` : "",
      structure.clinics.length ? `${structure.clinics.length} ${plural(structure.clinics.length, "poradnia", "poradnie", "poradni")}` : "",
      structure.other.length ? `${structure.other.length} ${plural(structure.other.length, "inne miejsce", "inne miejsca", "innych miejsc")}` : ""].filter(Boolean).join(" · ");
  const used = new Map<string, string>();
  for (const entry of wards) { const shown = badge(entry.code, entry.support); if (shown) used.set(shown.label, shown.tone); }
  const legend = [...used].sort((a, b) => TONE_ORDER.indexOf(a[1]) - TONE_ORDER.indexOf(b[1]));
  const where = (addresses: [string, number][]) => addresses.length > 1 ? addresses.map(([address, n]) => `${address} (${n})`).join(" · ") : addresses[0]?.[0];
  // Telefon (DESIGN.md 7.1b): dziedziny i adresy tylko w arkuszu po dotknięciu nazwy; w wierszu nazwa i plakietka.
  const Name = ({ name, fields, addresses }: { name: string; fields: string[]; addresses: [string, number][] }) => phone
    ? <button type="button" className={styles.rowName} onClick={() => setSheet({ title: name, body: <>
      {fields.length ? <p className={styles.sheetPara}><b>Dziedziny medycyny:</b> {fields.join(", ")}</p> : null}
      {addresses.length ? <p className={styles.sheetPara}><b>{addresses.length > 1 ? "Adresy" : "Adres"}:</b> {where(addresses)}</p> : null}
    </> })}><Highlight text={name} words={words} /></button>
    : <Highlight text={name} words={words} />;

  return <section className={tabs.sec} aria-labelledby="s-listy">
    <Head id="s-listy" title="Oddziały i poradnie" helpLabel="Jak czytać listy" help={[
      ["Pokaż", "otwiera listy w trzech zakładkach: Oddziały, Poradnie, Inne miejsca. Liczba przy zakładce mówi, ile jest pozycji; przy wyszukiwaniu — ile pasuje."],
      ["Oddziały", "są pogrupowane w części szpitala, jak w budynkach. Oddział z pododdziałami albo kilkoma klinikami tego samego rodzaju to jeden wiersz."],
      ["Poradnie", "to poradnie specjalistyczne i pracownie fizjoterapii, jeden wiersz na rodzaj; liczba mówi, ile ich jest."],
      ["Inne miejsca", "— miejsca bez łóżek: gabinety lekarza rodzinnego (POZ), punkty nocnej i świątecznej opieki, zespoły ratownictwa, dializy, leczenie jednego dnia."],
      ["Dziedziny medycyny", "to specjalności, w których oddział lub poradnia leczy pacjentów — według rejestru RPWDL."],
      ["Wyszukiwarka", "nie rozróżnia wielkości liter ani polskich znaków. Przy kilku słowach wszystkie muszą pasować do jednej nazwy lub dziedziny."],
    ]} />
    <input className={styles.search} type="search" value={query} onChange={(event) => { setQuery(event.target.value); setChosen(null); }} placeholder="Czy jest… np. kardiologia, poradnia diabetologiczna, nocna pomoc" aria-label="Szukaj oddziału, poradni, miejsca albo dziedziny medycyny" autoComplete="off" />
    {searching && !wardHits.length && !clinicCount && !otherCount ? <p className={styles.found} aria-live="polite">
      „{query.trim()}”: brak oddziału, poradni i innego miejsca. Rejestr RPWDL nie ma ich w tym szpitalu (sprawdź też inną nazwę dziedziny).
    </p> : null}

    {/* Jedno „Pokaż” i zakładki list; wyszukiwanie otwiera listy, a zakładki pokazują liczbę wyników. */}
    <details className={styles.listBox} open={searching || open} onToggle={(event) => { if (!searching) setOpen((event.target as HTMLDetailsElement).open); }}>
      <summary><span className={styles.listTitle}>Lista</span><small>{summaryText}</small><span className={styles.more} /></summary>
      <div className={styles.listTabs} role="tablist" aria-label="Listy">
        {tabList.map(({ key, label, short, count }) => <button key={key} type="button" role="tab" id={`lista-${key}`} aria-selected={tab === key} aria-controls="lista-panel" onClick={() => setChosen(key)}>
          {short ? <>{short}<span className={styles.long}>{label.slice(short.length)}</span></> : label}<small>{count}</small>
        </button>)}
      </div>
      <div id="lista-panel" role="tabpanel" aria-labelledby={`lista-${tab}`}>
        {tab === "wards" ? <>
        {legend.length ? <ul className={styles.payLegend} aria-label="Sposób zapłaty">
          {legend.map(([label, tone]) => <li key={label}><span className={`${card.pay} ${TONE_CLASS[tone]}`}>{label}</span></li>)}
          <li className={styles.payNote}>sposób zapłaty NFZ w {year} r. <InfoTip ariaLabel="Jak czytać sposób zapłaty" label={<HelpLines lines={[
            ["Ryczałt sieci", "— stała roczna kwota sieci szpitali, niezależna od liczby pacjentów."],
            [pay.Each, `— NFZ płaci za każdą hospitalizację. Ryczałt + ${pay.many} — oba sposoby naraz; udziały są pod plakietką.`],
            ["Stawka dobowa", "— stała kwota za każdy dzień gotowości (SOR, izba przyjęć)."],
            ["Osobna kwota", "— zakres poza ryczałtem, opłacany do kwoty z planu umowy (np. psychiatria, ZOL, hospicjum). W poradni: za porady, do limitu."],
            ["Szara plakietka", "— sposób zapłaty niepotwierdzony: umowa z NFZ wymienia ten oddział lub poradnię bez kwoty albo w ogóle go nie wymienia."],
            "Źródło: plany umów NFZ (API NFZ „Umowy”) i hospitalizacje według zakresów umów. Kwotę i nazwę umowy pokazuje plakietka po najechaniu lub dotknięciu.",
          ]} />} /></li>
        </ul> : null}
        <div className={`priority-table ${styles.tableWrap}`}>
          <table className={`${base.table} ${styles.list} sticky-head`}>
            <thead><tr><th>Oddział</th><th className={styles.fieldsCol}>Dziedziny medycyny</th><th className={`${base.num} ${styles.nums}`}>Łóżka</th><th className={`${base.num} ${styles.nums}`}>Udział</th></tr></thead>
            <tbody>
              {STRUCTURE_PARTS.map(({ key, label }) => {
                const all = wards.filter((entry) => entry.part === key);
                const hits = wardHits.filter((entry) => entry.part === key);
                if (!hits.length) return null;
                const beds = all.reduce((sum, entry) => sum + entry.beds, 0);
                return [<tr key={key} className={styles.partRow}>
                  <th scope="rowgroup"><i style={{ background: PART_SWATCH[key] }} aria-hidden />{label}</th><th className={styles.fieldsCol} /><th className={`${base.num} ${styles.nums}`}>{integer(beds)}</th><th className={`${base.num} ${styles.nums}`}>{percent(beds, total, 1)}</th>
                </tr>, ...hits.map((entry) => <tr key={`${key}-${entry.code}-${entry.category}`}>
                  <td>
                    <Name name={entry.name} fields={entry.fields} addresses={entry.addresses} />{entry.support ? <span className={styles.notWard}>nie oddział</span> : null}<Badge code={entry.code} support={entry.support} />
                    {manyBuildings ? <small className={styles.addr}>{where(entry.addresses)}</small> : null}
                  </td>
                  <td className={styles.fieldsCol}><Fields fields={entry.fields} words={words} /></td>
                  <td className={`${base.num} ${styles.nums}`}>{integer(entry.beds)}</td>
                  <td className={`${base.num} ${styles.nums}`}>{percent(entry.beds, total, 1)}</td>
                </tr>)];
              })}
              {!wardHits.length ? <tr><td colSpan={4} className={styles.emptyRow}>Brak oddziału dla tego zapytania.</td></tr> : null}
            </tbody>
          </table>
        </div>
        </> : tab === "clinics" ? <>
        <div className={`priority-table ${styles.tableWrap}`}>
          <table className={`${base.table} ${styles.list} sticky-head`}>
            <thead><tr><th>Poradnia</th><th className={styles.fieldsCol}>Dziedziny medycyny</th><th className={`${base.num} ${styles.nums}`}>Liczba</th></tr></thead>
            <tbody>
              {clinicHits.map((entry) => <tr key={entry.code}>
                <td>
                  <Name name={entry.name} fields={entry.fields} addresses={entry.addresses} /><Badge code={entry.code} support={false} />
                  {manyClinicAddresses ? <small className={styles.addr}>{where(entry.addresses)}</small> : null}
                </td>
                <td className={styles.fieldsCol}><Fields fields={entry.fields} words={words} /></td>
                <td className={`${base.num} ${styles.nums}`}>{entry.count}</td>
              </tr>)}
              {!clinicHits.length ? <tr><td colSpan={3} className={styles.emptyRow}>Brak poradni dla tego zapytania.</td></tr> : null}
            </tbody>
          </table>
        </div>
        </> : <>
        <div className={`priority-table ${styles.tableWrap}`}>
          <table className={`${base.table} ${styles.list} sticky-head`}>
            <thead><tr><th>Miejsce</th><th className={`${base.num} ${styles.nums}`}>Liczba</th></tr></thead>
            <tbody>
              {otherHits.map((entry) => {
                const kind = OTHER_KINDS[entry.kind];
                return <tr key={`${entry.kind}-${entry.name}`}>
                  <td>
                    <Name name={entry.name} fields={[]} addresses={entry.addresses} />
                    {entry.units && kind.capacity ? <small>{entry.units} {plural(entry.units, ...kind.capacity)}</small> : null}
                    {new Set(structure.other.map((row) => row[0])).size > 1 ? <small className={styles.addr}>{where(entry.addresses)}</small> : null}
                  </td>
                  <td className={`${base.num} ${styles.nums}`}>{entry.count} {plural(entry.count, ...kind.unit)}</td>
                </tr>;
              })}
              {!otherHits.length ? <tr><td colSpan={2} className={styles.emptyRow}>Brak takiego miejsca.</td></tr> : null}
            </tbody>
          </table>
        </div>
        </>}
      </div>
    </details>
    <p className={base.note}>Rejestr RPWDL, stan {data.rpwdlYear ? `z ${data.rpwdlYear} r.` : "bieżący"}; sposób zapłaty — umowy z NFZ w {year} r.</p>
    {sheet ? <BottomSheet title={sheet.title} onClose={() => setSheet(null)}>{sheet.body}</BottomSheet> : null}
  </section>;
}
