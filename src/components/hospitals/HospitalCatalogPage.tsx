import { plural } from "@/lib/jgpDescription";
import Link from "next/link";
import { HospitalCatalogView } from "@/components/hospitals/HospitalCatalog";
import { PageHeader, pageContainerClass } from "@/components/portal/PageHeader";
import { DASHBOARD_HREFS } from "@/lib/dashboardNavigation";
import type { HospitalCatalog } from "@/lib/hospitalCatalog";
import styles from "@/components/jgp/JgpCatalog.module.css";

const integer = (value: number) => Math.round(value).toLocaleString("pl-PL");
const millions = (value: number) => `${(value / 1_000_000).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mln`;

/** Strona katalogu szpitali (`/szpitale`), w układzie katalogu grup JGP (`PageHeader` + lista). */
export function HospitalCatalogPage({ catalog }: { catalog: HospitalCatalog }) {
  const range = catalog.years.length > 1 ? `${catalog.years[0]}–${catalog.latestYear}` : catalog.latestYear;
  const { totals } = catalog;
  return <main className={styles.page}>
    <PageHeader
      eyebrow={<>Szpitale · świadczeniodawcy · {range}</>}
      title="Szpitale"
      lead={<>
        <p>Szpitale i inni świadczeniodawcy, którzy leczyli pacjentów w szpitalu w ramach umowy z NFZ. Dla każdego: liczba hospitalizacji, śmiertelność, łóżka i miejsce w sieci szpitali (PSZ).</p>
        <p>Trzy widoki: <strong>Mapa szpitali</strong> pokazuje, gdzie są placówki, <strong>Lista</strong> pozwala je sortować, a <Link href={DASHBOARD_HREFS.wardMap}>Mapa oddziałów</Link> liczy, jak daleko pacjenci mają do najbliższego oddziału.</p>
        <p>Kliknij nazwę, aby otworzyć kartę szpitala (szpitale sieci PSZ i wybrane placówki; pozostałe są bez linku). Porównanie z podobnymi placówkami: <Link href={DASHBOARD_HREFS.comparison}>Porównania</Link>. Wynik, zobowiązania i płynność szpitali sieci: <Link href={DASHBOARD_HREFS.finance}>Finanse szpitali</Link>.</p>
      </>}
      kpis={[
        { label: `Świadczeniodawcy ${catalog.latestYear}`, value: integer(totals.providers), unit: plural(totals.providers, "świadczeniodawca", "świadczeniodawcy", "świadczeniodawców"), note: "z umową NFZ na leczenie" },
        { label: "Sieć szpitali (PSZ)", value: integer(totals.inPsz), unit: "w sieci PSZ", note: totals.latest ? `${Math.round((totals.inPszLatest / totals.latest) * 100)}% hospitalizacji` : null },
        { label: `Hospitalizacje ${catalog.latestYear}`, value: millions(totals.latest), unit: "hospitalizacji", note: catalog.previousYear ? `w ${catalog.previousYear} r.: ${millions(totals.previous)}` : null },
        { label: "Łóżka (RPWDL)", value: integer(totals.beds), unit: plural(totals.beds, "łóżko", "łóżka", "łóżek"), note: "stan rejestru" },
      ]}
    />
    <div className={pageContainerClass}>
      <HospitalCatalogView catalog={catalog} />
    </div>
  </main>;
}
