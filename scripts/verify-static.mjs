import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const DIR = "public/data/hospitalizations";
const MAX_PAGES_FILE_BYTES = 25 * 1024 * 1024;
// Placówki z miastem w innym województwie niż ich OW NFZ, dla których miasto leczenia nie jest potwierdzone (zamknięte, bez jednostek w RPWDL).
const CITY_REGION_EXCEPTIONS = new Set(["05|5252399903", "05|7781436597", "06|6342345076", "15|7851775012"]);
const E10 = "5.51.01.0005010";
// Punkty kontrolne: E10 w danym roku (metoda min), policzone niezależnie z pliku źródłowego (awk).
// Każdy rok w index.json musi mieć punkt kontrolny.
// 2017: do września E10 obejmowało więcej przypadków (zmiana katalogu JGP od października 2017 r.).
const E10_CHECKS = {
  "2017": { facilities: 140, hospitalizations: 20596 },
  "2018": { facilities: 138, hospitalizations: 10431 },
  "2019": { facilities: 139, hospitalizations: 10643 },
  "2020": { facilities: 139, hospitalizations: 8062 },
  "2021": { facilities: 141, hospitalizations: 8352 },
  "2022": { facilities: 139, hospitalizations: 8612 },
  "2023": { facilities: 142, hospitalizations: 8534 },
  "2024": { facilities: 142, hospitalizations: 8236 },
  "2025": { facilities: 143, hospitalizations: 8326 },
};

async function readGzipJson(file) {
  const size = (await stat(file)).size;
  if (size > MAX_PAGES_FILE_BYTES) {
    throw new Error(`${file} exceeds Cloudflare Pages 25 MiB limit: ${(size / 1024 / 1024).toFixed(2)} MiB.`);
  }
  return { size, data: JSON.parse(gunzipSync(await readFile(file)).toString("utf8")) };
}

// Pliki w formacie słownikowo-kolumnowym (src/lib/hospitalizationCodec.ts): sprawdzamy indeksy i odtwarzamy wiersze.
function rowsFromColumns(columns, keys, name) {
  if (!columns || Array.isArray(columns)) throw new Error(`${name}: expected columns, got ${Array.isArray(columns) ? "rows" : "nothing"}.`);
  const length = columns[keys[0]]?.length ?? 0;
  for (const key of keys) if (columns[key]?.length !== length) throw new Error(`${name}: column ${key} has ${columns[key]?.length} values instead of ${length}.`);
  return Array.from({ length }, (_, i) => keys.map((key) => columns[key][i]));
}

function lookup(list, i, name) {
  if (list[i] === undefined) throw new Error(`${name}: index ${i} outside the dictionary.`);
  return list[i];
}

const VALUE_KEYS = ["hSim", "hMin", "dSim", "dMin"];
const MONTH_KEYS = ["year", "month", "product", "group", ...VALUE_KEYS];

function monthlyRows(columns, years, groups, name) {
  return rowsFromColumns(columns, MONTH_KEYS, name).map(([year, month, product, group, ...values]) => [lookup(years, year, name), month, product, lookup(groups, group, name), ...values]);
}

const index = JSON.parse(await readFile(path.join(DIR, "index.json"), "utf8"));
if (!Array.isArray(index.years) || index.years.length === 0) throw new Error("index.json has no years.");
if (index.latestYear !== [...index.years].sort().at(-1)) throw new Error("index.json latestYear is not the newest year.");

let totalSize = 0;
for (const year of index.years) {
  const { size, data } = await readGzipJson(path.join(DIR, `${year}.json.gz`));
  totalSize += size;
  if (data.analysisYear !== year) throw new Error(`${year}.json.gz has analysisYear ${data.analysisYear}.`);
  if (data.version !== 2) throw new Error(`${year}.json.gz has version ${data.version} instead of 2.`);
  data.facts = rowsFromColumns(data.facts, ["facility", "product", "duration", "admission", ...VALUE_KEYS], `${year}.json.gz`)
    .map(([facility, product, duration, admission, ...values]) => {
      const [ow, nip] = lookup(data.facilities, facility, `${year}.json.gz`);
      return [ow, nip, lookup(data.products, product, `${year}.json.gz`)[0], lookup(data.durations, duration, `${year}.json.gz`), lookup(data.admissions, admission, `${year}.json.gz`), ...values];
    });
  if (data.facts.length === 0) throw new Error(`${year}: static dataset has no facts.`);
  if (!Array.isArray(data.products) || data.products.length === 0) throw new Error(`${year}: static dataset has no products.`);

  const productCodes = new Set(data.products.map(([code]) => code));
  const facilityKeys = new Set(data.facilities.map(([ow, nip]) => `${ow}|${nip}`));
  const e10Facilities = new Set();
  let e10Hospitalizations = 0;
  for (const [ow, nip, product, , , , hospMin] of data.facts) {
    if (!productCodes.has(product)) throw new Error(`${year}: fact with unknown product ${product}.`);
    if (!facilityKeys.has(`${ow}|${nip}`)) throw new Error(`${year}: fact with unknown provider ${ow}|${nip}.`);
    if (product !== E10) continue;
    e10Facilities.add(`${ow}|${nip}`);
    e10Hospitalizations += hospMin;
  }

  const check = E10_CHECKS[year];
  if (!check) throw new Error(`${year}: no E10 checkpoint in E10_CHECKS (count E10 in the source file and add it).`);
  if (check && (e10Facilities.size !== check.facilities || e10Hospitalizations !== check.hospitalizations)) {
    throw new Error(`${year}: E10 verification failed: ${e10Facilities.size} facilities / ${e10Hospitalizations} hospitalizations.`);
  }
  console.log(`${year}: ${data.facts.length.toLocaleString("en-US")} facts, E10 ${e10Facilities.size} facilities / ${e10Hospitalizations} hospitalizations${check ? " (checked)" : ""}, ${(size / 1024 / 1024).toFixed(2)} MiB.`);
}

