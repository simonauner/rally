import assert from 'node:assert/strict';
import { generateNotes } from '../src/physics/pacenotes';
import { loadGround } from '../src/physics/loadGround';
import { GROUND_FILES } from '../src/physics/real/ground';
import { ROAD_PROFILES } from '../src/physics/real/profiles';
import { Stage, START_S } from '../src/physics/stage';
import { FULL_STAGES, STAGES } from '../src/physics/stages';

const routes = [...STAGES, ...FULL_STAGES].filter((def) => !def.ground?.some((p) => GROUND_FILES[p.part] === 'andersvattnet'));
assert.deepEqual(Object.keys(ROAD_PROFILES).sort(), routes.map((def) => def.name).sort());
for (const def of routes) {
  assert.ok(def.profile, def.name);
  await loadGround(def.ground);
  const old = new Stage({ ...def, profile: undefined });
  const stage = new Stage(def);
  assert.equal(stage.finish, old.finish);
  assert.deepEqual(stage.xs, old.xs);
  assert.deepEqual(stage.zs, old.zs);
  assert.deepEqual(stage.widths, old.widths);
  assert.deepEqual(stage.surfaces, old.surfaces);
  const decks = stage.landmarks.filter((l) => l.kind === 'bridge' || l.kind === 'railway');
  if (def.name === 'Kråksten–Olofslund') {
    const bridge = decks.find((l) => Math.abs(l.from - 16718) < 10)!;
    const approach = generateNotes(stage, START_S, stage.finish).filter((n) => n.kind === 'crest' && n.s >= bridge.from - 310 && n.s < bridge.from);
    assert.equal(approach.length, 1);
    assert.ok(bridge.from - approach[0]!.s < 50);
  }
  if (def.name === 'Larssäter') {
    const jump = generateNotes(stage, START_S, stage.finish).find((n) => n.kind === 'jump');
    assert.ok(jump && Math.abs(jump.s - 2023) < 5);
  }
  let peak = 0;
  for (let i = 1; i < stage.ys.length; i++) {
    const delta = Math.abs(stage.ys[i]! - old.ys[i]!);
    peak = Math.max(peak, delta);
    if (i <= 60 || i >= stage.finish || decks.some((l) => Math.abs(i - l.from) <= 7)) assert.equal(delta, 0, def.name + ' at ' + i);
    const grade = Math.abs(stage.ys[i]! - stage.ys[i - 1]!);
    assert.ok(grade <= Math.max(0.12, Math.abs(old.ys[i]! - old.ys[i - 1]!)) + 1e-8, def.name + ' grade at ' + i);
  }
  assert.ok(peak > 0 && peak <= 0.450001, def.name);
}
console.log('Checked road profiles on', routes.length, 'routes');
