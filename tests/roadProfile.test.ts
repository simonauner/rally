import assert from 'node:assert/strict';
import { generateNotes } from '../src/physics/pacenotes';
import { loadGround } from '../src/physics/loadGround';
import { GROUND_FILES } from '../src/physics/real/ground';
import { ROAD_PROFILES } from '../src/physics/real/profiles';
import { FULL_STAGES, Stage, STAGES, START_S } from '../src/physics/stage';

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
  if (def.name === 'Öknaby–Solberga') {
    // The farm loop joins the side road at both ends, with just one closure on D 680.
    assert.equal(stage.barriers.filter(b => Math.abs(b.s - 312) < 10).length, 1);
    assert.ok(stage.props.some(p => p.id === 429748055 && p.kind === 'barn'));
    for (const s of [302, 550, 2100, 3500]) assert.equal(stage.widths[s], 4);
  }
  if (def.name === 'Botten' || def.name === 'Botten–Rannsjön') {
    const entrance = stage.barriers.find(b => Math.abs(b.s - 168) < 5);
    assert.ok(entrance);
    assert.equal(stage.ways[entrance.way]!.width, 3);
    const boards = stage.props.filter(p => p.boardSpan);
    assert.equal(boards.length, 5);
    for (const p of boards) {
      const h = stage.project(p.x, p.z);
      assert.ok(p.trunk && h.side === -1 && h.d > h.width / 2 && h.s < entrance.s - 3);
    }
    assert.equal(stage.props.filter(p => p.id === 900000001152).length, 1);
  }
  if (def.name === 'Tollesrud' || def.name === 'Grinsbol–Åsterud') {
    const rails = stage.props.filter(p => p.beam);
    assert.equal(rails.filter(p => p.beam!.last).length, 3);
    assert.ok(rails.every(p => !p.beam!.raised));
    assert.ok(stage.props.some(p => p.wall?.dry));
    if (def.name === 'Tollesrud') {
      const hits = rails.map(p => stage.project(p.x, p.z));
      const sides = (at: number) => new Set(hits.filter(h => Math.abs(h.s - at) < 3).map(h => h.side));
      assert.deepEqual(sides(3815), new Set([-1]));
      assert.deepEqual(sides(4065), new Set([-1, 1]));
      assert.deepEqual(sides(4085), new Set([1]));
      assert.ok(stage.props.filter(p => p.wall?.dry).every(p => stage.project(p.x, p.z).side === -1));
    }
  }
  if (def.name === 'Ämten' || def.name === 'Södra Hulteby–Lungsund') {
    const poles = stage.distributionLines.flat();
    assert.equal(poles.length, 6);
    for (const p of poles) {
      const h = stage.roadAt(p.x, p.z);
      assert.ok(h.d > h.width / 2, def.name);
      assert.ok(stage.trunks.some(t => t.hidden && t.x === p.x && t.z === p.z));
    }
  }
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

{
  // Surveyed watercourses stay under the embankment, without a bridge call or automatic rails.
  const pipes: Record<string, number[]> = {
    'Flarkån': [1366], 'Flarkån baklänges': [3918], 'Storberget–Flarkån': [16705],
    'Granlundsberget': [1789, 3655], 'Hössjö–Kallhöge': [11203, 13066],
    'Norenberg–Sten': [12389], 'Grönlund–Backarna': [4142], 'Stora-Åsa': [5041],
    'Botvidstorp–Gullarsbo': [4591, 5502, 7723], 'Nya Larsbo': [3428], Niklasdamm: [727],
  };
  for (const [name, crossings] of Object.entries(pipes)) {
    const def = [...STAGES, ...FULL_STAGES].find(d => d.name === name)!;
    await loadGround(def.ground);
    const stage = new Stage(def);
    const decks = stage.landmarks.filter(l => l.kind === 'bridge' || l.kind === 'railway');
    const notes = generateNotes(stage, START_S, stage.finish);
    if (name === 'Storberget–Flarkån') {
      assert.ok(decks.some(l => Math.abs(l.from - 8468) < 2), name);
    }
    for (const s of crossings) {
      assert.ok(stage.landmarks.some(l => l.kind === 'culvert' && Math.abs(l.from - s) < 10), def.name);
      assert.ok(stage.courses.some(c => c.bed < 1 && c.points.some(p => Math.abs(stage.project(p.x, p.z).s - s) < 30)), def.name);
      assert.ok(!decks.some(d => Math.abs(d.from - s) < 30), def.name);
      assert.ok(!stage.props.some(p => p.kind === 'rail' && !p.beam && Math.abs(stage.project(p.x, p.z).s - s) < 30));
      assert.ok(!notes.some(n => n.kind === 'bridge' && Math.abs(n.s - s) < 30));
    }
  }
}

