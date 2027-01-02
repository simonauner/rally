import { onVolumeChange, volume as level } from './volume';
import applauseUrl from './assets/applause.mp3';
import cheerUrl from './assets/cheer.mp3';
import coinsUrl from './assets/coins.mp3';
import { t } from './i18n';
import { settings } from './settings';
import { menuKeys, onDeviceChanged } from './gamepad';
import { isShortcut, kbdHtml } from './keybinds';
import { mapWeather } from './mapWeather';

interface MenuItem<T> {
  /** A row above this choice that looks like one but can't be picked (HTML), e.g. a step in the car ladder. */
  heading?: string;
  /** Render the label as a garage photo card for this car. */
  garageCar?: string;
  /** Keep this option in a horizontal selector above a column of settings. */
  selector?: boolean;
  /** Keep Start visible while scrolling the stage settings. */
  setupStart?: boolean;
  label: string;
  /** Small text on the right, e.g. best time. */
  detail?: string;
  /** Small line below the text, e.g. what a part does. */
  note?: string;
  /** Image (URL) on the left of the button, e.g. a view from the championship's stages. */
  image?: string;
  /** A small label in the top left corner of the image, e.g. Ny on a championship just unlocked. */
  badge?: string;
  value: T;
  /**
   * True if the choice isn't allowed, e.g. too little money: then it goes duh-duh instead of a click. Read on click.
   * A text instead keeps the menu open: the row shakes and shows the text until the highlight moves.
   */
  denied?: () => boolean | string;
  /**
   * Locked: grey text with a padlock. Without denied the row shakes its head with duh-duh and the menu stays with
   * the highlight on the row; with denied that applies, and the value is returned as usual.
   */
  locked?: boolean;
  /** The question when the row flips for confirmation, e.g. on purchase. Read on click; yes gives the value, no flips back. */
  confirm?: () => string;
  /** What the two answers to `confirm` say instead of Ja and Nej, e.g. what is bought and Avbryt. The first is highlighted. */
  answers?: [string, string];
  /** The option in use (the fitted tyre, the paint on the car): a check mark of its own, apart from the highlight that follows the keys and the mouse. */
  chosen?: boolean;
  /**
   * The row flips like a confirmation, but to two alternatives (HTML) under its own label. `current` is highlighted
   * and flips back; the other gives the value.
   */
  alternatives?: { labels: [string, string]; current: 0 | 1 };
  /** A tool beside the menu's real choices, e.g. Settings in the main menu: a lower, quieter row, set apart from the ones before it. */
  minor?: boolean;
  /** Stands in the news panel (MenuOptions.news) instead of among the others; after them all, skipped by the keys while it is hidden. */
  news?: boolean;
  /** Not shown from the start: another choice's `act` brings its button out. */
  hidden?: boolean;
  /** Does this in place of closing the menu; `select` moves the highlight. */
  act?: (select: (value: T) => void) => void;
  /** In a hero menu with a way back beside its heading: this choice goes there too, to the right of it. */
  up?: boolean;
  /** In a hero menu, the heading over the note instead of the label (none if empty), e.g. a setting's tab that shows the page's subject. */
  title?: string;
  /** In a hero menu, a thin bar under the detail filled this far (0–1), e.g. how near a locked class is to opening. */
  progress?: number;
  /**
   * A row that steps through values (a setting): ← and →, or a click on an element with `data-step` (-1 or 1) in its
   * detail (stepValue, onOff), call this with the direction and then choose the row as usual. On a page with a `stepper`
   * ← and → are the row's only while it is highlighted and shows its ‹ and ›.
   */
  step?: (d: -1 | 1) => void;
}

/** Lucide's lock (lucide-static 1.81.0, ISC). */
export const LOCK_ICON =
  '<svg class="lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

/** Draws a menu: showMenu, or a page that puts it on its own (showStagePage). */
export type ShowMenu = <T>(opts: MenuOptions<T>) => Promise<T>;

export interface MenuOptions<T> {
  title: string;
  /** The pages above this one, from the top, small over the heading on a large screen. For pages at least two steps in; the garage's have `crumbs`. */
  path?: string[];
  subtitle?: string;
  /** Free text below the heading (HTML), e.g. the controls list. */
  body?: string;
  /** Non-interactive HTML above the choices, in the same scrolling column. */
  itemsIntro?: string;
  items: MenuItem<T>[];
  /** The value Esc gives; without it Esc does nothing. */
  cancel?: T;
  /** Cover the game fully (main menu) instead of showing it dimmed behind (pause). */
  solid?: boolean;
  /** The panel at the right edge without dimming the game, e.g. the finish screen where the car is visible. */
  side?: boolean;
  /** One more panel, to the right of the usual one (HTML), e.g. the car you compare with; several in a row if a list. */
  aside?: string | string[];
  /** The choices in the aside panel instead of the usual one, e.g. when they belong to it. */
  itemsInAside?: boolean;
  /** Keep the way back among the choices at the bottom instead of beside the heading, e.g. next to a buy button. */
  backWithItems?: boolean;
  /** The choices below both panels instead of in one of them (side menus only), e.g. one way out of two panels of results. */
  itemsBelow?: boolean;
  /** A heading above both panels (HTML, side menus only), so the panels' own headings line up, e.g. the weekly challenge's name over its stage and rules. */
  heading?: string;
  /** Small text under the choices, e.g. the version. */
  footer?: string;
  /** The main menu's news in the bottom right corner (HTML), with the choices marked `news` under it. */
  news?: string;
  /**
   * The choices as slim tabs along the bottom over a picture of the highlighted one (its `image`) on the whole screen,
   * with its label (as a heading) and note under the text and its detail in the bottom right, as a film's title card, e.g. the
   * rally picker. Tabs scroll sideways in rows, with the headings
   * (MenuItem.heading) as small labels among them. With `side`.
   */
  hero?: boolean;
  /** A hero page about a car in the garage: the choices stand in a column on the right, where the car's details were, and the car stays where the picker put it. */
  carView?: boolean;
  /** With `carView`: the car keeps the picker's orbiting camera although the page has a `body` (a receipt), instead of switching to the fixed class-picture one. */
  orbit?: boolean;
  /** The same page drawn again (a setting cycled): nothing slides in once more. */
  still?: boolean;
  /** Over the game: `paused`, which darkens the edges of the picture and stops the weather on a map, or `running` on behind it (a party). */
  over?: 'paused' | 'running';
  /** A hero menu's picture for a page whose choices have none, e.g. the achievements with only Tillbaka. */
  heroImage?: string;
  /** Event list (true) or setup for a championship (entry) or single stage (stage). */
  calendar?: true | 'list' | 'entry' | 'stage';
  /** What ← → do on a hero page instead of browsing its tabs (then ↑ ↓ browse), e.g. change the stage shown; on a row showing ‹ and › they change its value instead (MenuItem.step). */
  stepper?: { label: string; step: (d: 1 | -1) => void };
  /** Pages side by side under the heading, one of them this one: ← and →, or a click, give the value of another. For pages whose choices stand in a column (`carView`). */
  tabs?: { label: string; value: T; on: boolean }[];
  /** What C (X on a gamepad) switches between, e.g. the car now and with the choice; `label` is what the next press does. */
  compare?: { label: () => string; toggle: () => void };
  /** The choices that led here, to the left of the column, for pages whose choices stand in one (`carView`): going in, the chosen row moves there; going back, it moves home. → then goes in as Enter does and ← back as Esc. `[]` on the first page. */
  crumbs?: string[];
  /** One of the crumbs is clicked, just before the menu closes with `cancel`: how many pages up it is beyond the usual one. */
  onCrumb?: (further: number) => void;
  /** Called when a row flipped for confirmation is answered with its second answer or Esc, and so flips back. */
  onUnflip?: () => void;
  /** Kept by the caller between two showings of a page whose choices scroll: where they were scrolled to. */
  scroll?: { top: number };
  /** A heading of its own between the text and the choices (HTML), e.g. the rally picker. */
  subheading?: string;
  /** A text field below the text, with `value` filled in; onDone gets what was typed when the menu closes. */
  input?: { placeholder: string; value?: string; onDone: (value: string) => void };
  /** The choice highlighted when the menu opens; otherwise the first. */
  initial?: T;
  /** Called when the highlight moves, also for the first choice. */
  onSelect?: (value: T) => void;
  /** Closes the menu with this value when it resolves, e.g. when a party room starts without the player choosing. */
  until?: Promise<T>;
}

