import { EXHAUST_RESPONSES, resonanceDb } from './exhaustResonance';
import { FIRING_WORKLET } from './firingSound';
import { onVolumeChange, volume } from './volume';
import { LandingDetector, SUSPENSION_SECONDS, renderLanding } from './suspensionSound';
import { AsphaltSound } from './asphaltSound';
import { BodyNoise, SNOW_SECONDS, renderKnock, renderSnow } from './bodySound';
import type { Stage } from './physics/stage';
import { wetRoad } from './physics/weather';
import { roadUnder } from './render/roadShape';
import { gravelDetail, snowDetail } from './roadSound';
import { GravelSound, gravelMix, gravelSlip } from './gravelSound';
import { LANDING_DUCK, knockOverEngine, outputCeiling } from './soundMix';
import { balance, placed, type SoundPart, type SoundView, ViewBus } from './soundView';
import { renderBrennerFlutter } from './brennerFlutter';
import { EXHAUST_RATE, SHIFT_HITS, TOTAL_HITS } from './exhaustSynthesis';
import { corbeauBangGain, renderCorbeauBangs } from './corbeauExhaust';
import { renderLimiter, type Limiter } from './limiterSound';
import { renderHoshiExhaust } from './hoshiExhaust';
import { ExhaustPops } from './exhaustPops';
import { FLUTTER, type FlutterProfile, FlutterRelease, flutterAtBoost, flutterOverExhaust, flutterPulses } from './turboFlutter';
import { UpgradeSoundCache, colourEngine } from './upgradeSound';
import { forwardShift, renderShift, type shiftProfile } from './shiftSound';
import cheerUrl from './assets/cheer.mp3';
import { settings } from './settings';
import type { Car } from './physics/car';
import type { SurfaceId } from './physics/surfaces';

type CrashHit = { impulse: number; local: { x: number } };

/**
 * Surface sound: filter frequency and Q for rolling noise and slip sound respectively. Gravel has its own, see GRAVEL,
 * and so do asphalt (asphaltSound.ts) and snow (bodySound.ts).
 */
const SURFACE_SOUND: Record<'mud' | 'water', { roll: number; slip: number; q: number; level: number }> = {
  mud: { roll: 300, slip: 500, q: 1.2, level: 0.7 },
  water: { roll: 600, slip: 900, q: 0.5, level: 1 },
};

/**
 * Gravel, from six recordings of cars on gravel roads, taken from outside. All figures are third octaves.
 *
 * Rolling (one car driven steadily, the microphone by its wheels): the hiss is pink, level from 100 Hz to 4 kHz and
 * 5 to 12 dB down from 8 to 12.5 kHz. Over it stones click against the underbody: on a 1 ms envelope above 300 Hz,
 * 34 peaks a second stand 6 dB over its median, 6 a second 9.5 dB and 1.5 a second 12 dB, where noise alone of that
 * spectrum has 11, 0 and 0. A click rises in 1–2 ms and falls 20 dB in 2–6 ms, with its energy round 1 kHz: 9 dB over
 * the hiss at 800–1000 Hz, 4–5 dB at 630 and 1250 Hz. Here `stones` a second, each three clicks within `span` s, the
 * smallest 1/`spread` of the biggest and `click` times the white noise's samples, ring in a band-pass at `tick`
 * (Hz, Q) over pink noise through a low-pass at `hiss` (Hz, dB). The game's output has 32, 7 and 1.4 peaks a second
 * and the recording's spectrum within 3 dB.
 *
 * Wheelspin (eight stretches of five recordings, which agree within a few dB): a roar with most energy at
 * 630–800 Hz, 5 dB less at 400 and 1,250 Hz, 10 dB at 2 kHz, 15 dB at 4 kHz and 24 dB at 8 kHz, and few clicks to
 * hear in it. Pink noise through a band-pass at `spin` (Hz, Q) is within 1 dB of that up to 8 kHz. The white noise at
 * 1.8 kHz it was before had most at 2 kHz and 15–20 dB too much from 8 kHz.
 *
 * `level`: rolling at 40 m/s and wheelspin at full slip. Wheelspin is as loud as the noise it replaces, rolling 6 dB
 * louder: as loud, the engine at full throttle drowned every click.
 */
const GRAVEL = {
  stones: 130,
  span: 0.0025,
  spread: 5,
  click: 3,
  tick: [900, 2],
  hiss: [6500, -6],
  spin: [750, 1.2],
  level: [1.75, 5.25],
};

/**
 * Snow under the car (bodySound.ts): `roll` at 40 m/s, `slide` with every wheel at full slip, and `plough` at `bank` N
 * through a snowbank, which in the film is as loud as the road at speed even when the car has slowed down.
 */
const SNOW_LEVEL = { roll: 0.375, slide: 0.4, plough: 0.6, bank: 5000, most: 0.9 };

/**
 * A crash, from a recording of a car driving into a tree. The crash is a dense crunch, not separate clicks: flat in
 * every third octave from 63 Hz to 1.6 kHz and 4 dB down at 4 kHz, 6 dB at 8 kHz and 12 dB at 12.5 kHz, which pink noise
 * through `lowpass` (Hz, dB) matches within 3 dB. It rises in `envelope[0]` s and stays 12 dB over the car driving
 * until `[1]`, falls to `scrape` of that (10 dB down) within `[2]` s, crunches on there until `[3]`, and dies 20 dB in
 * `[4]` s. A full crash in the game, over the Sora driving at 20 m/s, follows the recording within 1.5 dB every 50 ms.
 *
 * The physics gives a tree hit as one impulse: 9,700 Ns at 8 m/s, 19,000 at 15 and 35,000 at 25. From `full` on it
 * is the recording's crash, a car stopped dead; less is softer (`level` times the square root of the share) and
 * shorter (the times from a fifth to all of `envelope`), down to `least` Ns. The white noise it was before stopped
 * growing at 5,000 Ns, so every tree sounded alike, and fell away at once, with little below 500 Hz.
 */
export const CRASH = { full: 20000, least: 150, level: 9, lowpass: [10000, -9] as [number, number], envelope: [0.05, 0.27, 0.1, 0.6, 0.15], scrape: 0.3 };

/**
 * Roar: turbulence in each exhaust pulse, noise below `lowpass` Hz pulsing with the firings into the distortion, `level`
 * off throttle and at full throttle. Without it the firing frequency stood 37 dB over the noise between it and its
 * neighbours (third octaves 100–340 Hz, 0.17 s windows), where two recordings of a Delta Integrale's exhaust have
 * 32 dB and a rally game's Delta on gravel 24–28 dB. With it the Volpe pulling in sixth has 32 dB alone and 28 dB on
 * gravel at 30 m/s (33 before), with every octave band's level unchanged within 0.5 dB.
 */
const ROAR = { lowpass: 700, level: [0.1, 0.3] };

/** How loud a knock of full strength is beside a landing. */
const KNOCK_LEVEL = 0.31;

/** A sapling run down at 20 m/s or more. */
const SAPLING_LEVEL = 1.5;

const NO_PULSES = { share: 0, level: 1, scatter: 1 };

/** A pinking filter (-3 dB an octave) for white noise: feedforward and feedback coefficients. */
const PINK = [
  [0.049922035, -0.095993537, 0.050612699, -0.004408786],
  [1, -2.494956002, 2.017265875, -0.5221894],
];

/** How far before the start `pinked` begins (samples): long after the filter has forgotten what came first. */
const PINK_MEMORY = 5000;

/** `white` through PINK, to be looped too: a filter node of its own takes the browser longer than a frame to make. */
function pinked(ctx: BaseAudioContext, white: AudioBuffer): AudioBuffer {
  const out = ctx.createBuffer(white.numberOfChannels, white.length, white.sampleRate);
  const [[b0, b1, b2, b3], [, a1, a2, a3]] = PINK as [[number, number, number, number], [number, number, number, number]];
  for (let c = 0; c < white.numberOfChannels; c++) {
    const x = white.getChannelData(c);
    const y = out.getChannelData(c);
    let x1 = 0, x2 = 0, x3 = 0, y1 = 0, y2 = 0, y3 = 0;
    const next = (x0: number) => {
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3 - a1 * y1 - a2 * y2 - a3 * y3;
      x3 = x2;
      x2 = x1;
      x1 = x0;
      y3 = y2;
      y2 = y1;
      y1 = y0;
      return y0;
    };
    // As if the end had just been played, so the loop has no seam.
    for (let i = x.length - PINK_MEMORY; i < x.length; i++) next(x[i]!);
    for (let i = 0; i < x.length; i++) y[i] = next(x[i]!);
  }
  return out;
}

/** The engine sound's timbre. Harmonic k sits at k × half the crankshaft speed, i.e. engine order k/2. */
interface EngineSound {
  /** Amplitude of harmonic k. */
  harmonic: (k: number) => number;
  /** Relative level of the first three half orders, including with a free exhaust. */
  rumble?: number;
  /** Turbulence between the harmonics under load, before exhaust filtering. */
  roar?: [cutoffHz: number, level: number];
  /** Firing-to-firing pressure variation. Zero leaves only the rasp pulses uneven. */
  variation?: number;
  /** A separate exhaust note at idle, fading into the running note over the first 800 rpm. */
  idle?: (k: number) => number;
  /** Keep that note when rolling slowly, then blend over the usual 800 rpm. */
  idleUntilRpm?: number;
  /** How hard the tone saturates in the distortion, off and at full throttle. */
  drive: [number, number];
  /** Exhaust filter cutoff: base + half the rpm × (off throttle, extra on throttle). */
  filter: [number, number, number];
  /** Volume: base, extra at full throttle and extra at the limiter (rises with rpm squared). */
  gain: [number, number, number];
  /** Intake resonance frequency: Hz + Hz at the limiter + times half the rpm. */
  intakeHz: [number, number, number];
  /** Intake volume at full throttle: base, per rpm and per strain. */
  intake: [number, number, number];
  /** Rasp centre frequency in Hz. */
  raspHz: number;
  /** The rasp from firing pulses (see FIRING_WORKLET): how much of it they make (the rest is noise), their level and how uneven they are. Noise only if absent. */
  pulses?: { share: number; level: number; scatter: number };
  /** Firings per two crankshaft turns, which is the firing frequency over `half` (4 if absent). */
  firings?: number;
  /** Rasp strength: base, per throttle and per strain above 4,500 rpm. */
  rasp: [number, number, number];
  /** Fraction of the rasp remaining at closed pedal, at idle and at speed. */
  coastRasp?: [idle: number, running: number];
  turbo?: TurboSound;
  /** A bigger turbo's sound, blended in as the boost is raised from `bar[0]` (factory) to `bar[1]`. */
  bigTurbo?: TurboSound & { bar: [number, number] };
  /** Model-specific synthesis for the start line, rev limiter or turbo release. */
  effect?: Limiter | 'hoshi' | 'brenner' | 'corbeau';
  /** Strength of the exhaust bangs when anti-lag is fitted (0.8 if absent). */
  crackle?: number;
  /** A second cam profile that takes over at `rpm` under throttle: intake and rasp times these, and this much more drive. */
  cam?: CamSound;
  /** The sound through a free exhaust, blended in as the car's exhaust `loud` goes from 0 to `loud`. */
  free?: {
    loud: number;
    harmonic: (k: number) => number;
    idle?: (k: number) => number;
    /** The wild cam's timbre through it, where the engine has one, and its volume times this. */
    wild?: { harmonic: (k: number) => number; level: number };
    filter: [number, number, number];
    rasp: [number, number, number];
    /** Its own volume and intake volume, where the exhaust drowns the intake. */
    gain?: [number, number, number];
    intake?: [number, number, number];
  };
}

interface CamSound {
  rpm: number;
  /** Exhaust and intake volume times this, which leaves the timbre alone. */
  level: number;
  intake: number;
  rasp: number;
  drive: number;
  /** The wild cam's own timbre, which takes over from `EngineSound.harmonic` at once, as the real switch does. */
  harmonic?: (k: number) => number;
}

export interface TurboSound {
  /** Whistle volume at full boost, and its pitch in Hz at no and at full boost. */
  level: number;
  hz: [number, number];
  /** Rushing air around the whistle's pitch, volume at full boost. */
  hiss?: number;
  /**
   * Blow-off when boost is released on a shift or lift, through a valve venting to the air: volume and length in
   * seconds. A factory car recirculates instead and plays it at `RECIRCULATED`, unless a venting valve is fitted.
   */
  blowoff?: [number, number];
}

