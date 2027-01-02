import * as THREE from 'three/webgpu';
import { attribute, color, diffuseColor, float, fwidth, max, mix, mx_noise_float, positionWorld, reflectVector, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { sceneTime } from './sceneTime';
import { POLE_OFFSET, BRIDGE_SPAN, DECK_EDGE, HOUSE_SIZE, RAIL_REACH, RAIL_SPAN, STAGE_CORRIDOR, STREAM_STRAIGHT, type Crossing, type Prop, type Stage } from '../physics/stage';
import type { Landscape } from './groundCache';
import type { StageProfile } from './stageProfile';
import { rng } from '../physics/rng';
import { TREE_TOP } from '../physics/world';
import { BALE_RADIUS, FENCE_POST } from '../physics/barriers';
import balePicture from '../assets/bale.webp';
import { bale } from './models/bale';
import { picturedGeometry } from './models/model';
import { schlick, skyAt, sunDirection } from './lighting';
import { buildHouses, houseLook, type HouseLook } from './houses';
import { farLean, farMirror } from './realLook';
import { buildRuins } from './ruins';
import { sunColor, sunDisc } from './sunRays';
import { COLORS } from './terrain';
import { MOSS, stone, stoned } from './stones';
import { pine, treeMaterial } from './trees';

const FALU_RED = 0x8b2b1f;
const WHITE = 0xf2efe6;

/** Prism with a triangular gable: width 1 in x, height 1, length 1 in z, bottom at y = 0. */
function gable(): THREE.BufferGeometry {
  const v = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5, -0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, 0.5];
  const f = [0, 2, 1, 3, 5, 4, 0, 3, 4, 0, 4, 2, 1, 2, 4, 1, 4, 5, 0, 1, 5, 0, 5, 3];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(f);
  const out = g.toNonIndexed();
  out.computeVertexNormals();
  return out;
}

/** Instances of a geometry, one per matrix. */
export function instances(geo: THREE.BufferGeometry, color: number, mats: THREE.Matrix4[], shadow = true): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial({ color }), Math.max(1, mats.length));
  mats.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.count = mats.length;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The hand-drawn obstacles (real/hazards.ts): a boulder about 1 m wide and tall at scale 1 and a sawn stump, standing on
 * y = 0, and the silage bale (also the fields'), centred. The stump keeps its wood colour in winter, so it shows against the snow.
 */
export const HAZARD_LOOK = {
  rock: [new THREE.DodecahedronGeometry(0.5, 0).translate(0, 0.5, 0), 0x8c8880],
  stump: [new THREE.CylinderGeometry(0.28, 0.33, 0.45, 7).translate(0, 0.22, 0), 0x9a7c58],
  bale: [picturedGeometry(bale), 0xffffff],
} as const satisfies Record<string, [THREE.BufferGeometry, number]>;

/**
 * Where a hand-drawn obstacle of radius r and height top above the ground stands: a rock or stump as wide and tall as
 * its collision post, a little sunk so it sits in a slope; a bale lying on its side as in the fields.
 */
export function hazardMatrix(kind: 'rock' | 'stump' | 'bale', x: number, y: number, z: number, r: number, top: number, yaw: number): THREE.Matrix4 {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  if (kind === 'bale') return new THREE.Matrix4().compose(new THREE.Vector3(x, y + BALE_RADIUS, z), turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)), new THREE.Vector3(1, 1, 1));
  return kind === 'rock'
    ? new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.1, z), turn, new THREE.Vector3(r * 2.2, top + 0.1, r * 1.8))
    : new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.05, z), turn, new THREE.Vector3(r / 0.3, (top + 0.05) / 0.45, r / 0.3));
}

const up = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
/** Local +x faces the road. Sample the bank on both sides of the masonry,
 * keeping the toe buried and the crown just above the upper tread. */
export function wallSection(stage: Stage, p: Prop, along: number) {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const x = p.x + along * s, z = p.z + along * c;
  const toe = stage.heightAt(x + c * 0.3, z - s * 0.3) - 0.15;
  const bank = stage.heightAt(x - c * 0.46, z + s * 0.46);
  if (p.wall?.dry) return { x, z, foot: Math.min(toe, bank - 0.12), crown: stage.heightAt(x, z) + 0.57 };
  const crown = Math.max(toe + 0.45, Math.min(toe + 1.25, bank + 0.05));
  // Bury surplus courses where the slope eases instead of flattening the stones.
  return { x, z, foot: Math.min(toe, crown - 0.91), crown };
}

/** Matrix for a part in the prop's frame: offset (x, y, z) locally, rotated by yaw and an optional extra rotation. */
function part(p: Prop, x: number, y: number, z: number, sx: number, sy: number, sz: number, extra?: THREE.Quaternion) {
  q.setFromAxisAngle(up, p.yaw);
  pos.set(x, y, z).applyQuaternion(q).add(new THREE.Vector3(p.x, p.y, p.z));
  if (extra) q.multiply(extra);
  return new THREE.Matrix4().compose(pos, q, scl.set(sx, sy, sz));
}

/**
 * Lakes and streams: dark, as the light goes down into the depth and little comes back, so what the water mirrors
 * shows even looking down into it; in winter clear black ice, the dark water showing through.
 */
export const waterColor = (stage: Stage) => (stage.def.winter ? 0x2c5468 : 0x1f3c44);

/** How much water mirrors looking straight down into it. */
export const WATER_F0 = 0.02;
/**
 * How much of the sky and trees open water shows looking straight down into it. Real water mirrors only WATER_F0
 * there, but next to its dark depth that is as bright as the water itself; a toon shade needs more to show it.
 */
const MIRROR = 0.4;
/** The same for ice, which is rough on a small scale: it shows the sky only faintly and blurred, the dark depth showing through. */
const ICE_MIRROR = 0.03;
/** The most ice mirrors even seen at a slant: it stays a dark, dull sheet, not a water surface. */
const ICE_MIRROR_MAX = 0.08;
/** The green of the forest the water mirrors, lit as the water is, so the trees follow the light; in winter dark spruces in snow. */
const MIRRORED_TREES = vec3(0.07, 0.16, 0.05);
const MIRRORED_WINTER_TREES = vec3(0.025, 0.04, 0.035);
/**
 * The mirrored treeline's height (sine of its angle above the horizon): the forest round a pond or stream reaches high;
 * across a lake, which reaches to the horizon, the far shore is a thin dark line.
 */
const TREELINE = 0.2;
/**
 * A lake's treeline, per point of its water: as high as the trees behind it stand seen from there, looking away from
 * the road, averaged over the view; low across open water or an open shore. Those are the corridor's trees and the
 * forest beyond the corridor of other parts of the road (render/stage.ts), which grows none on a lake's own side: as
 * tall as the laser data's tallest trees, most a little lower, or this tall (m) without data, out to EDGE_FOREST m from
 * the road.
 */
