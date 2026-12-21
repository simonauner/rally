import { decimal, lang, t, tn } from './i18n';
import { LAMP_BROKEN, type Car, type Input } from './physics/car';
import type { CarParams, GaugeStyle } from './physics/params';
import { SURFACES, TYRE_NAMES } from './physics/surfaces';
import type { PaceNote } from './physics/pacenotes';
import type { StageTimer } from './physics/timing';
import { START_S } from './physics/stage';
import type { StageRecord } from './account/protocol';
import { SHOWN_ACTIONS, kbdHtml, keysFor, onKeysChanged, type Action } from './keybinds';

/** Remembers across races whether the key help is hidden. */
const HELP_KEY = 'rally.help';
/** The actions the player has used while driving; the help box leaves them out from the next race on. */
const USED_KEY = 'rally.help.used';

function loadUsed(): Set<Action> {
  // The debug tools count as known from the start: they aren't for players, so only H (every key) lists them.
  const used = new Set<Action>(['vectors']);
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(USED_KEY) ?? '[]');
    if (Array.isArray(saved)) for (const a of SHOWN_ACTIONS) if (saved.includes(a.id)) used.add(a.id);
  } catch {
    // Private mode or broken JSON: every other key is shown.
  }
  return used;
}

const WHEEL_NAMES = t(['VF', 'HF', 'VB', 'HB'], ['FL', 'FR', 'RL', 'RR']);

/** The keys in the help box but those already known, in sequence so the box stays short (the gaps are the box's, index.html); built again when the bindings change. */
const controlsHtml = (known: Set<Action>) =>
  SHOWN_ACTIONS.filter((a) => keysFor(a.id).length && !known.has(a.id))
    .map((a) => `<span class="bind">${keysFor(a.id).map((k) => kbdHtml([k])).join('')} ${a.label}</span>`)
    .join('');

/** The headlights' condition in words, for the service. */
export function lampStatus(lamps: number[]): string {
  const broken = lamps.map((l) => l >= LAMP_BROKEN);
  if (broken[0] && broken[1]) return t('båda trasiga', 'both broken');
  if (broken[0]) return t('vänster trasig', 'left one broken');
  if (broken[1]) return t('höger trasig', 'right one broken');
  return lamps.some((l) => l > 0.05) ? t('skadade', 'damaged') : t('hela', 'intact');
}

/** How much larger than laid out the HUD is drawn: 1 up to a window of 1440 × 900, then in step with the window. */
export const hudScale = () => Math.max(1, Math.min(innerHeight / 900, innerWidth / 1440));

// Set at load, not with the HUD: the menus' text scales with it too (index.html, --ui-scale).
const applyHudScale = () => document.documentElement.style.setProperty('--hud-scale', String(hudScale()));
applyHudScale();
addEventListener('resize', applyHudScale);

/**
 * The body's own dark, yellow, orange, red striped white: from whole to broken (or from cold to fading brakes). Whatever is
 * lit is damage, and the last step is striped, so the panel reads without telling red from green or seeing red as a colour
 * at all (to some eyes it is as dark as the body).
 */
const WEAR = ['var(--whole)', 'var(--warn)', 'var(--caution)', 'url(#damage-broken)'];
const wearLevel = (v: number) => (v < 0.05 ? 0 : v < 0.3 ? 1 : v < 0.6 ? 2 : 3);
/** Warm is fine; yellow from 150 °C below the fade point, orange as they start to fade, striped once a stop gets longer. */
const brakeLevel = (temp: number, fade: number) => (temp < fade - 150 ? 0 : temp < fade ? 1 : temp < fade + 100 ? 2 : 3);
/** What the panel's label calls a part and each step of damage; nouns, so no part's gender bends them. */
const PART_LABELS: Record<string, string> = {
  engine: t('Motor', 'Engine'),
  wheel0: t('Vänster framhjul', 'Front left wheel'),
  wheel1: t('Höger framhjul', 'Front right wheel'),
  wheel2: t('Vänster bakhjul', 'Rear left wheel'),
  wheel3: t('Höger bakhjul', 'Rear right wheel'),
  front: t('Fram', 'Front'),
  rear: t('Bak', 'Rear'),
  left: t('Vänster sida', 'Left side'),
  right: t('Höger sida', 'Right side'),
  roof: t('Tak', 'Roof'),
  lamp0: t('Vänster strålkastare', 'Left headlight'),
  lamp1: t('Höger strålkastare', 'Right headlight'),
};
/** How long a row of the panel's list stays, and how much longer for each row already up when it comes: time to read them all. */
const LABEL_MS = 3000;
const LABEL_MORE_MS = 1500;
const WEAR_LABELS = t(['', 'lätt skada', 'skada', 'svår skada'], ['', 'light damage', 'damage', 'heavy damage']);
/** Starts an element's CSS animation again, also in the middle of a run. */
const replay = (el: Element, cls: string) => {
  el.classList.remove(cls);
  void el.getBoundingClientRect();
  el.classList.add(cls);
};

/**
 * The car seen from above, front up, for the damage panel: bumpers, sides, roof, engine, headlights, wheels
 * and brake discs, each coloured by how worn it is. The parts carry data-part so update can recolour them. Beside it
 * the list that names what a hit just made worse.
 */
