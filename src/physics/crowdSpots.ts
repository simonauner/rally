import { generateNotes } from './pacenotes';
import { START_S, type Stage } from './stage';

/** A stretch along the road where spectators stand behind tape. */
export interface CrowdSpot {
  kind: 'start' | 'finish' | 'corner' | 'crest';
  from: number;
  to: number;
  /** The sides of the road they stand on, 1 = left. */
  sides: number[];
  /** How many on each side at most, and how far (m) from the road's edge their tape is. */
  people: number;
  tape: number;
}

/** How loud each kind of crowd cheers next to the one at a crest, and how far off (m) it falls silent. */
const LOUD = { crest: 1, finish: 0.7, start: 0.4, corner: 0.4 };
const HEARD = 120;
/** The crowd at a corner stands on its approach, this far (m) before the corner begins. */
const APPROACH = [40, 6] as const;
/** No other corner may end this near (m) before them: cars slide off after one. */
const SETTLED = 40;
/** At most one corner crowd per this much road, and never two crowds nearer each other (m). */
const PER_CORNER = 1200;
const SPACING = 500;
/** People walk in along the crossing roads: a corner this near one (m) is likelier. */
const WALK = 150;
/** The least share of the ground behind the tape where people must have room and be seen: at a line, and at a corner. */
const ROOM_LINE = 0.15;
const ROOM_CORNER = 0.45;
/** From how far back (m) along the road they must be seen, and how near the trunk a normal tree's boughs hide what is behind. */
const SIGHT = 18;
const BOUGHS = 1.8;

/** The point `off` m outside the road's edge at s m along it, side 1 = left, and the road's heading there. */
export function besideRoad(stage: Stage, s: number, side: number, off: number) {
  const p = stage.poseAt(s);
  const out = side * (stage.widths[Math.min(stage.xs.length - 1, Math.max(0, Math.round(s)))]! / 2 + off);
  return { x: p.x + Math.cos(p.heading) * out, z: p.z - Math.sin(p.heading) * out, heading: p.heading };
}

/** Where there is room for people along a stretch of road. */
export interface Ground {
  /** Whether somebody can stand at (x, z): dry, fairly level ground off every road, clear of trunks, houses and fences. */
  free(x: number, z: number): boolean;
  /** Whether a driver SIGHT m before s sees somebody at (x, z), past the boughs. */
  seen(x: number, z: number, s: number): boolean;
}

export function groundAlong(stage: Stage, from: number, to: number): Ground {
  const mid = stage.poseAt((from + to) / 2);
  const reach = (to - from) / 2 + SIGHT + 20;
  const near = stage.trunks.filter((t) => Math.abs(t.x - mid.x) < reach && Math.abs(t.z - mid.z) < reach);
  const trees = near.filter((t) => !t.hidden);
  return {
    free(x, z) {
      const road = stage.roadAt(x, z);
      if (road.d < road.width / 2 + 4 || stage.waterAt(x, z) !== null || stage.inStream(x, z) || stage.inHouse(x, z, 0.8)) return false;
      const y = stage.heightAt(x, z);
      if (y < road.roadY - 1.5 || y > road.roadY + 4) return false;
      if (Math.hypot(stage.heightAt(x + 0.5, z) - y, stage.heightAt(x, z + 0.5) - y) > 0.35) return false;
      return !near.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 0.8);
    },
    seen(x, z, s) {
      const eye = stage.poseAt(Math.max(0, s - SIGHT));
      const [dx, dz] = [x - eye.x, z - eye.z];
      return !trees.some((t) => {
        const k = Math.min(1, Math.max(0, ((t.x - eye.x) * dx + (t.z - eye.z) * dz) / (dx * dx + dz * dz)));
        return Math.hypot(eye.x + dx * k - t.x, eye.z + dz * k - t.z) < BOUGHS * t.scale;
      });
    },
  };
}

/**
 * Where the crowds stand: along the jump off the crests on the map, at the start and the finish, and at some of the corners, on
 * the inside of the approach, where a car neither slides out, runs wide nor cuts the corner. They stand where there is
 * room among the trees and move nothing, so a stage drives the same with them. None on a loop (the test track).
 */
export function crowdSpots(stage: Stage): CrowdSpot[] {
  if (stage.def.loop) return [];
  const spots: CrowdSpot[] = stage.landmarks
    .filter((lm) => lm.kind === 'crest')
    .map((lm) => ({ kind: 'crest', from: lm.from - 20, to: lm.from + 40, sides: [-1, 1], people: 45, tape: 4.5 }));
  const corners = generateNotes(stage, START_S, stage.finish).filter((n) => n.kind === 'corner');
  // Behind the sponsors' boards. After a corner just before the line, only on its inside.
  const last = corners.at(-1);
  const wide = last && last.end > stage.finish - 35 - SETTLED ? -last.dir! : 0;
  const lines: CrowdSpot[] = [
    { kind: 'start', from: START_S - 14, to: START_S + 26, sides: [-1, 1], people: 16, tape: 5.2 },
    { kind: 'finish', from: stage.finish - 35, to: stage.finish + 15, sides: [-1, 1].filter((side) => side !== wide), people: 24, tape: 5.2 },
  ];
  for (const spot of lines) {
    const sides = spot.sides.filter((side) => roomShare(stage, spot, side) > ROOM_LINE);
    if (sides.length) spots.push({ ...spot, sides });
  }
  const found: { spot: CrowdSpot; score: number }[] = [];
  corners.forEach((n, i) => {
    const [from, to] = [n.s - APPROACH[0], n.s - APPROACH[1]];
    if (n.grade! > 6 || (corners[i - 1]?.end ?? 0) > from - SETTLED) return;
    const spot: CrowdSpot = { kind: 'corner', from, to, sides: [n.dir!], people: 14, tape: 4.5 };
    const room = roomShare(stage, spot, n.dir!);
    const at = stage.poseAt(n.s);
    if (room < ROOM_CORNER) return;
    found.push({ spot, score: 2 * room - n.grade! / 6 + (stage.ways.some((w) => w.points.some((q) => Math.hypot(q.x - at.x, q.z - at.z) < WALK)) ? 0.5 : 0) });
  });
  let left = Math.floor((stage.finish - START_S) / PER_CORNER);
  for (const { spot } of found.sort((a, b) => b.score - a.score)) {
    if (!left) break;
    if (spots.some((o) => spot.from < o.to + SPACING && spot.to > o.from - SPACING)) continue;
    spots.push(spot);
    left--;
  }
  return spots;
}

/** The share of the ground just behind the tape where people have room and are seen from the road. */
function roomShare(stage: Stage, { from, to, tape }: CrowdSpot, side: number): number {
  const ground = groundAlong(stage, from, to);
  let [good, all] = [0, 0];
  for (let s = from; s <= to; s += 2)
    for (const back of [0.8, 2.3, 3.8]) {
      const p = besideRoad(stage, s, side, tape + back);
      all++;
      if (ground.free(p.x, p.z) && ground.seen(p.x, p.z, s)) good++;
    }
  return good / all;
}

/** At s m along the road: how near the nearest crowd is, 1 in the middle of it to 0, and how loud they cheer there, 0-1. */
export function crowdNear(spots: CrowdSpot[], s: number): { near: number; loud: number } {
  let [near, loud] = [0, 0];
  for (const spot of spots) {
    const k = 1 - Math.abs(s - (spot.from + spot.to) / 2) / HEARD;
    near = Math.max(near, k);
    loud = Math.max(loud, k * LOUD[spot.kind]);
  }
  return { near, loud };
}
