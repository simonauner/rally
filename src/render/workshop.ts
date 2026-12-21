/**
 * The rooms the car is shown in: the garage's workshop round the turntable, seen from +z only since it turns with the
 * camera (carSelect.ts), and the tent the car is repaired in between a championship's stages, seen from inside all the
 * way round. The car stands at the origin, on y = 0.
 */

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarModel, Sponsor } from '../physics/params';
import { Stage } from '../physics/stage';
import { skyTone } from './lighting';
import coiloverPicture from '../assets/workshop/coilover.webp';
import cordlessDrillPicture from '../assets/workshop/cordlessDrill.webp';
import flightCasePicture from '../assets/workshop/flightCase.webp';
import floorJackPicture from '../assets/workshop/floorJack.webp';
import fuelCanPicture from '../assets/workshop/fuelCan.webp';
import oilDrumPicture from '../assets/workshop/oilDrum.webp';
import oilDrumGreenPicture from '../assets/workshop/oilDrumGreen.webp';
import serviceVanPicture from '../assets/workshop/serviceVan.webp';
import shelfPicture from '../assets/workshop/shelf.webp';
import teamBenchPicture from '../assets/workshop/teamBench.webp';
import toolBoardPicture from '../assets/workshop/toolBoard.webp';
import toolTrolleyPicture from '../assets/workshop/toolTrolley.webp';
import toolTrolleyDarkPicture from '../assets/workshop/toolTrolleyDark.webp';
import wasteBinPicture from '../assets/workshop/wasteBin.webp';
import wheelPicture from '../assets/workshop/wheel.webp';
import workbenchPicture from '../assets/workshop/workbench.webp';
import { coilover } from './models/workshop/coilover';
import { cordlessDrill } from './models/workshop/cordlessDrill';
import { flightCase } from './models/workshop/flightCase';
import { floorJack } from './models/workshop/floorJack';
import { fuelCan } from './models/workshop/fuelCan';
import { oilDrum } from './models/workshop/oilDrum';
import { serviceVan } from './models/workshop/serviceVan';
import { shelf } from './models/workshop/shelf';
import { teamBench } from './models/workshop/teamBench';
import { toolBoard } from './models/workshop/toolBoard';
import { toolTrolley } from './models/workshop/toolTrolley';
import { wasteBin } from './models/workshop/wasteBin';
import { wheel } from './models/workshop/wheel';
import { workbench } from './models/workshop/workbench';
import { picturedGeometry, type PicturedData } from './models/model';
import { logoTexture, SPONSORS } from './sponsorSigns';
import { buildStage } from './stage';
import { treeGeometry, type TreePart } from './trees';

/** The floor, a little under the turntable's top. */
const FLOOR = -0.08;
/** The floor and side walls reach past the camera, 14 m out. */
const FRONT = 15;
const UP = new THREE.Vector3(0, 1, 0);

/** A box standing at (x, y, z), y up from the floor. */
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, yaw = 0): TreePart => ({
  geo: new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, FLOOR + y + h / 2, z),
  color,
});
/** A pole from one point to another, heights up from the floor. */
const pole = (from: [number, number, number], to: [number, number, number], r: number, color: number): TreePart => {
  const a = new THREE.Vector3(...from);
  const d = new THREE.Vector3(...to).sub(a);
  const turn = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  return { geo: new THREE.CylinderGeometry(r, r, d.length(), 8).applyQuaternion(turn).translate(a.x + d.x / 2, FLOOR + a.y + d.y / 2, a.z + d.z / 2), color };
};
export interface Room {
  group: THREE.Group;
  /** What hangs overhead, hidden while the camera is above it so the car shows from there too. Casts no shadow, which would come and go with it. */
  roof?: { group: THREE.Group; top: number };
  /** Half the width and length of a room the player looks around in from inside, with the car still on its floor; without it the car turns on the turntable. */
  inside?: { x: number; z: number };
  /** Where the room's own lamps hang, in its space, lit from dusk to dawn; without them one over the car. */
  lamps?: THREE.Vector3[];
  /** Lit by its own lamps at any hour, in a white that is not the sky's: the time of day does not reach in. */
  lit?: boolean;
  /** The paint's reflection map (lighting.ts' roomMirror): the lamps' height over the car's middle, the rows' spacing and offset from the car's middle, and 1 where the rows are spaced along z. */
  mirror?: { height: number; spacing: number; across: 0 | 1; offset: number; strength?: number };
}