const { size: trendsSize, data: trends } = await readGzipJson(path.join(DIR, "trends.json.gz"));
if (trends.version !== 2) throw new Error(`trends.json.gz has version ${trends.version} instead of 2.`);
trends.monthly = monthlyRows(trends.monthly, trends.years, trends.groups, "trends.json.gz");
trends.regional = rowsFromColumns(trends.regional, ["year", "branch", "product", "group", ...VALUE_KEYS], "trends.json.gz")
  .map(([year, branch, product, group, ...values]) => [lookup(trends.years, year, "trends.json.gz"), lookup(trends.branches, branch, "trends.json.gz"), product, lookup(trends.groups, group, "trends.json.gz"), ...values]);
if (JSON.stringify(trends.years) !== JSON.stringify(index.years)) throw new Error("trends.json.gz years differ from index.json.");
if (!trends.monthly?.length || !trends.regional?.length) throw new Error("trends.json.gz has no rows.");

console.log(`Trends OK: ${trends.monthly.length.toLocaleString("en-US")} monthly rows, ${(trendsSize / 1024).toFixed(0)} KiB.`);

// Trend miesięczny według OW NFZ (plik na każdy OW) musi sumować się do trendu krajowego.
const regionalDir = path.join(DIR, "trends-regions");
const regionalSums = new Map();
let regionalSize = 0;
let regionalRows = 0;
const regionCodes = (await readdir(regionalDir)).filter((name) => name.endsWith(".json.gz")).sort();
if (regionCodes.length !== 16) throw new Error(`trends-regions/ has ${regionCodes.length} files instead of 16.`);
for (const name of regionCodes) {
  const { size, data: regional } = await readGzipJson(path.join(regionalDir, name));
  regionalSize += size;
  if (regional.version !== 3 || `${regional.owNfz}.json.gz` !== name) throw new Error(`trends-regions/${name} has a wrong header.`);
  regional.rows = monthlyRows(regional.rows, regional.years, regional.groups, `trends-regions/${name}`);
  if (JSON.stringify(regional.years) !== JSON.stringify(index.years)) throw new Error(`trends-regions/${name} years differ from index.json.`);
  regionalRows += regional.rows.length;
  for (const [year, month, product, group, hSim, hMin] of regional.rows) {
    const key = `${year}|${month}|${product}|${group}`;
    const sum = regionalSums.get(key) ?? [0, 0];
    regionalSums.set(key, [sum[0] + hSim, sum[1] + hMin]);
  }
}
const nationalSums = new Map();
for (const [year, month, product, group, hSim, hMin] of trends.monthly) nationalSums.set(`${year}|${month}|${product}|${group}`, [hSim, hMin]);
if (regionalSums.size !== nationalSums.size) throw new Error("trends-regions/ covers different months or products than trends.json.gz.");
for (const [key, [hSim, hMin]] of nationalSums) {
  const sum = regionalSums.get(key);
  if (!sum || sum[0] !== hSim || sum[1] !== hMin) throw new Error(`trends-regions/ does not add up to trends.json.gz for ${key}.`);
}
console.log(`Regional trends OK: ${regionCodes.length} files, ${regionalRows.toLocaleString("en-US")} rows, ${(regionalSize / 1024).toFixed(0)} KiB.`);
console.log(`Hospitalization data OK: ${index.years.join(", ")}; ${((totalSize + trendsSize + regionalSize) / 1024 / 1024).toFixed(2)} MiB in total.`);

// Pliki stron grup (scripts/build_jgp_pages.py, format v3: wiersze kolumnami): jeden na każdą grupę JGP z trendów,
// a ich hospitalizacje (metoda min) sumują się do trendu krajowego grupy w każdym miesiącu i trybie.
{
  const pagesIndex = JSON.parse(await readFile("build-data/jgp/index.json", "utf8"));
  const trendGroups = [...new Set(trends.products.map(([, jgp]) => jgp).filter(Boolean))].sort();
  if (JSON.stringify(pagesIndex.groups) !== JSON.stringify(trendGroups)) throw new Error("build-data/jgp/index.json groups differ from trends.json.gz.");
  const ADMISSION = { p: 0, u: 1, o: 2 };
  const expected = new Map();
  for (const [year, month, product, admission, , hMin] of trends.monthly) {
    const jgp = trends.products[product][1];
    const key = `${jgp}|${index.years.indexOf(year) * 12 + month - 1}|${ADMISSION[admission]}`;
    expected.set(key, (expected.get(key) ?? 0) + hMin);
  }
  let totalSize = 0;
  let largest = [0, ""];
  for (const code of pagesIndex.groups) {
    const file = path.join("build-data/jgp", `${code}.json.gz`);
    const { size, data: group } = await readGzipJson(file);
    totalSize += size;
    if (size > largest[0]) largest = [size, code];
    if (group.version !== 3 || group.jgp !== code || JSON.stringify(group.years) !== JSON.stringify(index.years)) throw new Error(`${file} has a wrong header.`);
    const actual = new Map();
    group.rows = rowsFromColumns(group.rows, ["provider", "month", "admission", "hospitalizations", "deaths"], file);
    for (const [provider, month, admission, h] of group.rows) {
      if (!group.providers[provider]) throw new Error(`${file}: row points to a missing provider ${provider}.`);
      const key = `${code}|${month}|${admission}`;
      actual.set(key, (actual.get(key) ?? 0) + h);
    }
    for (const [key, h] of expected) {
      if (!key.startsWith(`${code}|`)) continue;
      if ((actual.get(key) ?? 0) !== h) throw new Error(`${file} does not add up to trends.json.gz for ${key}: ${actual.get(key) ?? 0} vs ${h}.`);
    }
  }
  console.log(`Group pages OK: ${pagesIndex.groups.length} groups, ${(totalSize / 1024 / 1024).toFixed(2)} MiB, largest ${largest[1]} ${(largest[0] / 1024).toFixed(0)} KiB.`);
}

