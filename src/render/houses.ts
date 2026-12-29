import * as THREE from 'three/webgpu';
import { attribute, float, fract, fwidth, mx_noise_float, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import { FARMS, HOUSE_TAGS } from '../physics/real/houseIds';
import { hashText, rng } from '../physics/rng';
import { HOUSE_SIZE, type Prop, type Stage } from '../physics/stage';
import { buildLusthus, LUSTHUS } from './lusthus';

/**
 * How the map's buildings look. The map gives a building's place and size but almost never its material, colour or roof,
 * so those are made up here, from its size and its id in OpenStreetMap: the same on every stage and in both directions.
 * Nothing says more than "a house" or "a farm building", and nothing here changes what a car hits. The one building drawn as
 * it really looks, from photos, is Ebba Brahe's pavilion at Bockhammar (lusthus.ts).
 */
export interface HouseLook {
  facade: 'falu' | 'yellow' | 'plaster' | 'timber' | 'hall' | 'lusthus';
  /** The building's turn with its front (local -z) to the south-west: the map's rectangle can lie either way round. */
  yaw: number;
  /** Which of ROOFS, the same all over a farm. */
  roof: number;
  floors: number;
  /** Where along the ridge the chimney stands (-1 to 1), for a house people live in. */
  chimney: number | null;
  /** The door's place among the front's windows (0–1). */
  door: number;
  /** How weathered (0–1), and where in the noise. */
  wear: number;
  seed: number;
}

/** Below this floor area (m²) a house the map says no more about is an outbuilding: red, with no chimney. */
const DWELLING = 45;
/** A farm building this large (m²) and deep (half, m) can be a sheet-metal hall. */
const HALL_AREA = 300;
const HALL_DEPTH = 6;
/** The way a front faces: x is west and z north. Between the quarters, so few buildings lie near where it turns. */
const FRONT = [0.45, -0.89] as const;

const ROOFS = [0x8f4a37, 0x3b3936, 0x5d6266];
const SHEETS = [0xb4babb, 0x8d9a92, 0x9b5b4e];
const PAINT = { falu: 0x8b2b1f, yellow: 0xd8b368, plaster: 0xe3dac6, timber: 0x84301f, hall: 0 };
const WHITE = 0xf2efe6;
const SNOW = 0xf1f4f6;
const STONE = 0x85827b;
const GLASS = 0x33404a;
const LAMP = 0xffc77a;
const DOOR = 0x5a4636;

/** The look of a building from the map, or null for one without a known id, which is drawn as a plain red house. */
export function houseLook(p: Prop): HouseLook | null {
  if (!p.id || !p.hl || !p.hd || (p.kind !== 'house' && p.kind !== 'barn' && p.kind !== 'shed')) return null;
  const { use, levels, facade: seenFacade, roof: seenRoof } = HOUSE_TAGS[p.id] ?? {};
  if (use === 'greenhouse') return null;
  const pick = (id: number, purpose: string) => rng(hashText(`way/${id}:${purpose}`));
  const area = 4 * p.hl * p.hd;
  const home = use === 'house' || use === 'residential';
  // The farm's own colours: its houses in one, or falu red beside it, and one kind of roof.
  const farm = pick(FARMS[p.id] ?? p.id, 'farm');
  const [paint, roof] = [farm(), Math.floor(farm() * ROOFS.length)];
  const dwelling = p.kind === 'house' && (home || area >= DWELLING);
  let facade: HouseLook['facade'] = 'falu';
  if (p.id === LUSTHUS) facade = 'lusthus';
  else if (seenFacade) facade = p.kind === 'barn' ? 'timber' : seenFacade;
  else if (p.kind === 'barn') {
    const hall = !use && area >= HALL_AREA && p.hd >= HALL_DEPTH;
    facade = hall && pick(p.id, 'barn-look')() < 0.7 ? 'hall' : 'timber';
  } else if (dwelling && pick(p.id, 'house-look')() < 0.65) facade = paint < 0.4 ? 'falu' : paint < 0.72 ? 'yellow' : 'plaster';
  const wear = pick(p.id, 'wear');
  const front = -Math.sin(p.yaw) * FRONT[0] - Math.cos(p.yaw) * FRONT[1];
  return {
    facade,
    yaw: front < 0 ? p.yaw + Math.PI : p.yaw,
    roof: seenRoof ?? roof,
    floors: p.kind === 'house' ? Math.min(2, levels ?? 1) : 1,
    chimney: dwelling ? pick(p.id, 'chimney')() * 1.1 - 0.55 : null,
    door: pick(p.id, 'door')(),
    wear: 0.25 + wear() * 0.75,
    seed: wear() * 100,
  };
}

/** What a face is made of, for the lines on it: smooth, upright boards, ribbed sheet, roof tiles or wooden shingles. */
export enum Surface { smooth, boards, sheet, tiles, shingles }

/** A point in a building's own frame: x along it, y up from its place's height, z across it, its front at -z. */
export type P3 = readonly [number, number, number];
/** Draws a flat face, counter-clockwise from outside. */
export type Face = (points: P3[], hex: number, surface?: Surface, glow?: number) => void;

/**
 * The buildings as one mesh, so they cost one draw however many looks there are: walls down into the ground, a stone
 * plinth up to the floor, which lies as high as the ground at the building's highest corner, and the roof's ridge along
 * the long side.
 */
export function buildHouses(stage: Stage, list: [Prop, HouseLook][]): THREE.Mesh {
  const winter = !!stage.def.winter;
  const dark = (stage.def.light ?? 'day') !== 'day';
  const at: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const kinds: number[] = [];
  const c = new THREE.Color();
  const [ab, ac, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  for (const [p, look] of list) {
    const [hx, hz] = [p.hl!, p.hd!];
    const [cos, sin] = [Math.cos(look.yaw), Math.sin(look.yaw)];
    const world = (x: number, z: number) => [p.x + x * cos + z * sin, p.z - x * sin + z * cos] as const;
    const ground = (x: number, z: number) => stage.sceneryHeightAt(...world(x, z)) - p.y;
    /** A flat face, counter-clockwise from outside, its lines running up from its first edge. */
    const face: Face = (points, hex, surface = Surface.smooth, glow = 0) => {
      const [a, b, d] = [points[0]!, points[1]!, points[points.length - 1]!];
      ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      n.crossVectors(ab, ac.set(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize();
      ab.normalize();
      ac.crossVectors(n, ab);
      c.setHex(hex);
      const corner = (q: P3) => {
        const [x, z] = world(q[0], q[2]);
        at.push(x, p.y + q[1], z);
        normals.push(n.x * cos + n.z * sin, n.y, -n.x * sin + n.z * cos);
        colors.push(c.r, c.g, c.b);
        // Metres along and up the face, from the building's own middle.
        uvs.push(q[0] * ab.x + q[1] * ab.y + q[2] * ab.z, q[0] * ac.x + q[1] * ac.y + q[2] * ac.z);
        kinds.push(surface, look.wear, look.seed, glow);
      };
      for (let i = 1; i + 1 < points.length; i++) [points[0]!, points[i]!, points[i + 1]!].forEach(corner);
    };
    /** A box without its bottom. */
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: number, surface: Surface = Surface.smooth, top = hex) => {
      face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], hex, surface);
      face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], hex, surface);
      face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], hex, surface);
      face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], hex, surface);
      face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], top);
    };
    /**
     * A panel `out` m proud of a wall, `w` wide and `h` high from y with its middle `u` along it: side 0 is the front, 1 the
     * back, 2 and 3 the gables.
     */
    const panel = (side: number, u: number, y: number, w: number, h: number, out: number, hex: number, surface: Surface = Surface.smooth, glow = 0) => {
      const [l, r] = [u - w / 2, u + w / 2];
      const place = (k: number, yy: number, o: number): P3 =>
        side === 0 ? [-k, yy, -hz - o] : side === 1 ? [k, yy, hz + o] : side === 2 ? [-hx - o, yy, k] : [hx + o, yy, -k];
      face([place(l, y, out), place(r, y, out), place(r, y + h, out), place(l, y + h, out)], hex, surface, glow);
      if (out < 0.05) return;
      face([place(l, y + h, out), place(r, y + h, out), place(r, y + h, 0), place(l, y + h, 0)], hex);
      face([place(l, y, 0), place(l, y, out), place(l, y + h, out), place(l, y + h, 0)], hex);
      face([place(r, y, out), place(r, y, 0), place(r, y + h, 0), place(r, y + h, out)], hex);
    };
    /** A window's white frame with two panes, lit from inside in the dark. */
    const pane = (side: number, u: number, y: number, w: number, h: number) => {
      panel(side, u, y, w, h, 0.06, WHITE);
      for (const k of [-1, 1]) panel(side, u + (k * (w - 0.06)) / 4, y + 0.09, w / 2 - 0.12, h - 0.18, 0.1, dark ? LAMP : GLASS, Surface.smooth, dark ? 1 : 0);
    };

    if (look.facade === 'lusthus') {
      buildLusthus(face, (stage.waterAt(p.x, p.z) ?? p.y) - p.y, ground, winter);
      continue;
    }
    const farm = p.kind === 'barn';
    const hall = look.facade === 'hall';
    // The ground at the corners and in the middle of the front and back.
    const [front, ...around] = [[0, -hz], [0, hz], [-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].map(([x, z]) => ground(x!, z!)) as [number, ...number[]];
    const lowest = Math.min(0, front, ...around);
    const floor = Math.min(farm ? 1.2 : 2, Math.max(0, front, ...around)) + (farm ? 0 : 0.25);
    const wall = floor + (p.kind === 'shed' ? 2.2 : farm ? Math.min(6, 3.5 + hz * 0.25) : HOUSE_SIZE.house[2] + (look.floors - 1) * 2.7) - (farm ? 0 : 0.25);
    const ridge = hall ? Math.min(3, Math.max(1, hz * 0.3)) : Math.min(5, Math.max(1, hz * 0.8));
    const paint = hall ? SHEETS[Math.floor(look.seed) % SHEETS.length]! : PAINT[look.facade];
    const skin = hall ? Surface.sheet : look.facade === 'plaster' ? Surface.smooth : Surface.boards;
    const foot = lowest - 1;

    // Walls, the gables up to the ridge, and the plinth.
    face([[hx, foot, -hz], [-hx, foot, -hz], [-hx, wall, -hz], [hx, wall, -hz]], paint, skin);
    face([[-hx, foot, hz], [hx, foot, hz], [hx, wall, hz], [-hx, wall, hz]], paint, skin);
    face([[-hx, foot, -hz], [-hx, foot, hz], [-hx, wall, hz], [-hx, wall + ridge, 0], [-hx, wall, -hz]], paint, skin);
    face([[hx, foot, hz], [hx, foot, -hz], [hx, wall, -hz], [hx, wall + ridge, 0], [hx, wall, hz]], paint, skin);
    const plinth = floor + (farm ? 0.3 : 0);
    for (const [side, w] of [[0, hx], [1, hx], [2, hz], [3, hz]] as const) panel(side, 0, foot, w * 2 + 0.08, plinth - foot, 0.05, STONE);
    // White corners, but on plaster and sheet.
    if (skin === Surface.boards) for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const [a, b] = [x * (hx - 0.1), z * (hz - 0.1)];
      box(a - 0.15, a + 0.15, plinth, wall, b - 0.15, b + 0.15, WHITE);
    }

    // The roof: two slabs from the ridge out past the eaves and gables, white boards along the gables of a painted house.
    const eave = 0.3;
    const thick = 0.12;
    const [rx, rz, low] = [hx + eave, hz + eave, wall - (ridge * eave) / hz];
    const cover = winter ? SNOW : hall ? 0x777d7f : ROOFS[look.roof]!;
    const tiled = winter ? Surface.smooth : hall || look.roof === 2 ? Surface.sheet : Surface.tiles;
    const edge = skin === Surface.boards ? WHITE : cover;
    for (const s of [-1, 1]) {
      const top = (x: number, z: 0 | 1, y = thick): P3 => [x * s, (z ? low : wall + ridge) + y, z * rz * s];
      face([top(-rx, 1), top(rx, 1), top(rx, 0), top(-rx, 0)], cover, tiled);
      face([top(rx, 1, 0), top(-rx, 1, 0), top(-rx, 0, 0), top(rx, 0, 0)], 0x4a4038);
      face([top(-rx, 1, -0.06), top(rx, 1, -0.06), top(rx, 1), top(-rx, 1)], edge);
      face([top(rx, 1, -0.12), top(rx, 0, -0.12), top(rx, 0), top(rx, 1)], edge);
      face([top(-rx, 0, -0.12), top(-rx, 1, -0.12), top(-rx, 1), top(-rx, 0)], edge);
    }

    const level = Math.min(floor, Math.max(0, front));
    if (hall) {
      // Sliding doors on the front, one per 16 m or so.
      const doors = Math.max(1, Math.min(4, Math.round(hx / 8)));
      const w = Math.min(4.6, hx);
      const h = Math.min(4.2, wall - level - 0.5);
      for (let k = 0; k < doors; k++) {
        const u = ((k + 0.5) / doors - 0.5) * 2 * hx;
        panel(0, u, level, w + 0.3, h + 0.15, 0.06, 0x5d6366);
        panel(0, u, level, w, h, 0.1, 0xd3d6d3, Surface.sheet);
      }
    } else if (farm) {
      // Timber: a pair of plank doors in a white frame, a hatch to the loft in each gable, and small stable windows at the back.
      const w = Math.min(3.2, hx * 2 - 1);
      const h = Math.min(3.4, wall - level - 0.4);
      const u = (look.door - 0.5) * Math.max(0, hx * 2 - w - 3) * 0.6;
      panel(0, u, level, w, h, 0.06, WHITE);
      for (const k of [-1, 1]) panel(0, u + (k * (w - 0.22)) / 4, level, w / 2 - 0.16, h - 0.16, 0.1, 0x6b2519, Surface.boards);
      if (ridge > 1.8) for (const side of [2, 3]) {
        panel(side, 0, wall + 0.1, 1.2, 1.2, 0.06, WHITE);
        panel(side, 0, wall + 0.18, 1.04, 1.04, 0.1, DOOR, Surface.boards);
      }
      const windows = Math.floor((hx * 2 - 3) / 4);
      for (let k = 0; k < windows; k++) pane(1, (k - (windows - 1) / 2) * 4, floor + 1.5, 0.9, 0.6);
    } else if (p.kind === 'shed') {
      const w = Math.min(0.9, hx);
      panel(0, 0, floor, w, 1.8, 0.06, DOOR, Surface.boards);
      box(-w / 2, w / 2, foot, floor, -hz - 0.5, -hz, STONE);
    } else {
      // Windows about every 2.6 m, the door in the place of one on the front with a step under it.
      const wide = look.facade === 'plaster' ? 1.3 : 1;
      const slots = Math.max(1, Math.round((hx * 2 - 1.6) / 2.6));
      const front = hx > 1.9 ? Math.max(2, slots) : 1;
      const door = Math.min(front - 1, Math.floor(front * (0.25 + look.door * 0.5)));
      const place = (k: number, of: number) => (k - (of - 1) / 2) * Math.min(2.6, (hx * 2 - 0.8) / of);
      for (let f = 0; f < look.floors; f++) {
        const y = floor + 0.85 + f * 2.7;
        for (let k = 0; k < slots; k++) pane(1, place(k, slots), y, wide, 1.2);
        for (let k = 0; k < front; k++) if (f || k !== door) pane(0, place(k, front), y, wide, 1.2);
      }
      const u = place(door, front);
      panel(0, u, floor, 1.16, 2.13, 0.06, WHITE);
      panel(0, u, floor, 0.94, 2.02, 0.1, DOOR, Surface.boards);
      box(-u - 0.8, -u + 0.8, foot, floor - 0.04, -hz - 0.9, -hz, STONE, Surface.smooth, winter ? SNOW : STONE);
      if (look.chimney !== null) {
        if (hz > 2.8) for (const side of [2, 3]) pane(side, 0, wall + ridge * 0.12, 0.9, Math.min(1, ridge * 0.4));
        const x = look.chimney * hx;
        box(x - 0.35, x + 0.35, wall + ridge - 0.4, wall + ridge + 0.95, -0.35, 0.35, 0x7d4a3c, Surface.smooth, winter ? SNOW : 0x3a3432);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('house', new THREE.Float32BufferAttribute(kinds, 4));
  const mesh = new THREE.Mesh(geo, houseMaterial(dark));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The faces' colours with boards, ribs or tiles drawn on, fading out before they are too fine to show, and weathering. */
function houseMaterial(dark: boolean): THREE.MeshToonNodeMaterial {
  const house = attribute('house', 'vec4');
  const [surface, wear, seed, glow] = [house.x, house.y, house.z, house.w];
  const on = (s: Surface) => surface.sub(s).abs().lessThan(0.5).toFloat();
  /** A line `w` of the way across every `step` m of `v`, 0–1. */
  const lines = (v: THREE.Node<'float'>, step: number, w: number) => {
    const k = v.div(step);
    const px = fwidth(k);
    const d = fract(k).sub(0.5).abs().mul(2);
    return smoothstep(float(1 - w).sub(px), float(1).sub(w / 2), d).mul(smoothstep(0.2, 0.55, px).oneMinus());
  };
  const p = uv();
  const drawn = lines(p.x, 0.24, 0.16).mul(on(Surface.boards)).mul(0.3)
    .add(lines(p.x, 0.45, 0.5).mul(on(Surface.sheet)).mul(0.16))
    .add(lines(p.y, 0.36, 0.3).mul(0.26).add(lines(p.x, 0.3, 0.3).mul(0.12)).mul(on(Surface.tiles)))
    .add(lines(p.y, 0.13, 0.35).mul(0.34).add(lines(p.x, 0.12, 0.25).mul(0.1)).mul(on(Surface.shingles)));
  // Stains longer up and down than across, on what has weathered.
  const stains = mx_noise_float(vec2(p.x.mul(0.9), p.y.mul(0.3)).add(seed)).mul(0.16).add(mx_noise_float(p.mul(0.25).add(seed)).mul(0.14)).mul(wear);
  const material = new THREE.MeshToonNodeMaterial();
  material.colorNode = attribute('color', 'vec3').mul(drawn.oneMinus()).mul(stains.add(1).sub(wear.mul(0.06)));
  if (dark) material.emissiveNode = vec3(1, 0.456, 0.102).mul(1.6).mul(glow);
  return material;
}