/** What stands in the room: one draw call, inked like the cars. */
function props(parts: TreePart[], castShadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(treeGeometry(parts), new THREE.MeshToonMaterial({ vertexColors: true }));
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/** Where a thing stands: x, height over the floor, z, and how far it is turned (rad). */
type Place = readonly [x: number, y: number, z: number, yaw?: number];
/** A thing from blender/props.py with its picture on, once at each place: one draw call. */
function things(data: PicturedData, picture: string, places: Place[]): THREE.Mesh {
  const map = new THREE.TextureLoader().load(picture);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const geos = places.map(([x, y, z, yaw = 0]) => picturedGeometry(data).rotateY(yaw).translate(x, FLOOR + y, z));
  const mesh = new THREE.Mesh(mergeGeometries(geos)!, new THREE.MeshToonMaterial({ map }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
/** Wheels lying in a stack, each turned its own way. */
const stack = (n: number, x: number, z: number) => Array.from({ length: n }, (_, i): Place => [x + 0.02 * (i % 2), i * 0.21, z, i * 2.3 + x + z]);

/** Walls, floor and roof, seen from inside only. */
function shell(parts: TreePart[]): THREE.Mesh {
  const mesh = new THREE.Mesh(treeGeometry(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

/** What shines: the lamps white, and windows in the sky's colour. */
function glowing(geos: THREE.BufferGeometry[], sky = false, brightness = 1): THREE.Mesh {
  // Over 1 is only seen in the paint's mirror (the cube is half float), as a lamp's streak on the bonnet.
  const mat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0xfff6e0).multiplyScalar(brightness) });
  if (sky) mat.colorNode = skyTone;
  return new THREE.Mesh(mergeGeometries(geos)!, mat);
}

/** A sponsor's cloth banner, its middle at (x, y, z), facing +z turned by `yaw`. */
function banner(sponsor: Sponsor, w: number, h: number, x: number, y: number, z: number, yaw = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: logoTexture(sponsor, w, h) }));
  mesh.position.set(x, FLOOR + y, z);
  mesh.rotation.y = yaw;
  mesh.receiveShadow = true;
  return mesh;
}

/** The workshop the player's cars stand in, with a banner of each team whose maker built one of the cars with `bodies`. */
export function garageRoom(bodies: CarModel['body'][]): Room {
  const [LEFT, RIGHT, BACK, TOP] = [-5.6, 10, -5.5, 4.4];
  const [w, d, x, z] = [RIGHT - LEFT, FRONT - BACK, (LEFT + RIGHT) / 2, (FRONT + BACK) / 2];
  /** The walls are painted to shoulder height and white above. */
  const DADO = 1.3;
  const [paint, white] = [0x6f8f8a, 0xe4e2d8];
  const wall = (len: number, yaw: number, wx: number, wz: number): TreePart[] => [
    { geo: new THREE.PlaneGeometry(len, DADO).rotateY(yaw).translate(wx, FLOOR + DADO / 2, wz), color: paint },
    { geo: new THREE.PlaneGeometry(len, TOP - DADO).rotateY(yaw).translate(wx, FLOOR + (TOP + DADO) / 2, wz), color: white },
  ];
  const line = (lw: number, ld: number, lx: number, lz: number): TreePart => ({ geo: new THREE.PlaneGeometry(lw, ld).rotateX(-Math.PI / 2).translate(lx, FLOOR + 0.01, lz), color: 0xe0b63a });
  const group = new THREE.Group();
  group.add(
    shell([
      { geo: new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, FLOOR, z), color: 0xa3a29c },
      ...wall(w, 0, x, BACK),
      ...wall(d, Math.PI / 2, LEFT, z),
      ...wall(d, -Math.PI / 2, RIGHT, z),
      // The bay the turntable stands in.
      line(0.1, 8.4, -3.9, 0.2),
      line(0.1, 8.4, 3.9, 0.2),
      line(7.9, 0.1, 0, -4),
    ]),
    // The workbench with its vice, and the tool board above it.
    things(workbench, workbenchPicture, [[-2.2, 0, BACK + 0.45]]),
    things(toolBoard, toolBoardPicture, [[-2.2, 1.35, BACK + 0.01]]),
    things(toolTrolley, toolTrolleyPicture, [[0.5, 0, BACK + 0.5]]),
    // The shelves of oil and paint, with wheels on the lowest.
    things(shelf, shelfPicture, [[2.8, 0, BACK + 0.35]]),
    things(wheel, wheelPicture, [...[2, 2.75, 3.5].map((x): Place => [x, 0.2, BACK + 0.4, x]), ...stack(4, -4.9, -3.4), ...stack(3, -4.9, -2.6)]),
    things(oilDrum, oilDrumPicture, [[5, 0, BACK + 0.6]]),
    things(oilDrum, oilDrumGreenPicture, [[5.7, 0, BACK + 0.6, 2]]),
    glowing([1.9, 3.7].map((wx) => new THREE.PlaneGeometry(1.5, 0.8).translate(wx, FLOOR + 3.1, BACK + 0.02)), true),
  );
  // One spot for each maker. The room turns with the camera, so only the back wall and the back of the left one show:
  // the most seen first, over the tool board, beside the shelves, between them, left of the board, then on the left
  // wall, and last over the shelves, half out of the picture on a wide screen. [x, y, z, yaw, width]
  const spots = [
    [-2.2, 3, BACK + 0.02, 0, 3.2],
    [5.6, 2.55, BACK + 0.02, 0, 2],
    [0.45, 2.15, BACK + 0.02, 0, 1.6],
    [5.6, 1.75, BACK + 0.02, 0, 2],
    [-4.7, 2.4, BACK + 0.02, 0, 1.5],
    [-4.7, 1.7, BACK + 0.02, 0, 1.5],
    [0.45, 1.5, BACK + 0.02, 0, 1.6],
    ...[2.4, 1.7].flatMap((sy) => [-3.6, -1.4].map((sz) => [LEFT + 0.02, sy, sz, Math.PI / 2, 2])),
    [5.6, 3.25, BACK + 0.02, 0, 2],
  ] as const;
  const teams = new Map((bodies.length ? bodies : (['kvarn240'] as const)).map((b) => [team(b).name, team(b)]));
  [...teams.values()].slice(0, spots.length).forEach((sp, i) => {
    const [bx, by, bz, yaw, bw] = spots[i]!;
    group.add(banner(sp, bw, bw * 0.19, bx, by, bz, yaw));
  });
  const roof = new THREE.Group();
  const lamps = [-2.6, 2.6, 7];
  roof.add(
    shell([{ geo: new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2).translate(x, FLOOR + TOP, z), color: 0xc9c8c0 }]),
    props([...[-3, 1].map((bz) => box(w, 0.25, 0.15, x, TOP - 0.25, bz, 0x6a7075)), ...lamps.map((lx) => box(0.3, 0.08, 2.6, lx, 3.72, -1.5, 0x4a4f54))], false),
    glowing(lamps.map((lx) => new THREE.BoxGeometry(0.2, 0.05, 2.5).translate(lx, FLOOR + 3.69, -1.5))),
  );
  group.add(roof);
  return { group, roof: { group: roof, top: TOP }, mirror: { height: 3.1, spacing: 5.2, across: 0, offset: 2.6 } };
}

