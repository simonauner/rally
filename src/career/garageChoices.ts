/**
 * What can be chosen in the garage and what each choice does to the car: the places on it, the choices for each, the
 * numbers they move and how a saved build differs from the car. Pure logic without DOM; garageMenu.ts shows it. How to
 * add a place is in docs/garage/06.md.
 */

import type { CareerState } from '../account/protocol';
import type { PartView } from '../carSelect';
import { CARS, type CarbonPanel, type CarModel, type CarParams } from '../physics/params';
import { carSpecs, HARD_STOPS_MAX, type CarSpecs } from '../physics/specs';
import { locale, t, tn } from '../i18n';
import { carClass, peakHp } from './carClass';
import {
  adjustUpgrade,
  applyUpgrades,
  buyPaint,
  buyUpgrade,
  fitPart,
  fitRims,
  fittedLevels,
  isWorks,
  levelOf,
  offeredParts,
  offerPart,
  ownsPart,
  paintOffers,
  removePart,
  settingOf,
  upgradesFor,
  type BuyResult,
  type Levels,
  type Quote,
  type Upgrade,
} from './career';
import { wornDecor } from './decor';
import { DRESSING, PAINTWORK, type TextField } from './decorChoices';
import { buyCosmetic, cosmeticQuote, fitBuild, setLook } from './garage';
import { slotName, STAT_NAMES } from './garageTexts';
import { availableRims, levelLock } from './levels';
import { CARBON_PANELS, hasCarbon, isPainted, PANEL_PAINTS } from './panels';
import { rimOffers, takeRim } from './rims';

/** One choice for a place on the car: its original, or something else that can be there. */
export interface Choice {
  /** The same each time the choices are read; null = the original. */
  id: string | null;
  /** Shown with tn(). */
  name: string;
  /** What it does, in the player's language. */
  effect?: string;
  color?: number;
  /** On the car now. */
  worn: boolean;
  owned: boolean;
  /** What must be bought, by name; empty when it is free. */
  buy: { name: string; quote: Quote }[];
  /** What comes off and stays owned. */
  replaces?: Upgrade[];
  /** Why it can't be chosen yet, and in a word or two for its row. */
  locked?: { why: string; short: string };
  /** The part, when it is on the car and has settings of its own. */
  settings?: Upgrade;
  /** How a locked choice looks on the car, as `take` can't tell. */
  look?: Partial<CarModel>;
  /** The career with it on the car, bought if it isn't owned. Pure, so it is also the preview. */
  take: (career: CareerState) => BuyResult;
}

/** A place on the car, or anything else with one choice at a time. */
export interface Place {
  /** Shown with tn(). */
  name: string;
  /** Changes how the car drives: its card then has the numbers and the class. */
  drives: boolean;
  /** Where on the car it shows: the camera turns there. Without one it stays where it is. */
  view?: PartView;
  /** Nothing to choose here now, and why. */
  locked?: (career: CareerState) => string | undefined;
  choices: (career: CareerState) => Choice[];
}

export const priceOf = (c: Choice) => c.buy.reduce((sum, b) => sum + b.quote.price, 0);

/** The career as it would be with the choice, money aside; null when it can't be taken, or is on already. */
export function preview(career: CareerState, c: Choice): CareerState | null {
  const after = c.take({ ...career, money: Math.max(career.money, priceOf(c)) });
  return typeof after === 'object' ? after : null;
}

// --- Mechanical parts ---

const ORIGINAL: Pick<Choice, 'id' | 'name' | 'owned' | 'buy'> = { id: null, name: 'Original', owned: true, buy: [] };

/** The parts that show on the car, by slot. */
const VIEWS: Partial<Record<string, PartView>> = { wing: 'wing', exhaust: 'exhaust', discs: 'brakes', brakecooling: 'brakes', calipers: 'brakes', bonnet: 'bonnet', roof: 'roof', lid: 'lid' };

