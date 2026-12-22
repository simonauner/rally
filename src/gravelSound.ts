import type { Car } from './physics/car';
import { rng } from './physics/rng';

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

  step(w: Wheel, speed: number, radius: number, load: number, left: boolean, front: boolean, dt: number): Stone | undefined {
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
    this.gap -= Math.min(10, roll * 4 + slip * 8) * weight * this.density * dt;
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

// Fine grit, wheel arch and floor pan. A short spray of grit excites a
// broad resonance. Reuse the buffers with different playback rates.
const materials = [
  { hz: 4750, decay: 0.003, level: 0.34 },
  { hz: 1460, decay: 0.007, level: 0.46 },
  { hz: 530, decay: 0.014, level: 0.56 },
];

export class GravelSound {
  private wheels: GravelWheel[];
  private buffers: AudioBuffer[];
  private slots: { gain: GainNode; pan: StereoPannerNode; until: number; source?: AudioBufferSourceNode }[] = [];

  constructor(private ctx: AudioContext, output: AudioNode) {
    const seed = Math.floor(Math.random() * 0xffffffff);
    this.wheels = [0, 1, 2, 3].map(i => new GravelWheel(rng(seed + i * 7919)));
    this.buffers = materials.map(({ hz, decay, level }) => {
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * decay * 6), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      const filter = (freq: number) => 1 - Math.exp(-2 * Math.PI * freq / ctx.sampleRate);
      const top = filter(hz * 1.8);
      const bottom = filter(hz * 0.62);
      let high = 0, low = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / ctx.sampleRate;
        const x = Math.random() * 2 - 1;
        high += top * (x - high);
        low += bottom * (high - low);
        const ring = 0.32 * Math.sin(2 * Math.PI * hz * t) * Math.exp(-1.9 * t / decay);
        const burst = 0.72 * Math.exp(-t / 0.0015) + 0.48 * Math.exp(-Math.abs(t - decay * 0.8) / 0.0007);
        const shell = (high - low) * Math.sqrt(14000 / hz) * Math.exp(-t / decay);
        data[i] = level * Math.min(1, t / 0.00032) * Math.tanh(shell + ring + x * burst);
      }
      return buffer;
    });
    // Only the largest stones set the sheet metal ringing. Keep the same
    // floor impact and add short, inharmonic modes of the flexing panel.
    const floor = this.buffers[2]!;
    const plate = ctx.createBuffer(1, floor.length, ctx.sampleRate);
    const data = plate.getChannelData(0);
    data.set(floor.getChannelData(0));
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate;
      const phase = 2 * Math.PI * t;
      const flex = 0.19 * Math.sin(phase * 387) + 0.14 * Math.sin(phase * 681);
      const ring = 0.17 * Math.sin(phase * 1187) + 0.12 * Math.sin(phase * 1930);
      const envelope = Math.min(1, t / 0.0015, (data.length - 1 - i) / (ctx.sampleRate * 0.012));
      data[i] += envelope * (flex * Math.exp(-t / 0.021) + ring * Math.exp(-t / 0.014));
    }
    this.buffers.push(plate);
    for (let i = 0; i < 12; i++) {
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      gain.connect(pan).connect(output);
      this.slots.push({ gain, pan, until: 0 });
    }
  }

  reset() {
    for (const slot of this.slots) {
      slot.source?.stop();
      slot.source = undefined;
      slot.until = 0;
    }
  }

  step(car: Car, dt: number) {
    const p = car.params;
    for (let i = 0; i < car.wheels.length; i++) {
      const w = car.wheels[i]!;
      const def = p.wheels[i]!;
      const hit = this.wheels[i]!.step(w, car.speed, p.wheelRadius, 4 * w.fz / (p.mass * 9.81), def.left, def.front, dt);
      if (!hit) continue;
      const now = this.ctx.currentTime;
      const slot = this.slots.find(s => s.until <= now);
      if (!slot) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers[hit.kind]!;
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
