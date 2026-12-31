/**
 * The rivals in a championship: a field of fictional drivers with their own pace, measured as a fraction of
 * the stage's gold time (1 = gold time, lower = faster). Pure logic without DOM; everything is randomized from a seed
 * per championship and stage, so the same progress gives the same times after a reload.
 */

import { mix, rng } from '../physics/rng';
import type { CareerState } from '../account/protocol';
import type { RivalHistory } from '../account/rivalHistory';
import { CARS } from '../physics/params';
import { stageByName, surfaceShares } from '../physics/stage';
import { STAGE_TARGETS, tierOf, type Tier } from './career';

export interface Rival {
  /** Old fields retain their original names, times and pace, even without IDs or cars. */
  id?: string;
  car?: string;
  /** Frozen at entry. Missing in older fields, which keep their original times. */
  style?: 'snow' | 'steady' | 'attack' | 'technical' | 'upper';
  name: string;
  /** Pace as a fraction of the gold time. */
  pace: number;
  /** Time per stage driven. */
  times: number[];
}

export const RIVAL_COUNT = 7;

/** Whole names, since the joke is often in how the first name goes with the last. At least RIVAL_COUNT of them. */
const DRIVERS: Record<string, string> = {
  r01: 'Dan Dikesson',
  r02: 'Bosse Bucklund',
  r03: 'Kent Krönberg',
  r04: 'Gunnar Grusvall',
  r05: 'Tore Turbohm',
  r06: 'Sune Sladdenius',
  r07: 'Majken Mittdiph',
  r08: 'Rolf Rullstad',
  r09: 'Krister Krängberg',
  r10: 'Britta Brohms',
  r11: 'Folke Fälgkors',
  r12: 'Harry Handbromsson',
  r13: 'Allan Avåker',
  r14: 'Kurt Kopplin',
  r15: 'Tova Turbihn',
  r16: 'Mats Motorén',
  r17: 'Ronny Rattström',
  r18: 'Göran Gegas',
  r19: 'Heikki Hyppybakki',
  r20: 'Kirsten Kurvesen',
};
const ids = Object.keys(DRIVERS);
export const rivalName = (id: string) => DRIVERS[id];
export const rivalId = (v: Rival) => v.id ?? ids.find(id => DRIVERS[id] === v.name);

const pick = <T>(list: readonly T[], r: () => number) => list[Math.floor(r() * list.length)]!;
/** Roughly normally distributed noise with standard deviation 1. */
const gauss = (r: () => number) => (r() + r() + r() + r() - 2) * 1.73;

// Reserve two places for close opponents. Let even these drivers miss an event,
// and give the other places to unfamiliar faces while there are enough left.
function returningField(history: RivalHistory, r: () => number) {
  const known = ids.filter(id => history[id]).sort((a, b) => Math.abs(history[a]!.gap) - Math.abs(history[b]!.gap));
  const fresh = ids.filter(id => !history[id]);
  const draw = (pool: string[], n = pool.length) => pool.splice(Math.floor(r() * n), 1)[0]!;
  const field: string[] = [];
  while (known.length && field.length < 2) field.push(draw(known, Math.min(4, known.length)));
  while (field.length < RIVAL_COUNT) field.push(draw(fresh.length ? fresh : known));
  return Array.from({ length: RIVAL_COUNT }, () => draw(field));
}

/** In the final the opponents who beat the player most get the fastest pace slots.
 * Break ties by the last margin in their favour, then stable ID. Fill vacancies from the seed. */
function mastersField(history: RivalHistory, draw: () => number) {
  const known = ids.filter(id => history[id]).sort((a, b) =>
    history[b]!.losses - history[a]!.losses || history[b]!.gap - history[a]!.gap);
  const fresh = ids.filter(id => !history[id]);
  while (known.length < RIVAL_COUNT) known.push(fresh.splice(Math.floor(draw() * fresh.length), 1)[0]!);
  return known.slice(0, RIVAL_COUNT);
}