// Artykuł „Ile kart DiLO wystawia Twoja przychodnia?” (scripts/articles/build_dilo_article.py): jeden wiersz na kod
// świadczeniodawcy, a suma kart z POZ podana przez Ministerstwo Zdrowia mieści się w zakresie z wartości „<5” (1–4).
{
  const file = "public/data/articles/dilo-poz.json.gz";
  const MINISTRY_TOTAL = { 2025: 157_842 };
  const { data: dilo } = await readGzipJson(file);
  if (dilo.version !== 2 || dilo.regions.length !== 16) throw new Error(`${file} has a wrong header.`);
  const keys = new Set();
  let low = 0, high = 0, withoutCounty = 0;
  for (const [region, code, name, , patients, known, masked, county] of dilo.rows) {
    if (county === null) withoutCounty += 1;
    else if (!dilo.counties[county]) throw new Error(`${file}: unknown county in row ${code}.`);
    if (!dilo.regions[region] || !name || (patients === null && known === null)) throw new Error(`${file}: incomplete row ${code}.`);
    keys.add(`${region}|${code}`);
    low += (known ?? 0) + masked;
    high += (known ?? 0) + masked * 4;
  }
  if (keys.size !== dilo.rows.length) throw new Error(`${file}: repeated provider codes.`);
  // Bez powiatu: głównie sieci z siedzibą w innym województwie.
  if (withoutCounty > dilo.rows.length * 0.02) throw new Error(`${file}: ${withoutCounty} rows without a county.`);
  const total = MINISTRY_TOTAL[dilo.year];
  if (!total) throw new Error(`${file}: add the Ministry of Health total for ${dilo.year}.`);
  if (total < low || total > high) throw new Error(`${file}: ${low}-${high} cards, the Ministry reports ${total}.`);
  console.log(`DiLO article OK: ${dilo.rows.length} providers, ${low}-${high} cards (Ministry: ${total}).`);
}

// Artykuł „H55. Historia jednego kodu” (scripts/articles/build_h55_article.py): hospitalizacje H55 świadczeniodawca × miesiąc,
// metoda „cal” (kalibracja „<5”, calibrate_below5.py): w latach API (2019–2024) suma = liczba hospitalizacji z API,
// rok bez API = szacunek z punktów (`estimate`); lata przed kalibracją (2017–2018) nie mniej niż trend metodą min
// (każde „<5” to co najmniej 1). Udział procedury 03.96 jest w każdym roku API (2017–2024).
{
  const file = "build-data/articles/h55.json.gz";
  const { size, data: article } = await readGzipJson(file);
  if (article.version !== 1 || JSON.stringify(article.years) !== JSON.stringify(index.years)) throw new Error(`${file} has a wrong header.`);
  if (article.method !== "cal") throw new Error(`${file}: method ${article.method}, expected cal.`);
  const rows = rowsFromColumns(article.rows, ["provider", "month", "hospitalizations"], file);
  const actual = new Map();
  for (const [provider, month, h] of rows) {
    if (!article.providers[provider]) throw new Error(`${file}: row points to a missing provider ${provider}.`);
    const year = index.years[Math.floor(month / 12)];
    actual.set(year, (actual.get(year) ?? 0) + h);
  }
  const api = new Map(article.procedure.years.map(([year, hospitalizations]) => [String(year), hospitalizations]));
  const minimum = new Map();
  for (const [year, , product, , , hMin] of trends.monthly) {
    if (trends.products[product][0] === article.product) minimum.set(year, (minimum.get(year) ?? 0) + hMin);
  }
  for (const year of index.years) {
    const got = actual.get(year) ?? 0;
    const want = Number(year) >= 2019 ? (api.get(year) ?? (article.estimate?.year === Number(year) ? article.estimate.hospitalizations : null)) : null;
    if (want !== null && want !== undefined && Math.abs(got - want) > Math.max(5, want * 0.002)) throw new Error(`${file}: H55 in ${year} is ${got}, API or estimate ${want}.`);
    if (got < (minimum.get(year) ?? 0)) throw new Error(`${file}: H55 in ${year} is ${got}, below the min method ${minimum.get(year)}.`);
  }
  const shareYears = article.procedure.years.map(([year]) => year);
  if (shareYears.join(",") !== "2017,2018,2019,2020,2021,2022,2023,2024") throw new Error(`${file}: procedure shares for years ${shareYears.join(", ")}.`);
  console.log(`H55 article OK: ${article.providers.length} providers, ${(size / 1024).toFixed(0)} KiB.`);
}

