/** A separate record for each optional cup. No effect on championship trophies or unlocks. */
const CUP_IDS = ['ljung-cup', 'stock-cup', 'rwd-cup', 'turbo-cup', 'small-cup', 'vintage-cup', 'works-cup', 'midnight-cup'] as const;
export type CupId = typeof CUP_IDS[number];
export type CupResults = Partial<Record<CupId, { place: number; best: number; car: string }>>;

export function isCupResults(value: unknown): value is CupResults {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value as CupResults).every(([id, r]) =>
    CUP_IDS.includes(id as CupId) && !!r && typeof r === 'object' && Object.keys(r).length === 3 &&
    Number.isInteger(r.place) && r.place >= 1 && r.place <= 8 && Number.isFinite(r.best) && r.best > 0 &&
    typeof r.car === 'string' && r.car.length > 0 && r.car.length <= 40 && !r.car.includes('<'));
}
