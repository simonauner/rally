import type { Car } from './physics/car';

export interface Knock {
  strength: number;
  pan: number;
}

/**
 * The body, from four seconds of a rally game's car coasting on a snowy road with its engine off and five more of it
 * running into a snowbank, heard from the driver's seat (third octaves, and levels every 50 ms).
 *
 * Snow under the car: level from 63 Hz to 3 kHz, 9 dB down at 4–5 kHz, 17 at 8 kHz and 26 at 12.5 kHz. It is never
 * even: every band goes up and down by 2.5–4 dB (standard deviation) as the snow comes loose in patches.
 *
 * Knocks: the road's bumps through the suspension, 10 dB more at 40–150 Hz for a tenth of a second.
 *
 * Whatever sets it off, the body answers at the same pitches, loudest at 535 Hz: `MODES` (Hz, level).
 */
const MODES = [[280, 0.35], [390, 0.3], [535, 1], [700, 0.4], [795, 0.28], [1075, 0.26], [1285, 0.24], [1480, 0.22], [1555, 0.2], [2150, 0.14], [2430, 0.12], [3015, 0.08]] as const;

/** One pole low-pass. */
function low(hz: number, rate: number) {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  let y = 0;
  return (x: number) => (y += a * (x - y));
}

/** The body answering at its own pitches, each about as loud for white noise as its level in MODES. */
function shell(rate: number, scale = 1) {
  const bank = MODES.map(([hz, level]) => {
    const w = (2 * Math.PI * hz * scale) / rate;
    // Q 14.
    const r = Math.exp(-w / 28);
    return { a: 2 * r * Math.cos(w), b: -r * r, gain: level * Math.sqrt(1 - r * r) * Math.sin(w) * 2, y: 0, z: 0 };
  });
  return (x: number) => {
    let sum = 0;
    for (const m of bank) {
      const y = m.a * m.y + m.b * m.z + x;
      m.z = m.y;
      m.y = y;
      sum += m.gain * y;
    }
    return sum;
  };
}

/** Pink noise: a third octave of it is as loud as any other. */
function pink(rate: number, random: () => number) {
  // Six low-passes an octave and a half apart, each as loud as the others.
  const poles = [40, 113, 320, 905, 2560, 7240].map((hz) => ({ pole: low(hz, rate), gain: Math.sqrt(rate / hz) }));
  return () => poles.reduce((sum, { pole, gain }) => sum + pole(2 * random() - 1) * gain, 0) / 10;
}

const normal = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

export const SNOW_SECONDS = 8;
/** `patch`: how much the snow's level varies (dB) and how long each patch lasts (s); `clods`: lumps against the floor a second. */
const SNOW = { patch: 3.6, seconds: [0.05, 0.25], clods: 45, top: 5800 };

/** Snow thrown against the underbody, to be looped; RMS 0.1. */
export function renderSnow(out: Float32Array, rate: number, random = Math.random) {
  const noise = pink(rate, random);
  const body = shell(rate);
  const tops = [1, 2, 3, 4].map(() => low(SNOW.top, rate));
  // The rumble and the hiss come and go each on their own.
  const patches = [0, 1].map(() => ({ left: 0, db: 0, ease: low(12, rate) }));
  const deep = low(110, rate);
  let clod = 0;
  let sum = 0;
  for (let i = 0; i < out.length; i++) {
    const [rumble, hiss] = patches.map((p) => {
      if ((p.left -= 1 / rate) <= 0) {
        p.left = SNOW.seconds[0]! + (SNOW.seconds[1]! - SNOW.seconds[0]!) * random();
        p.db = SNOW.patch * normal(random);
      }
      return 10 ** (p.ease(p.db) / 20);
    }) as [number, number];
    if (random() < SNOW.clods / rate) clod = 0.5 + 2.5 * random() ** 2;
    clod *= Math.exp(-1 / (0.004 * rate));
    const x = noise();
    const floor = deep(x) * 1.5;
    const spray = tops.reduce((y, top) => top(y), x - floor + clod * (2 * random() - 1));
    out[i] = floor * rumble + (spray + 0.08 * body(spray)) * hiss;
    sum += out[i]! ** 2;
  }
  const gain = 0.1 / Math.sqrt(sum / out.length);
  for (let i = 0; i < out.length; i++) out[i]! *= gain;
}

/** A knock, its peak at 1. */
export function renderKnock(out: Float32Array, rate: number, random = Math.random) {
  const body = shell(rate, 0.95 + 0.1 * random());
  const thud = [low(85, rate), low(85, rate)];
  const floor = low(35, rate);
  const [rise, fall] = [0.015 + 0.015 * random(), 0.05 + 0.02 * random()];
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const swell = t < rise ? t / rise : Math.exp((rise - t) / fall);
    const x = 2 * random() - 1;
    const deep = thud.reduce((y, l) => l(y), x);
    out[i] = 30 * (deep - floor(deep)) * swell + body(x * swell * 0.25);
    out[i]! *= Math.min(1, t / 0.003, (out.length - 1 - i) / (rate * 0.03));
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  for (let i = 0; i < out.length; i++) out[i]! /= peak;
}

/** A wheel kicked in this fast (m/s) knocks; `full` is as loud as it gets. */
const KICK = { from: 0.1, full: 0.5 };

/**
 * When the body knocks: from what the wheels do on the road, so a smooth road is quiet. The quick kicks of the bumps
 * are what is left of a wheel's stroke without the car rocking on its springs, slower than about 1 Hz.
 */
export class BodyNoise {
  private wheels = [0, 1, 2, 3].map(() => ({ length: 0, rock: 0, kick: 0, rising: false }));
  private ready = false;
  private air = false;
  /** Twice how hard the last knock was (m/s), dying away: right after one only a harder one is heard. */
  private heard = 0;

  reset() {
    this.ready = this.air = false;
    this.heard = 0;
    for (const w of this.wheels) w.rock = w.kick = 0;
  }

  step({ wheels, params }: Pick<Car, 'wheels' | 'params'>, dt: number): Knock | undefined {
    this.heard *= Math.exp(-dt / 0.4);
    // A landing has its own sound (suspensionSound.ts), so its first kick is not a knock as well.
    if (wheels.every((w) => !w.contact)) this.air = true;
    let hit: Knock | undefined;
    for (const [i, w] of wheels.entries()) {
      const was = this.wheels[i]!;
      const stroke = this.ready && w.contact ? (was.length - w.length) / dt : 0;
      const rock = was.rock + ((stroke - was.rock) * dt) / 0.15;
      const kick = stroke - rock;
      // At the top of the kick, when it has just begun to slow down.
      if (was.rising && kick < was.kick && was.kick >= KICK.from && was.kick > this.heard) {
        this.heard = 2 * was.kick;
        if (this.air) this.air = false;
        else hit ??= { strength: Math.min(1, 0.2 + (0.8 * (was.kick - KICK.from)) / (KICK.full - KICK.from)), pan: params.wheels[i]!.left ? -0.3 : 0.3 };
      }
      this.wheels[i] = { length: w.length, rock, kick, rising: kick > was.kick };
    }
    this.ready = true;
    return hit;
  }
}