/** Klucze „OW|NIP” szpitali z kartą i ich części z innego OW NFZ (`karty_polaczone.csv`): pliki umów i rozliczeń mają je osobno. */
async function hospitalKeys() {
  const { pages, merged } = JSON.parse(await readFile("build-data/hospitals/index.json", "utf8"));
  return [...pages.map(([key]) => key), ...merged.map(([part]) => part)];
}

// Ryczałt / za wykonanie kart szpitali (scripts/build_hospital_payment.py): każdy szpital z kartą. Hospitalizacje zakresów
// w roku = hospitalizacje szpitala w plikach placówek (metoda min); kwoty zakresów = kwoty szpitala w plikach grup
// (tolerancja 0,1% na zaokrąglenia i kody spoza katalogu grup).
{
  const keys = await hospitalKeys();
  const { size, data: payment } = await readGzipJson("build-data/hospitals/payment.json.gz");
  const pagesIndex = JSON.parse(await readFile("build-data/jgp/index.json", "utf8"));
  const facilityIndex = JSON.parse(await readFile(path.join(DIR, "facilities", "index.json"), "utf8"));
  const facilityTotals = new Map();
  for (const name of (await readdir(path.join(DIR, "facilities"))).filter((file) => file.endsWith(".json.gz"))) {
    const { data: section } = await readGzipJson(path.join(DIR, "facilities", name));
    section.rows.facility.forEach((facility, i) => {
      const [ow, nip] = facilityIndex.facilities[facility];
      const id = `${ow}|${nip}|${facilityIndex.years[section.rows.year[i]]}`;
      if (keys.some((key) => id.startsWith(`${key}|`))) facilityTotals.set(id, (facilityTotals.get(id) ?? 0) + section.rows.hMin[i]);
    });
  }
  const groupTotals = new Map();
  for (const code of pagesIndex.groups) {
    const { data: group } = await readGzipJson(path.join("build-data/jgp", `${code}.json.gz`));
    for (const [year, rows] of Object.entries(group.valuePln?.providers ?? {})) {
      for (const [key, value] of rows) if (keys.includes(key)) groupTotals.set(`${key}|${year}`, (groupTotals.get(`${key}|${year}`) ?? 0) + value);
    }
  }
  for (const key of keys) {
    const hospital = payment.hospitals[key];
    if (!hospital?.hosp?.length) throw new Error(`payment.json.gz: no hospitalizations for ${key} (run scripts/build_hospital_payment.py).`);
    hospital.years.forEach((year, y) => {
      const sum = hospital.value.filter(([yearIndex]) => yearIndex === y).reduce((total, row) => total + row[3], 0);
      const expected = groupTotals.get(`${key}|${year}`) ?? 0;
      if (Math.abs(sum - expected) > Math.max(1000, expected * 0.001)) throw new Error(`payment.json.gz: ${key} ${year} settlements sum to ${sum}, group files have ${expected}.`);
      const hosp = hospital.hosp.filter(([yearIndex]) => yearIndex === y).reduce((total, row) => total + row[3], 0);
      const facility = facilityTotals.get(`${key}|${year}`) ?? 0;
      if (hosp !== facility) throw new Error(`payment.json.gz: ${key} ${year} has ${hosp} hospitalizations, facilities/ has ${facility}.`);
    });
  }
  console.log(`Hospital payment OK: ${keys.length} hospitals, ${(size / 1024).toFixed(1)} KiB.`);
}

// Umowy NFZ kart szpitali (scripts/build_nfz_contracts.py, API NFZ „Umowy”): każdy szpital z kartą ma umowy przynajmniej
// w jednym roku, a pozycje planu wskazują istniejące umowy i produkty.
{
  const keys = await hospitalKeys();
  const { size, data: contracts } = await readGzipJson("build-data/hospitals/contracts.json.gz");
  for (const key of keys) {
    const hospital = contracts.hospitals[key];
    if (!hospital) throw new Error(`contracts.json.gz: no contracts for ${key} (run scripts/build_nfz_contracts.py).`);
    // Lata bez umów są możliwe (np. świadczeniodawca od 2020 r.); pusta lista lat już nie.
    if (!hospital.years.length) throw new Error(`contracts.json.gz: ${key} has no agreements in any year.`);
    for (const [agreement, product] of hospital.plans) {
      if (!hospital.agreements[agreement] || !hospital.products[product]) throw new Error(`contracts.json.gz: ${key} plan points to a missing agreement or product.`);
    }
  }
  console.log(`NFZ contracts OK: ${keys.length} hospitals, ${(size / 1024).toFixed(1)} KiB.`);
}

// Adres do porównania zapisów (jak `_norm` i `_street_words` w build_rpwdl_summary_profiles.py): bez polskich znaków,
// przedrostków ulic i tytułów; numery = ostatnie słowo z cyfrą, bez spacji, podzielone na „-” i „/” („11-13” → 11, 13).
const STREET_SKIP = new Set(["al", "aleja", "aleje", "ul", "ulica", "pl", "plac", "os", "osiedle", "dr", "doktora", "ks", "ksiedza", "gen", "generala",
  "kard", "kardynala", "prof", "profesora", "sw", "swietego", "im", "imienia", "go"]);
