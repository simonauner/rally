/** What keeps the whole mix in order: a ceiling at the output, and room for the suspension's knocks. */

/** Untouched up to here; above it the output bends towards full scale instead of clipping. */
const KNEE = 0.7;
/** The loudest input the ceiling bends rather than cuts. */
export const CEILING_IN = 4;
export function ceiling(x: number) {
  const a = Math.abs(x);
  return a <= KNEE ? x : Math.sign(x) * (KNEE + (0.98 - KNEE) * Math.tanh((a - KNEE) / (0.98 - KNEE)));
}

/** A crash, an exhaust pop and full throttle add up to well over full scale. No delay and no memory, unlike a compressor. */
export function outputCeiling(ctx: AudioContext, output: AudioNode, monitor?: (ctx: AudioContext, output: AudioNode) => void): AudioNode {
  const into = ctx.createGain();
  // A wave shaper takes -1 to 1.
  into.gain.value = 1 / CEILING_IN;
  const shaper = ctx.createWaveShaper();
  // Odd, so that silence is a point of its own and stays silent.
  shaper.curve = Float32Array.from({ length: 16385 }, (_, i) => ceiling((i / 8192 - 1) * CEILING_IN));
  into.connect(shaper).connect(output);
  monitor?.(ctx, shaper);
  return into;
}

/** How much louder a knock from the suspension is at these revs (0 idle, 1 limiter), where the engine would cover it. */
export const knockOverEngine = (rev: number, loud: number) => 1 + rev * (0.6 + 0.6 * Math.min(1, loud));
/** Gain of the rest of the mix during a full-strength impact. */
export const KNOCK_DUCK = { stop: 0.63, landing: 0.56 };
