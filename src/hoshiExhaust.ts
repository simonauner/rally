// Fixed synthesis rate. Web Audio resamples the buffers to the device rate on playback.
export const HOSHI_RATE = 32000;
const ms = HOSHI_RATE / 1000;
const bands = [100, 200, 400, 800, 1600, 3200, 6400] as const;
// Correct for overlapping resonances and the additional low motor tone on the line.
const bangTrim = [1, -1, -1.5, -3, -1.5, -2, -6] as const;
const launchTrim = [-1, -1, -1, 0, 2, 3, -5] as const;
type Spectrum = readonly [number, number, number, number, number, number, number];
type Hit = {
  db: Spectrum;
  decay: number;
  secondMs?: number;
  echo?: [delayMs: number, strength: number];
};

// Octave levels (dB RMS over the attack) and approximate time to lose 20 dB (ms).
// Measured on isolated grp-a.wav hits after the same bass/treble balance as the local preview.
// Shifts at 143.368, 56.558 and 42.098 s, then overrun at 58.768, 60.586, 61.572, 163.940 and 43.162 s.
const hits: Hit[] = [
  { db: [-17, -16, -18, -22, -25, -28, -37], decay: 73 },
  { db: [-18, -16, -17, -23, -28, -33, -43], decay: 65 },
  { db: [-17, -20, -17, -21, -21, -23, -35], decay: 60 },
  { db: [-19, -18, -18, -21, -22, -29, -42], decay: 82, echo: [39, 0.41] },
  { db: [-18, -16, -18, -28, -27, -37, -51], decay: 48, echo: [40, 0.64] },
  { db: [-18, -18, -16, -22, -30, -38, -50], decay: 79 },
  { db: [-21, -18, -19, -26, -27, -32, -44], decay: 57, echo: [30, 0.78] },
  { db: [-23, -22, -16, -20, -24, -30, -41], decay: 64, echo: [76, 0.45] },
];

// Times relative to 7.015 s. Preserve the irregular gaps and changes of intensity on the line.
// Onset, decay and delay of the second crack (ms, zero for a single), then the first 22 ms in dB.
const launchHits: [number, number, number, Spectrum][] = [
  [  36, 44,  0, [-23, -20, -21, -26, -30, -33, -46]],
  [ 109, 82, 24, [-23, -20, -22, -28, -37, -37, -47]],
  [ 186, 65, 19, [-23, -21, -23, -32, -35, -34, -46]],
  [ 278, 61,  0, [-24, -21, -26, -30, -38, -34, -48]],
  [ 335, 69,  0, [-25, -22, -25, -29, -38, -38, -49]],
  [ 415, 82, 18, [-26, -22, -25, -32, -37, -35, -50]],
  [ 490, 82, 24, [-25, -23, -24, -32, -38, -34, -47]],
  [ 574, 82, 18, [-25, -22, -24, -33, -36, -33, -47]],
  [ 628, 82, 18, [-24, -23, -25, -32, -35, -34, -49]],
  [ 686, 82,  0, [-24, -25, -26, -33, -38, -40, -49]],
  [ 723, 79, 18, [-23, -22, -24, -34, -38, -36, -48]],
  [ 800, 71,  0, [-24, -22, -24, -33, -38, -40, -51]],
  [ 875, 82, 24, [-30, -26, -29, -36, -44, -44, -54]],
  [ 958, 82, 23, [-27, -25, -27, -34, -39, -38, -52]],
  [1038, 82, 18, [-27, -24, -24, -32, -39, -36, -49]],
  [1116, 82, 18, [-25, -23, -24, -31, -38, -36, -48]],
  [1192, 67,  0, [-26, -23, -25, -33, -38, -39, -48]],
  [1295, 67,  0, [-25, -21, -27, -36, -41, -41, -49]],
  [1356, 82, 24, [-27, -25, -26, -32, -39, -38, -46]],
  [1440, 82, 24, [-27, -25, -26, -31, -40, -39, -48]],
  [1524, 82, 21, [-31, -26, -28, -38, -42, -37, -51]],
  [1606, 74, 24, [-27, -25, -28, -33, -38, -35, -48]],
  [1714, 54,  0, [-26, -22, -27, -38, -38, -35, -48]],
  [1782, 82, 18, [-27, -25, -26, -33, -38, -38, -47]],
  [1868, 82, 24, [-28, -24, -27, -34, -43, -41, -50]],
];

/** Excite seven damped resonances with a pressure impulse and turbulent noise. Each band
 * gets its own attack and decay. The low thump builds after the much faster high crack. */
function strike(out: Float32Array, start: number, length: number, hit: Hit, level: number, random: () => number, trim: Spectrum = bangTrim) {
  const wave = new Float32Array(length);
  for (const [j, hz] of bands.entries()) {
    const angle = 2 * Math.PI * hz / HOSHI_RATE;
    const r = Math.exp(-angle * 0.32);
    const a = 2 * r * Math.cos(angle);
    const b = r * r;
    const second = j >= 3 && hit.secondMs ? hit.secondMs * ms : 0;
    const decay = 0.1 ** (1 / (ms * hit.decay * (second ? 0.52 : j < 2 ? 0.8 : 1)));
    const attack = Math.min(7 * ms, HOSHI_RATE / hz);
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

function finish(x: Float32Array, rms: number) {
  let power = 0;
  for (const v of x) power += v * v;
  const gain = rms * Math.sqrt(x.length / power);
  for (let i = 0; i < x.length; i++) {
    const fade = Math.min(1, i / ms, (x.length - 1 - i) / (10 * ms));
    x[i] = fade * Math.tanh(x[i]! * gain);
  }
}

export function renderHoshiExhaust() {
  // A repeatable noise source independent of the game's random sequence.
  let seed = 205;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const slot = 240 * ms;
  const bangs = new Float32Array(slot * hits.length);
  for (const [i, hit] of hits.entries()) {
    const x = bangs.subarray(i * slot, (i + 1) * slot);
    strike(x, 0, slot, hit, 1, random);
    if (hit.echo) {
      const delay = hit.echo[0] * ms;
      strike(x, delay, slot - delay, hit, hit.echo[1], random);
    }
    finish(x, 0.108);
  }

  const launch = new Float32Array(1940 * ms);
  for (const [time, decay, secondMs, db] of launchHits) {
    const start = time * ms;
    strike(launch, start, Math.min(120 * ms, launch.length - start), { db, decay, secondMs }, 1, random, launchTrim);
  }
  // Firing harmonics continue through the cuts, with a slight sag halfway through the hold.
  let phase = 0;
  for (let i = 0; i < launch.length; i++) {
    const t = i / HOSHI_RATE;
    phase += (52 - 4 * Math.max(0, 1 - Math.abs(t - 1.35) * 4)) * 2 * Math.PI / HOSHI_RATE;
    launch[i] += 0.042 * Math.sin(2 * phase) + 0.059 * Math.sin(3 * phase) + 0.084 * Math.sin(5 * phase) + 0.032 * Math.sin(9 * phase);
  }
  finish(launch, 0.1);
  return { launch, bangs };
}
