/**
 * `?unlock` on the dev server (npm run dev): every car and championship is open and cars and parts are free, so a change can be
 * driven in any class without playing through the career. Nothing is saved to the career. False in builds and in Node tests.
 * Typed without Vite's `import.meta.env` or the DOM's `location`, since the sync server (a Worker) compiles this file too.
 */
const env = (import.meta as { env?: { DEV?: boolean } }).env;
const search = (globalThis as { location?: { search: string } }).location?.search;
export const devUnlock = env?.DEV === true && search !== undefined && new URLSearchParams(search).has('unlock');

/** `?nyheter=2` on the dev server: the two latest news are unread, whatever has been read, and reading them is not saved. */
export const devNews = env?.DEV === true && search !== undefined ? Number(new URLSearchParams(search).get('nyheter')) || 0 : 0;

const PROFILE_KEY = 'devProfile';
const session = env?.DEV === true ? (globalThis as { sessionStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } }).sessionStorage : undefined;
/**
 * The ready-made career being played in this tab (src/devProfiles.ts), or null for the browser's own. It is saved
 * under its own keys (career/store.ts) and never synced (account/sync.ts).
 */
export const devProfile = session?.getItem(PROFILE_KEY) ?? null;
/** Switches to a profile, or with null back to the own career, from the next page load. */
export const setDevProfile = (id: string | null) => (id ? session?.setItem(PROFILE_KEY, id) : session?.removeItem(PROFILE_KEY));
