import type { Car } from './physics/car';
import { rng } from './physics/rng';
import { balance } from './soundView';

type Wheel = Pick<Car['wheels'][number], 'contact' | 'surface' | 'omega' | 'fz' | 'kappa' | 'tanAlpha'>;

// Relative tread speed keeps a spinning wheel audible at a standing start.
// At speed, use the tyre model's local slip so reversing and cornering work.
export function gravelSlip(w: Wheel, speed: number, radius: number) {
  const moving = Math.min(1, speed / 3);
  const slip = Math.min(1, Math.abs(w.kappa) * 2 + Math.abs(w.tanAlpha) * 2.5);
  const spin = Math.min(1, Math.max(0, Math.abs(w.omega) * radius - speed - 0.6) / 9);
  return moving * Math.max(0, slip - 0.15) + (1 - moving) * spin;
}

// Make room for the engine on a straight. Restore the spray when the
// driver lifts or slides, and leave low-speed launches alone.
export function gravelMix(speed: number, throttle: number, slip: number) {
  const cruise = Math.min(1, Math.max(0, (speed - 5) / 12));
  const grip = Math.min(1, Math.max(0, (0.32 - slip) / 0.28));
  return 1 - 0.5 * cruise * throttle * grip;
}

/** Sideways slide (m/s) at which a tyre starts to shovel gravel aside, and at which it throws all it can. */
const SHOVEL = [2, 5.75] as const;

/** How much gravel a wheel shovels aside (0-1), as the grains that show (GRAVEL_GRAINS in render/dust.ts): sliding counts more than spinning. */
export function shovelled(w: Wheel, speed: number, radius: number) {
  if (!w.contact || w.surface !== 'gravel' || w.fz <= 0) return 0;
  const slide = Math.hypot(0.4 * (w.omega * radius - speed), w.tanAlpha * Math.max(speed, 1.5));
  return Math.min(1, Math.max(0, (slide - SHOVEL[0]) / (SHOVEL[1] - SHOVEL[0])));
}

export interface Stone {
  kind: number;
  delay: number;
  pan: number;
  level: number;
  pitch: number;
}

// Integrate the rate in physics time. Each wheel has its own gaps and
// short patches of loose stones, independent of the physics random stream.
export class GravelWheel {
  private gap: number;
  private patch = 0;
  private density = 1;

  constructor(private random: () => number) {
    this.gap = -Math.log(1 - random());
  }

  step(w: Wheel, speed: number, radius: number, load: number, left: boolean, front: boolean, dt: number, density = 1): Stone | undefined {
    if (!w.contact || w.surface !== 'gravel' || load <= 0) return;
    const slip = gravelSlip(w, speed, radius);
    const roll = Math.min(1, Math.max(0, speed - 0.6) / 39.4);
    if (!roll && !slip) return;
    this.patch -= dt;
    if (this.patch <= 0) {
      this.patch = 0.08 + this.random() * 0.17;
      this.density = 0.35 + 1.3 * this.random();
    }
    const weight = Math.sqrt(Math.min(1.6, load));
    this.gap -= Math.min(10, roll * 4 + slip * 8) * weight * this.density * density * dt;
    if (this.gap > 0) return;
    this.gap -= Math.log(1 - this.random());
    const size = this.random();
    const kind = size < 0.57 ? 0 : size < 0.91 ? 1 : size < 0.945 ? 2 : 3;
    return {
      kind,
      delay: 0.01 + this.random() * 0.05,
      pan: (left ? -1 : 1) * (kind >= 2 ? 0.22 : 0.44 + this.random() * 0.15),
      level: (0.32 + this.random() * 0.68) * Math.sqrt(Math.min(1, roll + slip)) * weight,
      pitch: (front ? 1.06 : 0.91) * (0.85 + this.random() * 0.3),
    };
  }
}