/** Lucide's check (lucide-static 1.81.0, ISC), before the label of the option in use. */
const CHECK_ICON =
  '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

/** The way back every menu ends with: pair it with `cancel: value` so Esc gives the same answer. */
export const backItem = <V>(value: V): { label: string; value: V } => ({ label: t('← Tillbaka', '← Back'), value });

const root = () => document.getElementById('menu')!;

/** A ‹ or › to click beside what ← and → step (a car, a stage), named for a screen reader; the page's own click handler reads `attr`. */
export const stepArrow = (attr: string, d: -1 | 1) => `<span ${attr}="${d}" role="button" aria-label="${d < 0 ? t('Föregående', 'Previous') : t('Nästa', 'Next')}">${d < 0 ? '‹' : '›'}</span>`;

/**
 * A row's value (its `detail`) between a ‹ and a › to click, which with MenuItem.step go one value back or on: how every
 * row that holds a value shows it, apart from on and off (onOff).
 */
export const stepValue = (label: string) => `<span class="cyc"><i data-step="-1" aria-hidden="true">‹</i>${label}<i data-step="1" aria-hidden="true">›</i></span>`;

/**
 * On and off as a row's value: two segments, off on the left as ← sets it. A screen reader reads the segment that is
 * on only. `mute` dims a setting that does nothing while another is off.
 */
export const onOff = (on: boolean, mute = false) =>
  `<span class="seg${mute ? ' mute' : ''}"><b data-step="-1"${on ? ' aria-hidden="true"' : ' class="on"'}>${t('av', 'off')}</b><b data-step="1"${on ? ' class="on"' : ' aria-hidden="true"'}>${t('på', 'on')}</b></span>`;

/**
 * A stage card's map beside its text (index.html, wide screens) ends above the screen's bottom edge with its source under it,
 * wherever the card starts: lower when the choices stack above it. On a narrow screen the map is under the text and the menu scrolls.
 * A map from the air gets its weather, whose clouds go by its size.
 */
export function fitMaps(el: HTMLElement) {
  if (matchMedia('(min-width: 900px) and (min-aspect-ratio: 4/3)').matches) fitBeside(el);
  mapWeather(el);
}

/** Centre the aerial as far as the space between the stage facts, choices and key hints allows.
 * Move the SVG itself so the road, weather and flight all use the same camera. */
function fitRallyMap(map: SVGSVGElement, body: HTMLElement) {
  const land = map.querySelector<SVGImageElement>('.land');
  if (!land) return;
  const zoom = uiZoom();
  const screen = innerWidth / zoom;
  const height = innerHeight / zoom;
  const top = body.getBoundingClientRect().bottom / zoom + 8;
  const keys = body.parentElement?.querySelector('.keyhint');
  const bottom = keys?.clientHeight ? keys.getBoundingClientRect().top / zoom - 8 : height - 54;
  const room = Math.max(100, bottom - top);
  const view = map.viewBox.baseVal;
  // Pause keeps the car visible on the right half. Fit the entire route inside the clipped map.
  const over = !!map.closest('.carview.over');
  const scale = Math.min(screen * (over ? 0.44 : 0.5) / view.width, room / view.height);
  const width = view.width * scale;
  const box = land.getBBox();
  const centre = screen / 2 + (view.x + view.width / 2 - box.x - box.width / 2) * scale;
  const left = over ? (screen / 2 - width) / 2 : Math.max(screen * 0.05, Math.min(centre - width / 2, screen * 0.56 - width));
  map.style.setProperty('--route-left', `${left}px`);
  map.style.setProperty('--route-width', `${width}px`);
  map.style.setProperty('--route-top', `${top}px`);
  map.style.setProperty('--route-height', `${room}px`);
}

function fitBeside(el: HTMLElement) {
  for (const map of el.querySelectorAll<SVGSVGElement>('.body > .stagemap > .map:not(.leaving)')) {
    map.style.maxHeight = '';
    const body = map.closest<HTMLElement>('.body')!;
    if (body.parentElement?.querySelector('h1 .rally-name')) fitRallyMap(map, body);
    // Behind the whole page or half of it, not in the card.
    if (['fixed', 'absolute'].includes(getComputedStyle(map).position)) continue;
    const credit = map.nextElementSibling as HTMLElement | null;
    // On a real map the source stands in the choices' column, and the map fills the card, which the page has cut to the screen: less its 14 px padding.
    if (credit && getComputedStyle(credit).position === 'fixed') {
      map.style.maxHeight = `${Math.max(200, body.clientHeight - 28)}px`;
      continue;
    }
    // Below the map: the source with its 8 px margin, the card's 12 px padding and the menu's 16 px.
    const room = (innerHeight - map.getBoundingClientRect().top) / uiZoom() - el.scrollTop - (credit ? credit.offsetHeight + 8 : 0) - 28;
    const cap = parseFloat(getComputedStyle(map).maxHeight) || Infinity;
    map.style.maxHeight = `${Math.max(200, Math.min(cap, room))}px`;
  }
}

/** The menu is zoomed (--ui-zoom): rects and the window are in screen pixels, but lengths set on its elements, scrollTop and offsetHeight in the menu's own. */
export const uiZoom = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;

/** Takes panels out of the menu's layout, fixed where they are on screen, so they can slide out over the next menu. */
function pin(el: HTMLElement, r: DOMRect) {
  const zoom = uiZoom();
  Object.assign(el.style, { position: 'fixed', left: `${r.left / zoom}px`, top: `${r.top / zoom}px`, width: `${r.width / zoom}px`, margin: '0' });
}

/**
 * The panels of a side menu that just closed, pinned where they were, and which way the player went:
 * if the next side menu opens right after, the old panels slide out and the new ones slide in.
 */
let leaving: { panels: HTMLElement; back: boolean; at: number; title: string; hero?: boolean; carView?: boolean; trail?: Trail } | null = null;

/** A page's crumbs, and where they and the chosen row were on screen, by their text. */
interface Trail {
  crumbs: string[];
  places: Map<string, { rect: DOMRect; width: string; background: string }>;
}
const rowText = (row: Element) => row.querySelector('span')?.textContent?.trim() ?? '';
const placeOf = (row: HTMLElement) => ({ rect: row.getBoundingClientRect(), width: getComputedStyle(row).width, background: getComputedStyle(row).backgroundColor });

/**
 * Between two pages with crumbs: the chosen row goes out to the crumbs, or the last crumb back to its row, while the rest
 * fades. Never at a slant: out to the side and then up, and home the same way, down and then in.
 */