/** The car dealer's hall: white walls, a polished floor and strip lights hanging over the car, on at any hour. */
export function dealerRoom(): Room {
  const [LEFT, RIGHT, BACK, TOP] = [-9, 9, -7, 3.6];
  const [w, d, x, z] = [RIGHT - LEFT, FRONT - BACK, (LEFT + RIGHT) / 2, (FRONT + BACK) / 2];
  const wall = (len: number, yaw: number, wx: number, wz: number): TreePart[] => [
    { geo: new THREE.PlaneGeometry(len, TOP).rotateY(yaw).translate(wx, FLOOR + TOP / 2, wz), color: 0xa9a9a6 },
    // A dark skirting, so the white has an edge to the floor.
    // 1 cm off the wall, or the two planes z-fight along the whole edge.
    { geo: new THREE.PlaneGeometry(len, 0.25).rotateY(yaw).translate(wx + Math.sin(yaw) * 0.01, FLOOR + 0.125, wz + Math.cos(yaw) * 0.01), color: 0x4a4f54 },
  ];
  const group = new THREE.Group();
  group.add(
    shell([
      { geo: new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, FLOOR, z), color: 0x9a9da0 },
      ...wall(w, 0, x, BACK),
      ...wall(d, Math.PI / 2, LEFT, z),
      ...wall(d, -Math.PI / 2, RIGHT, z),
    ]),
  );
  // Two rows of tubes across the hall, hung on rods from the ceiling.
  const rows = [-5, -3.4, -2, -0.7, 0.6];
  const tubes = rows.flatMap((tz) => [-3, 0, 3].map((tx) => [tx, tz] as const));
  const hang = 2.6;
  const roof = new THREE.Group();
  roof.add(
    shell([{ geo: new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2).translate(x, FLOOR + TOP, z), color: 0xd9d9d4 }]),
    props(
      tubes.flatMap(([tx, tz]) => [
        box(2.5, 0.06, 0.1, tx, hang + 0.08, tz, 0x4a4f54),
        ...[-1, 1].map((e) => pole([tx + e * 1, TOP - 0.05, tz], [tx + e * 1, hang + 0.14, tz], 0.01, 0x3a3f44)),
      ]),
      false,
    ),
    glowing(tubes.map(([tx, tz]) => new THREE.BoxGeometry(2.4, 0.08, 0.14).translate(tx, FLOOR + hang + 0.04, tz)), false, 6),
  );
  group.add(roof);
  return { group, roof: { group: roof, top: TOP }, lamps: rows.map((tz) => new THREE.Vector3(0, hang, tz)), lit: true, mirror: { height: hang - 0.6, spacing: 1.5, across: 1, offset: 0 } };
}

