/** Versioned offer IDs pin the car, road, weather, tyres, reward and time limit. */
const tests = ['kaze-1', 'sora-1', 'brenner-1', 'hoshi-1'] as const;
export type TestId = typeof tests[number];
export interface Invitation {
  id: TestId;
  version: string;
  state: 'ineligible' | 'offered' | 'accepted' | 'declined' | 'finished';
  attempts: number;
  /** Later unlocks wait behind a test which has no deadline. */
  next?: ('sora-1' | 'brenner-1' | 'skip-brenner')[];
  last?: number;
  best?: number;
}

export function isInvitation(value: unknown): value is Invitation {
  const v = value as Invitation;
  return !!v && typeof v === 'object' && !Array.isArray(v) &&
    tests.includes(v.id) &&
    (v.next === undefined || (Array.isArray(v.next) && v.next.length > 0 && v.next.length <= 2 &&
      (v.state === 'offered' || v.state === 'accepted') &&
      v.next.every((id, i) => (id === 'sora-1' && i === 0 && v.id === 'kaze-1') ||
        ((id === 'brenner-1' || id === 'skip-brenner') && i === v.next!.length - 1 && (v.id === 'kaze-1' || v.id === 'sora-1'))))) &&
    typeof v.version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v.version) &&
    ['ineligible', 'offered', 'accepted', 'declined', 'finished'].includes(v.state) &&
    Number.isSafeInteger(v.attempts) && v.attempts >= 0 &&
    (v.state !== 'accepted' || v.attempts > 0) &&
    (v.state !== 'ineligible' || (v.id === 'brenner-1' && v.attempts === 0)) &&
    (v.state !== 'finished' || (v.id !== 'brenner-1' && v.last !== undefined)) &&
    (v.last === undefined || (Number.isFinite(v.last) && v.last > 0)) &&
    (v.best === undefined || (Number.isFinite(v.best) && v.best > 0));
}
