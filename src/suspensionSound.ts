import type { Car } from './physics/car';

export type SuspensionKind = 'stop' | 'landing';
export interface SuspensionHit {
  kind: SuspensionKind;
  strength: number;
  pan: number;
}

// Compression in m/s, peak wheel load in multiples of static corner weight.
// Spring and damper settings already affect both through the physics model.
export function landingStrength(name: string, compression: number, load: number) {
  const severity = Math.min(1, (0.7 * Math.max(0, compression - 0.6) + 0.3 * Math.max(0, load - 1)) / 5.5);
  // Cabin mix by model family. A severe impact comes through in every car.
  const cabin = name.startsWith('Kvarn ') ? 1 : name.endsWith(' Rally') ? 0.55
    : /^(Ljung|Nami|Corbeau) /.test(name) ? 0.85 : /^(Bayern|Kaze) /.test(name) ? 0.75 : 0.65;
  return (0.05 + 0.95 * severity ** 1.5) * (cabin + (1 - cabin) * severity ** 2);
}

// Sample at the physics rate. Group both wheels' load peaks into one impact,
// allowing the bump stops to engage a few steps past initial contact.
export class SuspensionDetector {
  private lengths = new Float64Array(4);
  private ready = false;
  private air = 0;
  private peakSpeed = 0;
  private peakLoad = 0;
  private quiet = 0;
  private collect = 0;
  private pending?: SuspensionHit;

  reset() {
    this.ready = false;
    this.air = this.quiet = this.collect = 0;
    this.pending = undefined;
  }

  step(car: Car, dt: number, groundImpact: boolean): SuspensionHit | undefined {
    const { wheels, params } = car;
    const { minLen, maxLen } = params.susp;
    this.quiet -= dt;
    let contacts = 0, hardest = 0, pan = 0, load = 0, compression = 0;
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
      compression = Math.max(compression, speed);
      const severity = speed * Math.min(2, force / 1.5);
      if (severity > hardest) {
        hardest = severity;
        pan = def.left ? -0.32 : 0.32;
      }
      if (w.length <= minLen + (maxLen - minLen) * 0.035 && force > 2) stop = true;
    }
    if (!this.ready || groundImpact) {
      this.ready = true;
      this.pending = undefined;
      this.quiet = groundImpact ? 0.17 : 0.15;
      this.air = 0;
      return;
    }
    const flight = this.air;
    this.air = contacts ? 0 : this.air + dt;
    if (this.quiet > 0) return;

    if (contacts && flight >= 0.07) {
      this.pending = { kind: 'landing', strength: 0, pan: 0 };
      this.peakSpeed = this.peakLoad = 0;
      this.collect = 0.055;
    }
    if (this.pending?.kind === 'landing') {
      this.peakSpeed = Math.max(this.peakSpeed, compression);
      this.peakLoad = Math.max(this.peakLoad, load);
    } else if (stop) {
      if (!this.pending) this.collect = 0.045;
      this.pending = { kind: 'stop', strength: Math.min(1, 0.64 + hardest / 5), pan };
    }
    if (this.pending) {
      this.collect -= dt;
      if (this.collect > 0) return;
      const hit = this.pending;
      if (hit.kind === 'landing') hit.strength = landingStrength(params.name, this.peakSpeed, this.peakLoad);
      this.pending = undefined;
      this.quiet = hit.kind === 'landing' ? 0.4 : 0.35;
      return hit;
    }
  }
}

export const SUSPENSION_SECONDS = 0.46;

// One compression, not a series of separate knocks. The tyre makes contact
// before the chassis takes the load. The stops have the shortest travel.
const IMPACTS = {
  stop:    { rise: 0.012, decay: 0.059, weight: 1.18, bite: 0.36, settle: 0.10 },
  landing: { rise: 0.032, decay: 0.098, weight: 1.22, bite: 0.49, settle: 0.37 },
};

export function renderSuspension(out: Float32Array, rate: number, kind: SuspensionKind, random = Math.random) {
  const { rise, decay, weight, bite, settle } = IMPACTS[kind];
  const scale = 0.92 + 0.16 * random();
  const corner = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz * scale / rate);
  const stop = kind === 'stop';
  const a = corner(stop ? 950 : 1450), b = corner(stop ? 280 : 390);
  const c = corner(stop ? 125 : 155), d = corner(38);
  let edge = 0, shell = 0, body = 0, floor = 0, peak = 0;
  const travel = rise * (0.85 + 0.3 * random());
  const release = decay * (0.9 + 0.2 * random());
  const flex = travel + 0.022 + 0.021 * random();
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    edge += a * (2 * random() - 1 - edge);
    shell += b * (edge - shell);
    body += c * (shell - body);
    floor += d * (body - floor);

    const load = Math.min(1, t / travel) * Math.exp(-Math.max(0, t - travel) / release);
    const contact = Math.min(1, t / 0.008) * Math.exp(-t / 0.029);
    // A heavily damped chassis response, broad enough to carry on small speakers.
    const phase = 2 * Math.PI * scale * t;
    const chassis = 0.42 * Math.sin(phase * 57) + 0.29 * Math.sin(phase * 91 + 0.6)
      + 0.22 * Math.sin(phase * 152) + 0.16 * Math.sin(phase * 231);
    const compression = weight * load * (chassis * Math.exp(-t / 0.068) + 5.2 * (body - floor));
    const tyre = (shell - body) * (1.65 * contact + 1.4 * load);
    // Brief creaks through the mounts, with no second low-frequency impact.
    const strain = Math.exp(-Math.abs(t - flex) / 0.017) + 0.54 * Math.exp(-Math.abs(t - flex * 1.89) / 0.024);
    const chatter = Math.exp(-Math.abs(t - flex - 0.018) / 0.004)
      + 0.65 * Math.exp(-Math.abs(t - flex * 1.89 - 0.02) / 0.006);
    const fittings = (edge - shell) * (bite * contact + settle * (strain + 1.8 * chatter))
      + settle * chatter * (0.25 * Math.sin(phase * 615) + 0.16 * Math.sin(phase * 937));
    const fade = Math.min(1, t / 0.003, (out.length - 1 - i) / (rate * 0.03));
    out[i] = fade * Math.tanh(compression + tyre + fittings);
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  for (let i = 0; i < out.length; i++) out[i]! /= peak;
}
