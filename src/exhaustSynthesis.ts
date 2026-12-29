// Fixed synthesis rate. Web Audio resamples the buffers to the device rate on playback.
export const EXHAUST_RATE = 32000;
const ms = EXHAUST_RATE / 1000;
const bands = [100, 200, 400, 800, 1600, 3200, 6400] as const;
// Correct for overlapping resonances.
const bangTrim = [1, -1, -1.5, -3, -1.5, -2, -6] as const;
export const launchTrim = [2, -1, -5, -4, 0, 1, -5] as const;
export type Spectrum = readonly [number, number, number, number, number, number, number];
export type Hit = {
  db: Spectrum;
  decay: number;
  secondMs?: number;
  echo?: [delayMs: number, strength: number];
};

/** Excite seven damped resonances with a pressure impulse and turbulent noise. Each band
 * gets its own attack and decay. The low thump builds after the much faster high crack. */
export function strike(out: Float32Array, start: number, length: number, hit: Hit, level: number, random: () => number, trim: Spectrum = bangTrim) {
  const wave = new Float32Array(length);
  for (const [j, hz] of bands.entries()) {
    const angle = 2 * Math.PI * hz / EXHAUST_RATE;
    const r = Math.exp(-angle * 0.32);
    const a = 2 * r * Math.cos(angle);
    const b = r * r;
    const second = j >= 3 && hit.secondMs ? hit.secondMs * ms : 0;
    const decay = 0.1 ** (1 / (ms * hit.decay * (second ? 0.52 : j < 2 ? 0.8 : 1)));
    const attack = Math.min(7 * ms, EXHAUST_RATE / hz);
    let y1 = 0, y2 = 0, z1 = 0, z2 = 0, envelope = 1, energy = 0;
    for (let i = 0; i < length; i++) {
      const excitation = i === 0 ? 0.8 / Math.sqrt(angle) : 2 * random() - 1;
      const y = excitation + a * y1 - b * y2;
      // Difference rejects DC and keeps each resonator in its own band.
      const z = (y - y2) + a * z1 - b * z2;
      const sample = (z - z2) * envelope * Math.min(1, i / attack);
      z2 = z1;
      z1 = z;
      wave[i] = sample;
      if (i < 22 * ms) energy += sample * sample;
      envelope *= decay;
      y2 = y1;
      y1 = y;
    }
    const gain = level * 10 ** ((hit.db[j]! + trim[j]!) / 20) * Math.sqrt(22 * ms / energy);
    for (let i = 0; i < length; i++) {
      const crack = second && i >= second ? wave[i - second]! * 0.83 : 0;
      out[start + i] += (wave[i]! + crack) * gain;
    }
  }
}

export function finish(x: Float32Array, rms: number) {
  let power = 0;
  for (const v of x) power += v * v;
  const gain = rms * Math.sqrt(x.length / power);
  for (let i = 0; i < x.length; i++) {
    const fade = Math.min(1, i / ms, (x.length - 1 - i) / (10 * ms));
    x[i] = fade * Math.tanh(x[i]! * gain);
  }
}

// Independent of the physics and the other audio effects.
export function noiseSource(seed: number) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// Three shift sounds followed by five overrun sounds. Each slot ends in silence.
export const SHIFT_HITS = 3;
export const TOTAL_HITS = 8;

// Negative modulation of the running engine's gain. Recover at each measured
// firing, then cut progressively until the next one, including across the seam.
export function limiterCuts(length: number, hits: readonly [number, ...unknown[]][], depth: number) {
  const cuts = new Float32Array(length);
  for (let j = 0; j < hits.length; j++) {
    const start = hits[j]![0] * ms;
    const end = hits[j + 1] ? hits[j + 1]![0] * ms : length + hits[0]![0] * ms;
    for (let i = start; i < end; i++) {
      const phase = (i - start) / (end - start);
      cuts[i % length] = -depth * Math.sin(Math.PI * phase) ** 2;
    }
  }
  return cuts;
}
