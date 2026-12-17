import type { Metadata } from "next";
import { FinanceHistoryReportPage } from "@/components/finance/FinanceHistoryReportPage";
import { pageMetadata } from "@/lib/pageMetadata";

export const metadata: Metadata = pageMetadata({
  title: "Finanse szpitali w latach",
  description: "Finanse tych samych szpitali sieci PSZ w kolejnych latach sprawozdań finansowych w KRS: straty, wzrost kosztów, koszty kadry, zadłużenie i płynność rok po roku.",
  path: "/finanse/w-latach",
});

export default function FinanceHistoryRoute() {
  return <FinanceHistoryReportPage />;
}
