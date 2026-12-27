import { EXHAUST_RATE, noiseSource } from './exhaustSynthesis';

type Chirp = [atMs: number, lengthMs: number, fromHz: number, toHz: number, db: number, q: number];

// engine_turbo.mp3, 12.38–12.62 s. A broad rush briefly splits into two high bands.
const shift: Chirp[] = [
  [0, 98, 4700, 3750, 0, 4], [45, 80, 5500, 6700, -3, 9], [118, 110, 5700, 3800, -4, 8],
];
// 21.16–21.39 s, then the lower, slowing series at 21.95–22.91 s.
// Close the gap occupied by the passing engine. Keep the gaps within each group.
const lift: Chirp[] = [
  [0, 110, 5200, 3860, 0, 18], [135, 105, 4320, 3270, -1, 21],
  [253, 65, 3660, 2870, -3, 7], [349, 58, 3440, 2950, -5, 8],
  [536, 64, 3370, 2860, -6, 9], [620, 58, 3200, 2700, -6, 10],
  [724, 54, 3000, 2490, -8, 10], [822, 58, 2700, 2200, -10, 10],
  [920, 60, 2460, 2070, -11, 10], [1019, 52, 2350, 2000, -14, 11],
];

/** Moving band-pass on turbulent air. A narrow resonance gives the first two chirps
 * their pitch without keeping a pure whistle going between the pulses. */
export function renderBrennerFlutter(shifting: boolean) {
  const ms = EXHAUST_RATE / 1000;
  const random = noiseSource(1985);
  const out = new Float32Array((shifting ? 230 : 1080) * ms);
  for (const [at, duration, from, to, db, q] of shifting ? shift : lift) {
    const length = duration * ms;
    const gain = 10 ** (db / 20) * Math.sqrt(q);
    let phase = 0, y1 = 0, y2 = 0, x1 = 0, x2 = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const angle = 2 * Math.PI * (from + (to - from) * t) / EXHAUST_RATE;
      const alpha = Math.sin(angle) / (2 * q);
      const x = 2 * random() - 1;
      const y = (alpha * (x - x2) + 2 * Math.cos(angle) * y1 - (1 - alpha) * y2) / (1 + alpha);
      const envelope = Math.min(1, i / (9 * ms)) * (1 - t) ** 1.4;
      phase += angle;
      const edge = (q >= 18 ? 0.24 : 0.07) * Math.sin(phase);
      out[at * ms + i] += (y + edge) * gain * envelope;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]!);
  return out;
}
