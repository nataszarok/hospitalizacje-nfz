import { access, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { FinancialRecordSummary, HospitalProfileSummary } from "@/lib/hospitalHomeStats";
import type { RegionsMap } from "@/lib/jgpCard";
import type { JgpGroupFile, JgpPagesIndex, JgpPeerPair } from "@/lib/jgpPage";
import type { JgpProfilesFile } from "@/lib/jgpDescription";
import type { CitiesMap, FacilityYearsIndex, FacilityYearsSection } from "@/lib/regions";
import type { HospitalLocation, HospitalPaymentFile, HospitalRpwdlRecord } from "@/lib/hospitalPage";
import type { HospitalStructureFile } from "@/lib/hospitalStructure";
import type { HospitalContractsFile } from "@/lib/hospitalFinance";
import type { StatementFile } from "@/lib/hospitalStatement";
import { decodeFinanceReport, type FinanceReport, type FinanceReportFile } from "@/lib/financeReport";
import { readJgpProse } from "@/lib/jgpProse";
import { decodeJgpShifts, decodeValuationCatalog, decodeValuationChanges, decodeValuations, type JgpShift, type JgpValuation, type JgpValuationChange, type ValuationsFile } from "@/lib/valuations";
import { decodeJgpGroupFile, decodeStaticDataset, decodeTrends, type JgpGroupFileColumns, type StaticDatasetFile, type TrendsFile } from "@/lib/hospitalizationCodec";
import type { HospitalizationIndex, StaticDataset, TrendsDataset } from "@/lib/staticData";
import { decodeWardBase, type WardBase, type WardBaseFile, type WardQuestionsFile, type WardTableFile } from "@/lib/wardMap";

// Odczyt danych podczas budowania strony (statyczny eksport). Tylko dla komponentów serwerowych.
const DATA_DIR = join(process.cwd(), "public", "data");
// Dane czytane tylko podczas buildu (nie trafiają do `dist/`, bo leżą poza `public/`).
const BUILD_DATA_DIR = join(process.cwd(), "build-data");
const DEFAULT_DIR = join(DATA_DIR, "hospitalizations");

export async function readHospitalizationIndexFromDisk(dir = DEFAULT_DIR): Promise<HospitalizationIndex> {
  return JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as HospitalizationIndex;
}

export async function readStaticDatasetFromDisk(year: string, dir = DEFAULT_DIR): Promise<StaticDataset> {
  return readGzipJson(join(dir, `${year}.json.gz`), (file: StaticDatasetFile) => decodeStaticDataset(file));
}

/** Zbiory za wszystkie lata z `index.json`, od najstarszego. */
export async function readAllStaticDatasetsFromDisk(dir = DEFAULT_DIR): Promise<StaticDataset[]> {
  const { years } = await readHospitalizationIndexFromDisk(dir);
  return Promise.all(years.map((year) => readStaticDatasetFromDisk(year, dir)));
}

export async function readTrendsFromDisk(dir = DEFAULT_DIR): Promise<TrendsDataset> {
  return readGzipJson(join(dir, "trends.json.gz"), (file: TrendsFile) => decodeTrends(file));
}

// Podczas budowania ~700 stron grup czyta te same duże pliki; każdy plik parsujemy (i dekodujemy) raz na proces.
const gzipCache = new Map<string, Promise<unknown>>();
async function readGzipJson<T, F = T>(file: string, decode: (raw: F) => T = (raw) => raw as unknown as T): Promise<T> {
  let promise = gzipCache.get(file);
  if (!promise) {
    promise = readFile(file).then((buffer) => decode(JSON.parse(gunzipSync(buffer).toString("utf8")) as F));
    gzipCache.set(file, promise);
    promise.catch(() => gzipCache.delete(file));
  }
  return promise as Promise<T>;
}

/** Tylko dla testów: czyści pamięć podręczną odczytów. */
export function clearDiskCache() {
  gzipCache.clear();
  peerPairsCache.clear();
}

/** Grupy JGP ze stroną (`scripts/build_jgp_pages.py`). */
export async function readJgpPagesIndexFromDisk(file = join(BUILD_DATA_DIR, "jgp", "index.json")): Promise<JgpPagesIndex> {
  return JSON.parse(await readFile(file, "utf8")) as JgpPagesIndex;
}

/** Plik strony grupy (`scripts/build_jgp_pages.py`) albo `null`, gdy go jeszcze nie zbudowano. */
export async function readJgpGroupFileFromDisk(jgpCode: string, dir = join(BUILD_DATA_DIR, "jgp")): Promise<JgpGroupFile | null> {
  const file = join(dir, `${jgpCode}.json.gz`);
  try {
    await access(file);
  } catch {
    return null;
  }
  return readGzipJson(file, (raw: JgpGroupFileColumns) => decodeJgpGroupFile(raw));
}

/** Pary grup z przejściem pacjentów (`scripts/build_jgp_shifts.py`); pusta lista, gdy pliku nie zbudowano. */
export async function readJgpShiftsFromDisk(file = join(BUILD_DATA_DIR, "jgp", "shifts.json.gz")): Promise<JgpShift[]> {
  try {
    await access(file);
  } catch {
    return [];
  }
  return readGzipJson(file, (raw: Parameters<typeof decodeJgpShifts>[0]) => decodeJgpShifts(raw));
}

/** Rozliczenia NFZ w zł (kraj w latach) ze wszystkich plików grup; `null`, gdy plików grup nie zbudowano. */
export async function readJgpSettlementsFromDisk(dir = join(BUILD_DATA_DIR, "jgp")): Promise<Record<string, Record<string, number>> | null> {
  let groups: string[];
  try {
    groups = (await readJgpPagesIndexFromDisk(join(dir, "index.json"))).groups;
  } catch {
    return null;
  }
  const files = await Promise.all(groups.map((code) => readJgpGroupFileFromDisk(code, dir)));
  const out: Record<string, Record<string, number>> = {};
  for (const file of files) if (file?.valuePln) out[file.jgp] = file.valuePln.national;
  return Object.keys(out).length ? out : null;
}

/** Katalog wycen JGP (punkty) z rokiem katalogu. */
export async function readValuationsFromDisk(file = join(DATA_DIR, "wyceny_jgp_2025.json.gz")): Promise<{ year: string; rows: JgpValuation[]; changes: JgpValuationChange[]; periods: Record<string, [string, string | null][]>; oldScale: Record<string, number> }> {
  const data = await readGzipJson<ValuationsFile>(file);
  return { year: data.year, rows: decodeValuations(data), changes: decodeValuationChanges(data), ...decodeValuationCatalog(data) };
}

/** Pary szpitali z modelu podobieństwa (tylko pola potrzebne stronie grupy). */
const peerPairsCache = new Map<string, Promise<JgpPeerPair[]>>();
export async function readPeerPairsFromDisk(file = join(DATA_DIR, "peer_pairs_ab.json.gz")): Promise<JgpPeerPair[]> {
  let promise = peerPairsCache.get(file);
  if (!promise) {
    promise = readGzipJson<{ rows: JgpPeerPair[] }>(file)
      .then((data) => data.rows.map(({ a, b, peer_grade_pred, distance_score }) => ({ a, b, peer_grade_pred, distance_score })));
    peerPairsCache.set(file, promise);
  }
  return promise;
}

/** Profile grup z API statystyk JGP (`scripts/build_jgp_profiles.py`) albo `null`, gdy pliku nie ma. Jeden odczyt na build. */
const profilesCache = new Map<string, Promise<JgpProfilesFile | null>>();
export async function readJgpProfilesFromDisk(file = join(BUILD_DATA_DIR, "jgp_profiles.json.gz")): Promise<JgpProfilesFile | null> {
  let promise = profilesCache.get(file);
  if (!promise) {
    promise = access(file).then(() => readGzipJson<JgpProfilesFile>(file), () => null);
    profilesCache.set(file, promise);
  }
  return promise;
}

/** Opisy grup prozą z `scripts/jgp_opisy/*.tsv` (kod → opis). Jeden odczyt na build. */
const proseCache = new Map<string, Promise<Record<string, string>>>();
export async function readJgpProseFromDisk(dir = join(process.cwd(), "scripts", "jgp_opisy")): Promise<Record<string, string>> {
  let promise = proseCache.get(dir);
  if (!promise) {
    promise = readdir(dir)
      .then((names) => Promise.all(names.filter((name) => name.endsWith(".tsv")).sort().map((name) => readFile(join(dir, name), "utf8"))))
      .then(readJgpProse, () => ({}));
    proseCache.set(dir, promise);
  }
  return promise;
}

/** Mapa województw (`scripts/build_regions_map.py`) albo `null`, gdy pliku nie ma. */
export async function readRegionsMapFromDisk(file = join(DATA_DIR, "regions-map.json.gz")): Promise<RegionsMap | null> {
  try {
    await access(file);
  } catch {
    return null;
  }
  return readGzipJson<RegionsMap>(file);
}

/** Miasta siedzib świadczeniodawców w rzucie mapy województw (`scripts/build_cities_map.py`). */
export async function readCitiesMapFromDisk(file = join(DATA_DIR, "cities-map.json.gz")): Promise<CitiesMap> {
  return readGzipJson<CitiesMap>(file);
}

/** Profile szpitali z RPWDL (pola dla strony głównej: łóżka, SOR). */
export async function readHospitalProfilesFromDisk(file = join(DATA_DIR, "rpwdl_summary_profiles.json.gz")): Promise<HospitalProfileSummary[]> {
  const data = await readGzipJson<{ records: HospitalProfileSummary[] }>(file);
  return data.records.map(({ oz_nfz, nip, core, capabilities }) => ({ oz_nfz, nip, core: core ? { beds: core.beds } : null, capabilities: capabilities?.sor ? { sor: capabilities.sor } : null }));
}

/** Data stanu rejestru RPWDL w profilach (`rpwdl_snapshot_date`, „RRRR-MM-DD”) albo `null`. */
export async function readRpwdlSnapshotDateFromDisk(file = join(DATA_DIR, "rpwdl_summary_profiles.json.gz")): Promise<string | null> {
  const data = await readGzipJson<{ rpwdl_snapshot_date?: string }>(file);
  return data.rpwdl_snapshot_date ?? null;
}

/** Nazwy urzędowe oddziałów według kodu resortowego (`scripts/build_ward_names.py`); pusty słownik bez pliku. */
let wardNamesPromise: Promise<Record<string, string>> | null = null;
export function readWardNamesFromDisk(file = join(BUILD_DATA_DIR, "hospitals", "ward-names.json")): Promise<Record<string, string>> {
  wardNamesPromise ??= readFile(file, "utf8").then((text) => (JSON.parse(text) as { names: Record<string, string> }).names).catch(() => ({}));
  return wardNamesPromise;
}

/** Lokalizacje świadczeniodawcy z rejestru RPWDL („OW|NIP” → [adres, łóżka, rodzaje]; `build_rpwdl_summary_profiles.py`). */
export async function readRpwdlLocationsFromDisk(key: string, file = join(BUILD_DATA_DIR, "hospitals", "rpwdl-locations.json.gz")): Promise<HospitalLocation[]> {
  const data = await readGzipJson<{ locations: Record<string, HospitalLocation[]> }>(file).catch(() => ({ locations: {} as Record<string, HospitalLocation[]> }));
  return data.locations[key] ?? [];
}

/**
 * Struktura szpitali z kartą (`scripts/build_hospital_structure.py`; zakładka „Struktura”) albo `null` bez pliku.
 * Czytana raz na wersję pliku: serwer deweloperski czyta plik ponownie po `npm run generate:data`.
 */
let structureCache: { mtime: number; promise: Promise<HospitalStructureFile | null> } | null = null;
export async function readHospitalStructureFileFromDisk(file = join(BUILD_DATA_DIR, "hospitals", "structure.json.gz")): Promise<HospitalStructureFile | null> {
  const mtime = await stat(file).then((info) => info.mtimeMs, () => -1);
  if (structureCache?.mtime !== mtime) {
    structureCache = { mtime, promise: mtime < 0 ? Promise.resolve(null) : readGzipJson<HospitalStructureFile>(file) };
  }
  return structureCache.promise;
}

let statementCache: { mtime: number; promise: Promise<StatementFile | null> } | null = null;
/** Sprawozdania finansowe szpitali z kartą (`scripts/build_hospital_statement.py`) albo `null` bez pliku. */
export async function readHospitalStatementFileFromDisk(file = join(BUILD_DATA_DIR, "hospitals", "statements.json.gz")): Promise<StatementFile | null> {
  const mtime = await stat(file).then((info) => info.mtimeMs, () => -1);
  if (statementCache?.mtime !== mtime) {
    statementCache = { mtime, promise: mtime < 0 ? Promise.resolve(null) : readGzipJson<StatementFile>(file) };
  }
  return statementCache.promise;
}

/** Pełny profil RPWDL jednego świadczeniodawcy („OW|NIP”, z oddziałami) albo `null`. */
export async function readHospitalProfileRecordFromDisk(key: string, file = join(DATA_DIR, "rpwdl_summary_profiles.json.gz")): Promise<HospitalRpwdlRecord | null> {
  const data = await readGzipJson<{ records: HospitalRpwdlRecord[] }>(file);
  return data.records.find((record) => `${record.oz_nfz}|${record.nip}` === key) ?? null;
}

/** Rozliczenia JGP szpitala według zakresów umowy (`scripts/build_hospital_payment.py`) albo `null` bez pliku lub szpitala. */
export async function readHospitalPaymentFromDisk(key: string, file = join(BUILD_DATA_DIR, "hospitals", "payment.json.gz")): Promise<HospitalPaymentFile | null> {
  try {
    await access(file);
  } catch {
    return null;
  }
  const data = await readGzipJson<{ hospitals: Record<string, HospitalPaymentFile> }>(file);
  return data.hospitals[key] ?? null;
}

/** Umowy szpitala z NFZ (`scripts/build_nfz_contracts.py`) albo `null` bez pliku lub szpitala. Plik czytany raz na proces. */
let contractsPromise: Promise<Record<string, HospitalContractsFile> | null> | null = null;
export async function readHospitalContractsFromDisk(key: string, file = join(BUILD_DATA_DIR, "hospitals", "contracts.json.gz")): Promise<HospitalContractsFile | null> {
  contractsPromise ??= access(file).then(
    async () => (await readGzipJson<{ hospitals: Record<string, HospitalContractsFile> }>(file)).hospitals,
    () => null,
  );
  return (await contractsPromise)?.[key] ?? null;
}

/** Umowy wszystkich szpitali z kartą („OW|NIP” → umowy); pusty słownik bez pliku. */
export async function readAllHospitalContractsFromDisk(file = join(BUILD_DATA_DIR, "hospitals", "contracts.json.gz")): Promise<Record<string, HospitalContractsFile>> {
  await readHospitalContractsFromDisk("", file);
  return (await contractsPromise) ?? {};
}

/** Raport finansów szpitali (`scripts/build_finance_report.py`), jak `loadFinanceReport` w przeglądarce. */
export async function readFinanceReportFromDisk(file = join(DATA_DIR, "finance", "hospitals.json.gz")): Promise<FinanceReport> {
  return readGzipJson<FinanceReport, FinanceReportFile>(file, decodeFinanceReport);
}

/** NIP-y szpitali z sieci PSZ (`scripts/build_psz.py`). */
export async function readPszNipsFromDisk(file = join(DATA_DIR, "psz.json.gz")): Promise<Set<string>> {
  const data = await readGzipJson<{ rows: [string, number][] }>(file);
  return new Set(data.rows.map(([nip]) => nip));
}

/** Poziomy sieci szpitali (PSZ): nazwy poziomów i NIP → indeks poziomu (`scripts/build_psz.py`). */
export async function readPszLevelsFromDisk(file = join(DATA_DIR, "psz.json.gz")): Promise<{ levels: string[]; byNip: Map<string, number> }> {
  const data = await readGzipJson<{ levels: string[]; rows: [string, number][] }>(file);
  return { levels: data.levels, byNip: new Map(data.rows) };
}

/** Hospitalizacje placówek w latach (`scripts/build_facility_years.py`): indeks i wszystkie pliki sekcji. */
export async function readFacilityYearsFromDisk(dir = join(DEFAULT_DIR, "facilities")): Promise<{ index: FacilityYearsIndex; sections: FacilityYearsSection[] }> {
  const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as FacilityYearsIndex;
  const names = (await readdir(dir)).filter((name) => name.endsWith(".json.gz")).sort();
  const sections = await Promise.all(names.map((name) => readGzipJson<FacilityYearsSection>(join(dir, name))));
  return { index, sections };
}

/** Wyniki finansowe podmiotów (NIP): przychód, wynik netto, marża. */
export async function readFinancialResultsFromDisk(file = join(DATA_DIR, "financial_results.json.gz")): Promise<FinancialRecordSummary[]> {
  const data = await readGzipJson<{ records: FinancialRecordSummary[] }>(file);
  return data.records.map(({ nip, years }) => ({ nip, years: years.map(({ year, revenue, net_result, net_margin }) => ({ year, revenue, net_result, net_margin })) }));
}

/** Mapa oddziałów (`scripts/build_ward_map.py`): komórki, pytania i czytnik tabel; `null` bez plików. Tabele bez pamięci podręcznej (ok. 3,6 MB każda). */
export async function readWardMapFromDisk(dir = join(DATA_DIR, "wards")): Promise<{ base: WardBase; questions: WardQuestionsFile; readTable: (question: string) => Promise<WardTableFile> } | null> {
  try {
    const [base, questions] = await Promise.all([
      readGzipJson(join(dir, "base.json.gz"), (file: WardBaseFile) => decodeWardBase(file)),
      readGzipJson<WardQuestionsFile>(join(dir, "questions.json.gz")),
    ]);
    const readTable = async (question: string) => JSON.parse(gunzipSync(await readFile(join(dir, `${question}.json.gz`))).toString("utf8")) as WardTableFile;
    return { base, questions, readTable };
  } catch {
    return null;
  }
}