/** The places in one of the six categories, in the catalogue's order. One whose only parts are no longer sold has just its original to choose (hasChoice). */
export function partPlaces(car: string, group: string): (Place & { slot: string; parts: Upgrade[] })[] {
  const all = upgradesFor(car).filter((u) => u.group === group);
  return [...new Set(all.map((u) => u.slot))].map((slot) => {
    const parts = all.filter((u) => u.slot === slot);
    return {
      slot,
      parts,
      name: slotName(slot),
      drives: true,
      view: VIEWS[slot],
      locked: () => (isWorks(car) && !parts.some((u) => u.settings) ? t('Fabriksmonterad: den sitter där den sitter.', 'Fitted by the works: it stays where it is.') : undefined),
      choices: (career) => {
        const on = parts.find((u) => levelOf(career, car, u.id));
        return [
          { ...ORIGINAL, worn: !on, replaces: on && [on], take: (c) => { const now = parts.find((u) => levelOf(c, car, u.id)); return now ? removePart(c, car, now.id) : 'maxed'; } },
          ...offeredParts(career, car).filter((u) => parts.includes(u)).map((u): Choice => {
            const offer = offerPart(career, car, u.id);
            const worn = u === on;
            return {
              id: u.id,
              name: u.name,
              effect: u.effect,
              worn,
              owned: ownsPart(career, car, u.id),
              buy: offer?.buy.map((b) => ({ name: b.part.name, quote: b.quote })) ?? [],
              replaces: worn ? [] : offer?.replaces,
              settings: worn && u.settings ? u : undefined,
              take: (c) => (ownsPart(c, car, u.id) ? fitPart(c, car, u.id) : buyUpgrade(c, car, u.id)),
            };
          }),
        ];
      },
    };
  });
}

/** Whether there is anything but the original to choose; if not, the place is hidden. */
export const hasChoice = (career: CareerState, place: Place) => place.choices(career).some((c) => c.id !== null);

/** The settings of a part on the car, free to switch. */
export const settingsOf = (car: string, u: Upgrade): Place => ({
  name: u.name,
  drives: true,
  choices: (career) =>
    u.settings!.map((s, i) => ({
      id: String(i),
      name: s.name,
      effect: s.effect,
      worn: settingOf(u, levelOf(career, car, u.id)) === i,
      owned: true,
      buy: [],
      take: (c) => adjustUpgrade(c, car, u.id, i),
    })),
});

// --- Looks ---

const paint = (car: string): Place => ({
  name: 'Lack',
  drives: false,
  choices: (career) => {
    const now = career.garage[car]?.paint ?? null;
    return [
      { ...ORIGINAL, color: CARS.find((m) => m.make().name === car)!.paint, worn: now === null, take: (c) => buyPaint(c, car, null) },
      ...paintOffers(career, car).map(({ name, color, metallic, owned, quote, locked }): Choice => ({
        id: name,
        name,
        color,
        effect: !owned && !locked && !quote.list ? t('En fabriksfärg ingår med bilen. Sedan kostar de andra.', 'One factory colour comes with the car. After that the others cost money.') : undefined,
        worn: now === color,
        owned,
        // Without a price it is the car's free one, or earned.
        buy: owned || !quote.list ? [] : [{ name, quote }],
        locked,
        look: { paint: color, metallic: !!metallic },
        take: (c) => buyPaint(c, car, color),
      })),
    ];
  },
});

const rims = (car: string): Place => ({
  name: 'Fälgar',
  drives: false,
  view: 'rims',
  choices: (career) =>
    rimOffers(career, car).map((o) => ({
      id: o.id,
      name: o.id === null ? 'Original' : o.donor,
      effect: o.id === null ? undefined : t(`Från ${o.donor}. Samma däck och samma köregenskaper.`, `From the ${o.donor}. The same tyres, and it drives the same.`),
      worn: o.worn,
      owned: o.owned,
      buy: o.owned ? [] : [{ name: `Fälgar: ${o.donor}`, quote: o.quote }],
      locked: o.locked,
      look: { rim: o.rim },
      take: (c) => takeRim(c, car, o.id),
    })),
});

