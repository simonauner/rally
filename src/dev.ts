/**
 * `?unlock` on the dev server (npm run dev): every car and championship is open and cars and parts are free, so a change can be
 * driven in any class without playing through the career. Nothing is saved to the career. False in builds and in Node tests.
 * Typed without Vite's `import.meta.env` or the DOM's `location`, since the sync server (a Worker) compiles this file too.
 */
const env = (import.meta as { env?: { DEV?: boolean } }).env;
const search = (globalThis as { location?: { search: string } }).location?.search;
export const devUnlock = env?.DEV === true && search !== undefined && new URLSearchParams(search).has('unlock');

/** Sponsor deals (career/deals.ts) are only offered on the dev server until they are finished; remove this then. */
export const sponsorDeals = env?.DEV === true;
