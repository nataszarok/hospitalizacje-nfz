"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DataCard } from "@/components/portal/DataCard";
import { PageHeader, pageContainerClass } from "@/components/portal/PageHeader";
import { TooltipLines } from "@/components/ChartTooltip";
import { FinanceBarRows, hospitalsText, percent, signedPercent } from "@/components/finance/FinanceCharts";
import { FinanceLoading, FinanceSide, FINANCE_CARD as card, tipList, useScrollToHashAfterLoad } from "@/components/finance/FinanceShared";
import { countAxis, FinanceStackBars } from "@/components/finance/FinanceStackBars";
import { CHART_COLORS, SEVERITY_COLORS } from "@/lib/chartPalette";
import {
  amountBuckets, byKind, CHECK_BASES, checksByYear, controlsByKindGroup, controlsByYear, findingShares, formatDay, gradeShares, hospitalMapRows, clinicMapRows, OUTSIDE_PSZ, pszHospitals,
  hospitalRows, KIND_GROUPS, kindGroupSummary, largestControls, NEGATIVE, SUBJECT_LABELS, sumAmount, topShare, uncontrolledByLevel,
  uncontrolledHospitals, type ControlsReport,
} from "@/lib/controlsReport";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import { formatCityName, formatPln, plnScale } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import { loadControlsReport } from "@/lib/staticData";
import base from "@/components/jgp/JgpPage.module.css";
import summary from "@/components/summary/HospitalizationSummaryPage.module.css";
import styles from "@/components/finance/FinanceReport.module.css";
import { ControlsTables } from "./ControlsTables";
import { ControlsHospitalMap, UncontrolledList } from "./ControlsHospitalMap";
import { ControlListDialog, HospitalListDialog } from "./ControlsDialogs";
import cr from "./ControlsReport.module.css";

/** Spis treści raportu (kotwice kart, kolejność jak na stronie). */
export const CONTROLS_TOC = [
  { id: "kontrole-lata-karta", label: "Kontrole w latach" },
  { id: "kontrole-oceny-karta", label: "Oceny kontroli" },
  { id: "kontrole-kwoty-karta", label: "Skutki finansowe w latach" },
  { id: "kontrole-przedzialy-karta", label: "Duże i małe kontrole" },
  { id: "kontrole-rodzaje-karta", label: "Co sprawdza NFZ" },
  { id: "kontrole-nieprawidlowosci-karta", label: "Nieprawidłowości" },
  { id: "kontrole-mapa-karta", label: "Mapa szpitali" },
  { id: "kontrole-bez-karta", label: "Szpitale bez kontroli" },
  { id: "kontrole-szpitale-karta", label: "Szpitale" },
  { id: "kontrole-sprawdzane-karta", label: "Skutki a sprawdzane świadczenia" },
  { id: "tabele", label: "Tabele" },
] as const;

/** Kolory przedmiotu kontroli (świadczenia, recepty, apteki). */
const SUBJECT_COLORS = [CHART_COLORS.data, CHART_COLORS.dataSoft, CHART_COLORS.dataNeutral];
/** Kolory grup rodzaju (`KIND_GROUPS`): świadczenia w błękitach, recepty i apteki w skali neutralnej (DESIGN.md 2.2). */
const KIND_GROUP_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.data, CHART_COLORS.dataMid, CHART_COLORS.dataSoft, CHART_COLORS.dataNeutralStrong, CHART_COLORS.dataNeutralFaint];
/** Części słupka „Skutki a sprawdzane świadczenia”: skutki i reszta kwoty rozliczonej w sprawdzanych kodach. */
const CHECK_COLORS = [CHART_COLORS.dataStrong, CHART_COLORS.dataSoft];
const count = (n: number) => `${n.toLocaleString("pl-PL")} ${plural(n, "kontrola", "kontrole", "kontroli")}`;

