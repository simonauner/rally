import type { Invitation, TestId } from '../account/invitation';
import type { CareerState } from '../account/protocol';
import { CARS } from '../physics/params';
import { stageByName } from '../physics/stage';
import { CAR_PRICES } from './career';
import { tierUnlocked } from './championship';
import { grantReward } from './rewards';
import { factoryLoan } from './testDrive';

// Issue a new ID when changing terms. All are dry, unlimited tests on gravel tyres.
export const TESTS = {
  'kaze-1': { car: 'Kaze 1.8 R', stage: 'Grinsbol', target: 175, cash: 3000 },
  'sora-1': { car: 'Sora 2.0 Turbo', stage: 'Tollesrud', target: 150, cash: 5000 },
  'brenner-1': { car: 'Brenner 5T Coupé Rally', stage: 'Tollesrud', target: 150, cash: 0 },
  'hoshi-1': { car: 'Hoshi 2.0 4WD Rally', stage: 'Grinsbol', target: 164, cash: 15000 },
} as const;

const offer = (id: TestId): Invitation => ({
  id, version: stageByName(TESTS[id].stage)!.version, state: 'offered', attempts: 0,
});

// Entry-level tests follow actual unlocks. Older saves still get the class 4 affordability check.
export function invite(c: CareerState, unlocked: readonly number[] = []): CareerState {
  const v = c.invitation;
  const queue = [...(v?.next ?? [])];
  let first = v;
  if (unlocked.includes(2) && !v && !c.specialClaims?.includes('kaze-1')) first = offer('kaze-1');
  if (unlocked.includes(3) && (!v || v.id === 'kaze-1') && !queue.includes('sora-1') && !c.specialClaims?.includes('sora-1')) {
    if (pending(first)) queue.push('sora-1');
    else first = offer('sora-1');
  }
  if (tierUnlocked(c, 4) && v?.id !== 'brenner-1' && v?.id !== 'hoshi-1' &&
      !queue.some(id => id !== 'sora-1') && !c.specialClaims?.includes('brenner-1')) {
    const car = TESTS['brenner-1'].car;
    const skip = c.garage[car] || c.money >= CAR_PRICES[car]!;
    if (pending(first)) queue.push(skip ? 'skip-brenner' : 'brenner-1');
    else first = { ...offer('brenner-1'), state: skip ? 'ineligible' : 'offered' };
  }
  if (!first || (first === v && queue.length === (v?.next?.length ?? 0))) return c;
  return { ...c, invitation: queue.length ? { ...first, next: queue } : first };
}

export function completeTest(v: Invitation, state: 'declined' | 'finished'): Invitation {
  if (state === 'finished' && v.id === 'brenner-1') return offer('hoshi-1');
  const [id, ...next] = v.next ?? [];
  if (!id) return { ...v, state };
  if (id === 'skip-brenner') return { ...offer('brenner-1'), state: 'ineligible' };
  return { ...offer(id), ...(next.length && { next }) };
}

export const pending = (v?: Invitation) => v?.state === 'offered' || v?.state === 'accepted';

export function enterTest(c: CareerState, id: TestId) {
  const v = c.invitation;
  if (!v || v.id !== id || !pending(v) || c.specialClaims?.includes(id)) return;
  const test = TESTS[id];
  const factory = CARS.find(m => m.make().name === test.car);
  const stage = stageByName(test.stage);
  if (!factory || !stage || stage.version !== v.version) return;
  const run: Invitation = { ...v, state: 'accepted', attempts: v.attempts + 1 };
  return { career: { ...c, invitation: run }, run, stage, loan: factoryLoan(factory) };
}

export function settleTest(c: CareerState, run: Invitation, time: number): CareerState {
  const v = c.invitation;
  if (!v || v.state !== 'accepted' || v.id !== run.id || v.version !== run.version ||
      v.attempts !== run.attempts || !Number.isFinite(time) || time <= 0) return c;
  const test = TESTS[v.id];
  if (stageByName(test.stage)?.version !== v.version) return c;
  const result = { ...v, last: time, best: Math.min(time, v.best ?? Infinity) };
  if (Math.round(time * 100) >= test.target * 100) return { ...c, invitation: { ...result, state: 'offered' } };
  const earned = grantReward(c, v.id, { cash: test.cash });
  if (earned === c) return c;
  return { ...earned, invitation: completeTest(result, 'finished') };
}
