import cheerUrl from './assets/cheer.mp3';
import { settings } from './settings';
import type { DamageEvent } from './physics/collision';
import type { Car } from './physics/car';
import type { SurfaceId } from './physics/surfaces';
import type { TurboParams } from './physics/drivetrain';

/** Surface sound: filter frequency and Q for rolling noise and slip sound respectively. Gravel has its own, see GRAVEL. */
const SURFACE_SOUND: Record<Exclude<SurfaceId, 'gravel'>, { roll: number; slip: number; q: number; level: number }> = {
  asphalt: { roll: 400, slip: 1100, q: 9, level: 0.35 },
  mud: { roll: 300, slip: 500, q: 1.2, level: 0.7 },
  snow: { roll: 1500, slip: 2500, q: 0.7, level: 0.5 },
  snowbank: { roll: 700, slip: 1200, q: 0.6, level: 0.9 },
  water: { roll: 600, slip: 900, q: 0.5, level: 1 },
};

/**
 * Gravel, from a minute's recording from inside a car driven at 40 km/h on a gravel road (a phone, so nothing over
 * 7 kHz). All figures are third octaves. Inside, the cabin takes the highs off the roar of the tyres, and stones
 * thrown up against the wheel arches and floor stand out of it as showers of crackle.
 *
 * Rolling: between the showers the roar is loudest at 200–300 Hz, 3 dB down at 125 Hz and 400 Hz, 8 dB at 1 kHz,
 * 16 dB at 1.6 kHz and 20 dB from 2.5 kHz. Pink noise through a low-pass and a high-pass at `roar` (Hz, dB, Hz) is
 * within 3 dB of it. On a 5 ms envelope above 1.2 kHz, 5 showers a second stand 8 dB over its median: 20 ms long
 * (half of them; a quarter over 40 ms and a tenth over 75), at random (their spacing varies as much as its mean),
 * and their peaks 9, 12, 18 and 25 dB over it at the quartiles and the top tenth. A shower is as loud in every third
 * octave from 250 Hz to 5 kHz: 5 dB over the roar at 250 Hz, 10 at 1 kHz and 23 dB from 2.5 kHz. Under them a grit
 * of single small clicks, with the showers 37, 27, 21, 13 and 5 peaks a second 6, 9, 12, 15 and 20 dB over the
 * median of a 1 ms envelope.
 *
 * A stone rings the sheet metal it hits: 3 ms after a hit, a third of a second's spectrum from 1 to 6 kHz has its
 * peak 17 dB over its median, where noise has 9 dB, and some 12 tones within 12 dB of the strongest, which rings
 * down 20 dB in 10–60 ms (half of them over 40). Which tones varies from hit to hit, from 500 Hz to 6 kHz.
 *
 * Here `showers` a second, each `length` s long (median, and the spread of its logarithm), of hits every `hits` s on
 * average, the smallest hit 1/`hit` of the biggest and the smallest shower 1/`size` of the biggest. A hit is a click
 * (white noise falling 20 dB in `click[1]` s, `click[0]` times as loud as a tone) and on average `tones` tones
 * between `pitch` Hz, each ringing down with a time constant between `ring` s. Under them `grit[0]` single small
 * stones a second, `grit[1]` the size of a shower and the smallest 1/`grit[2]` of the biggest, with `grit[3]` tones
 * on average that ring for up to `grit[4]` s. Both are pink, through a high-pass and a low-pass at `band` (Hz). The
 * game's output at 11 m/s has 34, 26, 17, 12 and 8 peaks a second, its hits' tones 18 dB over the median, and the
 * recording's roar and showers within 4 dB from 100 Hz to 5 kHz. The outside recordings had a hiss as loud from
 * 100 Hz to 4 kHz and clicks round 1 kHz, which inside would be the wrong way round, and hits of white noise rather
 * than tones sounded like a hiss, not stones.
 *
 * Stones are thrown as the wheels turn, so as many a second as the car goes metres, and each the harder by the square
 * root of the speed, which keeps the showers as much over the roar as they are at 40 km/h.
 *
 * Wheelspin (eight stretches of five recordings from outside, which agree within a few dB): a roar with most energy
 * at 630–800 Hz, 5 dB less at 400 and 1,250 Hz, 10 dB at 2 kHz, 15 dB at 4 kHz and 24 dB at 8 kHz, and few clicks to
 * hear in it. Pink noise through a band-pass at `spin` (Hz, Q) is within 1 dB of that up to 8 kHz. The white noise at
 * 1.8 kHz it was before had most at 2 kHz and 15–20 dB too much from 8 kHz.
 *
 * `showers` and `grit[0]` are a second at 40 m/s. `level`: the roar and the stones at 40 m/s and wheelspin at full
 * slip. The roar and stones together are as loud as the outside recordings' hiss and clicks they replace, which
 * were 6 dB louder than the noise before them, as at that the engine at full throttle drowned every click.
 */
export const GRAVEL = {
  roar: [1000, -3, 130],
  showers: 23,
  length: [0.027, 0.66],
  hits: 0.0044,
  hit: 3.3,
  size: 25,
  click: [2.6, 0.00046],
  tones: 13,
  pitch: [300, 7000],
  ring: [0.0032, 0.024],
  grit: [98, 0.64, 1.75, 1.35, 0.0033],
  band: [200, 7000],
  spin: [750, 1.2],
  level: [2.24, 1.1, 5.25],
};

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
const CRASH = { full: 20000, least: 150, level: 9, lowpass: [10000, -9] as [number, number], envelope: [0.05, 0.27, 0.1, 0.6, 0.15], scrape: 0.3 };

