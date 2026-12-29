import { EXHAUST_RATE, noiseSource, TOTAL_HITS } from './exhaustSynthesis';

// The shorter WRC reports at 93.44, 140.86 and 194.09 s have a sharp leading edge.
// Relative level of the front, body and spray, time to the crest and decay in ms.
const short = [1.12, 0.88, 0.76, 11, 58] as const;
const full = [1.04, 0.83, 0.92, 9, 94] as const;
const reports = [
  // Shifts follow the second and third reports on the standard lift, with fresh noise.
  full,
  [1.08, 0.85, 0.84, 10, 76],
  short,
  [1.24, 0.86, 0.98, 19, 85],
  [1.16, 0.93, 0.8, 6, 79],
  [1.09, 0.75, 1.0, 26, 53],
  short,
  full,
] as const;

// Target the level of the lift at 12.20 and 12.36 s without changing the overrun tail.
export function corbeauBangGain(shift: boolean, size: number) {
  return shift ? 1.2 * Math.sqrt(size) : 2.55 * size;
}

export function renderCorbeauBangs() {
  const ms = EXHAUST_RATE / 1000;
  const slot = 240 * ms;
  const random = noiseSource(206);
  const out = new Float32Array(slot * TOTAL_HITS);
  for (const [j, [front, body, spray, crest, decay]] of reports.entries()) {
    // Broad overlapping bands with no tuned ringing. The pressure transient
    // returns through zero before the air noise reaches its maximum.
    let weight = 0, bodyLow = 0, washLow = 0, slow = 0, bass = 0, mid = 0, treble = 0, air = 0;
    for (let i = 0; i < slot; i++) {
      const t = i / ms;
      const noise = random() + random() + random() - 1.5;
      slow += 0.016 * (weight - slow);
      bass += 0.082 * (noise - bass);
      mid += 0.29 * (noise - mid);
      treble += 0.68 * (noise - treble);
      air += 0.8 * (treble - air);
      bodyLow += 0.045 * (bass - bodyLow);
      weight += 0.046 * (bodyLow - weight);
      washLow += 0.57 * (air - washLow);
      const u = t * (1.45 + 0.08 * j);
      const snap = front * (1 - u) * Math.exp(-u) * 1.55;
      const thud = ((weight - slow) * 10 + (bodyLow - slow) * 2.1) * body * Math.exp(-t / 75);
      const wash = (mid - bodyLow) + (washLow - mid) * 1.2 + (air - mid) * 0.105;
      const swell = (0.23 + 0.77 * Math.min(1, t / crest)) * Math.exp(-Math.max(0, t - crest) / decay);
      const slap = (t > crest * 0.5 ? Math.exp(-(t - crest * 0.5) / 5) : 0) * (noise - bass) * 0.48;
      const crack = (noise - mid) * front * 1.16 * Math.exp(-t / 1.8);
      const end = Math.min(1, (slot - i - 1) / (30 * ms));
      out[j * slot + i] = end * Math.min(1, i / 3) * Math.tanh(snap + thud + crack + slap + spray * wash * swell);
    }
  }
  return out;
}
