import type { Input } from './physics/car';
import { actionOf, keysFor, type Action } from './keybinds';
import './gamepad';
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

  constructor() {
    addEventListener('keydown', (e) => {
      // Typing in a text field, or rebinding keys in the controls menu.
      if (e.target instanceof HTMLInputElement || (e.target instanceof Element && e.target.closest('[data-keys]'))) return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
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

  endFrame() {
    this.pressed.clear();
  }

  private down(a: Action) {
    return keysFor(a).some((c) => this.keys.has(c));
  }

  sample(dt: number): Input {
    const pad = navigator.getGamepads?.().find((g) => g && g.connected) ?? null;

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
    this.steer = ramp(this.steer, steerT, 5, 7);

    return { throttle: this.throttle, brake: this.brake, steer: this.steer, handbrake };
  }
}
