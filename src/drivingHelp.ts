import { padButtonsFor } from './gamepad';
import { SHOWN_ACTIONS, kbdHtml, keysFor, onKeysChanged, type Action } from './keybinds';

/** Remembers across races whether the key help is hidden. */
const HELP_KEY = 'rally.help';
/** The actions the player has used while driving; the basics are skipped on later runs once they are known. */
const USED_KEY = 'rally.help.used';

function loadUsed(): Set<Action> {
  const used = new Set<Action>();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(USED_KEY) ?? '[]');
    if (Array.isArray(saved)) for (const a of SHOWN_ACTIONS) if (saved.includes(a.id)) used.add(a.id);
  } catch {
    // Private mode or broken JSON: every other key is shown.
  }
  return used;
}

/** The keys a first drive needs. */
const BASICS = new Set<Action>(['throttle', 'brake', 'left', 'right', 'help']);
/** How long the hint stays (s), in driving time. */
const HINT_S = 10;
/** basic: the first drive's keys; hint: only the key that opens the list, faded out after a while; full: every key, until the player hides it; off: nothing. */
type Mode = 'basic' | 'hint' | 'full' | 'off';

export class DrivingHelp {
  private used = loadUsed();
  private mode: Mode = this.hasDriven() ? 'hint' : 'basic';
  /** Seconds of driving left before the basics fold away, counted once the player has used throttle and steering, or the hint fades. */
  private remaining = this.mode === 'basic' ? 2 : HINT_S;
  private device: 'keys' | 'pad' = 'keys';

  constructor(private el: HTMLElement) {
    try {
      const saved = localStorage.getItem(HELP_KEY);
      if (saved === 'off' || saved === 'full') this.mode = saved;
    } catch {
      // Storage is optional.
    }
    this.render();
    onKeysChanged(() => this.render());
  }

  private hasDriven() {
    return this.used.has('throttle') && (this.used.has('left') || this.used.has('right'));
  }

  private render() {
    const mode = this.mode;
    const caps = this.device === 'pad' ? padButtonsFor : keysFor;
    this.el.innerHTML = SHOWN_ACTIONS
      .filter(({ id }) => caps(id).length && (mode === 'full' || (mode === 'basic' && BASICS.has(id)) || (mode === 'hint' && id === 'help')))
      .map(({ id, label }) => `<span class="bind">${caps(id).map((k) => kbdHtml([k])).join('')} ${label}</span>`)
      .join('');
    this.el.classList.toggle('faded', mode === 'hint' && this.remaining <= 0);
  }

  /** Shows the buttons of what the driver uses: the keyboard's or the gamepad's. */
  follow(device: 'keys' | 'pad') {
    if (device === this.device) return;
    this.device = device;
    this.render();
  }

  /** Only called in active driving time, after the countdown. */
  update(actions: Action[], dt: number) {
    const count = this.used.size;
    for (const action of actions) if (action !== 'help') this.used.add(action);
    if (this.used.size !== count) {
      try {
        localStorage.setItem(USED_KEY, JSON.stringify([...this.used]));
      } catch {
        // Keep the session history in memory.
      }
    }
    if (this.remaining <= 0 || !(this.mode === 'hint' || (this.mode === 'basic' && this.hasDriven()))) return;
    this.remaining -= dt;
    if (this.remaining > 0) return;
    if (this.mode === 'basic') {
      this.mode = 'hint';
      this.remaining = HINT_S;
    }
    this.render();
  }

  /** Opens the full list, or hides it; the choice is remembered. */
  toggle() {
    this.mode = this.mode === 'full' ? 'off' : 'full';
    this.render();
    try {
      localStorage.setItem(HELP_KEY, this.mode);
    } catch {
      // Keep the manual choice for this session.
    }
  }
}