function unfold(el: HTMLElement, panels: HTMLElement, old: HTMLElement, { crumbs, places }: Trail, now: string[], rows: HTMLElement[]) {
  const zoom = uiZoom();
  type At = ReturnType<typeof placeOf>;
  const back = crumbs.length > now.length;
  const shown = [...panels.querySelectorAll<HTMLElement>('.crumbs > button')];
  // The way home is taken by the old page's crumb: the row itself is cut off by its list's edge.
  const leaver = back ? old.querySelectorAll<HTMLElement>('.crumbs > button')[now.length] : undefined;
  const row = leaver && rows.find((r) => rowText(r) === rowText(leaver));
  const start = leaver ? placeOf(leaver) : places.get(now.at(-1)!);
  const end = leaver ? row && placeOf(row) : shown.length ? placeOf(shown.at(-1)!) : undefined;
  const dx = start && end ? Math.abs(end.rect.left - start.rect.left) : 1;
  const dy = start && end ? Math.abs(end.rect.top - start.rect.top) : 0;
  // How much of the time goes sideways: all of it from the first row, which is level with the crumbs.
  const side = dy < 2 ? 1 : Math.min(0.65, Math.max(0.35, dx / (dx + dy)));
  const duration = side === 1 ? 280 : 420;
  const move = (b: HTMLElement, from: At, to: At, base: At, fill?: FillMode) => {
    const [x, y] = back ? [from, to] : [to, from];
    const at = (h: At, v: At) => ({ translate: `${(h.rect.left - base.rect.left) / zoom}px ${(v.rect.top - base.rect.top) / zoom}px`, width: h.width, background: h.background, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' });
    b.animate([at(from, from), { ...at(x, y), offset: back ? 1 - side : side }, at(to, to)], { duration, fill });
  };
  panels.classList.add('unfold');
  for (const crumb of shown) {
    const from = places.get(rowText(crumb));
    const to = placeOf(crumb);
    if (from) move(crumb, from, to, to);
  }
  old.classList.add('gone');
  el.append(old);
  if (leaver && row) {
    leaver.classList.add('going');
    const from = placeOf(leaver);
    move(leaver, from, placeOf(row), from, 'forwards');
    row.animate({ opacity: [0, 0] }, duration);
  }
  setTimeout(() => old.remove(), duration);
}

let blipCtx: AudioContext | null = null;
let menuOutput: GainNode;
let clickNoise: AudioBuffer | null = null;
const menuAudio = () => {
  if (!settings.sound || !settings.menuSound) return null;
  // Created on the first click, which is a user gesture, so the browser allows the sound.
  if (!blipCtx) {
    const ctx = blipCtx = new AudioContext();
    menuOutput = ctx.createGain();
    menuOutput.gain.value = level('master') * level('menu');
    menuOutput.connect(ctx.destination);
    onVolumeChange(() => menuOutput.gain.setTargetAtTime(level('master') * level('menu'), ctx.currentTime, 0.015));
  }
  return blipCtx;
};

/** Light click: a short noise burst, brighter for selection. */
function click(freq: number, delay = 0) {
  const ctx = menuAudio();
  if (!ctx) return;
  if (!clickNoise) {
    clickNoise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.02), ctx.sampleRate);
    const d = clickNoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = clickNoise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 1.5;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.015);
  src.connect(bp).connect(g).connect(menuOutput);
  src.start(t);
}

/** The click of moving between choices, also for browsing sideways outside the menu's own rows (cars, stages). */
export const moveClick = () => click(3000);

/** Falling tone, for when a choice isn't allowed. */
function blip(freq: number, length: number, delay = 0) {
  const ctx = menuAudio();
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.7, t + length);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.08, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(g).connect(menuOutput);
  osc.start(t);
  osc.stop(t + length);
}

/** Plays a clip through Web Audio, so volume can go above 1; `length` s cuts it there after a 2 s fade. */
function playClip(url: string, volume: number, length?: number) {
  const ctx = menuAudio();
  if (!ctx) return;
  // Silent instead of an error if the clip can't be fetched or decoded.
  void fetch(url)
    .then((r) => r.arrayBuffer())
    .then((b) => ctx.decodeAudioData(b))
    .then((buffer) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = volume;
      if (length) {
        g.gain.setValueAtTime(volume, ctx.currentTime + length - 2);
        g.gain.linearRampToValueAtTime(0, ctx.currentTime + length);
        src.stop(ctx.currentTime + length);
      }
      src.connect(g).connect(menuOutput);
      src.start();
    })
    .catch(() => {});
}

/** Applause when a championship is finished, with the stage crowd's cheering mixed in under it for as long. */
export const applause = () => {
  playClip(applauseUrl, 2.4);
  // The cheer clip is 10 dB louder than the applause (-22 vs -32 LUFS); at 1.5 it sits ~6 dB over it, since the applause masks anything level with it.
  playClip(cheerUrl, 1.5, 8);
};

/** Coins dropping into a purse when you pay for something. */
export const coins = () => playClip(coinsUrl, 0.6);

/** Changes the picture behind the hero menu on screen to `image`, e.g. as its page steps to another stage. */
export function setHeroImage(image: string | undefined) {
  if (image) root().querySelector<HTMLElement>('.hero-pics > i.on')?.style.setProperty('--img', `url('${image}')`);
}