/**
 * The rally road outside the service tent (at the origin), drawn as any stage's, with its ditches, edge posts and forest: it
 * passes the tent's open side (-x) and bends round its front (+z), where a lane leads in to the gravel the tent stands on.
 */
class Park extends Stage {
  constructor(winter: boolean) {
    const surface = winter ? 'snow' : 'gravel';
    const road = [[-19, -60], [-16, -30], [-15.5, 0], [-10, 17], [5, 24], [38, 27], [70, 24]];
    super({
      name: 'Service',
      version: '1.0.0',
      recordsSince: '1.0.0',
      winter,
      points: road.map(([x, z]) => ({ x: x!, z: z!, y: 0, width: 5.5, surface })),
      ways: [
        { points: [{ x: 0, z: -5 }, { x: 0, z: 3 }], width: 17, surface, rank: 1 },
        // From beyond the tent, or the lane's snowbanks would rise through its floor.
        { points: [{ x: 0, z: 11 }, { x: 0, z: 23 }], width: 5.5, surface, rank: 1 },
      ],
    });
    // Room for the tent and the van, boughs included.
    for (const t of this.trunks) if (Math.hypot(t.x, t.z + 1) < 14) t.hidden = true;
    // Edge posts every 6 m instead of 25, so some always show through the tent's openings.
    this.poles.length = 0;
    for (let s = 2; s < this.length; s += 6) {
      const p = this.poseAt(s);
      for (const side of [-1, 1]) {
        const off = side * (5.5 / 2 + 1.2);
        const x = p.x + Math.cos(p.heading) * off;
        const z = p.z - Math.sin(p.heading) * off;
        if (this.roadAt(x, z).d > 3.5) this.poles.push({ x, z, y: this.heightAt(x, z), s });
      }
    }
  }

  /** The road's edges are drawn sharp, as on the stages with laser-scanned ground. */
  override onFineGround(): boolean {
    return true;
  }
}

/** Jack stands with their saddles at these points, on four splayed legs from the floor (a room stands on y = 0). */
export function jackStands(tops: THREE.Vector3[]): THREE.Mesh {
  return props(
    tops.flatMap(({ x, y, z }) => {
      const h = y - FLOOR;
      return [
        ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([dx, dz]) => pole([x + dx! * 0.15, 0, z + dz! * 0.15], [x, h * 0.6, z], 0.015, 0xc23b2e)),
        pole([x, h * 0.45, z], [x, h - 0.03, z], 0.022, 0x9aa0a5),
        box(0.08, 0.03, 0.12, x, h - 0.03, z, 0x2b2e31),
      ];
    }),
  );
}

/** The service tent's inside, half its width and length, and the heights of the walls and the ridge. */
const TENT = { x: 6.6, z: 6.6, eaves: 3, ridge: 4.9 };