const normAddress = (text) => text.toLowerCase().replaceAll("ł", "l").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
function splitStreet(label) {
  // Etykieta karty: „ulica numer”; numer to ostatnie słowo od cyfry, z literą po spacji („24 A”); „3 Maja 41” → „3 Maja” + „41”.
  const match = label.match(/^(.*\D)\s+(\d\S*(?:\s+[A-Za-z])?)$/u);
  const words = normAddress(match ? match[1] : label).split(" ").filter((word) => word && !STREET_SKIP.has(word));
  const numbers = match ? match[2].split(/[-–/,]/).map((part) => normAddress(part).replaceAll(" ", "")).filter(Boolean) : [];
  return { words, numbers };
}

// Struktura kart szpitali (scripts/build_hospital_structure.py, zakładka „Struktura”): łóżka miejsc = łóżka podmiotu
// w profilu RPWDL, poradnie = liczba poradni AOS w profilu; każdy kod ma nazwę albo nazwę z rejestru.
{
  const { size, data: structure } = await readGzipJson("build-data/hospitals/structure.json.gz");
  const { data: profiles } = await readGzipJson("public/data/rpwdl_summary_profiles.json.gz");
  const byKey = new Map(profiles.records.map((record) => [`${record.oz_nfz}|${record.nip}`, record]));
  for (const [key, hospital] of Object.entries(structure.hospitals)) {
    const profile = byKey.get(key);
    if (!profile) throw new Error(`structure.json.gz: ${key} has no RPWDL profile.`);
    const beds = hospital.beds.reduce((sum, row) => sum + row[5], 0);
    if (beds !== (profile.registry?.total_beds ?? 0)) throw new Error(`structure.json.gz: ${key} has ${beds} beds, profile has ${profile.registry?.total_beds}.`);
    if (hospital.clinics.length !== (profile.outpatient?.cell_count ?? 0)) throw new Error(`structure.json.gz: ${key} has ${hospital.clinics.length} clinics, profile has ${profile.outpatient?.cell_count}.`);
    for (const row of hospital.beds) if (!hospital.addr[row[0]] || row[1] >= structure.sites.length) throw new Error(`structure.json.gz: ${key} bed row points to a missing address or site.`);
    // Jeden adres = jedna ramka: zapisy „Kopernika 13” i „Mikołaja Kopernika 13” (albo „Lęborska 13” i „Lęborska 11-13”) scala `_same_place` (build_rpwdl_summary_profiles.py).
    const seen = hospital.addr.map(([street, city]) => ({ city: normAddress(city), ...splitStreet(street) }));
    for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
      const [a, b] = [seen[i], seen[j]];
      const within = (x, y) => x.length && x.every((n) => y.includes(n));
      if (a.city === b.city && (within(a.numbers, b.numbers) || within(b.numbers, a.numbers)) && a.words.length && b.words.length
        && (a.words.every((word) => b.words.includes(word)) || b.words.every((word) => a.words.includes(word)))) {
        throw new Error(`structure.json.gz: ${key} has one address written twice: ${hospital.addr[i][0]} / ${hospital.addr[j][0]}.`);
      }
    }
    // Adres bez ulicy („27-29”, Świdnica), gdy dokładnie jeden adres z ulicą w tym mieście ma ten sam numer: to ten sam budynek (`_address_aliases`).
    const numbersOf = (text) => [...new Set(text.split(/[-–/,]/).map((part) => normAddress(part).replaceAll(" ", "")).filter(Boolean))].sort().join();
    hospital.addr.forEach(([street], i) => {
      if (!/^\d+\s?[a-z]?([-/]\d+\s?[a-z]?)*$/i.test(street)) return;
      const same = seen.filter((other, j) => j !== i && other.city === seen[i].city && other.numbers.length && [...new Set(other.numbers)].sort().join() === numbersOf(street));
      if (same.length === 1) throw new Error(`structure.json.gz: ${key} has an address without a street that matches another one: ${street}, ${hospital.addr[i][1]}.`);
    });
    for (const [name, addresses] of hospital.complexes ?? []) if (addresses.length < 2 || addresses.some((a) => !hospital.addr[a])) throw new Error(`structure.json.gz: ${key} complex ${name} has a missing address.`);
  }
  console.log(`Hospital structure OK: ${Object.keys(structure.hospitals).length} hospitals, ${(size / 1024).toFixed(1)} KiB.`);
}

// Mapa województw (scripts/build_regions_map.py): 16 województw z kodami OW jak w danych.
{
  const { size, data: map } = await readGzipJson("public/data/regions-map.json.gz");
  const { data: latest } = await readGzipJson(path.join(DIR, `${index.latestYear}.json.gz`));
  const expected = latest.regions.map(([ow]) => ow).sort().join(",");
  const actual = map.regions.map(([ow]) => ow).sort().join(",");
  if (actual !== expected) throw new Error(`regions-map.json.gz regions (${actual}) differ from the dataset (${expected}).`);
  if (map.regions.some(([, , pathData]) => !/^M\d/.test(pathData))) throw new Error("regions-map.json.gz has an empty or invalid path.");
  console.log(`Regions map OK: ${map.regions.length} voivodeships, ${(size / 1024).toFixed(1)} KiB.`);
}

