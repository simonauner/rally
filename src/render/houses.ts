import * as THREE from 'three/webgpu';
import { attribute, color, float, fract, fwidth, mix, normalViewGeometry, reflectVector, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import { FARMS, HOUSE_TAGS } from '../physics/real/houseIds';
import { hashText, rng } from '../physics/rng';
import { isGrinsbol, HOUSE_SIZE, type Prop, type Stage } from '../physics/stage';
import { groundNoise } from './groundNoise';
import { bumped, schlick, skyAt } from './lighting';
import { buildLusthus, LUSTHUS } from './lusthus';
import { roadNoise } from './roadShape';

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
  /** A timber barn with black edges to its roof and nothing white on it. */
  plain: boolean;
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
const GLASS = 0x1b2226;
/** Tarred boards. */
const BLACK = 0x25221f;
const LAMP = 0xffc77a;
const DOOR = 0x5a4636;
const WOOD = 0x8b8078;
/** How deep the snow lies on a roof (m), and how far in from its edge it has rounded off to that. */
const SNOW_DEPTH = 0.36;
const SNOW_ROUND = 0.32;
/** The rounding's steps, as angles round it: from under its bulge over the roof's edge (-40°) up to the top (90°). */
const SNOW_LIP = [-40, 5, 45, 90].map((a) => (a * Math.PI) / 180);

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
    plain: facade === 'timber' && pick(p.id, 'trim')() < 0.5,
    chimney: dwelling ? pick(p.id, 'chimney')() * 1.1 - 0.55 : null,
    door: pick(p.id, 'door')(),
    // The pavilion is well kept, as in the photos of it.
    wear: 0.25 + wear() * (facade === 'lusthus' ? 0 : 0.75),
    seed: wear() * 100,
  };
}

