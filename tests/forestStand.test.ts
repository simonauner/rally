import assert from 'node:assert/strict';
import { FOREST_ROW, FULL_STAGES, STAGES, START_S, Stage, stageByName } from '../src/physics/stage';
import { TREE_TOP } from '../src/physics/world';
import { loadGround } from '../src/physics/loadGround';
import { canopy } from '../src/physics/real/canopy';
import { crownAt, forestStand, hasStands } from '../src/physics/forestStand';
import { roadside } from '../src/physics/real/forestRoadside';
import { stands } from '../src/physics/real/standData';
import { STAGE_LENGTHS } from '../src/physics/real/lengths';
import { groundKey } from '../src/render/groundCache';

for (const name of ['Grinsbol', 'Rickleån']) {
  const def = stageByName(name)!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  const data = stands[name]!;
  assert.equal(data.length % 32, 0);
  assert.ok((data.length / 32 - 1) * 20 >= stage.finish);
  assert.equal(hasStands({ ...def, id: 'custom' }), false);
  assert.notEqual(groundKey(def), groundKey({ ...def, forest: undefined }));
  const at = (s: number, offset: number) => {
    const p = stage.poseAt(s);
    return forestStand(stage, p.x + offset * Math.cos(p.heading), p.z - offset * Math.sin(p.heading), s);
  };
  assert.equal(at(500, 95), undefined);
  for (let s = 0; s < stage.finish; s += 10) {
    for (const offset of [-80, -50, -20, -10, 10, 20, 50, 80]) {
      const f = at(s, offset);
      if (!f) continue;
      assert.ok(f.height >= 0 && f.height <= 32.000001);
      assert.ok(f.cover >= 0 && f.cover <= 1.000001);
      assert.ok(f.birch >= 0 && f.pine >= 0 && f.birch + f.pine <= 1.000001);
      assert.ok(Math.abs(f.competition) <= 0.5);
    }
  }
  if (name === 'Grinsbol') {
    const renamed = new Stage({ ...def, name: 'Forest control' });
    assert.equal(stage.trunks.length, renamed.trunks.length);
    for (const [i, t] of stage.trunks.entries()) {
      assert.deepEqual(t, renamed.trunks[i]);
      if (t.hidden) continue;
      const hit = stage.roadAt(t.x, t.z);
      assert.ok(hit.d >= hit.width / 2 + 3, 'a trunk encroaches on a road');
    }
    assert.ok(at(1690, 10)!.cover < 0.001);
    assert.ok(at(1710, 10)!.cover > 0.70);
    assert.ok(stage.wooded(1730, 1, 4));
    assert.ok(!stage.wooded(1730, 1, 6), 'the fence limits the field margin');
    assert.ok(at(520, 10)!.birch > 0.7);
    assert.ok(at(2960, 10)!.pine > at(2960, 30)!.pine + 0.15);
  } else {
    assert.equal(crownAt(name, 480, true, 10)?.cover, 0);
    assert.equal(crownAt(name, 500, true, 40), undefined);
    assert.ok(at(480, 10)!.cover < 0.001);
    assert.ok(Math.abs(at(500, 10)!.height - 4) < 0.01);
    assert.ok(at(500, 10)!.young > 0.99);
    const young = stage.trunks.filter(t => {
      if (t.hidden) return false;
      const hit = stage.project(t.x, t.z);
      return hit.side === 1 && hit.d <= 16 && hit.s >= 470 && hit.s < 510;
    });
    assert.ok(young.length > 0);
    for (const t of young) {
      const hit = stage.project(t.x, t.z);
      const f = forestStand(stage, t.x, t.z, hit.s)!;
      assert.ok(t.tall! * TREE_TOP <= Math.max(0.4 * TREE_TOP, f.height * 1.05) + 1e-6);
    }
    assert.ok(at(390, -30)!.birch > at(390, 30)!.birch + 0.3);
  }
}


