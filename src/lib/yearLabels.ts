/** Najmniejszy odstęp między podpisami lat (px): przy węższym kroku podpis co 2. (3.…) rok, zawsze ostatni i wybrany. */
const YEAR_LABEL_GAP = 36;
/** Czy pokazać podpis roku `y` przy kroku `step` px. */
export const showYearLabel = (y: number, count: number, selected: number, step: number) => {
  const every = Math.max(1, Math.ceil(YEAR_LABEL_GAP / step));
  if (every === 1 || y === selected) return true;
  return (count - 1 - y) % every === 0 && (selected < 0 || Math.abs(y - selected) >= every);
};
