/**
 * The checks for some of the stages, run in a worker thread so the stages are checked in parallel (the driver on
 * every stage is most of the physics tests' time). Posts the checks back to tests/stageDrive.test.ts.
 */

import { parentPort, workerData } from 'node:worker_threads';
import { Vector3 } from 'three';
import { generateNotes, NoteCaller } from '../src/physics/pacenotes';
import { groundOf } from '../src/physics/ground';
import { loadGround } from '../src/physics/loadGround';
import { STAGE_LENGTHS } from '../src/physics/real/lengths';
import { bestTyre, DECK_EDGE, FINISH_MARGIN, STAGE_CORRIDOR, START_S, Stage, STREAM_STRAIGHT, type StageDef } from '../src/physics/stage';
import { FULL_STAGES, STAGES } from '../src/physics/stages';
import { TYRE_GRIP, TYRE_NAMES, type SurfaceId } from '../src/physics/surfaces';
import { idle, makeCar, run } from './sim';

export interface StageCheck {
  name: string;
  ok: boolean;
  detail: string;
}

// Every stage: the road doesn't cross itself and a simple driver reaches the finish on the road.
/** How far (m) the game may move a map road's point in smoothing its line, farther than WAY_NEAR m from the stage's road. */
const WAY_MOVED = 5;
const WAY_NEAR = 40;
// Reversed, the surface changes must mirror (within a few metres) the forward direction.
const surfaceChanges = (st: Stage) => st.surfaces.flatMap((x, i) => (i > 0 && x !== st.surfaces[i - 1] ? [[i, st.surfaces[i - 1]!, x] as const] : []));