/** Big low-revving inline four: soft rumbling exhaust note with the firing frequency and its second harmonic, weak half orders. */
const BIG_FOUR: EngineSound = {
  harmonic: (k) => (k === 4 ? 1 : k === 8 ? 0.35 : k % 4 === 0 ? 0.4 / k : k % 2 === 0 ? 0.02 : 0.006),
  drive: [0.3, 0.5],
  filter: [400, 20, 10],
  gain: [0.08, 0.18, 0.3],
  intakeHz: [350, 600, 0],
  intake: [0.01, 0.04, 0.1],
  raspHz: 2200,
  rasp: [0.25, 0.1, 0.6],
};

/** Small transverse carburettor four: thin, buzzy note where the firing frequency dominates and the volume follows rpm. */
const SMALL_FOUR: EngineSound = {
  harmonic: (k) => (k === 4 ? 1 : k % 4 === 0 ? 0.12 : k % 2 === 0 ? 0.08 : 0.03),
  drive: [0.35, 0.6],
  filter: [3000, 20, 20],
  // Level with the turbo cars; at twice this (and twice the intake) it drowned the co-driver.
  gain: [0.035, 0.04, 0.4],
  // The intake amplifies the firing frequency's second harmonic when the engine pulls.
  intakeHz: [0, 0, 8],
  intake: [0.25, 0.5, 0],
  raspHz: 1400,
  rasp: [0.3, 0.4, 0.4],
};

/**
 * The Ljung's harmonics (order k/2) through a sport exhaust. A recording of one with a free system blipped from idle to
 * 3,400 rpm has the half orders 1.5 to 3.5 at -30 to -22 dB of the firing frequency, its second harmonic (order 4) at
 * -12, order 6 at -18 and orders 8 to 10 at -18 to -9, a tearing rasp that grows with the revs. These values come out
 * so under throttle at 2,200 to 3,000 rpm, but for orders 0.5 and 1, the rumble, kept as SMALL_FOUR has them.
 */
const LJUNG_FREE: Record<number, number> = {
  3: 0.059, 5: 0.075, 6: 0.064, 7: 0.047, 8: 0.084, 9: 0.035, 10: 0.022, 11: 0.047, 12: 0.087, 13: 0.061, 14: 0.052,
  15: 0.102, 16: 0.17, 17: 0.135, 18: 0.082, 19: 0.137, 20: 0.154, 21: 0.14, 22: 0.09, 23: 0.11, 24: 0.103,
};

/**
 * The Corbeau's harmonics (order k/2). Three dyno pulls of the original, 3,500 to 7,000 rpm, have the firing
 * frequency's second and third harmonics at -2 and -3 dB. The road takes have less of both.
 * Keep the bite of the dyno pulls but soften the third harmonic and high-frequency rasp.
 */
const CORBEAU_ORDERS = [0, 0.159, 0.234, 0.263, 1, 0.242, -0.153, -0.122, 0.161, 0.053, 0.051, -0.024, -0.265, -0.014, 0.083, -0.005, 0.103, -0.03, 0.057, -0.008, 0.143, 0.038, -0.086, 0.006, 0.075];

/**
 * Boxer four with unequal-length headers: the firing frequency leads but half orders 1.5, 2.5 and 3.5 are strong
 * and give the uneven rumble. Three dyno recordings of turbo boxers pulling under load have, through a lot of roller
 * and turbo noise, half orders 1.5 to 5.5 at -6 to -18 dB of the firing frequency, and disagree on orders 4 and 6
 * (-3 to -17 dB). The rally stage has stronger low orders than the dyno pulls.
 * Keep the third half order and bring out the second harmonic under load.
 */
const BOXER_ORDERS = [0, 0.204, 0.304, 0.507, 1, 0.45, 0.21, 0.22, 0.46, 0.128, 0.13, 0.144, 0.23];
// Both idle takes (7 s and 1 s) have a stronger second and third harmonic
// than the firing frequency. The fourth stands out on the warmer, faster idle.
const BOXER_IDLE: Record<number, number> = { 2: 0.12, 4: 0.42, 6: 0.15, 8: 1, 10: 0.11, 12: 0.87, 16: 0.52, 20: 0.12 };
const BOXER: EngineSound = {
  ...BIG_FOUR,
  idle: (k) => BOXER_IDLE[k] ?? 0,
  coastRasp: [0.14, 0.72],
  rumble: 0.65, variation: 0.19, roar: [1060, 0.46],
  harmonic: (k) => BOXER_ORDERS[k] ?? (k % 2 === 0 ? 0.02 : 0.01),
  drive: [0.35, 0.55],
  rasp: [0.25, 0.15, 0.6],
  // Set by ear on sound.html: 0.4 of the rasp from pulses, which sprayed above this level, and more uneven.
  pulses: { share: 0.4, level: 0.25, scatter: 1.3 },
  // A recording of the original whistles thinly from 6.3 to 9.6 kHz as boost builds, and blows off with a broad
  // hiss when the throttle is released. Levels tuned by ear on sound.html.
  turbo: { level: 0.015, hz: [6300, 5850], hiss: 0.045, blowoff: [0.15, 0.25] },
  // A recording of a later model with a bigger turbo: a louder, lower rushing whistle from 2.5 kHz (raised by ear to 8.45 kHz at full boost).
  bigTurbo: { level: 0.02, hz: [2500, 8450], hiss: 0.105, blowoff: [0.39, 0.55], bar: [1.1, 1.5] },
  crackle: 4.55,
};

/**
 * Inline five: firing frequency at 2.5 times rpm, a rumble below and a rough warble around it. Three dyno pulls of
 * the original, 3,000 to 6,000 rpm, put the second harmonic around -7 dB. The passes have
 * more third harmonic and broad energy around 1 kHz, even away from the turbo releases.
 */
const FIVE_ORDERS: Record<number, number> = { 1: 0.204, 2: 0.289, 3: 0.244, 4: 0.16, 5: 1, 6: 0.318, 7: 0.175, 8: 0.24, 10: 0.463, 15: 0.23, 20: 0.18 };
const FIVE: EngineSound = {
  ...BIG_FOUR,
  harmonic: (k) => FIVE_ORDERS[k] ?? (k % 5 === 0 ? 0.4 / k : 0.02),
  firings: 5,
  rumble: 0.86, variation: 0.23, roar: [1350, 0.76],
  filter: [800, 24, 21],
  rasp: [0.28, 0.26, 0.53],
  // Set by ear on sound.html.
  pulses: { share: 0.7, level: 0.15, scatter: 1 },
  // Tuned by ear on sound.html, but for the blow-off's length: a recording has a chirp of 25–85 ms at each shift.
  turbo: { level: 0.03, hz: [800, 5950], hiss: 0.235, blowoff: [1, 0.9] },
  crackle: 5,
};

/** Group A engine: big turbo inline four, built for anti-lag. */
const RALLY_FOUR: EngineSound = { ...BIG_FOUR, crackle: 0.8 };

// The works Corbeau rolling to the start (0:29–0:31) has a prominent second
// and third harmonic. Across the pulls at 1:21, 2:08 and 3:28 the second
// settles around −6 dB, with uneven firings audible between the main orders.
const CORBEAU_RALLY_IDLE = [0, 0.01, 0.012, 0.016, 0.32, 0.03, 0.05, 0.04, 1, 0.03, 0.03, 0.06, 0.87, 0, 0.04, 0, 0.09, 0, 0, 0, 0.12, 0, 0, 0, 0.11];
const CORBEAU_RALLY = [0, 0.004, 0.01, 0.02, 1, 0.038, -0.058, 0.041, 0.535, 0.071, 0.091, -0.053, 0.29, 0.027, -0.029, 0.049, -0.22, 0, 0.02, 0, 0.09, 0, 0, 0, 0.085];

/**
 * The Henrys' fours are harder-edged: the firing frequency's second to fourth harmonics come out of the distortion
 * at 0.5, 0.2 and 0.12 of it. A recording of the 1800's original pulling past has them at 0.5, 0.2 and 0.17, and one
 * of the turbo's original held on its limiter at 0.7, 0.3 and 0.15.
 */
const HENRY_EDGE: Record<number, number> = { 8: 0.63, 12: 0.27, 16: 0.1 };
const HENRY_FOUR: EngineSound = { ...BIG_FOUR, harmonic: (k) => HENRY_EDGE[k] ?? BIG_FOUR.harmonic(k) };
/**
 * The 1800: carburettors and no turbo to muffle the exhaust, so more rasp and intake howl as it strains towards the
 * limiter, some 3–4 dB more at 1–2 kHz from 6,500 rpm. Set by ear; the recording stops at 5,650 rpm.
 */
const HENRY_1800: EngineSound = { ...HENRY_FOUR, rasp: [0.25, 0.1, 1], intake: [0.01, 0.04, 0.5] };

/**
 * The Kaze's two cam profiles, from a dyno recording of the original pulling from 2,500 to 8,500 rpm (MrGidod,
 * "Dyno TEST - Honda Integra Type R DC2", CC BY). On the mild cam the firing frequency leads, with its second and
 * third harmonics at -13 dB; from about 6,200 rpm the wild cam howls, with them at +6 and +1 dB, louder than the
 * firing frequency itself. The two on-board sweeps have far less of both. Keep the cam
 * change audible without letting the intake bury the firing frequency.
 */
const KAZE_MILD = [0, 0.062, 0.149, 0.097, 1, 0.095, 0.105, 0.072, 0.097, 0.073, 0.097, 0.094, 0.189, 0.107, 0.12, 0.103, 0.112, 0.048, 0.086, 0.041, 0.027, 0.037, 0.077, 0.039, 0.04];
const KAZE_WILD = [0, 0.124, 0.207, 0, 1, 0.175, 0.106, -0.15, 0.29, -0.093, -0.227, -0.181, 0.31, -0.186, -0.274, -0.15, 0.349, -0.069, -0.076, 0.005, 0.196, -0.02, 0.01, 0.052, 0.134];

/**
 * The Kaze's harmonics (order k/2) with every exhaust part fitted, on the mild and the wild cam. A recording from behind
 * an original with a free system, blipped to 7,600 rpm, has far more between the firing frequency's harmonics than
 * the dyno's. On the mild cam its second to fourth harmonics are level, 1 to 5 dB under it, on the throttle and
 * nearly as much off it; on the wild cam the second and third are at +5 and +8 dB, orders 5 and 7 at -2 and -4 and half
 * orders 2.5 and 4.5 at -10. Blend with the gentler balance in the other two pulls.
 */
const KAZE_FREE_MILD = [0, 0.03, 0.092, 0.035, 1, -0.142, -0.18, -0.128, -0.32, -0.17, -0.19, -0.17, -0.52, -0.286, -0.277, -0.262, -0.582, -0.255, -0.29, -0.249, -0.469, -0.225, -0.24, -0.19, -0.339];
const KAZE_FREE_WILD = [0, 0.075, 0.238, 0.162, 1, 0.39, -0.28, 0.27, -0.82, 0.487, -1.141, 0.533, -0.8, -0.165, -0.5, 0.3, -0.76, -0.125, -0.543, -0.15, -0.373, -0.143, 0.215, -0.15, 0.275];

/**
 * The Kvarns' big four. Two free revs of the original on a dyno, to 4,400 rpm, have the firing frequency's second
 * and third harmonics (orders 4 and 6) at about the same level as each other and from -3 to +10 dB of it, as the
 * camera's microphone loses the firing frequency itself below ~150 Hz; half orders and orders 3 and 5 at -20 to
 * -25 dB. These values come out at the low end of that, -3 and -6 dB, with the rest at -20 to -30 dB, at full
 * throttle: some 10–15 dB more of orders 4 to 6 than the big four had, and much less of a pure tone. Orders 0.5 to
 * 1.5 are 15–19 dB up from the recording, to -11 to -15 dB, by ear for more rumble.
 */
const KVARN_ORDERS = [0, 0.2, 0.3, 0.2, 1, 0.11, 0.178, 0.111, 0.8, 0.006, 0.163, 0.006, 0.536];
const KVARN_FOUR: EngineSound = { ...BIG_FOUR, rumble: 0.59, variation: 0.2, harmonic: (k) => KVARN_ORDERS[k] ?? BIG_FOUR.harmonic(k) };

/**
 * The Kvarns' harmonics (order k/2) with every exhaust part fitted. Two recordings from inside originals driven in
 * rallies, at 6,000 to 6,750 rpm, have the firing frequency's second and third harmonics at -20 to -11 and -30 to
 * -16 dB of it, far below the dyno's, and half orders 2.5 and 4.5, the raw warble, at -16 to -10 and -20 to -10. At
 * full throttle these values come out between the two: orders 4 and 6 at -12 and -18 dB, 2.5 and 4.5 at -13 and -15.
 * Order 6 is negative to take away from what the distortion makes of the firing frequency. Orders 0.5 to 1.5 keep
 * the level they had, by ear, mostly 2-14 dB over the recordings.
 */