// Placówki × lata (scripts/build_facility_years.py) i długość pobytu × lata (scripts/build_duration_years.py):
// suma hospitalizacji roku = suma faktów pliku roku.
for (const [folder, script] of [["facilities", "build_facility_years.py"], ["durations", "build_duration_years.py"]]) {
  const sections = (await readdir(path.join(DIR, folder))).filter((name) => name.endsWith(".json.gz"));
  if (!sections.length) throw new Error(`${folder}/ is empty (run scripts/${script}).`);
  const totals = new Map(index.years.map((year) => [year, 0]));
  let size = 0;
  for (const name of sections) {
    const file = await readGzipJson(path.join(DIR, folder, name));
    size += file.size;
    file.data.rows.year.forEach((year, i) => totals.set(index.years[year], totals.get(index.years[year]) + file.data.rows.hMin[i]));
    // Placówki: zgony w szpitalu do dymka mapy (format v2).
    if (folder === "facilities" && (file.data.version !== 2 || file.data.rows.dMin?.length !== file.data.rows.hMin.length || file.data.rows.dSim?.length !== file.data.rows.hMin.length)) {
      throw new Error(`${folder}/${name}: expected version 2 with dMin/dSim columns (run scripts/${script}).`);
    }
  }
  for (const year of [index.years[0], index.latestYear]) {
    const { data } = await readGzipJson(path.join(DIR, `${year}.json.gz`));
    const expected = data.facts.hMin.reduce((sum, value) => sum + value, 0);
    if (totals.get(year) !== expected) throw new Error(`${folder}/: ${year} sums to ${totals.get(year)} hospitalizations, year file has ${expected}.`);
  }
  console.log(`${folder} OK: ${sections.length} sections, ${(size / 1024).toFixed(0)} KiB.`);
}
{
  const facilityIndex = JSON.parse(await readFile(path.join(DIR, "facilities", "index.json"), "utf8"));
  if (facilityIndex.version !== 1 || facilityIndex.years.join() !== index.years.join() || facilityIndex.facilities.length !== facilityIndex.active.length) {
    throw new Error("facilities/index.json: wrong version, years or active list.");
  }
}

// Punkty miast na mapie eksploratora (scripts/build_cities_map.py): ten sam rzut co mapa województw.
{
  const { size, data: cities } = await readGzipJson("public/data/cities-map.json.gz");
  const { data: map } = await readGzipJson("public/data/regions-map.json.gz");
  if (cities.version !== 1 || cities.viewBox.join() !== map.viewBox.join()) throw new Error("cities-map.json.gz: wrong version or viewBox differs from regions-map.json.gz.");
  const codes = new Set(map.regions.map(([ow]) => ow));
  const bad = cities.cities.find(([name, ow, x, y, population]) => !name || !codes.has(ow) || !(x >= 0 && x <= cities.viewBox[0] && y >= 0 && y <= cities.viewBox[1]) || !(population === null || population > 0));
  if (bad) throw new Error(`cities-map.json.gz: invalid city ${JSON.stringify(bad)}.`);
  if (cities.cities.length < 300) throw new Error(`cities-map.json.gz: only ${cities.cities.length} cities.`);
  console.log(`Cities map OK: ${cities.cities.length} cities, ${(size / 1024).toFixed(1)} KiB.`);

  // Miasto placówki leży w województwie jej OW NFZ. Rejestr NFZ podaje siedzibę firmy, więc sieci szpitali miały miasto z innego
  // województwa; miasto leczenia wpisz do scripts/miasta_placowek.csv. Nazwa miasta bywa w kilku województwach (cities-map ma
  // jeden punkt na nazwę), dlatego nowy wyjątek może być poprawną placówką.
  const facilityIndex = JSON.parse(await readFile(path.join(DIR, "facilities", "index.json"), "utf8"));
  const regionOf = new Map(cities.cities.map(([name, ow]) => [name, ow]));
  const foreign = facilityIndex.facilities.filter(([ow, nip, , city]) => regionOf.has(city) && regionOf.get(city) !== ow && !CITY_REGION_EXCEPTIONS.has(`${ow}|${nip}`));
  // Każda placówka ma punkt, więc żadna nie znika z map.
  const noPoint = facilityIndex.facilities.filter(([, , , city]) => !regionOf.has(city));
  if (noPoint.length) throw new Error(`cities-map.json.gz: no point for ${noPoint.map((item) => item.join("|")).join("; ")}. Run scripts/build_cities_map.py; add places it does not find to scripts/miejscowosci_mapa.csv.`);
  if (foreign.length) throw new Error(`facilities/index.json: city outside the provider's voivodeship (add to scripts/miasta_placowek.csv): ${foreign.map((item) => item.join("|")).join("; ")}.`);
  const byKey = new Map(facilityIndex.facilities.map(([ow, nip, , city]) => [`${ow}|${nip}`, city]));
  const overrides = (await readFile("scripts/miasta_placowek.csv", "utf8")).trim().split("\n").slice(1).map((line) => line.split(","));
  for (const [ow, nip, city] of overrides) {
    if (byKey.get(`${ow}|${nip}`) !== city) throw new Error(`facilities/index.json: ${ow}|${nip} is in ${byKey.get(`${ow}|${nip}`)}, scripts/miasta_placowek.csv has ${city}.`);
    if (!regionOf.has(city)) throw new Error(`cities-map.json.gz: no point for ${city} (scripts/miasta_placowek.csv).`);
  }
  const several = overrides.filter(([, , , many]) => many === "tak").map(([ow, nip]) => `${ow}|${nip}`).sort();
  if (several.join() !== Object.keys(facilityIndex.shares ?? {}).sort().join()) throw new Error("facilities/index.json: shares differ from KILKA_MIAST in scripts/miasta_placowek.csv (run scripts/build_city_shares.py and build_facility_years.py).");
  for (const [key, years] of Object.entries(facilityIndex.shares)) {
    const active = facilityIndex.active[facilityIndex.facilities.findIndex(([ow, nip]) => `${ow}|${nip}` === key)];
    years.forEach((shares, i) => {
      if (Boolean(shares) !== Boolean(active & (1 << i)) || (shares && shares.reduce((sum, [, percent]) => sum + percent, 0) !== 100)) {
        throw new Error(`facilities/index.json: wrong city shares of ${key} in ${facilityIndex.years[i]}.`);
      }
    });
  }
  console.log(`Provider cities OK: ${overrides.length} corrected, ${several.length} with wards in several cities.`);
}

