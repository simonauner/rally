/**
 * Touch controls for phones and tablets held in landscape: the left thumb steers on a sideways slider, the right
 * thumb works a slider up (throttle) and down (brake), and a hold in the middle of the screen is the handbrake.
 * Each slider centres where the thumb lands, so there is nothing to aim for. A row of buttons at the top stands in
 * for the keys a driver needs besides the pedals: the menu, the camera and back on the road.
 */

import { t } from './i18n';
import { keysFor, type Action } from './keybinds';

/** Whether the device has a touch screen as its main pointer, so the touch controls are worth offering. */
export const touchCapable = (): boolean =>
  typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches));

/** Held the device upright: the touch controls want it on its side. */
export const portrait = (): boolean => typeof matchMedia === 'function' && matchMedia('(orientation: portrait)').matches;

/** The share of the screen's width each side's slider takes; the strip between them is the handbrake. */
const SIDE = 0.38;
/** Below this share of a slider's travel nothing happens, so a resting thumb doesn't creep. */
const DEAD = 0.06;

type Zone = 'steer' | 'pedal' | 'handbrake';

interface Finger {
  zone: Zone;
  x0: number;
  y0: number;
  /** -1…1 along the slider: right and up are positive. */
  value: number;
}

/** Lucide icons (lucide-static, ISC): menu, video, undo-2. */
const ICONS: Record<'menu' | 'camera' | 'recover', string> = {
  menu: '<path d="M4 12h16M4 6h16M4 18h16"/>',
  camera: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  recover: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
};
const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

function sendKey(type: 'keydown' | 'keyup', a: Action) {
  const code = keysFor(a)[0];
  if (code) window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
}

export class TouchControls {
  /** Switched on by the player; off, nothing is shown and sample gives nothing. */
  on = false;
  private visible = true;
  private readonly root: HTMLDivElement;
  private readonly steerKnob: HTMLDivElement;
  private readonly steerTrack: HTMLDivElement;
  private readonly pedalKnob: HTMLDivElement;
  private readonly pedalTrack: HTMLDivElement;
  private readonly fingers = new Map<number, Finger>();

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.root.innerHTML = `
      <div class="track steer"><div class="knob"></div></div>
      <div class="track pedal"><span class="up">${t('Gas', 'Throttle')}</span><span class="down">${t('Broms', 'Brake')}</span><div class="knob"></div></div>
      <div class="handbrake">${t('Handbroms', 'Handbrake')}</div>
      <div class="buttons">
        <button data-action="menu" aria-label="${t('Meny', 'Menu')}">${icon(ICONS.menu)}</button>
        <button data-action="camera" aria-label="${t('Kamera', 'Camera')}">${icon(ICONS.camera)}</button>
        <button data-action="recover" aria-label="${t('Tillbaka på vägen', 'Back on the road')}">${icon(ICONS.recover)}</button>
      </div>`;
    document.body.append(this.root);
    const rotate = document.createElement('div');
    rotate.id = 'rotate';
    rotate.innerHTML = `<div>${icon('<rect width="12" height="20" x="6" y="2" rx="2"/><path d="M12 18h.01"/>')}<p>${t(
      'Vänd telefonen på sidan för att köra.',
      'Turn your phone on its side to drive.',
    )}</p></div>`;
    document.body.append(rotate);