/**
 * Fine grit, wheel arch and floor pan. A hit is a small shower: `grains` of them within `span` s, each `decay` s of noise
 * round `hz`, and under them the panel's dull `body` (Hz, level), dying in `ring` s.
 *
 * Fitted to a recording by the wheels of a car on a gravel road: there the stones have no edge at the top, where 1 ms
 * peaks at 6-14 kHz stand 14 dB over the median, and as much at 150-400 Hz as at 1 kHz. A single click with white noise
 * in its attack, as it was before, stood 18-20 dB over it and sounded like dry crackle.
 */
const materials = [
  { hz: 2300, grains: 12, span: 0.055, decay: 0.003, level: 0.34, body: [420, 0.25], ring: 0.012 },
  { hz: 1050, grains: 6, span: 0.03, decay: 0.006, level: 0.46, body: [260, 0.6], ring: 0.022 },
  { hz: 520, grains: 4, span: 0.022, decay: 0.012, level: 0.56, body: [165, 1], ring: 0.035 },
] as const;
/** Different showers per material, so the same one isn't heard over and over. */
const VARIANTS = 4;

/** One shower of a material, with its loudest sample at the material's level. */
export function renderStones(kind: number, rate: number, random: () => number): Float32Array<ArrayBuffer> {
  const { hz, grains, span, decay, level, body, ring } = materials[kind]!;
  const data = new Float32Array(Math.ceil(rate * (span + 6 * Math.max(decay, ring))));
  const force = new Float32Array(data.length);
  for (let g = 0; g < grains; g++) {
    // The first stone at once, the rest thinning out after it.
    const at = g ? span * random() ** 1.5 : 0;
    const size = (0.35 + 0.65 * random()) * (1 - (0.5 * at) / span);
    for (let i = Math.ceil(at * rate); i < data.length; i++) {
      const t = i / rate - at;
      if (t > 7 * decay) break;
      force[i]! += size * Math.min(1, t / 0.0008) * Math.exp(-t / decay);
    }
  }
  const pole = (freq: number) => 1 - Math.exp((-2 * Math.PI * freq) / rate);
  const top = pole(hz * 1.6), bottom = pole(hz * 0.55);
  let a = 0, b = 0, low = 0, peak = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    a += top * ((random() * 2 - 1) * force[i]! - a);
    b += top * (a - b);
    low += bottom * (b - low);
    const thud = body[1] * 0.25 * Math.min(1, t / 0.002) * Math.sin(2 * Math.PI * body[0] * t) * Math.exp(-t / ring);
    // Noise through so narrow a band is weaker the lower it lies.
    data[i] = (b - low) * Math.sqrt(1500 / hz) + thud;
    peak = Math.max(peak, Math.abs(data[i]!));
  }
  for (let i = 0; i < data.length; i++) data[i]! *= level / peak;
  return data;
}

/**
 * What a slide shovels aside, raining on the car and the road: `stones` a second in each ear, of grit and every `coarse`th
 * for the wheel arch, so that 1-6 kHz follows the roar of a sliding tyre at 750 Hz. Number and level set by ear in the game:
 * four times as many, 4 dB louder each, had the spectrum of a recording by the wheels.
 */
const SHOWER = { seconds: 4, stones: 40, coarse: 5, level: 0.5 };

export class GravelSound {
  private shower: GainNode;
  private showerSide: StereoPannerNode;
  private wheels: GravelWheel[];
  // Cached per audio frame so the physics-rate stone generator needs no map lookups.
  readonly density = [1, 1, 1, 1];
  /** Per kind of stone (Stone.kind), its variants. */
  private buffers: AudioBuffer[][];
  private slots: { gain: GainNode; pan: StereoPannerNode; until: number; source?: AudioBufferSourceNode }[] = [];