const KVARN_FREE = [0, 0.23, 0.341, 0.28, 1, 0.343, 0.012, 0.007, 0.234, 0.134, 0.009, 0, -0.167, -0.021, -0.009, -0.003, 0.019];
/**
 * `loud` is what all the car's exhaust parts add up to. The volume is up 30 %, as the ear hears less of the weaker
 * harmonics and the parts would otherwise be no louder than the stock car at 4,000 rpm; the rasp is down to match.
 */
const kvarnFree = (loud: number): EngineSound['free'] => ({ loud, harmonic: (k) => KVARN_FREE[k] ?? BIG_FOUR.harmonic(k), filter: BIG_FOUR.filter, rasp: [0.2, 0.08, 0.48], gain: [0.104, 0.234, 0.39] });
const KVARN_TURBO: TurboSound = { level: 0.02, hz: [800, 5000], hiss: 0.2, blowoff: [0.27, 0.35] };

/** The Arashi's harmonics (order k/2), see its entry in ENGINE_SOUND; 10 and 12 come from the distortion alone. */
const ARASHI_ORDERS = [0, 0.018, 0.27, 0.056, 1, 0.042, 0.105, 0.054, 0.155, 0.006, 0, 0.006, 0.145];

/**
 * The Volpe's four, from two dyno recordings: one of the original held at 4,500 to 5,500 rpm, and a pull of the 16V
 * to 7,000 rpm (GioBert, "Lancia Delta Integrale 16V on dyno", CC BY). The first has orders 2.5 to 6 at -22 to
 * -29 dB of the firing frequency, the second, noisier, has orders 3 and 4 nearly as loud as it.
 * The two passes at 5,300–6,300 rpm help separate the upper harmonics from roller noise.
 */
const VOLPE_ORDERS = [0, 0.208, 0.311, 0.267, 1, 0.21, 0.264, 0.172, 0.27, 0.006, 0.072, 0.006, 0.16];

/**
 * The Bayern's harmonics (order k/2), stock and with every exhaust part fitted, see its entry in ENGINE_SOUND. The
 * signs are the same in both, or orders would cancel with only some of the parts.
 */
const BAYERN_ORDERS = [0, 0.154, 0.309, 0.159, 1, -0.112, 0.19, -0.129, 0.45, 0.056, 0.087, 0.039, -0.287, -0.048, -0.015, -0.037, 0.112, -0.033, 0.013, -0.049, -0.053, -0.05, 0.027, -0.03, 0.056];
const BAYERN_FREE = [0, 0.185, 0.304, 0.217, 1, -0.006, 0.338, 0, 0.426, 0.131, 0.135, 0.061, -0.265, -0.088, 0, -0.081, 0.077, -0.087, 0.014, -0.096, -0.116, -0.079, 0.035, -0.043, 0.073];

/**
 * The Nami's harmonics (order k/2). A dyno pull of the original, 2,000 to 6,800 rpm, has the firing frequency's
 * second, third and fourth harmonics (orders 4, 6 and 8) as strong as it, up to +5 dB, wherever they pass 450 to
 * 650 Hz, and 10 dB or more under it above 800 Hz: a resonance that stays put as the engine revs, so the intake is
 * a band at 520 Hz and not one that follows the revs. Orders 1 and 3 are at -13 dB, order 5 at -12 to -4 and the
 * half orders at -14 to -21. These values come out so at full throttle, the whole orders within 5 dB at 3,400,
 * 4,800 and 6,200 rpm, but for order 0.5, at -21 dB or less in the recording, raised by ear to -15 dB for rumble
 * (orders 1 and 1.5 are there already). The recording has 7 to 10 dB less at 1 to 8 kHz than this note has with
 * SMALL_FOUR's exhaust filter and rasp, hence the lower filter and a quarter of the rasp. Gain and intake are 1.4
 * times SMALL_FOUR's, which makes it as loud (A-weighted).
 */
const NAMI_ORDERS = [
  0, 0.187, 0.275, 0.211, 1, 0.197, 0.284, 0.2, 0.7, 0.176, 0.294, 0.173, 0.631, 0.161, 0.29, 0.177, 0.554, 0.147, 0.23, 0.141, 0.264,
  0.122, 0.21, 0.124, 0.2, 0.103, 0.144, 0.093, 0.133, 0.078, 0.097, 0.068, 0.082, 0.066, 0.072, 0.049, 0.049, 0.048, 0.04, 0.026, 0.025,
];

/**
 * The Nami's harmonics (order k/2) with a full exhaust, from a second dyno pull, 2,500 to 7,000 rpm, recorded close
 * and clean: hardly anything but the firing frequency and its harmonics, orders 4, 6, 8, 10 and 12 at -1 to -7, -5 to
 * -8, -8 to -13, -11 to -14 and -12 to -19 dB of it and every other order at -20 or less, the intake's resonance
 * drowned by the exhaust, and 16 to 23 dB less at 2 to 8 kHz than at 125 to 500 Hz. That the car in it has such an
 * exhaust is a guess, and how close the microphone stood explains some of the difference. These values come out so
 * with all three exhaust parts, the even orders within 4 dB at 3,300, 4,700 and 6,300 rpm, but for orders 0.5 to 1.5,
 * at -20 to -47 dB in the recording, which keep the stock car's rumble and the 3 dB the parts add to it.
 */
const NAMI_FREE = [
  0, 0.176, 0.25, 0.195, 1, 0.154, 0.164, 0.166, 0.739, 0.168, 0.154, 0.171, 0.593, 0.118, 0.168, 0.147, 0.412, 0.118, 0.098, 0.119, 0.287,
  0.002, 0.087, 0.096, 0.202, 0.063, 0.069, 0.075, 0.128, 0.051, 0.049, 0.049, 0.078, 0.033, 0.031, 0.031, 0.04, 0.024, 0.014, 0.011, 0.007,
];

/** The turbo's sound at this boost: the factory one, blended towards the big one as the boost is raised. */
function turboSound(es: EngineSound, bar: number): TurboSound | undefined {
  const a = es.turbo;
  const b = es.bigTurbo;
  if (!a || !b) return a;
  const k = Math.min(1, Math.max(0, (bar - b.bar[0]) / (b.bar[1] - b.bar[0])));
  const mix = (x: number, y: number) => x + (y - x) * k;
  const bo = (s: TurboSound) => s.blowoff ?? [0, 0];
  return {
    level: mix(a.level, b.level),
    hz: [mix(a.hz[0], b.hz[0]), mix(a.hz[1], b.hz[1])],
    hiss: mix(a.hiss ?? 0, b.hiss ?? 0),
    blowoff: [mix(bo(a)[0], bo(b)[0]), mix(bo(a)[1], bo(b)[1])],
  };
}

/** How loud a recirculating valve's blow-off is next to one venting to the air: a soft whoosh in the intake. */
const RECIRCULATED = 0.25;

/**
 * The Henry Mesa's four is grittier than its edge alone: two dyno recordings of the original pulling from 3,500 to
 * 6,000 rpm agree on the firing frequency's second and third harmonics at -7 and -17 dB as before, but also on
 * orders 3 and 5 at -18 and -21 dB and half orders 2.5 and 3.5 at -30 and -28, 15–25 dB more than HENRY_FOUR. These
 * values and a softer distortion come out so at full throttle, but for orders 0.5 to 1.5, raised by ear from -47 to
 * -35 dB to -15 to -12 dB for more rumble.
 */
const HENRY_TURBO_ORDERS = [0, 0.183, 0.273, 0.202, 1, 0.078, 0.193, 0.078, 0.472, 0.006, 0.108, 0.006, 0.132];
const HENRY_TURBO: EngineSound = {
  ...HENRY_FOUR,
  harmonic: (k) => HENRY_TURBO_ORDERS[k] ?? HENRY_FOUR.harmonic(k),
  drive: [0.25, 0.35],
  turbo: { level: 0.03, hz: [1000, 5650], hiss: 0.145, blowoff: [0.49, 0.45] },
  crackle: 5,
  pulses: { share: 0.5, level: 0.2, scatter: 1.2 },
};

// Group A passes (0:35, 1:13 and 1:59). The second harmonic is as strong as the
// firing frequency, the third about 8–10 dB down. Keep the rough half orders in between.
const HOSHI_RALLY_ORDERS = [0, 0.06, 0.13, 0.12, 1, 0.21, 0.33, 0.28, 1.03, 0.19, 0.25, 0.16, 0.36, 0.11, 0.15, 0.1, 0.14];
const HOSHI_RALLY: EngineSound = {
  ...RALLY_FOUR,
  effect: 'hoshi',
  rumble: 0.41, variation: 0.26,
  harmonic: (k) => HOSHI_RALLY_ORDERS[k] ?? BIG_FOUR.harmonic(k),
  drive: [0.3, 0.42],
  gain: [0.095, 0.205, 0.33],
  filter: [305, 10, 6],
  rasp: [0.12, 0.09, 0.17],
  turbo: { level: 0.01, hz: [1000, 4100], hiss: 0.085, blowoff: [0.76, 0.45] },
  crackle: 3.5,
  pulses: { share: 0.5, level: 0.2, scatter: 1.2 },
};

// Stock vs HKS Silent Hi-Power, stationary blips (0:33 and 2:03). The firing frequency dominates
// both. The freer pipe has less high-frequency rasp relative to the low note, even as it gets louder.
const HOSHI_STOCK = [0, 0.06, 0.14, 0.07, 1, 0.044, 0.1, 0.04, 0.19, 0.02, 0.06, 0.02, 0.15];
const HOSHI_HKS = [0, 0.055, 0.15, 0.06, 1, 0.035, 0.08, 0.035, 0.12, 0.015, 0.04, 0.015, 0.085];
// At settled idle (0:25 and 1:57), 47 and 70 Hz stand out on both pipes. The 94 Hz
// harmonic grows to match 47 Hz on the HKS. Track engine orders so pitch follows the in-game idle.
const HOSHI_IDLE: Record<number, number> = { 4: 0.2, 8: 1, 12: 0.56, 16: 0.19, 20: 0.12, 32: 0.1 };
const HOSHI_HKS_IDLE: Record<number, number> = { 4: 0.22, 8: 1, 12: 0.54, 14: 0.23, 16: 0.98, 20: 0.21, 24: 0.09 };
const HOSHI_ROAD: EngineSound = {
  ...BIG_FOUR,
  drive: [0.25, 0.35],
  rumble: 0.64, variation: 0.19, roar: [950, 0.44],
  harmonic: (k) => HOSHI_STOCK[k] ?? BIG_FOUR.harmonic(k),
  idle: (k) => HOSHI_IDLE[k] ?? 0,
  // Road Hoshi pass at 0:58: little sustained whistle, then a short rush across 2–4 kHz on lift.
  turbo: { level: 0.005, hz: [1000, 3300], hiss: 0.045, blowoff: [0.32, 0.65] },
  crackle: 4.3,
  pulses: { share: 0.5, level: 0.2, scatter: 1.2 },
  gain: [0.065, 0.17, 0.27],
  filter: [490, 17, 15],
  rasp: [0.105, 0.24, 0.45],
  free: {
    loud: 0.3, // Sport exhaust. Steel and race systems keep adding volume and drive.
    harmonic: (k) => HOSHI_HKS[k] ?? BIG_FOUR.harmonic(k),
    idle: (k) => HOSHI_HKS_IDLE[k] ?? 0,
    gain: [0.13, 0.115, 0.26],
    filter: [640, 16, 15],
    rasp: [0.095, 0.19, 0.29],
  },
};

// Idle peaks relative to the firing frequency (k = 4). Follow the simulated rpm
// rather than baking in each recording's warm-up speed. Keep some low firing tone
// when the recording microphone favours the upper harmonics.
// Golf exhaust.wav, 0:47–52: 36, 72 and 108 Hz, with a weaker cluster around 290 Hz.
// The recording has a sport pipe. Soften that upper cluster on the standard car.
const LJUNG_IDLE: Record<number, number> = { 4: 0.43, 8: 1, 12: 0.36, 16: 0.09, 20: 0.08, 28: 0.11, 32: 0.14, 36: 0.09 };
// 205 maybe-original.wav, 1:20: 57 Hz leads, then 86 Hz about 6 dB down.
const CORBEAU_IDLE: Record<number, number> = { 4: 0.38, 8: 1, 12: 0.52, 16: 0.31, 20: 0.32 };
// Integra exhaust-intake.wav, first 0.65 s before the blip: 142 Hz leads 57 Hz by 4–5 dB.
const KAZE_IDLE: Record<number, number> = { 4: 0.26, 8: 0.61, 12: 0.36, 16: 0.32, 18: 0.24, 20: 1, 24: 0.27 };
// M3 maybe-original.wav, 3:51.5–3:53.5 after slowing down: 55 and 83 Hz trade places.
const BAYERN_IDLE: Record<number, number> = { 4: 0.43, 8: 0.94, 10: 0.14, 12: 1, 16: 0.21, 20: 0.1 };