// Verify coverage up to each splice or finish, including legs not individually playable.
for (const def of [...STAGES, ...FULL_STAGES]) {
  assert.ok(hasStands(def), def.name);
  const strips = def.forestParts ?? [{ part: def.name, from: 0 }];
  if (def.legs) assert.deepEqual(strips.map((strip) => strip.part), def.legs);
  for (const [i, strip] of strips.entries()) {
    const end = strips[i + 1]?.from ?? STAGE_LENGTHS[def.name]! + START_S;
    const data = stands[strip.part]!;
    const fine = roadside[strip.part]!;
    for (const [j, stripData] of canopy[strip.part]!.entries()) {
      assert.equal(stripData.length % 10, 0);
      assert.ok((stripData.length / 10 - 1) * (j ? 5 : 2) >= end - strip.from, strip.part);
      assert.ok(!/[^!$(-{]/.test(stripData), strip.part);
    }
    assert.ok(fine && fine.length % 16 === 0 && (fine.length / 16 - 1) * 10 >= end - strip.from, strip.part);
    assert.ok(data && data.length % 32 === 0 && /[a-z]/.test(data), strip.part);
    assert.ok(end > strip.from && (data.length / 32 - 1) * 20 >= end - strip.from, strip.part);
  }
}

// Compare exact cell centres on both sides after mirroring and crossing a join.
for (const name of ['Åsterud baklänges', 'Näs–Valsfäboda']) {
  const def = stageByName(name)!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  for (const strip of def.forestParts!) {
    const data = stands[strip.part]!;
    for (const side of [0, 1]) {
      let checked = 0;
      for (let row = 1; row < 30; row++) {
        const s = strip.reverseEnd !== undefined ? strip.reverseEnd - row * 20 : strip.from + row * 20;
        const p = stage.poseAt(s);
        const offset = (side === 0 ? 1 : -1) * (strip.reverseEnd !== undefined ? -10 : 10);
        const index = row * 32 + side * 16;
        if (data[index] === '-') continue;
        const f = forestStand(stage, p.x + offset * Math.cos(p.heading), p.z - offset * Math.sin(p.heading), s)!;
        assert.ok(Math.abs(f.birch - (data.charCodeAt(index + 2) - 97) / 25) < 0.002, name);
        const crown = crownAt(strip.part, row * 20, side === 0, 10);
        if (crown) {
          assert.ok(Math.abs(f.cover - crown.cover) < 1e-6, name);
          assert.ok(Math.abs(f.height - crown.height) < 1e-6, name);
          checked++;
          continue;
        }
        const fine = roadside[strip.part]!;
        const p10 = row * 32 + side * 8;
        if (fine[p10] === '!') continue;
        const cover = (fine.charCodeAt(p10) - 40) / 50;
        assert.ok(Math.abs(f.cover - cover) < 0.002, name);
        if (cover) assert.ok(Math.abs(f.height - (fine.charCodeAt(p10 + 1) - 40) * 0.6) < 0.05, name);
        checked++;
      }
      assert.ok(checked > 0, strip.part);
    }
  }
}

// A lake landmark describes a stretch along the road, not the position
// of the waterline. Keep sampled forest on the dry side of the shore.
for (const [name, start, side] of [['Ämten', 342, 1], ['Ytterkolksele', 3642, -1]] as const) {
  const def = stageByName(name)!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  let count = 0;
  for (const t of stage.trunks) {
    if (t.hidden) continue;
    const h = stage.project(t.x, t.z);
    if (h.s < start || h.s > start + 60 || h.side !== side || h.d > 16) continue;
    assert.equal(stage.waterAt(t.x, t.z), null, name);
    if (stage.areaAt(h.s, side)?.lm.kind === 'lake') count++;
  }
  assert.ok(count >= 3, name + ' dry shore has ' + count + ' trees');
}

{
  const def = stageByName('Stor-Jangen')!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  for (const s of [4000, 4300]) {
    assert.equal(stage.areaAt(s, 1)?.lm.kind, 'bog');
    assert.ok(stage.wooded(s, 1, 7), 'surveyed bog margin at ' + s);
  }
}

// Equal areas along a straight road isolate the density response from
// bends, clearings, terrain and all named stage overrides.
{
  const strip = (cover: string) => {
    const stage = new Stage({
      name: 'Forest test', version: '1.0.0', recordsSince: '1.0.0',
      points: Array.from({ length: 101 }, (_, i) => ({ x: 0, z: i * 20, y: 0, width: 5, surface: 'gravel' })),
      forest: cover.repeat(FOREST_ROW - 6) + 'ttaaaa',
    });
    const trees = stage.trunks.filter(t => !t.hidden && t.z >= 50 && t.z <= 1950);
    assert.ok(trees.every(t => Math.abs(t.x) >= 5.5));
    const band = (d: number) => trees.filter(t => Math.abs(t.x) >= d && Math.abs(t.x) < d + 8);
    return { near: band(6), far: band(28) };
  };
  const dense = strip('u'), sparse = strip('d');
  const radius = (trees: typeof dense.near) => trees.reduce((sum, t) => sum + t.r, 0) / trees.length;
  assert.ok(dense.near.length > dense.far.length * 1.15);
  assert.ok(radius(dense.near) < radius(dense.far) * 0.9);
  assert.ok(sparse.near.length < sparse.far.length * 1.25);
  assert.ok(sparse.near.length < dense.near.length * 0.2);
  assert.equal(strip('a').near.length, 0);
}