/** A pinking filter (-3 dB an octave) for white noise: feedforward and feedback coefficients. */
const PINK = [
  [0.049922035, -0.095993537, 0.050612699, -0.004408786],
  [1, -2.494956002, 2.017265875, -0.5221894],
];

/** The engine sound's timbre. Harmonic k sits at k × half the crankshaft speed, i.e. engine order k/2. */
interface EngineSound {
  /** Amplitude of harmonic k. */
  harmonic: (k: number) => number;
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
  /** Rasp strength: base, per throttle and per strain above 4,500 rpm. */
  rasp: [number, number, number];
  turbo?: TurboSound;
  /** A bigger turbo's sound, blended in as the boost is raised from `bar[0]` (factory) to `bar[1]`. */
  bigTurbo?: TurboSound & { bar: [number, number] };
  /** Strength of the exhaust bangs when anti-lag is fitted (0.8 if absent). */
  crackle?: number;
  /** A second cam profile that takes over at `rpm` under throttle: intake and rasp times these, and this much more drive. */
  cam?: CamSound;
  /** The sound through a free exhaust, blended in as the car's exhaust `loud` goes from 0 to `loud`. */
  free?: {
    loud: number;
    harmonic: (k: number) => number;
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
 * frequency's second and third harmonics (orders 4 and 6) nearly as strong as it, at -2 and -3 dB, the half orders
 * 1.5 to 3.5 at -21 to -11 and order 5 at -20. These values come out so at full throttle, but for orders 0.5 to 1.5,
 * at -38 to -21 dB in the recordings (under the noise of a cooling fan), raised by ear to -15 to -12 dB for rumble.
 * An earlier recording revved standing still had 4–10 dB less above 4 kHz than SMALL_FOUR, hence the lower exhaust
 * filter.
 */
const CORBEAU_ORDERS: Record<number, number> = {
  1: 0.198, 2: 0.299, 3: 0.24, 4: 1, 5: 0.229, 6: 0.301, 7: 0.228, 8: 0.357, 10: 0.16, 12: 0.644, 16: 0.23,
};

/**
 * Boxer four with unequal-length headers: the firing frequency leads but half orders 1.5, 2.5 and 3.5 are strong
 * and give the uneven rumble. Three dyno recordings of turbo boxers pulling under load have, through a lot of roller
 * and turbo noise, half orders 1.5 to 5.5 at -6 to -18 dB of the firing frequency. They disagree on its second and
 * third harmonics (orders 4 and 6): two have them at -3 and -6 dB, the third at -14 and -17. These values come out
 * at their mean, -7 and -10 dB, at full throttle, and orders 0.5 to 2.5 at -15 to -6 dB, raised by ear for more
 * rumble, which the third recording's strong 1.5 and 2.5 bear out.
 */
const BOXER_ORDERS = [0, 0.204, 0.304, 0.507, 1, 0.605, 0.274, 0.426, 0.553, 0.341, 0.183, 0.362, 0.33];
const BOXER: EngineSound = {
  ...BIG_FOUR,
  harmonic: (k) => BOXER_ORDERS[k] ?? (k % 2 === 0 ? 0.02 : 0.01),
  drive: [0.35, 0.55],
  rasp: [0.25, 0.15, 0.6],
  // A recording of the original whistles thinly from 6.3 to 9.6 kHz as boost builds, and blows off with a broad
  // hiss when the throttle is released. Levels tuned by ear on sound.html.
  turbo: { level: 0.015, hz: [6300, 9600], hiss: 0.04, blowoff: [0.15, 0.25] },
  // A recording of a later model with a bigger turbo: a louder, lower rushing whistle from 2.5 kHz (raised by ear to 8.45 kHz at full boost).
  bigTurbo: { level: 0.02, hz: [2500, 8450], hiss: 0.105, blowoff: [0.39, 0.55], bar: [1.1, 1.5] },
  crackle: 4.55,
};

/**
 * Inline five: firing frequency at 2.5 times rpm, a rumble below and a rough warble around it. Three dyno pulls of
 * the original, 3,000 to 6,000 rpm, have the firing frequency's second harmonic (order 5) at -7 dB as before, but
 * its third (7.5) at -20 dB rather than -12, and orders 2 to 4 between them, which the five hardly had, at -13 to
 * -23 dB. These values come out so at full throttle, but for orders 0.5 to 1.5, at -32 to -23 dB in the
 * recordings, raised by ear to -15 to -12 dB for rumble.
 */
const FIVE_ORDERS: Record<number, number> = { 1: 0.204, 2: 0.289, 3: 0.244, 4: 0.16, 5: 1, 6: 0.318, 7: 0.175, 8: 0.24, 10: 0.463, 15: 0.096, 20: 0.24 };
const FIVE: EngineSound = {
  ...BIG_FOUR,
  harmonic: (k) => FIVE_ORDERS[k] ?? (k % 5 === 0 ? 0.4 / k : 0.02),
  // Tuned by ear on sound.html, but for the blow-off's length: a recording has a chirp of 25–85 ms at each shift.
  turbo: { level: 0.03, hz: [800, 5950], hiss: 0.235, blowoff: [0.66, 0.1] },
  crackle: 5,
};

/** Group A engine: big turbo inline four, built for anti-lag. */
const RALLY_FOUR: EngineSound = { ...BIG_FOUR, crackle: 0.8 };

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
 * firing frequency itself. These values come out at those levels at full throttle, 4,500 and 7,500 rpm, but for
 * orders 0.5 and 1 (k = 1, 2), raised some 10 dB by ear for more rumble, as are the softer rasp and exhaust filter.
 */
const KAZE_MILD: Record<number, number> = { 1: 0.04, 2: 0.1, 3: 0.058, 6: 0.045, 8: 0.089, 12: 0.168, 16: 0.102, 20: 0.013, 24: 0.03 };
const KAZE_WILD: Record<number, number> = { 1: 0.04, 2: 0.25, 3: 0.068, 6: 0.225, 8: 0.72, 12: 1.033, 16: 0.355, 20: 0.176, 24: 0.117 };

/**
 * The Kvarns' big four. Two free revs of the original on a dyno, to 4,400 rpm, have the firing frequency's second
 * and third harmonics (orders 4 and 6) at about the same level as each other and from -3 to +10 dB of it, as the
 * camera's microphone loses the firing frequency itself below ~150 Hz; half orders and orders 3 and 5 at -20 to
 * -25 dB. These values come out at the low end of that, -3 and -6 dB, with the rest at -20 to -30 dB, at full
 * throttle: some 10–15 dB more of orders 4 to 6 than the big four had, and much less of a pure tone. Orders 0.5 to
 * 1.5 are 15–19 dB up from the recording, to -11 to -15 dB, by ear for more rumble.
 */
const KVARN_ORDERS = [0, 0.2, 0.3, 0.2, 1, 0.11, 0.178, 0.111, 0.8, 0.006, 0.163, 0.006, 0.536];
const KVARN_FOUR: EngineSound = { ...BIG_FOUR, harmonic: (k) => KVARN_ORDERS[k] ?? BIG_FOUR.harmonic(k) };

/** The Arashi's harmonics (order k/2), see its entry in ENGINE_SOUND; 10 and 12 come from the distortion alone. */
const ARASHI_ORDERS = [0, 0.018, 0.27, 0.056, 1, 0.042, 0.079, 0.033, 0.092, 0.006, 0, 0.006, 0];

/**
 * The Volpe's four, from two dyno recordings: one of the original held at 4,500 to 5,500 rpm, and a pull of the 16V
 * to 7,000 rpm (GioBert, "Lancia Delta Integrale 16V on dyno", CC BY). The first has orders 2.5 to 6 at -22 to
 * -29 dB of the firing frequency, the second, noisier, has orders 3 and 4 nearly as loud as it. These values come out
 * at the two's mean at full throttle: orders 2.5 to 6 at -16 to -22 dB, where the rally four had its second
 * harmonic at -11 and the rest near -45. Orders 0.5 to 1.5, at -36 to -24 dB, are raised by ear to -15 to -12 dB.
 */
const VOLPE_ORDERS = [0, 0.208, 0.311, 0.267, 1, 0.21, 0.264, 0.172, 0.197, 0.006, 0.072, 0.006, 0.035];

/** The Bayern's harmonics (order k/2), see its entry in ENGINE_SOUND. */
const BAYERN_ORDERS = [0, 0.211, 0.295, 0.266, 1, 0.414, 0.195, 0.433, 0.375, 0.006, 0.187, 0.006, 0.137];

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
 * The Henry Turbo's four is grittier than its edge alone: two dyno recordings of the original pulling from 3,500 to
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
};
/**
 * The Hoshi's four, from two dyno pulls of the original from 3,000 to 6,500 rpm: the firing frequency's second and
 * third harmonics at -9 and -11 dB, and orders 3 and 5, which the rally four hardly had, at -15 and -16; half orders
 * 2.5 and 3.5 at -33 and -29. These values and a softer distortion come out so at full throttle, but for orders 0.5
 * to 1.5, at -32 to -17 dB in the recordings, raised by ear to -15 to -12 dB for rumble like the other cars.
 */
const HOSHI_ORDERS = [0, 0.182, 0.276, 0.199, 1, 0.063, 0.239, 0.069, 0.416, 0.006, 0.188, 0.006, 0.276];
const HOSHI_FOUR: EngineSound = { ...RALLY_FOUR, harmonic: (k) => HOSHI_ORDERS[k] ?? RALLY_FOUR.harmonic(k), drive: [0.25, 0.35] };

/** Exported for the sound test page (sound.html), which tunes it live. */
export const ENGINE_SOUND: Record<string, EngineSound> = {
  // With the sport exhaust the recording has 9 dB less at 1 kHz and 5–15 dB less above, relative to the firing
  // frequency, than SMALL_FOUR: a darker exhaust filter and less rasp.
  'Ljung 1600 S': {
    ...SMALL_FOUR,
    free: { loud: 0.5, harmonic: (k) => LJUNG_FREE[k] ?? SMALL_FOUR.harmonic(k), filter: [500, 5, 5], rasp: [0.15, 0.2, 0.25] },
  },
  'Nami 1.6 Roadster': {
    ...SMALL_FOUR,
    harmonic: (k) => NAMI_ORDERS[k] ?? 0,
    filter: [2000, 20, 20],
    gain: [0.05, 0.055, 0.55],
    intakeHz: [520, 0, 0],
    intake: [0.52, 1.05, 0],
    rasp: [0.08, 0.1, 0.1],
    // With the sports system, race catalyst and headers: under half the stock car's rasp, as the recording has it,
    // a tenth of the intake, and twice the exhaust, 2 to 5 dB louder (A-weighted) than the stock car, where the
    // parts make a car with no such voice 4 dB louder.
    free: { loud: 0.9, harmonic: (k) => NAMI_FREE[k] ?? 0, filter: [2000, 20, 20], rasp: [0.024, 0.03, 0.03], gain: [0.1, 0.11, 1.1], intake: [0.052, 0.105, 0] },
  },
  'Corbeau 1.6 GT': { ...SMALL_FOUR, harmonic: (k) => CORBEAU_ORDERS[k] ?? SMALL_FOUR.harmonic(k), filter: [2000, 20, 20] },
  // Road car: turbo but no anti-lag. A recording of a pull through the gears has mostly rushing air at 3–6 kHz that
  // follows the boost, and a whistle almost too faint to hear.
  'Kvarn 240 GL': KVARN_FOUR,
  'Kvarn 240 Turbo': { ...KVARN_FOUR, turbo: { level: 0.02, hz: [800, 5000], hiss: 0.2, blowoff: [0.27, 0.35] }, crackle: 3.65 },
  'Kaze 1.8 R': {
    ...SMALL_FOUR,
    harmonic: (k) => KAZE_MILD[k] ?? SMALL_FOUR.harmonic(k),
    filter: [1800, 20, 15],
    rasp: [0.15, 0.2, 0.25],
    cam: { rpm: 5400, level: 0.7, intake: 2, rasp: 1.3, drive: 0.25, harmonic: (k) => KAZE_WILD[k] ?? SMALL_FOUR.harmonic(k) },
  },
  // The Henry 1800's rasp and intake howl, unblown and revving past 7,000, with a note of its own: three dyno pulls
  // of the original, 3,000 to 7,500 rpm, have half orders 2.5 and 3.5 at -10 and -9 dB of the firing frequency, a
  // hard warble the Henry hardly has (-45), its second and third harmonics at -10 and -16 and orders 3 and 5 at -23
  // and -16. These values come out so at full throttle, but for orders 0.5 to 1.5, at -39 to -24 dB in the
  // recordings, raised by ear to -15 to -12 dB for rumble.
  'Bayern 3 Sport': { ...HENRY_1800, harmonic: (k) => BAYERN_ORDERS[k] ?? HENRY_1800.harmonic(k) },
  // The turbos, tuned by ear on sound.html.
  // shortcut: the road-going Henry sounds like its Group A version; give it a muffled turbo once tuned by ear.
  'Henry 2.0 Turbo 4x4': HENRY_TURBO,
  'Henry 2.0 4x4 Rally': HENRY_TURBO,
  // The road Hoshi's turbo whistles softer and lower than the Group A car's, with a smaller blow-off.
  'Hoshi 2.0 4WD': { ...HOSHI_FOUR, turbo: { level: 0.04, hz: [1000, 6950], hiss: 0.165, blowoff: [0.22, 0.4] }, crackle: 4.3 },
  'Hoshi 2.0 4WD Rally': { ...HOSHI_FOUR, turbo: { level: 0.055, hz: [1000, 8150], hiss: 0.165, blowoff: [0.33, 0.2] }, crackle: 5 },
  'Volpe 2.0 Turbo 16V Rally': {
    ...RALLY_FOUR,
    harmonic: (k) => VOLPE_ORDERS[k] ?? RALLY_FOUR.harmonic(k),
    turbo: { level: 0.03, hz: [1000, 8450], hiss: 0.15, blowoff: [0.51, 0.4] },
    crackle: 5,
  },
  'Brenner 5T Coupé Rally': FIVE,
  'Sora 2.0 Turbo': BOXER,
  // The Arashi's four is smooth and round. A recording of the original on a dyno, 3,100 to 6,500 rpm, and one of a
  // later model pulling through first gear agree on the firing frequency well ahead of everything, its second and
  // third harmonics at -21 and -27 dB and half orders at -28 to -40 dB. On the road the once-per-rev rumble (order 1)
  // is at -12 dB, on the dyno below -45; it keeps the road's. These values and a softer distortion come out at the
  // two recordings' mean at full throttle, within 5 dB.
  // The turbo is tuned by ear on sound.html: a softer, lower whistle than the Hoshi's it started as, which shrieked.
  'Arashi III 2.0 Turbo': {
    ...RALLY_FOUR,
    harmonic: (k) => ARASHI_ORDERS[k] ?? BIG_FOUR.harmonic(k),
    drive: [0.25, 0.35],
    turbo: { level: 0.03, hz: [1000, 4400], hiss: 0.165, blowoff: [0.53, 0.4] },
    crackle: 5,
  },
  // Modern road car: a muffled turbo.
};

/** The exhaust pops' level for `loud` 1. */
const POP_LEVEL = 9;

/** Synthesised sound with Web Audio: engine, tyres/surface and crashes. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private panner!: StereoPannerNode;
  private engOsc!: OscillatorNode;
  private engDrive!: GainNode;
  private raspBand!: BiquadFilterNode;
  private engSound: EngineSound | null = null;
  /** The timbre the oscillator plays now: the car's, or its wild cam's, and how loud an exhaust it went through. */
  private engHarmonic: ((k: number) => number) | null = null;
  private engLoud = 0;
  private raspGain!: GainNode;
  private raspDepth!: GainNode;
  private intakeFilter!: BiquadFilterNode;
  private intakeGain!: GainNode;
  private engGain!: GainNode;
  private engFilter!: BiquadFilterNode;
  private rollGain!: GainNode;
  private rollFilter!: BiquadFilterNode;
  private slipGain!: GainNode;
  private slipFilter!: BiquadFilterNode;
  private gravelGain!: GainNode;
  /** Stones thrown up against the car on gravel: their level, showers of hits and single clicks, see GRAVEL. */
  private stoneGain!: GainNode;
  private showers: AudioBuffer[] = [];
  private grit: AudioBuffer[] = [];
  /** Until when stones are already thrown. */
  private stonesUntil = 0;
  private spinGain!: GainNode;
  private turboOsc!: OscillatorNode;
  private turboGain!: GainNode;
  private hissFilter!: BiquadFilterNode;
  private hissGain!: GainNode;
  /** Boost 0–1, which builds and drops with a delay. */
  private lastGear = 0;
  private lastPedal = 0;
  /** When the blow-off may sound again, so shifting and lifting don't give two. */
  private blowoffUntil = 0;
  /** When the next anti-lag bang is due. */
  private nextBang = 0;
  /** When the fuel was last cut (a lift, a shift or the limiter), and when a free exhaust's next pop is due. */
  private cutAt = 0;
  private nextPop = 0;
  /** The size (0–1) of a flame the exhaust spat with a bang or pop since the car's model last took it; 0 for none. */
  flame = 0;
  private noise!: AudioBuffer;
  /** Sparse random clicks, the raw stuff of an exhaust pop. */
  private crackle!: AudioBuffer;
  /** The crowd's cheering, made the first time a crowd is near. */
  private cheerGain: GainNode | null = null;
  get muted() {
    return !settings.sound;
  }
  /** Distance attenuation, 0–1, e.g. for the cars behind the main menu. */
  private volume = 1;

