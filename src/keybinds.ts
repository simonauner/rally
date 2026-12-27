/** The keyboard bindings: which keys drive each action, editable in the controls menu and saved in the browser. */

import { t } from './i18n';

export type Action =
  | 'throttle'
  | 'brake'
  | 'left'
  | 'right'
  | 'handbrake'
  | 'recover'
  | 'camera'
  | 'lookLeft'
  | 'lookBehind'
  | 'lookRight'
  | 'manual'
  | 'shiftUp'
  | 'shiftDown'
  | 'mute'
  | 'ghost'
  | 'lightBar'
  | 'freeze'
  | 'help'
  | 'debug'
  | 'vectors'
  | 'menu';

interface ActionDef {
  id: Action;
  label: string;
  keys: string[];
  /** Can't be rebound: Esc also closes every menu. */
  fixed?: boolean;
  /** Left out of the controls list and the help box: the debug tools aren't for players. Implies fixed. */
  hidden?: boolean;
}

/** In the order of the controls list. Keys are KeyboardEvent.code values. */
const ACTIONS: readonly ActionDef[] = [
  { id: 'throttle', label: t('gas', 'throttle'), keys: ['KeyW', 'ArrowUp'] },
  { id: 'brake', label: t('broms, bakåt vid stopp', 'brake, reverse when stopped'), keys: ['KeyS', 'ArrowDown'] },
  { id: 'left', label: t('styr vänster', 'steer left'), keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: t('styr höger', 'steer right'), keys: ['KeyD', 'ArrowRight'] },
  { id: 'handbrake', label: t('handbroms', 'handbrake'), keys: ['Space'] },
  { id: 'recover', label: t('tillbaka på vägen', 'back on the road'), keys: ['KeyR'] },
  { id: 'camera', label: t('kamera', 'camera'), keys: ['KeyC'] },
  { id: 'lookLeft', label: t('titta åt vänster', 'look left'), keys: ['KeyV'] },
  { id: 'lookBehind', label: t('titta bakåt', 'look behind'), keys: ['KeyB'] },
  { id: 'lookRight', label: t('titta åt höger', 'look right'), keys: ['KeyN'] },
  { id: 'manual', label: t('manuell låda', 'manual gearbox'), keys: ['KeyM'] },
  { id: 'shiftUp', label: t('växla upp', 'shift up'), keys: ['KeyE'] },
  { id: 'shiftDown', label: t('växla ner', 'shift down'), keys: ['KeyQ'] },
  { id: 'mute', label: t('ljud av/på', 'sound on/off'), keys: ['KeyX'] },
  { id: 'ghost', label: t('spökbil av/på', 'ghost on/off'), keys: ['KeyG'] },
  { id: 'lightBar', label: t('helljus/extraljus', 'high beam/light bar'), keys: ['KeyL'] },
  { id: 'freeze', label: t('frys bilden', 'freeze the picture'), keys: ['KeyP'] },
  { id: 'help', label: t('visa/dölj hjälpen', 'show/hide help'), keys: ['KeyH'] },
  { id: 'debug', label: t('felsökning', 'debug'), keys: ['F1'], fixed: true, hidden: true },
  { id: 'vectors', label: t('kraftvektorer', 'force vectors'), keys: ['F3'] },
  { id: 'menu', label: t('meny', 'menu'), keys: ['Escape'], fixed: true },
];

/** At most this many keys per action. */
export const MAX_KEYS = 4;
/** Keys that can't be bound: Esc belongs to the menus, Tab moves focus, F1 opens the (hidden) debug tools. */
export const RESERVED = new Set(['Escape', 'Tab', 'F1']);

/** The actions shown to the player, in the controls list and the help box. */
export const SHOWN_ACTIONS = ACTIONS.filter((a) => !a.hidden);

const STORE_KEY = 'rally.keys';

