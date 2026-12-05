import type { Metadata } from "next";
import { WardMapPage } from "@/components/wardMap/WardMapPage";
import { pageMetadata } from "@/lib/pageMetadata";
import { WARD_MAP_PATH } from "@/lib/wardMapUrlState";

export const metadata: Metadata = pageMetadata({
  title: "Mapa oddziałów",
  description: "Jak daleko mieszkańcy mają do najbliższego oddziału szpitalnego danego rodzaju: czas dojazdu samochodem i km drogą, placówki na mapie, gminy i powiaty z najdłuższym dojazdem. Dane NFZ, RPWDL i OpenStreetMap.",
  path: WARD_MAP_PATH,
});

export default function WardMapRoute() {
  return <WardMapPage />;
}
