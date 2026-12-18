"use client";

import { DataCard } from "@/components/portal/DataCard";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import type { FinanceHomeStats } from "@/lib/financeHomeStats";
import { formatPln } from "@/lib/formatters";
import { plural } from "@/lib/jgpDescription";
import { FinanceYearBars, percent } from "./FinanceCharts";

/** Liczba sprawozdań w roku pod słupkiem: liczy podmioty, nie szpitale (spółka z kilkoma szpitalami = jedno sprawozdanie). */
const reportsText = (n: number) => `${n.toLocaleString("pl-PL")} ${plural(n, "sprawozdanie", "sprawozdania", "sprawozdań")}`;

/**
 * Dwie karty finansów szpitali na stronie głównej (dane liczone podczas budowania, `buildFinanceHomeStats`): wynik netto
 * razem z odsetkiem szpitali ze stratą w latach i zobowiązania razem w latach. Gwiazdka we wnioskach odsyła do przypisu
 * sekcji na stronie głównej (liczba sprawozdań w latach się różni). Bez stopki źródła: źródło podaje raport. Komponent klienta: wykresy raportu
 * dostają funkcje formatu, których komponent serwera nie może przekazać. Linki prowadzą do kart raportu.
 */
export function FinanceHomeCards({ finance }: { finance: FinanceHomeStats }) {
  const first = finance.years[0], financeLast = finance.years.at(-1)!;
  const financeRange = `${first.year}–${financeLast.year}`;
  return <>
    <DataCard
      id="finance-losses"
      kicker={`Wynik · ${financeRange}`}
      title="Ile szpitali kończy rok ze stratą?"
      lead={<><strong>{percent(financeLast.lossShare)}</strong> szpitali* ma stratę netto w {financeLast.year} r. Słupki: wynik netto wszystkich szpitali razem, w {financeLast.year} r. <strong>{formatPln(financeLast.net)}</strong>.</>}
      href={`${DASHBOARD_HREFS.finance}#finanse-straty-karta`}
      cta="Finanse szpitali"
      source={null}
      estimate={false}
    >
      <FinanceYearBars items={finance.years.map((y) => ({ year: y.year, value: y.net, note: `${percent(y.lossShare)} ze stratą` }))}
        selected={financeLast.year} pln label="Wynik netto szpitali razem w latach" />
    </DataCard>

    <DataCard
      id="finance-debt"
      kicker={`Zobowiązania · ${financeRange}`}
      title="Czy zadłużenie szpitali rośnie?"
      lead={<>Zobowiązania szpitali* razem: <strong>{formatPln(financeLast.debt)}</strong> na koniec {financeLast.year} r. Na koniec {first.year} r.: {formatPln(first.debt)}.</>}
      href={`${DASHBOARD_HREFS.finance}#finanse-zadluzenie-karta`}
      cta="Finanse szpitali"
      source={null}
      estimate={false}
    >
      <FinanceYearBars items={finance.years.map((y) => ({ year: y.year, value: y.debt, note: reportsText(y.count) }))}
        selected={financeLast.year} pln label="Zobowiązania szpitali razem w latach" />
    </DataCard>
  </>;
}