  // Browsers require a user gesture before audio may start. Capture: the menus stop the key presses.
  private start = () => {
    this.stopListening();
    this.init();
  };

  constructor() {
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
    void this.ctx?.close();
    this.ctx = null;
  }

  /** pan: -1 = left, 1 = right. */
  setVolume(v: number, pan = 0) {
    this.volume = v;
    if (this.ctx) this.panner.pan.setTargetAtTime(pan, this.ctx.currentTime, 0.05);
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5 * v, this.ctx.currentTime, 0.05);
  }

  private init() {
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5 * this.volume;
    this.panner = ctx.createStereoPanner();
    this.master.connect(this.panner).connect(ctx.destination);

    // Looped white noise, shared by engine rasp, rolling, slip and crash sounds.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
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
    this.engOsc.connect(this.engDrive).connect(shaper);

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

    // Exhaust: deep low-pass. Intake: resonant tone that takes over at high rpm.
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.Q.value = 1.5;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    shaper.connect(this.engFilter).connect(this.engGain).connect(this.master);
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.Q.value = 6;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    shaper.connect(this.intakeFilter).connect(this.intakeGain).connect(this.master);
    this.engOsc.start();

    // Turbo: a pure tone that follows boost.
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'triangle';
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain).connect(this.master);
    this.turboOsc.start();

    src.loop = true;
    src.start();
    [this.hissFilter, this.hissGain] = this.noiseBranch(src, 'bandpass');
    this.hissFilter.Q.value = 2;
    [this.rollFilter, this.rollGain] = this.noiseBranch(src, 'lowpass');
    [this.slipFilter, this.slipGain] = this.noiseBranch(src, 'bandpass');

    // Gravel: the roar of the tyres, stones thrown up against the car (see stones()) and wheelspin.
    const pink = src.connect(ctx.createIIRFilter(PINK[0], PINK[1]));
    this.gravelGain = new GainNode(ctx, { gain: 0 });
    pink
      .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: GRAVEL.roar[0], Q: GRAVEL.roar[1] }))
      .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: GRAVEL.roar[2], Q: 0 }))
      .connect(this.gravelGain)
      .connect(this.master);
    this.stoneGain = new GainNode(ctx, { gain: 0 });
    this.stoneGain
      .connect(ctx.createIIRFilter(PINK[0], PINK[1]))
      .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: GRAVEL.band[0], Q: 0 }))
      .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: GRAVEL.band[1], Q: 0 }))
      .connect(this.master);
    this.showers = Array.from({ length: 32 }, () => this.shower(false));
    this.grit = Array.from({ length: 16 }, () => this.shower(true));
    const [spin, spinGain] = this.noiseBranch(pink, 'bandpass');
    [spin.frequency.value, spin.Q.value] = GRAVEL.spin as [number, number];
    this.spinGain = spinGain;
  }

  /** A shower of stones against the sheet metal, or one small stone (grit), see GRAVEL. */
  private shower(small: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const [, , , gritTones, gritRing] = GRAVEL.grit as number[] as [number, number, number, number, number];
    const ring = small ? [gritRing / 3, gritRing] : GRAVEL.ring;
    const tones = small ? gritTones : GRAVEL.tones;
    const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
    const poisson = (mean: number) => {
      let n = 0;
      for (let p = Math.random(); p > Math.exp(-mean); p *= Math.random()) n++;
      return n;
    };
    const len = small ? 0 : Math.min(0.15, GRAVEL.length[0]! * Math.exp(GRAVEL.length[1]! * gauss()));
    const b = ctx.createBuffer(1, Math.ceil((len + 5 * ring[1]!) * sr), sr);
    const d = b.getChannelData(0);
    const hit = (at: number, amp: number) => {
      const i0 = Math.floor(at * sr);
      // Tones: decaying sines by recurrence, y[n] = 2r·cos(w)·y[n-1] - r²·y[n-2].
      for (let k = Math.max(1, poisson(tones)); k > 0; k--) {
        const tau = ring[0]! * (ring[1]! / ring[0]!) ** Math.random();
        const w = (2 * Math.PI * (GRAVEL.pitch[0]! + Math.random() * (GRAVEL.pitch[1]! - GRAVEL.pitch[0]!))) / sr;
        const r = Math.exp(-1 / (tau * sr));
        const c1 = 2 * r * Math.cos(w);
        const c2 = r * r;
        let y1 = amp * (0.2 + 0.8 * Math.random()) * Math.sin(w);
        let y2 = 0;
        const n = Math.min(d.length - i0, Math.ceil(5 * tau * sr));
        for (let i = 1; i < n; i++) {
          d[i0 + i]! += y1;
          const y = c1 * y1 - c2 * y2;
          y2 = y1;
          y1 = y;
        }
      }
      // The click.
      const [loud, fall] = GRAVEL.click as [number, number];
      const n = Math.min(d.length - i0, Math.ceil(2 * fall * sr));
      for (let i = 0; i < n; i++) d[i0 + i]! += (Math.random() * 2 - 1) * amp * loud * 10 ** (-i / sr / fall);
    };
    if (small) hit(0, 1);
    else {
      // At least one hit, and then on average one every `hits` s.
      hit(Math.random() * len, GRAVEL.hit ** -Math.random());
      for (let k = poisson(len / GRAVEL.hits); k > 0; k--) hit(Math.random() * len, GRAVEL.hit ** -Math.random());
    }
    return b;
  }

  private noiseBranch(src: AudioNode, type: BiquadFilterType): [BiquadFilterNode, GainNode] {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    const g = this.ctx!.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master);
    return [f, g];
  }

  /**
   * Throws the stones due up to 50 ms ahead, at random: `k` times GRAVEL's showers and grit a second (the speed over
   * 40 m/s and the share of the wheels on the ground).
   */
  private stones(k: number, t: number) {
    const ctx = this.ctx!;
    const from = Math.max(this.stonesUntil, t);
    const to = (this.stonesUntil = Math.max(from, t + 0.05));
    if (k <= 0) return;
    const kinds: [number, AudioBuffer[], number, number][] = [
      [GRAVEL.showers, this.showers, 1, GRAVEL.size],
      [GRAVEL.grit[0]!, this.grit, GRAVEL.grit[1]!, GRAVEL.grit[2]!],
    ];
    for (const [rate, pool, size, spread] of kinds) {
      for (let at = from - Math.log(1 - Math.random()) / (rate * k); at < to; at -= Math.log(1 - Math.random()) / (rate * k)) {
        const src = new AudioBufferSourceNode(ctx, { buffer: pool[Math.floor(Math.random() * pool.length)]! });
        src.connect(new GainNode(ctx, { gain: size * spread ** -Math.random() })).connect(this.stoneGain);
        src.start(at);
      }
    }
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

  /** Called once per frame. */
  update(car: Car, throttle: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const tau = 0.03;
    const dtn = car.drivetrain;

    const es = ENGINE_SOUND[car.params.name] ?? BIG_FOUR;
    if (es !== this.engSound) {
      this.engSound = es;
      this.engHarmonic = null;
      this.raspBand.frequency.value = es.raspHz;
    }

    const half = dtn.rpm / 120;
    const thr = dtn.limiterCut ? 0 : throttle;
    // The wild cam only runs under throttle, as the real switch wants load as well as revs.
    const cam = es.cam && thr > 0 && dtn.rpm >= es.cam.rpm ? es.cam : undefined;
    const harmonic = cam?.harmonic ?? es.harmonic;
    // A freer exhaust (career parts): more rumble, louder, brighter and raspier.
    const loud = car.params.exhaust?.loud ?? 0;
    const free = es.free ? Math.min(1, loud / es.free.loud) : 0;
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
      // Orders 0.5 to 1.5, the rumble, up to ~4 dB with a full system.
      for (let k = 1; k <= 40; k++) imag[k] = (harmonic(k) + (free && (es.free!.harmonic(k) - harmonic(k)) * free)) * (k <= 3 ? 1 + 0.5 * loud : 1);
      this.engOsc.setPeriodicWave(ctx.createPeriodicWave(real, imag));
    }
    // 0 at idle, 1 at the limiter. The engine doesn't like it above ~4500 rpm, so it sounds strained there.
    const { idleRpm, limiterRpm } = dtn.engine;
    const rev = Math.min(1, Math.max(0, (dtn.rpm - idleRpm) / (limiterRpm - idleRpm)));
    const strain = Math.max(0, (dtn.rpm - 4500) / (limiterRpm - 4500));
    // Small random rpm variation so the tone isn't perfectly steady.
    this.engOsc.frequency.setTargetAtTime(half * (1 + (Math.random() - 0.5) * 0.012), t, tau);
    this.engDrive.gain.setTargetAtTime(es.drive[0] + (es.drive[1] - es.drive[0]) * thr + (cam?.drive ?? 0) + 0.1 * loud, t, tau);
    this.engFilter.frequency.setTargetAtTime((filter[0] + half * (filter[1] + filter[2] * thr)) * (1 + 0.3 * loud), t, tau);
    this.engGain.gain.setTargetAtTime((gain[0] + gain[1] * thr + gain[2] * rev * rev) * (cam?.level ?? 1) * (1 + 0.3 * loud), t, tau);
    const rasp = (raspBy[0] + raspBy[1] * thr + raspBy[2] * strain) * (cam?.rasp ?? 1) * (1 + 0.6 * loud);
    this.raspGain.gain.setTargetAtTime(rasp, t, tau);
    this.raspDepth.gain.setTargetAtTime(rasp, t, tau);
    this.intakeFilter.frequency.setTargetAtTime(es.intakeHz[0] + es.intakeHz[1] * rev + es.intakeHz[2] * half, t, tau);
    this.intakeGain.gain.setTargetAtTime(thr * (intake[0] + intake[1] * rev + intake[2] * strain) * (cam ? cam.level * cam.intake : 1), t, tau);
    this.turbo(es, car.params.engine.turbo, dtn.rpm, dtn.shiftTimer > 0 ? 0 : thr, throttle, dtn.boost, dtn.gear, t, loud);

    // Tyres: rolling noise by speed, slip sound by how much the wheels slide.
    let slip = 0;
    let contacts = 0;
    const count: Partial<Record<SurfaceId, number>> = {};
    for (const w of car.wheels) {
      if (!w.contact) continue;
      contacts++;
      count[w.surface] = (count[w.surface] ?? 0) + 1;
      slip += Math.min(1, Math.abs(w.kappa) * 2 + Math.abs(w.tanAlpha) * 2.5);
    }
    if (contacts === 0) {
      for (const g of [this.rollGain, this.slipGain, this.gravelGain, this.stoneGain, this.spinGain]) g.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    slip /= contacts;
    const surf = (Object.keys(count) as SurfaceId[]).reduce((a, b) => (count[a]! >= count[b]! ? a : b));
    // Gravel plays its own two sounds, every other surface the filtered noise.
    const s = surf === 'gravel' ? undefined : SURFACE_SOUND[surf];
    const speed = Math.min(1, car.speed / 40);
    const roll = speed * (contacts / 4);
    const slipAmt = Math.min(1, Math.max(0, slip - 0.15) * Math.min(1, car.speed / 3));
    this.gravelGain.gain.setTargetAtTime(s ? 0 : roll * GRAVEL.level[0]!, t, tau);
    this.stoneGain.gain.setTargetAtTime(s ? 0 : Math.sqrt(speed) * GRAVEL.level[1]!, t, tau);
    this.stones(s ? 0 : roll, t);
    this.spinGain.gain.setTargetAtTime(s ? 0 : slipAmt * GRAVEL.level[2]!, t, tau);
    this.rollGain.gain.setTargetAtTime(s ? roll * 0.25 * s.level : 0, t, tau);
    this.slipGain.gain.setTargetAtTime(s ? slipAmt * 0.5 * s.level : 0, t, tau);
    if (!s) return;
    this.rollFilter.frequency.setTargetAtTime(s.roll * (0.6 + speed), t, tau);
    this.slipFilter.frequency.setTargetAtTime(s.slip, t, tau);
    this.slipFilter.Q.setTargetAtTime(s.q, t, tau);
  }

  /**
   * Boost and the turbo tone. Off throttle, anti-lag holds the boost and bangs in the exhaust for as long as you
   * stay off; without it the boost is released through the blow-off valve.
   */
  private turbo(es: EngineSound, params: TurboParams | undefined, rpm: number, thr: number, pedal: number, pressure: number, gear: number, t: number, loud: number) {
    // Whistle, hiss, bangs and blow-off all follow the boost the physics has in the intake.
    const antilag = params?.antilag ?? 0;
    const tb = turboSound(es, params?.bar ?? 0);
    const hz = tb ? tb.hz[0] + (tb.hz[1] - tb.hz[0]) * pressure : 1000;
    this.turboOsc.frequency.setTargetAtTime(hz, t, 0.05);
    this.turboGain.gain.setTargetAtTime(tb ? tb.level * pressure ** 2 : 0, t, 0.05);
    this.hissFilter.frequency.setTargetAtTime(hz, t, 0.05);
    this.hissGain.gain.setTargetAtTime((tb?.hiss ?? 0) * pressure ** 2, t, 0.05);

    const shifted = gear !== this.lastGear && this.lastGear > 0;
    // The pedal, not the fuel: the limiter leaves the throttle open, so the valve stays shut.
    const lifted = this.lastPedal > 0.7 && pedal < 0.2;
    this.lastGear = gear;
    this.lastPedal = pedal;
    // Anti-lag burns fuel to hold the physics' boost, so the bangs follow that pressure. Not at idle: it needs the revs
    // up, and a driver switches it off when the car stands, e.g. after the finish.
    // The spacing holds across the limiter's cuts (wheelspin in first, where the auto box waits for speed), as the pops'
    // does; a shift is short, so it bangs at once even if the limiter just did.
    if (shifted) this.nextBang = t + 0.02;
    if (antilag && thr < 0.2 && pressure > 0.3 && rpm > 2500) {
      if (t >= this.nextBang) {
        const size = pressure * (0.4 + Math.random() * 0.6);
        this.bang((es.crackle ?? 0.8) * size * 1.2, Math.max(t, this.nextBang));
        // Anti-lag burns its fuel in the manifold and turbo, so a third or so of the bangs spit a flame, the big ones most.
        // At full boost the flame is 0.4–0.7, where the bang is 0.4–1.
        if (Math.random() < 0.55 * size) this.flame = Math.max(this.flame, 0.2 + 0.5 * size);
        // A recording of a car with anti-lag has its strong bangs ~150 ms apart; the game plays 30% fewer (~215 ms), as
        // that many sounded too often.
        this.nextBang = Math.max(t, this.nextBang) + (0.1 - Math.log(1 - Math.random()) * 0.05) / 0.7;
      }
    } else this.nextBang = Math.max(this.nextBang, t + 0.02);
    // A full exhaust system (loud ≥ 0.5) pops from the moment the fuel is cut at high revs, on a lift, a shift or the
    // limiter, for longer the freer it is. The spacing holds across cuts, so the limiter crackles rather than buzzes.
    // Anti-lag keeps the fuel on, so its bangs take the pops' place.
    if (thr >= 0.2) this.cutAt = t;
    // A shift is short, so it pops at once even if the limiter just did.
    if (shifted) this.nextPop = t;
    if (!antilag && thr < 0.2 && loud >= 0.5 && rpm > 3500 && t - this.cutAt < 0.3 + 0.5 * loud && t >= this.nextPop) {
      // Square root: twice the exhaust is not twice the bang, and the output would clip.
      const size = 0.8 + Math.random() * 0.3;
      this.pop(POP_LEVEL * Math.sqrt(loud) * size, t);
      // Some pops light up outside the pipe: two in five on a full system, and small.
      if (Math.random() < 0.4 * Math.min(1, loud)) this.flame = Math.max(this.flame, 0.5 * size);
      // ~220 ms apart on the recording, 113–668 ms.
      this.nextPop = t + 0.1 - Math.log(1 - Math.random()) * 0.12;
    }
    // The valve vents the pressure the physics has in the intake, so no boost, no blow-off.
    if (!antilag && (shifted || lifted) && pressure > 0.3 && t > this.blowoffUntil) {
      this.blowoffUntil = t + 0.4;
      const vent = params?.vents ? 1 : RECIRCULATED;
      if (tb?.blowoff) this.blowoff(tb.blowoff[0] * vent * pressure, tb.blowoff[1], hz, t);
    }
  }

  /** The blow-off valve: a hiss that falls from the whistle's pitch, and the whistle itself dropping away. */
  private blowoff(amp: number, len: number, hz: number, t: number) {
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
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + len + 0.05);
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, t);
    osc.frequency.exponentialRampToValueAtTime(hz * 0.5, t + len * 0.7);
    const og = ctx.createGain();
    og.gain.setValueAtTime(amp * 0.3, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + len * 0.7);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + len);
  }

  /** One anti-lag bang: 10–40 ms of noise, mostly 100–500 Hz. */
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
  private burst(level: number, t: number, hp: number, lp: number, shelfHz: number, shelfDb: number, rise: number, fall: number) {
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
    src.connect(high).connect(low).connect(tilt).connect(g).connect(this.master);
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
    osc.connect(f).connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + len + 0.01);
  }

  /** The crowd at a crest cheers, level 0–1 by how near the car is (Stage.crowdAt). */
  crowd(level: number) {
    const ctx = this.ctx;
    if (!ctx || (!this.cheerGain && level <= 0)) return;
    if (!this.cheerGain) {
      const gain = (this.cheerGain = ctx.createGain());
      gain.gain.value = 0;
      gain.connect(this.master);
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

  /** A crash, louder and longer the bigger the impulse, see CRASH. */
  impact(events: DamageEvent[]) {
    const ctx = this.ctx;
    if (!ctx) return;
    const impulse = events.reduce((m, e) => Math.max(m, e.impulse), 0);
    if (impulse < CRASH.least) return;
    const k = Math.min(1, impulse / CRASH.full);
    const amp = CRASH.level * Math.sqrt(k);
    const [rise, hold, settle, end, fade] = CRASH.envelope.map((s) => s * (0.2 + 0.8 * k)) as [number, number, number, number, number];
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    [f.frequency.value, f.Q.value] = CRASH.lowpass;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + rise);
    g.gain.setTargetAtTime(amp * CRASH.scrape, t + hold, settle / Math.LN10);
    g.gain.setTargetAtTime(0, t + end, fade / Math.LN10);
    src.connect(ctx.createIIRFilter(PINK[0], PINK[1])).connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + end + fade * 2);
  }
}