const rimColor = (car: string): Place => ({
  name: 'Fälgfärg',
  drives: false,
  view: 'rims',
  choices: (career) => {
    const now = career.garage[car]?.rims ?? null;
    return [
      { ...ORIGINAL, worn: now === null, take: (c) => fitRims(c, car, null) },
      ...availableRims(career).filter((r) => !r.metal || !isWorks(car)).map((r): Choice => {
        const locked = levelLock(career, car, r.level);
        return { id: r.name, name: r.name, color: r.color, worn: now === r.color, owned: !locked, buy: [], locked, look: { rims: r.color, ...(r.metal && { decor: () => ({ ...wornDecor(career, car), rimMetal: true }) }) }, take: (c) => fitRims(c, car, r.color) };
      }),
    ];
  },
});

const SURFACES: Record<CarbonPanel, string> = { bonnet: 'Motorhuvens yta', roof: 'Takets yta', lid: 'Bakluckans yta' };

/** The weave or the car's paint on a carbon fibre panel, while it is on the car. */
const surface = (panel: CarbonPanel) => (car: string): Place => ({
  name: SURFACES[panel],
  drives: false,
  view: panel,
  choices: (career) => {
    if (!hasCarbon(career, car, panel)) return [];
    const item = PANEL_PAINTS[panel];
    const painted = isPainted(career, car, panel);
    const owns = (c: CareerState) => !!c.garage[car]!.cosmetics?.includes(item.id);
    return [
      { id: 'weave', name: 'Synlig kolfiberväv', worn: !painted, owned: true, buy: [], take: (c) => setLook(c, car, { items: { [panel]: null } }) },
      {
        id: item.id,
        name: item.name,
        effect: t('I karossens färg, och följer med när du lackerar om bilen. Väger och kör likadant.', "In the body's colour, and follows it when you repaint the car. Weighs and drives the same."),
        worn: painted,
        owned: owns(career),
        buy: owns(career) ? [] : [{ name: item.name, quote: cosmeticQuote(career, car, item) }],
        take: (c) => (owns(c) ? setLook(c, car, { items: { [panel]: item.id } }) : buyCosmetic(c, car, item)),
      },
    ];
  },
});

/** A row in the Appearance tab. A place with no choices for the car is hidden. */
export interface Look {
  place: (car: string) => Place;
  /** A main sponsor's livery decides it while the deal lasts. */
  sponsored: boolean;
  /** A works car has it too. */
  works: boolean;
  /** The page of its own it is on, by the row that leads there (shown with tn()). */
  group?: string;
  /** Written by the player rather than chosen; its text is shown as it is, never with tn(). */
  text?: TextField;
}

/** What the Appearance tab lists, in order. The decor's are in decorChoices.ts. */
export const LOOKS: Look[] = [
  { place: paint, sponsored: true, works: false },
  ...PAINTWORK,
  ...CARBON_PANELS.map((panel) => ({ place: surface(panel), sponsored: false, works: false })),
  { place: rims, sponsored: false, works: false },
  { place: rimColor, sponsored: true, works: true },
  ...DRESSING,
];

// --- The numbers ---

export interface Stat {
  id: keyof typeof STAT_NAMES;
  unit: string;
  digits?: number;
  /** Whether a higher value is better; undefined when it is a matter of taste. */
  more?: boolean;
  /** The values at an empty and a full bar, so that a longer bar is always better. */
  scale: readonly [number, number];
  /** undefined where the car has no such thing, e.g. a turbo. `factory` is the car as sold. */
  of: (p: CarParams, factory: CarParams, s: () => CarSpecs) => number | undefined;
  /** Test-driven: what in the car it is a measure of. It answers a little to everything else too, which says nothing about the part. */
  by?: (p: CarParams) => unknown[];
}

