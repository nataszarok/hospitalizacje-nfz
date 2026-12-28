import { formatCityName } from "@/lib/formatters";
import type { CityShare } from "@/lib/regions";

/** Linia dymka mapy: placówka leczy w kilku miastach, a kropka stoi w jednym. Udziały wszystkich hospitalizacji roku (bez filtrów JGP). */
export function CityShares({ shares, year }: { shares: CityShare[]; year: string }) {
  return <>Oddziały w miastach (szacunek udziału w hospitalizacjach {year} z liczby łóżek): {shares.map(([city, percent], i) => <span key={city}>
    {i ? ", " : null}{formatCityName(city)} <b>{percent}%</b>
  </span>)}</>;
}