function checkStage(def: StageDef): StageCheck[] {
  const out: StageCheck[] = [];
  const check = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const stage = new Stage(def);
  if (def.landings) {
    const caller = new NoteCaller(generateNotes(stage, START_S, stage.finish));
    const warnings = [];
    for (let s = START_S; s < stage.finish; s++)
      for (const n of caller.update(s, 30)) if (n.kind === 'warning') warnings.push({ at: s, note: n });
    const loaded = def.landings.filter((l) => l.stacks.length);
    check(`${def.name}: advance warning only for loaded landings`, warnings.length === loaded.length && warnings.every(({ at, note }, i) => {
      const { stacks, side } = loaded[i]!;
      return note.s === stacks[0]![0] && at < note.s && note.speech.sv.includes(side > 0 ? 'till vänster' : 'till höger');
    }), warnings.map(({ note }) => note.speech.sv).join(', '));
    let banks = 0;
    for (const { from, to, side } of def.landings) {
      for (let s = from + 26; s < to - 26; s++) {
        const p = stage.poseAt(s);
        for (let d = 4; d <= 12; d++) {
          const h = stage.roadAt(p.x + side * d * Math.cos(p.heading), p.z - side * d * Math.sin(p.heading));
          if (h.d > h.width / 2) banks++;
        }
      }
    }
    check(`${def.name}: no snowbanks across landings`, banks === 0, `${banks} samples outside the ploughed area`);
  }
  let minSep = Infinity;
  for (let i = 0; i < stage.xs.length; i += 2)
    for (let j = i + 150; j < stage.xs.length; j += 2)
      minSep = Math.min(minSep, Math.hypot(stage.xs[i]! - stage.xs[j]!, stage.zs[i]! - stage.zs[j]!));
  // Real roads can bend tighter than two corridors, as in a hairpin; the terrain is then blended
  // between the road sections. The roads just must not meet.
  // A real stage's finish is START_S + its length there, so the length must match the road: about the runout before its end.
  const length = Math.round(stage.length - (def.runout ?? FINISH_MARGIN) - START_S);
  const known = STAGE_LENGTHS[def.name];
  check(`${def.name}: precomputed length`, known !== undefined && Math.abs(known - length) <= 2, `'${def.name}': ${length} in real/lengths.ts, which has ${known}`);
  check(`${def.name}: road doesn't cross itself`, minSep > STAGE_CORRIDOR, `${stage.length} m long, minimum separation ${minSep.toFixed(0)} m`);
  // The terrain is continuous: no ridges in the corridor, not even on the inside of tight corners and
  // hairpins or at crossing roads. The banks on winter roads give up to about 0.8 m per 2 m. The real ground can be
  // as steep as the hillside (a cut bank reaches about 50 degrees, a rock cut in the 1 m fine ground beside the
  // road over 60), so there it must instead bend no more than a slope does: over 2 m it rises about twice what it does
  // over the first metre, unless there is a step in between.
  const real = def.ground ? groundOf(def.ground) : () => null;
  let step = 0;
  let realStep = 0;
  let fineStep = 0;
  let bend = 0;
  let bendAt = '';
  for (let i = 0; i < stage.xs.length; i += 100)
    for (let a = -40; a <= 40; a += 4)
      for (let b = -40; b <= 40; b += 4) {
        const x = stage.xs[i]! + a;
        const z = stage.zs[i]! + b;
        const hit = { ...stage.project(x, z, STAGE_CORRIDOR) }; // a copy: heightAt reuses the object
        if (hit.d > STAGE_CORRIDOR - 2) continue;
        // A railway bridge's abutments and cutting are walls, and so are a bridge's over a stream as deep as the scan has it.
        if ([...stage.railways, ...stage.streams.filter((r) => r.course)].some((r) => Math.hypot(x - r.x, z - r.z) < 40)) continue;
        const h = stage.heightAt(x, z);
        const s = Math.max(Math.abs(stage.heightAt(x + 2, z) - h), Math.abs(stage.heightAt(x, z + 2) - h));
        if (real(x, z, hit.d, hit.s) === null) step = Math.max(step, s);
        else {
          if (stage.onFineGround(hit.s) && hit.d < hit.width / 2 + 9) fineStep = Math.max(fineStep, s);
          else realStep = Math.max(realStep, s);
          // Beside every road, not only the stage's: a road's ditch or snowbank is meant to bend.
          const road = { ...stage.roadAt(x, z) };
          if (hit.d > hit.width / 2 + 6 && road.d > road.width / 2 + 6) {
            const v = Math.max(
              Math.abs(stage.heightAt(x + 2, z) - 2 * stage.heightAt(x + 1, z) + h),
              Math.abs(stage.heightAt(x, z + 2) - 2 * stage.heightAt(x, z + 1) + h),
            );
            if (v > bend) [bend, bendAt] = [v, ` at ${hit.s.toFixed(0)} m, ${hit.d.toFixed(0)} m out`];
          }
        }
      }
  check(
    `${def.name}: terrain has no ridges`,
    step < 1.5 && realStep < 3 && fineStep < 4 && bend < 1,
    `largest height step ${step.toFixed(2)} m over 2 m (on the real ground ${realStep.toFixed(2)} m, on the fine ${fineStep.toFixed(2)} m, bending ${bend.toFixed(2)} m${bendAt})`,
  );
  // Nor does the ground step where the nearest road changes, at the closed junctions: the 2 m above is too coarse to
  // tell a step from a slope, and one a hand high stops a car dead. Halved down to 1 mm between two points.
  let kerb = 0;
  let kerbAt = '';
  for (const { x: bx, z: bz } of stage.barriers)
    for (let a = -10; a <= 10; a += 0.5)
      for (let b = -10; b <= 10; b += 0.5) {
        const [x, z] = [bx + a, bz + b];
        const way = stage.roadAt(x, z).way;
        for (const [ex, ez] of [[0.5, 0], [0, 0.5]] as const) {
          if (stage.roadAt(x + ex, z + ez).way === way) continue;
          let [lo, hi] = [0, 1];
          for (let n = 0; n < 9; n++) {
            const t = (lo + hi) / 2;
            if (stage.roadAt(x + ex * t, z + ez * t).way === way) lo = t;
            else hi = t;
          }
          const v = Math.abs(stage.groundAt(x + ex * lo, z + ez * lo) - stage.groundAt(x + ex * hi, z + ez * hi));
          if (v > kerb) [kerb, kerbAt] = [v, ` at ${stage.project(x, z).s.toFixed(0)} m`];
        }
      }
  check(`${def.name}: no step in the ground where roads meet`, kerb < 0.05, `largest ${(kerb * 100).toFixed(1)} cm${kerbAt}`);
  // Past the real ground the made-up hills carry on from its edge, without a drop. Only where s is the nearest road.
  let edgeStep = 0;
  for (let s = 20; def.ground && s < stage.length - 20; s += 10) {
    const p = stage.poseAt(s);
    for (const side of [-1, 1]) {
      const at = (d: number) => [p.x + Math.cos(p.heading) * d * side, p.z - Math.sin(p.heading) * d * side] as const;
      if (Math.abs(stage.project(...at(300)).s - s) > 10) continue;
      for (let d = 220; d < 300; d += 10) edgeStep = Math.max(edgeStep, Math.abs(stage.outerHeight(...at(d + 10), s, d + 10).y - stage.outerHeight(...at(d), s, d).y));
    }
  }
  check(`${def.name}: far hills carry on from the real ground`, edgeStep < 12, `largest step ${edgeStep.toFixed(1)} m over 10 m`);
  // A stream's water lies open from its bridge's deck to the corridor's edge, with the road whole above it; along its
  // real course wherever that runs in the corridor clear of the road's embankment.
  for (const r of stage.streams) {
    let dry = 0;
    for (const q of r.course?.points ?? []) {
      const hit = stage.project(q.x, q.z);
      if (hit.d > hit.width / 2 + 1.5 * (hit.roadY - q.y) + 2 && hit.d < STAGE_CORRIDOR - 2 && stage.heightAt(q.x, q.z) > q.y - 0.3) dry++;
    }
    for (const side of r.course ? [] : [-1, 1])
      for (let d = stage.project(r.x, r.z).width / 2 + DECK_EDGE + 0.5; d < STAGE_CORRIDOR - 2; d++) {
        const along = r.bend[side < 0 ? 0 : 1] * Math.max(0, d - STREAM_STRAIGHT);
        if (stage.heightAt(r.x + r.nx * side * d - r.nz * along, r.z + r.nz * side * d + r.nx * along) > stage.crossingY(r, side * d) - 0.3) dry++;
      }
    const drop = Math.abs(stage.heightAt(r.x, r.z) - stage.ys[Math.round(r.s)]!);
    check(`${def.name}: water runs under the bridge at ${r.s} m`, dry === 0 && drop < 0.3, `${dry} ${r.course ? 'points of its course' : 'm'} dry, road ${drop.toFixed(2)} m off its profile`);
  }
  // Just beyond each closure, on the road it closes: off the stage's road, on that road's surface, or another map road's
  // where two leave the stage together. (The hit is reused by surfaceAt, so it is read first.)
  const sideRoads = stage.barriers.filter((r) => {
    const [mx, mz] = [r.x + Math.sin(r.heading) * 3, r.z + Math.cos(r.heading) * 3];
    const hit = stage.project(mx, mz);
    const off = hit.d > hit.width / 2;
    const surface = stage.surfaceAt(mx, mz);
    const roads = stage.ways.filter((w, k) => k === r.way || w.points.some((p) => Math.hypot(p.x - mx, p.z - mz) < w.width / 2 + 1.5));
    return !(off && roads.some((w) => w.surface === surface));
  });
  check(`${def.name}: closed roads have their own surface`, !sideRoads.length, `${stage.barriers.length} closures${sideRoads.length ? `, not at ${sideRoads.map((r) => Math.round(r.s)).join(', ')} m` : ''}`);
  // The arrows on a closure point to the end of it that lies nearer the stage's road on from the junction.
  const arrows = stage.barriers.filter((r) => r.arrow);
  const astray = arrows.filter((r) => {
    const on = stage.poseAt(r.s + 25);
    const [end, other] = [1, -1].map((k) => Math.hypot(r.x + Math.cos(r.yaw) * r.halfWidth * r.arrow * k - on.x, r.z - Math.sin(r.yaw) * r.halfWidth * r.arrow * k - on.z));
    return end! >= other!;
  });
  check(`${def.name}: arrows point the way the stage goes`, !astray.length, `${arrows.length} with arrows${astray.length ? `, wrong at ${astray.map((r) => Math.round(r.s)).join(', ')} m` : ''}`);
  // The roads come from the map and the stage runs over them: most of its length along one (the rest is where it turns
  // between roads, its made-up runout, and where a road was traced from the laser scan that the map lacks); the ways off
  // the stage lie where the map has them; and each closure stands off the stage's road, both its ends.
  if (def.ways?.length) {
    const along = new Uint8Array(stage.xs.length);
    for (const runs of stage.wayAlong) for (const [a, b] of runs) along.fill(1, Math.ceil(a), Math.floor(b) + 1);
    const road = Math.round(stage.length - (def.runout ?? FINISH_MARGIN));
    const share = along.subarray(0, road).reduce((n, v) => n + v, 0) / road;
    const off: string[] = [];
    for (let i = 0, a = -1; i <= road; i++) {
      if (i < road && !along[i]) a = a < 0 ? i : a;
      else if (a >= 0) (i - a >= 100 && off.push(`${a}–${i}`), (a = -1));
    }
    // Stretches redrawn from the laser scan where the map has no road, or another one (tools/stages/README.md: Bäck,
    // Bygdsiljum and Vännäs) are listed; a stage far off the map's roads has lost them (its fit or its data).
    check(`${def.name}: the stage runs over the map's roads`, share > 0.6, `${(share * 100).toFixed(1)} % along a road on the map${off.length ? `; off them for 100 m or more at ${off.join(', ')} m` : ''}`);
    // Away from the stage, each of the map's points lies on its way in the game, which smooths out the map's zig-zags of
    // a few metres but follows its roads. Near the stage a way may run along its road, and eases back to its own line.
    const segDist = (q: { x: number; z: number }, line: { x: number; z: number }[]) =>
      line.slice(1).reduce((m, b, i) => {
        const a = line[i]!, vx = b.x - a.x, vz = b.z - a.z, t = Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.z - a.z) * vz) / (vx * vx + vz * vz || 1)));
        return Math.min(m, Math.hypot(a.x + vx * t - q.x, a.z + vz * t - q.z));
      }, Infinity);
    let worst = 0;
    const moved = def.ways.reduce((n, w, k) => {
      const line = stage.ways[k]!.points;
      return n + w.points.filter((q) => {
        const h = stage.project(q.x, q.z);
        if (h.d <= h.width / 2 + WAY_NEAR) return false;
        const d = segDist(q, line);
        worst = Math.max(worst, d);
        return d > WAY_MOVED;
      }).length;
    }, 0);
    check(`${def.name}: the map's roads lie where the map has them`, moved === 0, `${moved} points more than ${WAY_MOVED} m off their road, of ${def.ways.reduce((n, w) => n + w.points.length, 0)}; the farthest ${worst.toFixed(1)} m`);
    // Past the stage's ends every road is closed, across its line.
    const onRoad = stage.barriers.filter((r) => {
      const s = stage.project(r.x, r.z).s;
      return s > 1 && s < stage.length - 1 && [-1, 1].some((k) => {
        const h = stage.project(r.x + Math.cos(r.yaw) * r.halfWidth * k, r.z - Math.sin(r.yaw) * r.halfWidth * k);
        return h.d < h.width / 2;
      });
    });
    check(`${def.name}: closures off the stage's road`, !onRoad.length, `${stage.barriers.length} closures${onRoad.length ? `, on the road at ${onRoad.map((r) => Math.round(r.s)).join(', ')} m` : ''}`);
  }
  // The real buildings stand off the road with their corners, and no tree grows inside one.
  const houses = stage.props.filter((p) => p.hl !== undefined);
  const corners = houses.flatMap((p) =>
    [-1, 1].flatMap((u) => [-1, 1].map((v) => ({ x: p.x + u * p.hl! * Math.cos(p.yaw) + v * p.hd! * Math.sin(p.yaw), z: p.z - u * p.hl! * Math.sin(p.yaw) + v * p.hd! * Math.cos(p.yaw) }))),
  );
  const onRoad = corners.filter((c) => {
    const h = stage.project(c.x, c.z);
    return h.d < h.width / 2 + 1;
  }).length;
  const treeInHouse = stage.trunks.filter((t) => !t.hidden && houses.some((p) => Math.hypot(t.x - p.x, t.z - p.z) < Math.min(p.hl!, p.hd!))).length;
  check(`${def.name}: buildings off the road, no trees in them`, onRoad === 0 && treeInHouse === 0, `${houses.length} buildings, ${onRoad} corners on the road, ${treeInHouse} trees inside`);

  // The hand-drawn rocks and stumps (real/hazards.ts) stand off the road and the crossing roads, as the editor places them.
  const rocks = stage.props.filter((p) => p.kind === 'rock' || p.kind === 'stump');
  const rocksOnRoad = rocks.filter((p) => {
    const road = stage.roadAt(p.x, p.z);
    return road.d - road.width / 2 - p.trunk!.r < 0.25;
  }).length;
  check(`${def.name}: rocks off the road`, rocksOnRoad === 0, `${rocks.length} rocks and stumps, ${rocksOnRoad} on a road`);

  const fwdDef = STAGES.find((x) => def.name === `${x.name} baklänges`);
  if (fwdDef) {
    const fwd = new Stage(fwdDef);
    const back = surfaceChanges(stage);
    const ahead = surfaceChanges(fwd).reverse();
    const mirrored = back.length === ahead.length && back.every(([i, from, to], k) => Math.abs(i - (fwd.length - ahead[k]![0])) < 4 && from === ahead[k]![2] && to === ahead[k]![1]);
    check(`${def.name}: surface mirrored`, mirrored, back.map(([i, , to]) => `${to}@${i}`).join(' '));
  }

  // A long run joins stages the driver already finishes one by one; driving it again doubled the test time.
  // One driven only whole has no such stages, so it is driven.
  if (FULL_STAGES.includes(def) && def.legs!.every((leg) => STAGES.some((s) => s.name === leg))) return out;

  const tyre = bestTyre(def);
  const car = makeCar(stage, tyre);
  // Lower speed where grip is worse, like a driver adapting to the surface.
  const gripK = (surf: SurfaceId) => Math.sqrt(TYRE_GRIP[tyre][surf] / TYRE_GRIP.gravel.gravel);
  const p0 = stage.poseAt(START_S - 8);
  car.reset(p0.x, p0.z, p0.heading, 0);
  const finish = stage.finish;
  let maxOver = 0;
  let time = NaN;
  // The test driver averages at least 10 m/s, so the stage length gives an upper bound on the time.
  const maxTime = Math.max(200, finish / 10);
  run(car, maxTime + 50, (t, c) => {
    const hit = stage.project(c.pos.x, c.pos.z);
    if (Number.isNaN(time) && hit.s >= finish) time = t;
    if (!Number.isNaN(time)) return { ...idle, brake: 1 };
    maxOver = Math.max(maxOver, hit.d - hit.width / 2);
    const look = stage.poseAt(hit.s + 6 + c.speed * 0.6);
    const f = new Vector3(0, 0, 1).applyQuaternion(c.quat);
    const err = Math.atan2(look.x - c.pos.x, look.z - c.pos.z) - Math.atan2(f.x, f.z);
    const turnAt = (at: number) => {
      const a = stage.poseAt(at).heading;
      const b = stage.poseAt(at + 30).heading;
      return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    };
    const turn = turnAt(hit.s + 10);
    // Hairpins (over about 90° in 30 m) are taken at a crawl, otherwise never below 8 m/s. Before a hairpin
    // the driver brakes in time, up to 80 m ahead (about 3 m/s²); other corners it sees 10–40 m ahead.
    let hairpin = Infinity;
    for (let d = 10; d <= 80; d += 10) if (turnAt(hit.s + 10 + d) > 1.5) hairpin = Math.min(hairpin, Math.sqrt(25 + 6 * d));
    const target = Math.min(hairpin, Math.max(turn > 1.5 ? 5 : 8, 24 - turn * 18)) * gripK(hit.surface);
    return {
      ...idle,
      steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 4)),
      throttle: c.forwardSpeed < target ? 1 : 0,
      brake: c.forwardSpeed > target + 2 ? 0.6 : 0,
    };
  });
  // In a hairpin on snow the driver slides wide at walking pace until the bank catches the car, further up it the
  // higher the car stands: the Kvarn gets 1.3 m past the edge in Hösjöälven's.
  check(`${def.name}: driver reaches the finish on the road`, time > 60 && time < maxTime && maxOver < 1.5, `${TYRE_NAMES[tyre]}, ${Number.isNaN(time) ? 'not reached' : time.toFixed(1) + ' s'}, at most ${maxOver.toFixed(2)} m past the edge`);
  return out;
}

const names: string[] = workerData;
// Each stage on its real ground, where it has some.
const defs = names.map((n) => [...STAGES, ...FULL_STAGES].find((d) => d.name === n)!);
void Promise.all(defs.map((d) => loadGround(d.ground))).then(() => parentPort!.postMessage(defs.map(checkStage)));
