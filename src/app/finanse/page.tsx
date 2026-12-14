import type { Metadata } from "next";
import { FinanceReportPage } from "@/components/finance/FinanceReportPage";
import { pageMetadata } from "@/lib/pageMetadata";

export const metadata: Metadata = pageMetadata({
  title: "Finanse szpitali",
  description: "Finanse szpitali sieci PSZ ze sprawozdań finansowych w KRS: przychody, wynik netto, struktura i wzrost kosztów, zobowiązania i płynność bieżąca, mapa płynności i tabela szpitali.",
  path: "/finanse",
});

export default function FinanceReportRoute() {
  return <FinanceReportPage />;
}
