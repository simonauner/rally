import type { Input } from './physics/car';
import { SHOWN_ACTIONS, actionOf, keysFor, type Action } from './keybinds';
import './gamepad';

/** How far a stick or trigger goes before it counts as used on purpose rather than resting or drifting. */
const MEANT = 0.5;
import type { TouchControls } from './touch';

/** Keyboard, gamepad and touch. Ramps make keys softer than on/off. */
export class Controls {
  /** The on-screen sliders, when the race view has them; a thumb on them overrides the keys like the gamepad does. */
  touch: TouchControls | null = null;
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private throttle = 0;
  private brake = 0;
  private steer = 0;
  /** What the steering last came from; a centred input keeps the source it had. */
  steerSource: 'keys' | 'pad' | 'touch' = 'keys';
  /** What the throttle last came from, the same way. */
  throttleSource: 'keys' | 'pad' | 'touch' = 'keys';
  /** What the driver last took up, for the help on screen: a key pressed, or a control on the gamepad moved from rest. */
  device: 'keys' | 'pad' = navigator.getGamepads?.().some((g) => g?.connected && g.mapping === 'standard') ? 'pad' : 'keys';
  /** The gamepad's driving controls in use, which don't come as keys. */
  private padUsed: Action[] = [];
  private padBusy = false;

  constructor() {
    addEventListener('keydown', (e) => {
      // Typing in a text field, or rebinding keys in the controls menu.
      if (e.target instanceof HTMLInputElement || (e.target instanceof Element && e.target.closest('[data-keys]'))) return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      // The gamepad's buttons come as keys too (gamepad.ts), but not from the user's hand.
      if (e.isTrusted && !e.repeat && actionOf(e.code)) this.device = 'keys';
      // Bound keys shouldn't scroll the page or open the browser's help.
      if (actionOf(e.code) || e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  /** True once per key press. */
  wasPressed(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** True once per press of any key bound to the action. */
  wasAction(a: Action): boolean {
    let hit = false;
    for (const k of keysFor(a)) if (this.wasPressed(k)) hit = true;
    return hit;
  }

  /** The shown actions whose keys are held or were pressed this frame, or that the gamepad drives. */
  usedActions(): Action[] {
    return SHOWN_ACTIONS.filter((a) => this.padUsed.includes(a.id) || keysFor(a.id).some((c) => this.keys.has(c) || this.pressed.has(c))).map((a) => a.id);
  }

  endFrame() {
    this.pressed.clear();
  }

  /** True while any key bound to the action is held. */
  down(a: Action) {
    return keysFor(a).some((c) => this.keys.has(c));
  }

  /** Follows which controls are in use on the gamepad; it becomes the device when one leaves its rest, not while it is held. */
  private watch(pad: Gamepad | null) {
    const [ax, lt, rt] = [pad?.axes[0] ?? 0, pad?.buttons[6]?.value ?? 0, pad?.buttons[7]?.value ?? 0];
    this.padUsed = [];
    if (rt > MEANT) this.padUsed.push('throttle');
    if (lt > MEANT) this.padUsed.push('brake');
    if (ax < -MEANT) this.padUsed.push('left');
    if (ax > MEANT) this.padUsed.push('right');
    if (pad?.buttons[0]?.pressed) this.padUsed.push('handbrake');
    const busy = !!pad && pad.mapping === 'standard' && (this.padUsed.length > 0 || pad.buttons.some((b) => b.value > MEANT));
    if (busy && !this.padBusy) this.device = 'pad';
    if (!pad) this.device = 'keys';
    this.padBusy = busy;
  }

  /** speed: the car's, in m/s; keys turn the wheel out more slowly the faster it goes. */
  sample(dt: number, speed: number): Input {
    const pad = navigator.getGamepads?.().find((g) => g && g.connected) ?? null;

    this.watch(pad);

    let throttleT = this.down('throttle') ? 1 : 0;
    if (throttleT) this.throttleSource = 'keys';
    let brakeT = this.down('brake') ? 1 : 0;
    let steerT = (this.down('left') ? 1 : 0) - (this.down('right') ? 1 : 0);
    if (steerT) this.steerSource = 'keys';
    let handbrake = this.down('handbrake') ? 1 : 0;

    if (pad) {
      const dead = (v: number) => (Math.abs(v) < 0.08 ? 0 : v);
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.02) {
        throttleT = rt;
        this.throttleSource = 'pad';
      }
      if (lt > 0.02) brakeT = lt;
      const ax = dead(pad.axes[0] ?? 0);
      if (ax !== 0) {
        steerT = -ax;
        this.steerSource = 'pad';
      }
      if (pad.buttons[0]?.pressed) handbrake = 1;
    }

    const touch = this.touch?.sample();
    if (touch) {
      if (touch.throttle) {
        throttleT = touch.throttle;
        this.throttleSource = 'touch';
      }
      if (touch.brake) brakeT = touch.brake;
      if (touch.steer) {
        steerT = touch.steer;
        this.steerSource = 'touch';
      }
      if (touch.handbrake) handbrake = 1;
    }

    const ramp = (cur: number, target: number, up: number, down: number) =>
      cur + Math.max(-down * dt, Math.min(up * dt, target - cur));
    this.throttle = ramp(this.throttle, throttleT, 4, 9);
    this.brake = ramp(this.brake, brakeT, 6, 12);
    // Out from the centre at 5/s, back at 7/s, either side. A key tap at speed must not throw the car, so keys turn out
    // more slowly the faster it goes: full lock in 0.2 s standing still, 0.5 s at 108 km/h.
    const out = Math.abs(steerT) > Math.abs(this.steer) && steerT * this.steer >= 0;
    const steerRate = !out ? 7 : this.steerSource === 'keys' ? 5 / (1 + speed / 20) : 5;
    this.steer += Math.max(-steerRate * dt, Math.min(steerRate * dt, steerT - this.steer));

    return { throttle: this.throttle, brake: this.brake, steer: this.steer, handbrake };
  }
}