/** Exported for the sound test page (sound.html), which tunes it live. */
export const ENGINE_SOUND: Record<string, EngineSound> = {
  // With the sport exhaust the recording has 9 dB less at 1 kHz and 5–15 dB less above, relative to the firing
  // frequency, than SMALL_FOUR: a darker exhaust filter and less rasp.
  'Ljung 1600 S': {
    ...SMALL_FOUR,
    idle: (k) => (LJUNG_IDLE[k] ?? 0) * (k >= 28 ? 0.5 : 1),
    coastRasp: [0.06, 0.29],
    rumble: 0.78, variation: 0.15,
    free: { loud: 0.5, idle: (k) => LJUNG_IDLE[k] ?? 0, harmonic: (k) => LJUNG_FREE[k] ?? SMALL_FOUR.harmonic(k), filter: [680, 5, 6], rasp: [0.15, 0.2, 0.25], gain: [0.044, 0.05, 0.5] },
    pulses: { share: 0.45, level: 0.15, scatter: 1.2 },
  },
  'Nami 1.6 Roadster': {
    ...SMALL_FOUR,
    rumble: 0.8, variation: 0.08,
    harmonic: (k) => NAMI_ORDERS[k] ?? 0,
    filter: [2000, 20, 20],
    gain: [0.05, 0.055, 0.55],
    intakeHz: [520, 0, 0],
    intake: [0.52, 1.05, 0],
    rasp: [0.1, 0.14, 0.115],
    pulses: { share: 0.26, level: 0.16, scatter: 1.25 },
    // With the sports system, race catalyst and headers: under half the stock car's rasp, as the recording has it,
    // a fourteenth of the intake, and half as much exhaust again, 2 to 5 dB louder (A-weighted) than the stock car, where the
    // parts make a car with no such voice 4 dB louder.
    free: { loud: 0.9, harmonic: (k) => NAMI_FREE[k] ?? 0, filter: [2000, 20, 20], rasp: [0.035, 0.055, 0.04], gain: [0.074, 0.081, 0.81], intake: [0.038, 0.078, 0] },
  },
  'Corbeau 5 1.6 GTi': {
    ...SMALL_FOUR,
    idle: (k) => CORBEAU_IDLE[k] ?? 0,
    coastRasp: [0.32, 0.76],
    rumble: 0.37, variation: 0.14,
    rasp: [0.22, 0.19, 0.12],
    intake: [0.2, 0.36, 0],
    harmonic: (k) => CORBEAU_ORDERS[k] ?? SMALL_FOUR.harmonic(k),
    filter: [1460, 14, 14],
    pulses: { share: 0.35, level: 0.2, scatter: 1.2 },
  },
  // Road car: turbo but no anti-lag. A recording of a pull through the gears has mostly rushing air at 3–6 kHz that
  // follows the boost, and a whistle almost too faint to hear.
  // The turbo is heard with the turbo kit alone (career part), and is the 240 Turbo's.
  'Kvarn 240 GL': { ...KVARN_FOUR, roar: [1040, 0.53], filter: [840, 22, 18], rasp: [0.23, 0.28, 0.3], free: kvarnFree(0.9), turbo: KVARN_TURBO, pulses: { share: 0.6, level: 0.2, scatter: 1.2 } },
  // 240 vs ST, 7.8–10.1 s. The turbo muffles the second and third harmonics.
  'Kvarn 240 Turbo': { ...KVARN_FOUR, variation: 0.135, harmonic: (k) => k === 8 ? 0.225 : k === 12 ? 0.112 : KVARN_FOUR.harmonic(k), free: kvarnFree(0.7), turbo: KVARN_TURBO, crackle: 3.65, pulses: { share: 0.55, level: 0.2, scatter: 1.2 } },
  'Kaze 1.8 R': {
    ...SMALL_FOUR,
    idle: (k) => KAZE_IDLE[k] ?? 0,
    coastRasp: [0.68, 0.48],
    rumble: 0.45, variation: 0.16, roar: [990, 0.43],
    harmonic: (k) => KAZE_MILD[k] ?? SMALL_FOUR.harmonic(k),
    filter: [1800, 20, 15],
    rasp: [0.15, 0.2, 0.25],
    // Set by ear on sound.html: the level has to stay low, or the pulses sound as separate clicks.
    pulses: { share: 0.65, level: 0.1, scatter: 1 },
    cam: { rpm: 5400, level: 0.91, intake: 1.28, rasp: 1.04, drive: 0.18, harmonic: (k) => KAZE_WILD[k] ?? SMALL_FOUR.harmonic(k) },
    // Half the intake: the free exhaust has the harmonic it amplifies already. The richer wave carries less power for its
    // peak, so the wild cam's level is up, or the parts would make it quieter than the stock car's.
    free: { loud: 1, harmonic: (k) => KAZE_FREE_MILD[k] ?? 0, wild: { harmonic: (k) => KAZE_FREE_WILD[k] ?? 0, level: 1.32 }, filter: [1360, 17, 13], rasp: [0.12, 0.16, 0.18], intake: [0.12, 0.25, 0] },
  },
  // The Henry 1800's rasp and intake howl, unblown and revving past 7,000, with a note of its own. A recording of a stock
  // original, with the camera beside the road and on the boot lid, has its second to fourth harmonics at -3 to -14 dB of
  // the firing frequency and half orders 2.5 and 3.5 at -30 to -23; three dyno pulls have those two at -10, a hard warble.
  // Use a compromise between the two and retain the low end from the road recording.
  'Bayern 3 Sport': {
    ...HENRY_1800,
    idle: (k) => BAYERN_IDLE[k] ?? 0,
    coastRasp: [0.32, 0.4],
    rumble: 0.49, variation: 0.19, roar: [990, 0.49],
    filter: [560, 20, 12],
    rasp: [0.22, 0.18, 0.55],
    harmonic: (k) => BAYERN_ORDERS[k] ?? HENRY_1800.harmonic(k),
    // 2 dB under the Henry's, as this wave carries more power for its peak.
    gain: [0.064, 0.144, 0.24],
    pulses: { share: 0.6, level: 0.2, scatter: 1.2 },
    // A rally car on tarmac, recorded inside to 8,800 rpm: order 3 at -13 dB instead of the warble, and at 2 to 6 kHz some
    // 7 dB less hiss than the stock car's rasp gave. The harmonics are a little stronger here, as the cabin damps them.
    free: { loud: 1, harmonic: (k) => BAYERN_FREE[k] ?? HENRY_1800.harmonic(k), filter: HENRY_1800.filter, rasp: [0.12, 0.05, 0.45], gain: HENRY_1800.gain },
  },
  // The turbos, tuned by ear on sound.html.
  // The rally car retains a stronger low note under the cuts.
  'Henry Mesa 2.0 Turbo 4x4': { ...HENRY_TURBO, effect: 'mesa', rumble: 0.34, variation: 0.15, roar: [940, 0.41] },
  'Henry Mesa 2.0 4x4 Rally': { ...HENRY_TURBO, effect: 'mesa', rumble: 0.72, variation: 0.18, roar: [970, 0.48], rasp: [0.19, 0.09, 0.37], turbo: { level: 0.03, hz: [1000, 5650], hiss: 0.145, blowoff: [0.99, 0.65] } },
  // shortcut: the works hatchback has the saloon's four with a works car's turbo and crackle; tune it by ear on sound.html.
  'Henry Lens 2.0 Rally': { ...HENRY_TURBO, turbo: { level: 0.05, hz: [1000, 7300], hiss: 0.16, blowoff: [0.76, 0.45] }, crackle: 5 },
  'Hoshi 2.0 4WD': HOSHI_ROAD,
  // Softer bangs than the other rally cars', as its original's anti-lag was smoother than the Henrys' and Soras'.
  'Hoshi 2.0 4WD Rally': HOSHI_RALLY,
  'Volpe 2.0 Turbo 16V Rally': {
    ...RALLY_FOUR,
    rumble: 0.91, variation: 0.22, roar: [1010, 0.5],
    rasp: [0.17, 0.1, 0.34],
    harmonic: (k) => VOLPE_ORDERS[k] ?? RALLY_FOUR.harmonic(k),
    turbo: { level: 0.03, hz: [1000, 8450], hiss: 0.15, blowoff: [0.75, 0.4] },
    crackle: 5,
    pulses: { share: 0.5, level: 0.2, scatter: 1.2 },
  },
  'Brenner 5T Coupé Rally': { ...FIVE, effect: 'brenner' },
  'Sora 2.0 Turbo': { ...BOXER, effect: 'sora' },
  // The stage take has a stronger low note but less high rasp than the road car on rollers.
  'Sora II 2.0 Rally': { ...BOXER, effect: 'sora', rumble: 0.95, variation: 0.14, roar: [950, 0.52], rasp: [0.16, 0.09, 0.19], turbo: { level: 0.05, hz: [1000, 7500], hiss: 0.16, blowoff: [0.76, 0.45] }, crackle: 5 },
  'Corbeau 6 2.0 Rally': {
    ...RALLY_FOUR, effect: 'corbeau',
    idle: (k) => CORBEAU_RALLY_IDLE[k] ?? 0, idleUntilRpm: 1820,
    harmonic: (k) => CORBEAU_RALLY[k] ?? RALLY_FOUR.harmonic(k),
    rumble: 0.4, variation: 0.33, roar: [1170, 0.57],
    // As the revs rise, the intake emphasises the fourth harmonic, then the third.
    intakeHz: [730, -250, 0], intake: [0.32, 0.42, 0.09],
    drive: [0.34, 0.53], gain: [0.094, 0.15, 0.188],
    filter: [570, 14, 9], rasp: [0.18, 0.14, 0.19],
    pulses: { share: 0.58, level: 0.2, scatter: 1.32 },
    turbo: { level: 0.012, hz: [1100, 4650], hiss: 0.082, blowoff: [0.62, 0.29] },
  },
  // The Arashi's four is smooth and round. The firing frequency stands well ahead
  // of everything. Keep some of the stronger third harmonic in the lower part of the pull.
  // The turbo is tuned by ear on sound.html: a softer, lower whistle than the Hoshi's it started as, which shrieked.
  'Arashi III 2.0 Turbo': {
    ...RALLY_FOUR,
    rumble: 0.57, variation: 0.125,
    filter: [540, 20, 18],
    harmonic: (k) => ARASHI_ORDERS[k] ?? BIG_FOUR.harmonic(k),
    drive: [0.25, 0.35],
    turbo: { level: 0.015, hz: [1000, 4350], hiss: 0.05, blowoff: [0.65, 0.25] },
    crackle: 5,
    pulses: { share: 0.65, level: 0.2, scatter: 1.2 },
  },
  // Modern road car: a muffled turbo.
};

/** The exhaust pops' level for `loud` 1. */
const POP_LEVEL = 9;

