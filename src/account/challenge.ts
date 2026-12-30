const ids = ['midnight-cup', 'ljung-cup', 'nordvolt', 'sponsor', 'comeback', 'awd', 'rival', 'podium'] as const;
export type ChallengeId = typeof ids[number];

export type Terms =
  | { id: 'midnight-cup' | 'ljung-cup' | 'nordvolt' }
  | { id: 'sponsor'; event: string; sponsor: string }
  | { id: 'comeback' | 'awd'; event: string; car: string }
  | { id: 'rival'; event: string; rival: string; leg: number; target: number; tier: number }
  | { id: 'podium'; event: string };

/** A single frozen offer and a bounded rotation, oldest first. Only regular finishes advance the clock. */
export type Challenge = Terms & {
  issued: number;
  previous: ChallengeId[];
  state: 'offered' | 'opened' | 'accepted' | 'declined' | 'expired' | 'won';
};

export function isChallenge(value: unknown): value is Challenge {
  const v = value as Challenge;
  if (!v || typeof v !== 'object' || Array.isArray(v) || !ids.includes(v.id) ||
      !Number.isSafeInteger(v.issued) || v.issued < 0 ||
      !['offered', 'opened', 'accepted', 'declined', 'expired', 'won'].includes(v.state) ||
      !Array.isArray(v.previous) || v.previous.length >= ids.length || !v.previous.every(id => ids.includes(id)) ||
      new Set([...v.previous, v.id]).size !== v.previous.length + 1) return false;
  const count = Object.keys(v).length;
  if ('event' in v && (typeof v.event !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v.event))) return false;
  switch (v.id) {
    case 'podium': return count === 5 && 'event' in v;
    case 'sponsor': return count === 6 && 'event' in v && typeof v.sponsor === 'string' && /^[A-Za-z0-9 ]{1,40}$/.test(v.sponsor);
    case 'awd':
    case 'comeback': return count === 6 && 'event' in v && typeof v.car === 'string' && v.car.length > 0 && v.car.length <= 40 && !/[<>&]/.test(v.car);
    case 'rival': return count === 9 && 'event' in v && typeof v.rival === 'string' && /^r\d{2}$/.test(v.rival) &&
      Number.isInteger(v.leg) && v.leg >= 0 && v.leg < 100 && Number.isFinite(v.target) && v.target > 0 && v.target < 86400 &&
      [1, 2, 3, 4].includes(v.tier);
    default: return count === 4;
  }
}
