import type { Metadata } from "next";
import { ControlsReportPage } from "@/components/controls/ControlsReportPage";
import { pageMetadata } from "@/lib/pageMetadata";

export const metadata: Metadata = pageMetadata({
  title: "Kontrole NFZ",
  description: "Kontrole Departamentu Kontroli NFZ w przychodniach, szpitalach, aptekach i u lekarzy: oceny, skutki finansowe, nieprawidłowości i szpitale sieci PSZ.",
  path: "/kontrole",
});

export default function ControlsReportRoute() {
  return <ControlsReportPage />;
}
