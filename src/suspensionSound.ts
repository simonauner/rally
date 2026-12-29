import type { Car } from './physics/car';

// Compression in m/s, peak wheel load in multiples of static corner weight.
// Spring and damper settings already affect both through the physics model.
export function landingStrength(name: string, compression: number, load: number) {
  const severity = Math.min(1, (0.7 * Math.max(0, compression - 0.6) + 0.3 * Math.max(0, load - 1)) / 5.5);
  // Cabin mix by model family. A severe impact comes through in every car.
  const cabin = name.startsWith('Kvarn ') ? 1 : name.endsWith(' Rally') ? 0.55
    : /^(Ljung|Nami|Corbeau) /.test(name) ? 0.85 : /^(Bayern|Kaze) /.test(name) ? 0.75 : 0.65;
  return (0.05 + 0.95 * severity ** 1.5) * (cabin + (1 - cabin) * severity ** 2);
}

// Sample at the physics rate. Group both wheels' load peaks into one impact.
// Bottoming out has no sound of its own: it never sounded right.
export class LandingDetector {
  private lengths = new Float64Array(4);
  private ready = false;
  private air = 0;
  private peakSpeed = 0;
  private peakLoad = 0;
  private quiet = 0;
  private collect = 0;
  private pending = false;

  reset() {
    this.ready = this.pending = false;
    this.air = this.quiet = this.collect = 0;
  }

  /** How hard the car landed (0-1), once its load has peaked. */
  step({ wheels, params }: Pick<Car, 'wheels' | 'params'>, dt: number, groundImpact: boolean): number | undefined {
    this.quiet -= dt;
    let contacts = 0, load = 0, compression = 0;
    for (const [i, w] of wheels.entries()) {
      const speed = this.ready ? (this.lengths[i]! - w.length) / dt : 0;
      this.lengths[i] = w.length;
      if (!w.contact) continue;
      contacts++;
      const force = w.fz * 4 / (params.mass * 9.81);
      load = Math.max(load, force);
      if (force >= 1.055) compression = Math.max(compression, speed);
    }
    if (!this.ready || groundImpact) {
      this.ready = true;
      this.pending = false;
      this.quiet = groundImpact ? 0.17 : 0.15;
      this.air = 0;
      return;
    }
    const flight = this.air;
    this.air = contacts ? 0 : this.air + dt;
    if (this.quiet > 0) return;

    if (contacts && flight >= 0.07) {
      this.pending = true;
      this.peakSpeed = this.peakLoad = 0;
      this.collect = 0.055;
    }
    if (!this.pending) return;
    this.peakSpeed = Math.max(this.peakSpeed, compression);
    this.peakLoad = Math.max(this.peakLoad, load);
    this.collect -= dt;
    if (this.collect > 0) return;
    this.pending = false;
    this.quiet = 0.4;
    return landingStrength(params.name, this.peakSpeed, this.peakLoad);
  }
}

export const SUSPENSION_SECONDS = 0.46;

// The onboard landing at 2:47 has a broad bass swell with the body answering
// around 200–300 and 500–700 Hz. A small bump takes up less travel, sooner.
function compression(out: Float32Array, rate: number, random: () => number, landing: boolean) {
  const scale = 0.9 + random() * 0.2;
  const speed = (landing ? 1 : 1.24) * (0.9 + 0.2 * random());
  const mode = (hz: number, q: number) => resonance(rate, hz * scale, q);
  const tyre = mode(72, 1.6), floor = mode(238, 4), dash = mode(510, 7);
  const shell = mode(680, 11), strut = mode(786, 12), grain = mode(1690, 3.3);
  const drag = mode(37, 1.25);
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const t = speed * i / rate;
    const x = 2 * random() - 1;
    const load = Math.exp(-Math.abs(t - 0.091) / (t < 0.091 ? 0.038 : 0.064));
    const flex = Math.min(1, t / 0.052) * Math.exp(-Math.max(0, t - 0.105) / 0.063);
    const release = Math.exp(-Math.abs(t - 0.15) / 0.058);
    const rough = Math.min(1.7, Math.abs(drag(x)) + 0.54);
    const rumble = tyre(x) * load + 0.39 * floor(x) * release;
    const scrape = (0.23 * dash(x) + 0.23 * shell(x) + 0.16 * strut(x) + 0.17 * grain(x)) * rough * flex;
    out[i] = Math.tanh(0.45 * (rumble + scrape)) * Math.min(1, t / 0.016, (out.length - 1 - i) / (0.04 * rate));
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  for (let i = 0; i < out.length; i++) out[i]! /= peak;
}

export function renderKnock(out: Float32Array, rate: number, random = Math.random) {
  compression(out, rate, random, false);
}

export function renderLanding(out: Float32Array, rate: number, random = Math.random) {
  compression(out, rate, random, true);
}

// Damped mode with the same noise power at different pitches and sample rates.
function resonance(rate: number, hz: number, q: number) {
  const w = 2 * Math.PI * hz / rate;
  const r = Math.exp(-w / (2 * q));
  const a = 2 * r * Math.cos(w), b = -r * r;
  const gain = Math.sqrt(1 - r * r) * Math.sin(w) * 2;
  let y = 0, z = 0;
  return (x: number) => {
    const next = a * y + b * z + x;
    z = y;
    y = next;
    return y * gain;
  };
}
