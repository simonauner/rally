import type { Car } from './physics/car';

export type SuspensionKind = 'bump' | 'stop' | 'landing';
export interface SuspensionHit {
  kind: SuspensionKind;
  strength: number;
  pan: number;
}

// Sample at the physics rate. Group both wheels' load peaks into one impact,
// allowing the bump stops to engage a few steps past initial contact.
export class SuspensionDetector {
  private lengths = new Float64Array(4);
  private ready = false;
  private air = 0;
  private quiet = 0;
  private collect = 0;
  private pending?: SuspensionHit;
  private last?: SuspensionKind;

  reset() {
    this.ready = false;
    this.air = this.quiet = this.collect = 0;
    this.pending = this.last = undefined;
  }

  step(car: Car, dt: number, groundImpact: boolean): SuspensionHit | undefined {
    const { wheels, params } = car;
    const { minLen, maxLen } = params.susp;
    this.quiet -= dt;
    let contacts = 0, hardest = 0, pan = 0, load = 0;
    let stop = false;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i]!;
      const def = params.wheels[i]!;
      const speed = this.ready ? (this.lengths[i]! - w.length) / dt : 0;
      this.lengths[i] = w.length;
      if (!w.contact) continue;
      contacts++;
      const force = w.fz * 4 / (params.mass * 9.81);
      load = Math.max(load, force);
      if (force < 1.055 || speed <= 0) continue;
      const severity = speed * Math.min(2, force / 1.5);
      if (severity > hardest) {
        hardest = severity;
        pan = def.left ? -0.32 : 0.32;
      }
      if (w.length <= minLen + (maxLen - minLen) * 0.035 && force > 2) stop = true;
    }
    if (!this.ready || groundImpact) {
      this.ready = true;
      this.pending = this.last = undefined;
      this.quiet = groundImpact ? 0.17 : 0.15;
      this.air = 0;
      return;
    }
    const flight = this.air;
    this.air = contacts ? 0 : this.air + dt;
    // A compression on its way to the stops starts as a bump, whose pause must not swallow the stop.
    if (this.quiet > 0 && !this.pending && !(stop && this.last === 'bump')) return;

    if (contacts && flight >= 0.07) {
      this.pending = { kind: 'landing', strength: Math.min(1, 0.23 + flight * 1.25), pan: 0 };
      this.collect = 0.035;
    }
    if (this.pending?.kind === 'landing') {
      this.pending.strength = Math.max(this.pending.strength, Math.min(1, load / 7));
    } else if (stop || hardest > 0.6) {
      if (!this.pending) this.collect = 0.045;
      const strength = Math.min(1, (stop ? 0.6 : 0.52) + hardest / 5);
      if (!this.pending || stop || (this.pending.kind !== 'stop' && strength > this.pending.strength)) {
        this.pending = { kind: stop ? 'stop' : 'bump', strength, pan };
      }
    }
    if (this.pending) {
      this.collect -= dt;
      if (this.collect > 0) return;
      const hit = this.pending;
      this.pending = undefined;
      this.last = hit.kind;
      this.quiet = hit.kind === 'landing' ? 0.4 : 0.35;
      return hit;
    }
  }
}

export const SUSPENSION_SECONDS = 0.34;

/**
 * Low and high corner (Hz), decay (s), knocks after the first, the gaps between them (s) and their share of its height.
 * Fitted to some 40 knocks in a recording from inside a rally car: level up to 500 Hz, then falling to -16 dB at 4 kHz,
 * 10 dB down within 15-35 ms, no pitch, and in loose clusters. A tone in here sounds like a bongo, a gliding one like a
 * tyre on tarmac.
 */
const KNOCKS: Record<SuspensionKind, { hz: [number, number]; decay: number; after: [number, number]; gap: [number, number]; share: number }> = {
  bump: { hz: [50, 260], decay: 0.017, after: [1, 2], gap: [0.06, 0.12], share: 0.5 },
  stop: { hz: [60, 420], decay: 0.015, after: [2, 3], gap: [0.035, 0.09], share: 0.6 },
  landing: { hz: [40, 190], decay: 0.028, after: [2, 3], gap: [0.05, 0.1], share: 0.55 },
};

/** Each knock is a dense burst of separate clicks, as the exhaust pops are (audio.ts): smooth noise sounds like cardboard. */
export function renderSuspension(out: Float32Array, rate: number, kind: SuspensionKind, random = Math.random) {
  const { hz, decay, after, gap, share } = KNOCKS[kind];
  const between = ([a, b]: [number, number]) => a + (b - a) * random();
  out.fill(0);
  let at = 0.001;
  let height = 1;
  for (let n = Math.round(between(after)); n >= 0; n--) {
    const fade = decay * between([0.75, 1.25]);
    for (let t = 0; t < fade * 6; t += 0.0001 + 0.0005 * random()) {
      const i = Math.round((at + t) * rate);
      if (i < out.length) out[i]! += (random() < 0.5 ? -1 : 1) * (0.3 + 0.7 * random()) * height * Math.min(1, t / 0.001) * Math.exp(-t / fade);
    }
    at += between(gap);
    height = share * between([0.6, 1.1]);
  }
  const low = 1 - Math.exp((-2 * Math.PI * hz[0]) / rate);
  const high = 1 - Math.exp((-2 * Math.PI * hz[1]) / rate);
  // The top falls off faster than one corner gives.
  const soft = 1 - Math.exp((-2 * Math.PI * hz[1] * 9) / rate);
  let top = 0, round = 0, bottom = 0, peak = 0;
  for (let i = 0; i < out.length; i++) {
    top += high * (out[i]! - top);
    round += soft * (top - round);
    bottom += low * (round - bottom);
    out[i] = (round - bottom) * Math.min(1, i / (rate * 0.001), (out.length - 1 - i) / (rate * 0.02));
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  for (let i = 0; i < out.length; i++) out[i]! /= peak;
}