const pull = (p: CarParams) => [p.engine, p.gearbox, p.mass, p.wheelInertia, p.gripScale, p.diff, p.rearDiff, p.centerDiff, p.frontShare];
const grips = (p: CarParams) => [p.gripScale, p.diff, p.rearDiff, p.centerDiff, p.frontShare, p.gearbox];
const handling = (p: CarParams) => [p.gripScale, p.susp, p.steer, p.diff, p.rearDiff, p.centerDiff, p.frontShare, p.aero];

const percentOf = (f: (p: CarParams) => number) => (p: CarParams, factory: CarParams) => (100 * f(p)) / f(factory);
const hp = t('hk', 'hp');

/** Every number a part can move, each shown only for the places where it differs. */
export const STATS: Stat[] = [
  { id: 'power', unit: hp, more: true, scale: [0, 450], of: peakHp },
  { id: 'torque', unit: 'Nm', more: true, scale: [0, 600], of: (p) => Math.max(...p.engine.curveNm) },
  { id: 'mass', unit: 'kg', more: false, scale: [1600, 700], of: (p) => p.mass },
  { id: 'shift', unit: 'ms', more: false, scale: [300, 0], of: (p) => p.gearbox.shiftTime * 1000 },
  { id: 'limiter', unit: 'rpm', more: true, scale: [4000, 9500], of: (p) => p.engine.limiterRpm },
  { id: 'spool', unit: 's', digits: 2, more: false, scale: [1, 0], of: (p) => p.engine.turbo?.spool },
  { id: 'boost', unit: 'bar', digits: 2, more: true, scale: [0, 1.6], of: (p) => p.engine.turbo?.bar },
  { id: 'antilag', unit: '%', more: true, scale: [0, 100], of: (p) => p.engine.turbo && p.engine.turbo.antilag * 100 },
  { id: 'flywheel', unit: '%', more: false, scale: [120, 40], of: percentOf((p) => p.engine.inertia) },
  { id: 'first', unit: 'km/h', scale: [20, 100], of: (p) => (((p.engine.limiterRpm * 2 * Math.PI) / 60 / (p.gearbox.ratios[0]! * p.gearbox.final)) * p.wheelRadius) * 3.6 },
  { id: 'launch', unit: 'rpm', scale: [2000, 9000], of: (p) => p.engine.launchRpm },
  { id: 'lock', unit: '%', scale: [0, 100], of: (p) => (p.rearDiff ?? p.diff).lock * 100 },
  { id: 'centre', unit: '%', scale: [0, 100], of: (p) => p.centerDiff && p.centerDiff.lock * 100 },
  { id: 'front', unit: '%', scale: [0, 100], of: (p) => (p.centerDiff ? p.frontShare * 100 : undefined) },
  { id: 'grip', unit: '%', more: true, scale: [80, 115], of: percentOf((p) => p.gripScale) },
  { id: 'fade', unit: '°C', more: true, scale: [200, 650], of: (p) => p.brake.fadeTemp },
  { id: 'cooling', unit: '%', more: true, scale: [50, 200], of: percentOf((p) => p.brake.cooling) },
  { id: 'handbrake', unit: '%', more: true, scale: [50, 160], of: percentOf((p) => p.brake.handbrake) },
  { id: 'bias', unit: '%', scale: [40, 90], of: (p) => p.brake.bias * 100 },
  { id: 'steer', unit: '%', more: true, scale: [50, 150], of: percentOf((p) => p.steer.rate) },
  { id: 'spring', unit: '%', scale: [50, 160], of: percentOf((p) => p.susp.kFront) },
  { id: 'damping', unit: '%', scale: [50, 160], of: percentOf((p) => p.susp.rebound) },
  { id: 'arbFront', unit: '%', scale: [50, 160], of: percentOf((p) => p.susp.arbFront) },
  { id: 'arbRear', unit: '%', scale: [50, 160], of: percentOf((p) => p.susp.arbRear) },
  { id: 'wheel', unit: '%', more: false, scale: [120, 50], of: percentOf((p) => p.wheelInertia) },
  // Half the air's density times the wing's lift area times the speed squared, over gravity.
  { id: 'downforce', unit: 'kg', digits: 1, more: true, scale: [0, 40], of: (p) => (0.5 * p.aero.rho * (p.aero.rearClA ?? 0) * (100 / 3.6) ** 2) / 9.81 },
  { id: 'ground', unit: '%', more: false, scale: [120, 20], of: (p) => (p.protection?.ground ?? 1) * 100 },
  { id: 'wheelHit', unit: '%', more: false, scale: [120, 20], of: (p) => (p.protection?.wheels ?? 1) * 100 },
  // The test-driven ones last: they come after the others are up, and so under them.
  { id: 'topSpeed', unit: 'km/h', more: true, scale: [100, 290], of: (_, __, s) => s().topSpeedKmh, by: (p) => [p.engine, p.gearbox, p.aero] },
  { id: 'zeroTo100', unit: 's', digits: 1, more: false, scale: [16, 3], of: (_, __, s) => s().zeroTo100, by: pull },
  { id: 'traction', unit: 's', digits: 1, more: false, scale: [20, 3], of: (_, __, s) => s().snowTo60, by: grips },
  { id: 'stops', unit: '', more: true, scale: [0, HARD_STOPS_MAX], of: (_, __, s) => s().hardStops, by: (p) => [p.brake] },
  { id: 'turnIn', unit: 's', digits: 2, more: false, scale: [2.3, 1.5], of: (_, __, s) => s().turnIn, by: handling },
  { id: 'slide', unit: '°', digits: 1, more: false, scale: [30, 4], of: (_, __, s) => s().flickSlide, by: handling },
];

