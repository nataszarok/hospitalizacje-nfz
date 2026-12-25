"use client";

import { useMemo, useState } from "react";
import { ChartScaleControl } from "@/components/ChartScaleControl";
import { ChartToolbar, pointCaption } from "@/components/ChartToolbar";
import { MortalityDisplayControl } from "@/components/MortalityDisplayControl";
import { ProviderShareChart } from "@/components/ProviderShareChart";
import { SortableTableHeader } from "@/components/SortableTableHeader";
import { JgpCodeLinks, ProviderLink } from "@/components/TableLinks";
import type { AnalysisArea } from "@/lib/area";
import { formatCityName } from "@/lib/formatters";
import type { MortalityDisplayMode } from "@/lib/mortality";
import { aggregateShareRowsByProvider, sharePct, shareRowsPerJgp } from "@/lib/providerShare";
import { stayDurationsLabel, stayShareRow } from "@/lib/stay";
import { nextSortState, sortTableRows, type SortState } from "@/lib/tableSort";
import type { AxisMode, ReferencePayload, StayPayload } from "@/lib/types";

type StaySortKey = "providerName" | "hospitalizations" | "stay" | "stayPct";

/**
 * Widok „Czas hospitalizacji”: punkt = świadczeniodawca, oś X = hospitalizacje, oś Y = udział hospitalizacji
 * z przedziałów długości pobytu wybranych w panelu (`durations`, domyślnie „0 dni”). Układ jak „Tryb przyjęcia”.
 */
export function StayTab({
  reference,
  data,
  durations,
  loading,
  error,
  selectedProducts,
  axisMode,
  setAxisMode,
  highlightAreas,
  displayMode,
  setDisplayMode,
}: {
  reference: ReferencePayload;
  data: StayPayload;
  /** Przedziały długości pobytu w liczniku udziału (oś Y). */
  durations: string[];
  loading: boolean;
  error: string | null;
  selectedProducts: string[];
  axisMode: AxisMode;
  setAxisMode: (value: AxisMode) => void;
  /** Obszary analizy wyróżnione kolorami na wykresie (pusta lista = bez wyróżnień). */
  highlightAreas: AnalysisArea[];
  displayMode: MortalityDisplayMode;
  setDisplayMode: (value: MortalityDisplayMode) => void;
}) {
  const [sortState, setSortState] = useState<SortState<StaySortKey>>(null);
  const canGroupJgp = selectedProducts.length >= 2;
  const effectiveDisplayMode: MortalityDisplayMode = canGroupJgp ? displayMode : "combined";
  const label = stayDurationsLabel(durations);
  const shareLabel = `Pobyty ${label}`;
  const detailLabels = useMemo(() => [`Pobyty ${label}`, "Pozostałe pobyty"], [label]);

  const productByCode = useMemo(() => new Map(reference.products.map((product) => [product.code, product])), [reference.products]);
  const shareRows = useMemo(() => data.rows.map(stayShareRow), [data.rows]);
  const tableRows = useMemo(
    () => effectiveDisplayMode === "combined" ? aggregateShareRowsByProvider(shareRows) : shareRowsPerJgp(shareRows),
    [shareRows, effectiveDisplayMode],
  );
  const sortedRows = useMemo(() => {
    if (!sortState) return tableRows;
    return sortTableRows(tableRows, sortState.direction, (row) => {
      switch (sortState.key) {
        case "providerName": return row.providerName;
        case "hospitalizations": return row.hospitalizations;
        case "stay": return row.part;
        case "stayPct": return sharePct(row);
      }
    });
  }, [sortState, tableRows]);
  const sortBy = (key: StaySortKey) => setSortState((current) => nextSortState(current, key));

  return <>
    {error ? <div className="alert">{error}</div> : null}
    <div className={loading ? "content loading" : "content"}>
      <section className="chart-section">
        {data.rows.length > 0 ? (
          <div className="plot-column">
            <ChartToolbar caption={pointCaption(tableRows.length, effectiveDisplayMode)}>
              {canGroupJgp ? <MortalityDisplayControl value={displayMode} onChange={setDisplayMode} /> : null}
              <ChartScaleControl value={axisMode} onChange={setAxisMode} compact />
            </ChartToolbar>
            <ProviderShareChart
              rows={shareRows}
              axisMode={axisMode}
              displayMode={effectiveDisplayMode}
              highlightAreas={highlightAreas}
              products={reference.products}
              regions={reference.regions}
              shareLabel={shareLabel}
              detailLabels={detailLabels}
            />
          </div>
        ) : (
          <div className="empty-chart">
            {selectedProducts.length === 0 ? "Wybierz co najmniej jeden produkt." : "Brak świadczeniodawców spełniających wybrane kryteria."}
          </div>
        )}
      </section>

      <details className="data-details">
        <summary>Tabela danych · czas hospitalizacji</summary>
        <div className="table-wrap priority-table">
          {/* 4 kolumny (DESIGN.md 7.1), jak wykres: hospitalizacje i udział pobytów; kod JGP, miasto i województwo w drugiej linii nazwy, NIP w dymku. */}
          <table className="provider-table">
            <thead>
              <tr>
                <SortableTableHeader label="Świadczeniodawca" active={sortState?.key === "providerName"} direction={sortState?.direction} onSort={() => sortBy("providerName")} />
                <SortableTableHeader label="Hospitalizacje" active={sortState?.key === "hospitalizations"} direction={sortState?.direction} onSort={() => sortBy("hospitalizations")} />
                <SortableTableHeader label={`Pobyty ${label}`} active={sortState?.key === "stay"} direction={sortState?.direction} onSort={() => sortBy("stay")} />
                <SortableTableHeader label="Udział" active={sortState?.key === "stayPct"} direction={sortState?.direction} onSort={() => sortBy("stayPct")} />
              </tr>
            </thead>
            <tbody>
              {sortedRows.slice(0, 500).map((row) => {
                const jgpCodes = row.productCodes.map((code) => productByCode.get(code)?.jgpCode ?? code);
                return <tr key={effectiveDisplayMode === "combined" ? `${row.owNfz}-${row.nip}` : `${row.owNfz}-${row.nip}-${row.productCode}`}>
                  <td className="provider-cell" title={`${row.providerName} · NIP ${row.nip}`}>
                    <ProviderLink owNfz={row.owNfz} nip={row.nip} name={row.providerName} />
                    <small><JgpCodeLinks codes={jgpCodes} /> · {formatCityName(row.city)} · {row.voivodeship}</small>
                  </td>
                  <td>{Math.round(row.hospitalizations).toLocaleString("pl-PL")}</td>
                  <td>{Math.round(row.part).toLocaleString("pl-PL")}</td>
                  <td>{sharePct(row).toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</td>
                </tr>;
              })}
            </tbody>
          </table>
          {tableRows.length > 500 ? <p className="table-note">Podgląd pokazuje pierwsze 500 wierszy.</p> : null}
        </div>
      </details>
    </div>
  </>;
}
