import { WARD_MAP_PATH } from "@/lib/dashboardNavigation";
import {
  decodeWardTable, defaultRel, FAR_LIMIT, nearestTable, questionMatches, summarizeTravel, wardOptions,
  type WardBase, type WardQuestionsFile, type WardTableFile,
} from "@/lib/wardMap";
import { defaultWardMapState, wardMapSearchParams } from "@/lib/wardMapUrlState";

/** Jeden oddział na stronie głównej: ustawienia domyślne mapy (cały oddział, czas bez korków, pacjenci). */
export interface WardHomeRow {
  ward: string;
  label: string;
  href: string;
  /** Placówki na mapie przy domyślnym „Gdzie rozliczone”. */
  facilities: number;
  /** Średni dojazd do najbliższej placówki, min. */
  mean: number;
  /** Odsetek pacjentów z dojazdem ponad `FAR_LIMIT.min` min (0–100). */
  farShare: number;
}

export interface WardHomeStats {
  year: number;
  farLimit: number;
  wards: WardHomeRow[];
}

/**
 * Liczby mapy oddziałów dla strony głównej (podczas budowania): dla każdego oddziału z pola „Oddział” — pytanie o cały
 * oddział (bez wariantu), jak na mapie po wybraniu oddziału. Kolejność: najwięcej pacjentów z daleka.
 * `readTable(pytanie)` czyta tabelę najbliższych adresów (ok. 3,6 MB na pytanie; tabeli nie trzymamy w pamięci).
 */
export async function buildWardHomeStats(base: WardBase, files: WardQuestionsFile, readTable: (question: string) => Promise<WardTableFile>): Promise<WardHomeStats> {
  const wards: WardHomeRow[] = [];
  for (const { value: ward, label } of wardOptions(files.questions)) {
    const question = files.questions[ward];
    const rel = defaultRel(question);
    const table = decodeWardTable(await readTable(ward), question, base);
    const matches = questionMatches(question, table, files.providers, rel);
    const summary = summarizeTravel(base, table, nearestTable(base, table, matches, rel), { metric: "min", traffic: "free", who: "pat" });
    const params = wardMapSearchParams({ ...defaultWardMapState(files.questions), question: ward, rel }, files.questions).toString();
    wards.push({
      ward, label, href: params ? `${WARD_MAP_PATH}?${params}` : WARD_MAP_PATH,
      facilities: matches.length,
      mean: summary.mean, farShare: summary.total ? (summary.far / summary.total) * 100 : 0,
    });
  }
  wards.sort((a, b) => b.farShare - a.farShare);
  return { year: files.year, farLimit: FAR_LIMIT.min, wards };
}