/** Synthesised sound with Web Audio: engine, tyres/surface and crashes. */
export class Sound {
  /** Null until the first key press or click: until then nothing is to sound, and no time passes in it. */
  private ctx: AudioContext | null = null;
  /** The sound as built, waiting for that; null once closed. */
  private built: AudioContext | null = null;
  private master!: GainNode;
  private background!: GainNode;
  /** All but the body's own sounds, which steps back for a hard knock. */
  private rest!: GainNode;
  private knockLevel = 1;
  private panner!: StereoPannerNode;
  private engOsc!: OscillatorNode;
  private idleNote?: { osc: OscillatorNode; level: GainNode };
  private runningGain!: GainNode;
  private engDrive!: GainNode;
  private raspBand!: BiquadFilterNode;
  private engSound: EngineSound | null = null;
  /** The timbre the oscillator plays now: the car's, or its wild cam's, and how loud an exhaust it went through. */
  private engHarmonic: ((k: number) => number) | null = null;
  private engLoud = 0;
  private upgradeSounds = new UpgradeSoundCache();
  private lastVoice?: ReturnType<UpgradeSoundCache['get']>;
  private tuned?: EngineSound;
  private raspGain!: GainNode;
  private raspDepth!: GainNode;
  private pulseBand!: BiquadFilterNode;
  private pulseGain!: GainNode;
  private firingOsc!: OscillatorNode;
  /** The worklet that makes the rasp's pulses; null until the browser has loaded it, or if it refuses to. */
  private firing: AudioWorkletNode | null = null;
  private roarBand!: BiquadFilterNode;
  private roarGain!: GainNode;
  private roarDepth!: GainNode;
  private intakeFilter!: BiquadFilterNode;
  private intakeGain!: GainNode;
  /** The engine's cut on a shift: the exhaust's, and the intake's. */
  private shiftGains: GainNode[] = [];
  /** Where each part of the sound goes in, to come out as it sounds from the camera. */
  private exhaust!: AudioNode;
  private front!: AudioNode;
  private body!: AudioNode;
  private crash!: AudioNode;
  private views: ViewBus[] = [];
  private seen: [view: SoundView, across: number, along: number] = ['bakifrån nära', 1, 0];
  /** Which side the gravel's hiss, its wheelspin and the other surfaces are on. */
  private gravelSide!: StereoPannerNode;
  private spinSide!: StereoPannerNode;
  private otherSide!: StereoPannerNode;
  private exhaustBody!: BiquadFilterNode;
  private exhaustEdge!: BiquadFilterNode;
  private pressureGain!: GainNode;
  private engGain!: GainNode;
  private engFilter!: BiquadFilterNode;
  private rollGain!: GainNode;
  private rollFilter!: BiquadFilterNode;
  private slipGain!: GainNode;
  private slipFilter!: BiquadFilterNode;
  private snowSide!: StereoPannerNode;
  private snowGain!: GainNode;
  private bodyNoise = new BodyNoise();
  private landings = new LandingDetector();
  /** Three of each, so the same one isn't heard over and over. */
  private suspensionBuffers!: Record<'landing' | 'knock', AudioBuffer[]>;
  private suspensionVoices = new Set<AudioBufferSourceNode>();
  suspensionEnabled = true;
  private stoneGain!: GainNode;
  private stones!: GravelSound;
  private asphalt!: AsphaltSound;
  stonesEnabled = true;
  private gravelGain!: GainNode;
  private gravelTicks!: GainNode;
  private sprayGain!: GainNode;
  private spraySide!: StereoPannerNode;
  private snowTone!: BiquadFilterNode;
  private spinGain!: GainNode;
  private turboOsc!: OscillatorNode;
  private turboGain!: GainNode;
  private hissFilter!: BiquadFilterNode;
  private wiping = false;
  private wipeGain!: GainNode;
  private wipeFilter!: BiquadFilterNode;
  private hissGain!: GainNode;
  private lastGear = 0;
  private lastPedal = 0;
  private preparedEffect?: EngineSound['effect'];
  private brenner?: { shift: AudioBuffer; lift: AudioBuffer };
  private launchBuffer?: { launch: AudioBuffer; cuts: AudioBuffer };
  private limiterGain!: GainNode;
  private bangBuffer?: AudioBuffer;
  private lastBang = -1;
  private launchVoice?: { source: AudioBufferSourceNode; gain: GainNode }[];
  /** When the blow-off may sound again, so shifting and lifting don't give two. */
  private blowoffUntil = 0;
  flutterEnabled = true;
  private release = new FlutterRelease();
  private flutterGain?: GainNode;
  private pops = new ExhaustPops();
  /** The size (0–1) of a flame the exhaust spat with a bang or pop since the car's model last took it; 0 for none. */
  flame = 0;
  private noise!: AudioBuffer;
  /** The same noise, pink, for the crashes. */
  private pinkNoise!: AudioBuffer;
  /** Sparse random clicks, the raw stuff of an exhaust pop. */
  private crackle!: AudioBuffer;
  /** The crowd's cheering, made the first time a crowd is near. */
  private cheerGain: GainNode | null = null;
  get muted() {
    return !settings.sound;
  }
  /** Distance attenuation, 0–1, e.g. for the cars behind the main menu. */
  private volume = 1;
  private noteMix!: GainNode;
  private unsubscribe?: () => void;

  focusNotes(active: boolean) {
    if (!this.ctx) return;
    this.noteMix.gain.setTargetAtTime(active ? 10 ** (-4 / 20) : 1, this.ctx.currentTime, active ? 0.025 : 0.14);
  }

  // Browsers require a user gesture before audio may start. Capture: the menus stop the key presses.
  private start = () => {
    this.stopListening();
    this.ctx = this.built!;
    void this.ctx.resume();
    // What has changed since it was built.
    this.setVolume(this.volume);
    for (const bus of this.views) bus.set(...this.seen, this.ctx.currentTime);
  };

  /**
   * Builds the whole sound at once, tenths of a second of work: behind the loading screen, not at the first key press,
   * which is often the throttle at the start. `snow`: whether the car can drive on any.
   */
  constructor(private snow = true, private monitor?: (ctx: AudioContext, output: AudioNode) => void) {
    this.build();
    addEventListener('keydown', this.start, true);
    addEventListener('pointerdown', this.start);
  }

  private stopListening() {
    removeEventListener('keydown', this.start, true);
    removeEventListener('pointerdown', this.start);
  }

  /** Turns the sound off for good. */
  close() {
    this.stopListening();
    this.unsubscribe?.();
    void this.built?.close();
    this.built = this.ctx = null;
  }