const SHORE_TREES = 10;
const EDGE_FOREST = 240;
const LOW_TREELINE = 0.03;
/**
 * How far a lake's water sees trees (m), in how many directions across its view it looks for them, how far to either
 * side (rad), and from how far back along the road (m) it is seen: by a driver looking ahead and out over it.
 */
const SHORE_SIGHT = 300;
const SHORE_VIEWS = 6;
const SHORE_SPREAD = 0.6;
const SHORE_SEEN_FROM = 30;
/** How far out from the road the lake band's columns lie (m) beyond its near edge: denser near, where trees are. */
const LAKE_COLUMNS = [STAGE_CORRIDOR + 10, 80, 110, 150, 200, 270, 400];
/** How far out from the road a lake's water reaches (m): to the edge of the outer terrain (render/stage.ts). */
const LAKE_REACH = 1600;
/** How long a map lake's triangles are at most (m) where they lie within LAKE_FINE_NEAR m of the road. */
const LAKE_FINE = 40;
const LAKE_FINE_NEAR = 600;
/** How much the fog hides the mirrored trees, as if they stood 100 m away. */
const treeHaze = uniform(0).onRenderUpdate(({ scene }) => {
  const fog = scene?.fog as THREE.Fog | null | undefined;
  return fog ? THREE.MathUtils.smoothstep(100, fog.near, fog.far) : 0;
});

/** A thin line where the noise `n` passes 0, `w` wide in the noise's own measure, fading out where it is thinner than a pixel. */
function crack(n: THREE.Node<'float'>, w: number): THREE.Node<'float'> {
  const pixel = fwidth(n);
  return smoothstep(0, pixel.add(w), n.abs()).oneMinus().mul(float(w).div(pixel.add(1e-5)).min(1));
}

/** How white the ice is (0–1) from what lies on and in it: drifts of snow, long cracks with finer ones between, and air bubbles. */
function frost(): THREE.Node<'float'> {
  const p = positionWorld.xz;
  // Squeezed across and stretched along one direction, the noise's lines run nearly straight.
  const along = (turn: number, scale: number) => mx_noise_float(vec2(p.x.mul(Math.cos(turn)).add(p.y.mul(Math.sin(turn))).mul(scale), p.y.mul(Math.cos(turn)).sub(p.x.mul(Math.sin(turn))).mul(scale * 0.12)).add(turn * 20));
  const drifts = smoothstep(0.24, 0.26, mx_noise_float(p.mul(vec2(0.035, 0.06))).add(mx_noise_float(p.mul(0.4)).mul(0.12)));
  const cracks = max(crack(along(0.5, 0.06), 0.009), max(crack(along(2, 0.05), 0.007), crack(along(2.7, 0.15), 0.01).mul(0.6)));
  const bubbles = smoothstep(0.62, 0.7, mx_noise_float(p.mul(5))).mul(smoothstep(0.1, 0.4, fwidth(p.x.mul(5))).oneMinus()).mul(0.5);
  return max(drifts, max(cracks, bubbles));
}

/**
 * Water that mirrors the sky over a treeline: open, its edge broken by ripples, or black ice with snow and cracks on it.
 * `water` is 0 where the mesh is something else. Its normals point straight up, also where a stream falls, or the
 * mirrored treeline jumps where the slope changes.
 */
class WaterMaterial extends THREE.MeshToonNodeMaterial {
  private readonly frost: THREE.Node<'float'> | null;

  constructor(
    params: THREE.MeshToonMaterialParameters,
    private readonly water: THREE.Node<'float'>,
    ice: boolean,
    private readonly treeline: THREE.Node<'float'>,
  ) {
    super(params);
    this.frost = ice ? frost().mul(water) : null;
  }

  /** Ice and open water are different shaders, which three.js would otherwise share. */
  override customProgramCacheKey(): string {
    return `${super.customProgramCacheKey()}${this.frost ? 'ice' : ''}`;
  }

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    if (this.frost) diffuseColor.rgb.assign(mix(diffuseColor.rgb, color(0xf1f4f6), this.frost));
  }

  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<'vec4'>) {
    // shortcut: the treeline is made up and the same all round each point; a planar mirror shows the real trees but draws the scene twice.
    // The real far shore shows where that is on the screen (below), and this one elsewhere.
    // Each ripple tilts the mirror a little: up and down more than to the sides, so what it shows breaks into streaks
    // across the view, the treeline's edge frays, and the sun's glints stretch into a path. Ice does not move, so it
    // has no ripples to streak what it shows; it only shows less of it (ICE_MIRROR), softly.
    const wave = (shift: number) => mx_noise_float(vec3(positionWorld.xz.mul(1.3).add(shift), sceneTime.mul(0.8)));
    const [aside, upwards] = this.frost ? [float(0), float(0)] : [wave(0).mul(0.03), wave(20).mul(0.08)];
    const wobble = this.frost ? vec3(0) : vec3(aside, upwards, wave(40).mul(0.03));
    const tilted = reflectVector.add(wobble).normalize();
    // Lumpy crowns along the top of the treeline, a few to each side, and the odd one standing higher; lower far away.
    const crowns = mx_noise_float(reflectVector.mul(vec3(9, 0, 9))).mul(0.06).add(mx_noise_float(reflectVector.mul(vec3(2.5, 0, 2.5))).mul(0.08)).mul(this.treeline.div(TREELINE));
    const height = tilted.y.add(crowns);
    const light = outputNode.rgb.div(diffuseColor.rgb.max(1e-3));
    const edge = this.frost ? 0.04 : 0.01;
    const sky = max(smoothstep(this.treeline.sub(edge), this.treeline.add(edge), height), treeHaze);
    // The sky deepens overhead, so a ripple tilting the mirror up shows a darker streak, one tilting it down a lighter one.
    const skyMirrored = skyAt(tilted).mul(tilted.y.clamp(0, 1).mul(-0.45).add(1));
    const mirrored = mix(light.mul(this.frost ? MIRRORED_WINTER_TREES : MIRRORED_TREES), skyMirrored, sky);
    const wet = this.frost ? this.water.mul(this.frost.oneMinus()) : this.water;
    // A ripple's face turned towards the camera mirrors less, as water seen more steeply does, and shows the dark depth:
    // soft crests, a little longer across the wind (along x), drifting with it; fewer where the water is seen steeply, near
    // the camera, where they would be blotches rather than streaks.
    const crest = mx_noise_float(vec3(positionWorld.x.mul(0.6), positionWorld.z.mul(1.5).add(sceneTime.mul(0.6)), sceneTime.mul(0.3)));
    const facing = this.frost ? float(0) : crest.mul(0.5).add(0.5).mul(smoothstep(0.7, 0.25, reflectVector.y)).mul(0.35);
    const sheen = mix(float(this.frost ? ICE_MIRROR : MIRROR), 1, schlick(WATER_F0)).mul(facing.oneMinus()).clamp(0, this.frost ? ICE_MIRROR_MAX : 1).mul(wet);
    const toSun = tilted.dot(sunDirection).max(0);
    const glint = toSun.pow(600).mul(4).add(toSun.pow(40).mul(0.25)).mul(sky).mul(sunDisc).mul(wet);
    const shown = mix(outputNode.rgb, mirrored, sheen).add(sunColor.mul(glint));
    // The water shows the far shore itself where that is on the screen (realLook.ts), leaned by the same ripples,
    // instead of the made-up treeline; not over the sun's glints, which are not in the picture it reads.
    // Ice is dull: it shows no true far shore, only its faint made-up sky.
    farMirror.assign(this.frost ? float(0) : sheen.mul(glint.min(1).oneMinus()));
    farLean.assign(vec2(aside, upwards));
    return super.setupOutput(builder, vec4(shown, mix(outputNode.a, 1, sheen)));
  }
}

