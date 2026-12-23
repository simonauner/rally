import type { CarParams } from './physics/params';
import { shiftProfile } from './shiftSound';

// Relative changes to the car's recorded/tuned voice. These are listening estimates,
// not claims about which parts were fitted to a reference car. Never add exhaust.loud
// or boost here: applyUpgrades and the existing synthesis already account for them.
type Colour = {
  intakeDb?: number;
  intakeCents?: number;
  raspDb?: number;
  lowDb?: number;
  upperDb?: number;
  unevenDb?: number;
};

const common: Record<string, Colour> = {
  airfilter: { intakeDb: 1.2 },
  airbox: { intakeDb: 1.5, intakeCents: 20 },
  raceintake: { intakeDb: 1.8, intakeCents: 45 },
  intake: { intakeDb: 1.8, intakeCents: 45 },
  cams: { unevenDb: 2, upperDb: 0.6, raspDb: 0.5 },
  rallycams: { unevenDb: 2.3, upperDb: 0.8, raspDb: 0.6 },
  racecams1: { unevenDb: 2.5, upperDb: 1, raspDb: 0.8 },
  racecams: { unevenDb: 2.5, upperDb: 1, raspDb: 0.8 },
  // Different colours at equal loud. Opposing contributions cancel on a complete
  // exhaust so the calibrated full-system endpoints remain intact.
  racecat: { raspDb: 0.8, upperDb: -0.6 },
  headers1: { raspDb: -0.8, upperDb: 0.6 },
  racecat2: { raspDb: 0.8, upperDb: -0.6 },
  headers2: { raspDb: -0.8, upperDb: 0.6 },
  highrevheaders: { raspDb: -0.8, upperDb: 0.8 },
  downpipe: { lowDb: 1, raspDb: -0.4 },
};

const models: Record<string, Record<string, Colour>> = {
  'Kvarn 240 GL': {
    bigblock: { lowDb: 2, upperDb: -0.6, intakeCents: -70 },
    twincarbs: { intakeDb: 2.2, intakeCents: -60, unevenDb: 1 },
    portedhead: { upperDb: 0.7, intakeDb: 0.8 },
  },
  'Kvarn 240 Turbo': { racecat: { raspDb: 0.8 }, exhaust: { raspDb: -0.8 } },
  'Ljung 1600 S': { twincarbs: { intakeDb: 2.8, intakeCents: -85, unevenDb: 1.5 } },
  'Corbeau 5 1.6 GTi': {
    stroker: { lowDb: 1.6, intakeCents: -55 },
    portedhead: { upperDb: 0.7, intakeDb: 1.2 },
    throttles1: { intakeDb: 2, intakeCents: 40 },
  },
  'Nami 1.6 Roadster': { throttles1: { intakeDb: 2.5, intakeCents: 50 } },
  // The Kaze's existing cam switch belongs to the engine, not the throttle bodies.
  'Kaze 1.8 R': { throttles: { intakeDb: 2.5, intakeCents: 70 } },
  'Bayern 3 Sport': { tunedintake: { intakeDb: 2, intakeCents: 60 } },
  'Sora 2.0 Turbo': { headers: { unevenDb: -5, upperDb: 1.2 } },
};

const gain = (db: number) => 10 ** (db / 20);

export function upgradeSound(p: Pick<CarParams, 'name' | 'fitted'>) {
  let intake = 0, cents = 0, rasp = 0, low = 0, upper = 0, uneven = 0;
  const overrides = models[p.name];
  for (const id of new Set(p.fitted)) {
    const part = overrides?.[id] ?? common[id];
    if (!part) continue;
    intake += part.intakeDb ?? 0;
    cents += part.intakeCents ?? 0;
    rasp += part.raspDb ?? 0;
    low += part.lowDb ?? 0;
    upper += part.upperDb ?? 0;
    uneven += part.unevenDb ?? 0;
  }
  return {
    box: shiftProfile(p),
    intake: gain(intake),
    frequency: 2 ** (cents / 1200),
    rasp: gain(rasp),
    low: gain(low),
    upper: gain(upper),
    uneven: gain(uneven),
  };
}

// Career builds replace fitted rather than mutating it. Reuse the profile between
// frames, including when test-page sliders change live boost or exhaust settings.
export class UpgradeSoundCache {
  private name?: string;
  private fitted?: string[];
  private value?: ReturnType<typeof upgradeSound>;

  get(p: Pick<CarParams, 'name' | 'fitted'>) {
    if (!this.value || p.name !== this.name || p.fitted !== this.fitted) {
      this.name = p.name;
      this.fitted = p.fitted;
      this.value = upgradeSound(p);
    }
    return this.value;
  }
}

// k counts half orders. Leave the firing frequency and the firing sequence alone.
type Harmonic = (k: number) => number;
type Band = [number, number, number];
type Engine = {
  harmonic: Harmonic;
  firings?: number;
  cam?: { harmonic?: Harmonic };
  intakeHz: Band;
  intake: Band;
  rasp: Band;
  free?: { harmonic: Harmonic; wild?: { harmonic: Harmonic }; intake?: Band; rasp: Band };
};

export function colourEngine<T extends Engine>(base: T, voice: ReturnType<typeof upgradeSound>): T {
  const { low, upper, uneven, frequency, intake, rasp } = voice;
  if (low === 1 && upper === 1 && uneven === 1 && frequency === 1 && intake === 1 && rasp === 1) return base;
  const scale = (band: Band, multiplier: number): Band =>
    [band[0] * multiplier, band[1] * multiplier, band[2] * multiplier];
  const firing = base.firings ?? 4;
  const colour = (source: Harmonic) => (k: number) =>
    k === firing ? source(k) : source(k) * (k < firing ? low : upper) * (k % firing ? uneven : 1);
  // Apply the same relative change at both ends of the exhaust blend and on both cams.
  // Never mutate the shared base, even where several cars use the same engine.
  const engine = { ...base, harmonic: colour(base.harmonic), intakeHz: scale(base.intakeHz, frequency),
    intake: scale(base.intake, intake), rasp: scale(base.rasp, rasp) };
  if (base.cam?.harmonic) engine.cam = { ...base.cam, harmonic: colour(base.cam.harmonic) };
  const free = base.free;
  if (free) {
    engine.free = { ...free, harmonic: colour(free.harmonic), rasp: scale(free.rasp, rasp) };
    if (free.intake) engine.free.intake = scale(free.intake, intake);
    if (free.wild) engine.free.wild = { ...free.wild, harmonic: colour(free.wild.harmonic) };
  }
  return engine;
}
