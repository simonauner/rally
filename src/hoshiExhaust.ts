import { EXHAUST_RATE, finish, launchTrim, limiterCuts, noiseSource, strike, type Hit, type Spectrum } from './exhaustSynthesis';

export const HOSHI_RATE = EXHAUST_RATE;
const ms = HOSHI_RATE / 1000;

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

export function renderHoshiExhaust() {
  const random = noiseSource(205);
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
  finish(launch, 0.1);
  return { launch, bangs, cuts: limiterCuts(launch.length, launchHits, 0.54) };
}