const carsByTier = new Map<Tier, string[]>();
function fieldCars(tier: Tier) {
  if (!carsByTier.has(tier)) carsByTier.set(tier, CARS.map(m => m.make().name).filter(name => tierOf(name) === tier));
  return carsByTier.get(tier)!;
}

const styles: Record<string, Rival['style']> = {
  r04: 'steady', r05: 'attack', r07: 'snow', r10: 'technical', r19: 'upper',
};

/** Keep the original seed's pace draws intact. Each speciality is applied separately on the stage. */
export function newRivals(seed: number, base = 0.985, tier: Tier = 1, history?: RivalHistory, legacy = false, masters = false): Rival[] {
  const r = rng(seed);
  const original = new Set<string>();
  while (original.size < RIVAL_COUNT) original.add(pick(ids, r));
  const draw = rng(mix(seed));
  const field = masters ? mastersField(history ?? {}, draw) : history ? returningField(history, draw) : [...original];
  return field.map((id, i) => ({
    id, name: DRIVERS[id]!, car: pick(fieldCars(tier), draw),
    ...(!legacy && styles[id] && (styles[id] !== 'upper' || tier >= 3) && { style: styles[id] }),
    pace: base + i * 0.022 + r() * 0.015, times: [],
  }));
}

/** Called once per settled championship. Retirements have no classified time and never reach here. */
export function recordRivalMeetings(career: CareerState, event: { id: string; tier: number; rivals: Rival[]; times: number[] }): CareerState {
  const history = { ...career.rivalHistory };
  const sum = (times: number[]) => times.reduce((a, b) => a + b, 0);
  const total = sum(event.times);
  const seen = new Set<string>();
  for (const rival of event.rivals) {
    const id = rivalId(rival);
    if (!id || seen.has(id) || !rival.times.length || rival.times.length !== event.times.length) continue;
    const gap = total - sum(rival.times);
    const previous = history[id];
    history[id] = {
      wins: (previous?.wins ?? 0) + Number(gap < 0),
      losses: (previous?.losses ?? 0) + Number(gap > 0),
      ties: (previous?.ties ?? 0) + Number(gap === 0),
      gap, event: event.id, tier: event.tier,
    };
    seen.add(id);
  }
  return seen.size ? { ...career, rivalHistory: history } : career;
}

const goldTime = (stage: string) => STAGE_TARGETS[stage]?.[0] ?? 100;

const traits = new Map<string, { snow: boolean; technical: boolean }>();

/** Absolute heading change per kilometre counts left and right bends alike.
 * 5 radians/km selects roughly the curviest quarter of the current routes. */
export function stageTraits(name: string) {
  const cached = traits.get(name);
  if (cached) return cached;
  const def = stageByName(name);
  if (!def) return { snow: false, technical: false };
  let metres = 0, radians = 0;
  let previous: number | undefined;
  for (let i = 1; i < def.points.length; i++) {
    const a = def.points[i - 1]!, b = def.points[i]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    if (!dx && !dz) continue;
    metres += Math.hypot(dx, dz);
    const heading = Math.atan2(dx, dz);
    if (previous !== undefined) {
      const turn = Math.abs(heading - previous);
      radians += Math.min(turn, 2 * Math.PI - turn);
    }
    previous = heading;
  }
  const value = { snow: (surfaceShares(def).snow ?? 0) >= 0.5, technical: metres > 0 && radians * 1000 >= 5 * metres };
  traits.set(name, value);
  return value;
}

/** Forecast shared with the decider. Class, difficulty and previous adaptation are already in pace. */
export function stagePace(v: Rival, stage: string): number {
  switch (v.style) {
    case 'snow': return stageTraits(stage).snow ? v.pace * 0.985 : v.pace;
    case 'technical': return stageTraits(stage).technical ? v.pace * 0.985 : v.pace;
    case 'upper': return v.pace * 0.99;
    case 'attack': return v.pace * 0.988;
    default: return v.pace;
  }
}

/** Draw exactly as before for all drivers. Changing one driver's risk must not shift
 * the random sequence for the next driver or the adaptation after the finish. */
