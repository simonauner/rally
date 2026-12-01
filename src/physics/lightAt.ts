import type { Light } from './stage';

/**
 * The light at a given time, from the sun's elevation above the horizon: dusk/dawn when the sun is
 * between 6° below and 6° above the horizon.
 * shortcut: the location is guessed (59° N, longitude from the time zone's standard time), replace with a real position if needed.
 * vite.config.ts also copies the function's source into index.html, so it must not use anything outside itself.
 */
export function lightAt(date: Date): Light {
  const rad = Math.PI / 180;
  const lat = 59 * rad;
  const jan = new Date(date.getFullYear(), 0, 1);
  const jul = new Date(date.getFullYear(), 6, 1);
  const lon = -Math.max(jan.getTimezoneOffset(), jul.getTimezoneOffset()) / 4;
  const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000;
  const decl = -23.44 * rad * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const solarHour = ((day % 1) * 24 + lon / 15 + 24) % 24;
  const hourAngle = 15 * rad * (solarHour - 12);
  const elevation = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle)) / rad;
  if (elevation > 6) return 'day';
  if (elevation < -6) return 'night';
  return solarHour < 12 ? 'dawn' : 'dusk';
}
