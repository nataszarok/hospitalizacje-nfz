/**
 * Rachunki „gór” rozkładu (`FinanceRidge`): kwantyle, wygładzony histogram, zakres osi, podziałka i gładka ścieżka SVG.
 * Bez Reacta: używa ich karta szpitala (zakładka „Finanse”) i raport `/finanse`.
 */

/** Kwantyl posortowanej rosnąco listy (interpolacja liniowa); pusta lista = 0. */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * q, lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
}

/**
 * Wygładzony histogram: liczba wartości w `bins` równych przedziałach [lo, hi], rozlana jądrem Gaussa (`sigma` w przedziałach).
 * Wartości poza zakresem idą do skrajnych przedziałów. Suma wyniku ≈ liczba wartości (jądro jest znormalizowane;
 * przy brzegu część masy wypada poza zakres).
 */
export function ridgeDensity(values: number[], lo: number, hi: number, bins = 48, sigma = 1.4): number[] {
  const counts = Array.from({ length: bins }, () => 0);
  const span = hi - lo || 1;
  for (const v of values) counts[Math.min(bins - 1, Math.max(0, Math.floor(((v - lo) / span) * bins)))] += 1;
  if (sigma <= 0) return counts;
  const reach = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: reach * 2 + 1 }, (_, j) => Math.exp(-((j - reach) ** 2) / (2 * sigma * sigma)));
  const norm = kernel.reduce((a, k) => a + k, 0);
  return counts.map((_, i) => kernel.reduce((a, k, j) => a + k * (counts[i + j - reach] ?? 0), 0) / norm);
}

/**
 * Szerokość wygładzenia w przedziałach histogramu: reguła Silvermana (0,9 · min(odchylenie, rozstęp kwartylny / 1,34) · n^−0,2),
 * nie mniej niż `min`. Mała grupa dostaje szersze jądro, więc jej góra nie jest „poszarpana”.
 */
export function ridgeSigma(sorted: number[], lo: number, hi: number, bins = 48, min = 1.4): number {
  const n = sorted.length;
  if (n < 2) return min;
  const mean = sorted.reduce((a, v) => a + v, 0) / n;
  const sd = Math.sqrt(sorted.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1));
  const iqr = (quantile(sorted, 0.75) - quantile(sorted, 0.25)) / 1.34;
  const spread = Math.min(sd, iqr || sd);
  const bandwidth = 0.9 * spread * n ** -0.2;
  return Math.max(min, (bandwidth / ((hi - lo) || 1)) * bins);
}

/**
 * Zakres osi: od najmniejszej do największej wartości (bez przycinania do percentyli: każdy obiekt stoi przy swojej
 * wartości, nie na końcu osi), poszerzony tak, żeby objął wartości `keep` (ten szpital, mediana), z marginesem 4%
 * rozpiętości po obu stronach.
 */
export function ridgeDomain(sorted: number[], keep: (number | null)[] = []): [number, number] {
  const ends = [...(sorted.length ? [sorted[0], sorted.at(-1)!] : []), ...keep.filter((v): v is number => v !== null && Number.isFinite(v))];
  if (!ends.length) return [0, 1];
  const min = Math.min(...ends), max = Math.max(...ends);
  const span = max - min || Math.abs(max) || 1;
  return [min - span * 0.04, max + span * 0.04];
}

/** Okrągłe wartości podziałki w zakresie [lo, hi] (krok 1, 2 albo 5 × 10^n), około `count` kresek. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  const raw = (hi - lo) / count || 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((v) => v >= raw)!;
  const out: number[] = [];
  for (let k = Math.ceil(lo / step); k * step <= hi + 1e-12; k += 1) out.push(Number((k * step).toPrecision(12)));
  return out;
}

/**
 * Podziałka skali logarytmicznej (np. płynność): od 0,1, dalej potęgi dwójki do 8. 0,1 zamiast 0,125: podpis płynności
 * ma 2 miejsca po przecinku i „0,13” byłoby niedokładne.
 */
export const LOG_TICKS = [0.1, 0.25, 0.5, 1, 2, 4, 8];

/** Stałe przesunięcie kropki w pasku pod górą (0–1) z klucza obiektu: ta sama kropka stoi w tym samym miejscu po każdym rysowaniu. */
export function jitter(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 999;
}

/**
 * Gładka ścieżka pola pod krzywą przez punkty `[x, y]` (krzywa Catmulla-Roma jako krzywe Béziera),
 * zamknięta do podstawy `base`. Punkty kontrolne nie schodzą poniżej podstawy, więc krzywa nie przecina osi.
 */
export function smoothArea(points: [number, number][], base: number): string {
  if (!points.length) return "";
  const f = (n: number) => n.toFixed(1);
  const [x0] = points[0], [xn] = points[points.length - 1];
  let d = `M${f(x0)},${f(base)} L${f(points[0][0])},${f(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, Math.min(base, p1[1] + (p2[1] - p0[1]) / 6)];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, Math.min(base, p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return `${d} L${f(xn)},${f(base)} Z`;
}
