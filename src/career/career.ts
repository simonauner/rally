/**
 * The career's rules: economy, upgrades and car prices. Pure logic without DOM; saved by
 * store.ts and synced with the account. All functions return a new state.
 */

import { accountFor, prizeEntry, purchase } from './ledger';
import { devUnlock } from '../dev';
import { CAREER_VERSION, MAX_HISTORY, type Build, type CareerState, type HistoryEntry, type OldCareerState, type OwnedCar } from '../account/protocol';
import { locale, t } from '../i18n';
import { CARS, type CarParams, type ExhaustTip, type Sponsor } from '../physics/params';
import { STAGE_LENGTHS } from '../physics/real/lengths';
import { FULL_STAGES } from '../physics/stage';
import { covers, mainSponsor, MAX_EXTENDED, partners, rateOf, type Company, type Expense } from './sponsors';
import { carLevel, LEVEL_PAINTS, availableRims, levelLock, NO_STATS, OLD_LEVEL_PAINTS, saleLevel } from './levels';
import { cupColours } from './cupPrizes';
import { CAR_PAINTS, type Paint } from './paints';

/**
 * Starting money, without a car. Enough for one of the cheap cars at the dealer:
 * the 240 GL with money left for parts, or the Ljung and almost nothing more.
 */
export const START_MONEY = 40000;
export const DAILY_BONUS = 1000;
/** What the cars cost at the dealer. Each class is priced so that a player who upgraded in the class below has to save up after unlocking it. */
export const CAR_PRICES: Record<string, number> = {
  'Kvarn 240 GL': 30000,
  'Kvarn 240 Turbo': 150000,
  'Ljung 1600 S': 35000,
  'Corbeau 5 1.6 GTi': 65000,
  'Nami 1.6 Roadster': 55000,
  'Kaze 1.8 R': 200000,
  'Bayern 3 Sport': 240000,
  'Henry Mesa 2.0 Turbo 4x4': 285000,
  'Brenner 5T Coupé Rally': 750000,
  'Sora 2.0 Turbo': 350000,
  'Arashi III 2.0 Turbo': 335000,
  'Hoshi 2.0 4WD': 310000,
  'Volpe 2.0 Turbo 16V Rally': 850000,
  'Henry Mesa 2.0 4x4 Rally': 900000,
  'Hoshi 2.0 4WD Rally': 950000,
  'Sora II 2.0 Rally': 1350000,
  'Henry Lens 2.0 Rally': 1400000,
  'Corbeau 6 2.0 Rally': 1200000,
};

/**
 * The cars' class, by drive and power, as in real rallies' national classes: 1 two-wheel drive up to about 160 hp,
 * 2 two-wheel drive about 200 hp, 3 four-wheel-drive turbo road cars, 4 four-wheel-drive cars with a rally kit. Every
 * championship can be driven in every class; each class has its own times and records. Cars missing here count as class 1.
 */
export type Tier = 1 | 2 | 3 | 4;
export const TIERS: Tier[] = [1, 2, 3, 4];
const CAR_TIERS: Record<string, Tier> = {
  'Kvarn 240 Turbo': 2,
  'Kaze 1.8 R': 2,
  'Bayern 3 Sport': 2,
  'Henry Mesa 2.0 Turbo 4x4': 3,
  'Hoshi 2.0 4WD': 3,
  'Sora 2.0 Turbo': 3,
  'Arashi III 2.0 Turbo': 3,
  'Henry Mesa 2.0 4x4 Rally': 4,
  'Hoshi 2.0 4WD Rally': 4,
  'Volpe 2.0 Turbo 16V Rally': 4,
  'Brenner 5T Coupé Rally': 4,
  'Sora II 2.0 Rally': 4,
  'Henry Lens 2.0 Rally': 4,
  'Corbeau 6 2.0 Rally': 4,
};
export const tierOf = (car: string): Tier => CAR_TIERS[car] ?? 1;

/** The class's name, the same in both languages. */
export const TIER_NAMES: Record<Tier, string> = { 1: 'Standard 2WD', 2: 'Sport 2WD', 3: 'Turbo 4WD', 4: 'Rally 4WD' };
/** What the class is, for the class picker. */
export const tierInfo = (tier: Tier) =>
  ({
    1: t('Framhjuls- eller bakhjulsdrivna bilar upp till ca 160 hk.', 'Front- or rear-wheel-drive cars up to about 160 hp.'),
    2: t('Framhjuls- eller bakhjulsdrivna bilar med ca 200 hk.', 'Front- or rear-wheel-drive cars with about 200 hp.'),
    3: t('Fyrhjulsdrivna gatbilar med turbo.', 'Four-wheel-drive road cars with a turbo.'),
    4: t('Fyrhjulsdrivna bilar med rallykit, ca 300 hk.', 'Four-wheel-drive cars with a rally kit, about 300 hp.'),
  })[tier];
/** "Klass 2 · Sport 2WD". */
export const tierLabel = (tier: Tier) => `${t('Klass', 'Class')} ${tier} · ${TIER_NAMES[tier]}`;

/**
 * The class's pace relative to class 1 (gold times and rivals) and how much more the prize money is worth.
 * shortcut: the paces are estimated from the cars' weight per horsepower and the real world (Rally4/Rally2 vs Rally5),
 * not measured; the test driver is not fast enough to measure the difference. Adjust after test drives.
 */
export const TIER_PACE: Record<Tier, number> = { 1: 1, 2: 0.96, 3: 0.92, 4: 0.88 };
export const TIER_PRIZE: Record<Tier, number> = { 1: 1, 2: 1.5, 3: 2, 4: 3 };

export const LIGHT_BAR_PRICE = { 1: 2500, 2: 5000 } as const;
/** The parts catalogue the car takes: the 240 Turbo keeps the amateur parts it had before it moved up to class 2. */
const partSet = (car: string): 1 | 2 => (tierOf(car) === 1 || car === 'Kvarn 240 Turbo' ? 1 : 2);

type UpgradeGroup = 'Motor' | 'Drivlina' | 'Bromsar' | 'Fjädring' | 'Kaross' | 'Däck';

/** A part you can buy for a car, once, and then fit and take off for free. */
export interface Upgrade {
  /** Saved in the garage (OwnedCar), so it never changes: lower-case letters, digits and dashes. */
  id: string;
  /** The place on the car, which holds one part: another part for it takes this one's place. Saved like the id. Parts that work together have places of their own. */
  slot: string;
  /** How far up its place's range the part is; missing = 1. Of two parts bought for one place before places existed, the higher one is fitted. */
  step?: number;
  /** Parts (ids) that must be owned first. Buying this one buys those missing too, so each price is what the step adds. */
  requires?: string[];
  /** Parts (ids) in other places that can't be on the car together with this one, whichever is named by the other: fitting one takes the other off. */
  excludes?: string[];
  /** Changes what kind of engine the car has, so it goes on before every other part, which then sees the new engine. */
  converts?: true;
  /** No longer sold: only a car that has it already keeps it, with its value. */
  retired?: true;
  /** The catalogue the part is in (partSet): the amateur cars' parts (1), the sport and four-wheel-drive cars' dearer ones (2), or both. */
  set: 1 | 2 | 'both';
  group: UpgradeGroup;
  name: string;
  /** Fictional sponsor whose decal goes on the car when the part is fitted. */
  sponsor: Sponsor;
  price: number;
  /** What the part does, for the menu. */
  effect: string;
  /** Which cars in the class the part fits; if missing, it fits all. */
  fits?: (p: CarParams) => boolean;
  /**
   * Settings the driver switches between for free once the part is fitted. Saved by their index, and the first is where
   * the part starts, so the first one must be what the part did before it got settings.
   */
  settings?: { name: string; effect: string }[];
  /** `setting` is the chosen setting's index, 0 for parts without settings. */
  apply: (p: CarParams, setting: number) => void;
}

/** The cars' factory parameters by name. */
const PARAMS = new Map(CARS.map((m) => [m.make().name, m.make()]));
const awd = (p: CarParams) => !!p.centerDiff;
const rwd = (p: CarParams) => p.frontShare === 0;
const turbo = (p: CarParams) => !!p.engine.turbo;
const only = (name: string) => (p: CarParams) => p.name === name;
/** Changes the turbo's properties; only for parts with `fits: turbo`. */
const tuneTurbo = (p: CarParams, t: Partial<NonNullable<CarParams['engine']['turbo']>>) => {
  p.engine = { ...p.engine, turbo: { ...p.engine.turbo!, ...t } };
};
/** The rally-built cars, sold in their works livery: no paint, and only the parts they come with (BUILT_IN). */
const WORKS = new Set(CARS.filter((m) => m.livery).map((m) => m.make().name));
export const isWorks = (car: string) => WORKS.has(car);
/**
 * The competition parts a works car comes with, and the level (setting + 1) each starts on: free, always fitted, and
 * the adjustable ones set in the garage like bought parts. No engine parts, so the works cars keep their power.
 * The brakes are the catalogue's largest (the user, 2026-12-21: a rally car has the worst from the start).
 */
const BUILT_IN: Record<string, number> = { calipers: 1, dogbox: 1, centerdiff: 3, launch: 1, coilovers: 1, arb2: 1, lightbar2: 1, sumpguard2: 1, gravelslicks: 1, strongrims2: 1 };
const fits = (u: Upgrade, p: CarParams) => (!isWorks(p.name) || u.id in BUILT_IN) && (u.fits?.(p) ?? true);

/** A freer exhaust: `loud` more for the sound, and a new tailpipe if the part is a whole system. */
const louder = (p: CarParams, loud: number, tip?: ExhaustTip) => {
  p.exhaust = { loud: (p.exhaust?.loud ?? 0) + loud, tip: tip ?? p.exhaust?.tip };
};

/** Removes mass and inertia in the same proportion. */
const lighten = (p: CarParams, kg: number) => {
  const k = (p.mass - kg) / p.mass;
  p.mass -= kg;
  p.inertia = p.inertia.map((i) => i * k) as CarParams['inertia'];
};

/** Moves the centre of mass `d` metres down in the body, so everything else is that much higher relative to it. */
const lowerCg = (p: CarParams, d: number) => {
  p.cgHeight -= d;
  p.wheels = p.wheels.map((w) => ({ ...w, mount: [w.mount[0], w.mount[1] + d, w.mount[2]] }));
  p.body = { ...p.body, bottomY: p.body.bottomY + d, topY: p.body.topY + d };
};

/** Moves the centre of mass `d` metres back in the body. The body is drawn around it, so the wheels move that far forward in their arches. */
const cgBack = (p: CarParams, d: number) => {
  p.wheels = p.wheels.map((w) => ({ ...w, mount: [w.mount[0], w.mount[1], w.mount[2] + d] }));
  p.body = { ...p.body, centerZ: (p.body.centerZ ?? 0) + d };
};

/**
 * A panel of `kg` less on a car of the 240 GL's weight or above, less on a smaller one (always by its factory weight, so
 * the other parts don't matter). `y` and `z` are the panel's place from the centre of mass, which moves away from it.
 */
const lighterPanel = (p: CarParams, kg: number, y: number, z: number) => {
  const less = Math.round(kg * Math.min(1, (PARAMS.get(p.name) ?? p).mass / 1250));
  lighten(p, less);
  lowerCg(p, (less * y) / p.mass);
  cgBack(p, (less * z) / p.mass);
};

/** What the interior's further steps take out: 25 kg in any car, and `more` in one of the 240 GL's weight or above, less in a smaller one. */
const interiorKg = (p: CarParams, more: number) => 25 + Math.round(more * Math.min(1, p.mass / 1250));

/**
 * Raises the rev limit, and the automatic's upshift with it. The curve goes on falling as it did over its last stretch,
 * so the engine doesn't gain power from revs it has no torque for, and the rev counter's scale follows.
 */
const revHigher = (p: CarParams, limiter: number, upshift: number) => {
  const { curveRpm: x, curveNm: y } = p.engine;
  const limiterRpm = p.engine.limiterRpm + limiter;
  const [x0, x1, y0, y1] = [x.at(-2)!, x.at(-1)!, y.at(-2)!, y.at(-1)!];
  p.engine = { ...p.engine, limiterRpm };
  if (limiterRpm > x1) p.engine = { ...p.engine, curveRpm: [...x, limiterRpm], curveNm: [...y, y1 + ((y1 - y0) / (x1 - x0)) * (limiterRpm - x1)] };
  p.gearbox = { ...p.gearbox, upshiftRpm: p.gearbox.upshiftRpm + upshift };
  p.gauges = { ...p.gauges, rpmMax: Math.max(p.gauges.rpmMax, Math.ceil(limiterRpm / 1000) * 1000), rpmRed: Math.max(p.gauges.rpmRed, limiterRpm) };
};

/** Moves the whole torque curve up the revs. */
const stretch = (p: CarParams, k: number) => {
  p.engine = { ...p.engine, curveRpm: p.engine.curveRpm.map((rpm) => rpm * k) };
};

/** Scales the torque curve by a factor that depends on rpm. */
const torque = (p: CarParams, factor: (rpm: number) => number) => {
  p.engine = { ...p.engine, curveNm: p.engine.curveNm.map((nm, i) => nm * factor(p.engine.curveRpm[i]!)) };
};

/**
 * Makes a naturally aspirated engine a turbo engine: `gain` on the torque from 3,500 rpm, where the boost is full, less
 * low down for the lower compression, and 20 kg of turbo, cooler and pipes plus `kg`.
 */
const turbocharge = (p: CarParams, gain: number, bar: number, spool: number, kg = 0) => {
  torque(p, (rpm) => (rpm >= 3500 ? gain : rpm < 2500 ? 0.93 : 1 + (gain - 1) / 3));
  p.engine = { ...p.engine, launchRpm: p.engine.launchRpm + 400, turbo: { spool, boostRpm: 3500, offBoost: 0.6, antilag: 0, bar } };
  lighten(p, -20 - kg);
};

/** An adjustable final drive, whatever the gearbox's own is: the settings multiply it. */
const FINAL_EFFECT = t('Kort, normal eller lång väljs fritt i garaget. Kort drar starkare, lång når högre toppfart', 'Short, normal or long, chosen for free in the garage. Short pulls harder, long reaches a higher top speed');
const FINAL_SETTINGS = [
  { name: t('Kort', 'Short'), effect: t('8 % kortare: starkare drag i varje växel, men lägre toppfart om motorn når varvtaket', '8% shorter: harder pull in every gear, but a lower top speed if the engine reaches its limit') },
  { name: t('Normal', 'Normal'), effect: t('Växellådans egen slutväxel', "The gearbox's own final drive") },
  { name: t('Lång', 'Long'), effect: t('8 % längre: färre växlingar och mer fart i varje växel, men svagare drag', '8% longer: fewer shifts and more speed in every gear, but a weaker pull') },
];
const changeFinal = (p: CarParams, s: number) => {
  p.gearbox = { ...p.gearbox, final: p.gearbox.final * [1.08, 1, 0.92][s]! };
};

/**
 * The parts. The effects are moderate and stack, so a fully built 240 GL is still a 240 GL.
 * shortcut: the physics has no brake fade or engine heat, so drilled discs and air filters only give
 * more torque; give them their own effects if that gets modelled.
 */
