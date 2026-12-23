export const channels = ['master', 'voice', 'effects', 'menu'] as const;
export type Channel = typeof channels[number];

const key = 'rally.volumes';
const defaults = () => Object.fromEntries(channels.map(c => [c, 100])) as Record<Channel, number>;
const levels = defaults();
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
  for (const c of channels) if (Number.isFinite(saved?.[c])) levels[c] = Math.max(0, Math.min(100, Math.round(saved[c])));
} catch { /* No storage or invalid settings. */ }

const listeners = new Set<() => void>();
export function onVolumeChange(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const volume = (channel: Channel) => levels[channel] / 100;

export function changeVolume(channel?: Channel, direction: -1 | 0 | 1 = 0) {
  if (channel) {
    const current = levels[channel];
    // Row clicks step down from the default, arrows stop at either end.
    levels[channel] = !direction && current === 0 ? 100 : Math.max(0, Math.min(100, current + 5 * (direction || -1)));
  } else Object.assign(levels, defaults());
  try { localStorage.setItem(key, JSON.stringify(levels)); } catch { /* Session only. */ }
  for (const fn of listeners) fn();
}
