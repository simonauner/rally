import { CARS, type CarParams } from './physics/params';

// Works cars also have a dog box outside career mode, where fitted is absent.
const works = new Set(CARS.filter((m) => m.livery).map((m) => m.make().name));

// The synchronised boxes unload progressively and take up drive towards
// the end of the shift. A dog engagement hits during the torque cut.
const stock = { level: 0.51, cut: 0.53, release: 0.045, engage: 0.3, hard: false };
const race = { level: 0.53, cut: 0.42, release: 0.026, engage: 0.56, hard: false };
const dog = { level: 0.81, cut: 0.31, release: 0.015, engage: 0.37, hard: true };
const sequential = { level: 1, cut: 0.14, release: 0.018, engage: 0.4, hard: true };

export const shiftProfiles = { stock, gearbox: race, dogbox: dog, sequential };

export function shiftProfile({ name, fitted }: Pick<CarParams, 'name' | 'fitted'>) {
  if (fitted?.some((id) => ['sequential', 'sequential1', 'sequential2'].includes(id))) return sequential;
  if (fitted?.some((id) => id === 'dogbox' || id === 'dogbox1') || works.has(name)) return dog;
  return fitted?.includes('gearbox') ? race : stock;
}

export function forwardShift(from: number, to: number) {
  return from > 0 && to > 0 && from !== to;
}

// The mount flexes under the returning torque. A heavily damped, falling
// resonance provides the weight, with a much shorter burst from the dogs.
export function renderShift(out: Float32Array, rate: number, profile: ReturnType<typeof shiftProfile>, load: number, down: boolean) {
  if (profile === stock) return manualClunk(out, rate, load, down);
  if (profile === sequential) return sequentialClunk(out, rate, load, down);
  const { hard, level } = profile;
  const strength = level * (0.65 + 0.35 * load);
  const pitch = (down ? 0.93 : 1) * (0.97 + Math.random() * 0.06);
  const filter = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz / rate);
  const top = filter(hard ? 2100 : 650);
  const bottom = filter(340);
  let high = 0, low = 0, phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    high += top * (2 * Math.random() - 1 - high);
    low += bottom * (high - low);
    const attack = Math.min(1, t / (hard ? 0.005 : 0.014));
    const tail = Math.exp(-Math.max(0, t - (hard ? 0.024 : 0.012)) / 0.021);
    const fade = Math.min(1, (out.length - 1 - i) / (rate * 0.012));
    phase += 2 * Math.PI * pitch * (65 + (hard ? 130 : 70) * Math.exp(-t / 0.012)) / rate;
    const mount = Math.sin(phase) * (hard ? 0.46 : 0.36) + low * 1.65;
    const metal = (high - low) * (hard ? 0.87 : 0.36) * Math.exp(-Math.max(0, t - 0.018) / 0.009);
    out[i] = fade * attack * tail * Math.tanh(strength * (mount + metal));
  }
}

// A loaded gearset takes up lash, then rebounds against the housing.
// Keep the casing audible through the engine's return without a sharp leading click.
function sequentialClunk(out: Float32Array, rate: number, load: number, down: boolean) {
  const pitch = (down ? 0.93 : 1) * (0.97 + Math.random() * 0.06);
  const k = 1 - Math.exp(-2 * Math.PI * 1450 / rate);
  const strength = 0.72 + 0.28 * load;
  let noise = 0, body = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const phase = 2 * Math.PI * t * pitch;
    noise += k * (2 * Math.random() - 1 - noise);
    body += k * (noise - body);
    const rebound = Math.max(0, t - 0.023);
    const contact = Math.exp(-t / 0.018) + 0.8 * (1 - Math.exp(-rebound / 0.002)) * Math.exp(-rebound / 0.014);
    const mount = Math.sin(phase * 137) + 0.55 * Math.sin(phase * 213);
    const casing = 0.42 * Math.sin(phase * 518) + 0.29 * Math.sin(phase * 747);
    const envelope = Math.min(1, t / 0.004, (out.length - 1 - i) / (rate * 0.012));
    const weight = mount * Math.exp(-Math.max(0, t - 0.022) / 0.019);
    out[i] = envelope * Math.tanh(strength * (0.73 * weight + contact * (casing + 2.3 * body)));
  }
}

// A light selector movement followed by the sleeve seating in the next gear.
// Keep both contacts inside the interruption, including on a faster downshift.
function manualClunk(out: Float32Array, rate: number, load: number, down: boolean) {
  const gap = (down ? 0.039 : 0.046) + 0.004 * Math.random();
  const pitch = (down ? 0.93 : 1) * (0.97 + 0.06 * Math.random());
  const filter = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz * pitch / rate);
  const bright = filter(1850), mid = filter(850), bass = filter(280);
  let edge = 0, shell = 0, mount = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const seat = Math.max(0, t - gap);
    edge += bright * (2 * Math.random() - 1 - edge);
    shell += mid * (edge - shell);
    mount += bass * (shell - mount);
    const lever = Math.min(1, t / 0.010) * Math.exp(-t / 0.016);
    const lock = Math.min(1, seat / 0.007) * Math.exp(-seat / 0.015);
    const phase = 2 * Math.PI * pitch * seat;
    const thump = (Math.sin(phase * 152) + 0.43 * Math.sin(phase * 263)) * Math.min(1, seat / 0.005) * Math.exp(-seat / 0.02);
    const metal = (edge - shell) * (0.52 * lever + 0.35 * lock);
    const housing = (shell + 1.8 * mount) * (1.35 * lever + 1.8 * lock);
    const linkage = 0.32 * lever * Math.sin(2 * Math.PI * pitch * 384 * t)
      + 0.42 * lock * Math.sin(phase * 545);
    const fade = Math.min(1, (out.length - 1 - i) / (rate * 0.018));
    out[i] = fade * stock.level * Math.tanh(metal + housing + linkage + (0.44 + 0.35 * load) * thump);
  }
}