  /** pan: -1 = left, 1 = right. */
  setVolume(v: number, pan = 0) {
    this.volume = v;
    if (this.ctx) this.panner.pan.setTargetAtTime(pan, this.ctx.currentTime, 0.05);
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5 * v, this.ctx.currentTime, 0.05);
  }

  private build() {
    const ctx = (this.built = new AudioContext());
    // Where the browser would let it start already, it still waits for the gesture.
    void ctx.suspend();
    this.master = ctx.createGain();
    this.background = ctx.createGain();
    this.rest = ctx.createGain();
    this.rest.connect(this.master);
    this.background.connect(this.rest);
    this.noteMix = ctx.createGain();
    this.noteMix.connect(this.background);
    this.stoneGain = ctx.createGain();
    this.exhaust = this.view('exhaust', this.noteMix);
    this.front = this.view('front', this.noteMix);
    this.crash = this.view('crash', this.rest);
    this.body = this.view('body', this.master);
    const road = this.view('road', this.background);
    // Not placed(): in the middle a panner leaves a stereo source as loud as it was.
    [this.gravelSide, this.spinSide, this.otherSide, this.spraySide] = [0, 1, 2, 3].map(() => {
      const side = ctx.createStereoPanner();
      side.connect(road);
      return side;
    }) as [StereoPannerNode, StereoPannerNode, StereoPannerNode, StereoPannerNode];
    this.stoneGain.connect(this.body);
    this.asphalt = new AsphaltSound(ctx, this.view('road', this.rest));
    this.master.gain.value = this.muted ? 0 : 0.5 * this.volume;
    this.panner = ctx.createStereoPanner();
    const effects = ctx.createGain();
    const mixLevel = () => volume('master') * volume('effects');
    effects.gain.value = mixLevel();
    this.unsubscribe = onVolumeChange(() => effects.gain.setTargetAtTime(mixLevel(), ctx.currentTime, 0.02));
    this.master.connect(effects).connect(this.panner);
    this.panner.connect(outputCeiling(ctx, ctx.destination, this.monitor));

    // Looped white noise, shared by engine rasp, rolling, slip and crash sounds.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.pinkNoise = pinked(ctx, this.noise);
    // A pop on a dyno recording is a dense burst of separate clicks, under a millisecond apart, not a smooth hiss,
    // which sounds like rattling cardboard.
    this.crackle = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const c = this.crackle.getChannelData(0);
    for (let i = 0; i < c.length; i += Math.ceil(ctx.sampleRate * (0.0002 + Math.random() * 0.001))) c[i] = (Math.random() < 0.5 ? -1 : 1) * (0.3 + 0.7 * Math.random());
    const src = ctx.createBufferSource();
    src.buffer = this.noise;

    // Engine: the timbre is set per car in update().
    this.engOsc = ctx.createOscillator();
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 255) * 2 - 1) * 3);
    shaper.curve = curve;
    this.engDrive = ctx.createGain();
    this.runningGain = ctx.createGain();
    this.engOsc.connect(this.runningGain).connect(this.engDrive).connect(shaper);

    // Rasp: noise pulsing in time with the firings.
    const raspBand = (this.raspBand = ctx.createBiquadFilter());
    raspBand.type = 'bandpass';
    raspBand.Q.value = 0.7;
    this.raspGain = ctx.createGain();
    this.raspGain.gain.value = 0;
    this.raspDepth = ctx.createGain();
    this.raspDepth.gain.value = 0;
    this.engOsc.connect(this.raspDepth).connect(this.raspGain.gain);
    src.connect(raspBand).connect(this.raspGain).connect(shaper);
    // The same rasp from one pulse per firing, once the worklet is in; see FIRING_WORKLET. It goes round the distortion,
    // which clips pulses this tall to the same flat top whatever their height.
    const pulseBand = (this.pulseBand = ctx.createBiquadFilter());
    pulseBand.type = 'bandpass';
    pulseBand.Q.value = 0.7;
    this.pulseGain = ctx.createGain();
    this.pulseGain.gain.value = 0;
    pulseBand.connect(this.pulseGain);
    // Starts together with the engine oscillator at the same pace, times its first guess at the firings.
    this.firingOsc = ctx.createOscillator();
    this.firingOsc.type = 'sawtooth';
    this.firingOsc.frequency.value = 440 * 4;
    this.firingOsc.start();
    void this.loadFiring(ctx);
    // Roar: the same, low.
    const roarBand = (this.roarBand = ctx.createBiquadFilter());
    roarBand.type = 'lowpass';
    roarBand.frequency.value = ROAR.lowpass;
    this.roarGain = ctx.createGain();
    this.roarGain.gain.value = 0;
    this.roarDepth = ctx.createGain();
    this.roarDepth.gain.value = 0;
    this.engOsc.connect(this.roarDepth).connect(this.roarGain.gain);
    src.connect(roarBand).connect(this.roarGain).connect(shaper);

    // Exhaust: deep low-pass. Intake: resonant tone that takes over at high rpm.
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.Q.value = 1.5;
    this.shiftGains = [this.exhaust, this.front].map((end) => {
      const g = ctx.createGain();
      g.connect(end);
      return g;
    });
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.limiterGain = ctx.createGain();
    this.pressureGain = ctx.createGain();
    this.exhaustBody = new BiquadFilterNode(ctx, { type: 'peaking', Q: 3 });
    this.exhaustEdge = new BiquadFilterNode(ctx, { type: 'peaking', Q: 2 });
    shaper.connect(this.pressureGain).connect(this.engFilter)
      .connect(this.exhaustBody).connect(this.exhaustEdge).connect(this.engGain).connect(this.limiterGain).connect(this.shiftGains[0]!);
    this.pulseGain.connect(this.engFilter);
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.Q.value = 6;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    this.pressureGain.connect(this.intakeFilter).connect(this.intakeGain).connect(this.shiftGains[1]!);
    this.engOsc.start();

    // Turbo: a pure tone that follows boost.
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'triangle';
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain).connect(this.front);
    this.turboOsc.start();

    src.loop = true;
    src.start();
    [this.wipeFilter, this.wipeGain] = this.noiseBranch(src, 'bandpass', this.front);
    this.wipeFilter.Q.value = 1.8;
    [this.hissFilter, this.hissGain] = this.noiseBranch(src, 'bandpass', this.front);
    this.hissFilter.Q.value = 2;
    // The left and right wheels each roll over their own bit of road, so each ear has a noise of its own.
    const tyres = ctx.createBufferSource();
    tyres.buffer = ctx.createBuffer(2, ctx.sampleRate * 3, ctx.sampleRate);
    for (const c of [0, 1]) {
      const n = tyres.buffer.getChannelData(c);
      for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    }
    tyres.loop = true;
    tyres.start();
    [this.rollFilter, this.rollGain] = this.noiseBranch(tyres, 'lowpass', this.otherSide);
    [this.slipFilter, this.slipGain] = this.noiseBranch(tyres, 'bandpass', this.otherSide);
    this.snowGain = ctx.createGain();
    this.snowGain.gain.value = 0;
    // Against the underbody, but stepping back for the pace notes and the knocks.
    this.snowSide = ctx.createStereoPanner();
    this.snowTone = ctx.createBiquadFilter();
    this.snowTone.type = 'highshelf';
    this.snowTone.frequency.value = 1800;
    this.snowGain.connect(this.snowTone).connect(this.snowSide).connect(this.view('body', this.noteMix));
    if (this.snow) {
      const snow = ctx.createBufferSource();
      snow.buffer = ctx.createBuffer(2, ctx.sampleRate * SNOW_SECONDS, ctx.sampleRate);
      for (const c of [0, 1]) renderSnow(snow.buffer.getChannelData(c), ctx.sampleRate);
      snow.loop = true;
      snow.start();
      snow.connect(this.snowGain);
    }

    // Gravel: pink hiss and stones clicking against the underbody, and pink noise through a band-pass for wheelspin.
    const sr = ctx.sampleRate;
    const clicks = ctx.createBuffer(2, sr * 5, sr);
    for (const c of [0, 1]) {
      const k = clicks.getChannelData(c);
      for (let at = 0; at < k.length; at -= (Math.log(1 - Math.random()) * sr) / GRAVEL.stones) {
        const size = GRAVEL.click * GRAVEL.spread ** -Math.random();
        // A write past the end is ignored.
        for (let i = 0; i < 3; i++) k[Math.floor(at + Math.random() * GRAVEL.span * sr)] += (Math.random() < 0.5 ? -size : size) * (0.5 + 0.5 * Math.random());
      }
    }
    const stones = ctx.createBufferSource();
    stones.buffer = clicks;
    stones.loop = true;
    stones.start();
    const tick = ctx.createBiquadFilter();
    tick.type = 'bandpass';
    [tick.frequency.value, tick.Q.value] = GRAVEL.tick as [number, number];
    const pink = ctx.createBufferSource();
    pink.buffer = pinked(ctx, tyres.buffer);
    pink.loop = true;
    pink.start();
    const [hiss, gravelGain] = this.noiseBranch(pink, 'lowpass', this.gravelSide);
    [hiss.frequency.value, hiss.Q.value] = GRAVEL.hiss as [number, number];
    this.gravelGain = gravelGain;
    this.gravelTicks = ctx.createGain();
    stones.connect(tick).connect(this.gravelTicks).connect(gravelGain);
    const [spray, sprayGain] = this.noiseBranch(pink, 'bandpass', this.spraySide);
    spray.frequency.value = 3600;
    spray.Q.value = 0.7;
    this.sprayGain = sprayGain;
    const [spin, spinGain] = this.noiseBranch(pink, 'bandpass', this.spinSide);
    [spin.frequency.value, spin.Q.value] = GRAVEL.spin as [number, number];
    this.spinGain = spinGain;
    this.stones = new GravelSound(ctx, this.stoneGain);
    const hits = (render: typeof renderKnock) => [0, 1, 2].map(() => {
      const buffer = ctx.createBuffer(1, Math.ceil(sr * SUSPENSION_SECONDS), sr);
      render(buffer.getChannelData(0), sr);
      return buffer;
    });
    this.suspensionBuffers = { landing: hits(renderLanding), knock: hits(renderKnock) };
  }

  private async loadFiring(ctx: AudioContext) {
    try {
      const url = URL.createObjectURL(new Blob([FIRING_WORKLET], { type: 'text/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url);
      } catch (e) {
        // A page opened from a file can't load a blob module in Chromium; the same code inline can.
        if (location.protocol !== 'file:') throw e;
        await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,' + encodeURIComponent(FIRING_WORKLET));
      } finally {
        URL.revokeObjectURL(url);
      }
      if (this.built !== ctx) return;
      const node = new AudioWorkletNode(ctx, 'firing', { numberOfInputs: 1, numberOfOutputs: 2, outputChannelCount: [1, 1] });
      this.firingOsc.connect(node).connect(this.pulseBand);
      node.connect(this.pressureGain.gain, 1);
      this.firing = node;
    } catch {
      // The noise rasp stays.
    }
  }

  /** Soft rubber on wet glass, reversing with the blades. */
  wipe(speed: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const motion = this.seen[0] === 'förarvy' ? Math.abs(speed) : 0;
    if (!motion && !this.wiping) return;
    this.wiping = motion > 0;
    this.wipeFilter.frequency.setTargetAtTime(260 + 340 * motion + 45 * speed, t, 0.03);
    this.wipeGain.gain.setTargetAtTime(0.085 * motion, t, 0.025);
  }

  private noiseBranch(src: AudioNode, type: BiquadFilterType, output: AudioNode): [BiquadFilterNode, GainNode] {
    const f = this.built!.createBiquadFilter();
    f.type = type;
    const g = this.built!.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(output);
    return [f, g];
  }

  private view(part: SoundPart, output: AudioNode) {
    const bus = new ViewBus(this.built!, part, output);
    bus.set(...this.seen, this.built!.currentTime);
    this.views.push(bus);
    return bus.input;
  }

  /** Called once per frame. `across`: how much the car's right is to the right in the picture; `along`: how much its nose is (-1 to 1). */
  setView(view: SoundView, across: number, along: number) {
    // Only on a change: each one adds to the browser's lists of scheduled values.
    const [was, a, b] = this.seen;
    if (view === was && Math.abs(across - a) < 0.02 && Math.abs(along - b) < 0.02) return;
    this.seen = [view, across, along];
    if (this.ctx) for (const bus of this.views) bus.set(view, across, along, this.ctx.currentTime);
  }

  /** Pauses all sound, e.g. while the pause menu is open. */
  setPaused(paused: boolean) {
    if (!this.ctx) return;
    void (paused ? this.ctx.suspend() : this.ctx.resume());
    // Sound may have been turned on or off in the settings during the pause.
    if (!paused) this.setVolume(this.volume);
  }

  toggleMute() {
    settings.sound = !settings.sound;
    this.setVolume(this.volume);
  }

  muteBackground(on: boolean) {
    if (this.ctx) this.background.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.015);
  }

  muteAsphalt(on: boolean) {
    if (this.ctx) this.asphalt.out.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.015);
  }

  stepRoad(car: Car, dt: number) {
    if (!this.ctx || this.muted) return;
    if (this.suspensionEnabled) {
      const ground = car.damageEvents.some(e => e.kind === 'ground' && e.impulse >= CRASH.least);
      const landing = this.landings.step(car, dt, ground);
      if (landing) this.playSuspension('landing', landing);
      const knock = this.bodyNoise.step(car, dt);
      if (knock) this.playSuspension('knock', knock.strength, knock.pan);
    }
    this.stepGravel(car, dt);
  }

  playSuspension(kind: 'landing' | 'knock', strength: number, pan = 0) {
    const ctx = this.ctx;
    // The knocks leave room for a landing.
    if (!ctx || !this.suspensionEnabled || this.muted || this.suspensionVoices.size >= (kind === 'knock' ? 3 : 5)) return;
    const buffers = this.suspensionBuffers[kind];
    const source = ctx.createBufferSource();
    source.buffer = buffers[Math.floor(Math.random() * buffers.length)]!;
    source.playbackRate.value = 0.94 + Math.random() * 0.12;
    const gain = ctx.createGain();
    gain.gain.value = strength * this.knockLevel * (kind === 'knock' ? KNOCK_LEVEL : 1);
    const t = ctx.currentTime;
    if (kind === 'landing') {
      this.rest.gain.setTargetAtTime(1 + (LANDING_DUCK - 1) * strength, t, 0.004);
      this.rest.gain.setTargetAtTime(1, t + 0.1, 0.06);
    }
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    source.connect(gain).connect(side).connect(this.body);
    this.suspensionVoices.add(source);
    source.onended = () => this.suspensionVoices.delete(source);
    source.start();
  }

  stepGravel(car: Car, dt: number) {
    if (!this.ctx || !this.stonesEnabled || this.muted) return;
    this.stones.step(car, dt);
  }

  resetDrivingSounds() {
    this.landings.reset();
    this.bodyNoise.reset();
    for (const voice of this.suspensionVoices) voice.stop();
    this.suspensionVoices.clear();
    this.stones.reset();
    this.release.reset();
    this.stopLaunch();
    this.blowoffUntil = 0;
    this.stopFlutter();
    this.lastGear = 0;
    this.lastPedal = 0;
  }

  /** The test page can edit the underlying engine while keeping the fitted parts. */
  refreshEngine() {
    this.tuned = undefined;
    this.engHarmonic = null;
  }

  /** Called once per frame. */
  update(car: Car, throttle: number, { onStartLine = false, shiftSound = true, box, stage }: {
    stage?: Stage;
    onStartLine?: boolean;
    shiftSound?: boolean;
    box?: ReturnType<typeof shiftProfile>;
  } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const tau = 0.03;
    const dtn = car.drivetrain;
    const voice = this.upgradeSounds.get(car.params);
    box ??= voice.box;

    // Read the previous pedal and gear before turbo() advances them.
    const strike = shiftSound && forwardShift(this.lastGear, dtn.gear);
    const cutting = shiftSound && dtn.shiftTimer > 0 && dtn.gear > 0;
    const cut = 1 - (1 - box.cut) * (0.5 + 0.5 * throttle);
    for (const g of this.shiftGains) g.gain.setTargetAtTime(cutting ? cut : 1, t, cutting ? (box.hard ? 0.003 : 0.022) : box.release);
    if (strike) {
      const src = ctx.createBufferSource();
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.12), ctx.sampleRate);
      renderShift(buffer.getChannelData(0), ctx.sampleRate, box, this.lastPedal, dtn.gear < this.lastGear);
      src.buffer = buffer;
      src.connect(this.body);
      src.start(t + Math.max(0, dtn.shiftTimer) * box.engage);
    }

    if (voice !== this.lastVoice || !this.tuned) {
      this.lastVoice = voice;
      this.tuned = colourEngine(ENGINE_SOUND[car.params.name] ?? BIG_FOUR, voice);
    }
    const es = this.tuned;
    const response = EXHAUST_RESPONSES[car.params.name];
    if (es !== this.engSound) {
      if (response) {
        this.exhaustBody.frequency.value = response.body[0];
        this.exhaustEdge.frequency.value = response.edge[0];
      }
      this.engSound = es;
      this.engHarmonic = null;
      this.raspBand.frequency.value = this.pulseBand.frequency.value = es.raspHz;
    }

    const half = dtn.rpm / 120;
    if (es.effect !== this.preparedEffect) this.prepareExhaust(car.params.name);
    // Keep the same cut pattern across limiter dips and as the clutch bites.
    const holding = dtn.limiterCut || (this.launchVoice && dtn.rpm > dtn.engine.limiterRpm - 450);
    const launch = holding && throttle >= 0.7 && dtn.shiftTimer <= 0 ? this.launchBuffer : null;
    // The pulses already include the cuts. Avoid triggering a second bang.
    const thr = dtn.limiterCut && !launch ? 0 : throttle;
    // The wild cam only runs under throttle, as the real switch wants load as well as revs.
    const cam = es.cam && thr > 0 && dtn.rpm >= es.cam.rpm ? es.cam : undefined;
    const harmonic = cam?.harmonic ?? es.harmonic;
    // A freer exhaust (career parts): more rumble, louder, brighter and raspier.
    const loud = car.params.exhaust?.loud ?? 0;
    const free = es.free ? Math.min(1, loud / es.free.loud) : 0;
    const camLevel = cam ? cam.level * (1 + ((es.free?.wild?.level ?? 1) - 1) * free) : 1;
    const mix = <T extends number[]>(a: T, b?: T) => (b && free ? (a.map((v, i) => v + (b[i]! - v) * free) as T) : a);
    const filter = mix(es.filter, es.free?.filter);
    const raspBy = mix(es.rasp, es.free?.rasp);
    const gain = mix(es.gain, es.free?.gain);
    const intake = mix(es.intake, es.free?.intake);
    if (harmonic !== this.engHarmonic || loud !== this.engLoud) {
      this.engHarmonic = harmonic;
      this.engLoud = loud;
      const real = new Float32Array(41);
      const imag = new Float32Array(41);
      // The calibrated low orders already account for the pipe, including on works cars.
      const freed = (cam && es.free?.wild?.harmonic) || es.free?.harmonic;
      for (let k = 1; k <= 40; k++) {
        const base = harmonic(k);
        const value = base + free * ((freed?.(k) ?? base) - base);
        const amplitude = value * (k <= 3 ? (es.rumble ?? 1 + 0.5 * loud) : 1);
        // Keep the low orders in phase. On the high-revving fours, aligning all
        // upper partials creates a single sharp tick every two crank revolutions.
        const angle = (response?.spread ?? 0) * Math.max(0, k - 8) ** 2;
        real[k] = amplitude * Math.sin(angle);
        imag[k] = amplitude * Math.cos(angle);
      }
      this.engOsc.setPeriodicWave(ctx.createPeriodicWave(real, imag));
      if (es.idle) {
        real.fill(0);
        if (!this.idleNote) {
          const osc = ctx.createOscillator();
          const level = ctx.createGain();
          level.gain.value = 0;
          osc.connect(level).connect(this.engDrive);
          osc.start(t);
          this.idleNote = { osc, level };
        }
        for (let k = 1; k <= 40; k++) {
          const stock = es.idle(k);
          imag[k] = stock + free * ((es.free?.idle?.(k) ?? stock) - stock);
        }
        this.idleNote.osc.setPeriodicWave(ctx.createPeriodicWave(real, imag));
      } else if (this.idleNote) {
        this.idleNote.osc.stop(t);
        this.runningGain.gain.setValueAtTime(1, t);
        this.idleNote = undefined;
      }
    }
    // 0 at idle, 1 at the limiter. The engine doesn't like it above ~4500 rpm, so it sounds strained there.
    const { idleRpm, limiterRpm } = dtn.engine;
    const rev = Math.min(1, Math.max(0, (dtn.rpm - idleRpm) / (limiterRpm - idleRpm)));
    this.knockLevel = knockOverEngine(rev, loud);
    const strain = Math.max(0, (dtn.rpm - 4500) / (limiterRpm - 4500));
    // Small random rpm variation so the tone isn't perfectly steady.
    const jitter = es.effect === 'corbeau' ? 0.012 + 0.018 * thr : 0.012;
    const wobble = half * (1 + (Math.random() - 0.5) * jitter);
    const revTime = cutting ? (box.hard ? 0.012 : 0.075) : tau;
    this.engOsc.frequency.setTargetAtTime(wobble, t, revTime);
    if (this.idleNote) {
      const idle = Math.min(1, Math.max(0, 1 - (dtn.rpm - (es.idleUntilRpm ?? idleRpm)) / 800));
      this.idleNote.osc.frequency.setTargetAtTime(wobble, t, revTime);
      this.idleNote.level.gain.setTargetAtTime(idle, t, tau);
      this.runningGain.gain.setTargetAtTime(1 - idle, t, tau);
    }
    this.firingOsc.frequency.setTargetAtTime(wobble * (es.firings ?? 4), t, revTime);
    this.engDrive.gain.setTargetAtTime(es.drive[0] + (es.drive[1] - es.drive[0]) * thr + (cam?.drive ?? 0) + 0.1 * loud, t, tau);
    const cutoff = (filter[0] + half * (filter[1] + filter[2] * thr)) * (1 + 0.3 * loud);
    this.engFilter.frequency.setTargetAtTime(cutoff, t, tau);
    this.exhaustBody.gain.setTargetAtTime(response ? resonanceDb(response.body, rev, thr) : 0, t, tau);
    this.exhaustEdge.gain.setTargetAtTime(response ? resonanceDb(response.edge, rev, thr) : 0, t, tau);
    const level = (gain[0] + gain[1] * thr + gain[2] * rev * rev) * camLevel * (1 + 0.3 * loud);
    if (launch) this.playLaunch(launch, onStartLine);
    else this.stopLaunch();
    this.engGain.gain.setTargetAtTime(level, t, tau);
    let rasp = (raspBy[0] + raspBy[1] * thr + raspBy[2] * strain) * (cam?.rasp ?? 1) * (1 + 0.6 * loud);
    // Use pedal position so limiter cuts at full throttle retain the loaded rasp.
    if (es.coastRasp) {
      const [low, high] = es.coastRasp;
      const coast = low + (high - low) * Math.min(1, rev * 3);
      rasp *= coast + (1 - coast) * throttle;
    }
    const pulses = es.pulses ?? NO_PULSES;
    const share = this.firing ? pulses.share : 0;
    this.raspGain.gain.setTargetAtTime(rasp * (1 - share), t, tau);
    this.raspDepth.gain.setTargetAtTime(rasp * (1 - share) * (response?.depth ?? 1), t, tau);
    // Times 3, the distortion's gain for small signals, which the noise gets and the pulses skip.
    this.pulseGain.gain.setTargetAtTime(rasp * share * pulses.level * 3, t, tau);
    // On lift the firing energy falls while the engine is still spinning fast.
    // Let low-speed idle retain its pulses but take the flutter out of overrun.
    const variation = (es.variation ?? 0) * (1 - 0.45 * rev * (1 - thr));
    this.firing?.parameters.get('variation')?.setTargetAtTime(variation, t, tau);
    this.firing?.parameters.get('scatter')?.setTargetAtTime(pulses.scatter, t, tau);
    this.firing?.parameters.get('low')?.setTargetAtTime(1 - rev, t, tau);
    // Extra turbulence builds with load. At low speed keep space between
    // individual firings, especially on the boxer and the five.
    const load = thr * Math.min(1, rev * 1.4);
    const roarHz = ROAR.lowpass + ((es.roar?.[0] ?? ROAR.lowpass) - ROAR.lowpass) * load;
    this.roarBand.frequency.setTargetAtTime(roarHz, t, tau);
    const roar = ROAR.level[0] + (ROAR.level[1] - ROAR.level[0]) * thr
      + ((es.roar?.[1] ?? ROAR.level[1]) - ROAR.level[1]) * load;
    this.roarGain.gain.setTargetAtTime(roar, t, tau);
    this.roarDepth.gain.setTargetAtTime(roar, t, tau);
    this.intakeFilter.frequency.setTargetAtTime(es.intakeHz[0] + es.intakeHz[1] * rev + es.intakeHz[2] * half, t, tau);
    this.intakeGain.gain.setTargetAtTime(thr * (intake[0] + intake[1] * rev + intake[2] * strain) * camLevel * (cam?.intake ?? 1), t, tau);
    this.turbo(es, car.params, dtn.rpm, dtn.shiftTimer > 0 ? 0 : thr, throttle, dtn.boost, dtn.gear, t, loud, dtn.shiftTimer > 0);

    this.asphalt.update(car);


    // Tyres on the rest: rolling noise by speed, slip sound by how much the wheels slide.
    let slip = 0;
    let contacts = 0;
    let gravel = 0;
    let asphalt = 0;
    let spin = 0;
    let snow = 0;
    let snowSlide = 0;
    let snowRoll = 0, snowTreble = 0, gravelRoll = 0, grit = 0;
    const wet = wetRoad(car.world.weather);
    let plough = 0;
    /** Left and right wheels' share of each sound, for its side. */
    const sides = { spray: [0, 0], gravel: [0, 0], spin: [0, 0], snow: [0, 0], other: [0, 0] };
    const count: Partial<Record<SurfaceId, number>> = {};
    for (const [i, w] of car.wheels.entries()) {
      this.stones.density[i] = 1;
      if (!w.contact) continue;
      const side = car.params.wheels[i]!.left ? 0 : 1;
      contacts++;
      if (w.surface === 'gravel') {
        gravel++;
        const slide = gravelSlip(w, car.speed, car.params.wheelRadius);
        spin += slide;
        const road = stage ? roadUnder(stage, w.contactW.x, w.contactW.z) : null;
        const detail = gravelDetail(road, wet, slide);
        this.stones.density[i] = detail.density;
        grit += detail.density;
        gravelRoll += detail.roll;
        sides.gravel[side]! += detail.roll;
        sides.spray[side]! += detail.spray;
        sides.spin[side]! += slide;
        continue;
      }
      if (w.surface === 'snow' || w.surface === 'snowbank') {
        snow++;
        snowSlide += gravelSlip(w, car.speed, car.params.wheelRadius);
        plough += w.plough;
        const road = stage && w.surface === 'snow' ? roadUnder(stage, w.contactW.x, w.contactW.z) : null;
        const detail = snowDetail(road, car.world.weather === 'thaw');
        snowRoll += detail.roll;
        snowTreble += detail.treble;
        sides.snow[side]! += detail.roll + w.plough / 1000;
        sides.spray[side]! += detail.spray;
        continue;
      }
      if (w.surface === 'asphalt') {
        asphalt++;
        continue;
      }
      sides.other[side]!++;
      count[w.surface] = (count[w.surface] ?? 0) + 1;
      slip += Math.min(1, Math.abs(w.kappa) * 2 + Math.abs(w.tanAlpha) * 2.5);
    }
    this.stones.update(car, this.stonesEnabled);
    if (contacts === 0) {
      for (const g of [this.rollGain, this.slipGain, this.gravelGain, this.spinGain, this.snowGain, this.sprayGain]) g.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    for (const [pan, [left, right]] of [[this.spraySide, sides.spray], [this.gravelSide, sides.gravel], [this.spinSide, sides.spin], [this.snowSide, sides.snow], [this.otherSide, sides.other]] as [StereoPannerNode, [number, number]][])
      if (left + right) pan.pan.setTargetAtTime(balance(left, right), t, 0.05);
    const speed = Math.min(1, car.speed / 40);
    this.sprayGain.gain.setTargetAtTime(speed * (sides.spray[0]! + sides.spray[1]!) / 4 * 1.45, t, 0.045);
    this.snowTone.gain.setTargetAtTime(snow && !plough ? snowTreble / snow : 0, t, 0.06);
    this.gravelTicks.gain.setTargetAtTime(gravel ? Math.sqrt(grit / gravel) : 1, t, 0.04);
    const roadLevel = gravel ? gravelMix(car.speed, throttle, spin / gravel) : 1;
    this.stoneGain.gain.setTargetAtTime(roadLevel, t, 0.065);
    this.gravelGain.gain.setTargetAtTime(speed * gravelRoll / 4 * GRAVEL.level[0] * Math.sqrt(roadLevel), t, tau);
    this.spinGain.gain.setTargetAtTime(spin / 4 * GRAVEL.level[1], t, tau);
    const { roll, slide, bank, most } = SNOW_LEVEL;
    this.snowGain.gain.setTargetAtTime(Math.min(most, speed * snowRoll / 4 * roll + snowSlide / 4 * slide + plough / bank * SNOW_LEVEL.plough), t, tau);
    // Keep the dominant other surface beside the actual shares of gravel, snow and asphalt.
    const other = contacts - gravel - snow - asphalt;
    if (!other) {
      this.rollGain.gain.setTargetAtTime(0, t, tau);
      this.slipGain.gain.setTargetAtTime(0, t, tau);
      return;
    }
    const surf = (Object.keys(count) as (keyof typeof SURFACE_SOUND)[]).reduce((a, b) => (count[a]! >= count[b]! ? a : b));
    const s = SURFACE_SOUND[surf];
    const slipAmt = Math.max(0, slip / other - 0.15) * Math.min(1, car.speed / 3);
    this.rollGain.gain.setTargetAtTime(speed * (other / 4) * 0.25 * s.level, t, tau);
    this.slipGain.gain.setTargetAtTime(slipAmt * (other / contacts) * 0.5 * s.level, t, tau);
    this.rollFilter.frequency.setTargetAtTime(s.roll * (0.6 + speed), t, tau);
    this.slipFilter.frequency.setTargetAtTime(s.slip, t, tau);
    this.slipFilter.Q.setTargetAtTime(s.q, t, tau);
  }

  /**
   * Boost and the turbo tone. Off throttle, anti-lag holds the boost;
   * without it the boost is released through the blow-off valve. Bangs and pops in the exhaust: ExhaustPops.
   */
  private turbo(es: EngineSound, car: Car['params'], rpm: number, thr: number, pedal: number, pressure: number, gear: number, t: number, loud: number, shifting: boolean) {
    // Whistle, hiss, bangs and blow-off all follow the boost the physics has in the intake.
    const params = car.engine.turbo;
    const antilag = params?.antilag ?? 0;
    const tb = turboSound(es, params?.bar ?? 0);
    const hz = tb ? tb.hz[0] + (tb.hz[1] - tb.hz[0]) * pressure : 1000;
    // The intake remains pressurised on the line. The cuts mask most of its whistle.
    const turboLevel = this.launchVoice && (es.effect === 'sora' || es.effect === 'mesa') ? 0.12 : 1;
    this.turboOsc.frequency.setTargetAtTime(hz, t, 0.05);
    this.turboGain.gain.setTargetAtTime(tb ? tb.level * turboLevel * pressure ** 2 : 0, t, 0.05);
    this.hissFilter.frequency.setTargetAtTime(hz, t, 0.05);
    this.hissGain.gain.setTargetAtTime((tb?.hiss ?? 0) * turboLevel * pressure ** 2, t, 0.05);

    const shifted = gear !== this.lastGear && this.lastGear > 0;
    // The pedal, not the fuel: the limiter leaves the throttle open, so the valve stays shut.
    const lifted = this.lastPedal > 0.7 && pedal < 0.2;
    this.lastGear = gear;
    this.lastPedal = pedal;
    const burst = this.pops.update(car, rpm, thr, pressure, shifted, t);
    if (burst) {
      if (burst.kind === 'pop') {
        // Square root: twice the exhaust is not twice the bang, and the output would clip.
        this.pop(POP_LEVEL * Math.sqrt(loud) * burst.size, burst.at);
      } else if (this.bangBuffer && (shifting || shifted || pedal < 0.2 || es.effect === 'corbeau')) {
        const limiter = !shifting && !shifted && pedal >= 0.2;
        this.exhaustBang(this.bangBuffer, shifting || shifted, limiter ? 0.22 * burst.size : burst.size, burst.at);
      } else {
        this.bang((es.crackle ?? 0.8) * burst.size * 1.2, burst.at);
      }
      this.flame = Math.max(this.flame, burst.flame);
    }
    const base = FLUTTER[car.name];
    if (this.flutterEnabled && base && params && tb?.blowoff) {
      const unloaded = shifting || shifted;
      const boost = this.release.update(pedal, pressure, unloaded, !!antilag);
      if (antilag || (!unloaded && pedal >= 0.2)) this.stopFlutter();
      if (boost && tb.blowoff[0] > 0) {
        const profile = flutterAtBoost(base, params.bar, !!es.bigTurbo);
        const amp = tb.blowoff[0] * profile.level * (params.vents ? 1 : RECIRCULATED) * boost;
        // Leave headroom for the rally valve and the exhaust popping together.
        this.flutter(profile, Math.min(0.32, amp) * flutterOverExhaust(rpm, loud), boost, pedal >= 0.2, tb.blowoff[1], hz, t);
      }
      return;
    }
    // The valve vents the pressure the physics has in the intake, so no boost, no blow-off.
    if (!antilag && (shifted || lifted) && pressure > 0.3 && t > this.blowoffUntil) {
      this.blowoffUntil = t + 0.4;
      const vent = params?.vents ? 1 : RECIRCULATED;
      if (tb?.blowoff) this.blowoff(tb.blowoff[0] * vent * pressure, tb.blowoff[1], hz, t);
    }
  }

  private stopFlutter() {
    if (!this.flutterGain || !this.ctx) return;
    this.flutterGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.flutterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.005);
    this.flutterGain = undefined;
  }

  private flutter(profile: FlutterProfile, amp: number, boost: number, shiftOnly: boolean, len: number, hz: number, t: number) {
    const ctx = this.ctx!;
    this.stopFlutter();
    const bus = (this.flutterGain = ctx.createGain());
    bus.connect(this.front);
    if (this.brenner) {
      const src = ctx.createBufferSource();
      src.buffer = shiftOnly ? this.brenner.shift : this.brenner.lift;
      src.playbackRate.value = 0.88 + 0.12 * boost;
      bus.gain.value = amp * 1.5;
      src.connect(bus);
      // A partial lift vents less air and runs out of pulses earlier.
      const duration = src.buffer.duration * (0.25 + 0.75 * boost);
      bus.gain.setTargetAtTime(0, t + duration - 0.025, 0.005);
      src.start(t, 0, duration);
      return;
    }
    // Keep a soft rush underneath the individual chirps. One cancellable
    // bus silences the entire scheduled sequence when power returns.
    this.blowoff(amp * profile.air, len, hz, t, bus, profile.whistle);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const pulses = flutterPulses(boost, shiftOnly, profile);
    const end = t + pulses[pulses.length - 1]!.at + 0.085;
    // The short pitched edge of each chirp sits inside a broader rush of air.
    const tone = ctx.createOscillator();
    const toneGain = ctx.createGain();
    toneGain.gain.value = 0;
    for (const pulse of pulses) {
      const start = t + pulse.at;
      tone.frequency.setValueAtTime(pulse.hz, start);
      tone.frequency.exponentialRampToValueAtTime(pulse.hz * 0.83, start + 0.022);
      tone.frequency.exponentialRampToValueAtTime(pulse.hz * 0.78, start + 0.055);
      toneGain.gain.setValueAtTime(0, start);
      toneGain.gain.linearRampToValueAtTime(amp * profile.tone * pulse.level, start + 0.007);
      toneGain.gain.setTargetAtTime(0, start + 0.011, 0.012);
    }
    tone.connect(toneGain).connect(bus);
    tone.start(t);
    tone.stop(end);
    for (const [ratio, level, q] of [[1, 1, 10], [1.95, 0.22, 5]] as const) {
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      for (const pulse of pulses) {
        const start = t + pulse.at;
        band.frequency.setValueAtTime(pulse.hz * ratio, start);
        band.frequency.exponentialRampToValueAtTime(pulse.hz * ratio * 0.76, start + 0.048);
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(amp * 4.5 * level * pulse.level, start + 0.004);
        gain.gain.setTargetAtTime(0, start + 0.012, 0.014);
      }
      src.connect(band).connect(gain).connect(bus);
    }
    src.start(t, Math.random());
    src.stop(end);
  }

  /** The blow-off valve: a hiss that falls from the whistle's pitch, and the whistle itself dropping away. */
  private blowoff(amp: number, len: number, hz: number, t: number, output = this.front, whistle = 0.3) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(hz, t);
    f.frequency.exponentialRampToValueAtTime(hz * 0.4, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f).connect(g).connect(output);
    src.start(t, Math.random());
    src.stop(t + len + 0.05);
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, t);
    osc.frequency.exponentialRampToValueAtTime(hz * 0.5, t + len * 0.7);
    const og = ctx.createGain();
    og.gain.setValueAtTime(amp * whistle, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + len * 0.7);
    osc.connect(og).connect(output);
    osc.start(t);
    osc.stop(t + len);
  }

  /** Render during stage loading. The sound test page can also change the car on the fly. */
  prepareExhaust(name: string) {
    const effect = ENGINE_SOUND[name]?.effect;
    if (effect === this.preparedEffect) return;
    this.stopLaunch();
    this.stopFlutter();
    this.release.reset();
    this.preparedEffect = effect;
    this.launchBuffer = this.bangBuffer = this.brenner = undefined;
    const buffer = (samples: Float32Array) => {
      const audio = new AudioBuffer({ numberOfChannels: 1, length: samples.length, sampleRate: EXHAUST_RATE });
      audio.getChannelData(0).set(samples);
      return audio;
    };
    if (effect === 'hoshi') {
      const { launch, bangs, cuts } = renderHoshiExhaust();
      this.launchBuffer = { launch: buffer(launch), cuts: buffer(cuts) };
      this.bangBuffer = buffer(bangs);
    } else if (effect === 'corbeau') {
      this.bangBuffer = buffer(renderCorbeauBangs());
    } else if (effect === 'brenner') {
      this.brenner = { shift: buffer(renderBrennerFlutter(true)), lift: buffer(renderBrennerFlutter(false)) };
    } else if (effect) {
      const { launch, cuts } = renderLimiter(effect);
      this.launchBuffer = { launch: buffer(launch), cuts: buffer(cuts) };
    }
  }

  /** ExhaustPops supplies the timing. Pick a different acoustic profile on successive hits. */
  private exhaustBang(buffer: AudioBuffer, shift: boolean, size: number, at: number) {
    const first = shift ? 0 : SHIFT_HITS;
    const count = shift ? SHIFT_HITS : TOTAL_HITS - SHIFT_HITS;
    let index = first + Math.floor(Math.random() * count);
    if (index === this.lastBang) index = first + (index - first + 1) % count;
    this.lastBang = index;
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = this.preparedEffect === 'corbeau'
      ? corbeauBangGain(shift, size)
      : (shift ? 2.55 : 2.1) * size;
    source.connect(gain).connect(this.exhaust);
    const duration = buffer.duration / TOTAL_HITS;
    source.start(at, index * duration, duration);
  }

  /** Keep the live engine's pitch and timbre. The two loops share a sample clock. */
  private playLaunch(buffers: { launch: AudioBuffer; cuts: AudioBuffer }, onStartLine: boolean) {
    if (this.launchVoice) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const loop = (buffer: AudioBuffer, level: number) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(level, t, 0.016);
      source.connect(gain);
      source.start(t);
      return { source, gain };
    };
    const pulses = loop(buffers.launch, onStartLine ? 0.92 : 0.75);
    const cuts = loop(buffers.cuts, 1);
    pulses.gain.connect(this.exhaust);
    cuts.gain.connect(this.limiterGain.gain);
    this.launchVoice = [pulses, cuts];
  }

  private stopLaunch() {
    if (!this.launchVoice) return;
    for (const { source, gain } of this.launchVoice) {
      const t = source.context.currentTime;
      gain.gain.setTargetAtTime(0, t, 0.032);
      source.stop(t + 0.18);
    }
    this.launchVoice = undefined;
  }

  /**
   * An anti-lag bang: the exhaust pop's crackle, measured on a recording of a car with anti-lag. It hits in ~2 ms and
   * falls 20 dB in 50–130 ms, and is bright: its energy lies from 500 Hz to 8 kHz, most round 2–4 kHz, and hardly
   * any below 250 Hz.
   */
  private bang(a: number, t: number) {
    this.burst(a, t, 350, 5000, 800, 6, 0.002, 0.05 + Math.random() * 0.08);
  }

  /**
   * An exhaust pop, measured on 100 pops of a dyno recording: the crackle rises in ~6 ms and falls 20 dB in
   * 30–200 ms (median 85, to where the engine drowns it again, some 13 dB down), with its energy evenly over the
   * octaves from 250 Hz to 2 kHz and little above.
   */
  private pop(level: number, t: number) {
    this.burst(level, t, 200, 1800, 500, 8, 0.006, 0.06 + Math.random() ** 2 * 0.25);
  }

  /**
   * A burst of crackle between `hp` and `lp` Hz, tilted up `shelfDb` below `shelfHz` (clicks are white, with most
   * energy in the top octaves), rising in `rise` s and falling 20 dB in `fall` s.
   */
  private burst(level: number, t: number, hp: number, lp: number, shelfHz: number, shelfDb: number, rise: number, fall: number, output = this.exhaust) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.crackle;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = hp;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = lp;
    const tilt = ctx.createBiquadFilter();
    tilt.type = 'lowshelf';
    tilt.frequency.value = shelfHz;
    tilt.gain.value = shelfDb;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + rise);
    g.gain.setTargetAtTime(0, t + rise, fall / Math.log(10));
    src.connect(high).connect(low).connect(tilt).connect(g).connect(output);
    src.start(t, Math.random() * 1.5);
    src.stop(t + rise + fall * 2.5);
  }

  /** A start light beep: 3, 2 and 1 short on G4 (step 0–2), GO long and a fifth up on D5 (step 3); a fifth is softer than an octave. */
  startBeep(step: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const go = step >= 3;
    const len = go ? 0.7 : 0.18;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = go ? 587.33 : 392;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.01);
    g.gain.setValueAtTime(0.25, t + len - 0.05);
    g.gain.linearRampToValueAtTime(0, t + len);
    osc.connect(f).connect(g).connect(this.background);
    osc.start(t);
    osc.stop(t + len + 0.01);
  }

  /** The crowds along the road cheer, level 0–1 by how near the car is (crowdNear). */
  crowd(level: number) {
    const ctx = this.ctx;
    if (!ctx || (!this.cheerGain && level <= 0)) return;
    if (!this.cheerGain) {
      const gain = (this.cheerGain = ctx.createGain());
      gain.gain.value = 0;
      gain.connect(this.view('crowd', this.noteMix));
      // The clip loops for as long as the car is on the stage; no cheering if it can't be fetched or decoded.
      void fetch(cheerUrl)
        .then((r) => r.arrayBuffer())
        .then((b) => ctx.decodeAudioData(b))
        .then((buffer) => {
          const cheer = ctx.createBufferSource();
          cheer.buffer = buffer;
          cheer.loop = true;
          cheer.connect(gain);
          cheer.start();
        })
        .catch(() => {});
    }
    // 3: the clip is quiet next to the engine (peaks at -9.5 dB, so 3 brings it to full scale).
    this.cheerGain.gain.setTargetAtTime(3 * level, ctx.currentTime, 0.1);
  }

  /**
   * A sapling goes down under the bumper at `speed` m/s: twigs snapping, about as loud in every third octave up to 5 kHz
   * and 20 dB down in a quarter of a second. From the same film as the snow (bodySound.ts), where a small tree goes down at the snowbank.
   */
  sapling(speed: number) {
    if (!this.ctx || this.muted) return;
    this.burst(SAPLING_LEVEL * Math.min(1, speed / 20), this.ctx.currentTime, 250, 4500, 700, 8, 0.004, 0.22, this.body);
  }

  /** A crash, louder and longer the bigger the impulse, see CRASH. */
  impact(events: CrashHit[]) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const worst = events.reduce<CrashHit | null>((m, e) => (m && m.impulse >= e.impulse ? m : e), null);
    if (!worst || worst.impulse < CRASH.least) return;
    const impulse = worst.impulse;
    const k = Math.min(1, impulse / CRASH.full);
    const amp = CRASH.level * Math.sqrt(k);
    const [rise, hold, settle, end, fade] = CRASH.envelope.map((s) => s * (0.2 + 0.8 * k)) as [number, number, number, number, number];
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    [f.frequency.value, f.Q.value] = CRASH.lowpass;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + rise);
    g.gain.setTargetAtTime(amp * CRASH.scrape, t + hold, settle / Math.LN10);
    g.gain.setTargetAtTime(0, t + end, fade / Math.LN10);
    const side = placed(ctx, this.crash);
    // The car's x is to the left.
    side.pan.value = -0.5 * Math.max(-1, Math.min(1, worst.local.x));
    src.connect(f).connect(g).connect(side);
    src.start(t, Math.random());
    src.stop(t + end + fade * 2);
  }
}
