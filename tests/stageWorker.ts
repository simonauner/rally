/**
 * The checks for some of the stages, run in a worker thread so the stages are checked in parallel (the driver on
 * every stage is most of the physics tests' time). Posts the checks back to tests/stageDrive.test.ts.
 */

import { parentPort, workerData } from 'node:worker_threads';
import { Vector3 } from 'three';
import { RunoutDriver } from '../src/physics/autopilot';
import { groundOf, loadGround } from '../src/physics/ground';
import { STAGE_LENGTHS } from '../src/physics/real/lengths';
import { bestTyre, DECK_EDGE, FINISH_MARGIN, FULL_STAGES, STAGE_CORRIDOR, START_S, Stage, STAGES, STREAM_STRAIGHT, type StageDef } from '../src/physics/stage';
import { TYRE_GRIP, TYRE_NAMES, type SurfaceId } from '../src/physics/surfaces';
import { idle, makeCar, run } from './sim';

export interface StageCheck {
  name: string;
  ok: boolean;
  detail: string;
}

// Every stage: the road doesn't cross itself and a simple driver reaches the finish on the road.
// Reversed, the surface changes must mirror (within a few metres) the forward direction.
const surfaceChanges = (st: Stage) => st.surfaces.flatMap((x, i) => (i > 0 && x !== st.surfaces[i - 1] ? [[i, st.surfaces[i - 1]!, x] as const] : []));

function checkStage(def: StageDef): StageCheck[] {
  const out: StageCheck[] = [];
  const check = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const stage = new Stage(def);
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
          if (hit.d > hit.width / 2 + 6) {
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
  const sideRoads = (def.spurs ?? []).every((sp) => {
    // The middle of its first segment, but at least 12 m along it: the road behind the start can begin with a short one.
    const [a, b] = sp.points as [{ x: number; z: number }, { x: number; z: number }];
    const t = Math.max(0.5, Math.min(1, 12 / Math.hypot(b.x - a.x, b.z - a.z)));
    const mx = a.x + (b.x - a.x) * t;
    const mz = a.z + (b.z - a.z) * t;
    // Off the stage's road: a crossing road as wide as its map road can meet the stage at a sharp angle. (The hit is
    // reused by surfaceAt, so it is read first.)
    const hit = stage.project(mx, mz);
    const off = hit.d > hit.width / 2;
    return stage.surfaceAt(mx, mz) === sp.surface && off;
  });
  check(`${def.name}: crossing roads have their own surface`, sideRoads, `${def.spurs?.length ?? 0} roads`);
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
  let runout: RunoutDriver | null = null;
  // The test driver averages at least 10 m/s, so the stage length gives an upper bound on the time.
  const maxTime = Math.max(200, finish / 10);
  run(car, maxTime + 50, (t, c) => {
    const hit = stage.project(c.pos.x, c.pos.z);
    if (Number.isNaN(time) && hit.s >= finish) time = t;
    if (!Number.isNaN(time)) return (runout ??= new RunoutDriver(stage, c)).input(c);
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
