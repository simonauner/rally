/** Versioned offer IDs pin the car, road, weather, tyres, reward and time limit. */
export type TestId = 'brenner-1' | 'hoshi-1';
export interface Invitation {
  id: TestId;
  version: string;
  state: 'ineligible' | 'offered' | 'accepted' | 'declined' | 'finished';
  attempts: number;
  last?: number;
  best?: number;
}

export function isInvitation(value: unknown): value is Invitation {
  const v = value as Invitation;
  return !!v && typeof v === 'object' && !Array.isArray(v) &&
    (v.id === 'brenner-1' || v.id === 'hoshi-1') &&
    typeof v.version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v.version) &&
    ['ineligible', 'offered', 'accepted', 'declined', 'finished'].includes(v.state) &&
    Number.isSafeInteger(v.attempts) && v.attempts >= 0 &&
    (v.state !== 'accepted' || v.attempts > 0) &&
    (v.state !== 'ineligible' || (v.id === 'brenner-1' && v.attempts === 0)) &&
    (v.state !== 'finished' || (v.id === 'hoshi-1' && v.last !== undefined)) &&
    (v.last === undefined || (Number.isFinite(v.last) && v.last > 0)) &&
    (v.best === undefined || (Number.isFinite(v.best) && v.best > 0));
}
