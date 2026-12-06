"use client";

import { useMemo } from "react";
import { ProviderShareChart } from "@/components/ProviderShareChart";
import { admissionShareRow } from "@/lib/admissions";
import type { AnalysisArea } from "@/lib/area";
import type { MortalityDisplayMode } from "@/lib/mortality";
import type { AdmissionRow, AxisMode, ProductOption, RegionOption } from "@/lib/types";

const DETAIL_LABELS = ["Nagłe (2+3)", "Planowe (6)"];

/**
 * Tryb przyjęcia w eksploratorze — ten sam układ co wykres przyjęć nagłych na karcie grupy JGP:
 * punkt = ośrodek, oś X = liczba hospitalizacji (albo na 100 tys. mieszkańców), oś Y = udział przyjęć nagłych (2+3),
 * linia kropkowana = średnia wszystkich ośrodków. Rysuje wspólny `ProviderShareChart`.
 */
export function AdmissionChart({ rows, ...props }: {
  rows: AdmissionRow[];
  axisMode: AxisMode;
  displayMode: MortalityDisplayMode;
  /** Obszary wyróżnione kolorami (kolejność = kolejność kolorów); reszta punktów jest szara. */
  highlightAreas: AnalysisArea[];
  products: ProductOption[];
  regions: RegionOption[];
}) {
  const shareRows = useMemo(() => rows.map(admissionShareRow), [rows]);
  return <ProviderShareChart rows={shareRows} shareLabel="Przyjęcia nagłe" detailLabels={DETAIL_LABELS} {...props} />;
}