/** Slide the same rally across the calendar. Only the list and the controls fade, never the title. */
function shiftCalendar(previous: HTMLElement, incoming: HTMLElement) {
  const current = incoming.querySelector<HTMLElement>('.calendar')!;
  const entering = current.classList.contains('entering');
  if (entering === previous.classList.contains('entering') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = previous.querySelector<HTMLElement>('.rally-preview');
  const to = current.querySelector<HTMLElement>('.rally-preview');
  if (!from || !to || from.dataset.event !== to.dataset.event) return;

  const old = previous.parentElement!;
  old.inert = true;
  old.classList.add('calendar-out');
  incoming.after(old);
  // Reattaching the outgoing list resets its scroll position.
  const list = previous.querySelector<HTMLElement>('.menu-list');
  if (list) list.scrollTop = Number(old.dataset.listTop ?? 0);
  const a = from.querySelector('h2')!.getBoundingClientRect();
  const b = to.querySelector('h2')!.getBoundingClientRect();
  const zoom = uiZoom();
  const direction = entering ? -1 : 1;
  const easing = 'cubic-bezier(.22,.74,.24,1)';
  const moving = entering ? to : current.querySelector<HTMLElement>('.hero-info')!;
  moving.animate({ translate: [`${(a.left - b.left) / zoom}px ${(a.top - b.top) / zoom}px`, '0 0'] }, { duration: 380, easing });
  const fade = old.animate({ opacity: [1, 0], translate: ['0 0', `${direction * 20}% 0`] }, { duration: 190, easing });
  fade.onfinish = () => old.remove();
  for (const part of current.querySelectorAll(':scope > .items, :scope > .shelf-row, .rally-actions')) {
    part.animate({ opacity: [0, 1], translate: [`${-direction * 18}% 0`, '0 0'] }, { duration: 240, delay: 150, easing, fill: 'backwards' });
  }
}

/**
 * Shows a menu and waits for a choice. Controlled with arrow keys/W/S and Enter, or the mouse.
 * The menu captures key presses so the game doesn't see them; key releases pass through,
 * otherwise a key held down when the menu opened could get stuck in the game.
 */
export function showMenu<T>(opts: MenuOptions<T>): Promise<T> {
  const el = root();
  // The start screen from index.html leaves like a side menu going forward, except that its heading becomes this menu's.
  const boot = el.querySelector('#boot')?.parentElement;
  const bootHeading = boot?.querySelector('h1')!.getBoundingClientRect();
  if (boot) {
    pin(boot, boot.getBoundingClientRect());
    boot.classList.add('from-boot');
    leaving = { panels: boot, back: false, at: performance.now(), title: '' };
  }
  el.className = [opts.solid ? 'solid' : opts.side && 'side', opts.aside && !opts.side && 'pair', opts.hero && 'hero', opts.carView && 'carview', opts.orbit && 'orbit', opts.crumbs && 'crumbed', opts.still && 'still', opts.over && 'over', opts.over === 'paused' && 'paused'].filter(Boolean).join(' ');
  // In a list of pictures, long enough to scroll, the way back sits beside the heading instead of at the end (see .title-row in index.html).
  const last = opts.items.length - 1;
  const backUp = (opts.hero || opts.items.some((it) => it.image)) && !opts.itemsInAside && !opts.itemsBelow && !opts.backWithItems && opts.cancel !== undefined && opts.items[last]?.value === opts.cancel;
  const row = (it: MenuItem<T>, i: number, headed = true) => {
    // A hero menu's tabs show the label (and badge) only: the rest is beside the picture.
    const tab = opts.hero && !(backUp && i === last);
    const cls = [it.setupStart && 'setup-start', it.selector && 'selector', tab ? 'tab' : it.image && 'pic', it.locked && 'locked', it.chosen && 'chosen', it.minor && 'minor'].filter(Boolean).join(' ');
    if (it.garageCar) return `<button data-i="${i}" class="fleet-card${it.chosen ? ' chosen' : ''}" data-garage-car="${it.garageCar}" aria-pressed="${!!it.chosen}">${it.label}</button>`;
    // A tab without a picture is an action on the page, whose detail (e.g. the weather picked) it shows itself.
    if (tab) return `${it.heading && headed ? `<h3 class="shelf">${it.heading}</h3>` : ''}<button data-i="${i}" class="${cls}"><span>${it.label}${it.locked ? LOCK_ICON : ''}</span>${!it.image && it.detail ? `<small>${it.detail}</small>` : ''}${it.badge ? `<b class="badge">${it.badge}</b>` : ''}${opts.carView && it.note ? `<em class="inline-note">${it.note}</em>` : ''}</button>`;
    return `${it.heading ? `<h3 class="step">${it.heading}</h3>` : ''}<button data-i="${i}"${it.hidden ? ' hidden' : ''}${cls ? ` class="${cls}"` : ''}${it.chosen ? ' aria-current="true"' : ''}${it.image ? ` style="--img: url('${it.image}')"` : ''}>${it.image ? `<i class="thumb">${it.badge ? `<b class="badge">${it.badge}</b>` : ''}</i>` : ''}<span>${it.chosen ? CHECK_ICON : ''}${it.label}${it.locked ? LOCK_ICON : ''}${it.note ? `<span class="note">${it.note}</span>` : ''}</span>${it.detail ? `<small>${it.detail}</small>` : ''}</button>`;
  };
  // A hero menu with headings puts each heading's tabs on a row of its own.
  const shelves = opts.hero && opts.items.some((it) => it.heading);
  // Each row's heading stands still beside its tabs, which scroll on their own.
  const shelfHead = (it: MenuItem<T>) => `<div class="shelf-row">${it.heading ? `<h3 class="shelf">${it.heading}</h3>` : ''}<div class="tabs">`;
  // Beside the way back, up by the heading, go the choices marked `up`.
  const inRow = (it: MenuItem<T>, i: number) => !it.news && !(backUp && (i === last || it.up));
  const firstRow = opts.items.findIndex(inRow);
  const items = `<div class="items">${opts.itemsIntro ?? ''}${shelves ? shelfHead(opts.items[firstRow]!) : ''}${opts.items
    .map((it, i) => (!inRow(it, i) ? '' : (shelves && i !== firstRow && it.heading ? `</div></div>${shelfHead(it)}` : '') + row(it, i, !shelves)))
    .join('')}${shelves ? '</div></div>' : ''}</div><div class="keyhint"></div>${opts.footer ? `<div class="footer">${opts.footer}</div>` : ''}`;
  const asides = [opts.aside ?? []].flat().map((a, i, all) => `<div class="panel aside">${a}${opts.itemsInAside && i === all.length - 1 ? items : ''}</div>`).join('');
  const body = opts.body ? `<div class="body">${opts.body}</div>` : '';
  const panels = `${opts.heading ? `<div class="heading">${opts.heading}</div>` : ''}
    <div class="panel">
      ${opts.path ? `<div class="path">${opts.path.join(' / ')}</div>` : ''}
      ${backUp ? `<div class="title-row"><h1>${opts.title}</h1>${row(opts.items[last]!, last)}${opts.items.map((it, i) => (it.up && i !== last ? row(it, i) : '')).join('')}</div>` : `<h1>${opts.title}</h1>`}
      ${opts.subtitle ? `<div class="subtitle">${opts.subtitle}</div>` : ''}
      ${opts.tabs ? `<div class="page-tabs" role="tablist">${opts.tabs.map((x, i) => `<span role="tab" data-tab="${i}" aria-selected="${x.on}"><b>${x.label}</b></span>`).join('')}</div>` : ''}
      ${opts.hero && opts.aside && !opts.carView ? `<div class="hero-row">${body}${asides}</div>` : body}
      ${opts.hero && !opts.carView ? '<div class="hero-info"></div>' : ''}
      ${opts.subheading ? `<h2 class="subheading">${opts.subheading}</h2>` : ''}
      ${opts.input ? `<input type="text" autocomplete="off" spellcheck="false" placeholder="${opts.input.placeholder}" />` : ''}
      ${opts.crumbs?.length ? `<div class="page-tabs" aria-hidden="true"><span>&nbsp;</span></div><div class="crumbs">${opts.crumbs.map((c, i) => `<button tabindex="-1" data-crumb="${i}"><span>${c}</span></button>`).join('')}</div>` : ''}
      ${opts.itemsInAside || opts.itemsBelow ? '' : items}
      ${opts.hero && opts.carView ? `<div class="hero-info"></div>${asides}` : ''}
    </div>
    ${opts.hero ? '' : asides}
    ${opts.itemsBelow ? items : ''}`;
  // To the side, the panels sit in a row that can slide up (see #menu.side in index.html).
  const hero = opts.hero
    ? `<div class="hero-pics">${opts.heroImage ? `<i class="on" style="--img: url('${opts.heroImage}')"></i>` : ''}${opts.items.map((it, i) => (it.image ? `<i data-i="${i}"></i>` : '')).join('')}</div><div class="hero-detail"></div>`
    : '';
  el.innerHTML = `${hero}${opts.side && !opts.solid ? `<div class="panels">${panels}</div>` : panels}
    ${opts.news ? `<div class="news">${opts.news}${opts.items.map((it, i) => (it.news ? row(it, i) : '')).join('')}</div>` : ''}`;
  // The page's name for a screen reader, read as the focus comes into it.
  el.ariaLabel = [el.querySelector('h1')?.textContent, ...(opts.crumbs ?? [])].filter(Boolean).join(', ') || null;
  if (opts.calendar) {
    const panel = el.querySelector('.panel')!;
    panel.classList.add('calendar');
    const items = panel.querySelector('.items')!;
    if (opts.calendar === 'list') {
      items.classList.add('menu-list');
    } else if (opts.calendar !== true) {
      panel.classList.add('entering');
      const body = panel.querySelector('.body')!;
      body.replaceWith(body.firstElementChild!);
      items.classList.add('entry-options');
      items.querySelector('.fleet-card')?.closest('.shelf-row')?.classList.add('garage-fleet');
      if (opts.calendar === 'stage') {
        items.classList.add('single-setup');
        const field = panel.querySelector(':scope > input, :scope > .page-tabs');
        if (field) items.prepend(field);
        items.querySelector('.selector')?.closest('.shelf-row')?.classList.add('menu-selector');
        items.append(...items.querySelectorAll('.tabs > button:not(.fleet-card, .selector)'));
      } else items.querySelector('.shelf-row')!.classList.add('menu-selector');
      const footer = panel.querySelector('.footer');
      if (footer) items.append(footer);
    } else {
      const [classes, filters] = items.querySelectorAll('.shelf-row');
      classes!.classList.add('menu-selector');
      filters!.classList.add('menu-filters');
      items.classList.add('menu-list');
      items.before(classes!, filters!);
    }
  }
  el.style.display = 'flex';
  const fleet = el.querySelector<HTMLElement>('.entry-options .garage-fleet .tabs');
  const fit = () => {
    fitMaps(el);
    // Keep the car visible when focus moves to Start or the row gets narrower.
    if (!fleet) return;
    const card = fleet.querySelector('.selected') ?? fleet.querySelector('.chosen');
    if (!card) return;
    const row = fleet.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const gap = 10 * uiZoom();
    if (box.left < row.left + gap) fleet.scrollLeft -= (row.left + gap - box.left) / uiZoom();
    else if (box.right > row.right - gap) fleet.scrollLeft += (box.right - row.right + gap) / uiZoom();
  };
  fit();
  // The headings above the card grow when the display face has loaded.
  void document.fonts.ready.then(fit);
  addEventListener('resize', fit);
  // Before the leaving menu's panels are put back below: their buttons are not items of this menu.
  // Only the rows of the menu: a body may have buttons of its own (the controls list's Edit).
  // The way back beside the heading comes first in the page but stays last in the menu's order.
  const buttons = [...el.querySelectorAll<HTMLButtonElement>('.items > button, .shelf-row .tabs > button, .title-row > button, .news > button')].sort((a, b) => Number(a.dataset.i) - Number(b.dataset.i));
  const itemsEl = el.querySelector<HTMLElement>('.items');
  const incoming = el.querySelector<HTMLElement>('.panels');
  // Only the next menu soon after (a click or a quick fetch, e.g. the weekly leaderboard; showLoading clears it)
  // counts as moving in the hierarchy; the same title again is the same menu redrawn, which stays put. Into or out of
  // a hero menu the old one just goes: laid out by the other's rules, it would slide out in pieces.
  // Nor do a car view's pages with a card: their choices are fixed to the screen, which the slide's transform would shift, and come in on their own (choice-in).
  if (leaving && incoming && !opts.still && performance.now() - leaving.at < 1500 && leaving.title !== opts.title && !leaving.hero === !opts.hero && !leaving.carView === !opts.carView && !(opts.carView && [leaving.panels, incoming].some((p) => p.querySelector(':scope > .panel > .body')))) {
    const { panels, back } = leaving;
    el.append(panels);
    panels.classList.add(back ? 'out-back' : 'out-fwd');
    panels.addEventListener('animationend', () => panels.remove(), { once: true });
    incoming.classList.add(bootHeading ? 'in-boot' : back ? 'in-back' : 'in-fwd');
    // The headings are in the same place unless a low window has moved the menu up; then it glides there.
    if (bootHeading && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const heading = incoming.querySelector('h1')!;
      const to = heading.getBoundingClientRect();
      const zoom = uiZoom();
      heading.animate({ translate: [`${(bootHeading.left - to.left) / zoom}px ${(bootHeading.top - to.top) / zoom}px`, '0 0'] }, { duration: 320, easing: 'ease-in-out' });
    }
  }
  const came = opts.crumbs && leaving && performance.now() - leaving.at < 1500 && !matchMedia('(prefers-reduced-motion: reduce)').matches ? leaving : null;
  const previousCalendar = opts.calendar && leaving && performance.now() - leaving.at < 1000
    ? leaving.panels.querySelector<HTMLElement>('.calendar') : null;
  leaving = null;
  // A page's long text (the achievements, the history) or, in a low window, the whole menu: what the keys scroll.
  const scroller = () => [...el.querySelectorAll<HTMLElement>('.body, .aside, .calendar .items'), el].find((b) => b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY));
  // The body's own buttons (the controls list's Edit): stops before the choices, for ↑ ↓ and Tab.
  const ownStops = () => [...(incoming ?? el).querySelectorAll<HTMLElement>(':is(.body, .hero-info) [data-keys]:not(:disabled)')];
  // The keys that work here, under the choices, by how the page lies; Esc only where it goes back.
  // After the caller's own turn, which may fill the body (the controls list).
  const inward = !!opts.crumbs?.length;
  /** On a page with a `stepper`: ← and → change the highlighted row's value, as it shows ‹ and › (a row's can come and go). */
  const rowSteps = () => !!opts.items[sel]?.step && !!buttons[sel]?.querySelector('[data-step]');
  const drawHint = () => {
    const hint = el.querySelector('.keyhint');
    if (!hint) return;
    const tabRow = opts.hero && !opts.stepper && itemsEl && getComputedStyle(itemsEl).flexDirection === 'row';
    const browse = buttons.length + ownStops().length < 2 ? null : shelves || newsChoice() >= 0 || (tabRow && ownStops().length) ? ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] : tabRow ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const onlyBack = !browse && opts.cancel !== undefined && opts.items[0]?.value === opts.cancel;
    const caps = (codes: string[]) => kbdHtml(menuKeys(codes));
    hint.innerHTML = [
      browse && `${caps(browse)} ${t('bläddra', 'browse')}`,
      !browse && scroller() && `${caps(['ArrowUp', 'ArrowDown'])} ${t('rulla', 'scroll')}`,
      opts.stepper && `${caps(['ArrowLeft', 'ArrowRight'])} ${rowSteps() ? t('ändra', 'change') : opts.stepper.label}`,
      opts.tabs && `${caps(['ArrowLeft', 'ArrowRight'])} ${t('byt flik', 'change tab')}`,
      !onlyBack && `${caps(inward ? ['ArrowRight', 'Enter'] : ['Enter'])} ${t('välj', 'select')}`,
      !opts.stepper && opts.items.some((it) => it.step) && `${caps(['ArrowLeft', 'ArrowRight'])} ${t('ändra', 'change')}`,
      opts.cancel !== undefined && `${caps(inward ? ['ArrowLeft', 'Escape'] : ['Escape'])} ${t('tillbaka', 'back')}`,
      opts.compare && `${caps(['KeyC'])} ${opts.compare.label()}`,
      // The showroom's own keys (carSelect.ts).
      opts.orbit && `${caps(['KeyQ', 'KeyE'])} ${t('vrid', 'turn')} · ${caps(['KeyR', 'KeyF'])} ${t('zooma', 'zoom')}`,
    ].filter(Boolean).join(' · ');
    // The hint has taken its room from the card.
    fit();
  };
  queueMicrotask(drawHint);
  const stopHint = onDeviceChanged(drawHint);
  let sel = 0;
  /** False for a choice in the news panel that is hidden, by itself, a narrow window or the panel on its way out. */
  const reachable = (i: number) => !opts.items[i]!.news || (buttons[i]!.getClientRects().length > 0 && !buttons[i]!.closest('[inert]'));
  /** The first choice in that panel: ← goes there, and → back to the choice it was reached from. */
  const newsChoice = () => opts.items.findIndex((it, i) => it.news && reachable(i));
  let beforeNews = 0;
  // The flipped row (index), which of its two answers is highlighted and which one flips it back; alongside it sits the row's usual content.
  let flipped: { i: number; on: number; back: number; html: string } | null = null;
  // The row showing why it was denied, and its usual content.
  let noted: { i: number; html: string } | null = null;
  const unnote = () => {
    if (!noted) return;
    // A car change may already have replaced the denial with a new offer.
    if (buttons[noted.i]!.querySelector('[role="alert"]')) buttons[noted.i]!.innerHTML = noted.html;
    buttons[noted.i]!.style.minHeight = '';
    noted = null;
  };
  const unflip = () => {
    if (!flipped) return;
    const b = buttons[flipped.i]!;
    b.innerHTML = flipped.html;
    b.style.minHeight = '';
    b.classList.remove('flipped');
    // Flipped back with the same motion; restarting the animation needs a reflow in between.
    b.classList.remove('unflip');
    void b.offsetWidth;
    b.classList.add('unflip');
    flipped = null;
  };
  const choose = (on: number) => {
    if (!flipped) return;
    if (on !== flipped.on) click(3000);
    flipped.on = on;
    buttons[flipped.i]!.querySelectorAll('.choices b').forEach((c, j) => c.classList.toggle('on', j === on));
  };
  const flip = (i: number, question: string, answers: string[], on: number, back: number) => {
    unflip();
    click(4500);
    const b = buttons[i]!;
    flipped = { i, on, back, html: b.innerHTML };
    // The question is shorter than a row with a note: the row keeps its height, so the rows under it stay put.
    b.style.minHeight = `${b.offsetHeight}px`;
    // A focused row's new text is not read out by itself; an alert is, as it comes into the page.
    b.innerHTML = `<span role="alert">${question}</span><span class="choices">${answers.map((a, j) => `<b data-c="${j}"><span>${a}</span></b>`).join('')}</span>`;
    // Same animation as unflip: without a reflow in between it doesn't restart.
    b.classList.remove('unflip');
    void b.offsetWidth;
    b.classList.add('flipped');
    choose(on);
    // It is taller now, and its answers must be in sight.
    b.scrollIntoView({ block: 'nearest' });
  };
  const select = (i: number, scroll = true) => {
    if (!opts.items[sel]!.news) beforeNews = sel;
    if ((i + buttons.length) % buttons.length !== sel) {
      click(3000);
      unflip();
      unnote();
    }
    sel = (i + buttons.length) % buttons.length;
    buttons.forEach((b, j) => b.classList.toggle('selected', j === sel));
    // Focus follows the highlight, so a screen reader reads the row; not out of the text field or a field recording keys.
    const at = document.activeElement;
    if (!(at instanceof HTMLInputElement) && !at?.closest('[data-keys="all"]')) buttons[sel]?.focus({ preventScroll: true });
    if (scroll) {
      buttons[sel]?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: opts.hero ? 'smooth' : 'auto' });
      // A panel still sliding in sticks out to the side; the vertical scroll alone is wanted.
      el.scrollLeft = 0;
    }
    if (opts.hero) {
      const it = opts.items[sel]!;
      const hadStops = ownStops().length > 0;
      // A choice with a picture shows it; without one the picture stays, with the choice's note under the text (its
      // detail is in its tab) or nothing. The way back keeps the words before it too.
      // Only the shown picture and the ones beside it are fetched; the rest of the list's wait until the choice comes near.
      for (const j of [sel - 1, sel, sel + 1]) el.querySelector<HTMLElement>(`.hero-pics > i[data-i="${j}"]`)?.style.setProperty('--img', `url('${opts.items[j]!.image}')`);
      if (it.image) el.querySelectorAll<HTMLElement>('.hero-pics > i').forEach((pic) => pic.classList.toggle('on', pic.dataset.i === String(sel)));
      if (it.image || it.note || it.value !== opts.cancel) {
        el.querySelector('.hero-info')!.innerHTML = opts.carView ? '' : it.image || it.note ? `${it.title === '' ? '' : `<h2>${it.title ?? it.label}</h2>`}${it.note ? `<div class="note">${it.note}</div>` : ''}${it.image && (it.detail || it.progress !== undefined) ? `<div class="stat">${it.detail ?? ''}${it.progress !== undefined ? `<i class="bar"><b style="width: ${Math.round(it.progress * 100)}%"></b></i>` : ''}</div>` : ''}` : '';
        // A choice's detail and progress bar sit under its note.
        el.querySelector('.hero-detail')!.innerHTML = '';
      }
      if (hadStops !== ownStops().length > 0) drawHint();
    }
    opts.onSelect?.(opts.items[sel]!.value);
    if (opts.compare || opts.stepper) drawHint();
  };
  const first = Math.max(0, opts.items.findIndex((it) => it.value === opts.initial));
  if (opts.scroll && itemsEl) itemsEl.scrollTop = opts.scroll.top;
  // Opening on the first row stays at the top, so a long body (e.g. Historik) is read from its start.
  select(first, first > 0);
  if (previousCalendar && incoming) shiftCalendar(previousCalendar, incoming);
  if (came?.trail && incoming && came.trail.crumbs.join() !== opts.crumbs!.join()) unfold(el, incoming, came.panels, came.trail, opts.crumbs!, buttons);
  const input = el.querySelector('input');
  // Set here rather than in the HTML, so what was typed needs no escaping.
  if (input) input.value = opts.input?.value ?? '';
  input?.focus();

  return new Promise<T>((resolve) => {
    let closing = false;
    let closed = false;
    const done = (value: T, item?: MenuItem<T>) => {
      if (closing || closed) return;
      const denied = item?.denied ? item.denied() : item?.locked;
      if ((item?.locked && !item.denied) || typeof denied === 'string') {
        const i = opts.items.indexOf(item!);
        select(i);
        if (typeof denied === 'string') {
          if (!buttons[i]!.querySelector('[role="alert"]')) {
            noted = { i, html: buttons[i]!.innerHTML };
            // Often one line in the place of two: the rows around it stay where they are.
            buttons[i]!.style.minHeight = `${buttons[i]!.offsetHeight}px`;
          }
          buttons[i]!.innerHTML = `<span class="behind" role="alert">${denied}</span>`;
        }
        blip(220, 0.14);
        blip(165, 0.22, 0.17);
        // Restart the shake even if it is already running.
        const b = buttons[i]!;
        b.classList.remove('shake');
        void b.offsetWidth;
        b.classList.add('shake');
        return;
      }
      if (item?.act) {
        click(4500);
        item.act((v) => {
          // The menu may have closed since.
          if (closed) return;
          select(opts.items.findIndex((it) => it.value === v));
          drawHint();
        });
        return;
      }
      // The first choice of a row that needs confirming, or has alternatives, flips it instead of choosing.
      if (item && (item.confirm || item.alternatives) && !denied && flipped?.i !== opts.items.indexOf(item)) {
        const i = opts.items.indexOf(item);
        const alt = item.alternatives;
        if (alt) flip(i, item.label, alt.labels, alt.current, alt.current);
        else flip(i, item.confirm!(), item.answers ?? [t('Ja', 'Yes'), t('Nej', 'No')], 0, 1);
        return;
      }
      if (flipped && item && flipped.i === opts.items.indexOf(item) && flipped.on === flipped.back) {
        click(2600);
        click(1400, 0.06);
        unflip();
        opts.onUnflip?.();
        if (opts.compare) drawHint();
        return;
      }
      // Duh-duh: two low, falling tones when the choice isn't allowed.
      if (denied) {
        blip(220, 0.14);
        blip(165, 0.22, 0.17);
      } else if (value === opts.cancel) {
        // Tillbaka: two falling clicks, so it differs from a normal choice.
        click(2600);
        click(1400, 0.06);
      } else click(4500);
      opts.input?.onDone(input?.value ?? '');
      if (opts.scroll && itemsEl) opts.scroll.top = itemsEl.scrollTop;
      removeEventListener('keydown', onKey, true);
      removeEventListener('resize', fit);
      stopHint();
      const close = () => {
        const panels = el.querySelector<HTMLElement>('.panels:not(.out-fwd, .out-back)');
        if (panels) {
          const crumbs = opts.crumbs;
          // Under a finger that need not be the highlighted one.
          const chosen = item && buttons[opts.items.indexOf(item)];
          if (crumbs && chosen) for (const b of buttons) b.classList.toggle('selected', b === chosen);
          const trail = crumbs && { crumbs, places: new Map([...panels.querySelectorAll<HTMLElement>('.crumbs > button'), ...(chosen ? [chosen] : [])].map((b) => [rowText(b), placeOf(b)])) };
          // Its choices and card share its height, so as it fades it keeps that too.
          if (crumbs || opts.calendar) panels.style.height = `${panels.offsetHeight}px`;
          if ((opts.calendar === true || opts.calendar === 'list') && itemsEl) panels.dataset.listTop = String(itemsEl.scrollTop);
          pin(panels, panels.getBoundingClientRect());
          panels.classList.remove('in-fwd', 'in-back', 'in-boot', 'unfold');
          panels.remove();
          leaving = { panels, back: value === opts.cancel, at: performance.now(), title: opts.title, hero: opts.hero, carView: opts.carView, trail };
        }
        closed = true;
        el.style.display = 'none';
        el.innerHTML = '';
        resolve(value);
      };
      // After Ja the row is seen flipping back before the menu closes.
      if (flipped) {
        closing = true;
        unflip();
        setTimeout(close, 220);
      } else close();
    };
    // Picture rows are laid out in a grid (see index.html); up and down move a whole row.
    const columns = () => (itemsEl ? getComputedStyle(itemsEl).gridTemplateColumns.split(' ').length : 1);
    // Past either end: first to the last (or first) item, then round to the other end.
    const step = (d: number) => {
      const n = buttons.length;
      const t = sel + d;
      let to = t >= n ? (sel === n - 1 ? 0 : n - 1) : t < 0 ? (sel === 0 ? n - 1 : 0) : t;
      while (!reachable(to)) to = (to + Math.sign(d) + n) % n;
      select(to);
    };
    // With headings the choices sit in rows of different lengths: up and down go to the first of the next row.
    const rows = opts.items.some((it) => it.heading);
    const sideways = () => opts.hero || rows || columns() > 1;
    const toStop = (d: 1 | -1, wrap = true) => {
      const own = ownStops();
      if (!own.length) return false;
      // A preview's shortcuts belong to the highlighted item. Tab cycles, horizontal arrows stop at either end.
      const stops = own[0]?.closest('.hero-info') ? [buttons[sel]!, ...own] : [...own, ...buttons];
      // From nowhere (the focused button was redrawn): the first stop, or the last going up.
      const at = Math.max(stops.indexOf(document.activeElement as HTMLElement), d > 0 ? -1 : 0);
      if (!wrap && !stops[at + d]) return true;
      const to = stops[(at + d + stops.length) % stops.length]!;
      const i = buttons.indexOf(to as HTMLButtonElement);
      if (i < 0) to.focus();
      else select(i);
      return true;
    };
    // The cards on a tab (the garage's cars, the trophy cabinet): ← and → in reading order, ↑ and ↓ to the nearest in the
    // next row, with the tab between the last row and the first.
    const toCard = (d: 1 | -1, across: boolean) => {
      const cards = [...el.querySelectorAll<HTMLElement>('.hero-info [data-keys]:not(:disabled, [data-keys="action"])')];
      const at = cards.indexOf(document.activeElement as HTMLElement);
      if (!cards.length || (across && at < 0)) return false;
      const go = (card: HTMLElement) => {
        click(3000);
        card.focus();
      };
      if (across) {
        if (cards[at + d]) go(cards[at + d]!);
        return true;
      }
      const top = (b: HTMLElement) => Math.round(b.getBoundingClientRect().top);
      const mid = (b: HTMLElement) => b.getBoundingClientRect().left + b.getBoundingClientRect().width / 2;
      const tops = [...new Set(cards.map(top))];
      const to = at < 0 ? tops.at(d > 0 ? 0 : -1) : tops[tops.indexOf(top(cards[at]!)) + d];
      if (to === undefined) {
        click(3000);
        select(sel);
        return true;
      }
      const x = mid(cards[at] ?? buttons[sel]!);
      go(cards.filter((b) => top(b) === to).sort((a, b) => Math.abs(mid(a) - x) - Math.abs(mid(b) - x))[0]!);
      return true;
    };
    const vertical = (d: 1 | -1) => {
      // Up and down browse events even when a preview action has focus.
      if (toCard(d, false) || ((!opts.calendar || opts.tabs) && toStop(d))) return;
      // Nothing to browse: the keys scroll a long page instead.
      if (buttons.length < 2) return void scroller()?.scrollBy({ top: d * 80 });
      if (opts.hero && rows) {
        // A calendar lists events vertically, each on its own line below the class and filter rows.
        const row = opts.calendar === true || opts.calendar === 'list' ? '.title-row, .shelf-row.menu-selector, .menu-filters, .menu-list button' : '.shelf-row, .title-row, .single-setup > button';
        const here = buttons[sel]!.closest(row);
        const lines = [...(incoming ?? el).querySelectorAll(row)];
        const to = lines[lines.indexOf(here!) + d];
        if (!to) return;
        const mid = (b: HTMLElement) => b.getBoundingClientRect().left + b.offsetWidth / 2;
        const x = mid(buttons[sel]!);
        const near = to.querySelector<HTMLButtonElement>('.fleet-card.chosen, .selector.chosen') ?? buttons.filter(b => to.contains(b)).sort((a, b) => Math.abs(mid(a) - x) - Math.abs(mid(b) - x))[0];
        if (near) select(buttons.indexOf(near));
        return;
      }
      if (opts.hero || !rows) return step(d * (opts.hero ? 1 : columns()));
      const top = (i: number) => buttons[i]?.offsetTop;
      let i = sel + d;
      while (top(i) === top(sel)) i += d;
      while (buttons[i] && top(i - 1) === top(i)) i--;
      step(i - sel);
    };
    const turnTab = (d: -1 | 1) => {
      const tabs = opts.tabs!;
      done(tabs[(tabs.findIndex((x) => x.on) + d + tabs.length) % tabs.length]!.value);
    };
    el.querySelector('.page-tabs')?.addEventListener('click', (e) => {
      const tab = opts.tabs![Number((e.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab)];
      if (tab && !tab.on) done(tab.value);
    });
    el.querySelector('.crumbs')?.addEventListener('click', (e) => {
      const crumb = (e.target as Element).closest<HTMLElement>('[data-crumb]');
      if (!crumb || opts.cancel === undefined) return;
      opts.onCrumb?.(opts.crumbs!.length - 1 - Number(crumb.dataset.crumb));
      done(opts.cancel);
    });
    const onKey = (e: KeyboardEvent) => {
      // The body's own keys: a field recording keys takes them all, its buttons Enter and Space (see controlsMenu.ts).
      const own = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-keys]') : null;
      if (own && (own.dataset.keys === 'all' || e.code === 'Enter' || e.code === 'Space')) return;
      e.stopImmediatePropagation();
      if (isShortcut(e)) return;
      // In the text field keys are typed as usual; only Enter and Esc control the menu.
      if (e.target === input && e.code !== 'Enter' && e.code !== 'Escape') return;
      e.preventDefault();
      const sidewaysKey = (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowRight' || e.code === 'KeyD');
      if (e.repeat && (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape' || e.code === 'KeyC' || (opts.crumbs && sidewaysKey))) return;
      if (flipped && (e.code === 'ArrowLeft' || e.code === 'KeyA')) choose(0);
      else if (flipped && (e.code === 'ArrowRight' || e.code === 'KeyD')) choose(1);
      else if (flipped && e.code === 'Escape') {
        click(2600);
        click(1400, 0.06);
        unflip();
        opts.onUnflip?.();
        if (opts.compare) drawHint();
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW') vertical(-1);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') vertical(1);
      else if (e.code === 'PageUp' || e.code === 'PageDown') {
        const page = scroller();
        page?.scrollBy({ top: (e.code === 'PageUp' ? -0.9 : 0.9) * page.clientHeight });
      } else if (e.code === 'Tab') {
        if (!toStop(e.shiftKey ? -1 : 1)) step(e.shiftKey ? -1 : 1);
      }
      else if (sidewaysKey && opts.calendar && buttons[sel]!.closest('.menu-list')) {
        toStop(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1, false);
      }
      else if (sidewaysKey && toCard(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1, true)) return;
      else if (sidewaysKey && (opts.stepper ? rowSteps() : opts.items[sel]!.step)) {
        opts.items[sel]!.step!(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1);
        done(opts.items[sel]!.value, opts.items[sel]);
      }
      else if (opts.stepper && sidewaysKey) {
        opts.stepper.step(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1);
        drawHint();
      }
      else if (newsChoice() >= 0 && !sideways() && (e.code === 'ArrowRight' || e.code === 'KeyD')) select(newsChoice());
      else if (opts.items[sel]!.news && (e.code === 'ArrowLeft' || e.code === 'KeyA')) select(beforeNews);
      else if (inward && (e.code === 'ArrowLeft' || e.code === 'KeyA')) done(opts.cancel!);
      // Not onto the way back, which is out.
      else if (inward && (e.code === 'ArrowRight' || e.code === 'KeyD')) opts.items[sel]!.value !== opts.cancel && done(opts.items[sel]!.value, opts.items[sel]);
      else if (opts.compare && e.code === 'KeyC') {
        opts.compare.toggle();
        drawHint();
      } else if (opts.tabs && sidewaysKey) turnTab(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1);
      else if (sideways() && (e.code === 'ArrowLeft' || e.code === 'KeyA')) select(sel - 1);
      else if (sideways() && (e.code === 'ArrowRight' || e.code === 'KeyD')) select(sel + 1);
      else if (e.code === 'Enter' || e.code === 'Space') done(opts.items[sel]!.value, opts.items[sel]);
      else if (e.code === 'Escape' && opts.cancel !== undefined) done(opts.cancel);
    };
    // Capture on window: runs before the game's own listeners.
    addEventListener('keydown', onKey, true);
    // A mouse wheel turns the row of tabs; where the row has no further to go it scrolls the page, as the sponsors' cards.
    if (opts.hero && !opts.carView)
      itemsEl?.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        const row = (e.target as Element).closest('.tabs') ?? itemsEl;
        const was = row.scrollLeft;
        row.scrollLeft += e.deltaY;
        if (row.scrollLeft !== was) e.preventDefault();
      }, { passive: false });
    void opts.until?.then((v) => done(v));
    buttons.forEach((b, i) => {
      b.addEventListener('click', (e) => {
        // On touch, preview an event before opening it. A second tap or the preview button enters.
        if (opts.calendar && opts.items[i]!.image && i !== sel && (e as PointerEvent).pointerType === 'touch') {
          select(i, false);
          return;
        }
        const c = (e.target as HTMLElement).closest<HTMLElement>('.choices b');
        if (c && flipped?.i === i) choose(Number(c.dataset.c));
        // Beside the answers, or the second click of a double one: no answer, or a near miss of Avbryt would buy. A screen reader's click (detail 0) takes the highlighted one.
        else if (flipped?.i === i && e.detail) return;
        const s = (e.target as HTMLElement).closest<HTMLElement>('[data-step]');
        if (s) opts.items[i]!.step?.(Number(s.dataset.step) as -1 | 1);
        // A finger has no hover: a row that stays on the page, with its question or its no, takes the highlight as it is tapped.
        if (i !== sel && (opts.items[i]!.confirm || opts.items[i]!.denied)) select(i, false);
        done(opts.items[i]!.value, opts.items[i]);
      });
      // Only a mouse that moves takes the highlight: a menu opening under a resting pointer keeps it on its default
      // choice (the browser's own move events after a layout change have no movement).
      b.addEventListener('mousemove', (e) => {
        if ((e.movementX || e.movementY) && sel !== i) select(i, false);
        const c = (e.target as HTMLElement).closest<HTMLElement>('.choices b');
        if (c && flipped?.i === i) choose(Number(c.dataset.c));
      });
    });
  });
}