function damageSvg(p: CarParams): string {
  const r = (part: string, x: number, y: number, w: number, h: number, rx = 2) =>
    `<rect data-part="${part}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
  const wheels = p.wheels
    .map((w, i) => {
      const x = w.left ? 2 : 50;
      const y = w.front ? 18 : 74;
      return r(`wheel${i}`, x, y, 8, 18, 2) + `<circle data-part="brake${i}" cx="${w.left ? 15 : 45}" cy="${y + 9}" r="3.5"/>`;
    })
    .join('');
  return `<div class="labels" role="status"></div><svg viewBox="0 0 60 112" width="60" height="112">
    <defs><pattern id="damage-broken" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" style="fill: var(--bad)"/><rect width="1.4" height="4" style="fill: var(--text)"/></pattern></defs>
    <rect class="shell" x="10" y="6" width="40" height="100" rx="8"/>
    ${r('front', 10, 10, 40, 8)}${r('lamp0', 13, 6, 9, 4, 1.5)}${r('lamp1', 38, 6, 9, 4, 1.5)}
    ${r('engine', 20, 21, 20, 14)}
    ${r('left', 10, 40, 6, 32)}${r('right', 44, 40, 6, 32)}${r('roof', 19, 44, 22, 26, 3)}
    ${r('rear', 10, 94, 40, 10)}${wheels}</svg>`;
}

// Lucide's corner-up-left, corner-up-right and flag (lucide-static, ISC), drawn twice: a wide black stroke under the coloured one
// gives the same outline as the note text, which the font's own arrows did not match.
const noteIcon = (paths: string) =>
  `<svg viewBox="-2 -2 28 28" width="1em" height="1em" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g stroke="#000" stroke-width="8.5">${paths}</g><g stroke="currentColor" stroke-width="4">${paths}</g></svg>`;
const TURN_LEFT = noteIcon('<path d="M20 20v-7a4 4 0 0 0-4-4H4"/><path d="M9 14 4 9l5-5"/>');
const TURN_RIGHT = noteIcon('<path d="m15 14 5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>');
const FINISH = noteIcon(
  '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>',
);
// Drawn here in the same weight: a hilltop, a deck on its arch, and a patch of another surface.
const CREST = noteIcon('<path d="M2 18C6 10 9 7 12 7s6 3 10 11"/>');
const BRIDGE = noteIcon('<path d="M2 8h20"/><path d="M5 20a7 7 0 0 1 14 0"/>');
const SURFACE = noteIcon('<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M12 4v16"/><path d="M4 12h16"/>');

export class Hud {
  private hud = document.getElementById('hud')!;
  private help = document.getElementById('help')!;
  private damage = document.getElementById('damage')!;
  private timer = document.getElementById('readout')!;
  private notes = document.getElementById('notes')!;
  // The HTML last written: innerHTML reads back reserialized (`<br/>` as `<br>`, SVG paths closed), so never equal.
  private timerHtml = '';
  private notesHtml = '';
  private gg = document.getElementById('gg') as HTMLCanvasElement;
  private ctx = this.gg.getContext('2d')!;
  private gauges = document.getElementById('gauges') as HTMLCanvasElement;
  private gctx = this.gauges.getContext('2d')!;
  /** The dials are drawn once per car, only the needles every frame. */
  private faces: { params: CarParams; compact: boolean; automatic: boolean; canvas: HTMLCanvasElement } | null = null;
  /** Where the gear lever's knob is drawn right now; slides towards the selected gear. */
  private lever: { x: number; y: number } | null = null;
  private trail: [number, number][] = [];
  /** The damage panel's parts by name with the step of damage each one shows and the rows now naming them, rebuilt when the car changes. */
  private parts: { params: CarParams; el: Record<string, SVGElement>; level: Record<string, number>; labels: Element; shown: Map<string, { row: HTMLElement; until: number }> } | null = null;
  private frame = 0;
  /** The actions left out of the help box this race: those used in earlier races. */
  private known = loadUsed();
  /** Those plus the ones used this race, as saved. */
  private used = new Set(this.known);

  constructor() {
    this.help.innerHTML = controlsHtml(this.known);
    onKeysChanged(() => (this.help.innerHTML = controlsHtml(this.known)));
    try {
      if (localStorage.getItem(HELP_KEY) === 'off') this.help.style.display = 'none';
    } catch {
      // Private mode: the help starts shown.
    }
  }

  /** Notes the actions used while driving, to leave them out of the help box from the next race on. */
  markUsed(actions: Action[]) {
    // H stays: it hides the whole box, and it is the way back to every key.
    const fresh = actions.filter((a) => a !== 'help' && !this.used.has(a));
    if (!fresh.length) return;
    for (const a of fresh) this.used.add(a);
    try {
      localStorage.setItem(USED_KEY, JSON.stringify([...this.used]));
    } catch {
      // Private mode: every key is shown next race.
    }
  }

  /** Hides the help, or shows it again with every key and forgets which ones have been used. */
  toggleHelp() {
    const off = this.help.style.display !== 'none';
    this.help.style.display = off ? 'none' : '';
    if (!off) {
      this.known.clear();
      this.used.clear();
      this.help.innerHTML = controlsHtml(this.known);
    }
    try {
      if (off) localStorage.setItem(HELP_KEY, 'off');
      else {
        localStorage.removeItem(HELP_KEY);
        localStorage.removeItem(USED_KEY);
      }
    } catch {
      // Private mode: only applies to this session.
    }
  }

  /** Hides what is only needed while driving (gauges, stopwatch, key help, damage panel), e.g. on the finish screen. */
  showDrivingHud(on: boolean) {
    // visibility rather than display, so the help stays as the H key left it.
    for (const el of [this.gauges, this.timer, this.help, this.damage]) el.style.visibility = on ? '' : 'hidden';
  }

  update(car: Car, input: Input, cameraName: string, compact: boolean) {
    this.frame++;
    const dtn = car.drivetrain;
    const kmh = Math.abs(car.forwardSpeed) * 3.6;

    // The numbers and the G-G diagram are only shown in debug mode (F1); the damage panel always.
    const debug = document.body.classList.contains('debug');
    if (this.frame % 3 === 0 && debug) {
      const rows = car.wheels
        .map((w, i) => {
          const surf = tn(SURFACES[w.surface].name);
          const air = w.contact ? '' : t(' (luft)', ' (air)');
          return `<tr><th>${WHEEL_NAMES[i]}</th><td>${w.fz.toFixed(0)} N</td><td>${(w.kappa * 100).toFixed(0)} %</td><td>${decimal((Math.atan(w.tanAlpha) * 180) / Math.PI)}°</td><td>${(w.usage * 100).toFixed(0)} %</td><td>${surf}${air}</td></tr>`;
        })
        .join('');
      const flags = [
        `ABS ${car.assists.abs ? (car.absActive ? '<b>●</b>' : t('på', 'on')) : t('av', 'off')}`,
        `TC ${car.assists.tc ? (car.tcActive ? '<b>●</b>' : t('på', 'on')) : t('av', 'off')}`,
        dtn.autoShift ? 'auto' : t('manuell', 'manual'),
        tn(TYRE_NAMES[car.params.tyre]),
      ].join(' · ');
      this.hud.innerHTML = `
        <div>${kmh.toFixed(0)} km/h · ${dtn.rpm.toFixed(0)} rpm ${dtn.limiterCut ? '⚠' : ''}</div>
        <div>${t('gas', 'throttle')} ${(input.throttle * 100).toFixed(0)} % · ${t('broms', 'brake')} ${(input.brake * 100).toFixed(0)} % · ${t('ratt', 'wheel')} ${(car.steerAngle * 57.3).toFixed(0)}° · ${flags}</div>
        <div>${t('kamera', 'camera')}: ${tn(cameraName)}</div>
        <table id="wheels"><tr><th></th><td>${t('last', 'load')}</td><td>slip</td><td>${t('vinkel', 'angle')}</td><td>${t('grepp', 'grip')}</td><td>${t('underlag', 'surface')}</td></tr>${rows}</table>`;
    }
    if (this.frame % 3 === 0) this.drawDamage(car);
    if (debug) this.drawGG(car);
    this.gauges.classList.toggle('compact', compact);
    this.drawGauges(car.params, dtn.rpm, kmh, dtn.gear, dtn.boost, compact, dtn.autoShift);
  }

  private drawDamage(car: Car) {
    const p = car.params;
    // A new car is drawn as it stands: the damage it brings from the stage before is no news.
    const fresh = this.parts?.params !== p;
    if (fresh) {
      this.damage.innerHTML = damageSvg(p);
      const el: Record<string, SVGElement> = {};
      this.damage.querySelectorAll<SVGElement>('[data-part]').forEach((e) => (el[e.dataset.part!] = e));
      this.parts = { params: p, el, level: {}, labels: this.damage.querySelector('.labels')!, shown: new Map() };
    }
    const { el, level, labels, shown } = this.parts!;
    const d = car.damage;
    // What matters most to the driving first: one hit's rows come in this order.
    const worn: Record<string, number> = {
      // The engine loses up to 40 % of its power with the front damage.
      engine: (1 - car.drivetrain.powerFactor) / 0.4,
    };
    car.wheels.forEach((w, i) => (worn[`wheel${i}`] = w.damage));
    Object.assign(worn, { front: d.front, rear: d.rear, left: d.left, right: d.right, roof: d.roof, lamp0: car.lamps[0]!, lamp1: car.lamps[1]! });
    const time = performance.now();
    for (const [part, s] of shown) {
      if (time < s.until) continue;
      s.row.remove();
      shown.delete(part);
    }
    for (const [part, v] of Object.entries(worn)) {
      const step = wearLevel(v);
      const was = level[part] ?? 0;
      level[part] = step;
      // A custom property rather than the fill attribute, which takes no var(); the blink returns to it.
      el[part]?.style.setProperty('--c', WEAR[step]!);
      // A repaired part (a restart) is no longer news: its row goes at once.
      if (step < was) {
        shown.get(part)?.row.remove();
        shown.delete(part);
      }
      if (fresh || step <= was || !el[part]) continue;
      replay(el[part], 'hit');
      // A part that gets worse while its row is up rewrites that row; any other gets a new one under those still showing.
      const row = shown.get(part)?.row ?? labels.appendChild(document.createElement('div'));
      row.textContent = `${PART_LABELS[part]}: ${WEAR_LABELS[step]}`;
      // Read from the top, so each row stays longer than the one above it and they leave in that order.
      const ms = LABEL_MS + (shown.size - (shown.has(part) ? 1 : 0)) * LABEL_MORE_MS;
      row.style.animationDuration = `${ms}ms`;
      replay(row, 'show');
      shown.set(part, { row, until: time + ms });
    }
    // The brakes warm and cool all the time, so they only change colour.
    const brakes = WEAR[brakeLevel(car.brakeTemp, p.brake.fadeTemp)]!;
    car.wheels.forEach((_, i) => el[`brake${i}`]?.style.setProperty('--c', brakes));
  }

  private drawGauges(params: CarParams, rpm: number, kmh: number, gearNo: number, boost: number, compact: boolean, automatic: boolean) {
    const g = params.gauges;
    const s = g.style ?? DEFAULT_STYLE;
    const turbo = params.engine.turbo;
    // The gauges stack vertically: rev counter, speedometer, gear lever. The column is 300 px wide;
    // the boost gauge sits to the right of the rev counter.
    const w = 300;
    const r = w * 0.47;
    const tacho = { x: w / 2, y: w / 2, r, min: 0, max: g.rpmMax, a0: s.tachoArc[0], a1: s.tachoArc[1] };
    const speedo = { x: w / 2, y: w * 1.5, r, min: g.speedMin, max: g.speedMax, a0: s.speedoArc[0], a1: s.speedoArc[1] };
    // The scale in tenths of a bar, so the steps are integers.
    const gauge = { x: compact ? 510 : w + 90, y: w / 2, r: w * 0.28, min: 0, max: 25, a0: 135, a1: 405 };
    const shift = shiftPattern(params.gearbox.ratios.length, compact ? 210 : w / 2, compact ? 556 : w * 2.45, w * 0.36);
    // Drawn in a 480 × 870 frame (the canvas at twice its laid-out size), in as many pixels as it covers on the screen.
    const k = (devicePixelRatio * hudScale()) / 2;
    const width = Math.round((compact ? 600 : 480) * k);
    if (this.gauges.width !== width) {
      this.gauges.width = width;
      this.gauges.height = Math.round(870 * k);
      this.faces = null;
    }
    if (this.faces?.params !== params || this.faces.compact !== compact || this.faces.automatic !== automatic) {
      const canvas = document.createElement('canvas');
      canvas.width = this.gauges.width;
      canvas.height = this.gauges.height;
      const c = canvas.getContext('2d')!;
      c.scale(k, k);
      if (!s.lcd) {
        if (!compact) drawFace(c, s, tacho, 500, 1000, (v) => String(v / s.rpmUnit), g.rpmRed, `1/min x${s.rpmUnit}`);
        // Long scales get a number every 40 km/h, otherwise the numbers are too small to read.
        if (!compact) drawFace(c, s, speedo, 10, g.speedMax - g.speedMin > 240 ? 40 : 20, String, null, 'km/h');
        if (turbo) drawFace(c, s, gauge, 1, 5, (v) => decimal(v / 10, v % 10 ? 1 : 0), null, 'bar');
      }
      if (!compact || !automatic) drawKnob(c, s, shift, null);
      this.faces = { params, compact, automatic, canvas };
    }
    const ctx = this.gctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.gauges.width, this.gauges.height);
    ctx.drawImage(this.faces.canvas, 0, 0);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (s.lcd) drawLcd(ctx, s, g.rpmMax, g.rpmRed, rpm, compact ? null : kmh, turbo ? boost * turbo.bar : null);
    else {
      if (!compact) drawNeedle(ctx, s, tacho, rpm);
      if (!compact) drawNeedle(ctx, s, speedo, kmh);
      if (turbo) drawNeedle(ctx, s, gauge, boost * turbo.bar * 10);
    }

    if (compact) {
      drawCompactSpeed(ctx, kmh, rpm, g, gearNo);
      if (automatic) return;
    }

    // The lever's knob slides to the selected gear and the gear's number lights up.
    const at = shift.slot(gearNo);
    this.lever ??= { ...at };
    this.lever.x += (at.x - this.lever.x) * 0.35;
    this.lever.y += (at.y - this.lever.y) * 0.35;
    drawKnob(ctx, s, shift, gearNo);
    ctx.fillStyle = s.needle;
    ctx.beginPath();
    ctx.arc(this.lever.x, this.lever.y, shift.R * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Clock, splits and result. best is the current record. field is the drivers who started before you
   * in the championship, with their times on the stage. splitRef is what the splits are compared with: the record,
   * or in a party the leader's splits.
   */
  /** `rival` is a ghost from the leaderboard being raced; the splits are then compared with its. */
  updateTimer(timer: StageTimer, best: StageRecord | null, field: RoadTime[] = [], splitRef = best?.splits ?? [], rival?: { name: string; time: number } | null) {
    const splits = timer.splits.map((t, i) => `M${i + 1} ${formatTime(t)}${formatDelta(t, splitRef[i])}`).join(' · ');
    let html: string;
    if (timer.state === 'ready') {
      // The name passed isDriverName on the server, so it holds no HTML.
      // The prompt to cross the start line is in the notes' place (updateNotes).
      const lines = [best ? `${t('Bästa', 'Best')} ${formatTime(best.time)}` : '', rival ? `Ghost: ${rival.name.replace(/[<>&"]/g, '')} ${formatTime(rival.time)}` : ''];
      html = `${lines.filter(Boolean).join('<br/>')}${fieldHtml(timer, best, field)}`;
    } else if (timer.state === 'running') {
      html = `<div class="clock">${formatTime(timer.time)}</div>${splits}${fieldHtml(timer, best, field)}`;
    } else {
      // The result with comparisons is shown on the finish screen.
      html = `<div class="clock">${t('Mål', 'Finish')} ${formatTime(timer.time)}</div>${fieldHtml(timer, best, field)}`;
    }
    if (html !== this.timerHtml) this.timer.innerHTML = this.timerHtml = html;
  }

  /** Read-out notes ahead of the car, nearest first; `atStart` puts the prompt to cross the start line above them. */
  updateNotes(notes: PaceNote[], missingVoice: boolean, atStart = false) {
    const icon = (n: PaceNote) => (n.kind === 'corner' ? (n.dir! > 0 ? TURN_LEFT : TURN_RIGHT) : n.kind === 'crest' ? CREST : n.kind === 'bridge' ? BRIDGE : n.kind === 'finish' ? FINISH : SURFACE);
    const html = (atStart ? `<div>${t('Kör över startlinjen', 'Cross the start line')}</div>` : '') + notes
      .slice(0, 3)
      .map((n, i) => `<div class="${i === 0 ? 'now' : ''} ${n.grade ? `g${n.grade}` : ''}"><span class="icon">${icon(n)}</span> ${n.label[lang]}</div>`)
      .join('') + (missingVoice ? `<div class="hint">${t('Ingen svensk eller engelsk röst i webbläsaren, noterna visas bara här', 'No English voice in the browser, the notes are only shown here')}</div>` : '');
    if (html !== this.notesHtml) this.notes.innerHTML = this.notesHtml = html;
  }

  private drawGG(car: Car) {
    const ctx = this.ctx;
    const w = this.gg.width;
    const c = w / 2;
    const scale = c / 1.6;
    this.trail.push([car.gLat, car.gLong]);
    if (this.trail.length > 90) this.trail.shift();
    ctx.clearRect(0, 0, w, w);
    ctx.strokeStyle = '#0006';
    ctx.lineWidth = 1;
    for (const g of [0.5, 1, 1.5]) {
      ctx.beginPath();
      ctx.arc(c, c, g * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, c);
    ctx.lineTo(w, c);
    ctx.moveTo(c, 0);
    ctx.lineTo(c, w);
    ctx.stroke();
    ctx.fillStyle = '#c62828';
    this.trail.forEach(([lat, lon], i) => {
      ctx.globalAlpha = (i + 1) / this.trail.length;
      ctx.beginPath();
      ctx.arc(c - lat * scale, c - lon * scale, i === this.trail.length - 1 ? 6 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000a';
    ctx.font = '20px ui-monospace, monospace';
    ctx.fillText('g', 8, 22);
  }
}

/** A round gauge: centre, radius, scale and angles in degrees (0 = right, clockwise). */
interface Dial {
  x: number;
  y: number;
  r: number;
  min: number;
  max: number;
  a0: number;
  a1: number;
}

/** Black dial with white ticks and numbers, as in 80s Swedish cars. */
const DEFAULT_STYLE: GaugeStyle = {
  face: '#111',
  ink: '#eee',
  needle: '#ff5a1f',
  red: '#f28a2e',
  tachoArc: [150, 390],
  speedoArc: [125, 415],
  rpmUnit: 1000,
};

function dialAngle(d: Dial, v: number) {
  const t = Math.min(1, Math.max(0, (v - d.min) / (d.max - d.min)));
  return ((d.a0 + t * (d.a1 - d.a0)) * Math.PI) / 180;
}

/** Dial with ticks and numbers in the style's colours. */
function drawFace(ctx: CanvasRenderingContext2D, s: GaugeStyle, d: Dial, minor: number, major: number, label: (v: number) => string, red: number | null, caption: string) {
  const { x, y, r } = d;
  ctx.fillStyle = s.face;
  ctx.strokeStyle = '#333';
  ctx.lineWidth = r * 0.04;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (red !== null && !s.redInk) {
    ctx.strokeStyle = s.red;
    ctx.lineWidth = r * 0.07;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.72, dialAngle(d, red), dialAngle(d, d.max));
    ctx.stroke();
  }
  ctx.strokeStyle = ctx.fillStyle = s.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Three-digit numbers and tightly spaced numbers get smaller text so they don't run together.
  const chars = label(d.max).length;
  const gapR = (((d.a1 - d.a0) / ((d.max - d.min) / major)) * Math.PI / 180) * 0.58;
  ctx.font = `${Math.round(r * Math.min(chars > 2 ? 0.14 : 0.2, gapR / (chars * 0.65)))}px Helvetica, Arial, sans-serif`;
  for (let v = d.min; v <= d.max; v += minor) {
    const a = dialAngle(d, v);
    const isMajor = (v - d.min) % major === 0;
    ctx.strokeStyle = ctx.fillStyle = s.redInk && red !== null && v >= red ? s.red : s.ink;
    const r0 = r * (isMajor ? 0.76 : 0.8);
    ctx.lineWidth = r * (isMajor ? 0.035 : 0.022);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    ctx.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9);
    ctx.stroke();
    if (isMajor) ctx.fillText(label(v), x + Math.cos(a) * r * 0.58, y + Math.sin(a) * r * 0.58);
  }
  // The caption sits in the middle of the gap where the scale doesn't go.
  const gap = ((d.a0 + d.a1 + 360) / 2) * (Math.PI / 180);
  ctx.fillStyle = s.ink;
  ctx.font = `${Math.round(r * 0.1)}px Helvetica, Arial, sans-serif`;
  ctx.fillText(caption, x + Math.cos(gap) * r * 0.62, y + Math.sin(gap) * r * 0.62);
}

/**
 * The shift pattern on the lever knob: R top left, then 1/2, 3/4 and so on,
 * odd gears up and even down, as on the 240's knob.
 */
function shiftPattern(gears: number, cx: number, cy: number, R: number) {
  const gates = 1 + Math.ceil(gears / 2);
  const gateX = (i: number) => cx + (i / (gates - 1) - 0.5) * R * 1.3;
  const up = cy - R * 0.45;
  const down = cy + R * 0.45;
  return {
    cx,
    cy,
    R,
    gears,
    gateX,
    up,
    down,
    /** The lever position for a gear; 0 = neutral in the 3/4 gate (or nearest). */
    slot(gear: number) {
      if (gear < 0) return { x: gateX(0), y: up };
      if (gear === 0) return { x: gateX(Math.min(2, gates - 1)), y: cy };
      return { x: gateX(Math.ceil(gear / 2)), y: gear % 2 ? up : down };
    },
  };
}

/** The knob with the pattern (active null), or just the selected gear's number in the needle's colour. */
function drawKnob(ctx: CanvasRenderingContext2D, s: GaugeStyle, p: ReturnType<typeof shiftPattern>, active: number | null) {
  const { cx, cy, R, up, down, gateX } = p;
  const labels: [string, number, number, number][] = [['R', -1, gateX(0), up - R * 0.2]];
  for (let g = 1; g <= p.gears; g++) labels.push([String(g), g, gateX(Math.ceil(g / 2)), g % 2 ? up - R * 0.2 : down + R * 0.2]);
  ctx.font = `bold ${Math.round(R * 0.3)}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (active === null) {
    ctx.fillStyle = s.face;
    ctx.strokeStyle = '#333';
    ctx.lineWidth = R * 0.05;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = ctx.fillStyle = s.ink;
    ctx.lineWidth = R * 0.07;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(gateX(0), cy);
    ctx.lineTo(gateX(Math.ceil(p.gears / 2)), cy);
    ctx.moveTo(gateX(0), cy);
    ctx.lineTo(gateX(0), up);
    for (let g = 1; g <= p.gears; g++) {
      ctx.moveTo(gateX(Math.ceil(g / 2)), cy);
      ctx.lineTo(gateX(Math.ceil(g / 2)), g % 2 ? up : down);
    }
    ctx.stroke();
    for (const [text, , x, y] of labels) ctx.fillText(text, x, y);
  } else {
    const l = labels.find(([, g]) => g === active);
    if (!l) return;
    ctx.fillStyle = s.needle;
    ctx.fillText(l[0], l[2], l[3]);
  }
}

function drawNeedle(ctx: CanvasRenderingContext2D, s: GaugeStyle, d: Dial, v: number) {
  const a = dialAngle(d, v);
  ctx.strokeStyle = s.needle;
  ctx.lineWidth = d.r * 0.045;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(d.x - Math.cos(a) * d.r * 0.15, d.y - Math.sin(a) * d.r * 0.15);
  ctx.lineTo(d.x + Math.cos(a) * d.r * 0.86, d.y + Math.sin(a) * d.r * 0.86);
  ctx.stroke();
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r * 0.09, 0, Math.PI * 2);
  ctx.fill();
}

/** Segments a–g (top, top right, bottom right, bottom, bottom left, top left, middle) lit for each digit. */
const SEGMENTS = ['abcdef', 'bc', 'abged', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];

/** One seven-segment digit, leaning like the LCD's; null draws only the unlit segments. */
function drawDigit(ctx: CanvasRenderingContext2D, digit: number | null, x: number, y: number, w: number, h: number, t: number) {
  const m = y + h / 2;
  const ends: Record<string, [number, number, number, number]> = {
    a: [x, y, x + w, y],
    b: [x + w, y, x + w, m],
    c: [x + w, m, x + w, y + h],
    d: [x, y + h, x + w, y + h],
    e: [x, m, x, y + h],
    f: [x, y, x, m],
    g: [x, m, x + w, m],
  };
  const lit = digit === null ? '' : SEGMENTS[digit]!;
  for (const [name, [x0, y0, x1, y1]] of Object.entries(ends)) {
    if (digit !== null && !lit.includes(name)) continue;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const [ux, uy] = [(x1 - x0) / len, (y1 - y0) / len];
    const [nx, ny] = [-uy * (t / 2), ux * (t / 2)];
    // A hexagon with pointed ends and a small gap at each joint.
    const g = t * 0.15;
    const pt = (along: number, side: number): [number, number] => {
      const px = x0 + ux * along + nx * side;
      const py = y0 + uy * along + ny * side;
      return [px + (y + h - py) * 0.1, py];
    };
    const corners = [pt(g, 0), pt(g + t / 2, 1), pt(len - g - t / 2, 1), pt(len - g, 0), pt(len - g - t / 2, -1), pt(g + t / 2, -1)];
    ctx.beginPath();
    for (const [px, py] of corners) ctx.lineTo(px, py);
    ctx.fill();
  }
}

/** A bar-graph cell between two angles (degrees) and radii around a centre. */
function arcCell(ctx: CanvasRenderingContext2D, cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  const [b0, b1] = [(a0 * Math.PI) / 180, (a1 * Math.PI) / 180];
  ctx.beginPath();
  ctx.arc(cx, cy, r1, b0, b1);
  ctx.arc(cx, cy, r0, b1, b0, true);
  ctx.fill();
}

/** A 270-degree tachometer with a digital speed and gear in the centre. */
function drawCompactSpeed(ctx: CanvasRenderingContext2D, kmh: number, rpm: number, { rpmMax, rpmRed }: CarParams['gauges'], gear: number) {
  ctx.save();
  ctx.translate(210, 210);
  const gold = '#ffda55';
  const red = '#ff5946';
  const angle = (v: number) => Math.PI * (0.75 + 1.5 * v / rpmMax);
  ctx.fillStyle = '#090c10ef';
  ctx.beginPath();
  ctx.arc(0, 0, 204, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff52';
  ctx.lineWidth = 3;
  ctx.stroke();
  const segments = rpmMax / 200;
  const firstRed = Math.min(segments - 1, Math.round(rpmRed / 200));
  for (let i = 0; i < segments; i++) {
    const warning = i >= firstRed;
    const on = rpm >= (i === firstRed ? rpmRed : i * 200 + 100);
    ctx.fillStyle = warning ? (on ? red : '#823d37') : (on ? gold : '#444a51');
    const start = angle(i * 200);
    const end = angle((i + 1) * 200);
    const inner = warning ? 155 : 165;
    ctx.beginPath();
    ctx.arc(0, 0, 191, start + 0.009, end - 0.009);
    ctx.arc(0, 0, inner, end - 0.009, start + 0.009, true);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 26px Arial, sans-serif';
  for (let v = 0; v <= rpmMax; v += 1000) {
    ctx.fillStyle = v >= rpmRed ? '#ff8072' : '#f0f3f6';
    ctx.fillText(String(v / 1000), Math.cos(angle(v)) * 134, Math.sin(angle(v)) * 134);
  }
  ctx.fillStyle = '#c7ced5';
  ctx.font = 'bold 21px Arial, sans-serif';
  ctx.fillText('RPM × 1000', 0, -86);
  const speed = String(Math.min(999, Math.round(kmh)));
  for (let i = 0; i < 3; i++) {
    const digit = speed[speed.length - 3 + i];
    const x = (i - 1) * 64 - 22;
    ctx.fillStyle = '#ffffff10';
    drawDigit(ctx, null, x, -54, 44, 88, 12);
    ctx.fillStyle = '#fff';
    if (digit !== undefined) drawDigit(ctx, Number(digit), x, -54, 44, 88, 12);
  }
  ctx.font = 'bold 29px Arial, sans-serif';
  ctx.fillText('km/h', 0, 66);
  ctx.fillStyle = rpm >= rpmRed ? red : gold;
  ctx.beginPath();
  ctx.roundRect(-42, 94, 84, 82, 13);
  ctx.fill();
  ctx.fillStyle = '#101014';
  ctx.font = 'italic 900 68px Arial, sans-serif';
  ctx.fillText(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), -2, 140);
  ctx.restore();
}

/**
 * The 80s digital panel in red-orange LCD: a quarter-circle bar graph for the revs, the speed in big
 * seven-segment digits and a bar for the boost. Unlit segments show faintly, as on the real glass.
 */
function drawLcd(ctx: CanvasRenderingContext2D, s: GaugeStyle, rpmMax: number, rpmRed: number, rpm: number, kmh: number | null, bar: number | null) {
  const ghost = s.ink + '1a';
  const glow = (on: boolean) => {
    ctx.shadowColor = on ? s.ink : 'transparent';
    ctx.shadowBlur = on ? 10 : 0;
  };
  const panel = (x: number, y: number, w: number, h: number) => {
    glow(false);
    ctx.fillStyle = s.face;
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
  };
  ctx.textBaseline = 'middle';

  if (kmh !== null) {
    // Rev counter: the scale curves from the bottom left up to the top right around a centre in the bottom right corner.
    panel(8, 8, 284, 284);
    const [cx, cy, R] = [282, 282, 236];
    const steps = rpmMax / 200;
    for (let i = 0; i < steps; i++) {
      const a = 180 + (90 * i) / steps;
      const on = rpm > i * 200 + 100;
      glow(on);
      ctx.fillStyle = on ? ((i + 1) * 200 > rpmRed ? s.red : s.ink) : ghost;
      arcCell(ctx, cx, cy, R - 40, R - 6, a + 0.3, a + (90 / steps) * 0.7);
    }
    glow(true);
    ctx.strokeStyle = ctx.fillStyle = s.ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R, Math.PI, Math.PI * 1.5);
    ctx.stroke();
    ctx.font = 'bold 26px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    for (let k = 1; k <= rpmMax / 1000; k++) {
      const a = Math.PI + (Math.PI / 2) * (k * 1000 / rpmMax);
      ctx.fillText(String(k), cx + Math.cos(a) * (R + 18), cy + Math.sin(a) * (R + 18));
    }
    ctx.textAlign = 'left';
    ctx.font = 'bold 20px Helvetica, Arial, sans-serif';
    ctx.fillText('RPM', 22, 34);
    ctx.font = 'bold 16px Helvetica, Arial, sans-serif';
    ctx.fillText('x1000', 22, 54);

    // Speedometer: three digits, right-aligned, unused leading digits dark.
    panel(8, 308, 284, 190);
    const speed = String(Math.min(999, Math.round(kmh)));
    for (let i = 0; i < 3; i++) {
      const x = 26 + i * 76;
      const d = speed[speed.length - 3 + i];
      glow(false);
      ctx.fillStyle = ghost;
      drawDigit(ctx, null, x, 340, 58, 120, 14);
      if (d === undefined) continue;
      glow(true);
      ctx.fillStyle = s.ink;
      drawDigit(ctx, Number(d), x, 340, 58, 120, 14);
    }
    ctx.font = 'bold 18px Helvetica, Arial, sans-serif';
    ctx.fillText('km/h', 236, 476);
  }

  // Boost: a row of bars to 2.5 bar beside the rev counter, like the panel's fuel and temperature bars.
  if (bar !== null) {
    ctx.save();
    if (kmh === null) ctx.translate(120, 0);
    panel(306, 8, 168, 140);
    ctx.textAlign = 'center';
    ctx.font = 'bold 16px Helvetica, Arial, sans-serif';
    for (const [v, label] of [[0, '0'], [1, '1'], [2, '2']] as const) ctx.fillText(label, 318 + (v / 2.5) * 144, 30);
    ctx.fillRect(318, 44, 144, 3);
    const cells = 20;
    for (let i = 0; i < cells; i++) {
      const on = bar > ((i + 0.5) / cells) * 2.5;
      glow(on);
      ctx.fillStyle = on ? s.ink : ghost;
      ctx.fillRect(318 + (i * 144) / cells, 54, (144 / cells) * 0.65, 48);
    }
    glow(true);
    ctx.fillStyle = s.ink;
    ctx.fillText('TURBO bar', 390, 124);
    ctx.restore();
  }
  glow(false);
}

/**
 * Result for the finish screen: the time large with its gap to the record before the run, then a tile per split and
 * one for that record.
 */
export function resultHtml(timer: StageTimer, previousBest: StageRecord | null) {
  const tile = (label: string, value: string) => `<div><small>${label}</small><b>${value}</b></div>`;
  const record = !previousBest || timer.time < previousBest.time;
  const splits = timer.splits.map((s, i) => tile(`M${i + 1}`, `${formatTime(s)}${formatDelta(s, previousBest?.splits[i])}`));
  const best = previousBest ? [tile(record ? t('Förra rekordet', 'Previous record') : t('Rekord', 'Record'), formatTime(previousBest.time))] : [];
  const tiles = [...splits, ...best];
  return `<div class="result"><small>${t('Tid', 'Time')}</small><b>${formatTime(timer.time)}</b>${formatDelta(timer.time, previousBest?.time)}${record ? `<span class="new-record">${t('Nytt rekord', 'New record')}</span>` : ''}</div>${tiles.length ? `<div class="facts">${tiles.join('')}</div>` : ''}`;
}

/** " −0.32" in green or " +0.84" in red; empty without a reference. */
interface RoadTime {
  name: string;
  time: number;
}

/** The drivers ahead of you on the road at your latest split or at the finish, with your place among them. */
function fieldHtml(timer: StageTimer, best: StageRecord | null, field: RoadTime[]) {
  if (!field.length) return '';
  const done = timer.state === 'finished';
  const k = timer.splits.length - 1;
  if (!done && k < 0) return `<div class="field">${field.length} ${t('förare före dig på vägen', field.length === 1 ? 'driver ahead of you on the road' : 'drivers ahead of you on the road')}</div>`;
  // The opponents only have a finish time; the split is taken as the same share of it as in your record.
  const frac = done ? 1 : best?.splits[k] && best.time ? best.splits[k]! / best.time : (k + 1) / (timer.splitAt.length + 1);
  const mine = done ? timer.time : timer.splits[k]!;
  const rows = [...field.map((f) => ({ name: f.name, t: f.time * frac })), { name: 'Du', t: mine }].sort((a, b) => a.t - b.t);
  const rival = rows.find((r) => r.name !== 'Du')!.t;
  const html = rows
    .map((r, i) => (r.name === 'Du' ? `<div class="me">${i + 1}. ${tn(r.name)} ${formatTime(r.t)}${formatDelta(r.t, rival)}</div>` : `<div>${i + 1}. ${r.name} ${formatTime(r.t)}</div>`))
    .join('');
  return `<div class="field"><div>${done ? t('Mål', 'Finish') : `M${k + 1}`}</div>${html}</div>`;
}

function formatDelta(t: number, ref: number | undefined) {
  if (ref === undefined) return '';
  return ` <span class="${t <= ref ? 'ahead' : 'behind'}">${t <= ref ? '−' : '+'}${decimal(Math.abs(t - ref), 2)}</span>`;
}

/**
 * The stage as a line up the right edge, start at the bottom, with a tick at each split (`splitAt`) and a name where
 * each driver is (`s`: distance along the stage). Drawn in order, so the last one is on top.
 */
export function progressLine(markers: { s: number; name: string; cls: string }[], finishS: number, splitAt: readonly number[]) {
  const at = (s: number) => `bottom: ${(Math.min(1, Math.max(0, (s - START_S) / (finishS - START_S))) * 100).toFixed(1)}%`;
  return `<div class="line"></div>${splitAt.map((s) => `<i style="${at(s)}"></i>`).join('')}${markers.map((m) => `<div class="${m.cls}" style="${at(m.s)}">${m.name}</div>`).join('')}`;
}

/** m:ss.cc, with the language's decimal mark (1:23,45 in Swedish). */
export function formatTime(t: number) {
  const cs = Math.round(t * 100);
  const m = Math.floor(cs / 6000);
  return `${m}:${decimal((cs % 6000) / 100, 2).padStart(5, '0')}`;
}
