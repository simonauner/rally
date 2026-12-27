// Each pair encodes the distance from the previous knot (2 bits) and a
// signed correction in millimetres (10 bits). The first knot is always (0,0).
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const steps = [2, 5, 10, 20];

export function applyRoadProfile(ys: Float64Array, profile: string) {
  const x = [0];
  const y = [0];
  for (let i = 0; i < profile.length; i += 2) {
    const code = alphabet.indexOf(profile[i]!) * 64 + alphabet.indexOf(profile[i + 1]!);
    x.push(x[x.length - 1]! + steps[code >> 10]!);
    y.push(((code & 1023) - 512) / 1000);
  }
  // Shape-preserving Hermite interpolation keeps flat areas flat and never
  // overshoots either measured height correction, even when spacing changes.
  const slope = x.map((s, i) => {
    if (!i || i === x.length - 1) return 0;
    const a = (y[i]! - y[i - 1]!) / (s - x[i - 1]!);
    const b = (y[i + 1]! - y[i]!) / (x[i + 1]! - s);
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  const delta = new Float64Array(ys.length);
  for (let i = 1; i < x.length; i++) {
    const start = x[i - 1]!;
    const span = x[i]! - start;
    for (let j = 0; j < span; j++) {
      const t = j / span;
      delta[start + j] = y[i - 1]! + t * t * (3 - 2 * t) * (y[i]! - y[i - 1]!) +
        span * t * (1 - t) * ((1 - t) * slope[i - 1]! - t * slope[i]!);
    }
  }
  // Only reduce corrections, preserving anchored decks and existing steep grades.
  function limit(i: number, prev: number) {
    const rise = ys[i]! - ys[prev]!;
    const cap = Math.max(0.12, Math.abs(rise));
    if (delta[i]! > 0) delta[i] = Math.max(0, Math.min(delta[i]!, delta[prev]! + cap - rise));
    else delta[i] = Math.min(0, Math.max(delta[i]!, delta[prev]! - cap - rise));
  }
  for (let i = 1; i < ys.length; i++) limit(i, i - 1);
  for (let i = ys.length - 2; i >= 0; i--) limit(i, i + 1);
  for (let i = 0; i < ys.length; i++) ys[i]! += delta[i]!;
}