/** What a face is made of, for the lines on it: smooth, upright boards, ribbed sheet, roof tiles, wooden shingles, snow or window glass. */
export enum Surface { smooth, boards, sheet, tiles, shingles, snow, glass }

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
  const grinsbol = isGrinsbol(stage.def);
  const dark = (stage.def.light ?? 'day') !== 'day';
  const at: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const kinds: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  const [ab, ac, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  for (const [p, look] of list) {
    const [hx, hz] = [p.hl!, p.hd!];
    const yaw = grinsbol && p.id === 1189168079352 ? p.yaw : look.yaw;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const world = (x: number, z: number) => [p.x + x * cos + z * sin, p.z - x * sin + z * cos] as const;
    const ground = (x: number, z: number) => stage.sceneryHeightAt(...world(x, z)) - p.y;
    /** Where the walls begin (m), which their dirt goes by. */
    let sill = 0;
    /** A flat face, counter-clockwise from outside, its lines running up from its first edge. */
    const face: Face = (points, hex, surface = Surface.smooth, glow = 0) => {
      const [a, b, d] = [points[0]!, points[1]!, points[points.length - 1]!];
      ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      n.crossVectors(ab, ac.set(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize();
      ab.normalize();
      ac.crossVectors(n, ab);
      c.setHex(hex);
      const first = at.length / 3;
      for (const q of points) {
        const [x, z] = world(q[0], q[2]);
        at.push(x, p.y + q[1], z);
        normals.push(n.x * cos + n.z * sin, n.y, -n.x * sin + n.z * cos);
        colors.push(c.r, c.g, c.b);
        // Metres along and up the face, from the building's own middle.
        const u = q[0] * ab.x + q[1] * ab.y + q[2] * ab.z;
        const v = q[0] * ac.x + (q[1] - sill) * ac.y + q[2] * ac.z;
        // The roadside shed has horizontal siding.
        if (p.id === 431765874 && surface === Surface.boards) uvs.push(v, u);
        else uvs.push(u, v);
        kinds.push(surface, grinsbol && p.id === 431765874 ? 1.2 : look.wear, look.seed, glow);
      }
      for (let i = 1; i + 1 < points.length; i++) index.push(first, first + i, first + i + 1);
    };
    /** Snow lying `depth` m deep on what is `under` m high at z, rounded off and bulging out a little at its edges. */
    const snow = (x0: number, x1: number, z0: number, z1: number, depth: number, under: (z: number) => number) => {
      const round = (depth / SNOW_DEPTH) * SNOW_ROUND;
      const low = Math.sin(SNOW_LIP[0]!);
      const lip = SNOW_LIP.map((a) => ({ inset: round * (Math.cos(SNOW_LIP[0]!) - Math.cos(a)), up: (Math.sin(a) - low) / (1 - low) }));
      const top = lip.length - 1;
      /** How many rows across it from a to b: both roundings, and about every 1.5 m between them. */
      const rows = (a: number, b: number) => 2 * lip.length - 1 + Math.max(2, 2 * Math.round((b - a) / 3));
      const [nx, nz] = [rows(x0, x1), rows(z0, z1)];
      const points: THREE.Vector3[] = [];
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const [ii, kk] = [Math.min(i, nx - 1 - i), Math.min(k, nz - 1 - k)];
        // Which step of the rounding it is on, all the way round the roof, and how much that step cuts its corners.
        const step = Math.min(ii, kk, top);
        const { inset, up } = lip[step]!;
        const cut = step ? inset + round * 0.35 : 0;
        const place = (row: number, other: number, n: number, a: number, b: number) => {
          const near = Math.min(row, n - 1 - row);
          const inner = lip[top]!.inset + round * 0.35;
          const d = near > step ? cut + ((inner - cut) * (near - step)) / (top - step) : other > step ? inset : cut;
          if (near <= top) return row === near ? a + d : b - d;
          return a + inner + ((b - a - 2 * inner) * (row - top)) / (n - 1 - 2 * top);
        };
        const [x, z] = [place(i, kk, nx, x0, x1), place(k, ii, nz, z0, z1)];
        const lumps = 1 + 0.3 * roadNoise(x * 0.35 + look.seed, z * 0.5) + 0.2 * roadNoise(x * 1.1, z * 1.1 + look.seed);
        points.push(new THREE.Vector3(x, under(z) + depth * up * lumps, z));
      }
      const first = at.length / 3;
      const smooth = points.map(() => new THREE.Vector3());
      for (let i = 1; i < nx; i++) for (let k = 1; k < nz; k++) {
        const d = i * nz + k;
        const quad = [d - nz - 1, d - nz, d, d - 1] as const;
        n.crossVectors(ab.subVectors(points[quad[1]]!, points[quad[3]]!), ac.subVectors(points[quad[2]]!, points[quad[0]]!));
        for (const q of quad) smooth[q]!.add(n);
        index.push(...[quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]].map((q) => first + q));
      }
      c.setHex(SNOW);
      points.forEach((q, i) => {
        const [x, z] = world(q.x, q.z);
        n.copy(smooth[i]!).normalize();
        at.push(x, p.y + q.y, z);
        normals.push(n.x * cos + n.z * sin, n.y, -n.x * sin + n.z * cos);
        colors.push(c.r, c.g, c.b);
        uvs.push(q.x, q.z);
        kinds.push(Surface.snow, look.wear, look.seed, 0);
      });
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
      face([place(l, y, 0), place(r, y, 0), place(r, y, out), place(l, y, out)], hex);
      face([place(l, y, 0), place(l, y, out), place(l, y + h, out), place(l, y + h, 0)], hex);
      face([place(r, y, out), place(r, y, 0), place(r, y + h, 0), place(r, y + h, out)], hex);
    };
    const trim = look.plain ? BLACK : WHITE;
    /** A window: two panes set back in a frame, lit from inside in the dark. */
    const pane = (side: number, u: number, y: number, w: number, h: number) => {
      const bar = 0.08;
      panel(side, u, y + bar / 2, w - bar, h - bar, 0.015, dark ? LAMP : GLASS, dark ? Surface.smooth : Surface.glass, dark ? 1 : 0);
      for (const k of [-1, 0, 1]) panel(side, u + (k * (w - bar)) / 2, y, k ? bar : bar * 0.7, h, k ? 0.07 : 0.055, trim);
      for (const yy of [y, y + h - bar]) panel(side, u, yy, w, bar, 0.07, trim);
    };

    if (look.facade === 'lusthus') {
      sill = (stage.waterAt(p.x, p.z) ?? p.y) - p.y;
      buildLusthus(face, sill, ground, winter);
      continue;
    }
    const dairy = grinsbol && p.id === 431765872;
    const lakeside = grinsbol && p.id === 1189168079352;
    const hillside = p.id === 900000003600;
    const farm = p.kind === 'barn';
    const hall = look.facade === 'hall';
    // The ground at the corners and in the middle of the front and back.
    const [front, ...around] = [[0, -hz], [0, hz], [-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].map(([x, z]) => ground(x!, z!)) as [number, ...number[]];
    const lowest = Math.min(0, front, ...around);
    // The uphill end stands more than three metres above the low corner.
    const floor = Math.min(hillside ? Infinity : farm ? 1.2 : 2, Math.max(0, front, ...around)) + (farm ? 0 : 0.25);
    const wall = floor + (p.kind === 'shed' ? 2.2 : farm ? Math.min(6, 3.5 + hz * 0.25) : HOUSE_SIZE.house[2] + (look.floors - 1) * 2.7) - (farm ? 0 : 0.25);
    const ridge = hall ? Math.min(3, Math.max(1, hz * 0.3)) : Math.min(5, Math.max(1, hz * 0.8));
    const paint = lakeside ? 0xb34632 : p.id === 431765874 && grinsbol ? 0xbb5542 : hillside ? PAINT.falu : hall ? SHEETS[Math.floor(look.seed) % SHEETS.length]! : PAINT[look.facade];
    const skin = hall ? Surface.sheet : look.facade === 'plaster' ? Surface.smooth : Surface.boards;
    const foot = lowest - 1;
    const plinth = floor + (farm ? 0.3 : 0);
    sill = plinth;

    if (grinsbol && p.id === 900000003590) {
      // Low paddock shelter with a single sloping roof.
      const back = floor + 1.95, front = floor + 1.35;
      box(-hx, hx, foot, front, -hz, hz, 0x684338, Surface.boards);
      face([[-hx, front, hz], [hx, front, hz], [hx, back, hz], [-hx, back, hz]], 0x684338, Surface.boards);
      for (const dir of [-1, 1]) {
        const x = dir * hx;
        const gable: P3[] = [[x, front, hz], [x, front, -hz], [x, back, hz]];
        face(dir > 0 ? gable : gable.reverse(), 0x684338, Surface.boards);
      }
      const w = hx + 0.26, d = hz + 0.24;
      face([[-w, front - 0.04, -d], [-w, back + 0.04, d], [w, back + 0.04, d], [w, front - 0.04, -d]], 0x9b9589, Surface.sheet);
      // A folded edge catches the light even from below the shed.
      box(-w, w, front - 0.16, front - 0.04, -d - 0.02, -d + 0.02, 0xb8b1a1);
      box(-w, w, back - 0.08, back + 0.04, d - 0.02, d + 0.02, 0xb8b1a1);
      for (const dir of [-1, 1]) {
        const x = dir * w;
        const lip: P3[] = [[x, back - 0.08, d], [x, front - 0.16, -d], [x, front - 0.04, -d], [x, back + 0.04, d]];
        face(dir > 0 ? lip : lip.reverse(), 0xb8b1a1);
      }
      continue;
    }
    // Walls, the gables up to the ridge, and the plinth.
    face([[hx, foot, -hz], [-hx, foot, -hz], [-hx, wall, -hz], [hx, wall, -hz]], paint, skin);
    face([[-hx, foot, hz], [hx, foot, hz], [hx, wall, hz], [-hx, wall, hz]], paint, skin);
    face([[-hx, foot, -hz], [-hx, foot, hz], [-hx, wall, hz], [-hx, wall + ridge, 0], [-hx, wall, -hz]], paint, skin);
    face([[hx, foot, hz], [hx, foot, -hz], [hx, wall, -hz], [hx, wall + ridge, 0], [hx, wall, hz]], paint, skin);
    for (const [side, w] of [[0, hx], [1, hx], [2, hz], [3, hz]] as const) panel(side, 0, foot, w * 2 + 0.08, plinth - foot, 0.05, STONE);
    if (lakeside) {
      // Cross gable on the garden facade, with white corner boards and bargeboards.
      const y = wall - 0.3;
      const apex = y + 2.05;
      const z = -hz - 1.1;
      box(-1.6, 4.4, foot, y, z, -hz, paint, Surface.boards);
      face([[4.4, y, z], [-1.6, y, z], [1.4, apex, z]], paint, Surface.boards);
      for (const dir of [-1, 1]) {
        const x = 1.4 + dir * 3.25;
        const top: P3[] = [[1.4, apex, z - 0.25], [x, y - 0.17, z - 0.25], [x, y - 0.17, -hz + 2.5], [1.4, apex, -hz + 2.5]];
        face(dir > 0 ? top.slice().reverse() : top, 0xabb3b7, Surface.sheet);
        const trim: P3[] = [top[0]!, top[1]!, [x, y - 0.36, z - 0.25], [1.4, apex - 0.19, z - 0.25]];
        face(dir > 0 ? trim : trim.reverse(), WHITE);
        box(1.34 + dir * 2.95, 1.46 + dir * 2.95, plinth, y, z - 0.08, z, WHITE);
      }
      for (const h of [plinth + 0.9, y + 0.16]) {
        box(0.82, 1.98, h, h + 1.02, z - 0.05, z, WHITE);
        for (const u of [0.91, 1.44]) box(u, u + 0.45, h + 0.09, h + 0.93, z - 0.07, z - 0.05, GLASS);
      }
    }
    // The farm above the lake has a limewashed lower storey with three small gable windows.
    if (dairy) {
      for (const side of [0, 1, 2, 3]) panel(side, 0, plinth, 2 * (side < 2 ? hx : hz), 2.45, 0.012, 0xdedbc8);
      for (const side of [2, 3]) {
        for (const u of [-3.2, 0, 3.2]) pane(side, u, plinth + 1, 1.35, 0.76);
        for (const u of [-0.56, 0, 0.56]) panel(side, u, wall + ridge * 0.48, 0.23, 0.85, 0.04, 0x392c28);
      }
      for (const side of [0, 1]) {
        for (const u of [-hx + 3.6, hx - 3.6]) {
          panel(side, u, plinth, 2.45, 2.9, 0.08, 0x302725);
          panel(side, u - 1.66, plinth, 0.92, 2.9, 0.13, 0x894435, Surface.boards);
        }
      }
    }
    if (grinsbol && p.id === 431765874) {
      // Weathered boards, corner downpipes and iron straps on the trackside shed.
      for (const dir of [-1, 1]) {
        const z = dir * (hz + 0.32);
        box(-hx - 0.21, hx + 0.21, wall - 0.32, wall - 0.19, z - 0.06, z + 0.06, 0x534c40);
        for (const x of [-hx + 0.12, hx - 0.12]) box(x - 0.055, x + 0.055, plinth, wall - 0.23, z - 0.055, z + 0.055, 0x6a645f);
      }
      for (const side of [0, 1, 2, 3]) {
        const w = side < 2 ? hx : hz;
        for (let h = plinth; h < wall - 0.2; h += 0.19) panel(side, 0, h, w * 2, 0.023, 0.018, 0x512d25);
        for (const h of [plinth + 0.4, wall - 0.44]) panel(side, w - 0.47, h, 0.8, 0.068, 0.039, 0x755446);
      }
    }
    // White boards at the corners, but on plaster, sheet and plain barns.
    if (skin === Surface.boards && !look.plain) for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const [a, b] = [x * (hx - 0.04), z * (hz - 0.04)];
      box(a - 0.08, a + 0.08, plinth, wall, b - 0.08, b + 0.08, WHITE);
    }

    // The roof: two slabs from the ridge out past the eaves and gables, boards along the gables of a wooden one.
    const eave = 0.3;
    const thick = 0.12;
    const [rx, rz, low] = [hx + eave, hz + eave, wall - (ridge * eave) / hz];
    const roof = lakeside || p.id === 431765873 || p.id === 431765874 || p.id === 900000000874 ? 2 : look.roof;
    const cover = lakeside ? 0xbac7cd : p.id === 431765874 ? 0xb49883 : hall ? 0x777d7f : ROOFS[roof]!;
    const tiled = hall || roof === 2 ? Surface.sheet : Surface.tiles;
    const edge = skin === Surface.boards ? trim : cover;
    for (const s of [-1, 1]) {
      const top = (x: number, z: 0 | 1, y = thick): P3 => [x * s, (z ? low : wall + ridge) + y, z * rz * s];
      if (grinsbol && p.id === 431765874) {
        for (let x = -rx + 0.24; x < rx - 0.05; x += 0.64) {
          face([top(x, 1, 0.14), top(x + 0.04, 1, 0.14), top(x + 0.04, 0, 0.14), top(x, 0, 0.14)], 0x483e33);
        }
      }
      if (!winter) face([top(-rx, 1), top(rx, 1), top(rx, 0), top(-rx, 0)], cover, tiled);
      face([top(rx, 1, 0), top(-rx, 1, 0), top(-rx, 0, 0), top(rx, 0, 0)], 0x4a4038);
      face([top(-rx, 1, -0.06), top(rx, 1, -0.06), top(rx, 1), top(-rx, 1)], edge);
      face([top(rx, 1, -0.12), top(rx, 0, -0.12), top(rx, 0), top(rx, 1)], edge);
      face([top(-rx, 0, -0.12), top(-rx, 1, -0.12), top(-rx, 1), top(-rx, 0)], edge);
    }

    if (winter) {
      // Rounded over the ridge too, by less than the snow is deep there.
      const slope = ridge / hz;
      const bend = Math.min(0.3, (0.45 * SNOW_DEPTH) / slope);
      snow(-rx, rx, -rz, rz, SNOW_DEPTH, (z) => wall + ridge + thick - slope * Math.min(rz, Math.hypot(z, bend * (1 - Math.abs(z) / rz))));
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
      // Timber: a pair of plank doors in a frame, a hatch to the loft in each gable, and small stable windows at the back.
      const w = Math.min(3.2, hx * 2 - 1);
      const h = Math.min(3.4, wall - level - 0.4);
      const u = (look.door - 0.5) * Math.max(0, hx * 2 - w - 3) * 0.6;
      panel(0, u, level, w, h, 0.06, trim);
      for (const k of [-1, 1]) panel(0, u + (k * (w - 0.22)) / 4, level, w / 2 - 0.16, h - 0.16, 0.1, 0x6b2519, Surface.boards);
      if (ridge > 1.8) for (const side of [2, 3]) {
        panel(side, 0, wall + 0.1, 1.2, 1.2, 0.06, trim);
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
      box(-u - 0.8, -u + 0.8, foot, floor - 0.04, -hz - 0.9, -hz, STONE);
      if (winter) snow(-u - 0.8, -u + 0.8, -hz - 0.9, -hz, 0.12, () => floor - 0.04);
      if (look.chimney !== null) {
        if (hz > 2.8) for (const side of [2, 3]) pane(side, 0, wall + ridge * 0.12, 0.9, Math.min(1, ridge * 0.4));
        if (lakeside) {
          for (const side of [2, 3]) for (const u of [-2.4, 2.4]) pane(side, u, floor + 0.8, 1.3, 1.45);
        }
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
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, houseMaterial(dark, grinsbol));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** How wide a wall's boards are (m), how much of that the batten over each joint takes, and how far it stands out (m). */
const BOARD = 0.24;
const BATTEN = 0.24;
const PROUD = 0.022;

/**
 * The faces' colours with boards, ribs or tiles drawn on, fading out before they are too fine to show, and weathering. The
 * boards' battens stand out and catch the light, and each board has its own tone and grain.
 */
function houseMaterial(dark: boolean, grinsbol: boolean): THREE.MeshToonNodeMaterial {
  const house = attribute('house', 'vec4');
  const [surface, wear, seed, glow] = [house.x, house.y, house.z, house.w];
  const on = (s: Surface) => surface.sub(s).abs().lessThan(0.5).toFloat();
  /** How well what comes back every `k` whole numbers shows, 0–1: not at all where a pixel covers half of it. */
  const shown = (k: THREE.Node<'float'>) => smoothstep(0.2, 0.55, fwidth(k)).oneMinus();
  /** A line `w` of the way across every `step` m of `v`, 0–1. */
  const lines = (v: THREE.Node<'float'>, step: number, w: number) => {
    const k = v.div(step);
    const d = fract(k).sub(0.5).abs().mul(2);
    return smoothstep(float(1 - w).sub(fwidth(k)), float(1).sub(w / 2), d).mul(shown(k));
  };
  const p = uv();
  const boards = on(Surface.boards);
  const snowy = on(Surface.snow);
  const k = p.x.div(BOARD).toVar();
  const fine = shown(k).mul(boards).toVar();
  // From 0 in the middle of a board to 1 in the middle of the batten beside it, which is a board of its own to the noise.
  const across = fract(k).sub(0.5).abs().mul(2).toVar();
  const batten = smoothstep(1 - BATTEN - 0.1, 1 - BATTEN + 0.04, across);
  const crease = smoothstep(1 - BATTEN - 0.2, 1 - BATTEN - 0.04, across).mul(batten.oneMinus());
  const plank = k.floor().add(across.greaterThan(1 - BATTEN).select(k.fract().round().add(0.5), 0));
  const tone = fract(plank.mul(12.9898).add(seed).sin().mul(43758.5453)).sub(0.5);
  // The relief fades out sooner than the lines: its edges are narrower, and flicker once a pixel is as wide.
  const relief = batten.mul(PROUD).mul(smoothstep(0.05, 0.14, fwidth(k)).oneMinus()).mul(boards);
  const grain = groundNoise(vec2(p.x.mul(34), p.y.mul(1.1).add(plank.mul(7.3)))).mul(shown(p.x.mul(34)));
  // Splashed and faded just above the plinth, higher in some places than in others.
  const patches = groundNoise(p.mul(0.25).add(seed)).toVar();
  const splashed = smoothstep(0, 1.1, p.y.add(patches.mul(0.6))).oneMinus().mul(boards).mul(wear);
  const drawn = crease.mul(fine).mul(0.42)
    .add(lines(p.x, 0.45, 0.5).mul(on(Surface.sheet)).mul(0.16))
    .add(lines(p.y, 0.36, 0.3).mul(0.26).add(lines(p.x, 0.3, 0.3).mul(0.12)).mul(on(Surface.tiles)))
    .add(lines(p.y, 0.13, 0.35).mul(0.34).add(lines(p.x, 0.12, 0.25).mul(0.1)).mul(on(Surface.shingles)))
    .add(splashed.mul(0.6));
  // Stains longer up and down than across, on what has weathered; snow has none.
  const stains = groundNoise(vec2(p.x.mul(0.9), p.y.mul(0.3)).add(seed)).mul(0.16).add(patches.mul(0.14)).sub(0.06).mul(wear).mul(snowy.oneMinus());
  const planks = tone.mul(0.42).add(grain.mul(0.3)).mul(fine).mul(wear.mul(0.6).add(0.4));
  const material = new THREE.MeshToonNodeMaterial();
  // Where the paint has worn thin along the grain, grey wood shows.
  const bare = smoothstep(0, 0.6, grain.add(patches.mul(0.5))).mul(wear).mul(fine).mul(0.3);
  material.colorNode = mix(attribute('color', 'vec3'), color(WOOD), bare).mul(drawn.oneMinus()).mul(stains.add(planks).add(1));
  if (grinsbol) {
    // Mottled oxidation along the seams of the old shed, and faded boards.
    const weathered = smoothstep(1, 1.15, wear);
    const streak = groundNoise(vec2(p.x.mul(4), p.y.mul(0.85)));
    const rust = smoothstep(-0.15, 0.38, patches.add(streak.mul(0.66))).mul(on(Surface.sheet)).mul(weathered);
    material.colorNode = material.colorNode.mul(mix(vec3(1), vec3(1.06, 0.65, 0.49), rust))
      .mul(tone.mul(0.53).add(streak.mul(0.32)).add(0.24).mul(weathered).mul(fine).add(1));
  }
  const lumps = groundNoise(p.mul(2.3).add(seed)).mul(0.02).add(groundNoise(p.mul(9)).mul(0.004)).mul(snowy);
  material.normalNode = bumped(normalViewGeometry, relief.add(lumps));
  // By day the panes mirror the sky over a dark treeline, each a little askew as old glass is.
  const way = reflectVector.add(groundNoise(p.mul(1.7).add(seed)).mul(0.12)).normalize();
  const mirrored = skyAt(way).mul(smoothstep(0.02, 0.22, way.y).mul(0.85).add(0.15)).mul(schlick(0.12));
  material.emissiveNode = dark ? vec3(1, 0.456, 0.102).mul(1.6).mul(glow) : mirrored.mul(on(Surface.glass));
  return material;
}