function legTime(stage: string, v: Rival, slowdown: number, r: () => number, elite: boolean): number {
  const risk = r();
  const loss = risk < 0.1 ? r() : 0;
  let mistake = risk < 0.1 ? 4 + loss * 14 : 0;
  if (v.style === 'steady') mistake = risk < 0.04 ? 4 + loss * 8 : 0;
  // The extra tenth of the risk draw is uniform on [0.1, 0.2) when it fires.
  if (v.style === 'attack') mistake = risk < 0.2 ? 8 + (risk < 0.1 ? loss : (risk - 0.1) * 10) * 16 : 0;
  // Elite keeps each rival's strengths and risk draws. Smaller errors and less scatter reward precision.
  if (elite) mistake *= 0.35;
  const noise = gauss(r) * (v.style === 'steady' ? 0.005 : 0.012) * (elite ? 0.5 : 1);
  const pace = stagePace(v, stage) * slowdown;
  return Math.round((goldTime(stage) * pace * (1 + noise) + mistake) * 100) / 100;
}

/**
 * The rivals' times on stage `leg`, and their pace for the next one. If the player is faster than the whole
 * field so far (pace over the stages driven, by total time: one fast stage among slower ones is not enough), one or
 * two of the fastest close in, usually to just behind, so the lead does not come for free. They never get faster than
 * the floor `floor`, so a player whose car is good enough to go below the floor wins by driving consistently.
 */
export function raceLeg(rivals: Rival[], legs: string[], leg: number, playerTimes: number[], seed: number, slowdown: number[] = [], floor = 0.97, elite = false): Rival[] {
  const r = rng(mix(seed + 7919 * (leg + 1)));
  // Weather slows everyone down; the player's pace is computed without the weather, so a rainy run doesn't look slow.
  const raced = rivals.map((v) => ({ ...v, times: [...v.times.slice(0, leg), legTime(legs[leg]!, v, slowdown[leg] ?? 1, r, elite)] }));
  // No pursuit at any checkpoint. Even a quicker first split cannot change a later Elite time.
  if (elite) return raced;
  const playerPace = playerTimes.reduce((sum, t, i) => sum + t / (slowdown[i] ?? 1), 0) / playerTimes.reduce((sum, _, i) => sum + goldTime(legs[i]!), 0);
  const best = Math.min(...raced.map((v) => v.pace));
  if (playerPace >= best) return raced;
  const top = [...raced].sort((a, b) => a.pace - b.pace).slice(0, 3);
  const chasers = Math.min(top.length, r() < 0.5 ? 1 : 2);
  for (let k = 0; k < chasers; k++) {
    const v = top.splice(Math.floor(r() * top.length), 1)[0]!;
    v.pace = Math.min(v.pace, Math.max(floor, playerPace * (0.99 + r() * 0.04)));
  }
  return raced;
}

export interface Standing {
  name: string;
  total: number;
  /** Time on the latest stage. */
  last: number;
  player: boolean;
}

/** The standings after the stages the player has driven, fastest first. */
export function standings(rivals: Rival[], playerTimes: number[]): Standing[] {
  const n = playerTimes.length;
  const sum = (t: number[]) => t.slice(0, n).reduce((a, b) => a + b, 0);
  return [
    { name: 'Du', total: sum(playerTimes), last: playerTimes[n - 1] ?? 0, player: true },
    ...rivals.map((v) => ({ name: v.name, total: sum(v.times), last: v.times[n - 1] ?? 0, player: false })),
  ].sort((a, b) => a.total - b.total);
}

export function isRival(v: unknown): v is Rival {
  const x = v as Rival;
  return typeof x === 'object' && x !== null && typeof x.name === 'string' && !x.name.includes('<') &&
    (x.id === undefined || (typeof x.id === 'string' && Object.hasOwn(DRIVERS, x.id))) &&
    (x.style === undefined || (x.id !== undefined && styles[x.id] === x.style)) &&
    (x.car === undefined || (typeof x.car === 'string' && x.car.length <= 60 && !x.car.includes('<'))) &&
    Number.isFinite(x.pace) && x.pace > 0.3 && x.pace < 3 && Array.isArray(x.times) && x.times.every((t) => Number.isFinite(t) && t > 0);
}