/**
 * A triangle of the points in `v` (x, y, z each) wound to face up: where a strip of water folds over itself inside a
 * tight bend, a back face would light black.
 */
export const facingUp = (v: number[], [a, b, c]: [number, number, number]): [number, number, number] =>
  (v[3 * b + 2]! - v[3 * a + 2]!) * (v[3 * c]! - v[3 * a]!) > (v[3 * b]! - v[3 * a]!) * (v[3 * c + 2]! - v[3 * a + 2]!) ? [a, b, c] : [a, c, b];

/** The material of a mesh with water, frozen in winter. */
export const waterMaterial = (stage: Stage, params: THREE.MeshToonMaterialParameters, water: THREE.Node<'float'> = float(1), treeline: THREE.Node<'float'> = float(TREELINE)) =>
  new WaterMaterial(params, water, !!stage.def.winter, treeline);

/**
 * A bridge's deck, `half` m each way along the road from what it crosses (past its span, onto the abutments): concrete
 * sides, ends and underside following the road's line and lean, and the road's surface on top, `lift` m over the road
 * (under it where the road is drawn on top).
 */
function buildDeck(stage: Stage, r: Crossing, half: number, top: number, lift: number): THREE.Mesh {
  const v: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  // Around the deck at s: the top's left and right edges, then the underside's right and left.
  const ring = (s: number) => {
    const p = stage.poseAt(s);
    const at = stage.project(p.x, p.z).width / 2;
    const edge = (off: number) => {
      const [x, z] = [p.x + Math.cos(p.heading) * off, p.z - Math.sin(p.heading) * off];
      // The lean from the road itself, inside its edge.
      const y = stage.heightAt(p.x + Math.cos(p.heading) * Math.sign(off) * at, p.z - Math.sin(p.heading) * Math.sign(off) * at);
      return [x, y + lift, z] as const;
    };
    const [a, b] = [edge(at + DECK_EDGE), edge(-at - DECK_EDGE)];
    return [a, b, [b[0], b[1] - 0.9, b[2]], [a[0], a[1] - 0.9, a[2]]] as const;
  };
  const face = (points: (readonly [number, number, number])[], hex: number) => {
    c.setHex(hex);
    for (const q of points) {
      v.push(...q);
      colors.push(c.r, c.g, c.b);
    }
  };
  const concrete = 0xa39f96;
  const n = Math.ceil(half);
  let prev = ring(r.s - half);
  face([prev[0], prev[2], prev[1], prev[0], prev[3], prev[2]], concrete);
  for (let i = 1; i <= n * 2; i++) {
    const next = ring(r.s - half + (i * half) / n);
    for (let k = 0; k < 4; k++) {
      const m = (k + 1) % 4;
      face([prev[k]!, prev[m]!, next[k]!, next[k]!, prev[m]!, next[m]!], k === 0 ? top : concrete);
    }
    prev = next;
  }
  face([prev[0], prev[1], prev[2], prev[0], prev[2], prev[3]], concrete);
  // No shared vertices, so the edges stay sharp.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The landmarks from the map data: lakes and rivers, the buildings the map has (houses.ts), or else red farmhouses with
 * white corners, roundpole fences and
 * silage bales in the fields, bogs with low pines, clear-cuts with stumps, power lines,
 * bridge railings, and railway bridges with the track under them; the crowd at a crest is in crowd.ts. Only where `keep` says
 * the ground along the road is built: elsewhere they would hang in the air.
 */
export function buildLandmarks(stage: Stage, keep: (s: number) => boolean, profile?: StageProfile, landscape?: Landscape): THREE.Group {
  const group = new THREE.Group();
  const winter = !!stage.def.winter;
  const dark = (stage.def.light ?? 'day') !== 'day';
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const waterMat = waterMaterial(stage, { color: waterColor(stage), side: THREE.DoubleSide });
  const hwAt = (s: number) => stage.widths[Math.min(stage.xs.length - 1, Math.max(0, Math.round(s)))]! / 2;
  const beside = (s: number, off: number) => {
    const p = stage.poseAt(s);
    return { x: p.x + Math.cos(p.heading) * off, z: p.z - Math.sin(p.heading) * off, heading: p.heading };
  };

  /**
   * The trees round water at `level` within the box, as tops (x, z, height of the top above the water): the corridor's
   * trunks, and the forest beyond the corridor on a 10 m grid where it grows thick. Gives the tree line seen across the
   * water from a point on it: from (x, z), the way a driver sees it from (vx, vz) and SHORE_SPREAD to either side, the
   * highest tree in each direction, averaged over the view. Only trees across the water count, further out from the
   * road (along (nx, nz) from (rx, rz)) than the point itself: not those on the near shore or across the road.
   */
  const shoreView = (minX: number, maxX: number, minZ: number, maxZ: number, level: number) => {
    const tops: [number, number, number][] = [];
    for (const t of stage.trunks)
      if (!t.hidden && t.top === undefined && t.x > minX && t.x < maxX && t.z > minZ && t.z < maxZ) tops.push([t.x, t.z, t.y + TREE_TOP * (t.tall ?? t.scale) - level]);
    for (let x = minX; x < maxX; x += 10)
      for (let z = minZ; z < maxZ; z += 10) {
        const hit = stage.roadAt(x, z, EDGE_FOREST);
        if (hit.d < STAGE_CORRIDOR || hit.d > EDGE_FOREST) continue;
        const k = Math.min(stage.xs.length - 1, Math.max(0, Math.round(hit.s)));
        const { edge, area } = stage.outerHeight(x, z, k, hit.d);
        if ((area && area.lm.kind !== 'lake') || !stage.wooded(edge.s, edge.side, hit.d - STAGE_CORRIDOR, hit.d) || stage.clearAt(x, z) || stage.waterAt(x, z) !== null || stage.forestAt(x, z, k, hit.d) < 0.35) continue;
        tops.push([x, z, stage.sceneryHeightAt(x, z) - level + 0.85 * (stage.treeHeightAt(x, z, k) ?? SHORE_TREES)]);
      }
    return (x: number, z: number, vx: number, vz: number, rx: number, rz: number, nx: number, nz: number) => {
      const out = (x - rx) * nx + (z - rz) * nz;
      const len = Math.hypot(x - vx, z - vz);
      const [ax, az] = [(x - vx) / len, (z - vz) / len];
      const views = new Array<number>(SHORE_VIEWS).fill(0);
      for (const [tx, tz, top] of tops) {
        const [dx, dz] = [tx - x, tz - z];
        const d = Math.hypot(dx, dz);
        const ahead = dx * ax + dz * az;
        if (d < 1 || d > SHORE_SIGHT || ahead < d * Math.cos(SHORE_SPREAD) || (tx - rx) * nx + (tz - rz) * nz < out + 5) continue;
        const view = Math.min(SHORE_VIEWS - 1, Math.floor(((Math.atan2(dx * az - dz * ax, ahead) / SHORE_SPREAD + 1) / 2) * SHORE_VIEWS));
        views[view] = Math.max(views[view]!, top / d);
      }
      return Math.min(0.3, Math.max(LOW_TREELINE, views.reduce((a, b) => a + b, 0) / SHORE_VIEWS));
    };
  };
  const lakeMat = () => waterMaterial(stage, { color: waterColor(stage), side: THREE.DoubleSide }, float(1), attribute('treeline', 'float'));

  const lakes: THREE.BufferGeometry[] = landscape?.lakes ?? [];
  // Map lakes: the water inside the shoreline at the lake's level, the bed dug below it (physics/stage.ts). Near the
  // road the triangles are split to LAKE_FINE m so the tree line mirrored in the water follows the shore.
  for (const lake of landscape?.lakes ? [] : stage.lakes ?? []) {
    const ring = lake.rings[0]!;
    const reach = (x: number, z: number) => {
      const { s, d, side } = stage.project(x, z, LAKE_FINE_NEAR);
      return { s, d, side };
    };
    if (!ring.some((p, i) => i % 2 === 0 && (({ s, d }) => d < LAKE_FINE_NEAR && keep(s))(reach(p.x, p.z)))) continue;
    const flat = (r: { x: number; z: number }[]) => r.slice(0, -1).map((p) => new THREE.Vector2(p.x, p.z));
    const contour = flat(ring);
    const holes = lake.rings.slice(1).map(flat);
    const pts = [contour, ...holes].flat().map((p) => [p.x, p.y] as [number, number]);
    const halves = new Map<number, number>();
    const half = (a: number, b: number) => {
      const key = Math.min(a, b) * 1e7 + Math.max(a, b);
      let m = halves.get(key);
      if (m === undefined) halves.set(key, (m = pts.push([(pts[a]![0] + pts[b]![0]) / 2, (pts[a]![1] + pts[b]![1]) / 2]) - 1));
      return m;
    };
    const tris: number[] = [];
    const split = (a: number, b: number, c: number) => {
      const len = (i: number, j: number) => Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1]);
      const [ab, bc, ca] = [len(a, b), len(b, c), len(c, a)];
      const top = Math.max(ab, bc, ca);
      if (top <= LAKE_FINE || reach((pts[a]![0] + pts[b]![0] + pts[c]![0]) / 3, (pts[a]![1] + pts[b]![1] + pts[c]![1]) / 3).d >= LAKE_FINE_NEAR) return void tris.push(a, b, c);
      if (top === ab) [split(a, half(a, b), c), split(half(a, b), b, c)];
      else if (top === bc) [split(a, b, half(b, c)), split(a, half(b, c), c)];
      else [split(a, b, half(c, a)), split(half(c, a), b, c)];
    };
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, holes)) split(a!, b!, c!);
    // The tree line where the water is near the road; out beyond, the lowest.
    const near = pts.map(([x, z]) => reach(x, z));
    const seenPts = pts.filter((_, i) => near[i]!.d < LAKE_FINE_NEAR);
    const view = seenPts.length
      ? shoreView(
          Math.min(...seenPts.map((p) => p[0])) - SHORE_SIGHT,
          Math.max(...seenPts.map((p) => p[0])) + SHORE_SIGHT,
          Math.min(...seenPts.map((p) => p[1])) - SHORE_SIGHT,
          Math.max(...seenPts.map((p) => p[1])) + SHORE_SIGHT,
          lake.y,
        )
      : null;
    const v: number[] = [];
    const lines: number[] = [];
    pts.forEach(([x, z], i) => {
      v.push(x, lake.y, z);
      const hit = near[i]!;
      if (!view || hit.d >= LAKE_FINE_NEAR) return void lines.push(LOW_TREELINE);
      const road = stage.poseAt(hit.s);
      const seen = stage.poseAt(Math.max(0, hit.s - SHORE_SEEN_FROM));
      const [rx, rz] = [Math.cos(road.heading) * hit.side, -Math.sin(road.heading) * hit.side];
      lines.push(view(x, z, seen.x, seen.z, road.x, road.z, rx, rz));
    });
    const idx: number[] = [];
    for (let i = 0; i < tris.length; i += 3) idx.push(...facingUp(v, [tris[i]!, tris[i + 1]!, tris[i + 2]!]));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('treeline', new THREE.Float32BufferAttribute(lines, 1));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(idx);
    lakes.push(geo);
  }

  // Lakes along the road where there are no map lakes (an own stage): a band of water along the road out to the
  // horizon, as far as the lake bed is dug (the outer terrain); the terrain above the water hides the edge.
  for (const lm of landscape?.lakes || stage.lakes ? [] : stage.landmarks) {
    if (lm.kind !== 'lake') continue;
    // At the lake's level by the road, rising to its real surface beyond the corridor.
    const y = stage.lakeLevel.get(lm)!;
    const out = Math.max(y, stage.lakeSurface.get(lm)! + 0.05);
    const ends = [lm.from, lm.to].map((s) => beside(s, lm.side * 150));
    const treelineAt = shoreView(
      Math.min(...ends.map((p) => p.x)) - 2 * SHORE_SIGHT,
      Math.max(...ends.map((p) => p.x)) + 2 * SHORE_SIGHT,
      Math.min(...ends.map((p) => p.z)) - 2 * SHORE_SIGHT,
      Math.max(...ends.map((p) => p.z)) + 2 * SHORE_SIGHT,
      out,
    );
    const v: number[] = [];
    const lines: number[] = [];
    const idx: number[] = [];
    const row = LAKE_COLUMNS.length + 2;
    for (let s = lm.from; s <= lm.to + 0.1; s += 4) {
      if (!keep(s)) continue;
      const seen = stage.poseAt(Math.max(0, s - SHORE_SEEN_FROM));
      const road = stage.poseAt(s);
      const [nx, nz] = [Math.cos(road.heading) * lm.side, -Math.sin(road.heading) * lm.side];
      // A lake beyond the corridor from its shore, at its real surface.
      for (const [off, h] of [lm.shore ? [lm.shore, out] : [hwAt(s) + 5, y], ...LAKE_COLUMNS.map((c) => [c, out]), [LAKE_REACH, out]] as const) {
        const p = beside(s, lm.side * off);
        v.push(p.x, h, p.z);
        lines.push(treelineAt(p.x, p.z, seen.x, seen.z, road.x, road.z, nx, nz));
      }
      const n = v.length / 3;
      // Between this row and the last, a quad per column: last row's a, b and this row's c, d.
      if (n >= 2 * row && keep(s - 4))
        for (let col = 0; col < row - 1; col++) {
          const [a, b, c, d] = [n - 2 * row + col, n - 2 * row + col + 1, n - row + col, n - row + col + 1];
          idx.push(a, c, b, b, c, d);
        }
    }
    if (!idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('treeline', new THREE.Float32BufferAttribute(lines, 1));
    // On the inside of a bend the band's outer edge folds back over itself, and the folded triangles would show their
    // back face, which lights black. Wound to face up, the folds are just more water at the same level.
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
      if ((v[b + 2]! - v[a + 2]!) * (v[c]! - v[a]!) - (v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!) < 0) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
    }
    geo.setIndex(idx);
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    lakes.push(geo);
  }

  if (landscape) landscape.lakes = lakes;
  for (const geo of lakes) {
    const mesh = new THREE.Mesh(geo, lakeMat());
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  profile?.lap('lakes', group);
  // Streams under the bridges: the water lies in the channel across the road, wide enough to end inside its banks, and
  // goes on beyond the corridor as a ribbon (render/stage.ts).
  for (const r of stage.streams) {
    if (!keep(r.s)) continue;
    if (!r.course) {
      const geo = new THREE.PlaneGeometry(2 * STAGE_CORRIDOR, 1, STAGE_CORRIDOR * 2, 1);
      const at = geo.getAttribute('position');
      for (let i = 0; i < at.count; i++) {
        // The plane's x runs out from the road and its y across the water, sheared along the road where the stream bends off.
        const u = at.getX(i);
        const bend = r.bend[u < 0 ? 0 : 1];
        const along = bend * Math.max(0, Math.abs(u) - STREAM_STRAIGHT) - at.getY(i) * 12 * Math.hypot(1, bend);
        at.setXYZ(i, r.x + r.nx * u - r.nz * along, stage.crossingY(r, u), r.z + r.nz * u + r.nx * along);
        geo.getAttribute('normal').setXYZ(i, 0, 1, 0);
      }
      const river = new THREE.Mesh(geo, waterMat);
      river.receiveShadow = true;
      group.add(river);
    }
    // On the fine ground the road's rows run across on top; elsewhere the deck carries the road's colour.
    group.add(buildDeck(stage, r, BRIDGE_SPAN + 1, COLORS[stage.surfaces[Math.round(r.s)]!]!, stage.onFineGround(r.s) ? -0.03 : 0.02));
  }
  // A stream's real course: a strip of water along it at the water's own level, in the channel dug for it wherever it
  // runs in the corridor, also along the road; under the road's embankment where it has no bridge.
  for (const { points: p, bed } of stage.courses) {
    const halfWidth = bed + 2;
    // A point every 4 m or less, the strip across each square to the course's direction past it.
    const line = p.flatMap((a, i) => {
      const b = p[i + 1];
      if (!b) return [a];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4));
      return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }));
    });
    const v: number[] = [];
    const idx: number[] = [];
    let prev = false;
    line.forEach((q, i) => {
      const hit = stage.project(q.x, q.z);
      if (hit.d > STAGE_CORRIDOR + 4 || !keep(hit.s)) {
        prev = false;
        return;
      }
      const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      for (const side of [halfWidth, -halfWidth]) v.push(q.x + ((b.z - a.z) / len) * side, q.y, q.z - ((b.x - a.x) / len) * side);
      const at = v.length / 3 - 2;
      if (prev) idx.push(...facingUp(v, [at - 2, at - 1, at]), ...facingUp(v, [at, at - 1, at + 1]));
      prev = true;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3)); // flat, as WaterMaterial needs
    geo.setIndex(idx);
    const river = new THREE.Mesh(geo, waterMat);
    river.receiveShadow = true;
    group.add(river);
  }

  const mats: Record<string, THREE.Matrix4[]> = {};
  /** Per instance, the index in stage.props of the fence or bale it belongs to, so buildBarriers can move it. */
  const propIds: Record<string, number[]> = {};
  const add = (key: string, m: THREE.Matrix4, prop = -1) => {
    (mats[key] ??= []).push(m);
    (propIds[key] ??= []).push(prop);
  };

  // Bogs with sparse, low pines and clear-cuts with stumps (graphics only, no collision).
  const scatter = rng(83);
  for (const lm of stage.landmarks) {
    if (lm.kind !== 'bog' && lm.kind !== 'clearcut') continue;
    const every = lm.kind === 'bog' ? 9 : 2.2;
    for (let s = lm.from; s < lm.to; s += every) {
      if (!keep(s)) continue;
      const p = beside(s, lm.side * (hwAt(s) + 7 + scatter() * 36));
      const h = stage.roadAt(p.x, p.z);
      if (h.d < h.width / 2 + 6 || stage.inStream(p.x, p.z)) continue;
      const y = stage.heightAt(p.x, p.z);
      const yaw = scatter() * Math.PI * 2;
      if (lm.kind === 'bog') {
        const k = 0.35 + scatter() * 0.3;
        add('dwarfPine', new THREE.Matrix4().compose(pos.set(p.x, y, p.z), q.setFromAxisAngle(up, yaw), scl.set(k * 0.9, k * 0.7, k * 0.9)));
      } else {
        const k = 0.8 + scatter() * 0.5;
        add('stump', new THREE.Matrix4().compose(pos.set(p.x, y - 0.05, p.z), q.setFromAxisAngle(up, yaw), scl.set(k, k, k)));
        if (scatter() < 0.12) add('slash', new THREE.Matrix4().compose(pos.set(p.x, y - 0.1, p.z), q, scl.set(2.5 + scatter() * 2, 0.7, 1.2)));
      }
    }
  }
  const tilt = (a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
  const lying = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  // Both near and distant spans use the same crossarm and wire heights.
  const attachment = 12.6;
  const polePair = (p: Prop) => {
    for (const k of [-POLE_OFFSET, POLE_OFFSET]) add('pylon', part(p, 0, -1.5, k, 1, 1, 1));
    for (const k of [-5, 0, 5]) add('steel', part(p, 0, attachment, k, 0.22, 14 - attachment, 0.22));
    add('steel', part(p, 0, 14, 0, 0.22, 0.22, 10.6));
  };
  const known: [Prop, HouseLook][] = [];
  const ruins: Prop[] = [];
  stage.props.forEach((p, propIndex) => {
    if (!keep(stage.project(p.x, p.z).s)) return;
    const look = houseLook(p);
    if (look) known.push([p, look]);
    else if (p.kind === 'pillar' || p.kind === 'kiln') ruins.push(p);
    else if (p.kind === 'house' || p.kind === 'barn' || p.kind === 'shed') {
      const made = p.kind === 'shed' ? null : HOUSE_SIZE[p.kind];
      const hx = p.hl ?? made![0];
      const hz = p.hd ?? made![1];
      // Real buildings: one storey, barns as tall as their size asks, sheds low.
      const wall = p.kind === 'shed' ? 2.2 : p.kind === 'barn' ? (p.hl ? Math.min(6, 3.5 + hz * 0.25) : made![2]) : made![2];
      add('wall', part(p, 0, -1, 0, hx * 2, wall + 1, hz * 2));
      // The ridge runs along the house's long side (x). The walls go up to it in a red triangle at each short side...
      const ridge = p.hl ? Math.min(5, Math.max(1, hz * 0.8)) : p.kind === 'barn' ? 3.2 : 2.4;
      add('gable', part(p, 0, wall, 0, hz * 2, ridge, hx * 2, new THREE.Quaternion().setFromAxisAngle(up, Math.PI / 2)));
      // ...and the roof is two slabs lying on the slopes, with the eaves and the gable overhang slightly outside the walls.
      const slope = Math.atan2(ridge, hz);
      const eave = 0.3;
      const reach = (hz + eave) / Math.cos(slope);
      for (const side of [-1, 1]) {
        const z = (side * (hz + eave)) / 2;
        const y = wall + ridge - (ridge * (hz + eave)) / hz / 2;
        add(p.kind === 'barn' ? 'barnRoof' : 'roof', part(p, 0, y, z, hx * 2 + eave * 2, 0.12, reach + 0.06, tilt(side * slope)));
      }
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) add('trim', part(p, cx * (hx - 0.1), -1, cz * (hz - 0.1), 0.3, wall + 1.05, 0.3));
      if (p.kind === 'house') {
        // White windows on the long sides, about every 2.6 m, and a door.
        const n = Math.max(1, Math.round((hx * 2 - 1.6) / 2.6));
        for (const side of [-1, 1]) for (let k = 0; k < n; k++) {
          const wx = (k - (n - 1) / 2) * 2.6;
          add('trim', part(p, wx, 1.1, side * (hz + 0.01), 0.9, 1.0, 0.06));
          // In the dark a warm lamp shines inside: a glowing pane just in front of the frame.
          if (dark) add('pane', part(p, wx, 1.17, side * (hz + 0.05), 0.72, 0.86, 0.02));
        }
        add('door', part(p, Math.min(1.3, hx - 0.8), 0, -(hz + 0.02), 0.9, 2.0, 0.06));
      } else if (p.kind === 'barn') {
        // The barn doors: a white frame around a red door, as wide as the barn allows.
        const w = Math.min(3.2, hx * 2 - 1);
        add('trim', part(p, 0, 0, -(hz + 0.02), w, Math.min(3.4, wall - 0.4), 0.08));
        add('wall', part(p, 0, 0.15, -(hz + 0.05), w - 0.4, Math.min(3.1, wall - 0.7), 0.08));
      } else add('door', part(p, 0, 0, -(hz + 0.02), Math.min(0.9, hx), 1.8, 0.06));
    } else if (p.kind === 'fence') {
      const span = p.boardSpan ?? 2.5;
      const dx = Math.sin(p.yaw) * span / 2, dz = Math.cos(p.yaw) * span / 2;
      const ahead = stage.heightAt(p.x + dx, p.z + dz);
      const behind = stage.heightAt(p.x - dx, p.z - dz);
      const length = Math.hypot(span, behind - ahead) + 0.05;
      const slope = tilt(Math.atan2(behind - ahead, span));
      if (p.boardSpan) {
        add('whitePost', part(p, 0, 0, 0, 0.1, 1, 0.1), propIndex);
        const base = (ahead + behind) / 2 - p.y;
        for (const h of [0.38, 0.76]) add('whiteBoard', part(p, 0, base + h, 0, 0.045, 0.12, length, slope), propIndex);
      } else {
        add('fencePost', part(p, 0, 0, 0, FENCE_POST.w, FENCE_POST.h, FENCE_POST.w), propIndex);
        for (const h of [0.48, 0.93]) add('fenceSlat', part(p, 0, h, 0, 0.015, 0.015, length, slope), propIndex);
      }
    } else if (p.kind === 'bale') {
      add(p.drawn ? 'hazardBale' : 'bale', part(p, 0, BALE_RADIUS, 0, 1, 1, 1, lying), propIndex);
    } else if (p.kind === 'pylon') {
      polePair(p);
    } else if (p.kind === 'retainingWall' && p.wall) {
      const { length, dry } = p.wall;
      const courses = dry ? 3 : 4;
      const random = rng(Math.round(length * 1000));
      // Short overlapping cores follow the bank through changes of grade.
      const count = Math.ceil(length / 0.6);
      const step = length / count;
      for (let i = 0; i < count; i++) {
        const inset = i === 0 ? 0.08 : i === count - 1 ? -0.08 : 0;
        const mid = (i + 0.5) * step - length / 2 + inset;
        const { foot, crown } = wallSection(stage, p, mid);
        add('mortar', part(p, dry ? 0 : -0.10, foot - p.y, mid, 0.34, crown - foot - 0.10, step + 0.025 - 2 * Math.abs(inset)));
      }
      // Set each course a little further into the bank than the one below.
      for (let row = 0; row < courses; row++) {
        let z = -length / 2;
        while (z < length / 2) {
          const left = length / 2 - z;
          const width = left < 0.88 ? left : 0.36 + random() * 0.36;
          const mid = z + width / 2;
          const a = wallSection(stage, p, z), b = wallSection(stage, p, z + width);
          const height = (a.crown - a.foot + b.crown - b.foot) / (2 * courses);
          const y = (a.foot + b.foot) / 2 - p.y + (row + 0.5) * height;
          const rise = THREE.MathUtils.lerp(b.foot - a.foot, b.crown - a.crown, (row + 0.5) / courses);
          add(dry ? (random() < 0.5 ? 'lichen' : 'schist') : (random() < 0.5 ? 'granite' : 'gneiss'),
            part(p, dry ? (random() - 0.5) * 0.08 : 0.11 - row * 0.046, y, mid, dry ? 0.59 : 0.45,
            height * (1.11 + random() * 0.17), Math.hypot(width, rise) * 1.12, tilt(-Math.atan2(rise, width) + (random() - 0.5) * 0.21)));
          z += width;
        }
      }
    } else if (p.kind === 'rail' && p.beam) {
      const { length, rise, post, last, raised } = p.beam;
      // A second rail above the folded beam only across the bridge deck.
      if (raised) {
        add('guardrail', part(p, -0.103, 1.18, 0, 0.09, 0.09, Math.hypot(length, rise) + 0.025, tilt(-Math.atan2(rise, length))));
        if (post) add('guardrail', part(p, -0.103, 0.79 - rise / 2, -length / 2, 0.09, 0.4, 0.09));
        if (p.beam.deckEnd)
          add('guardrail', part(p, -0.103, 0.79 + rise / 2, length / 2, 0.09, 0.4, 0.09));
      }
      // The posts stand behind the beam in map order, regardless of driving direction.
      if (post) add('guardrail', part(p, -0.103, -0.28 - rise / 2, -length / 2, 0.14, 1.08, 0.14));
      if (last) add('guardrail', part(p, -0.103, -0.28 + rise / 2, length / 2, 0.14, 1.08, 0.14));
      for (let j = 0; j < 4; j++) {
        const fold = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), j % 2 ? 0.62 : -0.62);
        add('guardrail', part(p, j % 2 ? 0.028 : -0.028, 0.50 + j * 0.078, 0, 0.018, 0.098, Math.hypot(length, rise) + 0.025,
          tilt(-Math.atan2(rise, length)).multiply(fold)));
      }
    } else if (p.kind === 'rail') {
      add('railPost', part(p, 0, 0, 0, 0.14, 0.95, 0.14));
      add('rail', part(p, 0, 0.7, 0, 0.08, 0.28, 1.45));
    } else if (p.kind === 'rock' || p.kind === 'stump') {
      add(p.kind === 'rock' ? 'rock' : 'hazardStump', hazardMatrix(p.kind, p.x, p.y, p.z, p.trunk!.r, p.trunk!.top!, p.yaw));
    }
  });
  if (known.length) group.add(buildHouses(stage, known));
  if (ruins.length) group.add(buildRuins(stage, ruins));
  // The power lines: a row of pylons across the road and out over the forest, with three sagging wires
  // between them, so they read as wires and not as a straight deck floating above the trees.
  const wireSpans: THREE.Matrix4[] = [];
  function connect(towers: Prop[], height: number, spacing: number, droop: number) {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 1; i < towers.length; i++) {
      const t0 = towers[i - 1]!;
      const t1 = towers[i]!;
      const sag = droop * Math.hypot(t1.x - t0.x, t1.z - t0.z);
      for (const k of [-spacing, 0, spacing]) {
        const end = (u: number) => {
          const y0 = t0.y + height;
          const y1 = t1.y + height;
          return new THREE.Vector3(
            t0.x + (t1.x - t0.x) * u + THREE.MathUtils.lerp(Math.sin(t0.yaw), Math.sin(t1.yaw), u) * k,
            y0 + (y1 - y0) * u - sag * 4 * u * (1 - u),
            t0.z + (t1.z - t0.z) * u + THREE.MathUtils.lerp(Math.cos(t0.yaw), Math.cos(t1.yaw), u) * k,
          );
        };
        const n = 8;
        for (let j = 0; j < n; j++) {
          a.copy(end(j / n));
          b.copy(end((j + 1) / n));
          const m = new THREE.Matrix4().lookAt(a, b, up).scale(scl.set(1, 1, a.distanceTo(b)));
          wireSpans.push(m.setPosition(a.add(b).multiplyScalar(0.5)));
        }
      }
    }
  }

  for (const line of stage.distributionLines) {
    for (const [i, p] of line.entries()) {
      if (!keep(stage.project(p.x, p.z).s)) continue;
      add('pylon', part(p, 0, -0.6, 0, 0.72, 0.6, 0.72));
      add('steel', part(p, 0, 8.44, 0, 0.12, 0.12, 2.45));
      for (const k of [-1, 0, 1]) add('steel', part(p, 0, 8.56, k, 0.09, 0.22, 0.09));
      // Each visible pole owns its outgoing span, including across chunk boundaries.
      if (line[i + 1]) connect([p, line[i + 1]!], 8.78, 1, 0.025);
    }
  }
  for (const lm of stage.landmarks) {
    if (lm.kind !== 'power' || !keep(lm.from)) continue;
    const near = hwAt(lm.from) + 17; // where Stage puts the two pylons beside the road
    const towers: Prop[] = [];
    for (const side of [-1, 1]) {
      const row: Prop[] = [];
      for (let off = near; off < 300; off += 60) {
        const p = beside(lm.from, side * off);
        const hit = stage.roadAt(p.x, p.z);
        if (off > near && (hit.d < hit.width / 2 + 8 || !keep(hit.s))) break; // the line ends before another stretch of road
        const t: Prop = { kind: 'pylon', x: p.x, z: p.z, y: stage.sceneryHeightAt(p.x, p.z), yaw: p.heading };
        if (off > near) polePair(t);
        row.push(t);
      }
      towers.push(...(side < 0 ? row.reverse() : row));
    }
    connect(towers, attachment, 5, 0.05);
  }

  // Railways under the road: the bridge's deck over the cutting, and the track on its ballast under an overhead wire
  // on masts, out of the cutting and on over the ground beyond the corridor until it nears another stretch of road.
  const span = (key: string, a: THREE.Vector3, b: THREE.Vector3, w: number, h: number) =>
    add(key, new THREE.Matrix4().lookAt(a, b, up).scale(scl.set(w, h, a.distanceTo(b))).setPosition(pos.copy(a).add(b).multiplyScalar(0.5)));
  for (const r of stage.railways) {
    if (!keep(r.s)) continue;
    const k = Math.round(r.s);
    const [fx, fz] = [-r.nz, r.nx]; // along the road, across the track
    // The gravel ends at the bridge: its deck is paved, under snow on a winter stage.
    group.add(buildDeck(stage, r, RAIL_SPAN + 1, winter ? COLORS[stage.def.points[0]!.surface]! : COLORS.asphalt!, 0.02));
    const at = (u: number) => {
      const x = r.x + r.nx * u;
      const z = r.z + r.nz * u;
      const d = Math.abs(u);
      const y = d <= RAIL_REACH ? stage.crossingY(r, u) : d <= STAGE_CORRIDOR ? stage.heightAt(x, z) : stage.outerHeight(x, z, k, Math.hypot(x - stage.xs[k]!, z - stage.zs[k]!)).y;
      return new THREE.Vector3(x, y, z);
    };
    const track: THREE.Vector3[] = [];
    const us: number[] = [];
    for (const sg of [-1, 1]) {
      const side: number[] = [];
      for (let u = sg * 2; Math.abs(u) <= 250; u += sg * 2) {
        const q = at(u);
        const hit = stage.roadAt(q.x, q.z);
        if (Math.abs(u) > 20 && (hit.d < hit.width / 2 + 8 || !keep(hit.s))) break;
        side.push(u);
      }
      us.push(...(sg < 0 ? [...side.reverse(), 0] : side));
    }
    for (const u of us) track.push(at(u));
    const yaw = Math.atan2(r.nx, r.nz);
    const across = new THREE.Vector3(fx, 0, fz);
    const lift = (v: THREE.Vector3, dy: number, off = 0) => v.clone().addScaledVector(across, off).setY(v.y + dy);
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1]!;
      const b = track[i]!;
      span('ballast', lift(a, -0.15), lift(b, -0.15), 3.4, 0.55);
      for (const side of [-0.75, 0.75]) span('track', lift(a, 0.48, side), lift(b, 0.48, side), 0.07, 0.15);
      for (const t of [1 / 6, 1 / 2, 5 / 6]) add('sleeper', new THREE.Matrix4().compose(pos.lerpVectors(a, b, t).setY(a.y + (b.y - a.y) * t + 0.32), q.setFromAxisAngle(up, yaw), scl.set(2.6, 0.16, 0.25)));
      // The contact wire 4.4 m over the rails, which leaves it under the bridge's deck.
      if (i % 5 === 0 || i === track.length - 1) {
        const w0 = track[Math.max(0, i - 5)]!;
        const m = new THREE.Matrix4().lookAt(lift(w0, 5.03), lift(b, 5.03), up).scale(scl.set(1, 1, w0.distanceTo(b)));
        wireSpans.push(m.setPosition(lift(w0, 5.03).add(lift(b, 5.03)).multiplyScalar(0.5)));
      }
    }
    // Masts beside the track every 50 m, the first just outside the bridge, each with an arm out over the wire.
    us.forEach((u, i) => {
      if (Math.abs(u) < RAIL_SPAN + 8 || (Math.abs(u) - RAIL_SPAN - 8) % 50 > 1) return;
      const base = track[i]!;
      const m = lift(base, -0.3, 3.6);
      add('steel', new THREE.Matrix4().compose(m, q.setFromAxisAngle(up, yaw), scl.set(0.3, 6.9, 0.3)));
      add('steel', new THREE.Matrix4().compose(lift(base, 5.45, 1.6), q, scl.set(4.2, 0.12, 0.12)));
    });
  }
  // Flatten the stone faces while keeping the chipped corners.
  const fieldstone = (seed: number) => {
    const geo = stone(0.5, seed, 1);
    const v = geo.getAttribute('position');
    const flatten = (x: number) => Math.sign(x) * 0.5 * Math.pow(2 * Math.abs(x), 0.52);
    for (let i = 0; i < v.count; i++) v.setXYZ(i, flatten(v.getX(i)), flatten(v.getY(i)), flatten(v.getZ(i)));
    geo.computeVertexNormals();
    return geo;
  };
  const prism = gable();
  const look: Record<string, [THREE.BufferGeometry, number]> = {
    wall: [box, FALU_RED],
    gable: [prism, FALU_RED],
    roof: [box, winter ? 0xf1f4f6 : 0x3b3936],
    barnRoof: [box, winter ? 0xf1f4f6 : 0x5d6266],
    trim: [box, WHITE],
    pane: [box, 0xffc77a],
    door: [box, 0x5a4636],
    whitePost: [box, 0xdedbc9],
    whiteBoard: [box, 0xe9e5d6],
    fencePost: [box, 0x857a68],
    fenceSlat: [box, 0x9a8f7a],
    bale: HAZARD_LOOK.bale,
    pylon: [new THREE.CylinderGeometry(0.14, 0.19, 15.5, 7).translate(0, 7.75, 0), 0x654b36],
    steel: [box, 0x8f969c],
    mortar: [box, 0x666357],
    lichen: [fieldstone(15), 0x827e72],
    schist: [fieldstone(44), 0x65645f],
    granite: [fieldstone(23), 0xb9b6ae],
    gneiss: [fieldstone(39), 0x999994],
    guardrail: [box, 0xd4d8da],
    railPost: [box, 0x4a4a48],
    rail: [box, 0xa9adb0],
    ballast: [box, 0x7a756d],
    sleeper: [box, 0x8d877e],
    track: [box, 0x5b524b],
    dwarfPine: [pine(false, winter), WHITE],
    stump: [new THREE.CylinderGeometry(0.28, 0.33, 0.45, 7).translate(0, 0.22, 0), winter ? 0xe9eef1 : 0x9a7c58],
    slash: [new THREE.DodecahedronGeometry(0.6, 0).translate(0, 0.3, 0), winter ? 0xe4eaee : 0x7a6a4a],
    // The boulder is rounded as the other stones, on the block's footing.
    rock: [stone(0.5, 47).translate(0, 0.5, 0), HAZARD_LOOK.rock[1]],
    hazardStump: HAZARD_LOOK.stump,
    hazardBale: HAZARD_LOOK.bale,
  };
  const film = new THREE.TextureLoader().load(balePicture);
  film.colorSpace = THREE.SRGBColorSpace;
  film.anisotropy = 4;
  for (const [key, list] of Object.entries(mats)) {
    const mesh = instances(look[key]![0], look[key]![1], list, key !== 'fenceSlat' && key !== 'pane');
    if (key === 'pane') (mesh.material as THREE.MeshToonMaterial).emissive.set(0xffb45a).multiplyScalar(1.6);
    if (key === 'dwarfPine') mesh.material = treeMaterial();
    // Long where it lies: moss on it, or the winter's snow.
    if (key === 'granite' || key === 'gneiss') mesh.material = stoned(new THREE.MeshToonNodeMaterial({ color: look[key]![1] }));
    if (key === 'lichen' || key === 'schist')
      mesh.material = stoned(new THREE.MeshToonNodeMaterial({ color: look[key]![1] }), winter ? COLORS.snow! : MOSS);
    if (key === 'rock') mesh.material = stoned(new THREE.MeshToonNodeMaterial({ color: HAZARD_LOOK.rock[1] }), winter ? COLORS.snow! : MOSS);
    if (key === 'bale' || key === 'hazardBale') (mesh.material as THREE.MeshToonMaterial).map = film;
    // The obstacle editor (src/hazardEditor.ts) hides these and draws the ones it is editing.
    if (key === 'rock' || key === 'hazardStump' || key === 'hazardBale') mesh.userData.hazard = true;
    const kind = key === 'whitePost' ? 'fencePost' : key === 'whiteBoard' ? 'fenceSlat' : key;
    if (kind === 'fencePost' || kind === 'fenceSlat' || kind === 'bale' || kind === 'hazardBale') {
      mesh.userData.fallKind = key === 'hazardBale' ? 'bale' : kind;
      mesh.userData.fallIds = propIds[key];
      if (key === 'fenceSlat') mesh.userData.wire = true;
    }
    group.add(mesh);
  }

  group.add(instances(new THREE.CylinderGeometry(0.025, 0.025, 1, 4).rotateX(Math.PI / 2), 0x2f3134, wireSpans, false));
  return group;
}