function load(): Record<Action, string[]> {
  const out = Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]])) as Record<Action, string[]>;
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
  } catch {
    // Private mode or broken JSON: the defaults.
  }
  if (saved && typeof saved === 'object') {
    for (const a of ACTIONS) {
      if (a.fixed) continue;
      const keys = (saved as Record<string, unknown>)[a.id];
      if (!Array.isArray(keys)) {
        // An action added after the layout was saved keeps its default keys, unless the player has put them to other use.
        const taken = new Set(Object.values(saved as Record<string, unknown>).flat());
        out[a.id] = a.keys.filter((k) => !taken.has(k));
        continue;
      }
      const clean = [...new Set(keys.filter((k): k is string => typeof k === 'string' && /^[A-Za-z0-9]{1,32}$/.test(k) && !RESERVED.has(k)))].slice(0, MAX_KEYS);
      out[a.id] = clean;
    }
  }
  return out;
}

let bindings = load();
const listeners = new Set<() => void>();

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(bindings));
  } catch {
    // Private mode: only applies to this session.
  }
  listeners.forEach((f) => f());
}

export const keysFor = (a: Action): readonly string[] => bindings[a];

/** The action a key is bound to, if any. */
export const actionOf = (code: string): Action | undefined => ACTIONS.find((a) => bindings[a.id].includes(code))?.id;

/** A combination with Cmd or Ctrl, which is the browser's; not while the player has that key bound to an action. */
export const isShortcut = (e: Pick<KeyboardEvent, 'code' | 'metaKey' | 'ctrlKey'>) =>
  (e.metaKey && !e.code.startsWith('Meta') && !actionOf('MetaLeft') && !actionOf('MetaRight')) ||
  (e.ctrlKey && !e.code.startsWith('Control') && !actionOf('ControlLeft') && !actionOf('ControlRight'));

/** Binds the keys to the action. A key bound to another action moves here, which can leave that one without keys. */
export function setKeys(a: Action, keys: string[]) {
  const def = ACTIONS.find((d) => d.id === a)!;
  if (def.fixed) return;
  const clean = [...new Set(keys.filter((k) => !RESERVED.has(k)))].slice(0, MAX_KEYS);
  if (!clean.length) return;
  for (const d of ACTIONS) if (d.id !== a && !d.fixed) bindings[d.id] = bindings[d.id].filter((k) => !clean.includes(k));
  bindings[a] = clean;
  save();
}

export function resetKeys() {
  bindings = Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]])) as Record<Action, string[]>;
  save();
}

export function onKeysChanged(f: () => void) {
  listeners.add(f);
}

const NAMES: Record<string, string> = {
  Space: t('Mellanslag', 'Space'),
  Escape: 'Esc',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ShiftLeft: 'Shift',
  ShiftRight: t('Höger Shift', 'Right Shift'),
  ControlLeft: 'Ctrl',
  ControlRight: t('Höger Ctrl', 'Right Ctrl'),
  AltLeft: 'Alt',
  AltRight: 'Alt Gr',
  MetaLeft: 'Meta',
  MetaRight: 'Meta',
  Backspace: '⌫',
  CapsLock: 'Caps Lock',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
};

/**
 * What the player's keyboard prints on each key. A code names the key's place (KeyQ is A on a French keyboard), so
 * the browser's layout map gives the letter where it has one (Chromium); without it, the US letters.
 */
let layout: Map<string, string> | null = null;
void (navigator as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard
  ?.getLayoutMap()
  .then((m) => {
    layout = m;
    listeners.forEach((f) => f());
  })
  .catch(() => {});

function keyName(code: string): string {
  if (NAMES[code]) return NAMES[code];
  const printed = layout?.get(code);
  if (printed && printed.trim()) return printed.toUpperCase();
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

export const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The keys as keycaps (see .kbd in index.html); a dash when none. */
export const kbdHtml = (codes: readonly string[]) => (codes.length ? codes.map((c) => `<kbd class="kbd">${escapeHtml(keyName(c))}</kbd>`).join('') : '<span class="kbd-none">–</span>');

/** An action's keys as keycaps, as the player has bound them; null if it has none. */
export function keyTip(a: Action): string | null {
  const keys = keysFor(a);
  return keys.length ? keys.map((k) => kbdHtml([k])).join('/') : null;
}