    this.steerTrack = this.root.querySelector('.track.steer')!;
    this.steerKnob = this.steerTrack.querySelector('.knob')!;
    this.pedalTrack = this.root.querySelector('.track.pedal')!;
    this.pedalKnob = this.pedalTrack.querySelector('.knob')!;

    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.buttons button')) {
      const a = b.dataset.action as Action;
      // As a key press, so main.ts treats it exactly like the keyboard.
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        sendKey('keydown', a);
      });
      const up = () => sendKey('keyup', a);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
    }

    this.root.addEventListener('pointerdown', (e) => this.down(e));
    this.root.addEventListener('pointermove', (e) => this.move(e));
    this.root.addEventListener('pointerup', (e) => this.up(e));
    this.root.addEventListener('pointercancel', (e) => this.up(e));
    // A long press shouldn't open a menu or select text.
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => this.release());
    addEventListener('resize', () => this.draw());
    this.draw();
  }

  /** Switches the controls on or off; on, it asks for the whole screen on its side where the browser allows. */
  enable(on: boolean) {
    this.on = on;
    document.body.classList.toggle('touch', on);
    if (!on) this.release();
    this.draw();
  }

  /** Tries for full screen and landscape; needs the tap that switched the controls on, and fails quietly elsewhere (iOS). */
  static goFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => {});
  }

  /** Hidden behind the menus and the finish screen, so a tap there can't brake or steer. */
  setVisible(v: boolean) {
    if (v === this.visible) return;
    this.visible = v;
    if (!v) this.release();
    this.draw();
  }

  /** The thumbs' wishes, or null when no thumb is down (the keyboard and gamepad then have their say). */
  sample(): { throttle: number; brake: number; steer: number; handbrake: number } | null {
    if (!this.on || !this.fingers.size) return null;
    let throttle = 0;
    let brake = 0;
    let steer = 0;
    let handbrake = 0;
    for (const f of this.fingers.values()) {
      if (f.zone === 'handbrake') handbrake = 1;
      else if (f.zone === 'steer') steer = -f.value; // positive steering is left
      else if (f.value > 0) throttle = f.value;
      else brake = -f.value;
    }
    return { throttle, brake, steer, handbrake };
  }

  /** How far a thumb moves for full travel, in CSS pixels. */
  private range() {
    return Math.max(50, Math.min(130, 0.28 * Math.min(innerWidth, innerHeight)));
  }

  private down(e: PointerEvent) {
    if (!this.on || !this.visible) return;
    e.preventDefault();
    const share = e.clientX / innerWidth;
    const zone: Zone = share < SIDE ? 'steer' : share > 1 - SIDE ? 'pedal' : 'handbrake';
    // One thumb per slider: a second one on the same side takes over from the first.
    for (const [id, f] of this.fingers) if (f.zone === zone) this.fingers.delete(id);
    this.fingers.set(e.pointerId, { zone, x0: e.clientX, y0: e.clientY, value: 0 });
    this.root.setPointerCapture?.(e.pointerId);
    this.draw();
  }

  private move(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    e.preventDefault();
    const r = this.range();
    const raw = f.zone === 'steer' ? (e.clientX - f.x0) / r : f.zone === 'pedal' ? (f.y0 - e.clientY) / r : 0;
    const clamped = Math.max(-1, Math.min(1, raw));
    f.value = Math.abs(clamped) < DEAD ? 0 : Math.sign(clamped) * ((Math.abs(clamped) - DEAD) / (1 - DEAD));
    this.draw();
  }

  private up(e: PointerEvent) {
    if (this.fingers.delete(e.pointerId)) this.draw();
  }

  private release() {
    if (!this.fingers.size) return;
    this.fingers.clear();
    this.draw();
  }

  /** Puts each track where its thumb landed (or at its resting place) and the knob where the thumb is. */
  private draw() {
    this.root.style.display = this.on && this.visible ? '' : 'none';
    const r = this.range();
    let steer: Finger | undefined;
    let pedal: Finger | undefined;
    let handbrake = false;
    for (const f of this.fingers.values()) {
      if (f.zone === 'steer') steer = f;
      else if (f.zone === 'pedal') pedal = f;
      else handbrake = true;
    }
    this.root.classList.toggle('handbraking', handbrake);
    this.root.style.setProperty('--range', `${r}px`);
    const place = (track: HTMLElement, f: Finger | undefined, rest: [number, number]) => {
      const [x, y] = f ? [f.x0, f.y0] : rest;
      track.style.left = `${x}px`;
      track.style.top = `${y}px`;
      track.classList.toggle('active', !!f);
    };
    // Low on the screen but with the whole pedal track and its labels in view.
    const restY = Math.max(r + 56, innerHeight - r - 56);
    place(this.steerTrack, steer, [innerWidth * SIDE * 0.5, restY]);
    place(this.pedalTrack, pedal, [innerWidth * (1 - SIDE * 0.5), restY]);
    this.steerKnob.style.transform = `translate(calc(-50% + ${(steer?.value ?? 0) * r}px), -50%)`;
    this.pedalKnob.style.transform = `translate(-50%, calc(-50% - ${(pedal?.value ?? 0) * r}px))`;
    this.pedalKnob.classList.toggle('throttle', (pedal?.value ?? 0) > 0);
    this.pedalKnob.classList.toggle('brake', (pedal?.value ?? 0) < 0);
  }
}