const FACTORY = new Map(CARS.map((m) => [m.make().name, m.make()]));
const driven = new Map<string, CarSpecs>();
const keyOf = (car: string, levels: Levels) => JSON.stringify([car, Object.entries(levels).sort()]);

/** Whether the test-driven numbers for the build are there; if not, `values` takes about 100 ms to drive them. */
export const isDriven = (car: string, levels: Levels) => driven.has(keyOf(car, levels));

/** Every number of the car with these parts. Without `drive`, those that are test-driven and not there yet are left out. */
export function values(car: string, levels: Levels, drive = true): Partial<Record<Stat['id'], number>> {
  const factory = FACTORY.get(car)!;
  const p = applyUpgrades(factory, levels);
  const key = keyOf(car, levels);
  if (drive && !driven.has(key)) driven.set(key, carSpecs(p));
  const specs = driven.get(key) ?? ({} as CarSpecs);
  return Object.fromEntries(STATS.flatMap((s) => { const v = s.of(p, factory, () => specs); return v === undefined || Number.isNaN(v) ? [] : [[s.id, v]]; }));
}

/** The car as plain text to paste elsewhere: its class, every number, and its parts with their ids and setting numbers, so that the build can be made again. */
export function carText(career: CareerState, car: string): string {
  const levels = fittedLevels(career, car);
  const { tier, points, hp: classHp, rules } = carClass(car, levels);
  const v = values(car, levels);
  const parts = upgradesFor(car);
  const row = (u: Upgrade) => {
    const setting = levels[u.id] && u.settings?.[settingOf(u, levels[u.id]!)];
    return `- ${slotName(u.slot)}: ${tn(u.name)}${setting ? ` · ${setting.name}` : ''} [${u.id}${setting ? `:${levels[u.id]}` : ''}]`;
  };
  const section = (title: string, rows: string[]) => ['', `${title} (${rows.length})`, ...rows];
  return [
    car,
    `${t('Klass', 'Class')} ${tier} · ${points} ${t('poäng', 'points')} · ${classHp} ${hp} (${t('regler', 'rules')} ${rules})`,
    '',
    ...STATS.flatMap((s) => (v[s.id] === undefined ? [] : [`${STAT_NAMES[s.id]}: ${v[s.id]!.toLocaleString(locale, { maximumFractionDigits: s.digits ?? 0 })} ${s.unit}`.trimEnd()])),
    ...section(t('Monterade delar', 'Fitted parts'), parts.filter((u) => levels[u.id]).map(row)),
    ...section(t('Ägda, inte monterade', 'Owned, not fitted'), parts.filter((u) => !levels[u.id] && ownsPart(career, car, u.id)).map(row)),
  ].join('\n');
}