function useControlsReport() {
  const [report, setReport] = useState<ControlsReport | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadControlsReport().then((data) => { if (!cancelled) setReport(data); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  useScrollToHashAfterLoad(report !== null);
  return { report, failed };
}

/**
 * Raport „Kontrole NFZ” (`/kontrole`), w układzie raportu finansów: ile kontroli i z jaką oceną → ile pieniędzy
 * (skutki finansowe) → co sprawdza NFZ i co znajduje → szpitale w sieci PSZ i spoza niej (mapa, tabela, największe kontrole).
 * Bez filtrów. Rok kontroli = rok zakończenia; ostatni rok jest niepełny (stan wydania rejestru).
 */
export function ControlsReportPage() {
  const { report, failed } = useControlsReport();
  const years = report?.years ?? [];
  const from = years[0] ?? "", to = years.at(-1) ?? "";
  const range = from ? `${from}–${to}` : "";
  const controls = report?.controls ?? [];
  const priced = controls.filter((c) => !c.oldLayout);
  const total = sumAmount(priced);
  const negativeShare = priced.length ? priced.filter((c) => c.grade === NEGATIVE).length / priced.length : 0;
  const hospitals = hospitalRows(controls);
  const uncontrolled = report ? uncontrolledHospitals(report) : [];
  const [focus, setFocus] = useState<string | null>(null);
  const [checkBasis, setCheckBasis] = useState(0);
  // Okna z tabelą: przedział kwoty (`b:<indeks>`) albo poziom sieci (`l:<poziom>`), otwierane kliknięciem wiersza.
  const [dialog, setDialog] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openDialog = (key: string, element: HTMLElement) => { opener.current = element; setDialog(key); };
  const header = <PageHeader
    eyebrow={<>Kontrole NFZ · {range || "rejestr wyników kontroli"}</>}
    title="Kontrole NFZ"
    lead={<p>Co sprawdzają kontrolerzy Narodowego Funduszu Zdrowia i ile pieniędzy wraca do NFZ po kontrolach? Raport pokazuje kontrole
      Departamentu Kontroli NFZ zakończone w latach {range || "z rejestru"}: przychodnie, szpitale, apteki i recepty lekarzy. Dane z rejestru
      wyników kontroli, który NFZ publikuje w BIP.</p>}
    kpis={report ? [
      { label: `Kontrole ${range}`, value: controls.length.toLocaleString("pl-PL"), unit: plural(controls.length, "kontrola", "kontrole", "kontroli"), note: `stan na ${formatDay(report.lastEnd)}` },
      { label: "Skutki finansowe razem", value: formatPln(total), note: "zwroty i kary umowne" },
      { label: "Ocena negatywna", value: percent(negativeShare), unit: "kontroli", note: "z oceną w rejestrze" },
      { label: "Szpitale bez kontroli", value: uncontrolled.length.toLocaleString("pl-PL"), unit: plural(uncontrolled.length, "szpital", "szpitale", "szpitali"), note: `z ${pszHospitals(report).length.toLocaleString("pl-PL")} w sieci PSZ` },
    ] : undefined}
  />;
  const side = <FinanceSide toc={CONTROLS_TOC} />;
  if (!report) return <FinanceLoading header={header} side={side} failed={failed} />;

  const perYear = controlsByYear(report);
  const perKind = controlsByKindGroup(report);
  const levels = uncontrolledByLevel(report);
  const mapRows = hospitalMapRows(report);
  const clinics = clinicMapRows(report);
  const pszCount = pszHospitals(report).length;
  const outsideCount = hospitals.filter((h) => !h.hospital.psz).length;
  const last = perYear.at(-1)!, peak = perYear.reduce((a, b) => b.count > a.count ? b : a);
  const fullYears = perYear.filter((y) => y.year !== to || report.lastEnd.slice(5) >= "12-31");
  const lastFull = fullYears.at(-1) ?? last;
  const grades = gradeShares(priced, report.grades);
  const buckets = amountBuckets(priced);
  const kinds = byKind(report, priced);
  const findings = findingShares(report, priced);
  const subjectLabel = (s: number) => SUBJECT_LABELS[report.subjects[s]] ?? report.subjects[s];
  const hospitalControls = controls.filter((c) => c.hospital);
  const top10 = topShare(priced, 10);
  const oldCount = controls.filter((c) => c.oldLayout).length;
  const partialNote = `${to} r. do ${formatDay(report.lastEnd)}`;
  // Liczby nad słupkami kwot w jednej jednostce (jednostka nad osią, DESIGN.md 3.1, p. 3).
  const amountScale = plnScale(perYear.map((y) => y.amount));
  const largestInYear = largestControls(priced.filter((c) => c.year === lastFull.year), 1)[0];
  const focusIndex = KIND_GROUPS.findIndex((g) => g.key === focus);
  const kindText = focusIndex >= 0 ? kindGroupText(perKind, focusIndex, lastFull.year, report.firstFullYear) : null;
  const firstNote = report.firstFullYear !== from ? `${from} r. od ${formatDay(report.firstEnd)}` : "";
  const checks = checksByYear(report, checkBasis);
  const checkYears = checks.years.filter((y) => y.count > 0);
  const checkLast = [...checkYears].reverse().find((y) => y.year <= lastFull.year) ?? checkYears.at(-1);
  const checkLabel = checkBasis === 0 ? "grupach JGP" : "zakresach umowy";
  const openBucket = dialog?.startsWith("b:") ? buckets[Number(dialog.slice(2))] : null;
  const openLevel = dialog?.startsWith("l:") ? levels.find((l) => l.level === dialog.slice(2)) : null;
  const scrollRows = hospitals.filter((h) => h.amount > 0);
  const kindLead = (index: number) => percent(perKind.find((y) => y.year === lastFull.year)!.counts[index] / Math.max(1, lastFull.count));

  return <main id="main-content" className={summary.page}>
    {header}
    <div className={`${pageContainerClass} ${styles.layout}`}>
      {side}
      <div className={styles.content}>
        <section className={styles.section} aria-labelledby="ile-title">
          <h2 id="ile-title" className={summary.sectionTitle}>Ile kontroli przeprowadza NFZ?</h2>
          <p className={styles.sectionLead}>
            Najwięcej kontroli zakończyło się w {peak.year} r.: <strong>{count(peak.count)}</strong>. W {lastFull.year} r.: {count(lastFull.count)}.
            Ocenę negatywną ma <strong>{percent(negativeShare)}</strong> kontroli.
          </p>
          <DataCard id="kontrole-lata" {...card} kicker={`Liczba · ${range}`} title="Ile kontroli kończy się w roku?"
            lead={kindText ? kindText.lead : <>W {lastFull.year} r. NFZ zakończył <strong>{count(lastFull.count)}</strong>; najwięcej w {peak.year} r. ({peak.count.toLocaleString("pl-PL")}).</>}
            help={[
              "Słupek: kontrole zakończone w roku, według rodzaju: leczenie szpitalne, poradnie specjalistyczne, POZ, pozostałe świadczenia, recepty lekarzy (ordynacja leków refundowanych) i apteki.",
              "Kliknij pozycję legendy, żeby zobaczyć jeden rodzaj: oś i liczby nad słupkami pokazują wtedy tylko ten rodzaj, a opis obok mówi o nim. Drugie kliknięcie wraca do wszystkich.",
              "Rodzaj świadczeń przypisujemy z tematu i zakresu kontroli (słowa kluczowe).",
              `Rok ${partialNote}: rejestr obejmuje kontrole zakończone do dnia wydania.`,
              firstNote ? `Rok ${firstNote}: pierwsza kontrola w rejestrze. Zmianę liczby kontroli liczymy od ${report.firstFullYear} r., pierwszego pełnego roku.` : "",
              oldCount ? `${count(oldCount)} z lat 2021–2022 jest w rejestrze w starym układzie (opis w wolnym tekście). Liczą się na tym wykresie, ale nie mają kwot ani listy nieprawidłowości.` : "",
            ].filter(Boolean)}
            description={kindText ? kindText.description : <>
              <p>Recepty i apteki to {percent(controls.filter((c) => c.subject > 0).length / controls.length)} kontroli: to krótkie kontrole jednego lekarza albo jednej apteki.</p>
              <p>Leczenie szpitalne: {kindLead(0)} kontroli w {lastFull.year} r.</p>
            </>}>
            <FinanceStackBars label="Kontrole zakończone w latach według rodzaju" selected={lastFull.year}
              parts={KIND_GROUPS.map((g, i) => ({ key: g.key, label: g.label, color: KIND_GROUP_COLORS[i] }))}
              rows={perKind.map((y) => {
                const value = focusIndex >= 0 ? y.counts[focusIndex] : y.count;
                const sub = y.year === to ? `do ${formatDay(report.lastEnd).slice(0, 5)}` : y.year === from && firstNote ? `od ${formatDay(report.firstEnd).slice(0, 5)}` : undefined;
                return { key: y.year, values: y.counts, total: y.count, note: value.toLocaleString("pl-PL"), sub };
              })}
              format={(v) => count(Math.round(v))} axis={countAxis} focus={focus} onFocus={setFocus} />
          </DataCard>
          <DataCard id="kontrole-oceny" {...card} kicker={`Ocena · ${range}`} title="Jak kończą się kontrole?"
            lead={<>Ocena negatywna: <strong>{percent(grades.find((g) => g.label === "negatywna")?.share ?? 0)}</strong> kontroli. Bez zastrzeżeń: {percent(grades.find((g) => g.label === "pozytywna")?.share ?? 0)}.</>}
            help={[
              "Ocena ogólna z wystąpienia pokontrolnego. Kontrole z rejestru w nowym układzie (z oceną w osobnej kolumnie).",
              "Negatywna: nieprawidłowości w kontrolowanych obszarach. Pozytywna z nieprawidłowościami: drobne uchybienia.",
            ]}
            description={<p>Kontrole nie są losową próbą świadczeniodawców, więc odsetek ocen negatywnych nie mówi, jak często błędy zdarzają się u wszystkich.</p>}>
            <FinanceBarRows label="Kontrole według oceny ogólnej" rows={grades.map((g, i) => ({
              key: g.label, label: g.label, value: g.count / Math.max(...grades.map((x) => x.count)), color: SEVERITY_COLORS[Math.min(4, i * 2)],
              valueText: g.count.toLocaleString("pl-PL"), valueSub: percent(g.share),
              tooltip: { title: g.label, context: `${count(g.count)}, ${percent(g.share)}`, lines: [] },
            }))} />
          </DataCard>
        </section>

        <section className={styles.section} aria-labelledby="kwoty-title">
          <h2 id="kwoty-title" className={summary.sectionTitle}>Ile pieniędzy wraca do NFZ?</h2>
          <p className={styles.sectionLead}>
            Skutki finansowe kontroli w latach {range}: <strong>{formatPln(total)}</strong>. To zwrot nienależnie wypłaconych kwot i kary umowne.
            Dziesięć największych kontroli to <strong>{percent(top10)}</strong> tej sumy.
          </p>
          <DataCard id="kontrole-kwoty" {...card} kicker={`Skutki · ${range}`} title="Ile wynoszą skutki finansowe kontroli?"
            lead={<>W {lastFull.year} r.: <strong>{formatPln(lastFull.amount)}</strong>. Świadczenia: {percent(lastFull.amount ? lastFull.amounts[0] / lastFull.amount : null)} kwoty.</>}
            help={[
              "Słupek: suma skutków finansowych kontroli zakończonych w roku, według przedmiotu kontroli.",
              "Skutki finansowe: kwota do zwrotu NFZ (świadczenia rozliczone bez podstawy, refundacja leków z receptą niezgodną ze wskazaniami) i kary umowne.",
              `Rok ${partialNote}. Kontrole ze starego układu rejestru (2021–2022) nie mają kwoty.`,
            ]}
            description={largestInYear?.amount ? <p>Największa kontrola zakończona w {lastFull.year} r.: {formatPln(largestInYear.amount)}, {percent(lastFull.amount ? largestInYear.amount / lastFull.amount : null)} sumy roku.</p> : null}>
            <FinanceStackBars label="Skutki finansowe kontroli w latach według przedmiotu" selected={lastFull.year}
              parts={report.subjects.map((s, i) => ({ key: s, label: subjectLabel(i), color: SUBJECT_COLORS[i] }))}
              rows={perYear.map((y) => ({ key: y.year, values: y.amounts, total: y.amount, note: amountScale.format(y.amount), sub: count(y.count - y.oldLayout) }))}
              format={formatPln} />
          </DataCard>
          <DataCard id="kontrole-przedzialy" {...card} kicker={`Skutki · ${range}`} title="Czy kwota zależy od kilku dużych kontroli?"
            lead={<>Kontrole od 1 mln zł to <strong>{percent(buckets.at(-1)!.countShare, 1)}</strong> kontroli i <strong>{percent(buckets.at(-1)!.amountShare)}</strong> kwoty.</>}
            help={[
              "Wiersz: kontrole w przedziale kwoty skutków. Pasek i liczba: kontrole. Pod liczbą: udział w sumie skutków.",
              `Kliknij wiersz, żeby zobaczyć wszystkie kontrole przedziału w tabeli: od największego szpitala (hospitalizacje w ${report.hospYear} r.), potem przychodnie, apteki i recepty. Nagłówki kolumn zmieniają kolejność.`,
              "Kontrole z rejestru w nowym układzie (z kwotą).",
            ]}
            description={<p>Bez skutków finansowych kończy się {percent(buckets[0].countShare)} kontroli.</p>}>
            <FinanceBarRows label="Kontrole według kwoty skutków" rows={buckets.map((b, i) => ({
              key: `b:${i}`, label: b.label, value: b.count / Math.max(...buckets.map((x) => x.count)), color: SEVERITY_COLORS[4 - i],
              valueText: b.count.toLocaleString("pl-PL"), valueSub: `${percent(b.amountShare)} kwoty`,
              tooltip: {
                title: b.label, context: count(b.count),
                lines: [<>Skutki razem: <b>{formatPln(b.amount)}</b></>, <>Udział w sumie: <b>{percent(b.amountShare, 1)}</b></>,
                  <>W tym szpitale: <b>{b.controls.filter((c) => c.hospital).length.toLocaleString("pl-PL")}</b></>],
              },
            }))} onOpen={openDialog} openable={(row) => row.valueText !== "0"}
              openLabel={(row) => `${typeof row.label === "string" ? row.label : row.key}: tabela kontroli`} hint="Kliknij, żeby zobaczyć kontrole przedziału w tabeli." />
            {openBucket ? <ControlListDialog opener={opener} onClose={() => setDialog(null)} report={report} controls={openBucket.controls}
              title={`Kontrole ${openBucket.label === AMOUNT_ZERO ? "bez skutków finansowych" : `ze skutkami ${openBucket.label}`}, ${range}`}
              lead={<>{count(openBucket.count)}, skutki razem <b>{formatPln(openBucket.amount)}</b>. Od największego szpitala (hospitalizacje w {report.hospYear} r.); podmioty spoza sieci szpitali na końcu.</>} /> : null}
          </DataCard>
        </section>

        <section className={styles.section} aria-labelledby="co-title">
          <h2 id="co-title" className={summary.sectionTitle}>Co sprawdza NFZ i co znajduje?</h2>
          <p className={styles.sectionLead}>
            Najwięcej pieniędzy wraca z kontroli w rodzaju <strong>„{kinds[0]?.label}”</strong>: {formatPln(kinds[0]?.amount ?? 0)}.
            Najczęstsza nieprawidłowość: <strong>{findings.kinds[0]?.label}</strong> ({percent(findings.kinds[0]?.share ?? 0)} kontroli z nieprawidłowościami).
          </p>
          <DataCard id="kontrole-rodzaje" {...card} kicker={`Rodzaj świadczeń · ${range}`} title="Gdzie kontrole dają najwięcej pieniędzy?"
            lead={<><strong>{kinds[0]?.label}</strong>: {percent(total ? (kinds[0]?.amount ?? 0) / total : null)} skutków finansowych przy {percent(priced.length ? (kinds[0]?.count ?? 0) / priced.length : null)} kontroli.</>}
            help={[
              "Rodzaj świadczeń z tematu i zakresu kontroli (np. leczenie szpitalne, ambulatoryjna opieka specjalistyczna). Recepty i apteki osobno.",
              "Pasek: suma skutków finansowych. Pod kwotą: liczba kontroli. W dymku: odsetek ocen negatywnych.",
            ]}>
            <FinanceBarRows label="Skutki finansowe według rodzaju świadczeń" rows={kinds.map((k) => ({
              key: String(k.key), label: k.label, value: k.amount / Math.max(1, kinds[0].amount), color: CHART_COLORS.data,
              valueText: formatPln(k.amount), valueSub: count(k.count),
              tooltip: { title: k.label, context: count(k.count), lines: [<>Skutki razem: <b>{formatPln(k.amount)}</b></>, <>Ocena negatywna: <b>{percent(k.negativeShare)}</b></>] },
            }))} />
          </DataCard>
          <DataCard id="kontrole-nieprawidlowosci" {...card} kicker={`Nieprawidłowości · ${range}`} title="Jakie nieprawidłowości znajdują kontrolerzy?"
            lead={<><strong>{findings.kinds[0]?.label}</strong>: w {percent(findings.kinds[0]?.share ?? 0)} kontroli z nieprawidłowościami.</>}
            help={[
              `Kontrole z listą nieprawidłowości: ${count(findings.count)}. Jedna kontrola może mieć kilka rodzajów, więc udziały nie sumują się do 100%.`,
              "Rodzaj przypisujemy z opisu nieprawidłowości w rejestrze (słowa kluczowe), np. „nieprawidłowe zakwalifikowanie świadczeń” = rozliczanie świadczeń.",
            ]}
            description={<p>Rozliczanie świadczeń to m.in. zawyżona grupa JGP, świadczenie bez potwierdzenia w dokumentacji i hospitalizacja, którą można było zastąpić leczeniem w poradni.</p>}>
            <FinanceBarRows label="Rodzaje nieprawidłowości" rows={findings.kinds.map((f) => ({
              key: String(f.key), label: f.label, value: f.share / Math.max(0.0001, findings.kinds[0].share), color: CHART_COLORS.data,
              valueText: percent(f.share), valueSub: count(f.count),
              tooltip: { title: f.label, context: count(f.count), lines: [<>Skutki tych kontroli razem: <b>{formatPln(f.amount)}</b></>] },
            }))} />
          </DataCard>
        </section>

        <section className={styles.section} aria-labelledby="szpitale-title">
          <h2 id="szpitale-title" className={summary.sectionTitle}>Kontrole w szpitalach</h2>
          <p className={styles.sectionLead}>
            Kontrolę miało <strong>{hospitalsText(hospitals.length - outsideCount)}</strong> sieci PSZ i {hospitalsText(outsideCount)} spoza sieci. Ich skutki finansowe to <strong>{formatPln(sumAmount(hospitalControls))}</strong>,
            {" "}{percent(total ? sumAmount(hospitalControls) / total : null)} wszystkich skutków.
          </p>
          <DataCard id="kontrole-mapa" {...card} fitText kicker={`Szpitale · ${range}`} title="Gdzie są szpitale bez kontroli i z najwyższymi skutkami?"
            lead={<>Bez żadnej kontroli w rejestrze: <strong>{hospitalsText(uncontrolled.length)}</strong> z {pszCount.toLocaleString("pl-PL")} w sieci PSZ.</>}
            help={[
              `Kropka: szpital w mieście siedziby — cała sieć PSZ i szpitale spoza sieci z kontrolą (${hospitalsText(outsideCount)}, świadczeniodawcy z hospitalizacjami w ${report.hospYear} r.). Przełącznik nad mapą zmienia widok.`,
              `Bez kontroli: szpital sieci PSZ bez żadnej kontroli Departamentu Kontroli NFZ w rejestrze (kolor danych); wielkość kropki rośnie z liczbą hospitalizacji w ${report.hospYear} r. Pozostałe szpitale szare.`,
              "Skutki: wielkość kropki rośnie z sumą skutków finansowych kontroli szpitala (zwroty i kary umowne). Liczba: wielkość rośnie z liczbą kontroli. Szare kropki: szpitale bez skutków albo bez kontroli.",
              `Szpitale i poradnie AOS: dodatkowo podmioty z kontrolą ambulatoryjnej opieki specjalistycznej (${clinics.length.toLocaleString("pl-PL")}), kropka w mieście z adresu kontroli; liczą się tylko ich kontrole AOS. Apteki i recepty nie są na mapie.`,
              "Kontrolę przypisujemy do szpitala po numerze REGON z wykazu świadczeniodawców NFZ; kontrolę bez takiego REGON (także ze starego układu rejestru) — po nazwie i mieście szpitala w opisie podmiotu. Kontrola, której opis nie pozwala wskazać szpitala, nie liczy się przy szpitalu.",
              "Kliknięcie kropki otwiera kartę szpitala.",
            ]}
            description={<UncontrolledList rows={mapRows} hospYear={report.hospYear} />}>
            <ControlsHospitalMap rows={mapRows} clinics={clinics} places={report.places} range={range} hospYear={report.hospYear} />
          </DataCard>
          <DataCard id="kontrole-bez" {...card} kicker={`Szpitale sieci PSZ · ${range}`} title="Które szpitale nie miały kontroli?"
            lead={<>Najwyższy odsetek szpitali bez kontroli: <strong>{[...levels].sort((a, b) => b.share - a.share)[0]?.level}</strong> ({percent([...levels].sort((a, b) => b.share - a.share)[0]?.share ?? 0)}).</>}
            help={[
              "Wiersz: poziom sieci szpitali (PSZ). Pasek: odsetek szpitali poziomu bez żadnej kontroli w rejestrze. Pod liczbą: szpitale poziomu razem.",
              `W dymku: szpitale poziomu bez kontroli, od największej liczby hospitalizacji w ${report.hospYear} r. Kliknij wiersz, żeby zobaczyć wszystkie w tabeli.`,
            ]}
            description={<p>Brak kontroli w rejestrze nie znaczy, że szpitala nikt nie sprawdzał: rejestr obejmuje tylko kontrole Departamentu Kontroli NFZ z lat {range}. Kontrole innych instytucji (np. sanepidu, NIK) w nim nie są.</p>}>
            <FinanceBarRows label="Szpitale bez kontroli według poziomu sieci" rows={levels.map((l) => ({
              key: `l:${l.level}`, label: l.level, value: l.share, color: CHART_COLORS.data,
              valueText: `${l.without.length} z ${l.total}`, valueSub: percent(l.share),
              tooltip: { title: l.level, context: `${hospitalsText(l.without.length)} bez kontroli z ${l.total}`, lines: tipList(l.without, (h) => <>{h.name}{h.city ? ` · ${formatCityName(h.city)}` : ""}</>) },
            }))} onOpen={openDialog} openable={(row) => !row.valueText?.toString().startsWith("0 ")}
              openLabel={(row) => `${typeof row.label === "string" ? row.label : row.key}: szpitale bez kontroli`} hint="Kliknij, żeby zobaczyć szpitale w tabeli." />
            {openLevel ? <HospitalListDialog opener={opener} onClose={() => setDialog(null)} hospitals={openLevel.without} hospYear={report.hospYear}
              title={`${capitalize(openLevel.level)}: szpitale bez kontroli, ${range}`}
              lead={<>{hospitalsText(openLevel.without.length)} z {openLevel.total} na tym poziomie sieci. Od największej liczby hospitalizacji w {report.hospYear} r.</>} /> : null}
          </DataCard>
          <DataCard id="kontrole-szpitale" {...card} fitChart kicker={`Szpitale · ${range}`} title="Które szpitale oddały najwięcej po kontrolach?"
            lead={<>Najwyższe skutki: <strong>{hospitals[0]?.hospital.name}</strong>, {formatPln(hospitals[0]?.amount ?? 0)} w {count(hospitals[0]?.count ?? 0)}.</>}
            help={[
              "Pasek: suma skutków finansowych kontroli szpitala. Pod kwotą: liczba kontroli. Wszystkie szpitale ze skutkami, od najwyższej sumy: przewiń listę, żeby zobaczyć kolejne.",
              `Szpital: podmiot z REGON w wykazie świadczeniodawców NFZ i NIP w sieci PSZ albo spoza sieci z hospitalizacjami w ${report.hospYear} r. (pod nazwą: „${OUTSIDE_PSZ}”). Na karcie szpitala jest zakładka z jego kontrolami (na razie wybrane szpitale).`,
            ]}
            description={<p>Skutki dotyczą świadczeń z próby objętej kontrolą, więc są częścią kwoty, którą szpital rozliczył w sprawdzanych świadczeniach. Szacunek tej kwoty: karta szpitala, zakładka „Kontrole”.</p>}>
            <div className={cr.scrollRows}><FinanceBarRows label="Szpitale z najwyższymi skutkami kontroli" rows={scrollRows.map((h) => ({
              key: h.hospital.key, label: h.hospital.name, sub: `${h.hospital.city ? formatCityName(h.hospital.city) : ""} · ${h.hospital.level}`,
              value: h.amount / Math.max(1, hospitals[0].amount), color: CHART_COLORS.data,
              valueText: formatPln(h.amount), valueSub: count(h.count),
              tooltip: { title: h.hospital.name, context: `${count(h.count)}, negatywne: ${h.negative}`, lines: tipList(controls.filter((c) => c.hospital?.key === h.hospital.key && (c.amount ?? 0) > 0).sort((a, b) => b.amount! - a.amount!),
                (c) => <>{formatDay(c.end)} · {report.kinds[c.kind]}: <b>{formatPln(c.amount!)}</b></>) },
            }))} /></div>
          </DataCard>
          {checkLast ? <DataCard id="kontrole-sprawdzane" {...card} kicker={`Szpitale · ${range}`} title="Jaką część sprawdzanych świadczeń szpitale oddają?"
            lead={<>W {checkLast.year} r. skutki kontroli to <strong>{percent(checkLast.share, 1)}</strong> kwoty, którą szpitale rozliczyły w sprawdzanych {checkLabel} w okresie objętym kontrolą ({formatPln(checkLast.amount)} z {formatPln(checkLast.value)}).</>}
            help={[
              "Kontrola zwykle sprawdza wycinek świadczeń: wybrane grupy JGP albo zakresy umowy z jednego okresu, często sprzed kilku lat (np. kontrola zakończona w 2026 r. sprawdza 2023 r.). Skutki finansowe dotyczą tego wycinka.",
              `Słupek: ile szpitale rozliczyły z NFZ w kodach wymienionych w zakresie kontroli, w okresie objętym kontrolą. Ciemna część: skutki finansowe (zwroty i kary umowne). Nad słupkiem: skutki jako odsetek tej kwoty. Rok: rok zakończenia kontroli.`,
              "Kwoty z zestawienia świadczeń NFZ (roczne, od 2019 r.). Okres w części roku: udział miesięcy według hospitalizacji w grupach JGP, przy zakresach umowy — równo.",
              "Przełącznik: grupy JGP — kontrole rozliczeń hospitalizacji w wymienionych grupach; zakresy umowy — kontrole zakresów (np. oddział, poradnia), także warunków umowy, gdzie skutki to zwykle kara umowna.",
              `Bez kontroli z niepełnym szacunkiem: ${count(checks.partial)} z okresem sprzed 2019 r. albo bez kwot w zestawieniu i ${count(checks.over)} ze skutkami wyższymi niż szacunek (kody opisane inaczej niż w zestawieniu).`,
              "Tylko kontrole szpitali (w sieci PSZ i spoza niej) z REGON z wykazu świadczeniodawców NFZ.",
            ]}
            description={<>
              <p>W latach {range}: {count(checks.count)} z kodami w zakresie. Szpitale rozliczyły w nich {formatPln(checks.value)}, skutki to {formatPln(checks.amount)} (<b>{percent(checks.share, 1)}</b>).</p>
              {checkBasis === 0
                ? <p>Zwrot dotyczy zwykle świadczeń z próby, którą kontroler przejrzał; reszta rozliczonej kwoty nie jest kwestionowana.</p>
                : <p>W kontrolach zakresów umowy skutki to często kara umowna za warunki (personel, sprzęt), a nie zwrot za świadczenia, dlatego odsetek jest niższy.</p>}
            </>}>
            <div className={base.segmented} role="group" aria-label="Kody w zakresie kontroli">
              {CHECK_BASES.map((b, i) => <button key={b.key} type="button" aria-pressed={i === checkBasis} onClick={() => setCheckBasis(i)}>{b.label}</button>)}
            </div>
            <FinanceStackBars label={`Kwota rozliczona w sprawdzanych ${checkLabel} i skutki kontroli w latach`} selected={checkLast.year}
              parts={[{ key: "skutki", label: "skutki finansowe", color: CHECK_COLORS[0] }, { key: "reszta", label: "reszta sprawdzanej kwoty", color: CHECK_COLORS[1] }]}
              rows={checks.years.map((y) => ({
                key: y.year, values: [y.amount, Math.max(0, y.value - y.amount)], total: y.count ? y.value : null,
                note: y.count ? percent(y.share, 1) : undefined, sub: y.count ? count(y.count) : undefined,
              }))}
              extra={(row) => {
                const y = checks.years.find((x) => x.year === row.key);
                if (!y?.count) return null;
                const from = Math.min(...y.controls.map((c) => Number(c.check!.from))), to = Math.max(...y.controls.map((c) => Number(c.check!.to)));
                return <TooltipLines lines={[
                  <>Skutki: <b>{percent(y.share, 1)}</b> sprawdzanej kwoty</>,
                  <>{count(y.count)}; okresy objęte kontrolą: {from === to ? `${from} r.` : `${from}–${to}`}</>,
                ]} />;
              }}
              format={formatPln} />
          </DataCard> : null}
        </section>

        <section id="tabele" className={`${styles.section} ${styles.tableSection}`} aria-label="Tabele">
          <ControlsTables hospitals={hospitals} largest={largestControls(priced, 100)} report={report} range={range} />
        </section>

        <p className={summary.footerNote}>
          Źródło: NFZ, „Szczegółowe informacje o wynikach kontroli przeprowadzonych przez Departament Kontroli” (BIP NFZ){report.edition ? `, wydanie ${report.edition}` : ""}.
          Rok kontroli to rok jej zakończenia. Osoby wystawiające recepty pokazujemy bez imienia i nazwiska.
          {" "}<Link href={DASHBOARD_HREFS.finance}>Finanse szpitali</Link> · <Link href={DASHBOARD_HREFS.hospitals}>Katalog szpitali</Link>
        </p>
      </div>
    </div>
  </main>;
}

/** Opis karty „Ile kontroli kończy się w roku?” dla jednego rodzaju wybranego w legendzie. */
function kindGroupText(perKind: ReturnType<typeof controlsByKindGroup>, index: number, lastFullYear: string, firstFullYear: string) {
  const group = KIND_GROUPS[index];
  const s = kindGroupSummary(perKind, index, lastFullYear, firstFullYear);
  const trend = s.change === null || !s.first ? null
    : Math.abs(s.change) < 0.05 ? <>Od {s.first.year} r. liczba prawie się nie zmienia ({count(s.first.count)} wobec {s.last.count.toLocaleString("pl-PL")}).</>
    : <>Od {s.first.year} r. liczba {s.change > 0 ? "wzrosła" : "spadła"} z {s.first.count.toLocaleString("pl-PL")} do {s.last.count.toLocaleString("pl-PL")} ({signedPercent(s.change, 0)}).</>;
  return {
    lead: <>{capitalize(group.label)}: w {s.last.year} r. <strong>{count(s.last.count)}</strong>, {percent(s.lastShare)} kontroli roku. Najwięcej w {s.peak.year} r. ({s.peak.count.toLocaleString("pl-PL")}).</>,
    description: <>
      <p>{group.about}</p>
      {trend ? <p>{trend}</p> : null}
      <p>W całym rejestrze: {count(s.count)}, {percent(s.share)} wszystkich kontroli.</p>
    </>,
  };
}

/** Podpis przedziału „bez skutków” (`AMOUNT_BUCKETS[0]`). */
const AMOUNT_ZERO = "bez skutków (0 zł)";

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
