import { t } from './i18n';
import { uiZoom } from './menu';

/** Lucide's x (lucide-static 1.81.0, ISC). */
const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

/** How many show at once; the rest wait their turn. */
const MAX_SHOWN = 3;
/** How long a toast stays without the pointer over any of them. */
const SHOWN_MS = 8000;
/** Between one toast coming in and the next. */
const STAGGER_MS = 150;
/** A toast's way out (as in index.html), and then the others' glide into its place. */
const OUT_MS = 200;

const root = () => document.getElementById('toasts')!;
/** What puts each waiting toast on screen, oldest first. */
const waiting: (() => void)[] = [];
/** What takes each showing toast away, oldest first. */
const showing: (() => boolean)[] = [];
/** When the latest toast started coming in (performance.now). */
let lastIn = 0;
/** Each showing toast's countdown, by what takes it away; none runs while the pointer is over any toast. */
const timers = new Map<() => boolean, number>();
let hovered = false;

function countDown(dismiss: () => boolean) {
  if (!hovered) timers.set(dismiss, window.setTimeout(dismiss, SHOWN_MS));
}

// The column itself lets the pointer through, so these come only from its toasts.
root().addEventListener('pointerenter', () => {
  hovered = true;
  timers.forEach((timer) => clearTimeout(timer));
});
root().addEventListener('pointerleave', () => {
  hovered = false;
  showing.forEach(countDown);
});

/** Brings in waiting toasts while there is room; a toast on its way out still holds its place. */
function fill() {
  while (waiting.length && root().childElementCount < MAX_SHOWN) waiting.shift()!();
}

// Added when the module loads, so before any menu's listener: Esc takes the oldest toast away instead of backing out of a menu.
addEventListener(
  'keydown',
  (e) => {
    if (e.code !== 'Escape' || !(showing.length || waiting.length)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (!e.repeat) showing[0]?.();
  },
  true,
);

/**
 * Shows a notice (HTML) in the column from the top right corner, with a cross to close it and an optional button that also
 * closes it; with the column full it waits for a place. It comes in from the right, a moment after the one before it, and goes
 * away to the right by itself after a while, unless the pointer is over any toast; the others then move up and a waiting one
 * comes in. Returns what takes it away, on screen or waiting; that gives false if it was already gone.
 */
export function showToast(html: string, action?: { label: string; run: () => void }): () => boolean {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${html}</span><button class="close" aria-label="${t('Stäng', 'Close')}">${CLOSE_ICON}</button>${action ? `<button class="act">${action.label}</button>` : ''}`;
  const show = () => {
    const now = performance.now();
    lastIn = Math.max(now, lastIn + STAGGER_MS);
    el.style.animationDelay = `${lastIn - now}ms`;
    root().append(el);
    showing.push(dismiss);
    countDown(dismiss);
  };
  const dismiss = (): boolean => {
    const w = waiting.indexOf(show);
    if (w >= 0) waiting.splice(w, 1);
    const i = showing.indexOf(dismiss);
    if (i < 0) return w >= 0;
    showing.splice(i, 1);
    clearTimeout(timers.get(dismiss));
    timers.delete(dismiss);
    el.classList.add('out');
    setTimeout(() => {
      // The ones staying glide from where they were into the gap it leaves; only then do waiting toasts come in.
      const rest = [...root().querySelectorAll<HTMLElement>('.toast:not(.out)')];
      const from = rest.map((r) => r.getBoundingClientRect().top);
      el.remove();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        rest.forEach((r, k) => r.animate({ translate: [`0 ${(from[k]! - r.getBoundingClientRect().top) / uiZoom()}px`, '0 0'] }, { duration: OUT_MS, easing: 'ease-out' }));
      setTimeout(fill, OUT_MS);
    }, OUT_MS);
    return true;
  };
  el.querySelector('.close')!.addEventListener('click', dismiss);
  el.querySelector('.act')?.addEventListener('click', () => {
    dismiss();
    action!.run();
  });
  waiting.push(show);
  fill();
  return dismiss;
}
