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

// One compression, not a series of separate knocks. The tyre makes contact
// before the chassis takes the load.
const LANDING = { rise: 0.032, decay: 0.098, weight: 1.22, bite: 0.49, settle: 0.37 };

export function renderLanding(out: Float32Array, rate: number, random = Math.random) {
  const { rise, decay, weight, bite, settle } = LANDING;
  const scale = 0.92 + 0.16 * random();
  const corner = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz * scale / rate);
  const a = corner(1450), b = corner(390), c = corner(155), d = corner(38);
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
