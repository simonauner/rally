/** How the car sounds from each camera: the level (dB) of each part of the sound, and how muffled what comes from outside is. */

/** Exhaust; intake and turbo; tyres on the road; stones, suspension and gearbox through the body; the crowd; crashes. */
export type SoundPart = 'exhaust' | 'front' | 'road' | 'body' | 'crowd' | 'crash';
/**
 * `muffle` is dB off the treble of what isn't in the body, `cabin` how much (dB) the cabin lifts the same around 500 Hz, and
 * `width` how far apart left and right are (1 = as recorded).
 */
type View = Partial<Record<SoundPart, number>> & { muffle?: number; cabin?: number; width: number };

/**
 * All the sounds are tuned from the near chase camera, so it changes nothing. The driver's is fitted to a rally game's
 * Group A boxer on asphalt, one run heard from both cameras: a stripped cabin takes hardly any treble (0 to -2 dB at 2 kHz),
 * is as loud as behind the car and lifts 500 Hz by 3 to 7 dB. Left and right differ more in it, hence the louder road.
 */
export const SOUND_VIEWS = {
  'bakifrån nära': { width: 1 },
  'bakifrån långt': { exhaust: -1, front: -4, road: -3, body: -5, crash: -2, muffle: -2, width: 0.8 },
  motorhuv: { exhaust: -6, front: 2, road: 0, body: 1, muffle: 0, width: 1 },
  förarvy: { exhaust: -1, front: -1, road: 3, body: 3, crowd: -8, muffle: -2, cabin: 5, width: 1 },
  uppifrån: { exhaust: -3, front: -4, road: -3, body: -7, crash: -3, muffle: -3, width: 0.4 },
  'sidovy (skador)': { exhaust: -1, front: 0, road: 0, body: -2, width: 0.8 },
} satisfies Record<string, View>;
export type SoundView = keyof typeof SOUND_VIEWS;

/** How far to a side the exhaust and the engine bay go when the car is seen square from the side. */
const ENDS = 0.5;
/** How much of the muffling and of the cabin's lift each part gets. */
const MUFFLED: Partial<Record<SoundPart, number>> = { exhaust: 1, road: 1, crowd: 1, front: 0.4 };

/**
 * One part's level, treble cut and lift at 500 Hz (dB) and how its left and right go to the ears: [left to left, right to left, left to
 * right, right to right]. `across` is how much the car's right is the listener's right (1 facing ahead, 0 seen from the
 * side, -1 facing back), `along` how much the car's nose is.
 */
export function heard(view: SoundView, part: SoundPart, across: number, along: number) {
  const v: View = SOUND_VIEWS[view];
  const level = 10 ** ((v[part] ?? 0) / 20);
  const treble = (v.muffle ?? 0) * (MUFFLED[part] ?? 0);
  const cabin = (v.cabin ?? 0) * (MUFFLED[part] ?? 0);
  if (part === 'exhaust' || part === 'front') {
    const pan = Math.max(-1, Math.min(1, along)) * v.width * (part === 'front' ? ENDS : -ENDS);
    const angle = ((pan + 1) * Math.PI) / 4;
    return { level, treble, cabin, ears: [Math.SQRT2 * Math.cos(angle), 0, 0, Math.SQRT2 * Math.sin(angle)] as const };
  }
  // The crowd stands along both sides of the road, whichever way the car is seen.
  const s = part === 'crowd' ? 1 : Math.max(-1, Math.min(1, across)) * v.width;
  return { level, treble, cabin, ears: [(1 + s) / 2, (1 - s) / 2, (1 - s) / 2, (1 + s) / 2] as const };
}

/** What a part of the sound goes through on its way to the listener. */
export class ViewBus {
  readonly input: GainNode;
  private shelf: BiquadFilterNode;
  private cabin: BiquadFilterNode;
  private ears: GainNode[];

  constructor(ctx: AudioContext, private part: SoundPart, output: AudioNode) {
    this.input = ctx.createGain();
    // Mono goes to both ears alike.
    this.input.channelCount = 2;
    this.input.channelCountMode = 'explicit';
    this.shelf = ctx.createBiquadFilter();
    this.shelf.type = 'highshelf';
    this.shelf.frequency.value = 1500;
    this.shelf.gain.value = 0;
    this.cabin = ctx.createBiquadFilter();
    this.cabin.type = 'peaking';
    this.cabin.frequency.value = 500;
    this.cabin.Q.value = 1;
    this.cabin.gain.value = 0;
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    this.input.connect(this.shelf).connect(this.cabin).connect(split);
    this.ears = [1, 0, 0, 1].map((value, i) => {
      const g = ctx.createGain();
      g.gain.value = value;
      split.connect(g, i % 2);
      g.connect(merge, 0, i >> 1);
      return g;
    });
    merge.connect(output);
  }

  set(view: SoundView, across: number, along: number, t: number) {
    const { level, treble, cabin, ears } = heard(view, this.part, across, along);
    // There in about 0.2 s, so a change of camera doesn't click.
    this.input.gain.setTargetAtTime(level, t, 0.06);
    this.shelf.gain.setTargetAtTime(treble, t, 0.06);
    this.cabin.gain.setTargetAtTime(cabin, t, 0.06);
    ears.forEach((v, i) => this.ears[i]!.gain.setTargetAtTime(v, t, 0.06));
  }
}

/** -0.5 to 0.5: how far to the right a sound of these wheels lies, from how much each side has of it. */
export const balance = (left: number, right: number) => (left + right > 0 ? (0.5 * (right - left)) / (left + right) : 0);

/** A panner for a mono source that, in the middle, is as loud as without it. */
export function placed(ctx: AudioContext, output: AudioNode): StereoPannerNode {
  const pan = ctx.createStereoPanner();
  const level = ctx.createGain();
  level.gain.value = Math.SQRT2;
  pan.connect(level).connect(output);
  return pan;
}