// Wyceny JGP (scripts/build_valuations.py): format krotek, unikalne kody grup.
{
  const { size, data: valuations } = await readGzipJson("public/data/wyceny_jgp_2025.json.gz");
  if (valuations.version !== 2 || !valuations.fields?.includes("kod_jgp") || !valuations.fields.includes("pkt_hospitalizacja")) {
    throw new Error("wyceny_jgp_2025.json.gz is not in the tuple format (version 2).");
  }
  const codes = valuations.rows.map((row) => row[valuations.fields.indexOf("kod_jgp")]);
  if (!codes.length || new Set(codes).size !== codes.length) throw new Error("wyceny_jgp_2025.json.gz has no rows or duplicate group codes.");
  // Zmiany wycen od 2017 r. (wersje CGM): dzień „RRRR-MM-01” do końca roku katalogu, stawka dodatnia i inna niż przed zmianą,
  // jedna zmiana grupy na miesiąc. Stawka po ostatniej zmianie do końca roku = stawka katalogu xlsx tej grupy
  // (dla zmian od X 2017: wcześniej punkty miały inną wartość, ok. 52 zł).
  const changes = valuations.changes?.rows ?? [];
  if (valuations.changes) {
    const at = (field) => valuations.changes.fields.indexOf(field);
    if (["kod_jgp", "od", "pkt_hospitalizacja", "pkt_przed"].some((field) => at(field) < 0)) throw new Error("wyceny_jgp_2025.json.gz: changes without kod_jgp/od/pkt_hospitalizacja/pkt_przed.");
    const keys = new Set();
    const last = new Map();
    for (const row of changes) {
      const [code, from, points, before] = [row[at("kod_jgp")], row[at("od")], row[at("pkt_hospitalizacja")], row[at("pkt_przed")]];
      if (!/^\d{4}-\d{2}-01$/.test(from) || from > `${valuations.year}-12-31`) throw new Error(`wyceny_jgp_2025.json.gz: change ${code} from ${from} is outside the catalog years.`);
      if (!(points > 0) || points === before) throw new Error(`wyceny_jgp_2025.json.gz: change ${code} from ${from} has no new points.`);
      if (keys.has(`${code}|${from}`)) throw new Error(`wyceny_jgp_2025.json.gz: duplicate change ${code} from ${from}.`);
      keys.add(`${code}|${from}`);
      if (!last.has(code) || last.get(code)[0] < from) last.set(code, [from, points]);
    }
    const catalog = new Map(valuations.rows.map((row) => [row[valuations.fields.indexOf("kod_jgp")], row[valuations.fields.indexOf("pkt_hospitalizacja")]]));
    const january = `${valuations.year}-01-01`;
    for (const [code, [from, points]] of last) {
      if (from >= "2017-10-01" && from <= january && catalog.has(code) && catalog.get(code) !== points) throw new Error(`wyceny_jgp_2025.json.gz: ${code} last change ${from} (${points}) differs from the catalog (${catalog.get(code)}).`);
    }
  }
  // Miesiące grup w katalogu: rosnące, rozłączne okresy; stawki sprzed zmiany wartości punktu dodatnie.
  const periods = valuations.changes.periods ?? {};
  for (const [code, spans] of Object.entries(periods)) {
    let last = "";
    for (const [from, to] of spans) {
      if (!/^\d{4}-\d{2}$/.test(from) || (to !== null && (!/^\d{4}-\d{2}$/.test(to) || to < from)) || from <= last) throw new Error(`wyceny_jgp_2025.json.gz: bad catalog period of ${code}: ${from}–${to}.`);
      last = to ?? "9999-99";
    }
  }
  const scale = valuations.changes.scale;
  if (!scale || scale.od !== "2017-10-01" || !Object.values(scale.przed).every((value) => value > 0)) throw new Error("wyceny_jgp_2025.json.gz: missing point scale step of X 2017.");
  console.log(`Valuations OK: ${codes.length} groups, ${changes.length} valuation changes since 2017, ${Object.keys(periods).length} groups with catalog periods, ${(size / 1024).toFixed(1)} KiB.`);
}

