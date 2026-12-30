import type { Invitation, TestId } from '../account/invitation';
import type { CareerState } from '../account/protocol';
import { CARS } from '../physics/params';
import { stageByName } from '../physics/stage';
import { CAR_PRICES } from './career';
import { tierUnlocked } from './championship';
import { grantReward } from './rewards';
import { factoryLoan } from './testDrive';

// Issue a new ID when changing terms. Both are dry, unlimited tests on gravel tyres.
export const TESTS = {
  'brenner-1': { car: 'Brenner 5T Coupé Rally', stage: 'Tollesrud', target: 150, cash: 0 },
  'hoshi-1': { car: 'Hoshi 2.0 4WD Rally', stage: 'Grinsbol', target: 164, cash: 15000 },
} as const;

const offer = (id: TestId): Invitation => ({
  id, version: stageByName(TESTS[id].stage)!.version, state: 'offered', attempts: 0,
});

/** Also catch up an eligible older save. Affordability is checked only when issuing the offer. */
export function invite(c: CareerState): CareerState {
  const car = TESTS['brenner-1'].car;
  if (c.invitation || c.specialClaims?.includes('brenner-1') || !tierUnlocked(c, 4)) return c;
  const invitation = offer('brenner-1');
  // Spending down a balance later cannot trigger another eligibility check.
  if (c.garage[car] || c.money >= CAR_PRICES[car]!) invitation.state = 'ineligible';
  return { ...c, invitation };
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
  return { ...earned, invitation: v.id === 'brenner-1' ? offer('hoshi-1') : { ...result, state: 'finished' } };
}