/**
 * Loading screen covering the game, with `body` (e.g. the stage card) under the spinner, so it shows above the map. `status` changes the line
 * by the spinner and, given `progress` (0–1), the yellow bar along its bottom, and waits until it is visible; `hide` removes the screen. `image` (the stage's picture) fills the screen behind it,
 * and `below` goes under the tip (a championship's standings).
 */
export function showLoading(title: string, tip: string, body = '', subtitle = '', image?: string, below = ''): { status: (text: string, progress?: number) => Promise<void>; hide: () => void } {
  const el = root();
  leaving = null;
  // The same panel as the start screen's (#boot in index.html), with the tip where its stories are.
  const loading = `<div class="briefing"><h3>${t('Tips', 'Tip')}</h3><p>${tip}</p><div class="readout"><span>${t('Laddar…', 'Loading…')}</span></div><div class="track" aria-hidden="true"><i></i></div></div>${below}`;
  const head = `<h1>${title}</h1>${subtitle ? `<div class="subtitle">${subtitle}</div>` : ''}`;
  // With a stage card the page is laid out as the other pages about a stage (showStagePage): the card at the left, and at
  // the right, where their choices are, the progress and tip.
  el.className = body ? 'side hero carview paused' : 'solid';
  el.innerHTML = body
    ? `<div class="panels"><div class="panel">${head}<div class="body">${body}</div><div class="items">${loading}</div></div></div>`
    : `<div class="panel">${head}${loading}</div>`;
  if (image) el.insertAdjacentHTML('afterbegin', `<i class="backdrop" style="--img: url('${image}')"></i>`);
  // The card's own small copy of the picture that already fills the screen.
  if (image) el.querySelector(`.banner[src="${image}"]`)?.remove();
  el.ariaLabel = el.querySelector('h1')!.textContent;
  el.style.display = 'flex';
  fitMaps(el);
  const text = el.querySelector('.readout > span')!;
  const bar = el.querySelector<HTMLElement>('.track > i')!;
  return {
    async status(t, progress) {
      text.textContent = t;
      if (progress !== undefined) bar.style.width = `${Math.round(progress * 100)}%`;
      // Wait until the screen has actually been drawn, otherwise the text doesn't show until the heavy work is done.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    hide() {
      el.style.display = 'none';
      el.innerHTML = '';
    },
  };
}
