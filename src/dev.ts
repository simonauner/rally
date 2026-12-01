/**
 * `?unlock` on the dev server (npm run dev): every car and championship is open and cars are free, so a change can be
 * driven in any class without playing through the career. Nothing is saved to the career. False in builds and in Node tests.
 */
export const devUnlock = import.meta.env?.DEV === true && typeof location !== 'undefined' && new URLSearchParams(location.search).has('unlock');