/** A one-sided piece of a tent wall seen from inside: `u` along it and `v` up from the floor, on the side `yaw` turns the back wall (-z) to. */
const cloth = (yaw: number, [u0, u1]: [number, number], [v0, v1]: [number, number], color: number, out = 0): TreePart => ({
  geo: new THREE.PlaneGeometry(u1 - u0, v1 - v0).translate((u0 + u1) / 2, FLOOR + (v0 + v1) / 2, -TENT.x - out).rotateY(yaw),
  color,
});
/** A coiled hose hanging at (x, y, z). */
const coil = (r: number, thick: number, turns: number, h: number, x: number, y: number, z: number, color: number): TreePart => {
  const at = (i: number) => new THREE.Vector3(x + r * Math.cos(i * 0.7), FLOOR + y + (h * i * 0.7) / (turns * Math.PI * 2), z + r * Math.sin(i * 0.7));
  const n = Math.round((turns * Math.PI * 2) / 0.7);
  return { geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n + 1 }, (_, i) => at(i))), n * 2, thick, 6), color };
};
/** The works teams by the maker their cars' bodies are named after; Kvarn's, Ljungby's and Corbeau's are also on the boards. */
const TEAMS: Record<string, Sponsor | undefined> = {
  kvarn: SPONSORS[0],
  ljung: SPONSORS[2],
  corbeau: SPONSORS[3],
  henry: { name: 'Henry Motorsport', fg: '#ffffff', bg: '#1d3f7a' },
  sora: { name: 'Sora World Rally Team', fg: '#f2d22e', bg: '#1b4a9a' },
  hoshi: { name: 'Hoshi Team Europe', fg: '#ffffff', bg: '#d0141c' },
  volpe: { name: 'Volpe Squadra Corse', fg: '#ffffff', bg: '#14234f' },
  brenner: { name: 'Brenner Rennsport', fg: '#1b1b1b', bg: '#c9cbcd' },
  arashi: { name: 'Arashi Rally Team', fg: '#e8202a', bg: '#1b1b1b' },
  kaze: { name: 'Kaze Racing', fg: '#d0141c', bg: '#ffffff' },
  bayern: { name: 'Bayern Motorsport', fg: '#1b2f6e', bg: '#f2f2ee' },
  nami: { name: 'Nami Rally Team', fg: '#ffffff', bg: '#2a7bbf' },
};

/** The team whose tent it is, by the maker its body is named after; a maker without a team has its name in plain letters. */
function team(body: CarModel['body']): Sponsor {
  const maker = body.match(/^[a-z]+/)![0];
  return TEAMS[maker] ?? { name: `${maker[0]!.toUpperCase()}${maker.slice(1)} Motorsport`, fg: '#ffffff', bg: '#1d3f7a' };
}

/**
 * Inside the service park's tent, where the car stands on the floor and the player looks around: white cloth on aluminium
 * frames, open to the road at the front (+z) and over a barrier on the car's right (-x), with a door to the van at the back.
 * The team's name is the maker's of the car with `body`.
 */