// A mapped barrier stays on its bank when the road is reversed or ploughed.
{
  const forward = STAGES.find(d => d.name === 'Ytterkolksele')!;
  const winter = FULL_STAGES.find(d => d.name === 'Pengfors–Mjösjö')!;
  const reverse = { ...forward, points: [...forward.points].reverse(), profile: undefined };
  let reference: number[][] | undefined;
  const sides: number[] = [];
  for (const def of [forward, reverse, winter]) {
    await loadGround(def.ground);
    const stage = new Stage(def);
    const beams = stage.props.filter(p => p.beam);
    const coords = beams.map(p => [p.x, p.z, p.yaw]);
    if (reference) assert.deepEqual(coords, reference);
    else reference = coords;
    const contacts = stage.trunks.filter(t => t.hidden && t.line !== undefined);
    if (def !== reverse) {
      const hits = beams.map(p => stage.project(p.x, p.z));
      for (const [at, side] of [[1055, 1], [1180, 1], [1180, -1], [3255, -1], [3310, -1], [3622, -1], [4635, -1]] as const) {
        assert.ok(hits.some(h => Math.abs(h.s - at) < 2 && h.side === side), def.name + ' at ' + at);
      }
      assert.ok(!hits.some(h => Math.abs(h.s - 3292) < 3));
    }
    for (const [i, p] of beams.entries()) {
      const h = stage.project(p.x, p.z);
      if (def === forward) sides.push(h.side);
      assert.equal(h.side, def === reverse ? -sides[i]! : sides[i]);
      assert.ok(h.d > h.width / 2 + 0.3);
      assert.ok(contacts.some(t => t.x === p.x && t.z === p.z && t.line === p.yaw));
    }
  }
}

// Both banks of a mapped bridge have continuous beams. Only the deck has
// a top rail. The collision line must not dip into the stream in winter.
for (const pair of [
  ['Vikmanstorp', 'Vikmanstorp–Vinsätter'],
  ['Niklasdamm', 'Niklasdamm–Broby'],
  ['Västerbäck', 'Sarsjön–Fällfors'],
  ['Norenberg–Sten'],
  ['Hösjöälven'], ['Storberget–Flarkån'],
  ['Grubberget'], ['Lustigkulla–Ristråsk'],
]) {
  let reference: number[][] | undefined;
  for (const name of pair) {
    const def = [...STAGES, ...FULL_STAGES].find(d => d.name === name)!;
    await loadGround(def.ground);
    const stage = new Stage(def);
    const beams = stage.props.filter(p => p.beam);
    // Only the first crossing on Sarsjön–Fällfors is shared with Västerbäck.
    const shared = name === 'Sarsjön–Fällfors'
      ? beams.filter(p => Math.abs(stage.project(p.x, p.z).s - stage.streams[0]!.s) < 40)
      : beams;
    const coords = shared.map(p => [p.x, p.z, p.yaw]);
    if (reference) assert.deepEqual(coords, reference);
    else reference = coords;
    const contacts = stage.trunks.filter(t => t.hidden && t.line !== undefined);
    for (const p of beams) {
      const h = stage.project(p.x, p.z);
      assert.ok(h.d > h.width / 2 + 0.2, name);
      assert.ok(Math.abs(h.roadY - p.y) < 0.6 && Math.abs(p.beam!.rise) < 0.4, name);
      assert.ok(contacts.some(t => t.x === p.x && t.z === p.z && t.line === p.yaw), name);
    }
    assert.equal(beams.filter(p => p.beam!.last).length, name === 'Norenberg–Sten' || name === 'Sarsjön–Fällfors' ? 4 : 2);
    if (name === 'Norenberg–Sten') {
      for (const side of [-1, 1]) {
        const onBank = beams.filter(p => stage.project(p.x, p.z).side === side);
        const deck = onBank.filter(p => p.beam!.raised).map(p => stage.project(p.x, p.z).s);
        assert.ok(Math.min(...deck) < 3775 && Math.max(...deck) > 3783);
        assert.ok(deck.every(s => s >= 3773 && s <= 3785));
        assert.equal(onBank.some(p => Math.abs(stage.project(p.x, p.z).s - 3820) < 2), side === 1);
      }
      for (const [s, side] of [[3265, 1], [16555, -1]] as const) {
        const near = beams.map(p => stage.project(p.x, p.z)).filter(h => Math.abs(h.s - s) < 5);
        assert.ok(near.length > 4 && near.every(h => h.side === side));
      }
      continue;
    }
    if (name.startsWith('Vikmanstorp')) {
      const wall = stage.props.filter(p => p.wall);
      assert.ok(wall.length > 0);
      for (const p of wall) {
        const h = stage.project(p.x, p.z);
        assert.ok(h.side === -1 && h.d > h.width / 2 + 0.8 && h.s + p.wall!.length / 2 < 2243);
        assert.ok(contacts.some(t => t.line === p.yaw && Math.hypot(t.x - p.x, t.z - p.z) < 0.25));
      }
    }
    const culvert = name.startsWith('Niklasdamm');
    if (culvert) assert.equal(stage.streams.length, 0);
    const centres = culvert ? [727] : stage.streams.map(r => r.s);
    assert.equal(centres.length, name === 'Sarsjön–Fällfors' ? 2 : 1, name);
    for (const centre of centres) {
      const local = beams.filter(p => Math.abs(stage.project(p.x, p.z).s - centre) < 40);
      assert.equal(local.filter(p => p.beam!.deckEnd).length, 2);
      assert.ok(!stage.props.some(p => p.kind === 'rail' && !p.beam && Math.abs(stage.project(p.x, p.z).s - centre) < 30));
      for (const side of [-1, 1]) {
        const offsets = local.filter(p => stage.project(p.x, p.z).side === side).map(p => {
          const offset = stage.project(p.x, p.z).s - centre;
          assert.equal(p.beam!.raised, Math.abs(offset) < 7);
          return offset;
        }).sort((a, b) => a - b);
        assert.ok(offsets[0]! < -25 && offsets.at(-1)! > 25);
        assert.ok(offsets.every((s, i) => !i || s - offsets[i - 1]! < 2));
      }
    }
  }
}