  constructor(private ctx: AudioContext, output: AudioNode) {
    const seed = Math.floor(Math.random() * 0xffffffff);
    this.wheels = [0, 1, 2, 3].map(i => new GravelWheel(rng(seed + i * 7919)));
    const rain = ctx.createBuffer(2, ctx.sampleRate * SHOWER.seconds, ctx.sampleRate);
    for (const c of [0, 1]) {
      const data = rain.getChannelData(c);
      const showers = [0, 1].map((kind) => Array.from({ length: VARIANTS }, () => renderStones(kind, ctx.sampleRate, Math.random)));
      for (let n = 0; n < SHOWER.stones * SHOWER.seconds; n++) {
        const hit = showers[n % SHOWER.coarse ? 0 : 1]![Math.floor(Math.random() * VARIANTS)]!;
        const at = Math.floor(Math.random() * data.length);
        const size = 0.3 + 0.7 * Math.random() ** 2;
        // Round the end to the start, so the loop has no seam.
        for (let i = 0; i < hit.length; i++) data[(at + i) % data.length]! += size * hit[i]!;
      }
    }
    const raining = ctx.createBufferSource();
    raining.buffer = rain;
    raining.loop = true;
    this.shower = ctx.createGain();
    this.shower.gain.value = 0;
    this.showerSide = ctx.createStereoPanner();
    raining.connect(this.shower).connect(this.showerSide).connect(output);
    raining.start();
    const buffers = (kind: number) =>
      Array.from({ length: VARIANTS }, () => {
        const data = renderStones(kind, ctx.sampleRate, Math.random);
        const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
        buffer.copyToChannel(data, 0);
        return buffer;
      });
    // Only the largest stones set the sheet metal ringing: the floor's hit with
    // short, inharmonic modes of the flexing panel.
    const plates = buffers(2);
    for (const plate of plates) {
      const data = plate.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / ctx.sampleRate;
        const phase = 2 * Math.PI * t;
        const flex = 0.19 * Math.sin(phase * 387) + 0.14 * Math.sin(phase * 681);
        const ring = 0.17 * Math.sin(phase * 1187) + 0.12 * Math.sin(phase * 1930);
        const envelope = Math.min(1, t / 0.0015, (data.length - 1 - i) / (ctx.sampleRate * 0.012));
        data[i]! += envelope * (flex * Math.exp(-t / 0.021) + ring * Math.exp(-t / 0.014));
      }
    }
    this.buffers = [buffers(0), buffers(1), buffers(2), plates];
    for (let i = 0; i < 12; i++) {
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      gain.connect(pan).connect(output);
      this.slots.push({ gain, pan, until: 0 });
    }
  }

  reset() {
    this.density.fill(1);
    for (const slot of this.slots) {
      slot.source?.stop();
      slot.source = undefined;
      slot.until = 0;
    }
  }

  /** Called once per frame. */
  update(car: Car, on: boolean) {
    const t = this.ctx.currentTime;
    const sides = [0, 0];
    if (on) car.wheels.forEach((w, i) => (sides[car.params.wheels[i]!.left ? 0 : 1]! += shovelled(w, car.speed, car.params.wheelRadius) * this.density[i]!));
    const [left, right] = sides as [number, number];
    if (left + right) this.showerSide.pan.setTargetAtTime(balance(left, right), t, 0.05);
    // Four wheels are twice as loud as one.
    this.shower.gain.setTargetAtTime(Math.sqrt((left + right) / 4) * SHOWER.level, t, 0.04);
  }

  step(car: Car, dt: number) {
    const p = car.params;
    for (let i = 0; i < car.wheels.length; i++) {
      const w = car.wheels[i]!;
      const def = p.wheels[i]!;
      const hit = this.wheels[i]!.step(w, car.speed, p.wheelRadius, 4 * w.fz / (p.mass * 9.81), def.left, def.front, dt, this.density[i]);
      if (!hit) continue;
      const now = this.ctx.currentTime;
      const slot = this.slots.find(s => s.until <= now);
      if (!slot) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers[hit.kind]![Math.floor(Math.random() * VARIANTS)]!;
      src.playbackRate.value = hit.pitch;
      slot.gain.gain.setValueAtTime(hit.level, now);
      slot.pan.pan.setValueAtTime(hit.pan, now);
      src.connect(slot.gain);
      slot.source = src;
      slot.until = now + hit.delay + src.buffer.duration / hit.pitch;
      src.start(now + hit.delay);
    }
  }
}
