/**
 * Full screen and landscape while driving, on phones and tablets. A browser grants it only from a tap, and a page that
 * loads again has lost it: the menus' last tap before a stage asks for it, and where there was none (the next stage of a
 * championship, a link straight to a stage) the first tap on the loading screen does. iPhones have no full screen for
 * pages; there nothing happens.
 */

import { touchCapable } from './touch';

/** Whether there is a full screen to offer. */
export const canFullscreen = () => touchCapable() && typeof document.documentElement.requestFullscreen === 'function';

/** Full screen by the page's own doing, or because the game is installed (display in public/manifest.webmanifest). */
const isFull = () => !!document.fullscreenElement || matchMedia('(display-mode: fullscreen)').matches;

/** The sliders need the phone on its side (touch.ts); only a full screen page may hold it there. */
const lockLandscape = () => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');

async function enter() {
  try {
    if (!isFull()) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await lockLandscape();
  } catch {
    // Refused, or a device that can't be turned: the game works all the same.
  }
}

let waiting: AbortController | null = null;

/** Goes to full screen in landscape. True if it has to wait for a tap, which the next one on the page then is. */
export function enterFullscreen(): boolean {
  if (!canFullscreen()) return false;
  forgetFullscreen();
  if (isFull() || navigator.userActivation?.isActive !== false) {
    void enter();
    return false;
  }
  waiting = new AbortController();
  addEventListener('pointerup', () => void enter(), { once: true, capture: true, signal: waiting.signal });
  return true;
}

/** Stops waiting for a tap: once the car is moving, a lifted thumb must not change the size of the picture. */
export function forgetFullscreen() {
  waiting?.abort();
  waiting = null;
}

export function leaveFullscreen() {
  forgetFullscreen();
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}
