import type { Metadata } from "next";
import { FinanceReportPage } from "@/components/finance/FinanceReportPage";
import { pageMetadata } from "@/lib/pageMetadata";

export const metadata: Metadata = pageMetadata({
  title: "Finanse szpitali",
  description: "Wynik, koszty, zobowiązania i płynność szpitali sieci PSZ z rocznych sprawozdań finansowych w KRS: zmiany w latach i stan w najnowszym roku.",
  path: "/finanse",
});

export default function FinanceReportRoute() {
  return <FinanceReportPage />;
}