/** The test drives answer a little to everything, so there a change under a hundredth and a half is noise. */
const DRIVEN = new Set<Stat['id']>(['topSpeed', 'zeroTo100', 'traction', 'turnIn', 'slide']);

/** How `b` differs from `a` in a number: 0 if it is too little to show. */
export function change(s: Stat, a: number | undefined, b: number | undefined): number {
  if (a === undefined || b === undefined) return 0;
  const d = b - a;
  return Math.abs(d) < Math.abs(a) * (DRIVEN.has(s.id) ? 0.015 : 0.0005) || Math.abs(d) < 0.5 * 10 ** -(s.digits ?? 0) ? 0 : d;
}

/** The numbers that any of the builds moves from `now`, in the list's order. Without `drive`, as `values`. */
export function moved(car: string, now: Levels, builds: Levels[], drive = true): Stat[] {
  const read = (levels: Levels) => ({ p: applyUpgrades(FACTORY.get(car)!, levels), v: values(car, levels, drive) });
  const a = read(now);
  const all = builds.map(read);
  return STATS.filter((s) => all.some((b) => change(s, a.v[s.id], b.v[s.id]) && (!s.by || JSON.stringify(s.by(a.p)) !== JSON.stringify(s.by(b.p)))));
}

// --- Saved builds ---

export interface BuildChange {
  /** The parts that go on and come off, and the settings that change (`from` and `to` are indices). */
  on: Upgrade[];
  off: Upgrade[];
  set: { part: Upgrade; from: number; to: number }[];
  /** Ids in the build that the car can't have or doesn't own: the place gets nothing, and nothing is bought. */
  missing: string[];
  /** The career with the build on, or null if it can't be fitted. */
  after: CareerState | null;
}

/** What fitting a saved build would change; null if there is no such build. */
export function buildChange(career: CareerState, car: string, name: string): BuildChange | null {
  const build = career.garage[car]?.builds?.find((b) => b.name === name);
  if (!build) return null;
  const parts = upgradesFor(car);
  const missing = Object.values(build.fitted).filter((id) => !ownsPart(career, car, id) || !parts.some((u) => u.id === id));
  const fitted = fitBuild(career, car, name);
  const after = typeof fitted === 'object' ? fitted : null;
  return { ...carChange(career, car, after), missing, after };
}

/** The parts and settings that differ on the car between two careers; none without an `after`. */
export function carChange(career: CareerState, car: string, after: CareerState | null): Pick<BuildChange, 'on' | 'off' | 'set'> {
  if (!after) return { on: [], off: [], set: [] };
  const parts = upgradesFor(car);
  const [a, b] = [fittedLevels(career, car), fittedLevels(after, car)];
  return {
    on: parts.filter((u) => b[u.id] && !a[u.id]),
    off: parts.filter((u) => a[u.id] && !b[u.id]),
    set: parts.filter((u) => a[u.id] && b[u.id] && a[u.id] !== b[u.id]).map((part) => ({ part, from: settingOf(part, a[part.id]!), to: settingOf(part, b[part.id]!) })),
  };
}