export function serviceTent(winter: boolean, body: CarModel['body']): Room {
  const { x: HX, z: HZ, eaves: EAVES, ridge: RIDGE } = TENT;
  const [steel, white, shade, blue] = [0x9aa0a5, 0xf4f2ec, 0xe2dfd6, 0x1d4f91];
  const group = new THREE.Group();
  const slope = Math.hypot(HX, RIDGE - EAVES);
  const lean = Math.atan2(RIDGE - EAVES, HX);
  const frames = [-HZ, -HZ / 3, HZ / 3, HZ].map((z) => z * 0.985);
  const gable = (yaw: number): TreePart => {
    const geo = new THREE.PlaneGeometry(HX * 2, RIDGE - EAVES, 2, 1).translate(0, FLOOR + (EAVES + RIDGE) / 2, -HZ);
    for (const i of [0, 2]) geo.getAttribute('position').setY(i, FLOOR + EAVES);
    return { geo: geo.rotateY(yaw), color: white };
  };
  const ground = (w: number, d: number, x: number, z: number, up: number, color: number): TreePart => ({ geo: new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, FLOOR + up, z), color });
  const [BACK, RIGHT, FRONT_WALL, LEFT] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  const TILE = HX / 6;
  group.add(
    // The cloth keeps the sun out, but for the open side and the door.
    Object.assign(shell([
      // Rubber tiles, and the sheet under the car against spilt oil, with the team's ring on it.
      ...Array.from({ length: 144 }, (_, i) => ground(TILE - 0.02, TILE - 0.02, -HX + TILE * ((i % 12) + 0.5), -HZ + TILE * (Math.floor(i / 12) + 0.5), 0.002, (i % 12) + Math.floor(i / 12) & 1 ? 0x44484d : 0x4b4f54)),
      ground(HX * 2, HZ * 2, 0, 0, 0, 0x2e3134),
      ground(5.6, 8.2, 0, 0, 0.01, 0xe4e1d9),
      { geo: new THREE.RingGeometry(2.35, 2.5, 64).rotateX(-Math.PI / 2).translate(0, FLOOR + 0.014, 0), color: blue },
      // The back wall round the door to the van.
      cloth(BACK, [-HX, -1.1], [0, EAVES], white),
      cloth(BACK, [1.1, HX], [0, EAVES], white),
      cloth(BACK, [-1.1, 1.1], [2.3, EAVES], white),
      gable(BACK),
      // The car's right: open above a barrier, the cloth gathered at the sides.
      cloth(RIGHT, [-HX, -4], [0, EAVES], white),
      cloth(RIGHT, [4, HX], [0, EAVES], white),
      cloth(RIGHT, [-4, 4], [2.4, EAVES], shade),
      cloth(LEFT, [-HX, HX], [0, EAVES], white),
      // The way in, its cloth rolled up.
      cloth(FRONT_WALL, [-HX, -2.6], [0, EAVES], white),
      cloth(FRONT_WALL, [2.6, HX], [0, EAVES], white),
      cloth(FRONT_WALL, [-2.6, 2.6], [2.8, EAVES], white),
      gable(FRONT_WALL),
      // The roof, every other length of cloth a shade darker so it reads as one.
      ...[1, -1].flatMap((side) =>
        [-1, 0, 1].map((i): TreePart => ({
          geo: new THREE.PlaneGeometry(slope, (HZ * 2) / 3).rotateX(Math.PI / 2).rotateZ(-side * lean).translate((side * HX) / 2, FLOOR + (EAVES + RIDGE) / 2, (i * HZ * 2) / 3),
          color: i ? white : shade,
        })),
      ),
    ]), { castShadow: true }),
    // The frames cast no shadow: they stand in the shade of the cloth.
    props(
      [
        ...frames.flatMap((z) =>
          [-HX, HX].flatMap((x) => [pole([x * 0.985, 0, z], [x * 0.985, EAVES, z], 0.06, steel), pole([x * 0.985, EAVES, z], [0, RIDGE - 0.05, z], 0.06, steel)]),
        ),
        ...[-HX * 0.985, 0, HX * 0.985].map((x) => pole([x, x ? EAVES : RIDGE - 0.05, -HZ], [x, x ? EAVES : RIDGE - 0.05, HZ], 0.05, steel)),
        ...[-1.1, 1.1].map((x) => pole([x, 0, -HZ + 0.03], [x, 2.3, -HZ + 0.03], 0.03, steel)),
        pole([-2.6, 2.75, HZ - 0.1], [2.6, 2.75, HZ - 0.1], 0.14, white),
        // Folds where the cloth is gathered beside the barrier.
        ...[-4, 4].flatMap((z) => [0, 1, 2].map((i) => pole([-HX + 0.08, 0, z + Math.sign(z) * i * 0.16], [-HX + 0.08, EAVES - 0.1, z + Math.sign(z) * i * 0.16], 0.09, i % 2 ? shade : white))),
        pole([-HX, 0.75, -4], [-HX, 0.75, 4], 0.03, steel),
      ],
      false,
    ),
    // The tool wall on the car's left: trolleys, a bench and the wheel rack.
    things(toolTrolley, toolTrolleyPicture, [[HX - 0.45, 0, -1.9, LEFT], [HX - 0.45, 0, -0.1, LEFT]]),
    things(toolTrolley, toolTrolleyDarkPicture, [[HX - 0.45, 0, -1, LEFT]]),
    things(teamBench, teamBenchPicture, [[HX - 0.5, 0, 2.6, LEFT]]),
    things(wheel, wheelPicture, [...stack(4, HX - 0.6, -5.6), ...stack(4, HX - 0.6, -4.85), ...stack(3, -HX + 0.6, -5.7), ...stack(4, -HX + 1.35, -5.8)]),
    // At the back: fuel, a water drum and a bin.
    things(fuelCan, fuelCanPicture, [2, 2.35, 2.7].map((x): Place => [x, 0, -HZ + 0.5])),
    things(oilDrum, oilDrumPicture, [[3.5, 0, -HZ + 0.6]]),
    things(wasteBin, wasteBinPicture, [[-2, 0, -HZ + 0.6]]),
    // Around the car: cases of tools, a spring strut, a drill, the jack and a tray of spanners.
    things(flightCase, flightCasePicture, [[-3.7, 0, 1.7, 1.2], [-3.9, 0, -0.4, 1.7], [3.6, 0, -1.9, -1.4]]),
    things(coilover, coiloverPicture, [[-3.1, 0, 0.6, 0.7]]),
    things(cordlessDrill, cordlessDrillPicture, [[-2.4, 0, 1.5, 0.6]]),
    things(floorJack, floorJackPicture, [[-3.4, 0, -3.2, 2.2]]),
    // The van outside the door.
    things(serviceVan, serviceVanPicture, [[0.6, 0, -HZ - 2.2]]),
    props([
      ...[box(0.5, 0.04, 0.32, 0, 0, 0, 0x8d949a), ...[-0.15, -0.05, 0.05, 0.15].map((x) => box(0.03, 0.03, 0.26, x, 0.03, 0, 0xd5d8da))].map(({ geo, color }) => ({ geo: geo.rotateY(0.3).translate(2.2, 0, 1.6), color })),
      // Air hoses in coils from the frames.
      ...[[-HX + 0.5, -HZ / 3], [HX - 0.5, HZ / 3], [1.7, -HZ + 0.4]].flatMap(([x, z]) => [coil(0.11, 0.013, 14, 1.3, x!, 1.5, z!, 0x2166c4), pole([x! + 0.11, 2.8, z!], [x!, EAVES + 0.1, z!], 0.013, 0x2166c4)]),
    ]),
    // Light strips along the eaves and the ridge, and over the door.
    glowing([
      ...[-HX, HX].map((x) => new THREE.BoxGeometry(0.05, 0.05, HZ * 1.9).translate(x * 0.97, FLOOR + EAVES - 0.12, 0)),
      new THREE.BoxGeometry(0.06, 0.06, HZ * 1.9).translate(0, FLOOR + RIDGE - 0.2, 0),
      new THREE.BoxGeometry(HX * 1.9, 0.05, 0.05).translate(0, FLOOR + EAVES - 0.12, -HZ * 0.98),
    ]),
    // Names on the barrier and the long wall, and the team's in grey on the gables.
    ...(
      [
        [team(body), RIGHT, 0, 0.37, 8, 0.7],
        [SPONSORS[5]!, LEFT, 0.2, 2.2, 5, 0.8],
        [{ name: team(body).name, fg: '#b9b6ae', bg: '#f4f2ec' }, BACK, 0, 3.7, 4.6, 0.8],
        [{ name: team(body).name, fg: '#b9b6ae', bg: '#f4f2ec' }, FRONT_WALL, 0, 3.7, 4.6, 0.8],
      ] as const
    ).map(([sponsor, yaw, u, v, w, h]) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(u, FLOOR + v, -HX + 0.02).rotateY(yaw), new THREE.MeshLambertMaterial({ map: logoTexture(sponsor, w, h) }));
      mesh.receiveShadow = true;
      return mesh;
    }),
  );
  const outside = buildStage(new Park(winter));
  // Just under the tent's floor, the gravel or snow road it stands on included, which lies 7 cm up (buildUnpavedWays).
  outside.position.y = FLOOR - 0.12;
  group.add(outside);
  // A lamp under each half of the strips along the eaves and the ridge, and one over the door.
  const lamps = [
    ...[-1, 0, 1].flatMap((side) => [-0.5, 0.5].map((z) => new THREE.Vector3(side * (HX - 0.4), FLOOR + (side ? EAVES - 0.3 : RIDGE - 0.4), z * HZ))),
    new THREE.Vector3(0, FLOOR + EAVES - 0.3, -HZ + 0.4),
  ];
  // The strips run along z at the eaves and the ridge, a lamp row every half width; weaker than the garage's, the daylight is what lights a tent.
  return { group, inside: { x: HX, z: HZ }, lamps, mirror: { height: (EAVES + RIDGE) / 2 - 0.7, spacing: HX, across: 0, offset: 0, strength: 0.5 } };
}
