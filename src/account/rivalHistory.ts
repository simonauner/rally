/** A private career summary per opponent. IDs remain stable across driver name changes. */
export interface RivalMeeting {
  wins: number;
  losses: number;
  ties: number;
  event: string;
  tier: number;
  /** Last classified finish, player minus opponent, in seconds. */
  gap: number;
}

export type RivalHistory = Record<string, RivalMeeting>;

export function isRivalHistory(value: unknown): value is RivalHistory {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as RivalHistory);
  return entries.length <= 100 && entries.every(([id, m]) =>
    /^r\d{2}$/.test(id) && !!m && typeof m === 'object' && Object.keys(m).length === 6 &&
    [m.wins, m.losses, m.ties].every(n => Number.isInteger(n) && n >= 0 && n <= 1_000_000_000) &&
    typeof m.event === 'string' && /^[a-z0-9-]{1,40}$/.test(m.event) && [1, 2, 3, 4].includes(m.tier) &&
    Number.isFinite(m.gap) &&
    (m.gap < 0 ? m.wins : m.gap > 0 ? m.losses : m.ties) > 0,
  );
}