export const UPGRADES: Upgrade[] = [
  {
    set: 1,
    id: 'airfilter',
    slot: 'intake',
    sponsor: { name: 'Andas Filter', fg: '#ffffff', bg: '#d0141c' },
    group: 'Motor',
    name: 'Sportluftfilter',
    price: 800,
    effect: t('+2 % vridmoment', '+2% torque'),
    apply: (p) => torque(p, () => 1.02),
  },
  {
    set: 1,
    id: 'exhaust',
    slot: 'exhaust',
    sponsor: { name: 'BRUMM', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Sportavgassystem',
    price: 2000,
    effect: t(
      '+4 % vridmoment över 3 500 rpm, turbon laddar 10 % snabbare. Grövre ljud och större slutrör',
      '+4% torque above 3,500 rpm, the turbo spools 10% faster. A deeper note and a bigger tailpipe',
    ),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3500 ? 1.04 : 1.01));
      // Less back pressure behind the turbine.
      if (turbo(p)) tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.9 });
      louder(p, 0.5, 'sport');
    },
  },
  {
    set: 1,
    id: 'racecat',
    slot: 'catalyst',
    sponsor: { name: 'Kattvik', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Motor',
    name: 'Racekatalysator',
    price: 1500,
    effect: t('+3 % vridmoment över 3 500 rpm. Lite mer ljud', '+3% torque above 3,500 rpm. A little louder'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3500 ? 1.03 : 1));
      louder(p, 0.2);
    },
  },
  {
    set: 1,
    id: 'headers1',
    slot: 'headers',
    sponsor: { name: 'Rörkröken', fg: '#ffffff', bg: '#e8902a' },
    group: 'Motor',
    name: 'Sportgrenrör',
    price: 2500,
    effect: t('+5 % vridmoment över 4 000 rpm, −2 % under 2 500. Lite mer ljud', '+5% torque above 4,000 rpm, −2% below 2,500. A little louder'),
    fits: (p) => !turbo(p),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 4000 ? 1.05 : rpm < 2500 ? 0.98 : 1));
      louder(p, 0.2);
    },
  },
  {
    set: 1,
    id: 'cams',
    slot: 'cams',
    sponsor: { name: 'KAMKUNGEN', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Vassare kamaxlar',
    price: 3500,
    effect: t('+8 % vridmoment över 4 500 rpm, −4 % under 2 500', '+8% torque above 4,500 rpm, −4% below 2,500'),
    apply: (p) => torque(p, (rpm) => (rpm >= 4500 ? 1.08 : rpm < 2500 ? 0.96 : 1.02)),
  },
  {
    set: 1,
    id: 'pistons',
    slot: 'bottomend',
    sponsor: { name: 'Kolvex', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Smidda kolvar',
    price: 4500,
    effect: t('Varvtaket höjs 500 rpm', 'Raises the rev limit by 500 rpm'),
    apply: (p) => {
      p.engine = { ...p.engine, limiterRpm: p.engine.limiterRpm + 500 };
      p.gearbox = { ...p.gearbox, upshiftRpm: p.gearbox.upshiftRpm + 400 };
    },
  },
  {
    set: 1,
    id: 'gearbox',
    slot: 'gearbox',
    sponsor: { name: 'VäxelVerket', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Drivlina',
    name: 'Racelåda',
    price: 5000,
    effect: t('Snabbare växlingar och 6 % kortare slutväxel', 'Faster shifts and a 6% shorter final drive'),
    apply: (p) => {
      p.gearbox = { ...p.gearbox, shiftTime: p.gearbox.shiftTime * 0.6, final: p.gearbox.final * 1.06 };
    },
  },
  {
    set: 1,
    id: 'lsd',
    slot: 'reardiff',
    sponsor: { name: 'Spärrbolaget', fg: '#1b1b1b' },
    group: 'Drivlina',
    name: 'Spärrdiff',
    price: 4000,
    effect: t('Hårdare låsning: mindre spinn på innerhjulet ut ur kurvor', 'Locks harder: less inside wheelspin out of corners'),
    apply: (p) => {
      p.diff = { lock: Math.max(p.diff.lock, 0.6), preload: Math.max(p.diff.preload, 80) };
    },
  },
  {
    set: 1,
    id: 'pads',
    slot: 'pads',
    sponsor: { name: 'STOPPA', fg: '#ffffff', bg: '#e8202a' },
    group: 'Bromsar',
    name: 'Racebelägg',
    price: 1000,
    effect: t('Tål 120 °C mer innan bromsarna börjar tappa', 'Takes 120 °C more before the brakes start to fade'),
    apply: (p) => {
      p.brake = { ...p.brake, fadeTemp: p.brake.fadeTemp + 120 };
    },
  },
  {
    set: 1,
    id: 'drilled',
    slot: 'brakecooling',
    sponsor: { name: 'Hålsta Broms', fg: '#1b1b1b', bg: '#ffffff' },
    group: 'Bromsar',
    name: 'Borrade bromsskivor',
    price: 1500,
    effect: t('+40 % kylning: bromsarna svalnar fortare mellan kurvorna', '+40% cooling: the brakes cool faster between corners'),
    apply: (p) => {
      p.brake = { ...p.brake, cooling: p.brake.cooling * 1.4 };
    },
  },
  {
    set: 1,
    id: 'bigdiscs',
    slot: 'discs',
    sponsor: { name: 'Skivgården', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Bromsar',
    name: 'Större bromsskivor',
    price: 3000,
    effect: t('+40 % värmekapacitet: tål fler hårda inbromsningar i rad', '+40% heat capacity: takes more hard stops in a row'),
    apply: (p) => {
      p.brake = { ...p.brake, capacity: p.brake.capacity * 1.4 };
    },
  },
  {
    set: 1,
    id: 'dampers',
    slot: 'dampers',
    sponsor: { name: 'DÄMPA', fg: '#1d3f7a', bg: '#f2c21b' },
    group: 'Fjädring',
    name: 'Ställbara gasstötdämpare',
    price: 2500,
    effect: t('Dämpningen ställs i garaget: mjuk för krön och svackor, hård för jämna vägar', 'Damping set in the garage: soft for crests and dips, hard for smooth roads'),
    settings: [
      { name: t('Medel', 'Medium'), effect: t('+15 % dämpning', '+15% damping') },
      { name: t('Mjuk', 'Soft'), effect: t('+5 % dämpning: följer krön och svackor', '+5% damping: follows crests and dips') },
      { name: t('Hård', 'Hard'), effect: t('+25 % dämpning: kränger och nickar mindre', '+25% damping: less roll and pitch') },
    ],
    apply: (p, s) => {
      const d = [1.15, 1.05, 1.25][s]!;
      p.susp = { ...p.susp, bump: p.susp.bump * d, rebound: p.susp.rebound * d };
    },
  },
  {
    set: 1,
    id: 'springs',
    slot: 'springs',
    sponsor: { name: 'Fjädra', fg: '#ffffff', bg: '#e8902a' },
    group: 'Fjädring',
    name: 'Sportfjädrar',
    price: 2000,
    effect: t('12 % styvare fjädrar: kränger och dyker mindre, slår igenom mer sällan efter krön', '12% stiffer springs: less roll and dive, bottoms out less often after crests'),
    apply: (p) => {
      p.susp = { ...p.susp, kFront: p.susp.kFront * 1.12, kRear: p.susp.kRear * 1.12 };
    },
  },
  {
    set: 1,
    id: 'arb',
    slot: 'arb',
    sponsor: { name: 'Stagab', fg: '#ffffff', bg: '#1d3f7a' },
    group: 'Fjädring',
    name: 'Ställbara krängningshämmare',
    price: 1500,
    effect: t('Ställs i garaget: styvare fram ger understyrning, styvare bak överstyrning', 'Set in the garage: stiffer front gives understeer, stiffer rear oversteer'),
    settings: [
      { name: t('Båda', 'Both'), effect: t('+25 % krängningsstyvhet fram och bak', '+25% roll stiffness front and rear') },
      { name: t('Fram', 'Front'), effect: t('+40 % fram: stabil och förutsägbar, men understyr', '+40% front: stable and predictable, but understeers') },
      { name: t('Bak', 'Rear'), effect: t('+40 % bak: vrider in villigt, men bakvagnen släpper lättare', '+40% rear: turns in willingly, but the rear lets go more easily') },
    ],
    apply: (p, s) => {
      const [f, r] = ([[1.25, 1.25], [1.4, 1], [1, 1.4]] as const)[s]!;
      p.susp = { ...p.susp, arbFront: p.susp.arbFront * f, arbRear: p.susp.arbRear * r };
    },
  },
  {
    set: 1,
    id: 'rallytyres',
    slot: 'tyres',
    sponsor: { name: 'NORDGREPP', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Däck',
    name: 'Rallydäck',
    price: 6000,
    effect: t('+6 % grepp', '+6% grip'),
    apply: (p) => {
      p.gripScale *= 1.06;
    },
  },
  {
    set: 1,
    id: 'wastegate',
    slot: 'wastegate',
    sponsor: { name: 'Ventilen', fg: '#ffffff', bg: '#6a2fa0' },
    group: 'Motor',
    name: 'Justerbar wastegate',
    price: 3000,
    effect: t('Laddtrycket ställs i garaget: högre tryck ger mer effekt men längre turbohål', 'Boost set in the garage: more boost gives more power but more turbo lag'),
    fits: turbo,
    settings: [
      { name: t('Medel', 'Medium'), effect: t('+8 % vridmoment över 3 500 rpm', '+8% torque above 3,500 rpm') },
      { name: t('Lågt', 'Low'), effect: t('+3 % vridmoment över 3 500 rpm, och laddtrycket byggs upp 10 % snabbare', '+3% torque above 3,500 rpm, and boost builds 10% faster') },
      { name: t('Högt', 'High'), effect: t('+12 % vridmoment över 3 500 rpm, men laddtrycket byggs upp 15 % långsammare', '+12% torque above 3,500 rpm, but boost builds 15% slower') },
    ],
    apply: (p, s) => {
      const [t, bar, spool] = ([[1.08, 1.15, 1], [1.03, 1.05, 0.9], [1.12, 1.25, 1.15]] as const)[s]!;
      torque(p, (rpm) => (rpm >= 3500 ? t : 1));
      tuneTurbo(p, { bar: p.engine.turbo!.bar * bar, spool: p.engine.turbo!.spool * spool });
    },
  },
  {
    set: 1,
    id: 'turbohose',
    slot: 'turbohose',
    sponsor: { name: 'Slangbolaget', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Kortare turboslangar',
    price: 2000,
    effect: t('Laddtrycket byggs upp 20 % snabbare', 'Boost builds 20% faster'),
    fits: turbo,
    apply: (p) => tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.8 }),
  },
  {
    set: 1,
    id: 'bov1',
    slot: 'bov',
    sponsor: { name: 'Pysventilen', fg: '#1b1b1b', bg: '#7fd0e8' },
    group: 'Motor',
    name: 'Blow-off-ventil',
    price: 500,
    effect: t('Bara ljud: släpper ut laddtrycket med ett pys när du växlar eller lyfter av', 'Sound only: vents the boost with a hiss when you shift or lift off'),
    fits: turbo,
    apply: (p) => tuneTurbo(p, { vents: true }),
  },
  {
    set: 1,
    id: 'flywheel1',
    slot: 'flywheel',
    sponsor: { name: 'Svänga', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Motor',
    name: 'Lättat svänghjul',
    price: 1500,
    effect: t('Motorn varvar upp och ner 15 % snabbare', 'The engine revs up and down 15% faster'),
    apply: (p) => {
      p.engine = { ...p.engine, inertia: p.engine.inertia * 0.85 };
    },
  },
  {
    set: 1,
    id: 'bigblock',
    slot: 'displacement',
    sponsor: { name: 'Blockhuset', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Motor',
    name: 'Större motorblock',
    price: 4000,
    effect: t('2,3 liter: +10 % vridmoment under 4 000 rpm, +3 % över', '2.3 litres: +10% torque below 4,000 rpm, +3% above'),
    fits: only('Kvarn 240 GL'),
    apply: (p) => torque(p, (rpm) => (rpm < 4000 ? 1.1 : 1.03)),
  },
  {
    set: 1,
    id: 'intercooler1',
    slot: 'intercooler',
    sponsor: { name: 'Kylarn', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Laddluftkylare',
    price: 2500,
    effect: t('+6 % vridmoment mellan 3 000 och 6 000 rpm', '+6% torque between 3,000 and 6,000 rpm'),
    fits: only('Kvarn 240 Turbo'),
    apply: (p) => torque(p, (rpm) => (rpm >= 3000 && rpm <= 6000 ? 1.06 : 1.02)),
  },
  {
    set: 1,
    id: 'twincarbs',
    slot: 'induction',
    sponsor: { name: 'Förgasarn', fg: '#e8202a', bg: '#ffffff' },
    group: 'Motor',
    name: 'Dubbla förgasare',
    price: 3000,
    effect: t('+6 % vridmoment över 4 000 rpm', '+6% torque above 4,000 rpm'),
    fits: (p) => p.name === 'Ljung 1600 S' || p.name === 'Kvarn 240 GL',
    apply: (p) => torque(p, (rpm) => (rpm >= 4000 ? 1.06 : 1)),
  },
  // The Corbeau's crankshaft and head are priced as such work costs today (a reconditioned crankshaft with bearings, and a
  // head ported with larger inlet valves), which makes them the dearest parts in the class.
  {
    set: 1,
    id: 'stroker',
    slot: 'displacement',
    sponsor: { name: 'Slaglängden', fg: '#ffffff', bg: '#1d5fa8' },
    group: 'Motor',
    name: 'Vevaxel med längre slag',
    price: 7500,
    effect: t('1,9 liter: +10 % vridmoment under 4 500 rpm, +3 % över', '1.9 litres: +10% torque below 4,500 rpm, +3% above'),
    fits: only('Corbeau 5 1.6 GTi'),
    apply: (p) => torque(p, (rpm) => (rpm < 4500 ? 1.1 : 1.03)),
  },
  {
    set: 1,
    id: 'portedhead',
    slot: 'head',
    sponsor: { name: 'Kanalverket', fg: '#1b1b1b', bg: '#e8902a' },
    group: 'Motor',
    name: 'Portat topplock',
    price: 6000,
    effect: t('+6 % vridmoment över 4 500 rpm', '+6% torque above 4,500 rpm'),
    fits: (p) => p.name === 'Corbeau 5 1.6 GTi' || p.name === 'Kvarn 240 GL',
    apply: (p) => torque(p, (rpm) => (rpm >= 4500 ? 1.06 : 1)),
  },
  {
    set: 1,
    id: 'welded',
    slot: 'reardiff',
    step: 2,
    sponsor: { name: 'Svetsarn', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Drivlina',
    name: 'Svetsad diff',
    price: 1000,
    effect: t('Helt låst bakaxel: drar som tusan ut ur kurvorna men vill gå rakt fram in i dem', 'Fully locked rear axle: pulls like mad out of corners but wants to go straight on into them'),
    fits: rwd,
    apply: (p) => {
      p.diff = { lock: 1, preload: 200 };
    },
  },
  {
    set: 1,
    id: 'handbrake1',
    slot: 'handbrake',
    sponsor: { name: 'Hydrex', fg: '#ffffff', bg: '#1d5fa8' },
    group: 'Bromsar',
    name: 'Förstärkt handbroms',
    price: 1000,
    effect: t('+20 % handbroms', '+20% handbrake'),
    apply: (p) => {
      p.brake = { ...p.brake, handbrake: p.brake.handbrake * 1.2 };
    },
  },
  {
    set: 1,
    id: 'quickrack',
    slot: 'steering',
    sponsor: { name: 'Styrbolaget', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Fjädring',
    name: 'Snabbare styrväxel',
    price: 2000,
    effect: t('Hjulen vrids 20 % snabbare och lite längre', 'The wheels turn 20% faster and a little further'),
    apply: (p) => {
      p.steer = { ...p.steer, rate: p.steer.rate * 1.2, centerRate: p.steer.centerRate * 1.2, maxAngle: p.steer.maxAngle + 0.03 };
    },
  },
  {
    set: 'both',
    id: 'stripped',
    slot: 'interior',
    sponsor: { name: 'Lättkaross', fg: '#e8202a' },
    group: 'Kaross',
    name: 'Urplockad inredning',
    price: 2000,
    effect: t('−25 kg: baksäte, mattor och isolering ut', '−25 kg: rear seat, carpets and sound deadening out'),
    apply: (p) => lighten(p, 25),
  },
  {
    set: 1,
    id: 'lightrims',
    slot: 'lightrims',
    sponsor: { name: 'Fälgverket', fg: '#1b1b1b', bg: '#ffffff' },
    group: 'Däck',
    name: 'Lätta fälgar',
    price: 2500,
    effect: t('−20 % tröghet i hjulen: accelererar och bromsar skarpare', '−20% wheel inertia: sharper acceleration and braking'),
    apply: (p) => {
      p.wheelInertia *= 0.8;
    },
  },
  {
    set: 1,
    id: 'lightbar',
    slot: 'lightbar',
    sponsor: { name: 'Nattljus', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Extraljus',
    price: LIGHT_BAR_PRICE[1],
    effect: t('Välj tak eller front inför varje etapp. En tappad ramp måste ersättas i service.', 'Choose roof or front before each stage. Lost lights must be replaced at service.'),
    apply: (p) => {
      p.lightBar = true;
    },
  },
  {
    set: 1,
    id: 'roofwing',
    slot: 'wing',
    sponsor: { name: 'Medvind', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Takvinge',
    price: 2000,
    effect: t('Trycker ner bakvagnen i fart, 10 kg vid 100 km/h: lugnare bak i snabba kurvor. Kostar 5 km/h i toppfart', 'Presses the rear down at speed, 10 kg at 100 km/h: a calmer tail in fast corners. Costs 5 km/h of top speed'),
    fits: only('Ljung 1600 S'),
    // shortcut: estimated for a 1.1 × 0.2 m blade in the roof's wake (lift coefficient about 1), not measured.
    apply: (p) => {
      p.roofWing = true;
      p.aero = { ...p.aero, cdA: p.aero.cdA + 0.04, rearClA: 0.2 };
    },
  },
  {
    set: 1,
    id: 'bootwing',
    slot: 'wing',
    sponsor: { name: 'Medvind', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Bakluckevinge',
    price: 1500,
    effect: t('Trycker ner bakvagnen i fart, 6 kg vid 100 km/h: lugnare bak i snabba kurvor. Kostar 4 km/h i toppfart', 'Presses the rear down at speed, 6 kg at 100 km/h: a calmer tail in fast corners. Costs 4 km/h of top speed'),
    fits: only('Nami 1.6 Roadster'),
    // shortcut: estimated for a 1.1 × 0.16 m blade on the boot lid (lift coefficient about 0.7), not measured.
    apply: (p) => {
      p.roofWing = true;
      p.aero = { ...p.aero, cdA: p.aero.cdA + 0.02, rearClA: 0.12 };
    },
  },
  // Class 1 parts that add no power.
  {
    set: 1,
    id: 'biasvalve1',
    slot: 'brakebias',
    sponsor: { name: 'Balansen', fg: '#ffffff', bg: '#e8902a' },
    group: 'Bromsar',
    name: 'Bromsbalansventil',
    price: 2000,
    effect: t('Ställbar i garaget: mer broms bak eller fram', 'Set in the garage: more braking at the rear or the front'),
    settings: [
      { name: t('Bak', 'Rear'), effect: t('Mer broms bak: vrider in när du bromsar i kurvan', 'More rear braking: turns in when you brake in the corner') },
      { name: t('Fram', 'Front'), effect: t('Mer broms fram: stabil under hård inbromsning, men svårare att vrida in', 'More front braking: stable under hard braking, but harder to turn in') },
    ],
    apply: (p, s) => {
      p.brake = { ...p.brake, bias: p.brake.bias + (s === 1 ? 0.05 : -0.05) };
    },
  },
  {
    set: 1,
    id: 'hydrohandbrake1',
    slot: 'handbrake',
    step: 2,
    sponsor: { name: 'Hydrex', fg: '#ffffff', bg: '#1d5fa8' },
    group: 'Bromsar',
    name: 'Hydraulisk handbroms',
    price: 3000,
    effect: t('+40 % handbroms: låser bakhjulen direkt', '+40% handbrake: locks the rear wheels at once'),
    apply: (p) => {
      p.brake = { ...p.brake, handbrake: p.brake.handbrake * 1.4 };
    },
  },
  {
    set: 1,
    id: 'lightpanels',
    slot: 'panels',
    sponsor: { name: 'Plastlaget', fg: '#1b1b1b', bg: '#7fd0e8' },
    group: 'Kaross',
    name: 'Plastrutor och glasfiberluckor',
    price: 9000,
    effect: t(
      '−30 kg högt upp i bilen: lättare, och tyngdpunkten sjunker 1 cm. Säljs inte längre, och sitter inte ihop med kolfiberpaneler',
      '−30 kg high up in the car: lighter, and the centre of gravity drops 1 cm. No longer sold, and can not be combined with carbon fibre panels',
    ),
    // Gave way to the carbon fibre panels, which would take the same lids' weight off once more.
    retired: true,
    excludes: ['carbon-bonnet', 'carbon-roof', 'carbon-lid'],
    // Not for the turbo car: with all its parts it is already as quick as the slowest class 2 car, and 30 kg less
    // would take it past it.
    fits: (p) => !turbo(p),
    apply: (p) => {
      lighten(p, 30);
      lowerCg(p, 0.01);
    },
  },
  {
    set: 1,
    id: 'sumpguard',
    slot: 'sumpguard',
    sponsor: { name: 'Plåtslagarn', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Hasplåt',
    price: 5000,
    effect: t('Halverar skadorna från hopp och markkänningar, på kaross, hjul och motor. +10 kg', 'Halves the damage from jumps and ground hits, to body, wheels and engine. +10 kg'),
    apply: (p) => {
      lighten(p, -10);
      p.protection = { ...p.protection, ground: 0.5 };
    },
  },
  {
    set: 1,
    id: 'strongrims',
    slot: 'strongrims',
    sponsor: { name: 'Stålhjulet', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Däck',
    name: 'Förstärkta fälgar',
    price: 3500,
    effect: t('Hjulen tar hälften så mycket skada i smällar', 'The wheels take half as much damage in impacts'),
    apply: (p) => {
      p.protection = { ...p.protection, wheels: 0.5 };
    },
  },
  // The further steps of the places above. Each needs the one before, so the prices are what the step adds.
  {
    set: 1,
    id: 'airbox',
    slot: 'intake',
    step: 2,
    requires: ['airfilter'],
    sponsor: { name: 'Andas Filter', fg: '#ffffff', bg: '#d0141c' },
    group: 'Motor',
    name: 'Luftburk med kalluft',
    price: 1500,
    effect: t('+3 % vridmoment', '+3% torque'),
    apply: (p) => torque(p, () => 1.03),
  },
  {
    set: 1,
    id: 'raceintake',
    slot: 'intake',
    step: 3,
    requires: ['airbox'],
    sponsor: { name: 'INSUGEN', fg: '#e8202a', bg: '#ffffff' },
    group: 'Motor',
    name: 'Tävlingsinsug',
    price: 3000,
    effect: t('+4 % vridmoment', '+4% torque'),
    apply: (p) => torque(p, () => 1.04),
  },
  {
    set: 1,
    id: 'steelexhaust',
    slot: 'exhaust',
    step: 2,
    requires: ['exhaust'],
    sponsor: { name: 'BRUMM', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Rostfritt avgassystem',
    price: 2500,
    effect: t('+6 % vridmoment över 3 500 rpm, −4 kg, och en turbo laddar 13 % snabbare. Högre ljud och högblankt slutrör', '+6% torque above 3,500 rpm, −4 kg, and a turbo spools 13% faster. Louder with a polished tailpipe'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3500 ? 1.06 : 1.01));
      if (turbo(p)) tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.87 });
      lighten(p, 4);
      louder(p, 0.6, 'steel');
    },
  },
  {
    set: 1,
    id: 'raceexhaust',
    slot: 'exhaust',
    step: 3,
    requires: ['steelexhaust'],
    sponsor: { name: 'BRUMM', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Tävlingsavgassystem',
    price: 5000,
    effect: t(
      '+8 % vridmoment över 3 500 rpm, −2 % under 2 500, −8 kg, och en turbo laddar 18 % snabbare. Rått ljud och grovt slutrör',
      '+8% torque above 3,500 rpm, −2% below 2,500, −8 kg, and a turbo spools 18% faster. A raw note and a big tailpipe',
    ),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3500 ? 1.08 : rpm < 2500 ? 0.98 : 1));
      if (turbo(p)) tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.82 });
      lighten(p, 8);
      louder(p, 0.7, 'race');
    },
  },
  {
    set: 1,
    id: 'rallycams',
    slot: 'cams',
    step: 2,
    requires: ['cams'],
    sponsor: { name: 'KAMKUNGEN', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Rallykammar',
    price: 4500,
    effect: t('+10 % vridmoment över 4 500 rpm och effekten 3 % högre upp i varven. −8 % under 2 500', '+10% torque above 4,500 rpm and the power 3% further up the revs. −8% below 2,500'),
    // Long overlap lets a turbo's charge straight out through the exhaust.
    fits: (p) => !turbo(p),
    apply: (p) => {
      stretch(p, 1.03);
      torque(p, (rpm) => (rpm >= 4500 ? 1.1 : rpm < 2600 ? 0.92 : 1.02));
    },
  },
  {
    set: 1,
    id: 'racecams1',
    slot: 'cams',
    step: 3,
    requires: ['rallycams'],
    sponsor: { name: 'KAMKUNGEN', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Tävlingskammar',
    price: 7500,
    effect: t(
      '+13 % vridmoment över 4 500 rpm och effekten 7 % högre upp i varven, så höj varvtaket också. −14 % under 3 000',
      '+13% torque above 4,500 rpm and the power 7% further up the revs, so raise the rev limit too. −14% below 3,000',
    ),
    fits: (p) => !turbo(p),
    // The automatic shifts later too, but stays clear of the limiter.
    apply: (p) => {
      stretch(p, 1.07);
      torque(p, (rpm) => (rpm >= 4500 ? 1.13 : rpm < 3000 ? 0.86 : 0.97));
      p.gearbox = { ...p.gearbox, upshiftRpm: Math.max(p.gearbox.upshiftRpm, Math.min(p.gearbox.upshiftRpm + 200, p.engine.limiterRpm - 200)) };
    },
  },
  {
    set: 1,
    id: 'rods',
    slot: 'bottomend',
    step: 2,
    requires: ['pistons'],
    sponsor: { name: 'Kolvex', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Förstärkta vevstakar',
    price: 5000,
    effect: t('Varvtaket höjs 750 rpm. En turbomotor tål mer laddtryck: +3 % vridmoment över 3 500 rpm', 'Raises the rev limit by 750 rpm. A turbo engine takes more boost: +3% torque above 3,500 rpm'),
    apply: (p) => {
      revHigher(p, 750, 650);
      if (turbo(p)) {
        torque(p, (rpm) => (rpm >= 3500 ? 1.03 : 1));
        tuneTurbo(p, { bar: p.engine.turbo!.bar * 1.05 });
      }
    },
  },
  {
    set: 1,
    id: 'balanced',
    slot: 'bottomend',
    step: 3,
    requires: ['rods'],
    sponsor: { name: 'Kolvex', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Balanserad bottendel',
    price: 8000,
    effect: t(
      'Varvtaket höjs 1 000 rpm och motorn varvar 10 % friare. En turbomotor tål mer laddtryck: +6 % vridmoment över 3 500 rpm',
      'Raises the rev limit by 1,000 rpm and the engine revs 10% more freely. A turbo engine takes more boost: +6% torque above 3,500 rpm',
    ),
    apply: (p) => {
      revHigher(p, 1000, 900);
      p.engine = { ...p.engine, inertia: p.engine.inertia * 0.9 };
      if (turbo(p)) {
        torque(p, (rpm) => (rpm >= 3500 ? 1.06 : 1));
        tuneTurbo(p, { bar: p.engine.turbo!.bar * 1.1 });
      }
    },
  },
  {
    set: 1,
    id: 'raceflywheel',
    slot: 'flywheel',
    step: 2,
    requires: ['flywheel1'],
    sponsor: { name: 'Svänga', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Motor',
    name: 'Tävlingssvänghjul',
    price: 2500,
    effect: t('Motorn varvar upp och ner 32 % snabbare', 'The engine revs up and down 32% faster'),
    apply: (p) => {
      p.engine = { ...p.engine, inertia: p.engine.inertia * 0.68 };
    },
  },
  {
    set: 1,
    id: 'dogbox1',
    slot: 'gearbox',
    step: 2,
    requires: ['gearbox'],
    sponsor: { name: 'KLOTEK', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Drivlina',
    name: 'Klolåda',
    price: 7000,
    effect: t('−50 % växlingstid mot originalet och samma 6 % kortare slutväxel som racelådan', '−50% shift time against the original and the same 6% shorter final drive as the race gearbox'),
    apply: (p) => {
      p.gearbox = { ...p.gearbox, shiftTime: p.gearbox.shiftTime * 0.5, final: p.gearbox.final * 1.06 };
    },
  },
  {
    set: 1,
    id: 'sequential1',
    slot: 'gearbox',
    step: 3,
    requires: ['dogbox1'],
    sponsor: { name: 'SEKVENS', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Drivlina',
    name: 'Sekventiell låda',
    price: 11000,
    effect: t('−60 % växlingstid mot originalet och samma 6 % kortare slutväxel som racelådan', '−60% shift time against the original and the same 6% shorter final drive as the race gearbox'),
    apply: (p) => {
      p.gearbox = { ...p.gearbox, shiftTime: p.gearbox.shiftTime * 0.4, final: p.gearbox.final * 1.06 };
    },
  },
  {
    set: 1,
    id: 'final1',
    slot: 'final',
    sponsor: { name: 'Kuggen', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Drivlina',
    name: 'Ställbar slutväxel',
    price: 3000,
    effect: FINAL_EFFECT,
    settings: FINAL_SETTINGS,
    apply: changeFinal,
  },
  {
    set: 1,
    id: 'calipers1',
    slot: 'calipers',
    sponsor: { name: 'FYROK', fg: '#ffffff', bg: '#e8202a' },
    group: 'Bromsar',
    name: 'Fyrkolvsok',
    price: 4000,
    effect: t('+25 % värmekapacitet och tål 80 °C mer innan bromsarna börjar tappa', '+25% heat capacity and takes 80 °C more before the brakes start to fade'),
    apply: (p) => {
      p.brake = { ...p.brake, capacity: p.brake.capacity * 1.25, fadeTemp: p.brake.fadeTemp + 80 };
    },
  },
  {
    set: 1,
    id: 'coilovers1',
    slot: 'coilovers',
    // One leg holds both spring and damper, so it takes both parts' places.
    excludes: ['dampers', 'springs'],
    sponsor: { name: 'SPIRALEN', fg: '#1b1b1b', bg: '#ffffff' },
    group: 'Fjädring',
    name: 'Justerbara coilovers',
    price: 9000,
    effect: t(
      'Ersätter både sportfjädrarna och stötdämparna: 20 % styvare fjädrar, och dämpningen ställs i garaget',
      'Takes the place of both the sports springs and the dampers: 20% stiffer springs, and damping set in the garage',
    ),
    settings: [
      { name: t('Medel', 'Medium'), effect: t('+30 % dämpning. För blandat underlag', '+30% damping. For mixed roads') },
      { name: t('Mjuk', 'Soft'), effect: t('+10 % dämpning. Bäst markkontakt av de tre på tvättbräda', '+10% damping. Best contact of the three on washboard') },
      { name: t('Hård', 'Hard'), effect: t('+45 % dämpning. Mindre gung i långa svackor, sämre kontakt på tvättbräda', '+45% damping. Less body motion in long dips, less contact on washboard') },
    ],
    apply: (p, s) => {
      const d = [1.3, 1.1, 1.45][s]!;
      p.susp = { ...p.susp, kFront: p.susp.kFront * 1.2, kRear: p.susp.kRear * 1.2, bump: p.susp.bump * d, rebound: p.susp.rebound * d };
    },
  },
  // The cabin shows the seat by these ids (src/render/cabin.ts). The plastic windows are part of the lids' and the light
  // body's weight, so they are not in this place's last step.
  {
    set: 'both',
    id: 'seat-sport',
    slot: 'interior',
    step: 2,
    requires: ['stripped'],
    sponsor: { name: 'Lättkaross', fg: '#e8202a' },
    group: 'Kaross',
    name: 'Sportstolar',
    price: 3500,
    effect: t('Lätta stolar i en urplockad kupé: upp till −40 kg, mindre i en liten bil', 'Light seats in a stripped cabin: up to −40 kg, less in a small car'),
    apply: (p) => lighten(p, interiorKg(p, 15)),
  },
  {
    set: 'both',
    id: 'seat-pro',
    slot: 'interior',
    step: 3,
    requires: ['seat-sport'],
    sponsor: { name: 'Lättkaross', fg: '#e8202a' },
    group: 'Kaross',
    name: 'Tävlingsinredning',
    price: 4000,
    effect: t('Skalstolar och tunna dörrsidor: upp till −50 kg, mindre i en liten bil', 'Bucket seats and thin door cards: up to −50 kg, less in a small car'),
    apply: (p) => lighten(p, interiorKg(p, 25)),
  },
  // Which cars have the panel as a part of its own in their model is in src/render/carbonPanels.ts, and tested. The weave
  // can be painted over (panels.ts), which changes nothing here.
  {
    set: 'both',
    id: 'carbon-bonnet',
    slot: 'bonnet',
    sponsor: { name: 'Plastlaget', fg: '#1b1b1b', bg: '#7fd0e8' },
    group: 'Kaross',
    name: 'Motorhuv i kolfiber',
    price: 6500,
    effect: t('Upp till −8 kg över framaxeln, mindre på en liten bil. Väven syns, och kan lackeras under Utseende', 'Up to −8 kg over the front axle, less on a small car. The weave shows, and can be painted under Appearance'),
    apply: (p) => lighterPanel(p, 8, 0.33, p.wheels.find((w) => w.front)!.mount[2] + 0.17),
  },
  {
    set: 'both',
    id: 'carbon-roof',
    slot: 'roof',
    sponsor: { name: 'Medvind', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Tak i kolfiber',
    price: 9000,
    effect: t('Upp till −5 kg högst upp på bilen, mindre på en liten bil. Väven syns, och kan lackeras under Utseende', 'Up to −5 kg at the very top of the car, less on a small car. The weave shows, and can be painted under Appearance'),
    // Every other car's roof runs on down its pillars, with no seam for the weave to end at.
    fits: only('Kaze 1.8 R'),
    apply: (p) => lighterPanel(p, 5, 0.79, -0.65),
  },
  {
    set: 'both',
    id: 'carbon-lid',
    slot: 'lid',
    sponsor: { name: 'Lättkaross', fg: '#e8202a' },
    group: 'Kaross',
    name: 'Baklucka i kolfiber',
    price: 5000,
    effect: t('Upp till −4 kg längst bak, mindre på en liten bil. Väven syns, och kan lackeras under Utseende', 'Up to −4 kg at the very back, less on a small car. The weave shows, and can be painted under Appearance'),
    apply: (p) => lighterPanel(p, 4, 0.45, (p.body.centerZ ?? 0) - p.body.halfZ + 0.4),
  },
  // The 240 GL's own turbo, in two steps. The kit comes complete with its cooler, hoses and injection, so the turbo
  // cars' parts for those don't fit it, and it makes the engine a turbo engine before any other part goes on.
  {
    set: 1,
    id: 'turbokit',
    slot: 'turbokit',
    converts: true,
    excludes: ['headers1', 'twincarbs', 'rallycams', 'racecams1'],
    sponsor: { name: 'TURBOLAGET', fg: '#ffffff', bg: '#d0141c' },
    group: 'Motor',
    name: 'Turbosats',
    price: 30000,
    effect: t(
      'Gör sugmotorn till en turbomotor, med laddluftkylare och insprutning. Svagare under 2 000 rpm, +20 kg. Tar bort grenrör, dubbla förgasare och de två vassaste kammarna',
      'Turns the engine into a turbo engine, with intercooler and injection. Weaker below 2,000 rpm, +20 kg. Takes off the headers, the twin carburettors and the two hottest camshafts',
    ),
    fits: only('Kvarn 240 GL'),
    settings: [
      { name: t('Medel', 'Medium'), effect: t('0,65 bar: +30 % vridmoment över 3 500 rpm', '0.65 bar: +30% torque above 3,500 rpm') },
      { name: t('Lågt', 'Low'), effect: t('0,5 bar: +20 % över 3 500 rpm, och trycket kommer 10 % snabbare', '0.5 bar: +20% above 3,500 rpm, and boost builds 10% faster') },
      { name: t('Högt', 'High'), effect: t('0,8 bar: +40 % över 3 500 rpm, men trycket kommer 15 % långsammare', '0.8 bar: +40% above 3,500 rpm, but boost builds 15% slower') },
    ],
    apply: (p, s) => {
      const [gain, bar, spool] = ([[1.3, 0.65, 0.7], [1.2, 0.5, 0.63], [1.4, 0.8, 0.8]] as const)[s]!;
      turbocharge(p, gain, bar, spool);
    },
  },
  {
    set: 1,
    id: 'turbokit2',
    slot: 'turbokit',
    step: 2,
    converts: true,
    requires: ['turbokit'],
    excludes: ['headers1', 'twincarbs', 'rallycams', 'racecams1'],
    sponsor: { name: 'TURBOLAGET', fg: '#ffffff', bg: '#d0141c' },
    group: 'Motor',
    name: 'Extrem turbosats',
    price: 18000,
    effect: t(
      'Större turbo och kylare för högt tryck, +25 kg. Kräver förstärkta vevstakar eller balanserad bottendel på bilen: utan dem stannar trycket på 0,8 bar',
      'A bigger turbo and cooler for high boost, +25 kg. Needs the reinforced rods or the balanced bottom end on the car: without them boost stays at 0.8 bar',
    ),
    fits: only('Kvarn 240 GL'),
    settings: [
      { name: t('Högt', 'High'), effect: t('1,2 bar: +65 % vridmoment över 3 500 rpm, men långt turbohål', '1.2 bar: +65% torque above 3,500 rpm, but long turbo lag') },
      { name: t('Dämpat', 'Moderate'), effect: t('1,0 bar: +50 % över 3 500 rpm, lättare att få ner i backen', '1.0 bar: +50% above 3,500 rpm, easier to put down') },
    ],
    apply: (p, s) => {
      const strong = p.fitted?.some((id) => id === 'rods' || id === 'balanced');
      const [gain, bar, spool] = !strong ? [1.4, 0.8, 0.9] : s === 1 ? [1.5, 1, 0.9] : [1.65, 1.2, 1];
      turbocharge(p, gain!, bar!, spool!, 5);
    },
  },
  // The other class 1 cars' own parts, and the 240 Turbo's.
  {
    set: 1,
    id: 'lateturbo',
    slot: 'turbo',
    sponsor: { name: 'TURBOLAGET', fg: '#ffffff', bg: '#d0141c' },
    group: 'Motor',
    name: 'Större turbo',
    price: 14000,
    effect: t(
      '+18 % vridmoment över 4 500 rpm, men −10 % under 4 000 och fullt tryck först vid 4 200 rpm',
      '+18% torque above 4,500 rpm, but −10% below 4,000 and full boost only at 4,200 rpm',
    ),
    fits: only('Kvarn 240 Turbo'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 4500 ? 1.18 : rpm < 4000 ? 0.9 : 1));
      const { bar, spool } = p.engine.turbo!;
      tuneTurbo(p, { boostRpm: 4200, bar: bar * 1.3, spool: spool * 1.15 });
    },
  },
  {
    set: 1,
    id: 'turboratios',
    slot: 'ratios',
    sponsor: { name: 'VäxelVerket', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Drivlina',
    name: 'Förstärkt låda med täta växlar',
    price: 8000,
    effect: t(
      'Tätare växlar för ett smalt register: varvet faller mindre i varje växling, så trycket hålls uppe. Ettan blir längre och drar svagare',
      'Closer gears for a narrow rev range: the revs drop less at each shift, so the boost stays up. First is taller and pulls less',
    ),
    fits: only('Kvarn 240 Turbo'),
    // The top gear stays, the lower ones move closer to it.
    apply: (p) => {
      const top = p.gearbox.ratios.at(-1)!;
      p.gearbox = { ...p.gearbox, ratios: p.gearbox.ratios.map((r) => top * (r / top) ** 0.88) };
    },
  },
  {
    set: 1,
    id: 'highcomp1',
    slot: 'bottomend',
    sponsor: { name: 'Kolvex', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Högkompressionsmotor',
    price: 9000,
    effect: t(
      '+7 % vridmoment i hela registret, och varvtaket höjs 200 rpm. Tar platsen för de smidda kolvarna, som varvar högre',
      '+7% torque at every rev, and a rev limit raised by 200 rpm. Takes the place of the forged pistons, which rev higher',
    ),
    fits: only('Ljung 1600 S'),
    apply: (p) => {
      torque(p, () => 1.07);
      revHigher(p, 200, 150);
    },
  },
  {
    set: 1,
    id: 'rallyratios',
    slot: 'ratios',
    sponsor: { name: 'VäxelVerket', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Drivlina',
    name: 'Korta rallyväxlar',
    price: 6000,
    effect: t('Tvåan till femman är kortare: drar starkare och varvet faller mindre i varje växling, men toppfarten sjunker', 'Second to fifth are shorter: a harder pull and a smaller drop in revs at each shift, but a lower top speed'),
    fits: only('Ljung 1600 S'),
    // First stays, the higher gears move closer to it.
    apply: (p) => {
      const first = p.gearbox.ratios[0]!;
      p.gearbox = { ...p.gearbox, ratios: p.gearbox.ratios.map((r) => first * (r / first) ** 0.9) };
    },
  },
  {
    set: 1,
    id: 'throttles1',
    slot: 'induction',
    sponsor: { name: 'Spjällgruppen', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Motor',
    name: 'Separata gasspjäll',
    price: 6000,
    effect: t('+7 % vridmoment över 5 000 rpm', '+7% torque above 5,000 rpm'),
    fits: (p) => p.name === 'Corbeau 5 1.6 GTi' || p.name === 'Nami 1.6 Roadster',
    apply: (p) => torque(p, (rpm) => (rpm >= 5000 ? 1.07 : 1.01)),
  },
  {
    set: 1,
    id: 'rearaxle',
    slot: 'rearaxle',
    sponsor: { name: 'Stagab', fg: '#ffffff', bg: '#1d3f7a' },
    group: 'Fjädring',
    name: 'Ställbar bakaxel',
    price: 3500,
    effect: t('Bakaxelns torsionsfjädring ställs i garaget: villig eller lugn bakvagn', "The rear axle's torsion bars are set in the garage: a willing or a calm rear"),
    fits: only('Corbeau 5 1.6 GTi'),
    settings: [
      { name: t('Villig', 'Willing'), effect: t('25 % styvare bak: vrider in när du släpper gasen, men bakvagnen kommer lättare', '25% stiffer rear: turns in when you lift off, but the tail comes round more easily') },
      { name: t('Lugn', 'Calm'), effect: t('20 % mjukare bak: bakvagnen följer med, men bilen understyr mer', '20% softer rear: the tail stays in line, but the car understeers more') },
    ],
    apply: (p, s) => {
      const k = [1.25, 0.8][s]!;
      p.susp = { ...p.susp, kRear: p.susp.kRear * k, arbRear: p.susp.arbRear * k };
    },
  },
  {
    set: 1,
    id: 'bracing',
    slot: 'bracing',
    sponsor: { name: 'Stagab', fg: '#ffffff', bg: '#1d3f7a' },
    group: 'Fjädring',
    name: 'Chassistag',
    price: 4000,
    effect: t('En öppen kaross som inte vrider sig: fjädringen arbetar som 10 % styvare och 5 % hårdare dämpad. +12 kg', "An open body that doesn't twist: the suspension works as if 10% stiffer and 5% harder damped. +12 kg"),
    fits: only('Nami 1.6 Roadster'),
    // shortcut: the physics has a rigid body, so what a twisting one takes from the suspension is given back to it here. Set by estimate.
    apply: (p) => {
      const s = p.susp;
      p.susp = { ...s, kFront: s.kFront * 1.1, kRear: s.kRear * 1.1, arbFront: s.arbFront * 1.1, arbRear: s.arbRear * 1.1, bump: s.bump * 1.05, rebound: s.rebound * 1.05 };
      lighten(p, -12);
    },
  },
  // Class 2: competition parts for kit cars and Group A cars.
  {
    set: 2,
    id: 'ecu',
    slot: 'ecu',
    sponsor: { name: 'Chipkungen', fg: '#ffffff', bg: '#6a2fa0' },
    group: 'Motor',
    name: 'Programmerbar motorstyrning',
    price: 6000,
    effect: t('Motorkartan väljs i garaget: mjuk för halt underlag, aggressiv för fart', 'Engine map chosen in the garage: soft for slippery surfaces, aggressive for speed'),
    settings: [
      { name: t('Standard', 'Standard'), effect: t('+5 % vridmoment över 3 000 rpm', '+5% torque above 3,000 rpm') },
      { name: t('Mjuk', 'Soft'), effect: t('−8 % vridmoment under 4 000 rpm: lättare att hålla greppet på is och lera', '−8% torque below 4,000 rpm: easier to keep grip on ice and mud') },
      { name: t('Aggressiv', 'Aggressive'), effect: t('+9 % vridmoment över 4 500 rpm, men −3 % under 3 000', '+9% torque above 4,500 rpm, but −3% below 3,000') },
    ],
    apply: (p, s) =>
      torque(p, [(rpm: number) => (rpm >= 3000 ? 1.05 : 1), (rpm: number) => (rpm < 4000 ? 0.92 : 1.03), (rpm: number) => (rpm >= 4500 ? 1.09 : rpm < 3000 ? 0.97 : 1.03)][s]!),
  },
  {
    set: 2,
    id: 'intake',
    slot: 'intake',
    sponsor: { name: 'INSUGEN', fg: '#e8202a', bg: '#ffffff' },
    group: 'Motor',
    name: 'Tävlingsinsug',
    price: 4000,
    effect: t('+3 % vridmoment', '+3% torque'),
    apply: (p) => torque(p, () => 1.03),
  },
  {
    set: 2,
    id: 'sportexhaust2',
    slot: 'exhaust',
    sponsor: { name: 'BRUMM', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Sportavgassystem',
    price: 2500,
    effect: t(
      'Sugmotor: +2 % vridmoment över 4 000 rpm. Turbo: +1 % över 3 500 rpm och laddar 5 % snabbare. Grövre ljud och större slutrör',
      'Naturally aspirated: +2% torque above 4,000 rpm. Turbo: +1% above 3,500 rpm and spools 5% faster. A deeper note and a bigger tailpipe',
    ),
    apply: (p) => {
      if (turbo(p)) {
        torque(p, (rpm) => (rpm >= 3500 ? 1.01 : 1));
        tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.95 });
      } else torque(p, (rpm) => (rpm >= 4000 ? 1.02 : 1));
      louder(p, 0.3, 'sport');
    },
  },
  {
    set: 2,
    id: 'steelexhaust2',
    slot: 'exhaust',
    step: 2,
    requires: ['sportexhaust2'],
    sponsor: { name: 'BRUMM', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Rostfritt avgassystem',
    price: 3000,
    effect: t(
      'Sugmotor: +3,5 % vridmoment över 4 000 rpm. Turbo: +2 % över 3 500 rpm och laddar 10 % snabbare. Högre ljud och högblankt slutrör',
      'Naturally aspirated: +3.5% torque above 4,000 rpm. Turbo: +2% above 3,500 rpm and spools 10% faster. Louder with a polished tailpipe',
    ),
    apply: (p) => {
      if (turbo(p)) {
        torque(p, (rpm) => (rpm >= 3500 ? 1.02 : 1));
        tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.90 });
      } else torque(p, (rpm) => (rpm >= 4000 ? 1.035 : 1));
      louder(p, 0.45, 'steel');
    },
  },
  {
    set: 2,
    id: 'exhaust2',
    slot: 'exhaust',
    step: 3,
    requires: ['steelexhaust2'],
    sponsor: { name: 'DÅNA', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Tävlingsavgassystem',
    price: 5000,
    effect: t(
      'Sugmotor: +5 % vridmoment över 4 000 rpm, −2 % under 2 500. Turbo: +3 % över 3 500 rpm och laddar 15 % snabbare. Rått ljud och grovt slutrör',
      'Naturally aspirated: +5% torque above 4,000 rpm, −2% below 2,500. Turbo: +3% above 3,500 rpm and spools 15% faster. A raw note and a big tailpipe',
    ),
    apply: (p) => {
      if (turbo(p)) {
        torque(p, (rpm) => (rpm >= 3500 ? 1.03 : 1));
        tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.85 });
      } else torque(p, (rpm) => (rpm >= 4000 ? 1.05 : rpm < 2500 ? 0.98 : 1));
      louder(p, 0.6, 'race');
    },
  },
  {
    set: 2,
    id: 'racecat2',
    slot: 'catalyst',
    sponsor: { name: 'Kattvik', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Motor',
    name: 'Racekatalysator',
    price: 3500,
    effect: t('+3 % vridmoment över 3 500 rpm. Lite mer ljud', '+3% torque above 3,500 rpm. A little louder'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3500 ? 1.03 : 1));
      louder(p, 0.2);
    },
  },
  {
    set: 2,
    id: 'headers2',
    slot: 'headers',
    sponsor: { name: 'Rörkröken', fg: '#ffffff', bg: '#e8902a' },
    group: 'Motor',
    name: 'Tävlingsgrenrör',
    price: 6000,
    effect: t('+6 % vridmoment mellan 4 500 och 7 500 rpm. Lite mer ljud', '+6% torque between 4,500 and 7,500 rpm. A little louder'),
    fits: (p) => !turbo(p),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 4500 && rpm <= 7500 ? 1.06 : 1));
      louder(p, 0.2);
    },
  },
  {
    set: 2,
    id: 'downpipe',
    slot: 'downpipe',
    sponsor: { name: 'Nedåt', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Motor',
    name: 'Nedrör',
    price: 5000,
    effect: t('Laddtrycket byggs upp 20 % snabbare och +3 % vridmoment över 3 000 rpm. Lite mer ljud', 'Boost builds 20% faster and +3% torque above 3,000 rpm. A little louder'),
    // The Sora gets its equal-length headers instead.
    fits: (p) => turbo(p) && p.name !== 'Sora 2.0 Turbo',
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3000 ? 1.03 : 1));
      tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.8 });
      louder(p, 0.2);
    },
  },
  {
    set: 2,
    id: 'flywheel',
    slot: 'flywheel',
    sponsor: { name: 'Svänga', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Motor',
    name: 'Lätt svänghjul',
    price: 3500,
    effect: t('Motorn varvar upp och ner 30 % snabbare', 'The engine revs up and down 30% faster'),
    apply: (p) => {
      p.engine = { ...p.engine, inertia: p.engine.inertia * 0.7 };
    },
  },
  {
    set: 2,
    id: 'dogbox',
    slot: 'gearbox',
    sponsor: { name: 'KLOTEK', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Drivlina',
    name: 'Klolåda',
    price: 9000,
    effect: t('−50 % växlingstid', '−50% shift time'),
    // The Kaze's sequential box takes its place; both would stack to a near-instant shift.
    fits: (p) => p.name !== 'Kaze 1.8 R',
    apply: (p) => {
      p.gearbox = { ...p.gearbox, shiftTime: p.gearbox.shiftTime * 0.5 };
    },
  },
  {
    set: 2,
    id: 'platelsd',
    slot: 'reardiff',
    sponsor: { name: 'Lamellab', fg: '#1d5fa8' },
    group: 'Drivlina',
    name: 'Lamellspärr',
    price: 7000,
    effect: t('Hårdare diffspärr: mindre spinn på innerhjulet. Hård eller mjuk väljs i garaget', 'Harder diff lock: less inside wheelspin. Hard or soft is chosen in the garage'),
    // Locks both the front and rear axle on a 4WD car and only makes it understeer more.
    fits: (p) => !awd(p),
    settings: [
      { name: t('Hård', 'Hard'), effect: t('Nästan låst diff: drar rakt ut ur kurvorna men vill gå rakt fram', 'Nearly locked diff: pulls straight out of corners but wants to go straight on') },
      { name: t('Mjuk', 'Soft'), effect: t('Mindre låsning: vrider in lättare, men innerhjulet spinner mer', 'Less lock: turns in more easily, but the inside wheel spins more') },
    ],
    apply: (p, s) => {
      const [lock, preload] = s === 1 ? [0.6, 80] : [0.75, 120];
      p.diff = { lock: Math.max(p.diff.lock, lock), preload: Math.max(p.diff.preload, preload) };
    },
  },
  {
    set: 2,
    id: 'calipers',
    slot: 'calipers',
    sponsor: { name: 'FYROK', fg: '#ffffff', bg: '#e8202a' },
    group: 'Bromsar',
    name: 'Fyrkolvsok',
    price: 5000,
    effect: t('+25 % värmekapacitet och tål 80 °C mer innan bromsarna börjar tappa', '+25% heat capacity and takes 80 °C more before the brakes start to fade'),
    apply: (p) => {
      p.brake = { ...p.brake, capacity: p.brake.capacity * 1.25, fadeTemp: p.brake.fadeTemp + 80 };
    },
  },
  {
    set: 2,
    id: 'hydrohandbrake',
    slot: 'handbrake',
    step: 2,
    sponsor: { name: 'Hydrex', fg: '#ffffff', bg: '#1d5fa8' },
    group: 'Bromsar',
    name: 'Hydraulisk handbroms',
    price: 2500,
    effect: t('+40 % handbroms: låser bakhjulen direkt', '+40% handbrake: locks the rear wheels at once'),
    apply: (p) => {
      p.brake = { ...p.brake, handbrake: p.brake.handbrake * 1.4 };
    },
  },
  {
    set: 2,
    id: 'coilovers',
    slot: 'coilovers',
    sponsor: { name: 'SPIRALEN', fg: '#1b1b1b', bg: '#ffffff' },
    group: 'Fjädring',
    name: 'Justerbara coilovers',
    price: 8000,
    effect: t('10 % styvare fjädrar. Dämpningen ställs i garaget: mjuk för tvättbräda, hård för jämna vägar', '10% stiffer springs. Damping set in the garage: soft for washboard, hard for smooth roads'),
    // A spring's rate is fixed; only the damping is adjustable, as on the real thing.
    settings: [
      { name: t('Medel', 'Medium'), effect: t('+20 % dämpning. För blandat underlag', '+20% damping. For mixed roads') },
      { name: t('Mjuk', 'Soft'), effect: t('+5 % dämpning. Bäst markkontakt av de tre på tvättbräda', '+5% damping. Best contact of the three on washboard') },
      { name: t('Hård', 'Hard'), effect: t('+35 % dämpning. Mindre gung i långa svackor, sämre kontakt på tvättbräda', '+35% damping. Less body motion in long dips, less contact on washboard') },
    ],
    apply: (p, s) => {
      const d = [1.2, 1.05, 1.35][s]!;
      p.susp = { ...p.susp, kFront: p.susp.kFront * 1.1, kRear: p.susp.kRear * 1.1, bump: p.susp.bump * d, rebound: p.susp.rebound * d };
    },
  },
  {
    set: 2,
    id: 'lightweight',
    slot: 'panels',
    sponsor: { name: 'Lättkaross', fg: '#e8202a' },
    group: 'Kaross',
    name: 'Lättviktskaross',
    price: 7000,
    effect: t('−50 kg: tunnare plåt i dörrar och sidor, och plexiglasrutor', '−50 kg: thinner doors and sides, and perspex windows'),
    apply: (p) => lighten(p, 50),
  },
  {
    set: 2,
    id: 'gravelslicks',
    slot: 'tyres',
    sponsor: { name: 'STENGREPP', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Däck',
    name: 'Tävlingsdäck',
    price: 12000,
    effect: t('+6 % grepp', '+6% grip'),
    apply: (p) => {
      p.gripScale *= 1.06;
    },
  },
  {
    set: 2,
    id: 'closeratio',
    slot: 'ratios',
    sponsor: { name: 'VäxelVerket', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Drivlina',
    name: 'Närstegad låda',
    price: 7500,
    effect: t('Tätare växlar: varvet faller mindre i varje växling. Ettan blir längre: den når högre fart men drar svagare', 'Closer gears: the revs drop less at each shift. First is taller: it reaches a higher speed but pulls less'),
    // The top gear stays, the lower ones move closer to it.
    apply: (p) => {
      const top = p.gearbox.ratios.at(-1)!;
      p.gearbox = { ...p.gearbox, ratios: p.gearbox.ratios.map((r) => top * (r / top) ** 0.85) };
    },
  },
  {
    set: 2,
    id: 'launch',
    slot: 'launch',
    sponsor: { name: 'Startlinjen', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Drivlina',
    name: 'Launch control',
    price: 4000,
    effect: t('Anpassar startvarvet till motorn och underlaget, reglerar hjulspinn med kopplingen och bygger laddtryck före start med tangentbord.', 'Tunes keyboard launches to the engine and surface, controls wheelspin with the clutch and builds boost before the start.'),
    apply: (p) => {
      p.engine = { ...p.engine, launchRpm: p.engine.launchRpm + 800, clutchLockRpm: p.engine.clutchLockRpm + 400 };
    },
  },
  // Further steps for the places above, and places the class 1 cars had alone.
  {
    set: 2,
    id: 'sequential2',
    slot: 'gearbox',
    step: 2,
    requires: ['dogbox'],
    sponsor: { name: 'SEKVENS', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Drivlina',
    name: 'Sekventiell låda',
    price: 13000,
    effect: t('−60 % växlingstid mot originalet', '−60% shift time against the original'),
    // The Kaze has its own, bought at once.
    fits: (p) => p.name !== 'Kaze 1.8 R',
    apply: (p) => {
      p.gearbox = { ...p.gearbox, shiftTime: p.gearbox.shiftTime * 0.4 };
    },
  },
  {
    set: 2,
    id: 'final2',
    slot: 'final',
    sponsor: { name: 'Kuggen', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Drivlina',
    name: 'Ställbar slutväxel',
    price: 6000,
    effect: FINAL_EFFECT,
    // The Hoshi keeps its short one.
    fits: (p) => p.name !== 'Hoshi 2.0 4WD',
    settings: FINAL_SETTINGS,
    apply: changeFinal,
  },
  {
    set: 2,
    id: 'pads2',
    slot: 'pads',
    sponsor: { name: 'STOPPA', fg: '#ffffff', bg: '#e8202a' },
    group: 'Bromsar',
    name: 'Racebelägg',
    price: 2500,
    effect: t('Tål 120 °C mer innan bromsarna börjar tappa', 'Takes 120 °C more before the brakes start to fade'),
    apply: (p) => {
      p.brake = { ...p.brake, fadeTemp: p.brake.fadeTemp + 120 };
    },
  },
  {
    set: 2,
    id: 'brakeducts',
    slot: 'brakecooling',
    sponsor: { name: 'Hålsta Broms', fg: '#1b1b1b', bg: '#ffffff' },
    group: 'Bromsar',
    name: 'Bromskylning',
    price: 3500,
    effect: t('Luftslangar till skivorna, +40 % kylning: bromsarna svalnar fortare mellan kurvorna', 'Air hoses to the discs, +40% cooling: the brakes cool faster between corners'),
    apply: (p) => {
      p.brake = { ...p.brake, cooling: p.brake.cooling * 1.4 };
    },
  },
  {
    set: 2,
    id: 'bigdiscs2',
    slot: 'discs',
    sponsor: { name: 'Skivgården', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Bromsar',
    name: 'Större bromsskivor',
    price: 6000,
    effect: t('+40 % värmekapacitet: tål fler hårda inbromsningar i rad', '+40% heat capacity: takes more hard stops in a row'),
    apply: (p) => {
      p.brake = { ...p.brake, capacity: p.brake.capacity * 1.4 };
    },
  },
  // Class 2 by engine and drivetrain.
  {
    set: 2,
    id: 'throttles',
    slot: 'induction',
    sponsor: { name: 'Spjällgruppen', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Motor',
    name: 'Separata gasspjäll',
    price: 6500,
    effect: t('+7 % vridmoment över 5 000 rpm', '+7% torque above 5,000 rpm'),
    // The Bayern's original has them from the factory.
    fits: (p) => !turbo(p) && p.name !== 'Bayern 3 Sport',
    apply: (p) => torque(p, (rpm) => (rpm >= 5000 ? 1.07 : 1.01)),
  },
  {
    set: 2,
    id: 'intercooler',
    slot: 'intercooler',
    sponsor: { name: 'Kylarn', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Större laddluftkylare',
    price: 5000,
    effect: t('+6 % vridmoment mellan 3 000 och 6 000 rpm', '+6% torque between 3,000 and 6,000 rpm'),
    fits: turbo,
    apply: (p) => torque(p, (rpm) => (rpm >= 3000 && rpm <= 6000 ? 1.06 : 1.02)),
  },
  {
    set: 2,
    id: 'boost',
    slot: 'boost',
    sponsor: { name: 'TRYCKET', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Motor',
    name: 'Högre laddtryck',
    price: 8000,
    effect: t('+10 % vridmoment över 3 500 rpm', '+10% torque above 3,500 rpm'),
    fits: turbo,
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3500 ? 1.1 : 1));
      tuneTurbo(p, { bar: p.engine.turbo!.bar * 1.2 });
    },
  },
  {
    set: 2,
    id: 'antilag',
    slot: 'antilag',
    sponsor: { name: 'Smällen', fg: '#ffffff', bg: '#e8202a' },
    group: 'Motor',
    name: 'Antilag',
    price: 12000,
    effect: t('Håller laddtrycket när du lyfter av gasen och när du växlar, och +15 % vridmoment under 3 500 rpm', 'Holds the boost when you lift off and when you shift, and +15% torque below 3,500 rpm'),
    fits: turbo,
    apply: (p) => {
      tuneTurbo(p, { antilag: 0.8 });
      torque(p, (rpm) => (rpm < 3500 ? 1.15 : 1));
    },
  },
  {
    set: 2,
    id: 'bov',
    slot: 'bov',
    sponsor: { name: 'Pysventilen', fg: '#1b1b1b', bg: '#7fd0e8' },
    group: 'Motor',
    name: 'Blow-off-ventil',
    price: 1000,
    effect: t('Bara ljud: släpper ut laddtrycket med ett pys när du växlar eller lyfter av. Hörs inte med antilag, som håller kvar trycket', "Sound only: vents the boost with a hiss when you shift or lift off. Can't be heard with anti-lag, which holds the boost"),
    fits: turbo,
    apply: (p) => tuneTurbo(p, { vents: true }),
  },
  {
    set: 2,
    id: 'centerdiff',
    slot: 'centerdiff',
    sponsor: { name: 'Mittpunkt', fg: '#1b1b1b', bg: '#e8902a' },
    group: 'Drivlina',
    name: 'Justerbar mittdiff',
    price: 8000,
    effect: t('Ställbar i garaget: bakvriden som vrider in på gas, eller stabil som drar rakt', 'Set in the garage: rear-biased to turn in on the throttle, or stable to pull straight'),
    fits: awd,
    settings: [
      { name: t('Bakvriden', 'Rear-biased'), effect: t('Mer moment bak och hårdare låsning: vrider in på gas', 'More torque to the rear and more lock: turns in on the throttle') },
      { name: t('Stabil', 'Stable'), effect: t('Mer moment fram och nästan låst: drar rakt och lugnt ut ur kurvorna, men understyr', 'More torque to the front and nearly locked: pulls straight and calmly out of corners, but understeers') },
      { name: t('Fabrik', 'Factory'), effect: t('Bilens egen momentfördelning och låsning', "The car's own torque split and lock") },
    ],
    apply: (p, s) => {
      const c = p.centerDiff!;
      if (s === 2) return;
      if (s === 1) {
        p.frontShare = Math.min(0.6, p.frontShare + 0.08);
        p.centerDiff = { lock: Math.min(0.95, c.lock + 0.25), preload: c.preload + 50 };
      } else {
        p.frontShare = Math.max(0.3, p.frontShare - 0.08);
        p.centerDiff = { lock: Math.min(0.9, c.lock + 0.15), preload: c.preload + 30 };
      }
    },
  },
  {
    set: 2,
    id: 'biasvalve',
    slot: 'brakebias',
    sponsor: { name: 'Balansen', fg: '#ffffff', bg: '#e8902a' },
    group: 'Bromsar',
    name: 'Bromsbalansventil',
    price: 3000,
    effect: t('Ställbar i garaget: mer broms bak eller fram', 'Set in the garage: more braking at the rear or the front'),
    fits: rwd,
    settings: [
      { name: t('Bak', 'Rear'), effect: t('Mer broms bak: vrider in när du bromsar i kurvan', 'More rear braking: turns in when you brake in the corner') },
      { name: t('Fram', 'Front'), effect: t('Mer broms fram: stabil under hård inbromsning, men svårare att vrida in', 'More front braking: stable under hard braking, but harder to turn in') },
    ],
    apply: (p, s) => {
      p.brake = { ...p.brake, bias: p.brake.bias + (s === 1 ? 0.05 : -0.05) };
    },
  },
  {
    set: 2,
    id: 'arb2',
    slot: 'arb',
    sponsor: { name: 'Stagab', fg: '#ffffff', bg: '#1d3f7a' },
    group: 'Fjädring',
    name: 'Ställbara krängningshämmare',
    price: 3000,
    effect: t('Ställs i garaget: styvare fram ger understyrning, styvare bak överstyrning', 'Set in the garage: stiffer front gives understeer, stiffer rear oversteer'),
    settings: [
      { name: t('Båda', 'Both'), effect: t('+25 % krängningsstyvhet fram och bak', '+25% roll stiffness front and rear') },
      { name: t('Fram', 'Front'), effect: t('+40 % fram: stabil och förutsägbar, men understyr', '+40% front: stable and predictable, but understeers') },
      { name: t('Bak', 'Rear'), effect: t('+40 % bak: vrider in villigt, men bakvagnen släpper lättare', '+40% rear: turns in willingly, but the rear lets go more easily') },
    ],
    apply: (p, s) => {
      const [f, r] = ([[1.25, 1.25], [1.4, 1], [1, 1.4]] as const)[s]!;
      p.susp = { ...p.susp, arbFront: p.susp.arbFront * f, arbRear: p.susp.arbRear * r };
    },
  },
  // Parts for a single car.
  {
    set: 2,
    id: 'racecams',
    slot: 'cams',
    sponsor: { name: 'Nockgruppen', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Tävlingskammar',
    price: 9000,
    effect: t('Varvtaket höjs till 8 500 och effekten kommer högre upp: svagare under 6 500 rpm, starkare över', 'Raises the rev limit to 8,500 and moves the power up: weaker below 6,500 rpm, stronger above'),
    fits: only('Bayern 3 Sport'),
    // Stretches the curve up the revs and takes some of the middle out. With every engine part the car then makes about
    // what its original's Group A engine does: 270 Nm at 7,000 rpm and 300 hp at 8,000, limiter at 8,500.
    apply: (p) => {
      p.engine = { ...p.engine, limiterRpm: 8500, curveRpm: p.engine.curveRpm.map((rpm) => rpm * 1.17) };
      torque(p, (rpm) => (rpm < 6000 ? 0.9 : rpm < 7000 ? 0.92 : rpm < 7500 ? 0.97 : 1.02));
      p.gearbox = { ...p.gearbox, upshiftRpm: 8200, downshiftRpm: 4600 };
      p.gauges = { ...p.gauges, rpmMax: 9000, rpmRed: 8500 };
    },
  },
  {
    set: 2,
    id: 'lightturbo',
    slot: 'turbo',
    sponsor: { name: 'Snurran', fg: '#ffffff', bg: '#6a2fa0' },
    group: 'Motor',
    name: 'Lätt turbohjul',
    price: 6000,
    effect: t('Laddtrycket byggs upp 25 % snabbare', 'Boost builds 25% faster'),
    fits: only('Henry Mesa 2.0 Turbo 4x4'),
    apply: (p) => tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.75 }),
  },
  {
    set: 2,
    id: 'headers',
    slot: 'headers',
    sponsor: { name: 'Boxerverket', fg: '#ffffff', bg: '#1d5fa8' },
    group: 'Motor',
    name: 'Lika långa grenrör',
    price: 7000,
    effect: t('+6 % vridmoment mellan 3 000 och 5 000 rpm, och laddtrycket byggs upp 20 % snabbare', '+6% torque between 3,000 and 5,000 rpm, and boost builds 20% faster'),
    fits: only('Sora 2.0 Turbo'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3000 && rpm <= 5000 ? 1.06 : 1));
      tuneTurbo(p, { spool: p.engine.turbo!.spool * 0.8 });
      louder(p, 0.2);
    },
  },
  {
    set: 2,
    id: 'shortfinal',
    slot: 'final',
    sponsor: { name: 'Kuggen', fg: '#1b1b1b', bg: '#f2d22e' },
    group: 'Drivlina',
    name: 'Kort slutväxelpaket',
    price: 4500,
    effect: t('8 % kortare slutväxel: drar starkare men når toppfarten tidigare', '8% shorter final drive: pulls harder but reaches top speed sooner'),
    fits: only('Hoshi 2.0 4WD'),
    apply: (p) => {
      p.gearbox = { ...p.gearbox, final: p.gearbox.final * 1.08 };
    },
  },
  {
    set: 2,
    id: 'sequential',
    slot: 'gearbox',
    sponsor: { name: 'SEKVENS', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Drivlina',
    name: 'Sekventiell låda',
    price: 10000,
    effect: t('−60 % växlingstid', '−60% shift time'),
    fits: only('Kaze 1.8 R'),
    apply: (p) => {
      p.gearbox = { ...p.gearbox, shiftTime: p.gearbox.shiftTime * 0.4 };
    },
  },
  {
    set: 2,
    id: 'valvesprings',
    slot: 'valvesprings',
    sponsor: { name: 'Fjäderhuset', fg: '#e8202a', bg: '#ffffff' },
    group: 'Motor',
    name: 'Hårdare ventilfjädrar',
    price: 6000,
    effect: t('Varvtaket höjs 400 rpm: drar längre på den vilda kammen', 'Raises the rev limit by 400 rpm: pulls longer on the wild cam'),
    fits: only('Kaze 1.8 R'),
    // Shifting later also lands the next gear on the wild cam more often; the curve already runs to 9,100 rpm.
    apply: (p) => {
      p.engine = { ...p.engine, limiterRpm: p.engine.limiterRpm + 400 };
      p.gearbox = { ...p.gearbox, upshiftRpm: p.gearbox.upshiftRpm + 400 };
      p.gauges = { ...p.gauges, rpmRed: p.gauges.rpmRed + 400 };
    },
  },
  {
    set: 2,
    id: 'camchange',
    slot: 'camchange',
    sponsor: { name: 'Nockgruppen', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Ställbar kamväxling',
    price: 4500,
    effect: t('Varvet där den vilda kammen tar över ställs i garaget', 'The revs where the wild cam takes over are set in the garage'),
    fits: only('Kaze 1.8 R'),
    settings: [
      { name: t('Tidig', 'Early'), effect: t('Redan vid 4 800 rpm: starkare i mellanregistret, med ett hack i draget strax innan', 'As early as 4,800 rpm: stronger in the middle, with a dip in the pull just before') },
      { name: t('Sen', 'Late'), effect: t('Först vid 5 800 rpm: jämnare och lättare att dosera på halt, men svagare i mellanregistret', 'Not until 5,800 rpm: smoother and easier to meter out on slippery roads, but weaker in the middle') },
    ],
    // Moves the step in the curve, 5,000 to 5,400 rpm, and when late its peak at 5,600 too. The wild cam fills the engine
    // less well at low revs, so early it starts a little lower.
    // shortcut: the sound still changes at 5,400 rpm (ENGINE_SOUND in audio.ts); give it the setting if the difference is heard.
    apply: (p, s) => {
      const { curveRpm, curveNm } = p.engine;
      const [by, to, fill] = ([[-600, 5400, 0.97], [400, 5600, 1]] as const)[s]!;
      const moved = (rpm: number) => rpm >= 5000 && rpm <= to;
      p.engine = { ...p.engine, curveRpm: curveRpm.map((rpm) => (moved(rpm) ? rpm + by : rpm)), curveNm: curveNm.map((nm, i) => (moved(curveRpm[i]!) ? nm * fill : nm)) };
    },
  },
  {
    set: 2,
    id: 'highcomp2',
    slot: 'bottomend',
    sponsor: { name: 'Kolvex', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Högkompressionskolvar',
    price: 9000,
    effect: t('+5 % vridmoment i hela registret', '+5% torque at every rev'),
    fits: only('Kaze 1.8 R'),
    apply: (p) => torque(p, () => 1.05),
  },
  {
    set: 2,
    id: 'tunedintake',
    slot: 'induction',
    sponsor: { name: 'INSUGEN', fg: '#e8202a', bg: '#ffffff' },
    group: 'Motor',
    name: 'Avstämda insugsrör',
    price: 7000,
    effect: t('Korta trattar på bilens egna spjäll: +6 % vridmoment över 6 000 rpm, −2 % under 4 000', 'Short trumpets on its own throttles: +6% torque above 6,000 rpm, −2% below 4,000'),
    fits: only('Bayern 3 Sport'),
    apply: (p) => torque(p, (rpm) => (rpm >= 6000 ? 1.06 : rpm < 4000 ? 0.98 : 1)),
  },
  {
    set: 2,
    id: 'highrevheaders',
    slot: 'headers',
    step: 2,
    requires: ['headers2'],
    sponsor: { name: 'Rörkröken', fg: '#ffffff', bg: '#e8902a' },
    group: 'Motor',
    name: 'Grenrör för höga varv',
    price: 5000,
    effect: t('+10 % vridmoment över 6 500 rpm och +5 % mellan 4 500 och 6 500, men −3 % under 4 000', '+10% torque above 6,500 rpm and +5% between 4,500 and 6,500, but −3% below 4,000'),
    fits: only('Bayern 3 Sport'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 6500 ? 1.1 : rpm >= 4500 ? 1.05 : rpm < 4000 ? 0.97 : 1));
      louder(p, 0.2);
    },
  },
  // The four-wheel-drive road cars' own parts.
  {
    set: 2,
    id: 'coolpack',
    slot: 'intercooler',
    step: 2,
    requires: ['intercooler'],
    sponsor: { name: 'Kylarn', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Stort kylpaket',
    price: 5000,
    effect: t('+9 % vridmoment över 3 000 rpm, även högst upp där den mindre kylaren tar slut. +8 kg', '+9% torque above 3,000 rpm, right to the top where the smaller cooler runs out. +8 kg'),
    fits: only('Henry Mesa 2.0 Turbo 4x4'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 3000 ? 1.09 : 1.02));
      lighten(p, -8);
    },
  },
  {
    set: 2,
    id: 'quickrack2',
    slot: 'steering',
    sponsor: { name: 'Styrbolaget', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Fjädring',
    name: 'Snabbare styrväxel',
    price: 4000,
    effect: t('Hjulen vrids 20 % snabbare och lite längre', 'The wheels turn 20% faster and a little further'),
    fits: only('Henry Mesa 2.0 Turbo 4x4'),
    apply: (p) => {
      p.steer = { ...p.steer, rate: p.steer.rate * 1.2, centerRate: p.steer.centerRate * 1.2, maxAngle: p.steer.maxAngle + 0.03 };
    },
  },
  {
    set: 2,
    id: 'smallturbo',
    slot: 'turbo',
    sponsor: { name: 'Snurran', fg: '#ffffff', bg: '#6a2fa0' },
    group: 'Motor',
    name: 'Liten snabb turbo',
    price: 8000,
    effect: t(
      'Fullt tryck redan vid 2 900 rpm, som byggs upp 30 % snabbare, och +10 % vridmoment under 4 500 rpm. Kvävs högst upp: −7 % över 5 500',
      'Full boost as early as 2,900 rpm, building 30% faster, and +10% torque below 4,500 rpm. Chokes at the top: −7% above 5,500',
    ),
    fits: only('Hoshi 2.0 4WD'),
    apply: (p) => {
      torque(p, (rpm) => (rpm > 5500 ? 0.93 : rpm < 4500 ? 1.1 : 1));
      tuneTurbo(p, { boostRpm: 2900, spool: p.engine.turbo!.spool * 0.7 });
    },
  },
  {
    set: 2,
    id: 'bootbattery',
    slot: 'battery',
    sponsor: { name: 'Balansen', fg: '#ffffff', bg: '#e8902a' },
    group: 'Kaross',
    name: 'Lätt batteri i bagaget',
    price: 3500,
    effect: t('Ett lätt tävlingsbatteri lågt i bagaget i stället för i nosen: −12 kg, och tyngdpunkten sjunker 1 cm och flyttas 1,5 cm bakåt', 'A light competition battery low in the boot instead of in the nose: −12 kg, and the centre of gravity drops 1 cm and moves 1.5 cm back'),
    fits: only('Hoshi 2.0 4WD'),
    // No further back: the wheels are drawn that much further forward in their arches (cgBack).
    apply: (p) => {
      lighten(p, 12);
      lowerCg(p, 0.01);
      cgBack(p, 0.015);
    },
  },
  {
    set: 2,
    id: 'scoopduct',
    slot: 'scoopduct',
    sponsor: { name: 'Kylarn', fg: '#1d5fa8', bg: '#ffffff' },
    group: 'Motor',
    name: 'Större kanal till laddluftkylaren',
    price: 4000,
    effect: t('Mer luft från huvens intag: +5 % vridmoment över 4 500 rpm, men 2 % mer luftmotstånd', "More air from the bonnet's scoop: +5% torque above 4,500 rpm, but 2% more drag"),
    fits: only('Sora 2.0 Turbo'),
    apply: (p) => {
      torque(p, (rpm) => (rpm >= 4500 ? 1.05 : 1));
      p.aero = { ...p.aero, cdA: p.aero.cdA * 1.02 };
    },
  },
  {
    set: 2,
    id: 'roughsuspension',
    slot: 'coilovers',
    sponsor: { name: 'DÄMPA', fg: '#1d3f7a', bg: '#f2c21b' },
    group: 'Fjädring',
    name: 'Fjädring för grova vägar',
    price: 9000,
    effect: t(
      '15 % mjukare fjädrar, 10 % mindre kompressionsdämpning och 20 % mindre returdämpning. Bättre markkontakt på tvättbräda, mer gung och krängning. Ersätter coilovers',
      '15% softer springs, 10% less compression damping and 20% less rebound damping. Better contact on washboard, more bounce and body roll. Replaces coilovers',
    ),
    fits: only('Sora 2.0 Turbo'),
    apply: (p) => {
      const s = p.susp;
      p.susp = { ...s, kFront: s.kFront * 0.85, kRear: s.kRear * 0.85, bump: s.bump * 0.9, rebound: s.rebound * 0.8 };
    },
  },
  {
    set: 2,
    id: 'reardiff2',
    slot: 'reardiff',
    sponsor: { name: 'Lamellab', fg: '#1d5fa8' },
    group: 'Drivlina',
    name: 'Ställbar bakdiff',
    price: 14000,
    effect: t('Mekanisk spärr på bakaxeln som ställs i garaget: hård trycker runt bilen på gasen, mjuk håller bakvagnen lugn', 'A mechanical lock on the rear axle, set in the garage: hard pushes the car round on the throttle, soft keeps the tail calm'),
    fits: only('Arashi III 2.0 Turbo'),
    settings: [
      { name: t('Hård', 'Hard'), effect: t('Nästan låst: bakhjulen driver lika, så bilen understyr lite mindre på gas', 'Nearly locked: the rear wheels drive alike, so the car understeers a little less on the throttle') },
      { name: t('Mjuk', 'Soft'), effect: t('Nästan öppen: bakvagnen glider mindre, men bilen går vidare på gas', 'Nearly open: the tail slides less, but the car runs wider on the throttle') },
    ],
    apply: (p, s) => {
      p.rearDiff = s === 1 ? { lock: 0.15, preload: 20 } : { lock: 0.9, preload: 250 };
    },
  },
  {
    set: 2,
    id: 'wingangle',
    slot: 'wing',
    sponsor: { name: 'Medvind', fg: '#ffffff', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Ställbar vinge',
    price: 5000,
    effect: t('Bilens egen vinge får ställbara fästen: brant ger tryck bak i fart, flack ger toppfart', "The car's own wing on adjustable mounts: steep presses the rear down at speed, flat gives top speed"),
    fits: only('Arashi III 2.0 Turbo'),
    // shortcut: estimated from the wing on the car's model like aero.rearClA itself, and the wing is not seen to turn.
    settings: [
      { name: t('Brant', 'Steep'), effect: t('60 % mer tryck bak: lugnare i snabba kurvor, men lägre toppfart', '60% more press at the rear: calmer in fast corners, but a lower top speed') },
      { name: t('Flack', 'Flat'), effect: t('50 % mindre tryck bak och mindre luftmotstånd: högre toppfart, men lättare bak', '50% less press at the rear and less drag: a higher top speed, but a lighter tail') },
    ],
    apply: (p, s) => {
      const [press, drag] = ([[1.6, 0.03], [0.5, -0.03]] as const)[s]!;
      p.aero = { ...p.aero, rearClA: p.aero.rearClA! * press, cdA: p.aero.cdA + drag };
    },
  },
  // Brenner: the five-cylinder and the coupé body from the Group B era.
  {
    set: 2,
    id: 'lightbar2',
    slot: 'lightbar',
    sponsor: { name: 'Nattljus', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Extraljus',
    price: LIGHT_BAR_PRICE[2],
    effect: t('Välj tak eller front inför varje etapp. En tappad ramp måste ersättas i service.', 'Choose roof or front before each stage. Lost lights must be replaced at service.'),
    apply: (p) => {
      p.lightBar = true;
    },
  },
  // The same protection as class 1's, at class 2's prices.
  {
    set: 2,
    id: 'sumpguard2',
    slot: 'sumpguard',
    sponsor: { name: 'Plåtslagarn', fg: '#f2d22e', bg: '#1b1b1b' },
    group: 'Kaross',
    name: 'Hasplåt',
    price: 10000,
    effect: t('Halverar skadorna från hopp och markkänningar, på kaross, hjul och motor. +10 kg', 'Halves the damage from jumps and ground hits, to body, wheels and engine. +10 kg'),
    apply: (p) => {
      lighten(p, -10);
      p.protection = { ...p.protection, ground: 0.5 };
    },
  },
  {
    set: 2,
    id: 'strongrims2',
    slot: 'strongrims',
    sponsor: { name: 'Stålhjulet', fg: '#ffffff', bg: '#2f7d4f' },
    group: 'Däck',
    name: 'Förstärkta fälgar',
    price: 7000,
    effect: t('Hjulen tar hälften så mycket skada i smällar', 'The wheels take half as much damage in impacts'),
    apply: (p) => {
      p.protection = { ...p.protection, wheels: 0.5 };
    },
  },
];

/** The old levelled upgrades, and what each level cost. Bought levels are refunded. */
const OLD_UPGRADES: Record<string, number[]> = {
  engine: [2000, 4500, 8000],
  brakes: [1000, 2500, 4000],
  suspension: [1500, 3000, 5000],
  tyres: [1500, 3500, 6000],
  // The stable centre diff was briefly its own part; it is now a setting of the adjustable one.
  stablecentre: [8000],
  // The rear anti-roll bars overlapped the adjustable bars' rear setting.
  reararb: [1500],
  reararb2: [3000],
  // The Bayern's original has a wet sump even in Group A trim; racing camshafts took its place.
  drysump: [6000],
  // Parts for the Volpe and the Brenner alone, from before the rally-built cars were sold as they are.
  lightrear: [6000],
  head20v: [14000],
  bigturbo: [18000],
  kevlar: [16000],
};

/**
 * Cars that changed name, or left the game for one that took their place: old name → new. Careers and championships
 * saved before are moved over on load.
 */
const RENAMED_CARS: Record<string, string> = {
  'Ljung 2000 16V': 'Kaze 1.8 R',
  'Henry 1800 RS': 'Bayern 3 Sport',
  'Strand 2.0 GT': 'Bayern 3 Sport',
  'Strand 1800': 'Bayern 3 Sport',
  'Henry 1800': 'Bayern 3 Sport',
  'Kvarn Turbo 4x4': 'Henry Mesa 2.0 Turbo 4x4',
  'Strand 2.0 Turbo 4x4': 'Henry Mesa 2.0 Turbo 4x4',
  'Henry 2.0 Turbo 4x4': 'Henry Mesa 2.0 Turbo 4x4',
  'Henry 2.0 4x4 Grp A': 'Henry Mesa 2.0 4x4 Rally',
  'Henry 2.0 4x4 Rally': 'Henry Mesa 2.0 4x4 Rally',
  'Hoshi 2.0 4WD Grp A': 'Hoshi 2.0 4WD Rally',
  'Volpe 2.0 Turbo 16V': 'Volpe 2.0 Turbo 16V Rally',
  'Brenner 5T Coupé': 'Brenner 5T Coupé Rally',
  'Corbeau 1.6 GT': 'Corbeau 5 1.6 GTi',
};
export const currentCarName = (car: string) => RENAMED_CARS[car] ?? car;

/** What a works livery cost while they were sold, before the class's factor (TIER_PRIZE). */
const OLD_LIVERY_PRICE = 40000;

const partById = (id: string) => UPGRADES.find((u) => u.id === id);
const fitsCar = (u: Upgrade, car: string) => {
  const p = PARAMS.get(car);
  return !p || fits(u, p);
};

/** Whether two parts can't be on a car together: the same place, or one rules the other out. */
export const clash = (a: Upgrade, b: Upgrade) => a.slot === b.slot || !!a.excludes?.includes(b.id) || !!b.excludes?.includes(a.id);

/** What can be on the car together, in the catalogue's order: of several for one place the highest step, and not what another of them excludes. */
function together(parts: Upgrade[]): Upgrade[] {
  const at = new Map<string, Upgrade>();
  const step = (u?: Upgrade) => (u ? (u.step ?? 1) : 0);
  for (const u of parts) if (step(u) > step(at.get(u.slot))) at.set(u.slot, u);
  const placed = parts.filter((u) => at.get(u.slot) === u);
  return placed.filter((u) => !placed.some((v) => v.excludes?.includes(u.id)));
}

/** A car with the parts `ids` bought, and fitted as far as they go together. */
export function carWith(car: string, ids: string[]): OwnedCar {
  const parts = UPGRADES.filter((u) => ids.includes(u.id));
  return { owned: parts.map((u) => u.id), fitted: Object.fromEntries(together(parts.filter((u) => fitsCar(u, car))).map((u) => [u.slot, u.id])) };
}

/** A car from format 4 (OldCareerState), and what is paid back for what is no longer sold. */
function fromOldCar(car: string, { upgrades, livery, ...rest }: OldCareerState['garage'][string]): { owned: OwnedCar; refund: number } {
  // Bought, whether on the car or painted over.
  let refund = livery === undefined ? 0 : OLD_LIVERY_PRICE * TIER_PRIZE[tierOf(car)];
  for (const [id, steps] of Object.entries(OLD_UPGRADES)) refund += steps.slice(0, upgrades[id] ?? 0).reduce((a, b) => a + b, 0);
  const parts = UPGRADES.filter((u) => upgrades[u.id]);
  // A works car's own parts are only here for their settings: they were never bought.
  const bought = parts.filter((u) => !(isWorks(car) && u.id in BUILT_IN));
  const settings = Object.fromEntries(parts.filter((u) => u.settings).map((u) => [u.id, settingOf(u, upgrades[u.id]!)]));
  const paint = !isWorks(car) && PAINTS.find((p) => p.color === rest.paint);
  return {
    owned: { ...rest, ...carWith(car, bought.map((u) => u.id)), ...(Object.keys(settings).length && { settings }), ...(paint && { cosmetics: [paintId(paint.color)] }) },
    refund,
  };
}

/** Two cars that have become one, and what is paid back for parts bought for both: what was bought for either and the distance of both are kept, and otherwise the later one counts. */
function merged(car: string, a: OwnedCar, b: OwnedCar): { owned: OwnedCar; refund: number } {
  const cosmetics = [...new Set([...(a.cosmetics ?? []), ...(b.cosmetics ?? [])])];
  const metres = (a.metres ?? 0) + (b.metres ?? 0);
  return {
    owned: { ...b, ...(metres && { metres }), ...carWith(car, [...a.owned, ...b.owned]), settings: { ...a.settings, ...b.settings }, ...(cosmetics.length && { cosmetics }) },
    refund: a.owned.reduce((sum, id) => sum + (b.owned.includes(id) ? (partById(id)?.price ?? 0) : 0), 0),
  };
}

/** The car without the part, also in its saved builds. */
function without(car: OwnedCar, id: string): OwnedCar {
  const off = <B extends Build>({ settings: { [id]: _, ...settings } = {}, ...b }: B) => ({
    ...b,
    fitted: Object.fromEntries(Object.entries(b.fitted).filter(([, x]) => x !== id)),
    ...(Object.keys(settings).length && { settings }),
  });
  return { ...off(car), owned: car.owned.filter((x) => x !== id), ...(car.builds && { builds: car.builds.map(off) }), ...(car.previous && { previous: off(car.previous) }) };
}

/** The Ljung's original before its paints were the factory's. */
const OLD_LJUNG_YELLOW = 0xd9b22e;
/**
 * A road car from before the factory's paints (OwnedCar.factoryPaints), which had driven `m` metres: it keeps the colour it
 * wears, also a Ljung in its old original yellow, and the level paints it had earned. Done once per car.
 */
function keepPaints(car: string, owned: OwnedCar, m: number): OwnedCar {
  const paint = owned.paint ?? (car === 'Ljung 1600 S' ? OLD_LJUNG_YELLOW : undefined);
  const level = carLevel({ ...NO_STATS, m });
  const kept = [...(paint === undefined ? [] : [paint]), ...(car === 'Ljung 1600 S' ? [OLD_LJUNG_YELLOW] : []), ...OLD_LEVEL_PAINTS.filter((p) => p.level <= level).map((p) => p.color)];
  const cosmetics = [...new Set([...(owned.cosmetics ?? []), ...kept.map(paintId)])];
  return { ...owned, ...(paint !== undefined && { paint }), ...(cosmetics.length && { cosmetics }), factoryPaints: true };
}

/** Said once (menus.ts): the two handbrakes no longer add up, to 1.2 × 1.4 = 1.68 times the force. */
export const HANDBRAKE_NOTICE = 'handbrake';

/**
 * Brings a career to the current format and catalogue: takes over one from format 4, moves renamed cars to their new
 * names, and pays back old levelled upgrades, parts that no longer fit the car or were bought for two cars now one,
 * the liveries that were once sold and paint on a works car. Pure, and a career it has been through comes back as it
 * is, so it can run on every load and nothing is paid back twice.
 */
export function migrateCareer(career: CareerState | OldCareerState): CareerState {
  // Drop the retired dealer bookmark on the next save.
  if ('dreamCar' in career) {
    const { dreamCar: _, ...rest } = career;
    return migrateCareer(rest);
  }
  const old = !('version' in career);
  // Legacy saves without a first car must still be able to start.
  let refund = Object.keys(career.garage).length ? 0 : Math.max(0, START_MONEY - career.money);
  const renamed = Object.keys(career.garage).some((car) => car in RENAMED_CARS) || !!career.history?.some((e) => (e.car ?? '') in RENAMED_CARS || (e.kind === 'car' && e.name in RENAMED_CARS));
  const garage: CareerState['garage'] = {};
  for (const [name, saved] of Object.entries(career.garage)) {
    const car = currentCarName(name);
    let owned: OwnedCar;
    if ('upgrades' in saved) {
      const from = fromOldCar(car, saved);
      owned = from.owned;
      refund += from.refund;
    } else owned = saved;
    for (const id of owned.owned) {
      const part = partById(id);
      if (!part || fitsCar(part, car)) continue;
      refund += part.price;
      owned = without(owned, id);
    }
    if (isWorks(car) && owned.paint !== undefined) {
      const { paint, ...rest } = owned;
      const sold = PAINTS.find((x) => x.color === paint);
      if (sold) refund += paintPrice(car, sold);
      owned = rest;
    }
    if (garage[car]) {
      const both = merged(car, garage[car], owned);
      owned = both.owned;
      refund += both.refund;
    }
    garage[car] = owned;
  }
  const older = Object.keys(garage).filter((car) => !isWorks(car) && !garage[car]!.factoryPaints);
  for (const car of older) garage[car] = keepPaints(car, garage[car]!, Object.entries(career.cars ?? {}).reduce((m, [name, s]) => m + (currentCarName(name) === car ? s.m : 0), 0));
  const renamedBooks = Object.keys(career.logbooks ?? {}).some(car => car in RENAMED_CARS);
  const renamedStats = Object.keys(career.cars ?? {}).some((car) => car in RENAMED_CARS);
  if (!old && !refund && !renamed && !renamedStats && !renamedBooks && !older.length) return career;
  const history = career.history?.map((e) => ({
    ...e,
    ...(e.car && { car: currentCarName(e.car) }),
    ...(e.kind === 'car' && { name: currentCarName(e.name) }),
  }));
  // A car's stats follow it to its new name, added to any it has there.
  let cars = career.cars;
  if (renamedStats) {
    cars = {};
    for (const [old, s] of Object.entries(career.cars!)) {
      const car = currentCarName(old);
      const sum = { ...(cars[car] ?? NO_STATS) };
      for (const k of Object.keys(NO_STATS) as (keyof typeof s)[]) sum[k] += s[k];
      cars[car] = sum;
    }
  }
  let logbooks = career.logbooks;
  if (renamedBooks) {
    logbooks = { ...career.logbooks };
    for (const [name, book] of Object.entries(logbooks)) {
      const car = currentCarName(name);
      if (car === name) continue;
      logbooks[car] ??= book;
      delete logbooks[name];
    }
  }
  const stacked = old && Object.values(garage).some(({ owned }) => owned.includes('handbrake1') && owned.includes('hydrohandbrake1'));
  return { ...career, version: CAREER_VERSION, money: career.money + refund, garage, ...(logbooks && { logbooks }), ...(history && { history }), ...(cars && { cars }), ...(stacked && { notices: [HANDBRAKE_NOTICE] }) };
}

export function newCareer(): CareerState {
  return { version: CAREER_VERSION, money: START_MONEY, garage: {} };
}

/**
 * A build as applyUpgrades takes it: the fitted parts → the index of their setting + 1, so 1 for a part without
 * settings. Never saved: worked out from the factory car and OwnedCar each time.
 */
export type Levels = Record<string, number>;

/** The build's parts, with a works car's own. A part that doesn't fit the car or its place, e.g. from a newer game, is left out. */
export function levelsOf(car: string, { fitted, settings }: Build): Levels {
  const on = isWorks(car) ? Object.keys(BUILT_IN).map((id) => partById(id)!) : together(Object.values(fitted).flatMap((id) => partById(id) ?? []).filter((u) => fitted[u.slot] === u.id && fitsCar(u, car)));
  return Object.fromEntries(on.map((u) => [u.id, settingOf(u, settings?.[u.id] === undefined ? (isWorks(car) ? BUILT_IN[u.id]! : 1) : settings[u.id]! + 1) + 1]));
}

/** The parts on the car now, for applyUpgrades. */
export const fittedLevels = (career: CareerState, car: string): Levels => (career.garage[car] ? levelsOf(car, career.garage[car]) : {});

/** The fitted part's level (Levels), or 0 if it is not on the car. */
export const levelOf = (career: CareerState, car: string, upgrade: string) => fittedLevels(career, car)[upgrade] ?? 0;

/** Whether the part is bought for the car, on it or not, or came with a works car. */
export const ownsPart = (career: CareerState, car: string, upgrade: string) => {
  const owned = career.garage[car];
  return !!owned && (isWorks(car) ? upgrade in BUILT_IN : owned.owned.includes(upgrade));
};

/** The parts that fit the car. */
export const upgradesFor = (car: string) => {
  const p = PARAMS.get(car);
  return UPGRADES.filter((u) => (u.set === 'both' || u.set === partSet(car)) && (!p || fits(u, p)));
};

/** The parts the garage shows for the car: those sold, and what it has of those that no longer are. */
export const offeredParts = (career: CareerState, car: string) => upgradesFor(car).filter((u) => !u.retired || ownsPart(career, car, u.id));

/**
 * The car's parameters with the career's upgrades, worked out from the factory's `params`, which are left as they are.
 * One part per place, in the catalogue's order but for a new kind of engine, which goes on first, so neither the order
 * of purchase nor what was on before matters. `fitted` is set before the parts go on, so one can depend on another.
 */
export function applyUpgrades(params: CarParams, upgrades: Levels): CarParams {
  const p = { ...params };
  const fitted = isWorks(params.name) ? { ...BUILT_IN, ...upgrades } : upgrades;
  const on = together(UPGRADES.filter((u) => fitted[u.id] && fits(u, params)));
  if (on.length) p.fitted = on.map((u) => u.id);
  for (const u of [...on.filter((u) => u.converts), ...on.filter((u) => !u.converts)]) u.apply(p, settingOf(u, fitted[u.id]!));
  return p;
}

/** Adds a row to the history; the oldest drop off when it is full. */
export function logged(career: CareerState, entry: Omit<HistoryEntry, 'at'>, at = Date.now()): CareerState {
  return { ...prizeEntry(career, entry), history: [...(career.history ?? []), { ...entry, at }].slice(-MAX_HISTORY) };
}

/** What something costs with the driver's sponsor deals, and who gives the discount. */
export interface Quote {
  list: number;
  price: number;
  by?: Company;
}

/** The main sponsor whose livery the car wears: every car once there is a deal, but a works car only when the driver has chosen it. */
export const mainOn = (career: CareerState, car: string): Company | undefined => (isWorks(car) && !career.garage[car]?.sponsorLivery ? undefined : mainSponsor(career));
/** Whether the driver's deals count in the car: not in a works car in its works livery, which has no sponsors but its own. */
export const carriesDeals = (career: CareerState, car: string) => !isWorks(car) || !!mainOn(career, car);

/** The price of `e` for the car, with the deal that covers it. */
export function quote(career: CareerState, car: string, e: Expense, list: number): Quote {
  const by = carriesDeals(career, car) ? partners(career).find((c) => covers(c, e)) : undefined;
  return by ? { list, price: Math.round(list * (1 - rateOf(career, by))), by } : { list, price: list };
}

/** The decals of the car's sponsors: the companies the driver has deals with, but the main sponsor, whose name is in its livery. */
export function dealDecals(career: CareerState, car: string): Sponsor[] {
  if (!carriesDeals(career, car)) return [];
  const logos = partners(career).filter((c) => c.tier !== 'main').map((c) => c.sponsor);
  // Give everyone a first placement before the second and third rounds.
  const levels = new Map(career.sponsors?.deals.map((d) => [d.name, d.level ?? 0]));
  // Let sponsors needing three views pick a bumper before those needing only two.
  const levelOf = (logo: Sponsor) => levels.get(logo.name) ?? 0;
  const extended = logos.filter(levelOf).sort((a, b) => levelOf(b) - levelOf(a));
  const decals = [...logos];
  for (let level = 1; level <= MAX_EXTENDED; level++) decals.push(...extended.filter((logo) => levelOf(logo) >= level));
  return decals;
}

/** What the main sponsor adds to a championship's prize money when the car wears its livery. */
export const mainBonus = (career: CareerState, car: string, prize: number) => Math.round(prize * (mainOn(career, car)?.rate ?? 0));

/** Puts a works car in the main sponsor's livery or back in its own, for free. */
export function dressWorks(career: CareerState, car: string, sponsor: boolean): CareerState | null {
  const owned = career.garage[car];
  if (!owned || !isWorks(car) || (sponsor && !mainSponsor(career))) return null;
  const { sponsorLivery: _, ...rest } = owned;
  return { ...career, garage: { ...career.garage, [car]: sponsor ? { ...rest, sponsorLivery: true } : rest } };
}

export type BuyResult = CareerState | 'poor' | 'maxed' | 'unknown';

/** The index of a fitted part's setting; a level beyond the part's settings (e.g. from a newer client) falls back to the first. */
export const settingOf = (u: Upgrade, level: number) => (u.settings && level <= u.settings.length ? level - 1 : 0);

const withCar = (career: CareerState, car: string, owned: OwnedCar): CareerState => ({ ...career, garage: { ...career.garage, [car]: owned } });

/** Switches a fitted part to another of its settings, for free. */
export function adjustUpgrade(career: CareerState, car: string, upgradeId: string, setting: number): CareerState | 'unknown' {
  const u = upgradesFor(car).find((x) => x.id === upgradeId);
  const owned = career.garage[car];
  if (!u?.settings?.[setting] || !owned || !levelOf(career, car, upgradeId)) return 'unknown';
  return withCar(career, car, { ...owned, settings: { ...owned.settings, [upgradeId]: setting } });
}

/** What it takes to have a part on the car, and what the car is then. Nothing is changed. */
export interface Offer {
  /** What has to be bought, in order: the parts it requires and is missing, and itself. Empty when it is owned, and fitting it is free. */
  buy: { part: Upgrade; quote: Quote }[];
  /** The sum before and after the sponsors' discounts. */
  list: number;
  price: number;
  /** The parts that come off, which stay owned. */
  replaces: Upgrade[];
  /** The car with it on, for applyUpgrades: the preview. */
  levels: Levels;
  fitted: Build['fitted'];
}

/** The offer for a part now, or null if the car can't have it or it is no longer sold. */
export function offerPart(career: CareerState, car: string, upgradeId: string): Offer | null {
  const owned = career.garage[car];
  const parts = upgradesFor(car);
  const need: Upgrade[] = [];
  /** Adds what is missing for `id`, itself last; false if the car can't have some of it. */
  const add = (id: string): boolean => {
    const u = parts.find((x) => x.id === id);
    if (!u) return false;
    if (need.includes(u) || ownsPart(career, car, id)) return true;
    if (u.retired) return false;
    if (!(u.requires ?? []).every(add)) return false;
    need.push(u);
    return true;
  };
  if (!owned || !add(upgradeId)) return null;
  const on = [...need.filter((u) => u.id !== upgradeId), parts.find((u) => u.id === upgradeId)!];
  const placed = Object.fromEntries(on.map((u) => [u.slot, u.id]));
  const ruledOut = (id: string) => on.some((u) => placed[u.slot] === u.id && parts.some((v) => v.id === id && clash(u, v)));
  const fitted = isWorks(car) ? owned.fitted : { ...Object.fromEntries(Object.entries(owned.fitted).filter(([, id]) => !ruledOut(id))), ...placed };
  const buy = need.map((part) => ({ part, quote: devUnlock ? { list: part.price, price: 0 } : quote(career, car, { part }, part.price) }));
  return {
    buy,
    list: buy.reduce((sum, b) => sum + b.quote.list, 0),
    price: buy.reduce((sum, b) => sum + b.quote.price, 0),
    replaces: Object.values(owned.fitted).flatMap((id) => (Object.values(fitted).includes(id) ? [] : (partById(id) ?? []))),
    levels: levelsOf(car, { ...owned, fitted }),
    fitted,
  };
}

/** Buys a part, with those it requires, and fits it: all of it at today's prices, or nothing. 'maxed' when it is owned already, so a second click never pays. */
export function buyUpgrade(career: CareerState, car: string, upgradeId: string): BuyResult {
  const offer = offerPart(career, car, upgradeId);
  if (!offer) return 'unknown';
  if (!offer.buy.length) return 'maxed';
  if (career.money < offer.price) return 'poor';
  const owned = career.garage[car]!;
  const next = withCar({ ...career, money: career.money - offer.price }, car, { ...owned, owned: [...owned.owned, ...offer.buy.map((b) => b.part.id)], fitted: offer.fitted });
  return offer.buy.reduce((c, { part, quote: { price } }) => logged(c, { kind: 'upgrade', name: part.name, car, amount: -price }), accountFor(next, car, 'parts', offer.price, offer.list - offer.price));
}

/** Puts an owned part back on the car, for free; what is in its place comes off and stays owned. */
export function fitPart(career: CareerState, car: string, upgradeId: string): BuyResult {
  const offer = offerPart(career, car, upgradeId);
  if (!offer || offer.buy.length) return 'unknown';
  if (levelOf(career, car, upgradeId)) return 'maxed';
  return withCar(career, car, { ...career.garage[car]!, fitted: offer.fitted });
}

/** Takes a part off, for free: the original is back in its place, and the part stays owned with its setting. */
export function removePart(career: CareerState, car: string, upgradeId: string): BuyResult {
  const owned = career.garage[car];
  if (!owned || isWorks(car) || !ownsPart(career, car, upgradeId)) return 'unknown';
  const fitted = Object.fromEntries(Object.entries(owned.fitted).filter(([, id]) => id !== upgradeId));
  return Object.keys(fitted).length === Object.keys(owned.fitted).length ? 'maxed' : withCar(career, car, { ...owned, fitted });
}

/** Takes every part off, for free: the car as it left the factory, with everything bought for it still owned. */
export function restoreStock(career: CareerState, car: string): BuyResult {
  const owned = career.garage[car];
  if (!owned || isWorks(car)) return 'unknown';
  return Object.keys(owned.fitted).length ? withCar(career, car, { ...owned, fitted: {} }) : 'maxed';
}

/** Buys a car. What is written on the last bought car that has any of it (number, names, flags: Look.texts) is copied to it; it is free, unlike the rest of the look. */
export function buyCar(career: CareerState, car: string): BuyResult {
  const price = devUnlock ? 0 : CAR_PRICES[car];
  if (price === undefined || career.garage[car]) return 'unknown';
  if (career.money < price) return 'poor';
  // The garage is in the order the cars were bought.
  const texts = Object.values(career.garage).filter((owned) => owned.look?.texts).at(-1)?.look?.texts;
  const bought: OwnedCar = { ...carWith(car, []), factoryPaints: true, ...(texts && { look: { texts } }) };
  const at = Date.now();
  const order = purchase(career, car, price, at);
  return logged({ ...order, money: career.money - price, garage: { ...career.garage, [car]: bought } }, { kind: 'car', name: car, amount: -price }, at);
}

/** Whether the driver is still to buy their first car: buying and selling one are both in the history, so a garage emptied by a sale is not. */
export const awaitsFirstCar = (career: CareerState) => !Object.keys(career.garage).length && !career.history?.some((e) => e.kind === 'car');

/** Replacement intervals in metres and the class 1 workshop bill. */
export const SERVICE = [
  { name: t('Däck', 'Tyres'), interval: 40000, price: 1800 },
  { name: t('Bromsar', 'Brakes'), interval: 80000, price: 1200 },
  { name: t('Koppling', 'Clutch'), interval: 200000, price: 4000 },
  { name: t('Motorservice', 'Engine service'), interval: 120000, price: 2400 },
];
export const WORKSHOP_RATE: Record<Tier, number> = { 1: 1, 2: 2, 3: 3, 4: 5 };

/**
 * Automatic service at payout. The organiser covers excess costs so a finish always pays. The sponsors' discounts come
 * after that, on each item's share of what is left to pay, or they would often save nothing.
 */
export function serviceBill(career: CareerState, car: string, metres: number, prize: number) {
  const start = career.garage[car]?.metres ?? 0;
  const end = start + Math.round(metres);
  const due = SERVICE.map(({ name, interval, price }, service) => {
    const count = Math.floor(end / interval) - Math.floor(start / interval);
    return { name, service, cost: count * price * WORKSHOP_RATE[tierOf(car)] };
  }).filter(item => item.cost > 0);
  const full = due.reduce((sum, item) => sum + item.cost, 0);
  const capped = Math.min(Math.floor(prize / 2), full);
  const saved = due.flatMap(({ service, cost }) => {
    const { list, price, by } = quote(career, car, { service }, (cost / full) * capped);
    return by ? [{ name: by.sponsor.name, amount: Math.round(list - price) }] : [];
  });
  return { end, items: due.map(({ name, cost }) => ({ name, cost })), cost: capped - saved.reduce((sum, s) => sum + s.amount, 0), saved };
}

export function settleService(career: CareerState, car: string, bill: ReturnType<typeof serviceBill>) {
  const owned = career.garage[car];
  if (!owned || devUnlock) return career;
  const paid = accountFor(career, car, 'service', bill.cost, bill.saved.reduce((sum, item) => sum + item.amount, 0));
  const next = { ...paid, garage: { ...career.garage, [car]: { ...owned, metres: bill.end } } };
  return bill.cost ? logged({ ...next, money: next.money - bill.cost }, { kind: 'upgrade', name: 'Service', car, amount: -bill.cost }) : next;
}

/** 65 % of the car's price and 25 % of the list price of every part bought for it, each once, on the car or not. Cosmetics add nothing. */
export function salePrice(career: CareerState, car: string) {
  const owned = career.garage[car];
  if (!owned || !CAR_PRICES[car] || devUnlock) return 0;
  const parts = isWorks(car) ? 0 : upgradesFor(car).reduce((sum, u) => sum + (owned.owned.includes(u.id) ? u.price : 0), 0);
  return Math.round((65 * CAR_PRICES[car]! + 25 * parts) / 100);
}

export function sellCar(career: CareerState, car: string, activeCar?: string): CareerState | null {
  const amount = salePrice(career, car);
  if (!amount || activeCar === car) return null;
  const garage = { ...career.garage };
  delete garage[car];
  const money = career.money + amount;
  if (!Object.keys(garage).length && money < START_MONEY) return null;
  return logged({ ...career, money, garage }, { kind: 'car', name: car, amount });
}

/** What each of the factory's own colours costs beside the original (CAR_PAINTS), before the class's factor. The first is free. */
export const FACTORY_PAINT_PRICE = 2000;
/**
 * Paints for every road car from level 5 (saleLevel): cosmetic only. The price grows with the class (TIER_PRIZE).
 * `retired`: no longer sold, but kept by those who have it.
 */
export const PAINTS: (Paint & { price: number; retired?: true })[] = [
  { name: 'Polarvit', color: 0xf2f2ee, price: 2000, retired: true }, // every car has a white of its own
  { name: 'Midnattsblå', color: 0x1c2a4a, price: 2500 },
  { name: 'Racinggrön', color: 0x1f5a3a, price: 3000 },
  { name: 'Signalgul', color: 0xf0c419, price: 3500 },
  { name: 'Tävlingsröd', color: 0xc8141c, price: 3500 },
  { name: 'Lavaorange', color: 0xe8661c, price: 4000 },
  { name: 'Mattsvart', color: 0x18181a, price: 5000 },
  { name: 'Guld', color: 0xc9a227, price: 6000, retired: true }, // earned at level 8 (LEVEL_PAINTS)
];

export const paintPrice = (car: string, paint: { price: number }) => paint.price * TIER_PRIZE[tierOf(car)];

/** A bought paint among the car's cosmetics. */
const paintId = (color: number) => `paint-${color.toString(16).padStart(6, '0')}`;
export const ownsPaint = (career: CareerState, car: string, color: number) => !!career.garage[car]?.cosmetics?.includes(paintId(color));

/** A paint the garage shows for a car, besides its original. */
export interface PaintOffer extends Paint {
  /** Bought for the car, or earned by its level. */
  owned: boolean;
  /** What it costs now; nothing for one owned, earned or chosen as the car's free one. */
  quote: Quote;
  locked: ReturnType<typeof levelLock>;
}

/**
 * The paints for a road car, those made up last: the factory's own, of which one is free, then by level what it earns and
 * what it can buy. One no longer offered is there only for a car that has it.
 */
export function paintOffers(career: CareerState, car: string): PaintOffer[] {
  const paints = CAR_PAINTS[car];
  if (!paints) return [];
  const own = paints.own.slice(1);
  // The free one is chosen as the car is bought, or whenever: until then none of them is owned.
  const free = !own.some((p) => ownsPaint(career, car, p.color));
  const all: { paint: Paint; level: number; price: number; retired?: true }[] = [
    ...own.map((paint) => ({ paint, level: 1, price: free ? 0 : FACTORY_PAINT_PRICE })),
    ...[
      ...Object.entries(paints.earned).map(([level, paint]) => ({ paint, level: Number(level), price: 0 })),
      ...OLD_LEVEL_PAINTS.map((paint) => ({ paint, level: paint.level, price: 0, retired: true as const })),
      ...PAINTS.filter((p) => !LEVEL_PAINTS.some((x) => x.color === p.color)).map((p) => ({ paint: p, level: saleLevel('paint'), price: p.price, retired: p.retired })),
      ...LEVEL_PAINTS.map((paint) => ({ paint, level: paint.level, price: 0 })),
    ].sort((a, b) => a.level - b.level),
  ];
  const rewards = cupColours(career, 'paint').map(({ name, color }): PaintOffer =>
    ({ name, color, owned: true, locked: undefined, quote: { list: 0, price: 0 } }));
  return [...rewards, ...all.flatMap(({ paint: { name, color, metallic }, level, price, retired }) => {
    const bought = ownsPaint(career, car, color);
    if (retired && !bought) return [];
    const locked = bought ? undefined : levelLock(career, car, level);
    const owned = bought || (!locked && level > 1 && !price);
    return [{ name, color, ...(metallic && { metallic }), owned, locked, quote: bought || !price ? { list: 0, price: 0 } : quote(career, car, { paint: true }, paintPrice(car, { price })) }];
  })];
}

/**
 * Paints the car; `color` null goes back to the original for free. A colour bought for the car, or chosen as its free one,
 * stays its own. A works car keeps its livery.
 */
export function buyPaint(career: CareerState, car: string, color: number | null): BuyResult {
  const owned = career.garage[car];
  if (!owned || isWorks(car)) return 'unknown';
  if ((owned.paint ?? null) === color) return 'maxed';
  const { paint: _, ...rest } = owned;
  if (color === null) return withCar(career, car, rest);
  const offer = paintOffers(career, car).find((p) => p.color === color);
  if (!offer || offer.locked) return 'unknown';
  if (offer.owned) return withCar(career, car, { ...rest, paint: color });
  const { price } = offer.quote;
  if (career.money < price) return 'poor';
  const painted = { ...career, money: career.money - price, garage: { ...career.garage, [car]: { ...rest, paint: color, cosmetics: [...(owned.cosmetics ?? []), paintId(color)] } } };
  // Logged as an upgrade so older clients, which only know the existing kinds, still accept the history. The free one is no expense.
  return price ? logged(accountFor(painted, car, 'cosmetics', price, offer.quote.list - price), { kind: 'upgrade', name: `Lack: ${offer.name}`, car, amount: -price }) : painted;
}

/** Fits an earned rim colour for free; `color` null goes back to the factory rims. */
export function fitRims(career: CareerState, car: string, color: number | null): BuyResult {
  const owned = career.garage[car];
  const rims = availableRims(career).find((r) => r.color === color);
  if (!owned || (color !== null && (!rims || (rims.metal && isWorks(car)) || carLevel(career.cars?.[car]) < rims.level))) return 'unknown';
  if ((owned.rims ?? null) === color) return 'maxed';
  const { rims: _, ...rest } = owned;
  return { ...career, garage: { ...career.garage, [car]: color === null ? rest : { ...rest, rims: color } } };
}

/** The daily bonus, once per day. `today` is YYYY-MM-DD in local time. */
export function claimDailyBonus(career: CareerState, today: string): { career: CareerState; bonus: number } {
  if (career.bonusDay === today) return { career, bonus: 0 };
  return { career: { ...career, money: career.money + DAILY_BONUS, bonusDay: today }, bonus: DAILY_BONUS };
}

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Medal thresholds per stage (seconds) and prize money. Finishing always pays something. */
export const MEDALS = [
  { name: 'guld', prize: 1200 },
  { name: 'silver', prize: 800 },
  { name: 'brons', prize: 500 },
] as const;
export const FINISH_PRIZE = 250;
/**
 * Per stage: about 0.85 of the test driver's (the autopilot's) time for gold, since a good human with a fully
 * upgraded car drives about 0.8 of it. The comments give the test driver's own times.
 */
export const STAGE_TARGETS: Record<string, [gold: number, silver: number, bronze: number]> = {
  // Värmskog in three parts. The test driver on gravel tyres: Grinsbol 233 s, Tollesrud 218 s and
  // Åsterud 223 s at dusk.
  Grinsbol: [200, 221, 253],
  Tollesrud: [186, 206, 236],
  Åsterud: [193, 214, 245],
  // Gårdsjö and Colins. The test driver: Botten 279 s at dawn, Rannsjön 270 s, Larssäter 208 s and
  // Stor-Jangen 214 s.
  Botten: [242, 268, 308],
  Rannsjön: [232, 256, 293],
  Larssäter: [179, 197, 226],
  'Stor-Jangen': [184, 203, 233],
  // Royal Forest in four parts. The test driver: Södra Hulteby 235 s, Ämten 223 s, Lindås 227 s and
  // Lungsund 242 s.
  'Södra Hulteby': [201, 223, 256],
  Ämten: [191, 212, 242],
  Lindås: [195, 215, 248],
  Lungsund: [207, 230, 263],
  // Ängebäckstorp and Ölme. The test driver: Sundstorp 262 s, Bäckelid 274 s, Niklasdamm 218 s and
  // Broby 202 s at dusk.
  Sundstorp: [224, 248, 285],
  Bäckelid: [234, 260, 297],
  Niklasdamm: [186, 206, 237],
  Broby: [176, 195, 223],
  // Bygdsiljum in five parts of just over 5 km. The test driver on studded tyres: Åsjön 268 s, Altarliden
  // 269 s, Bergtjärnen 269 s, Torpet 280 s (the T-junction at crawling speed) and Trollberget 302 s at night.
  Åsjön: [228, 253, 290],
  Altarliden: [229, 253, 291],
  Bergtjärnen: [231, 255, 292],
  Torpet: [239, 263, 304],
  Trollberget: [266, 294, 337],
  // Bäck in three parts of about 3.4 km. The test driver on studded tyres: Näs 187 s, Rickleån 179 s and
  // Valsfäboda 195 s at dusk.
  Näs: [159, 176, 203],
  Rickleån: [153, 169, 195],
  Valsfäboda: [168, 187, 214],
  // Andersvattnet in four parts of just over 5 km. The test driver on studded tyres: Storberget 266 s,
  // Hösjöälven 273 s (the hairpin at crawling speed), Röjmyrberget 296 s and Flarkån 286 s at dusk.
  Storberget: [228, 251, 288],
  Hösjöälven: [235, 259, 298],
  Röjmyrberget: [252, 279, 320],
  Flarkån: [246, 272, 312],
  // Vännäs, Sarsjöliden and Kolksele in autumn, two parts each. The test driver on gravel tyres: Håknäs 247 s,
  // Granlundsberget 258 s, Västerbäck 233 s, Önskanäs 239 s, Ytterkolksele 228 s and Holmbäck 239 s at dusk.
  Håknäs: [212, 235, 268],
  Granlundsberget: [221, 244, 281],
  Västerbäck: [200, 221, 252],
  Önskanäs: [205, 227, 260],
  Ytterkolksele: [196, 217, 248],
  Holmbäck: [205, 227, 259],
  // Stensjön and Lövhöjden. The test driver on gravel tyres: Sälsjön 220 s at dawn, Baksjön 218 s, Gräsjön 217 s,
  // Svartåna 233 s, Västana 199 s and Göranstorp 198 s at dusk.
  Sälsjön: [189, 209, 239],
  Baksjön: [187, 207, 237],
  Gräsjön: [186, 206, 235],
  Svartåna: [201, 222, 253],
  Västana: [171, 189, 216],
  Göranstorp: [170, 188, 215],
  // Västervik in five parts of just over 5 km. The test driver on studded tyres: Lustigkulla 267 s at dawn,
  // Högforsen 274 s, Grubberget 261 s, Rönnäs 261 s and Ristråsk 263 s at dusk.
  Lustigkulla: [230, 254, 290],
  Högforsen: [235, 260, 298],
  Grubberget: [223, 248, 283],
  Rönnäs: [224, 247, 284],
  Ristråsk: [226, 250, 286],
  // Dremo in four parts of about 4.6 km and Älgsjötorp in two of 5.7 km. The test driver on gravel tyres: Kråksten
  // 241 s at dawn, Fålludden 234 s, Stocksjö 242 s, Olofslund 228 s, Svenstorp 280 s and Samuelstorp 272 s at dusk.
  Kråksten: [207, 228, 261],
  Fålludden: [201, 222, 254],
  Stocksjö: [207, 228, 262],
  Olofslund: [195, 215, 247],
  Svenstorp: [240, 266, 304],
  Samuelstorp: [234, 258, 296],
  // Kåretorp in two parts of about 5 km and Stocktorp in two of 2.7 km. The test driver on gravel tyres: Kärrsätter
  // 251 s at dawn, Stora-Åsa 273 s, Vikmanstorp 134 s and Vinsätter 139 s at dusk.
  Kärrsätter: [215, 237, 272],
  'Stora-Åsa': [234, 258, 297],
  Vikmanstorp: [115, 127, 145],
  Vinsätter: [119, 131, 151],
  // Each championship's closing stage driven backwards. The test driver (studded tyres on snow): Åsterud 221 s,
  // Stor-Jangen 214 s, Trollberget 302 s, Valsfäboda 195 s, Flarkån 288 s, Lindås 229 s, Broby 203 s, Holmbäck 237 s,
  // Göranstorp 200 s, Ristråsk 264 s, Samuelstorp 272 s and Vinsätter 138 s.
  'Åsterud baklänges': [190, 210, 241],
  'Stor-Jangen baklänges': [184, 203, 234],
  'Trollberget baklänges': [260, 286, 330],
  'Valsfäboda baklänges': [168, 185, 214],
  'Flarkån baklänges': [247, 273, 313],
  'Lindås baklänges': [196, 216, 249],
  'Broby baklänges': [175, 193, 222],
  'Holmbäck baklänges': [203, 224, 257],
  'Göranstorp baklänges': [171, 189, 216],
  'Ristråsk baklänges': [226, 251, 286],
  'Samuelstorp baklänges': [233, 257, 295],
  'Vinsätter baklänges': [118, 130, 149],
  // Driven only whole, in the long championships. The test driver on gravel tyres: Hemlinge 199 s,
  // Lisjö–Färna 704 s, Staffas–Tarmansbo 421 s, Bockhammar–Rönningen 437 s, Godkärra 248 s,
  // Ormkärret–Trummelsberg 427 s, Botvidstorp–Gullarsbo 838 s, Trugsbo–Djupebo 367 s, Grönlund–Backarna 417 s,
  // Berget–Bjurerud 322 s, Norenberg–Sten 883 s, Gräsås–Östra Hult 643 s, Dalvik–Nysveden 476 s, Nya Larsbo 167 s,
  // Tunkarlsbo–Lexsjöbo 854 s, Vibberbo–Larsbo 234 s, Saxrönningen–Matsbo 1096 s, Öknaby–Solberga 533 s, Klickesta 136 s,
  // Tybblenäs–Ramsjöhult 306 s, Stubbetorp–Jutstugan 379 s and Knutsberg 116 s; on studded tyres Hössjö–Kallhöge 794 s,
  // Sarsjön–Fällfors 838 s and Pengfors–Mjösjö 788 s.
  'Hemlinge': [171, 188, 216],
  'Lisjö–Färna': [604, 664, 764],
  'Staffas–Tarmansbo': [361, 397, 456],
  'Bockhammar–Rönningen': [374, 412, 473],
  'Godkärra': [213, 234, 269],
  'Ormkärret–Trummelsberg': [367, 404, 464],
  'Botvidstorp–Gullarsbo': [719, 791, 909],
  'Trugsbo–Djupebo': [316, 347, 400],
  'Grönlund–Backarna': [357, 393, 452],
  'Berget–Bjurerud': [276, 304, 349],
  'Norenberg–Sten': [757, 833, 959],
  'Gräsås–Östra Hult': [552, 607, 698],
  'Hössjö–Kallhöge': [681, 751, 862],
  'Sarsjön–Fällfors': [719, 791, 910],
  'Pengfors–Mjösjö': [677, 744, 855],
  'Öknaby–Solberga': [457, 503, 579],
  'Klickesta': [117, 129, 148],
  'Tybblenäs–Ramsjöhult': [263, 289, 332],
  'Stubbetorp–Jutstugan': [326, 358, 412],
  'Knutsberg': [100, 110, 126],
  'Dalvik–Nysveden': [409, 450, 517],
  'Nya Larsbo': [143, 157, 181],
  'Tunkarlsbo–Lexsjöbo': [732, 805, 926],
  'Vibberbo–Larsbo': [200, 221, 253],
  'Saxrönningen–Matsbo': [940, 1034, 1189],
  // Träfors, from when it was driven in two parts: the test driver on gravel tyres, Sanda 146 s and Ölmskog 150 s.
  'Sanda–Ölmskog': [253, 279, 320],
};
// The whole special stages: the sum of their parts' thresholds, scaled by length since the parts overlap.
// shortcut: one flying run saves the parts' standing starts, so gold is a few seconds easier; time it with the test driver if that matters.
for (const { name, legs = [] } of FULL_STAGES) {
  // The ones driven only whole have thresholds of their own.
  if (STAGE_TARGETS[name]) continue;
  const k = STAGE_LENGTHS[name]! / legs.reduce((sum, leg) => sum + STAGE_LENGTHS[leg]!, 0);
  STAGE_TARGETS[name] = [0, 1, 2].map((m) => Math.round(k * legs.reduce((sum, leg) => sum + STAGE_TARGETS[leg]![m]!, 0))) as [number, number, number];
}

/** The medal thresholds for a stage in the car's class, or undefined for an unknown stage. */
export const stageTargets = (stageName: string, tier: Tier = 1) =>
  STAGE_TARGETS[stageName]?.map((t) => Math.round(t * TIER_PACE[tier])) as [number, number, number] | undefined;

/** The prize money for a single run; class 2 has tighter thresholds and bigger prizes. */
export function prizeFor(stageName: string, time: number, tier: Tier = 1): { medal: string | null; prize: number } {
  const targets = stageTargets(stageName, tier);
  const i = targets ? targets.findIndex((t) => time <= t) : -1;
  const prize = i >= 0 ? MEDALS[i]!.prize : FINISH_PRIZE;
  return { medal: i >= 0 ? MEDALS[i]!.name : null, prize: prize * TIER_PRIZE[tier] };
}

const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 });
/** An amount as the language writes kronor ("12 000 kr", "SEK 12,000"), with Intl's no-break space, so a narrow column never splits it from its unit. */
export const formatMoney = (kr: number) => money.format(kr);
