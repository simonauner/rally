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

/** `?sponsorer` turns the sponsor deals on in this browser, also in a build, until `?sponsorer=av` turns them off again. */
function sponsorsChosen(): boolean {
  if (search === undefined) return false;
  const asked = new URLSearchParams(search).get('sponsorer');
  try {
    const { localStorage } = globalThis as unknown as { localStorage: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } };
    if (asked === 'av') localStorage.removeItem('rally.sponsors');
    else if (asked !== null) localStorage.setItem('rally.sponsors', '1');
    return localStorage.getItem('rally.sponsors') !== null;
  } catch {
    return asked !== null && asked !== 'av'; // storage is blocked: on for this page only
  }
}

/** Sponsor deals (career/deals.ts) are only offered on the dev server and to those who asked, until they are released; remove this then. */
export const sponsorDeals = env?.DEV === true || sponsorsChosen();

const PROFILE_KEY = 'devProfile';
const session = env?.DEV === true ? (globalThis as { sessionStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } }).sessionStorage : undefined;
/**
 * The ready-made career being played in this tab (src/devProfiles.ts), or null for the browser's own. It is saved
 * under its own keys (career/store.ts) and never synced (account/sync.ts).
 */
export const devProfile = session?.getItem(PROFILE_KEY) ?? null;
/** Switches to a profile, or with null back to the own career, from the next page load. */
export const setDevProfile = (id: string | null) => (id ? session?.setItem(PROFILE_KEY, id) : session?.removeItem(PROFILE_KEY));