// Pary grup z przejściem pacjentów (scripts/build_jgp_shifts.py): grupy z kartą, różne, miesiąc, co najmniej 3 szpitale.
{
  const file = "build-data/jgp/shifts.json.gz";
  {
    const { data } = await readGzipJson(file);
    if (JSON.stringify(data.fields) !== JSON.stringify(["od", "wzrost", "spadek", "przeniesione", "szpitale", "warunki"])) throw new Error(`${file}: unexpected fields.`);
    const groups = new Set(JSON.parse(await readFile("build-data/jgp/index.json", "utf8")).groups);
    const seen = new Set();
    for (const [from, up, down, moved, hospitals, redefined] of data.rows) {
      if (!Array.isArray(redefined) || redefined.some((code) => code !== up && code !== down)) throw new Error(`${file}: ${from} ${up}/${down} has bad changed conditions ${JSON.stringify(redefined)}.`);
      if (!/^\d{4}-\d{2}-01$/.test(from)) throw new Error(`${file}: bad month ${from}.`);
      if (!groups.has(up) || !groups.has(down) || up === down) throw new Error(`${file}: bad pair ${up} / ${down}.`);
      if (!(moved > 0) || !(hospitals >= 3)) throw new Error(`${file}: ${from} ${up}/${down} has ${moved} hospitalizations in ${hospitals} hospitals.`);
      const key = `${from}|${up}|${down}`;
      if (seen.has(key)) throw new Error(`${file}: duplicate ${key}.`);
      seen.add(key);
    }
    console.log(`Group shifts OK: ${data.rows.length} pairs confirmed in hospitals, ${data.rows.filter((row) => row[5].length).length} with changed group conditions.`);
  }
}

// Sieć szpitali PSZ (scripts/build_psz.py): unikalne NIP-y, poziomy z listy.
{
  const { size, data: psz } = await readGzipJson("public/data/psz.json.gz");
  const nips = psz.rows.map(([nip]) => nip);
  if (psz.version !== 2 || nips.length < 400 || new Set(nips).size !== nips.length) throw new Error("psz.json.gz is not version 2, has too few rows or duplicate NIPs.");
  if (psz.rows.some(([nip, level]) => !/^\d{10}$/.test(nip) || !psz.levels[level])) throw new Error("psz.json.gz has an invalid NIP or level.");
  // Każdy podmiot ma poziom w co najmniej jednym województwie.
  const known = new Set(nips);
  if (psz.regional.length < nips.length || psz.regional.some(([key, level]) => !/^(0[1-9]|1[0-6])\|\d{10}$/.test(key) || !known.has(key.slice(3)) || !psz.levels[level])) throw new Error("psz.json.gz has an invalid regional level.");
  // Wykaz bez żadnego szpitala ogólnopolskiego w województwie to zwykle pominięty nagłówek tabeli NFZ (scripts/psz_poziomy_uzupelnienie.csv).
  const national = psz.levels.indexOf("ogólnopolski");
  const without = [...new Set(psz.regional.map(([key]) => key.slice(0, 2)))].filter((ow) => !psz.regional.some(([key, level]) => key.startsWith(ow) && level === national));
  if (without.length) throw new Error(`psz.json.gz: no nationwide hospital in NFZ branches ${without.join(", ")} (a table heading was probably missed).`);
  console.log(`PSZ OK: ${nips.length} providers (list ${psz.listDate}), ${(size / 1024).toFixed(1)} KiB.`);
}

// Raport finansów szpitali (scripts/build_finance_report.py): tylko szpitale sieci PSZ, pola i lata zgodne z nagłówkiem.
{
  const { data: psz } = await readGzipJson("public/data/psz.json.gz");
  const pszNips = new Set(psz.rows.map(([nip]) => nip));
  const { size, data } = await readGzipJson("public/data/finance/hospitals.json.gz");
  if (data.version !== 1 || !data.years.length || data.latest !== data.years.at(-1)) throw new Error("finance/hospitals.json.gz is not version 1 or has no report years.");
  if (data.hospitals.length < 0.9 * pszNips.size) throw new Error(`finance/hospitals.json.gz covers only ${data.hospitals.length} of ${pszNips.size} PSZ hospitals.`);
  // Miasto jak na pozostałych mapach: firma z placówkami w jednym mieście stoi w tym mieście (facilities/index.json).
  const { facilities } = JSON.parse(await readFile("public/data/hospitalizations/facilities/index.json", "utf8"));
  const citiesOf = new Map();
  for (const [, nip, , city] of facilities) citiesOf.set(nip, (citiesOf.get(nip) ?? new Set()).add(city));
  for (const [nip, name, city, level, , regions, years, estimated] of data.hospitals) {
    const cities = citiesOf.get(nip);
    if (cities?.size === 1 && !cities.has(city)) throw new Error(`finance/hospitals.json.gz: ${nip} is in ${city}, facilities/index.json has ${[...cities][0]}; run scripts/build_finance_report.py.`);
    if (!pszNips.has(nip) || !name || !data.levels[level]) throw new Error(`finance/hospitals.json.gz: ${nip} is not a PSZ hospital or has no name or level.`);
    if (regions.some((ow) => !/^\d{2}$/.test(ow))) throw new Error(`finance/hospitals.json.gz: ${nip} has an invalid OW code.`);
    if (Object.values(years).some((row) => row.length !== data.fields.length)) throw new Error(`finance/hospitals.json.gz: ${nip} has a row of the wrong length.`);
    if (estimated.some((year) => !years[year])) throw new Error(`finance/hospitals.json.gz: ${nip} marks a missing year as estimated.`);
  }
  const latest = data.hospitals.filter(([, , , , , , years]) => years[data.latest]).length;
  console.log(`Finance OK: ${data.hospitals.length} PSZ hospitals, ${latest} with ${data.latest}, ${(size / 1024).toFixed(1)} KiB.`);
}
