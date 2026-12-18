import { CatmullRomCurve3, Vector3 } from 'three';
import { BALE_RADIUS } from './barriers';
import { TYRE_GRIP, type SurfaceId, type TyreType } from './surfaces';
import { gripOf, type Weather } from './weather';
import { ALGSJOTORP } from './real/algsjotorp';
import { ANDERSVATTNET } from './real/andersvattnet';
import { BACK } from './real/back';
import { BACKELID } from './real/backelid';
import { BJURERUD } from './real/bjurerud';
import { BOCKHAMMAR } from './real/bockhammar';
import { BOTVIDSTORP } from './real/botvidstorp';
import { BYGDSILJUM } from './real/bygdsiljum';
import { ANGEBACKSTORP } from './real/angebackstorp';
import { ANGEBACKSTORP_2026 } from './real/angebackstorp2026';
import { COLINS } from './real/colins';
import { DALVIK } from './real/dalvik';
import { DREMO } from './real/dremo';
import { GARDSJO } from './real/gardsjo';
import { GODKARRA } from './real/godkarra';
import { GRONLUND } from './real/gronlund';
import { HEMLINGE } from './real/hemlinge';
import { KARETORP } from './real/karetorp';
import { KOLKSELE } from './real/kolksele';
import { KOLKSELE_WHOLE } from './real/kolkseleWhole';
import { KLICKESTA } from './real/klickesta';
import { KNUTSBERG } from './real/knutsberg';
import { LISJO } from './real/lisjo';
import { LOVHOJDEN } from './real/lovhojden';
import { NYA_LARSBO } from './real/nyalarsbo';
import { OKNABY } from './real/oknaby';
import { OLME } from './real/olme';
import { ORMKARRET } from './real/ormkarret';
import { ROYAL_FOREST } from './real/royalForest';
import { SARSJOLIDEN } from './real/sarsjoliden';
import { SARSJOLIDEN_WHOLE } from './real/sarsjolidenWhole';
import { SAXRONNINGEN } from './real/saxronningen';
import { STAFFAS } from './real/staffas';
import { STENSJON } from './real/stensjon';
import { STOCKTORP } from './real/stocktorp';
import { STUBBETORP } from './real/stubbetorp';
import { TRAFORS } from './real/trafors';
import { TRUGSBO } from './real/trugsbo';
import { TUNKARLSBO } from './real/tunkarlsbo';
import { TYBBLE } from './real/tybble';
import { VANNAS } from './real/vannas';
import { VANNAS_WHOLE } from './real/vannasWhole';
import { VARMSKOG } from './real/varmskog';
import { VASTERVIK } from './real/vastervik';
import { VIBBERBO } from './real/vibberbo';
import { FOREST, FOREST_MAX_HEIGHT, FOREST_OFFSETS, FOREST_STEP } from './real/forest';
import { LANDMARKS } from './real/landmarks';
import { GROUND_BAND, GROUND_FAR_BAND } from './real/ground';
import { ROADSIDE } from './real/roadside';
import { HAZARDS } from './real/hazards';
import { STAGE_LENGTHS } from './real/lengths';
import { fineGroundOf, groundOf, hasGround, streamsOf, type FineGround, type GroundPart, type StreamPoint } from './ground';
import { mix, rng } from './rng';
import { TREE_TOP, World, type Trunk } from './world';

/** A control point on the stage. The surface applies from this point up to the next. */
interface StagePoint {
  x: number;
  z: number;
  /** Road height. */
  y: number;
  /** Road width in metres. */
  width: number;
  surface: SurfaceId;
}

/**
 * Something along the road from the map data, as a stretch along the stage (m from the start). Areas (field, farm, lake, bog, clear-cut)
 * lie on one side: 1 = left in the driving direction, -1 = right. Points (power line, bridge over a stream, railway under
 * the road on a bridge, crest) have from = to and side 0.
 */
export interface Landmark {
  kind: 'field' | 'farm' | 'lake' | 'bog' | 'clearcut' | 'power' | 'bridge' | 'railway' | 'crest';
  side: -1 | 0 | 1;
  from: number;
  to: number;
  /**
   * A lake beyond the corridor: its water starts this far (m) from the centre line, past the land by the road, which
   * keeps its own area and trees. Without it the lake lies by the road.
   */
  shore?: number;
}

/**
 * Whether a field is an uncut meadow with tall grass rather than a harvested field with bales: about half of them,
 * fixed per field. The map data calls both farmland and meadow 'field'.
 */
export function isMeadow(lm: Landmark): boolean {
  return lm.kind === 'field' && mix(Math.round(lm.from) * 2 + (lm.side > 0 ? 1 : 0)) % 2 === 0;
}

/** How far beyond the road's edge the fence along a field runs (m). */
export const FENCE_OFFSET = 6;

/** Houses, barns, sheds, posts, rails, bales, rocks and stumps along the stage. They collide; drawn by the renderer. */
export interface Prop {
  kind: 'house' | 'barn' | 'shed' | 'pylon' | 'rail' | 'bale' | 'fence' | 'rock' | 'stump';
  x: number;
  z: number;
  y: number;
  /** A fence post's collision post, which Barriers knocks down on a hard hit; a rock's or stump's, which also gives its size. */
  trunk?: Trunk;
  /** Placed by hand (real/hazards.ts): a bale so placed is drawn apart from the field's, for the obstacle editor. */
  drawn?: boolean;
  /** Rotation about y (rad). Made-up houses stand at 0 or 90° in an axis-aligned collision box; real ones at any angle. */
  yaw: number;
  /** A real building's half length (along its local x) and half depth; made-up ones have HOUSE_SIZE. */
  hl?: number;
  hd?: number;
}

/** A rock (kind 0), a stump (1) or a silage bale (2) drawn by hand where cutting a corner would pay (real/hazards.ts): [x, z, kind]. */
export type Hazard = [number, number, number];

/**
 * A hand-drawn obstacle's radius and height above the ground (m) and its turn: a rock or stump big enough to read as
 * "don't cut here", varied by where it stands; a bale is the size of the fields' bales (barriers.ts).
 */
export function hazardSize([x, z, kind]: Hazard): { r: number; top: number; yaw: number } {
  const r = rng(Math.round(x * 10) * 7919 + Math.round(z * 10));
  r();
  if (kind === 2) return { r: 0.75, top: 1.5, yaw: r() * Math.PI };
  return kind === 0 ? { r: 0.7 + r() * 0.3, top: 0.75 + r() * 0.3, yaw: r() * Math.PI * 2 } : { r: 0.38 + r() * 0.08, top: 0.75 + r() * 0.15, yaw: r() * Math.PI * 2 };
}

/** House dimensions (half width in x, half depth in z, wall height), before rotation. */
export const HOUSE_SIZE = { house: [4.5, 3, 3.2], barn: [7, 4, 4.5] } as const;

/**
 * A crossing road the stage doesn't use, closed off at the stage. Follows the height of the stage's
 * nearest point, so the terrain around it joins up with the stage's, and ends in the forest.
 */
interface Spur {
  points: { x: number; z: number }[];
  width: number;
  surface: SurfaceId;
}

/** A real building beside the stage, from the map data (real/houses.ts). */
interface House {
  x: number;
  z: number;
  yaw: number;
  hl: number;
  hd: number;
  kind: 'house' | 'barn' | 'shed';
}

const HOUSE_KINDS = ['house', 'barn', 'shed'] as const;

/** A part's roads moved by (ox, oz). */
export const roads = (data: number[][] | undefined, ox = 0, oz = 0) =>
  (data ?? []).map((r) => Array.from({ length: r.length / 2 }, (_, i) => ({ x: r[2 * i]! + ox, z: r[2 * i + 1]! + oz })));

/** A part's houses moved by (ox, oz), leaving out those `have` already holds where two parts overlap. */
export function houses(data: number[] | undefined, ox = 0, oz = 0, have: House[] = []): House[] {
  const out: House[] = [];
  for (let i = 0; data && i + 5 < data.length; i += 6) {
    const h = { x: data[i]! + ox, z: data[i + 1]! + oz, yaw: data[i + 2]!, hl: data[i + 3]!, hd: data[i + 4]!, kind: HOUSE_KINDS[data[i + 5]!]! };
    if (!have.some((o) => Math.hypot(o.x - h.x, o.z - h.z) < 2)) out.push(h);
  }
  return out;
}

export interface StageDef {
  name: string;
  /**
   * The stage version, major.minor.patch. Major: records and ghost are always reset.
   * Minor: reset only if recordsSince is moved forward. Patch: cosmetic only.
   */
  version: string;
  /** Oldest version (within the same major) whose records and ghost still apply. */
  recordsSince: string;
  points: StagePoint[];
  spurs?: Spur[];
  /** Real buildings from the map data; without them the farms get made-up houses. */
  houses?: House[];
  /** Rocks and stumps drawn by hand (real/hazards.ts), in the stage's coordinates. */
  hazards?: Hazard[];
  /** The roads on the map that carry on from the crossing roads' ends: drawn only, beyond the corridor's wall. */
  roads?: { x: number; z: number }[][];
  /** Turning places on the road from the map data: the road widens into a round pad of radius TURN_R around each. */
  turns?: { x: number; z: number }[];
  /** Winter stage: snow off the road and in the forest, even where the road is ploughed down to gravel. */
  winter?: boolean;
  /** Autumn stage: birches and aspens in autumn colours among the spruces, withered ground, more rain and fog. */
  autumn?: boolean;
  /** Time of day; day if not given. Only affects the graphics. */
  light?: Light;
  /** Source of the real map data, shown in the stage preview. */
  credit?: string;
  /** Road after the finish to stop on (m); FINISH_MARGIN if not given. */
  runout?: number;
  /** The last RUNOUT_EXTRA m of the runout is a made-up straight, not a road on the map. */
  straightRunout?: boolean;
  landmarks?: Landmark[];
  /** A whole special stage stitched from these stages (StageDef.name), in running order. */
  legs?: string[];
  /** The real forest's crown cover along the road, in the format of real/forest.ts; patches of noise if absent. */
  forest?: string;
  /** The parts whose real ground (real/ground.ts) lies beside the road, if loaded with loadGround(); else made-up banks and hills. */
  ground?: GroundPart[];
  /** A closed loop driven lap after lap: the last point meets the first, and there is no start, finish or timing. */
  loop?: boolean;
  /** A player's own stage (src/custom/): its id on the server, under which its records are kept instead of the name. */
  id?: string;
}

export type Light = 'day' | 'dawn' | 'dusk' | 'night';

/** Result of projecting a point onto the road's centre line. */
interface StageHit {
  /** Distance along the stage from the start (m). */
  s: number;
  /** Distance from the centre line (m), always >= 0. */
  d: number;
  /** Road height at the projection. */
  roadY: number;
  width: number;
  surface: SurfaceId;
  /** Side of the stage's centre line: 1 = left in the driving direction, -1 = right. */
  side: number;
}

const SAMPLE_STEP = 1;
/** A turning place's radius (m): room for a timber lorry to turn, about what Swedish forest roads build. */
const TURN_R = 8;
/** The start and finish lines sit a little in from the spline's ends; after the finish there are at least 80 m to stop on. */
export const START_S = 20;
export const FINISH_MARGIN = 80;
const CELL = 20;
/**
 * Metres between candidate trees, each kept as often as the forest data's crown cover says: a spruce's crown covers
 * about this square (1.6 m radius at an average scale), so the crowns cover about as much ground as in the data.
 */
const TREE_SPACING = 3;
/** The nearest a trunk stands to the road's edge (m). */
const TREE_EDGE = 3;
/** The size of the cells the clearings around buildings are kept in (m): larger than any clearing's radius. */
const CLEAR_CELL = 64;
/** Beyond this distance from the road the terrain is just filler. */
export const STAGE_CORRIDOR = 45;
/** The coarse scenery inside the corridor sinks this far, so it passes under the corridor's edge without poking through. */
const RING_SINK = 2.5;
/** How far either side of a junction the stage's turn there is measured (m), and the least turn (rad) that closes the road straight on with bales. */
export const JUNCTION_LOOK = 15;
export const JUNCTION_TURN = 0.5;
/** The most a crossing road leaves the stage's way in (rad) to count as straight on. */
const JUNCTION_AHEAD = 0.7;
/** The spacing of the bales across a closed road straight on, end to end (m). */
const BALE_SPACING = 1.35;
/** Where a crossing road has come down (or up) from the stage's height to the real ground (m beyond the stage's road edge). */
const FINE_SPUR_TO = 9;
/** The steepest the road leans across on fine ground (m per m), and how far beyond its edge that ground eases in (m). */
const FINE_TILT_MAX = 0.05;
const FINE_EDGE = 1.5;
/** Where that ground eases in beside a winter road (m beyond its edge): the plough has filled the ditch under the snowbank. */
const FINE_SNOW_FROM = 1.2;
const FINE_SNOW_TO = 5;
/** The steepest that ground rises from there (m per m): a high cut bank eased in over those few metres would stand as a wall. */
const FINE_SNOW_RISE = 1.2;
/** The farthest the fine ground is moved across to put the scanned road under the stage's (m). */
const FINE_SHIFT_MAX = 5;
/** How far beyond the road's edge that move fades out (m). */
const FINE_SHIFT_FADE = 12;
/** Height of the snowbanks above the road on winter stages (m). */
const SNOWBANK_HEIGHT = 0.7;
/** Where a ploughed bank starts to hold a car back (m from the road edge) and how thick it is. A harder hit goes through it. */
const BANK_WALL_AT = -0.2;
const BANK_WALL_THICKNESS = 2.9;
/**
 * Where a wall stops a car (m from the centre line): at the corridor's edge, where the trees that collide end and the
 * graphics-only edge forest begins. It stands on open land too, unseen, so nobody cuts across country between two parts
 * of the stage.
 */
export const CORRIDOR_WALL = STAGE_CORRIDOR;

/** A railway bridge's deck reaches this far each way along the road from the track (m); its abutments stand there. */
export const RAIL_SPAN = 6;
/** Half the flat bottom of a railway cutting: the ballast and a ditch each side (m). Its sides slope 1:1.5 up from there. */
const RAIL_BED = 4;
/** The track lies this far below the road on its bridge (m): the deck and room for a train under the overhead wire. */
const RAIL_DROP = 5.8;
/** How far from the road the track runs in its cutting (m); by then it has eased up or down to the ground. */
export const RAIL_REACH = STAGE_CORRIDOR - 3;

/** A bridge over a stream reaches this far each way along the road from the stream (m). */
export const BRIDGE_SPAN = 7;
/** Every bridge's deck ends this far beyond the road's edge (m), just outside the rails; there the ground falls away. */
export const DECK_EDGE = 0.6;
/** The stream's water lies this far below the road on the bridge, and its bed this far below the water (m). */
const STREAM_DROP = 1.8;
const STREAM_DEPTH = 0.6;
/** Half the stream's flat bed (m); its banks slope 1:1.2 up from there. */
const STREAM_BED = 4;
/** The stream runs straight across the road this far out (m), under the widest deck, before it bends off along its valley. */
export const STREAM_STRAIGHT = 5;
/** A real course's banks are dug this far from its middle (m), and its channel where it runs this close to the corridor. */
const COURSE_REACH = 20;
/** A real course's water lies at least this far below the road on its bridge (m). */
const BRIDGE_CLEAR = 1;

/**
 * A railway or stream under the road: where it crosses (s, x, z), its direction (left of the road), and the track's or
 * water's level under the bridge and at both ends.
 */
export interface Crossing {
  s: number;
  x: number;
  z: number;
  nx: number;
  nz: number;
  y: number;
  /** Its level where it leaves the corridor, at the ground's height, to the right and left of the road. */
  ends: [number, number];
}

/** A stream, which bends off beyond the bridge: metres along the road (positive forwards) per metre out, to the right and left. */
export interface Stream extends Crossing {
  bend: [number, number];
  /** Its real course, which the water follows instead of bending off straight to both sides. */
  course?: Course;
}

/**
 * A stretch of a stream's real course, downstream: the map's line with the water's level from the laser scan
 * (real/ground.ts), and the box round its points near the corridor, where its channel is dug (null if none is).
 */
export interface Course {
  points: StreamPoint[];
  box: [number, number, number, number] | null;
}

/** Whether (x, z) lies within `m` m of the box round the stretch of a course whose channel is dug. */
const byBox = ({ box }: Course, x: number, z: number, m: number) => !!box && x > box[0] - m && z > box[1] - m && x < box[2] + m && z < box[3] + m;

/** A stream's channel `off` m from its middle, where its water lies at `y`: the flat bed, and the banks sloping up from it. */
const channelY = (y: number, off: number) => y - STREAM_DEPTH + Math.max(0, off - STREAM_BED) / 1.2;

/** Each value averaged with up to r on either side. */
function mean(a: Float32Array, r: number): Float32Array {
  return Float32Array.from(a, (_, i) => {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(a.length - 1, i + r); k++, count++) sum += a[k]!;
    return sum / count;
  });
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height of the ploughed bank above the road (m) at distance d from the centre line, on a road of half-width hw. */
const snowbankHeight = (d: number, hw: number) => SNOWBANK_HEIGHT * smooth(hw + 0.3, hw + 1.4, d) * (1 - smooth(hw + 2.4, hw + 4.5, d));

/** The rolling hills of the terrain away from the road (m), also used by the scenery beyond the corridor. */
const terrainHills = (x: number, z: number) => 1.8 * Math.sin(x * 0.021 + 1) * Math.cos(z * 0.017) + 0.9 * Math.sin(z * 0.043 + x * 0.029);

/** Forest density 0.1–1 for stages without real forest data: patches of thin and thick forest a few hundred metres across. */
const forestNoise = (x: number, z: number) =>
  Math.min(1, Math.max(0.1, 0.6 + 0.45 * Math.sin(x * 0.0061 + 2) * Math.cos(z * 0.0047 + 1) + 0.25 * Math.sin((x - z) * 0.013)));

/**
 * Stage along a spline (centripetal Catmull-Rom) through the control points.
 * The road is flat across; beyond it comes a ditch and then hilly terrain.
 */
export class Stage extends World {
  readonly def: StageDef;
  /** Sampled centre line, one point per metre. */
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  readonly ys: Float64Array;
  readonly widths: Float64Array;
  readonly surfaces: SurfaceId[];
  readonly length: number;
  /** The finish line along the stage (m). */
  readonly finish: number;
  readonly spurs: Spur[];
  /** Each spur's bounding box [min x, max x, min z, max z], so withSpurs only looks along the ones nearby. */
  private readonly spurBoxes: [number, number, number, number][];
  /**
   * Per spur, whether it is a tarmac road running on across the stage (its other half starts at the same junction): it
   * takes the junction over from the stage's road, where a side road ending at the stage stops at its edge.
   */
  readonly spurThrough: boolean[];
  /** Open ground around each real building (x, z, radius): no forest. In cells of CLEAR_CELL m. */
  private clearings = new Map<number, { x: number; z: number; r: number }[]>();
  /** The real ground's height at (x, z), `d` m from the road, or null where the stage has none. */
  private readonly realGround: (x: number, z: number, d: number, s: number) => number | null;
  /** The road and its ditches at the model's resolution, where the stage has them (real/ground.ts, fine). */
  private readonly fineGround: FineGround | null;
  /** Per road sample, how far the stage's road lies above the fine ground's on the centre line. */
  private readonly fineLift: Float32Array | null;
  /** Per road sample, the road's slope across (m per m, up to the left) from the fine ground: smoothed along, capped. */
  private readonly fineTilt: Float32Array | null;
  /** Per road sample, how far left of the stage's road the scanned road lies (m): the fine ground is moved by it. */
  private readonly fineShift: Float32Array | null;
  /** Barriers across the crossing roads, one per road. Local x runs across the road. */
  readonly barriers: { x: number; z: number; y: number; yaw: number; halfWidth: number }[];
  /** Edge posts every 25 metres on both sides of the road, foot on the ground; s is the distance along the stage. */
  readonly poles: { x: number; z: number; y: number; s: number }[] = [];
  private grid = new Map<number, number[]>();
  /** The grid with only every fourth road sample, which is all nearbyRoadY reads. */
  private sparseGrid = new Map<number, number[]>();
  private hit: StageHit = { s: 0, d: 0, roadY: 0, width: 0, surface: 'gravel', side: 1 };
  readonly landmarks: Landmark[];
  /** The area per metre and side (index into landmarks, -1 = forest): [left, right]. */
  private area: [Int16Array, Int16Array];
  /** Lake water level, per landmark. */
  readonly lakeLevel = new Map<Landmark, number>();
  /**
   * The lake's real water surface out beyond the corridor, from the laser heights; above lakeLevel where the road runs
   * too low beside it for the water to lie there, so the real lake, flat in the laser heights, doesn't cover the water.
   */
  readonly lakeSurface = new Map<Landmark, number>();
  /** The railways under the road, straight across it, one per 'railway' landmark. */
  readonly railways: Crossing[] = [];
  /** The streams under the road's bridges, straight across it, one per 'bridge' landmark. */
  readonly streams: Stream[] = [];
  /**
   * The streams' real courses where the parts' ground has them, each beside its own part's stretch of the road (where
   * two parts overlap, each has the stream fitted to its own road). A bridge over none gets a made-up channel.
   */
  readonly courses: Course[] = [];
  readonly props: Prop[] = [];

  constructor(def: StageDef) {
    super();
    this.boxes.length = 0;
    this.def = def;
    const pts = def.points;
    // A loop's last point repeats the first; the closed curve gets the same segments without it, but smooth through the joint.
    const curve = new CatmullRomCurve3(
      (def.loop ? pts.slice(0, -1) : pts).map((p) => new Vector3(p.x, p.y, p.z)),
      !!def.loop,
      'centripetal',
    );
    // The parameter t in getPoint is not proportional to distance, so we sample densely per segment
    // and redistribute into even metre steps.
    const dense: { x: number; y: number; z: number; seg: number; f: number }[] = [];
    const segs = pts.length - 1;
    const v = new Vector3();
    for (let i = 0; i < segs; i++) {
      for (let k = 0; k < 64; k++) {
        const f = k / 64;
        curve.getPoint((i + f) / segs, v);
        dense.push({ x: v.x, y: v.y, z: v.z, seg: i, f });
      }
    }
    const lastP = pts[segs]!;
    dense.push({ x: lastP.x, y: lastP.y, z: lastP.z, seg: segs - 1, f: 1 });

    const xs: number[] = [];
    const zs: number[] = [];
    const ys: number[] = [];
    const widths: number[] = [];
    const surfaces: SurfaceId[] = [];
    let acc = 0;
    let next = 0;
    for (let i = 0; i < dense.length - 1; i++) {
      const a = dense[i]!;
      const b = dense[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      while (next <= acc + len) {
        const u = len > 0 ? (next - acc) / len : 0;
        const p0 = pts[a.seg]!;
        const p1 = pts[a.seg + 1]!;
        const f = a.f + (b.seg === a.seg ? b.f - a.f : 1 - a.f) * u;
        xs.push(a.x + (b.x - a.x) * u);
        zs.push(a.z + (b.z - a.z) * u);
        ys.push(a.y + (b.y - a.y) * u);
        widths.push(p0.width + (p1.width - p0.width) * f);
        surfaces.push(p0.surface);
        next += SAMPLE_STEP;
      }
      acc += len;
    }
    // A turning place: the road as wide as the circle's chord across it, so it is round where the road runs straight.
    for (const t of def.turns ?? [])
      for (let i = 0; i < xs.length; i++) {
        const r2 = TURN_R * TURN_R - (xs[i]! - t.x) ** 2 - (zs[i]! - t.z) ** 2;
        if (r2 > 0) widths[i] = Math.max(widths[i]!, 2 * Math.sqrt(r2));
      }
    this.xs = Float64Array.from(xs);
    this.zs = Float64Array.from(zs);
    this.ys = Float64Array.from(ys);
    this.widths = Float64Array.from(widths);
    this.surfaces = surfaces;
    this.length = (xs.length - 1) * SAMPLE_STEP;
    // A real stage's finish stays where the records were set, whichever way the road runs on past it.
    const known = def.credit ? STAGE_LENGTHS[def.name] : undefined;
    this.finish = def.loop ? Infinity : known !== undefined ? START_S + known : this.length - (def.runout ?? FINISH_MARGIN);

    for (let i = 0; i < xs.length; i++) {
      const key = this.key(Math.floor(xs[i]! / CELL), Math.floor(zs[i]! / CELL));
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push(i);
      if (i % 4) continue;
      let sparse = this.sparseGrid.get(key);
      if (!sparse) this.sparseGrid.set(key, (sparse = []));
      sparse.push(i);
    }
    // The map's junction can lie off the game's road, where the pipeline rounded the corner: such a crossing road
    // starts from the nearest point of the road's centre line, so it always meets the road.
    this.spurs = (def.spurs ?? []).map((sp) => {
      const a = sp.points[0]!;
      const hit = this.project(a.x, a.z);
      if (hit.d <= hit.width / 2 - 0.5) return sp;
      const i = Math.min(this.xs.length - 2, Math.floor(hit.s / SAMPLE_STEP));
      const t = hit.s / SAMPLE_STEP - i;
      const on = { x: this.xs[i]! + (this.xs[i + 1]! - this.xs[i]!) * t, z: this.zs[i]! + (this.zs[i + 1]! - this.zs[i]!) * t };
      return { ...sp, points: [on, ...sp.points] };
    });
    this.spurThrough = this.spurs.map((sp) => sp.surface === 'asphalt' && this.spurs.some((o) => o !== sp && o.surface === 'asphalt' && Math.hypot(o.points[0]!.x - sp.points[0]!.x, o.points[0]!.z - sp.points[0]!.z) < 1));
    this.spurBoxes = this.spurs.map(({ points }) => {
      const xs = points.map((p) => p.x);
      const zs = points.map((p) => p.z);
      return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    });
    this.realGround = def.ground ? groundOf(def.ground) : () => null;
    this.fineGround = def.ground ? fineGroundOf(def.ground) : null;
    // The made-up straight past the finish (withRunout) leaves the map's road: on the real ground it follows the
    // ground's rise and fall from where the real road ends, instead of cutting through hills at one height.
    const end = Math.round((this.length - RUNOUT_EXTRA) / SAMPLE_STEP);
    const base = def.straightRunout ? this.realGround(this.xs[end]!, this.zs[end]!, 0, end * SAMPLE_STEP) : null;
    if (base !== null)
      for (let i = end + 1; i < this.ys.length; i++) {
        const g = this.realGround(this.xs[i]!, this.zs[i]!, 0, i * SAMPLE_STEP);
        if (g !== null) this.ys[i] = this.ys[end]! + g - base;
      }
    this.fineShift = this.fineGround && this.shiftOf();
    this.fineLift =
      this.fineGround &&
      Float32Array.from(this.ys, (y, i) => {
        const g = this.fineAcross(i, 0);
        return Number.isNaN(g) ? 0 : y - g;
      });
    this.fineTilt = this.fineGround && this.tiltOf();
    for (const h of def.houses ?? []) this.addClearing(h.x, h.z, Math.hypot(h.hl, h.hd) + 6);
    for (const { part, points } of def.ground ? streamsOf(def.ground) : []) {
      let course: Course = { points: [], box: null };
      const end = () => {
        if (course.points.length > 1) this.courses.push(course);
        course = { points: [], box: null };
      };
      for (const q of points) {
        const { s, d } = this.project(q.x, q.z);
        if (s < (part.from ?? -Infinity) || s >= (part.to ?? Infinity)) {
          end();
          continue;
        }
        course.points.push(q);
        const b = course.box ?? [q.x, q.z, q.x, q.z];
        if (d < STAGE_CORRIDOR + COURSE_REACH) course.box = [Math.min(b[0], q.x), Math.min(b[1], q.z), Math.max(b[2], q.x), Math.max(b[3], q.z)];
      }
      end();
    }
    // A bridge stands where its stream's real course crosses the road, which the map's point can miss by some metres.
    // From there on down the water lies no nearer the game's road than a deck has room for, whatever the scan has.
    const crossings = new Map<Landmark, Course>();
    this.landmarks = (def.landmarks ?? []).map((lm) => {
      const c = lm.kind === 'bridge' ? this.crossing(lm.from) : null;
      if (!c) return lm;
      const at = { ...lm, from: c.s, to: c.s };
      crossings.set(at, c.course);
      const top = this.ys[Math.round(c.s)]! - BRIDGE_CLEAR;
      for (const q of c.course.points.slice(c.i)) q.y = Math.min(q.y, top);
      return at;
    });
    this.area = [new Int16Array(xs.length).fill(-1), new Int16Array(xs.length).fill(-1)];
    this.landmarks.forEach((lm, k) => {
      if (lm.side === 0) return;
      const a = this.area[lm.side > 0 ? 0 : 1];
      // A lake keeps its stretch where a later area overlaps it, so its shore ramp ends before the next area starts. One
      // beyond the corridor takes none.
      if (!lm.shore) for (let i = Math.max(0, Math.round(lm.from)); i <= Math.min(xs.length - 1, Math.round(lm.to)); i++) if (a[i]! < 0 || this.landmarks[a[i]!]!.kind !== 'lake') a[i] = k;
      if (lm.kind === 'lake') {
        let y = Infinity;
        // The laser heights are flat over water, so the most common height (to 0.1 m) out in the lake's band is its
        // surface, often metres below the road. The water lies just above it, so it doesn't float over the real shore.
        const seen = new Map<number, number>();
        let n = 0;
        for (let i = Math.max(0, Math.round(lm.from)); i <= Math.min(xs.length - 1, Math.round(lm.to)); i++) {
          y = Math.min(y, ys[i]!);
          if (i % 4) continue;
          const p = this.poseAt(i * SAMPLE_STEP);
          for (const off of [40, 80, 120, 160]) {
            const g = this.realGround(p.x + Math.cos(p.heading) * off * lm.side, p.z - Math.sin(p.heading) * off * lm.side, off, i * SAMPLE_STEP);
            if (g === null) continue;
            const k = Math.round(g * 10);
            seen.set(k, (seen.get(k) ?? 0) + 1);
            n++;
          }
        }
        const [k, c] = [...seen].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]);
        const real = c > 0 && c >= n / 4 ? k / 10 + 0.3 : Infinity;
        this.lakeLevel.set(lm, Math.min(y - 1.2, real));
        this.lakeSurface.set(lm, real < Infinity ? real : y - 1.2);
      }
    });
    for (const lm of this.landmarks) {
      if (lm.kind !== 'railway' && lm.kind !== 'bridge') continue;
      const p = this.poseAt(lm.from);
      const [nx, nz] = [Math.cos(p.heading), -Math.sin(p.heading)];
      // The ends from the ground before the cutting or channel is dug: the stage doesn't hold this one yet.
      const end = (k: number) => this.heightAt(p.x + nx * k * RAIL_REACH, p.z + nz * k * RAIL_REACH);
      const y = this.ys[Math.round(lm.from)]!;
      const at = { s: lm.from, x: p.x, z: p.z, nx, nz };
      const real = crossings.get(lm);
      if (lm.kind === 'railway') this.railways.push({ ...at, y: y - RAIL_DROP, ends: [end(-1), end(1)] });
      else if (real) {
        const level = this.byCourse(real, p.x, p.z).y;
        this.streams.push({ ...at, y: level, ends: [level, level], bend: [0, 0], course: real });
      } else {
        // Towards the lowest ground on each side, straight on unless that is worth the bend; the water a little below its banks.
        const course = (side: number) => {
          let best = { cost: Infinity, bend: 0, y: 0 };
          for (const bend of [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1]) {
            const along = bend * (RAIL_REACH - STREAM_STRAIGHT);
            const [x, z] = [p.x + nx * side * RAIL_REACH - nz * along, p.z + nz * side * RAIL_REACH + nx * along];
            const g = this.heightAt(x, z);
            const cost = g + Math.abs(bend) + (this.project(x, z).d < RAIL_REACH - 5 ? 100 : 0);
            if (cost < best.cost) best = { cost, bend, y: g - 0.2 };
          }
          return best;
        };
        const [right, left] = [course(-1), course(1)];
        this.streams.push({ ...at, y: y - STREAM_DROP, ends: [right.y, left.y], bend: [right.bend, left.bend] });
      }
    }
    this.placeTrees();
    this.placeProps();
    for (const h of def.hazards ?? []) {
      const [x, z, kind] = h;
      const { r, top, yaw } = hazardSize(h);
      // A bale has no post: Barriers shoves it like the fields' bales.
      if (kind === 2) {
        this.props.push({ kind: 'bale', x, z, y: this.heightAt(x, z), yaw, drawn: true });
        continue;
      }
      const trunk: Trunk = { x, z, y: this.heightAt(x, z), r, scale: 0, hidden: true, top };
      this.trunks.push(trunk);
      this.props.push({ kind: kind === 0 ? 'rock' : 'stump', x, z, y: trunk.y, yaw, trunk });
    }
    this.barriers = this.spurs.map((sp) => {
      // As close to the stage as possible without standing on it, along the crossing road.
      const p = sp.points;
      const at = this.project(p[0]!.x, p[0]!.z);
      const clear = at.width / 2 + 2;
      let i = 0, a = p[0]!, len = 0, dx = 0, dz = 0, t = 0;
      for (; i + 1 < p.length; i++) {
        a = p[i]!;
        len = Math.hypot(p[i + 1]!.x - a.x, p[i + 1]!.z - a.z);
        [dx, dz, t] = [(p[i + 1]!.x - a.x) / len, (p[i + 1]!.z - a.z) / len, 0];
        while (t < len && this.project(a.x + dx * t, a.z + dz * t).d < clear) t += 0.5;
        if (t < len || i + 2 === p.length) break;
      }
      let x = a.x + dx * t;
      let z = a.z + dz * t;
      // Square to the stage, as tape is strung: along its edge, following a bend the stage turns in at the junction;
      // across its line only past the stage's end, where a road carries on from it. Long enough to close the crossing
      // road at its angle.
      const yaw = Math.atan2(dx, dz);
      const on = this.project(x, z);
      const heading = this.poseAt(on.s).heading;
      const past = on.s < 1 || on.s > this.length - 1;
      const square = (past ? [0, 1, 2, 3] : [1, 3]).map((k) => heading + (k * Math.PI) / 2);
      const across = square.reduce((b, h) => (Math.cos(yaw - h) > Math.cos(yaw - b) ? h : b));
      const slant = Math.max(0.5, Math.abs(Math.cos(yaw - across)));
      const halfWidth = (sp.width / 2 + 0.6) / slant;
      // Where the stage turns at the junction, the road straight on is closed with a row of bales in front of the
      // barrier, along it, so it reads as no way through from afar.
      const before = this.poseAt(at.s - JUNCTION_LOOK).heading, after = this.poseAt(at.s + JUNCTION_LOOK).heading;
      const angle = (h: number) => Math.abs(Math.atan2(Math.sin(h - before), Math.cos(h - before)));
      if (angle(after) > JUNCTION_TURN && angle(Math.atan2(p.at(-1)!.x - p[0]!.x, p.at(-1)!.z - p[0]!.z)) < JUNCTION_AHEAD) {
        const [fx, fz] = [Math.sin(across), Math.cos(across)];
        const n = Math.ceil((2 * halfWidth) / BALE_SPACING);
        for (let k = 0; k < n; k++) {
          const off = (k - (n - 1) / 2) * BALE_SPACING;
          const [bx, bz] = [x + fx * BALE_RADIUS + fz * off, z + fz * BALE_RADIUS - fx * off];
          this.props.push({ kind: 'bale', x: bx, z: bz, y: this.heightAt(bx, bz), yaw: across });
        }
        [x, z] = [x + fx * (2 * BALE_RADIUS + 0.5), z + fz * (2 * BALE_RADIUS + 0.5)];
      }
      return { x, z, y: this.heightAt(x, z), yaw: across, halfWidth };
    });
    for (let s = 0; s < this.length; s += 25) {
      const p = this.poseAt(s);
      const hw = this.project(p.x, p.z).width / 2 + 1.2;
      for (const k of [-1, 1]) {
        // Left of the direction of travel: heading 0 = +Z, left = +X.
        const x = p.x + Math.cos(p.heading) * hw * k;
        const z = p.z - Math.sin(p.heading) * hw * k;
        if (this.roadAt(x, z).d < 4) continue; // not in the middle of a crossing road
        if (this.railways.some((r) => Math.abs(s - r.s) < RAIL_SPAN + 2)) continue; // not down in a railway cutting
        if (this.streams.some((r) => Math.abs(s - r.s) < BRIDGE_SPAN + 2)) continue;
        this.poles.push({ x, z, y: this.heightAt(x, z), s });
      }
    }
  }

  /**
   * Average road height around (x, z): every fourth metre of road within about 35 m beyond the nearest,
   * weighted so the nearest count most. `d` is the distance to the nearest point.
   */
  private nearbyRoadY(x: number, z: number, d: number): number {
    const sigma = 12;
    const reach = d + 3 * sigma;
    const r = Math.ceil(reach / CELL);
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let sum = 0;
    let weight = 0;
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cz - r; j <= cz + r; j++) {
        const list = this.sparseGrid.get(this.key(i, j));
        if (!list) continue;
        for (const k of list) {
          const dx = this.xs[k]! - x;
          const dz = this.zs[k]! - z;
          const d2 = dx * dx + dz * dz;
          if (d2 > reach * reach) continue;
          const dk = Math.sqrt(d2);
          const w = Math.exp(-(((dk - d) / sigma) ** 2) / 2);
          sum += w * this.ys[k]!;
          weight += w;
        }
      }
    }
    return weight > 0 ? sum / weight : this.hit.roadY;
  }

  /**
   * Forest in the corridor along the roads, from TREE_EDGE m off the road edge: one candidate per TREE_SPACING square
   * near the road, a little off its centre, kept as often as the crown cover there says.
   */
  private placeTrees() {
    // The squares the corridor touches, walked along the road on both sides, in a fixed order.
    const cells = new Set<number>();
    const W = 1 << 15;
    for (let k = 0; k < this.xs.length; k++) {
      const p = this.poseAt(k);
      const [lx, lz] = [Math.cos(p.heading), -Math.sin(p.heading)];
      for (let off = -STAGE_CORRIDOR; off <= STAGE_CORRIDOR; off += TREE_SPACING / 2) {
        cells.add((Math.floor((p.x + lx * off) / TREE_SPACING) + W / 2) * W + Math.floor((p.z + lz * off) / TREE_SPACING) + W / 2);
      }
    }
    for (const cell of cells) {
      const r = rng(mix(cell));
      const x = (Math.floor(cell / W) - W / 2 + 0.15 + r() * 0.7) * TREE_SPACING;
      const z = ((cell % W) - W / 2 + 0.15 + r() * 0.7) * TREE_SPACING;
      const { d, width, s, side } = this.roadAt(x, z, STAGE_CORRIDOR);
      if (d < width / 2 + TREE_EDGE || d > STAGE_CORRIDOR - 2 || !this.wooded(s, side, d - width / 2) || this.clearAt(x, z) > 0 || r() > this.forestAt(x, z, s, d)) continue;
      const thick = 0.7 + r() * 0.9;
      // Where the laser data gives the height of the tallest trees, most trees are a little lower; young
      // forest is slim too, but old forest grows taller, not wider.
      const h = this.treeHeightAt(x, z, s);
      const tall = h === null ? thick : Math.max(0.4, (h / TREE_TOP) * (0.7 + r() * 0.35));
      const scale = Math.min(thick, tall);
      if (this.inStream(x, z)) continue;
      this.trunks.push({ x, z, y: this.heightAt(x, z), r: 0.33 * scale, scale, tall });
    }
  }

  /**
   * Signed distance (m) from (x, z) to the line across the road at s, positive in the driving direction. Ramps
   * measured in s get squeezed on the inside of corners, away from the road; this distance does not.
   */
  private acrossAt(s: number, x: number, z: number): number {
    const i = Math.min(this.xs.length - 2, Math.max(1, Math.round(s)));
    const dx = this.xs[i + 1]! - this.xs[i - 1]!;
    const dz = this.zs[i + 1]! - this.zs[i - 1]!;
    return ((x - this.xs[i]!) * dx + (z - this.zs[i]!) * dz) / Math.hypot(dx, dz);
  }

  /** How far into the lake (0–1) at (x, z): 25 m shore ramps at its ends, measured across the road. */
  lakeT(lm: Landmark, x: number, z: number): number {
    return smooth(0, 25, this.acrossAt(lm.from, x, z)) * (1 - smooth(-25, 0, this.acrossAt(lm.to, x, z)));
  }

  /** The area (field, farm, lake, bog, clear-cut) at distance s on one side, and how far into it (0–1, soft at the ends). */
  areaAt(s: number, side: number): { lm: Landmark; t: number } | null {
    const k = this.area[side > 0 ? 0 : 1][Math.min(this.xs.length - 1, Math.max(0, Math.round(s)))]!;
    if (k < 0) return null;
    const lm = this.landmarks[k]!;
    const ramp = lm.kind === 'lake' ? 25 : 12;
    return { lm, t: smooth(lm.from, lm.from + ramp, s) * (1 - smooth(lm.to - ramp, lm.to, s)) };
  }

  /** How dense the forest is (0–1) at (x, z), `d` m from the centre line at s. */
  forestAt(x: number, z: number, s: number, d: number): number {
    const f = this.def.forest;
    if (!f) return forestNoise(x, z);
    const n = FOREST_OFFSETS.length;
    const { half, r0, r1, tr } = this.forestRows(f, x, z, s);
    const o = Math.min(n - 1, Math.max(0, (d - FOREST_OFFSETS[0]!) / (FOREST_OFFSETS[1]! - FOREST_OFFSETS[0]!)));
    const at = (ri: number, oi: number) => (f.charCodeAt(ri * FOREST_ROW + half * n + oi) - 97) / 25;
    const o0 = Math.floor(o);
    const [o1, to] = [Math.min(n - 1, o0 + 1), o - o0];
    return (at(r0, o0) * (1 - to) + at(r0, o1) * to) * (1 - tr) + (at(r1, o0) * (1 - to) + at(r1, o1) * to) * tr;
  }

  /** The height of the tallest trees (m) on the side of the road where (x, z) lies at s, or null without forest data. */
  treeHeightAt(x: number, z: number, s: number): number | null {
    const f = this.def.forest;
    if (!f) return null;
    const { half, r0, r1, tr } = this.forestRows(f, x, z, s);
    const at = (ri: number) => ((f.charCodeAt(ri * FOREST_ROW + 2 * FOREST_OFFSETS.length + half) - 97) / 25) * FOREST_MAX_HEIGHT;
    return at(r0) * (1 - tr) + at(r1) * tr;
  }

  /** The broadleaved trees' share (0–1) on the side of the road where (x, z) lies at s, or null without forest data. */
  broadleafAt(x: number, z: number, s: number): number | null {
    return this.shareAt(2, x, z, s);
  }

  /** The pines' share (0–1) on the side of the road where (x, z) lies at s, or null without forest data. */
  pineAt(x: number, z: number, s: number): number | null {
    return this.shareAt(4, x, z, s);
  }

  /** The value 0–1 in the pair of letters `at` after the cover (left, right) on the side where (x, z) lies. */
  private shareAt(at: number, x: number, z: number, s: number): number | null {
    const f = this.def.forest;
    if (!f) return null;
    const { half, r0, r1, tr } = this.forestRows(f, x, z, s);
    const v = (ri: number) => (f.charCodeAt(ri * FOREST_ROW + 2 * FOREST_OFFSETS.length + at + half) - 97) / 25;
    return v(r0) * (1 - tr) + v(r1) * tr;
  }

  /** The forest data's rows around s, and which side of the road (0 left, 1 right) (x, z) lies on. */
  private forestRows(f: string, x: number, z: number, s: number) {
    const i = Math.min(this.xs.length - 2, Math.max(0, Math.round(s)));
    // Left of the direction of travel: heading 0 = +Z, left = +X.
    const half = (x - this.xs[i]!) * (this.zs[i + 1]! - this.zs[i]!) - (z - this.zs[i]!) * (this.xs[i + 1]! - this.xs[i]!) >= 0 ? 0 : 1;
    const rows = f.length / FOREST_ROW;
    const r = Math.min(rows - 1, Math.max(0, s / FOREST_STEP));
    const r0 = Math.floor(r);
    return { half, r0, r1: Math.min(rows - 1, r0 + 1), tr: r - r0 };
  }

  private addClearing(x: number, z: number, r: number) {
    const key = this.key(Math.floor(x / CLEAR_CELL), Math.floor(z / CLEAR_CELL));
    const list = this.clearings.get(key);
    if (list) list.push({ x, z, r });
    else this.clearings.set(key, [{ x, z, r }]);
  }

  /** How far into the open ground around a building (x, z) lies: 0 outside, 1 well inside, soft over the last 4 m. */
  clearAt(x: number, z: number): number {
    const cx = Math.floor(x / CLEAR_CELL);
    const cz = Math.floor(z / CLEAR_CELL);
    let t = 0;
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++)
        for (const c of this.clearings.get(this.key(i, j)) ?? []) t = Math.max(t, 1 - smooth(c.r - 4, c.r, Math.hypot(x - c.x, z - c.z)));
    return t;
  }

  /** Does forest grow here? `edge` is the distance from the road edge. */
  wooded(s: number, side: number, edge: number): boolean {
    if (this.areaAt(s, side)) return false;
    for (const lm of this.landmarks) {
      const ds = Math.abs(s - lm.from);
      if (lm.kind === 'power' && ds < 16) return false; // the power line corridor
      if (lm.kind === 'bridge' && ds < 10) return false;
      if (lm.kind === 'railway' && ds < 14) return false; // the cutting and the track's corridor
      if (lm.kind === 'crest' && ds < 50 && edge < 18) return false; // room for the spectators
    }
    return true;
  }

  /** How loud the crowd at a crest is from s m along the road, 0–1: loudest in the middle of it, silent 120 m away. */
  crowdAt(s: number): number {
    // The crowd stands from 45 m before the crest to 15 m past it (render/landmarks.ts).
    return this.landmarks.reduce((m, lm) => (lm.kind === 'crest' ? Math.max(m, 1 - Math.abs(s - (lm.from - 15)) / 120) : m), 0);
  }

  /** Point `off` m to the left (negative = right) of the road at s. */
  private beside(s: number, off: number) {
    const p = this.poseAt(s);
    return { x: p.x + Math.cos(p.heading) * off, z: p.z - Math.sin(p.heading) * off, heading: p.heading };
  }

  /** Houses on the farms, bales and fences on the fields, power line poles and bridge rails. */
  private placeProps() {
    const r = rng(61);
    const hidden = (x: number, z: number, rad: number, line?: number) => {
      const t: Trunk = { x, z, y: this.heightAt(x, z), r: rad, scale: 0, hidden: true, line };
      this.trunks.push(t);
      return t;
    };
    const free = (x: number, z: number, clear: number) => {
      const h = this.roadAt(x, z);
      return h.d > h.width / 2 + clear;
    };
    for (const lm of this.landmarks) {
      const hw = (s: number) => this.widths[Math.min(this.xs.length - 1, Math.max(0, Math.round(s)))]! / 2;
      if (lm.kind === 'farm' && !this.def.houses) {
        const n = Math.max(1, Math.floor((lm.to - lm.from) / 45));
        for (let i = 0; i < n; i++) {
          const s = lm.from + ((i + 0.3 + r() * 0.4) * (lm.to - lm.from)) / n;
          const kind = r() < 0.35 ? 'barn' : 'house';
          const [hx, hz, wall] = HOUSE_SIZE[kind];
          const p = this.beside(s, lm.side * (hw(s) + 13 + r() * 12));
          const yaw = r() < 0.5 ? 0 : Math.PI / 2;
          const ax = yaw ? hz : hx;
          const az = yaw ? hx : hz;
          if (!free(p.x, p.z, Math.hypot(ax, az) + 3)) continue;
          // The house stands on its lowest corner so it never floats; the foundation goes into the ground.
          let y = Infinity;
          for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) y = Math.min(y, this.heightAt(p.x + cx * ax, p.z + cz * az));
          this.props.push({ kind, x: p.x, z: p.z, y, yaw });
          this.boxes.push({ minX: p.x - ax, maxX: p.x + ax, minY: y - 1, maxY: y + wall + 2.5, minZ: p.z - az, maxZ: p.z + az });
        }
      } else if (lm.kind === 'field') {
        for (let s = lm.from + 4; s < lm.to - 4; s += 2.5) {
          const p = this.beside(s, lm.side * (hw(s) + FENCE_OFFSET));
          if (!free(p.x, p.z, 5) || this.inStream(p.x, p.z)) continue;
          this.props.push({ kind: 'fence', x: p.x, z: p.z, y: this.heightAt(p.x, p.z), yaw: p.heading, trunk: hidden(p.x, p.z, 0.12, p.heading) });
        }
        for (let s = lm.from + 15; s < lm.to - 15; s += 30) {
          if (r() < 0.45 || isMeadow(lm)) continue;
          const n = 1 + Math.floor(r() * 3);
          const off = lm.side * (hw(s) + 11 + r() * 22);
          for (let k = 0; k < n; k++) {
            const p = this.beside(s + k * 1.7, off + (r() - 0.5) * 1.5);
            if (!free(p.x, p.z, 9)) continue;
            // No collision post: Barriers pushes the bales around.
            this.props.push({ kind: 'bale', x: p.x, z: p.z, y: this.heightAt(p.x, p.z), yaw: r() * Math.PI });
          }
        }
      } else if (lm.kind === 'power') {
        for (const side of [-1, 1]) {
          const p = this.beside(lm.from, side * (hw(lm.from) + 17));
          if (!free(p.x, p.z, 10)) continue;
          this.props.push({ kind: 'pylon', x: p.x, z: p.z, y: this.heightAt(p.x, p.z), yaw: p.heading });
          hidden(p.x, p.z, 1.3);
        }
      } else if (lm.kind === 'bridge' || lm.kind === 'railway') {
        const half = lm.kind === 'bridge' ? BRIDGE_SPAN : RAIL_SPAN + 1.4;
        for (const side of [-1, 1]) {
          for (let s = lm.from - half; s <= lm.from + half; s += 1.4) {
            const p = this.beside(s, side * (hw(s) + 0.45));
            this.props.push({ kind: 'rail', x: p.x, z: p.z, y: this.heightAt(p.x, p.z), yaw: p.heading });
            hidden(p.x, p.z, 0.15, p.heading);
          }
        }
      }
    }
    // The real buildings, on their lowest corner so they never float. Those a car can reach get walls of posts every
    // metre along the footprint, as in free roaming: they stand at any angle, which a box can't.
    for (const h of this.def.houses ?? []) {
      const c = Math.cos(h.yaw);
      const sn = Math.sin(h.yaw);
      // The house's local x runs along (cos yaw, -sin yaw), its local z along (sin yaw, cos yaw).
      const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => ({ x: h.x + u * h.hl * c + v * h.hd * sn, z: h.z - u * h.hl * sn + v * h.hd * c }));
      const y = Math.min(...corners.map((p) => this.sceneryHeightAt(p.x, p.z)));
      this.props.push({ kind: h.kind, x: h.x, z: h.z, y, yaw: h.yaw, hl: h.hl, hd: h.hd });
      if (Math.min(...corners.map((p) => this.project(p.x, p.z).d)) > CORRIDOR_WALL + 1) continue;
      for (let k = 0; k < 4; k++) {
        const a = corners[k]!;
        const b = corners[(k + 1) % 4]!;
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
        for (let i = 0; i < n; i++) hidden(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, 0.6);
      }
    }
  }

  private key(cx: number, cz: number) {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  /** Position and direction (heading as in Car.reset) at distance s. */
  poseAt(s: number) {
    const i = Math.min(this.xs.length - 2, Math.max(0, Math.round(s / SAMPLE_STEP)));
    const j = Math.min(this.xs.length - 1, i + 2);
    return { x: this.xs[i]!, z: this.zs[i]!, heading: Math.atan2(this.xs[j]! - this.xs[i]!, this.zs[j]! - this.zs[i]!) };
  }

  /**
   * Nearest point on the centre line. The result object is reused between calls.
   * With maxD, points further away than that give d = Infinity (the other fields don't apply then), without
   * searching the whole stage; that makes building the terrain many times faster.
   */
  project(x: number, z: number, maxD = Infinity): StageHit {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = -1;
    let bestD2 = Infinity;
    // Search in growing rings until the hit is guaranteed to be the nearest.
    for (let r = 1; r < 64; r++) {
      for (let i = cx - r; i <= cx + r; i++) {
        for (let j = cz - r; j <= cz + r; j++) {
          if (r > 1 && Math.abs(i - cx) < r && Math.abs(j - cz) < r) continue;
          const list = this.grid.get(this.key(i, j));
          if (!list) continue;
          for (const k of list) {
            const dx = this.xs[k]! - x;
            const dz = this.zs[k]! - z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD2) {
              bestD2 = d2;
              best = k;
            }
          }
        }
      }
      if (best >= 0 && Math.sqrt(bestD2) <= r * CELL) break;
      if (r * CELL >= maxD) {
        this.hit.d = Infinity;
        return this.hit;
      }
    }
    if (best < 0) best = 0;

    // Refine against the segments on both sides of the nearest sample.
    const h = this.hit;
    h.d = Math.sqrt(bestD2);
    h.s = best * SAMPLE_STEP;
    h.roadY = this.ys[best]!;
    let seg = best;
    let u = 0;
    for (const a of [best - 1, best]) {
      const b = a + 1;
      if (a < 0 || b >= this.xs.length) continue;
      const ex = this.xs[b]! - this.xs[a]!;
      const ez = this.zs[b]! - this.zs[a]!;
      const t = Math.min(1, Math.max(0, ((x - this.xs[a]!) * ex + (z - this.zs[a]!) * ez) / (ex * ex + ez * ez)));
      const d = Math.hypot(this.xs[a]! + ex * t - x, this.zs[a]! + ez * t - z);
      if (d <= h.d) {
        h.d = d;
        seg = a;
        u = t;
      }
    }
    const b = Math.min(seg + 1, this.xs.length - 1);
    h.s = (seg + u) * SAMPLE_STEP;
    h.roadY = this.ys[seg]! + (this.ys[b]! - this.ys[seg]!) * u;
    h.width = this.widths[seg]! + (this.widths[b]! - this.widths[seg]!) * u;
    h.surface = this.surfaces[seg]!;
    const ex = this.xs[b]! - this.xs[seg]!;
    const ez = this.zs[b]! - this.zs[seg]!;
    h.side = (x - this.xs[seg]!) * ez - (z - this.zs[seg]!) * ex >= 0 ? 1 : -1;
    return h;
  }

  /**
   * Like project, but the nearest road of the stage and the crossing roads. For a crossing road
   * d, width and surface apply; s and roadY are still the stage's.
   */
  roadAt(x: number, z: number, maxD = Infinity): StageHit {
    return this.withSpurs(this.project(x, z, maxD), x, z);
  }

  /**
   * Replaces the hit from `project` with a crossing road if one is closer than the stage. Within a tarmac road's width
   * the tarmac wins, however near the other road's middle: a gravel road ends at a paved one's edge, not across it.
   */
  withSpurs(h: StageHit, x: number, z: number, withPaved = true): StageHit {
    let paved = h.surface === 'asphalt' && h.d <= h.width / 2;
    // An index loop, since this runs some 75 times per physics step: entries() costs as much as the boxes save.
    for (let k = 0; k < this.spurs.length; k++) {
      const box = this.spurBoxes[k]!;
      const sp = this.spurs[k]!;
      if (!withPaved && sp.surface === 'asphalt') continue;
      const over = this.spurThrough[k]!;
      const m = over && !paved ? Math.max(h.d, sp.width / 2) : h.d;
      if (x < box[0] - m || x > box[1] + m || z < box[2] - m || z > box[3] + m) continue;
      const p = sp.points;
      for (let i = 0; i + 1 < p.length; i++) {
        const ax = p[i]!.x;
        const az = p[i]!.z;
        const ex = p[i + 1]!.x - ax;
        const ez = p[i + 1]!.z - az;
        const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
        const d = Math.hypot(ax + ex * t - x, az + ez * t - z);
        const onPaved = over && d <= sp.width / 2;
        if (onPaved ? !paved || d < h.d : !paved && d < h.d) {
          h.d = d;
          h.width = sp.width;
          h.surface = sp.surface;
          paved = onPaved;
        }
      }
    }
    return h;
  }

  /**
   * The road's slope across at each sample from the fine ground's middle 4 m (least squares), averaged over 21 m along
   * the road and capped at FINE_TILT_MAX, so the road is a smooth plane: the scan's bumps and the bank where the map's
   * road runs off the real one don't reach it.
   */
  private tiltOf(): Float32Array {
    const raw = Float32Array.from(this.xs, (_, i) => {
      let sum = 0;
      for (const o of [-2, -1, 1, 2]) sum += o * this.fineAcross(i, o);
      return Number.isNaN(sum) ? 0 : sum / 10;
    });
    return Float32Array.from(mean(raw, 10), (t) => Math.min(FINE_TILT_MAX, Math.max(-FINE_TILT_MAX, t)));
  }

  /** The fine ground `o` m left of road sample i, moved by fineShift (once known). */
  private fineAcross(i: number, o: number, shift = this.fineShift?.[i] ?? 0): number {
    const a = Math.max(0, i - 1);
    const b = Math.min(this.xs.length - 1, i + 1);
    const ex = this.xs[b]! - this.xs[a]!;
    const ez = this.zs[b]! - this.zs[a]!;
    const l = Math.hypot(ex, ez) || 1;
    return this.fineGround!.at(this.xs[i]! + (ez / l) * (o + shift), this.zs[i]! - (ex / l) * (o + shift), i * SAMPLE_STEP);
  }

  /**
   * Where the map's road runs off the scanned one (by metres, on the drawn stages), the scanned road with its ditches
   * would lie beside the stage's and its bank on it. Per sample, if the middle 4 m of the fine ground aren't flat, the
   * middle of the nearest flat stretch across within 8 m (the scanned road) gives the shift: a median over 15 m against
   * stray flat patches, averaged over 41 m (so the ground turns gently along the road) and capped at FINE_SHIFT_MAX.
   */
  private shiftOf(): Float32Array {
    const offs = Array.from({ length: 33 }, (_, k) => -8 + k * 0.5);
    const mid = 16;
    const raw = Float32Array.from(this.xs, (_, i) => {
      if (i % 2) return NaN;
      const p = offs.map((o) => this.fineAcross(i, o, 0));
      // Flat: a 4 m line fits within 6 cm, leaning at most 10 % (the middle, with its ruts, within 10 cm and 12 %).
      const flat = offs.map((_, c) => {
        if (c < 4 || c + 4 >= p.length) return false;
        const w = p.slice(c - 4, c + 5);
        if (w.some(Number.isNaN)) return false;
        const m = w.reduce((a, v) => a + v, 0) / 9;
        const sl = (w[8]! - w[0]!) / 4;
        const rms = Math.sqrt(w.reduce((a, v, j) => a + (v - m - (sl * (j - 4)) / 2) ** 2, 0) / 9);
        return c === mid ? rms < 0.1 && Math.abs(sl) < 0.12 : rms < 0.06 && Math.abs(sl) < 0.1;
      });
      if (flat[mid]) return 0;
      // The nearest flat stretch at least 5 m across (4 m windows over 1 m of middles).
      for (let r = 1; r <= mid; r++)
        for (const c of [mid - r, mid + r]) {
          if (!flat[c]) continue;
          let e = c;
          while (flat[e + Math.sign(c - mid)]) e += Math.sign(c - mid);
          if (Math.abs(e - c) >= 2) return (offs[c]! + offs[e]!) / 2;
        }
      return 0;
    });
    const med = Float32Array.from(raw, (_, i) => {
      const w = Array.from(raw.subarray(Math.max(0, i - 7), i + 8)).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
      return w[w.length >> 1] ?? 0;
    });
    return Float32Array.from(mean(med, 20), (t) => Math.min(FINE_SHIFT_MAX, Math.max(-FINE_SHIFT_MAX, t)));
  }

  /** Whether the road s m along the stage has fine ground beside it (render/stage.ts draws its edges sharp there). */
  onFineGround(s: number): boolean {
    return !!this.fineGround && this.fineGround.weight(s) > 0;
  }

  override heightAt(x: number, z: number): number {
    const stage = this.project(x, z);
    const stageD = stage.d;
    const stageS = stage.s;
    const stageSide = stage.side;
    const area = this.landmarks.length ? this.areaAt(stage.s, stage.side) : null;
    const stageHw = stage.width / 2;
    const nearY = stage.roadY;
    const { d, width } = this.withSpurs(stage, x, z);
    const hw = width / 2;
    // Beyond the stage's road edge the terrain follows an average of the surrounding road, not just the nearest
    // point: otherwise there is a ridge on the inside of tight corners and hairpins, where the nearest
    // point jumps to another part of the road. The distance is measured to the stage even next to a crossing
    // road, which then follows the same average. The road and the road edge have the road's own height.
    const blend = smooth(stageHw + 2, stageHw + 12, stageD);
    const roadY = blend > 0 ? nearY + (this.nearbyRoadY(x, z, stageD) - nearY) * blend : nearY;
    // Winter roads have ploughed snowbanks where other roads have a ditch.
    const edge = this.def.winter ? snowbankHeight(d, hw) : -0.35 * smooth(hw + 0.3, hw + 1.5, d) * (1 - smooth(hw + 2.5, hw + 4.5, d));
    const bank = smooth(hw + 2.5, hw + 8, d) * 0.12 * (d - hw - 2.5);
    // The real ground where there is some, eased in from the stage's road edge (the road and the spurs keep their own
    // height there, and the map is fitted to the road to within a few metres); else a made-up bank and hills.
    const real = this.realGround(x, z, stageD, stageS);
    const hills = real === null ? smooth(hw + 4, hw + 30, d) * terrainHills(x, z) : 0;
    let h = real === null ? roadY + edge + bank + hills : roadY + (real - roadY) * smooth(stageHw + 1.5, stageHw + 22, stageD) + edge;
    // The fine ground replaces the made-up ditch and the easing: the ground 8 m beyond the road's edge as the model has it
    // (it lies on the road to within decimetres), lifted onto the stage's road, which keeps its own rise and fall (the
    // model's can step metres where the gradient is capped); then the real ground, unflattened. The road itself is a plane
    // tilted across as the fine ground's (fineTilt), and the ground beside it starts at its edge, over FINE_EDGE m. In
    // winter it starts under the snowbank, which lies on top, so a car meets the bank on ground level with the road.
    // The model has no bridges: the road keeps the stage's height across, and the lift fills the stream bed beside it
    // to a bank that eases down to the water, as the made-up ditch and easing did.
    const fineW = real === null || !this.fineGround ? 0 : this.fineGround.weight(stageS);
    if (fineW > 0) {
      const k = Math.min(this.xs.length - 1, Math.max(0, stageS / SAMPLE_STEP));
      const k0 = Math.min(this.xs.length - 2, Math.floor(k));
      const at = (a: Float32Array) => a[k0]! + (a[k0 + 1]! - a[k0]!) * (k - k0);
      // Moved across by fineShift on the road, less beyond it, linearly to nothing FINE_SHIFT_FADE m out: the ground is
      // stretched on one side and squeezed on the other, at most 1 / (1 - FINE_SHIFT_MAX / FINE_SHIFT_FADE) = 1.7 times.
      const near = 1 - smooth(stageHw, stageHw + 8, stageD);
      const ex = this.xs[k0 + 1]! - this.xs[k0]!;
      const ez = this.zs[k0 + 1]! - this.zs[k0]!;
      const fade = Math.max(0, 1 - Math.max(0, stageD - stageHw) / FINE_SHIFT_FADE);
      const move = (at(this.fineShift!) * fade) / (Math.hypot(ex, ez) || 1);
      const y = this.fineGround!.at(x + ez * move, z - ex * move, stageS);
      const lifted = y + at(this.fineLift!) * near;
      let ground = Number.isNaN(y) ? real! : lifted + (real! - lifted) * smooth(stageHw + 5.5, stageHw + 8.5, stageD);
      // On the stage's road the tilted plane; a crossing road leaves it for the real ground, which its sides then meet.
      const snow = this.def.winter ? edge : 0;
      const road = d < stageD ? roadY + (real! - roadY) * smooth(stageHw + 1.5, stageHw + FINE_SPUR_TO, stageD) : nearY + at(this.fineTilt!) * stageSide * stageD;
      if (this.def.winter) ground = Math.min(ground, road + FINE_SNOW_RISE * Math.max(0, d - hw - FINE_SNOW_FROM));
      const ease = this.def.winter ? smooth(hw + FINE_SNOW_FROM, hw + FINE_SNOW_TO, d) : smooth(hw, hw + FINE_EDGE, d);
      h += (road + (ground - road) * ease + snow - h) * fineW;
    }
    if (area) {
      // Fields, farmyards and bogs are flatter than the forest (clear-cuts keep their hills); the lake bed lies below the water surface out to
      // the horizon, with a long shore so there is no steep edge.
      if (area.lm.kind === 'lake') h -= Math.max(h - (this.lakeLevel.get(area.lm)! - 1.6), 0) * this.lakeT(area.lm, x, z) * smooth(stageHw + 3, stageHw + 16, stageD);
      else if (area.lm.kind !== 'clearcut') h -= hills * 0.75 * area.t * smooth(stageHw + 3, stageHw + 12, stageD);
    }
    for (const r of this.streams) {
      // The window in s is wide since s runs up to a few times faster than the ground on the inside of corners.
      if (r.course || stageD <= stageHw + DECK_EDGE || Math.abs(stageS - r.s) > 90) continue;
      const { off, y } = this.byStream(r, x, z);
      h = Math.min(h, channelY(y, off));
    }
    for (const c of this.courses) {
      if (stageD <= stageHw + DECK_EDGE || !byBox(c, x, z, COURSE_REACH)) continue;
      const { off, y } = this.byCourse(c, x, z);
      if (off >= COURSE_REACH) continue;
      // Beside its bridge's deck the ground falls straight to the water; elsewhere the road's embankment slopes 1:1.5
      // down to it, also where the stream passes under the road with no bridge, as in a culvert.
      const deck = this.streams.some((r) => r.course === c && Math.abs(stageS - r.s) < BRIDGE_SPAN);
      h = Math.min(h, deck ? channelY(y, off) : Math.max(channelY(y, off), nearY - (stageD - stageHw - 0.5) / 1.5));
    }
    const cut = this.railways.length && stageD > stageHw + DECK_EDGE ? this.railCut(x, z) : null;
    // Beside the bridge's deck the ground falls straight to the cutting; elsewhere the road's embankment slopes 1:1.5 down to it.
    if (cut) h = Math.min(h, Math.abs(cut.along) < RAIL_SPAN ? cut.y : Math.max(cut.y, nearY - (stageD - stageHw - 0.5) / 1.5));
    return h;
  }

  /**
   * Where (x, z) lies by a stream: how far out from the road at its bridge (positive to the left) and from the
   * stream's middle, and the water's level there.
   */
  private byStream(r: Stream, x: number, z: number): { u: number; off: number; y: number } {
    const u = (x - r.x) * r.nx + (z - r.z) * r.nz;
    if (r.course) return { u, ...this.byCourse(r.course, x, z) };
    const along = (z - r.z) * r.nx - (x - r.x) * r.nz;
    const bend = r.bend[u < 0 ? 0 : 1];
    return { u, off: Math.abs(along - bend * Math.max(0, Math.abs(u) - STREAM_STRAIGHT)) / Math.hypot(1, bend), y: this.crossingY(r, u) };
  }

  /** How far (x, z) lies from the middle of a stream's real course, and the water's level at the nearest point of it. */
  private byCourse({ points: p }: Course, x: number, z: number): { off: number; y: number } {
    let [off, y] = [Infinity, 0];
    // shortcut: every piece of the course is tried, about 2 µs a call beside a stream of 100 points; index them if a course gets much longer.
    for (let i = 0; i + 1 < p.length; i++) {
      const [a, b] = [p[i]!, p[i + 1]!];
      const [ex, ez] = [b.x - a.x, b.z - a.z];
      const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
      const d = Math.hypot(a.x + ex * t - x, a.z + ez * t - z);
      if (d < off) [off, y] = [d, a.y + (b.y - a.y) * t];
    }
    return { off, y };
  }

  /**
   * Where a stream's real course crosses the road, nearest to `s0` m along the stage and within 40 m of it (the map
   * is fitted to the road to within metres): how far along the stage, the course, and its last point before the road.
   */
  private crossing(s0: number): { s: number; course: Course; i: number } | null {
    let best: { s: number; course: Course; i: number } | null = null;
    for (const course of this.courses) {
      const p = course.points;
      const side = p.map((q) => this.project(q.x, q.z).side);
      for (let i = 0; i + 1 < p.length; i++) {
        if (side[i] === side[i + 1]) continue;
        // The sides also differ where the two points lie by different stretches of the road: only a point on the road counts.
        const [a, b] = [p[i]!, p[i + 1]!];
        let [lo, hi] = [0, 1];
        for (let n = 0; n < 12; n++) {
          const t = (lo + hi) / 2;
          if (this.project(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t).side === side[i]) lo = t;
          else hi = t;
        }
        const { s, d } = this.project(a.x + (b.x - a.x) * lo, a.z + (b.z - a.z) * lo);
        if (d < 1 && Math.abs(s - s0) < Math.min(40, Math.abs((best?.s ?? Infinity) - s0))) best = { s, course, i };
      }
    }
    return best;
  }

  /** Whether (x, z) lies in a stream's channel beside the road, or on its banks. */
  inStream(x: number, z: number): boolean {
    const reach = STREAM_BED + 2.5;
    return (
      this.streams.some((r) => !r.course && Math.abs((x - r.x) * r.nx + (z - r.z) * r.nz) < STAGE_CORRIDOR + 5 && this.byStream(r, x, z).off < reach) ||
      this.courses.some((c) => byBox(c, x, z, reach) && this.byCourse(c, x, z).off < reach)
    );
  }

  /** The track's or water's level `u` m along a crossing from the road (positive to the left): level under the bridge, easing to the ground by the corridor's edge. */
  crossingY(r: Crossing, u: number): number {
    return r.y + (r.ends[u < 0 ? 0 : 1] - r.y) * smooth(RAIL_SPAN + 6, RAIL_REACH, Math.abs(u));
  }

  /** The railway cutting's height at (x, z), as if the road weren't over it, and how far along the road from the track; null away from one. */
  private railCut(x: number, z: number): { y: number; along: number } | null {
    let out: { y: number; along: number } | null = null;
    for (const r of this.railways) {
      const u = (x - r.x) * r.nx + (z - r.z) * r.nz;
      const along = (z - r.z) * r.nx - (x - r.x) * r.nz;
      if (Math.abs(u) > RAIL_REACH || Math.abs(along) > 40) continue;
      const y = this.crossingY(r, u) + Math.max(0, Math.abs(along) - RAIL_BED) / 1.5;
      if (!out || y < out.y) out = { y, along };
    }
    return out;
  }

  /**
   * Under a bridge's deck (or up to `margin` m past its ends), the height of the ground it spans, and whether the deck is
   * paved, as a railway bridge's is; else null.
   */
  underBridge(x: number, z: number, margin = 0): { y: number; paved: boolean } | null {
    const cut = this.railways.length ? this.railCut(x, z) : null;
    if (cut && Math.abs(cut.along) < RAIL_SPAN + margin) return { y: cut.y, paved: true };
    for (const r of this.streams) {
      const along = (z - r.z) * r.nx - (x - r.x) * r.nz;
      const { u, off, y } = this.byStream(r, x, z);
      // Only beside this bridge: another stretch of the road may pass further along the stream.
      if (Math.abs(along) >= BRIDGE_SPAN + margin || Math.abs(u) > 15) continue;
      // The banks reach up to just under the deck, which may climb from one end to the other.
      const top = this.ys[Math.min(this.ys.length - 1, Math.max(0, Math.round(r.s + along)))]! - 0.3;
      return { y: Math.min(top, channelY(y, off)), paved: false };
    }
    return null;
  }

  /**
   * The coarse scenery's height beyond the corridor (or, sunk RING_SINK, inside it) at (x, z), `d` m from road sample k
   * (one per metre); also where on the corridor's edge it continues from. The height continues from the corridor's edge
   * in the same direction from the road: the bank slope levels out about 5 m higher and the hills go on, flatter on
   * fields, farms and bogs, and not at all over lakes.
   */
  outerHeight(x: number, z: number, k: number, d: number): { y: number; edge: StageHit; area: { lm: Landmark; t: number } | null } {
    const t = STAGE_CORRIDOR / Math.max(d, 1);
    const ex = this.xs[k]! + (x - this.xs[k]!) * t;
    const ez = this.zs[k]! + (z - this.zs[k]!) * t;
    const edgeY = this.heightAt(ex, ez);
    const edge = { ...this.project(ex, ez) };
    const a = this.landmarks.length ? this.areaAt(edge.s, edge.side) : null;
    const lake = a?.lm.kind === 'lake' ? 1 - this.lakeT(a.lm, ex, ez) : 1;
    const hilly = a && a.lm.kind !== 'lake' && a.lm.kind !== 'clearcut' ? 1 - 0.75 * a.t : 1;
    const out = d - STAGE_CORRIDOR;
    const made = (x: number, z: number, out: number) => edgeY + lake * (40 * 0.12 * (1 - Math.exp(-out / 40)) + hilly * (terrainHills(x, z) - terrainHills(ex, ez)));
    const real = out > 0 ? this.realGround(x, z, d, k * SAMPLE_STEP) : null;
    let y = out <= 0 ? edgeY + 0.12 * out - RING_SINK : (real ?? made(x, z, out));
    // Made-up ground beyond the real ground carries on from the real ground's edge along the same line. The far grid can end a
    // cell or two short of its band; starting from the near band there would drop a hill by tens of metres.
    for (const band of out > 0 && real === null ? [GROUND_FAR_BAND, GROUND_FAR_BAND - 20, GROUND_FAR_BAND - 40, GROUND_BAND] : []) {
      if (d <= band) continue;
      const t = band / d;
      const [rx, rz] = [this.xs[k]! + (x - this.xs[k]!) * t, this.zs[k]! + (z - this.zs[k]!) * t];
      const rim = this.realGround(rx, rz, band, k * SAMPLE_STEP);
      if (rim !== null) {
        y += rim - made(rx, rz, band - STAGE_CORRIDOR);
        break;
      }
    }
    return { y, edge, area: a };
  }

  /** The ground's height anywhere: the corridor's terrain within it, the coarse scenery's beyond. */
  sceneryHeightAt(x: number, z: number): number {
    const h = this.project(x, z);
    return h.d <= STAGE_CORRIDOR ? this.heightAt(x, z) : this.outerHeight(x, z, Math.round(h.s / SAMPLE_STEP), h.d).y;
  }

  /** The water surface of a lake or stream at (x, z), or null. */
  waterAt(x: number, z: number): number | null {
    const h = this.project(x, z);
    const area = this.areaAt(h.s, h.side);
    if (area?.lm.kind === 'lake' && h.d > h.width / 2 + 8) return this.lakeLevel.get(area.lm)!;
    return null;
  }

  override bankWall(x: number, z: number, out: Vector3): number {
    if (!this.def.winter) return 0;
    const { d, width } = this.roadAt(x, z);
    const depth = d - (width / 2 + BANK_WALL_AT);
    if (depth <= 0 || depth > BANK_WALL_THICKNESS) return 0;
    // Towards the road: against the gradient of the distance to it.
    const e = 0.25;
    out.set(this.roadAt(x - e, z).d - this.roadAt(x + e, z).d, 0, this.roadAt(x, z - e).d - this.roadAt(x, z + e).d);
    return out.lengthSq() > 1e-12 ? (out.normalize(), depth) : 0;
  }

  override corridorWall(x: number, z: number, out: Vector3): number {
    const h = this.project(x, z);
    const depth = h.d - CORRIDOR_WALL;
    if (depth <= 0) return 0;
    // Back towards the nearest point on the centre line.
    const i = Math.min(this.xs.length - 2, Math.floor(h.s / SAMPLE_STEP));
    const u = h.s / SAMPLE_STEP - i;
    out.set(this.xs[i]! + (this.xs[i + 1]! - this.xs[i]!) * u - x, 0, this.zs[i]! + (this.zs[i + 1]! - this.zs[i]!) * u - z);
    return out.lengthSq() > 1e-12 ? (out.normalize(), depth) : 0;
  }

  override wallClearance(x: number, z: number): number {
    return CORRIDOR_WALL - this.project(x, z).d;
  }

  /** The ground a car drives on: without the ploughed banks, which hold and give way through bankWall instead of as a ramp. */
  override groundAt(x: number, z: number): number {
    if (!this.def.winter) return this.heightAt(x, z);
    const { d, width } = this.roadAt(x, z);
    return this.heightAt(x, z) - snowbankHeight(d, width / 2);
  }

  override surfaceAt(x: number, z: number): SurfaceId {
    const { d, width, surface } = this.roadAt(x, z);
    if (d <= width / 2 + 0.3) return surface;
    // Beside a winter road there is the ploughed bank, hard enough to drive along, and then deep snow: the wheels dig in.
    if (this.def.winter) return d <= width / 2 + BANK_WALL_AT + BANK_WALL_THICKNESS ? 'snow' : 'snowbank';
    if (this.landmarks.length && this.waterAt(x, z) !== null) return 'water';
    // The road edge: loose soil, or snow if the road is snowy.
    return surface === 'snow' ? 'snow' : 'mud';
  }
}

/** Extra straight after the real road ends (m): on snow and gravel more than 80 m is needed to stop. */
export const RUNOUT_EXTRA = 160;

/** The run-off after the finish of a real stage (m), StageDef.runout. */
export const REAL_RUNOUT = FINISH_MARGIN + RUNOUT_EXTRA;

export const FOREST_CREDIT = ' · skogsdata Skogliga grunddata, Skogsstyrelsen/SLU, och SLU Skogskarta';
/** Per row: the cover at each offset left and right, then the tree height, the broadleaved share and the pines' share, each left and right. */
export const FOREST_ROW = 2 * FOREST_OFFSETS.length + 6;

/** The forest row nearest s m along the road, clamped to the data. */
function forestRow(forest: string, s: number): string {
  const i = Math.min(forest.length / FOREST_ROW - 1, Math.max(0, Math.round(s / FOREST_STEP)));
  return forest.slice(i * FOREST_ROW, (i + 1) * FOREST_ROW);
}

/** Forest rows every FOREST_STEP m from 0 to `length`, each from `row(s)`. */
function forestRows(length: number, row: (s: number) => string): string {
  let out = '';
  for (let s = 0; s <= length; s += FOREST_STEP) out += row(s);
  return out;
}

/** Extends the road straight ahead from the last point, so the finish line stays put but the run-off gets longer. */
export function withRunout(road: RealStagePart['road']): RealStagePart['road'] {
  const [x1, z1, y1, w = 6] = road[road.length - 1]!;
  const [x0, z0] = road[road.length - 2]!;
  const d = Math.hypot(x1 - x0, z1 - z0);
  const extra: RealStagePart['road'] = [];
  for (let m = 20; m <= RUNOUT_EXTRA; m += 20) extra.push([x1 + ((x1 - x0) / d) * m, z1 + ((z1 - z0) / d) * m, y1, w]);
  return [...road, ...extra];
}

type Road = RealStagePart['road'];

/**
 * Where `next` starts along `a`: the point among a's last 20 whose following 5 points best match next's first 5, and
 * how far off they are (m). Parts split from one road match within a metre; the autumn parts of Vännäs, Sarsjöliden
 * and Kolksele were drawn apart and don't.
 */
function joint(a: Road, next: Road): [number, number] {
  let k = a.length;
  let best = Infinity;
  for (let c = a.length - 25; c < a.length - 5; c++) {
    let e = 0;
    for (let j = 1; j < 5; j++) e += Math.hypot(a[c + j]![0] - a[c]![0] - next[j]![0], a[c + j]![1] - a[c]![1] - next[j]![1]);
    if (e < best) [best, k] = [e, c];
  }
  return [k, best];
}

/** How far off (m) a joint may be for the road past a part's end to run on along its neighbour. */
const JOINED = 2;

/** A road's length along its points in x/z, as the landmarks measure it. */
const roadLength = (a: Road) => a.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - a[i - 1]![0], p[1] - a[i - 1]![1]) : 0), 0);

/** `road` with RUNOUT_EXTRA m more along `path` (which starts at road's last point), a point every 20 m; null if `path` is shorter. */
function runOnto(road: Road, path: Road): Road | null {
  const extra: Road = [];
  let walked = 0;
  for (let i = 1; i < path.length && extra.length < RUNOUT_EXTRA / 20; i++) {
    const [x0, z0, y0, w = 6] = path[i - 1]!;
    const [x1, z1, y1] = path[i]!;
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let want = (extra.length + 1) * 20; want <= walked + len && extra.length < RUNOUT_EXTRA / 20; want += 20) {
      const u = (want - walked) / len;
      extra.push([x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, y0 + (y1 - y0) * u, w]);
    }
    walked += len;
  }
  return extra.length === RUNOUT_EXTRA / 20 ? [...road, ...extra] : null;
}

/**
 * A part's crossing roads, as wide and paved as the map roads they follow (roadside.ts); under snow snow. With `behind`,
 * also the map road behind its start, closed like a crossing road, so the stage doesn't start at a dead end; left out
 * where the stage's road itself runs on behind the start (a whole stage's later parts, a reversed stage's finish).
 */
const partSpurs = (part: RealStagePart, surface: 'snow' | 'gravel', behind = true): Spur[] => {
  const side = ROADSIDE[part.name];
  const spurs: Spur[] = part.spurs.map((points, i) => ({
    points,
    width: side?.spurWidths?.[i] ?? 5,
    surface: surface === 'gravel' && side?.spurSurfaces?.[i] === 'a' ? 'asphalt' : surface,
  }));
  if (behind && side?.behind)
    spurs.push({ points: roads([side.behind])[0]!, width: side.behindWidth ?? 5, surface: surface === 'gravel' && side.behindSurface === 'a' ? 'asphalt' : surface });
  return spurs;
};

/** Each real stage part (realStages) and the part before it, for its reversed stage's runout. */
const NEIGHBOURS = new WeakMap<StageDef, { part: RealStagePart; before?: RealStagePart }>();

/** One part of a real stage, from open map data. */
export interface RealStagePart {
  name: string;
  /** The centre line: [x west, z north, y height above the start, width (6 m if absent)], in metres from the start point. */
  road: ([number, number, number] | [number, number, number, number])[];
  /** Crossing forest roads, cut off 80 m from the stage. */
  spurs: { x: number; z: number }[][];
  /**
   * The surface per road point from OpenStreetMap, 'a' asphalt and 'g' gravel, as own stages have it, from that point to the next;
   * gravel (or snow) past its end or if absent.
   */
  surfaces?: string;
}

/**
 * Stages from a real road in parts, with the source credited: snowy winter road, or gravel in summer or autumn.
 * `light` gives the light per part (day if not given); `version` and `recordsSince` apply to all parts.
 * 1.1.0: landmarks from the map data (fields, farms, lakes, power lines, bridges); records still apply.
 * 1.2.0: bogs and clear-cuts. 1.3.0, or 1.1.0 for the stages that started at 1.0.0: the road's width from its
 * type in OpenStreetMap (tools/stages/widths.py), so older records don't apply. The next minor version on the stages
 * that turn at a junction: the corner there as the map has it, not eased into a long bend, so older records don't apply.
 * The minor version after that on the stages with a bridge: its stream on its real course (Stage.courses); records still apply.
 */
function realStages(
  source: string,
  parts: RealStagePart[],
  season: 'summer' | 'autumn' | 'winter',
  light: (Light | undefined)[] = [],
  version = '1.3.0',
  recordsSince = version,
): StageDef[] {
  const surface = season === 'winter' ? ('snow' as const) : ('gravel' as const);
  return parts.map((part, i) => {
    // Past the finish the road goes on as the next part's, with its ground, where there is a next part.
    const a = part.road;
    const [k, off] = parts[i + 1] ? joint(a, parts[i + 1]!.road) : [0, Infinity];
    const after = off < JOINED ? parts[i + 1] : undefined;
    const shift = ([x, z, y, w]: Road[number]): Road[number] => [x + a[k]![0] - after!.road[0]![0], z + a[k]![1] - after!.road[0]![1], y + a[k]![2] - after!.road[0]![2], w ?? 6];
    const onward = after ? runOnto(a, [a[a.length - 1]!, ...after.road.slice(a.length - k).map(shift)]) : null;
    const end = roadLength(a);
    const ground: GroundPart[] = [
      ...(hasGround(part.name) ? [{ part: part.name, x: 0, y: 0, z: 0, ...(onward ? { to: end } : {}) }] : []),
      ...(onward && hasGround(after!.name) ? [{ part: after!.name, x: a[k]![0] - after!.road[0]![0], y: a[k]![2] - after!.road[0]![2], z: a[k]![1] - after!.road[0]![1], from: end }] : []),
    ];
    const def: StageDef = {
      name: part.name,
      version,
      recordsSince,
      ...(season === 'winter' ? { winter: true } : season === 'autumn' ? { autumn: true } : {}),
      ...(light[i] ? { light: light[i] } : {}),
      credit: `${source}, del ${i + 1} av ${parts.length} · kartdata © OpenStreetMap contributors (ODbL) · höjd © Lantmäteriet (CC BY 4.0)${FOREST[part.name] ? FOREST_CREDIT : ''}`,
      // Past the part's own points (the runout) the surface of its last one.
      points: (onward ?? withRunout(a)).map(([x, z, y, width = 6], j) => ({ x, z, y, width, surface: surface === 'gravel' && part.surfaces?.[Math.min(j, a.length - 1)] === 'a' ? ('asphalt' as const) : surface })),
      spurs: partSpurs(part, surface),
      runout: FINISH_MARGIN + RUNOUT_EXTRA,
      ...(onward ? {} : { straightRunout: true }),
      ...(LANDMARKS[part.name] ? { landmarks: LANDMARKS[part.name] } : {}),
      ...(ROADSIDE[part.name]?.houses.length ? { houses: houses(ROADSIDE[part.name]!.houses) } : {}),
      ...(HAZARDS[part.name]?.length ? { hazards: HAZARDS[part.name] } : {}),
      ...(ROADSIDE[part.name]?.roads.length ? { roads: roads(ROADSIDE[part.name]!.roads) } : {}),
      ...(ROADSIDE[part.name]?.turns ? { turns: roads([ROADSIDE[part.name]!.turns!])[0] } : {}),
      ...(FOREST[part.name] ? { forest: FOREST[part.name] } : {}),
      ...(ground.length ? { ground } : {}),
    };
    NEIGHBOURS.set(def, { part, before: parts[i - 1] });
    return def;
  });
}

/**
 * Andersvattnet from Rally Sweden in four parts (see andersvattnet.ts). The last part is run at dusk,
 * like the afternoon loop in the rally. 1.1.0: gradient capped at 12 %, so older records don't apply.
 * 1.2.0: landmarks. 1.3.0: bogs and clear-cuts. 1.4.0: heights from Lantmäteriet's laser scan, so older records
 * don't apply.
 */
export const [STAGE_STORBERGET, STAGE_HOSJOALVEN, STAGE_ROJMYRBERGET, STAGE_FLARKAN] = realStages(
  'Andersvattnet i Rally Sweden',
  ANDERSVATTNET,
  'winter',
  [undefined, undefined, undefined, 'dusk'],
  '1.5.0',
  '1.4.0',
) as [StageDef, StageDef, StageDef, StageDef];

/**
 * Bygdsiljum from Rally Sweden in five parts (see bygdsiljum.ts). The last part is run at night.
 * 1.1.0: gradient capped at 12 %, so older records don't apply. 1.2.0: landmarks.
 * 1.3.0: bogs and clear-cuts. 1.4.0: heights from Lantmäteriet's laser scan and Trollberget's end redrawn on it,
 * so older records don't apply. 1.5.0: widths from the OSM road types.
 */
export const [STAGE_ASJON, STAGE_ALTARLIDEN, STAGE_BERGTJARNEN, STAGE_TORPET, STAGE_TROLLBERGET] = realStages(
  'Bygdsiljum i Rally Sweden',
  BYGDSILJUM,
  'winter',
  [undefined, undefined, undefined, undefined, 'night'],
  '1.6.0',
  '1.6.0',
) as [StageDef, StageDef, StageDef, StageDef, StageDef];

/**
 * Bäck from Rally Sweden in three parts (see back.ts). The last part is run at dusk, like the afternoon loop.
 * 1.3.0: heights from Lantmäteriet's laser scan and the stretches over a lake and fields redrawn on its roads, so
 * older records don't apply. 1.4.0: widths from the OSM road types.
 */
export const [STAGE_NAS, STAGE_RICKLEAN, STAGE_VALSFABODA] = realStages('Bäck i Rally Sweden', BACK, 'winter', [undefined, undefined, 'dusk'], '1.5.0', '1.5.0') as [
  StageDef,
  StageDef,
  StageDef,
];

const ROYAL = 'i Royal Rally of Scandinavia';

/** Värmskog in three parts (see real/varmskog.ts). The last part is run at dusk. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply. 1.5.0: hand-drawn obstacles (real/hazards.ts) on Grinsbol.
// Grinsbol 1.7.0: its start on S 668 is asphalt, so older records don't apply.
export const [STAGE_GRINSBOL, STAGE_TOLLESRUD, STAGE_ASTERUD] = realStages(`Värmskog ${ROYAL}`, VARMSKOG, 'summer', [undefined, undefined, 'dusk'], '1.6.0', '1.6.0').map((def) =>
  def.name === 'Grinsbol' ? { ...def, version: '1.7.0', recordsSince: '1.7.0' } : def,
) as [
  StageDef,
  StageDef,
  StageDef,
];
/** Gårdsjö and Colins in two parts each (see real/gardsjo.ts, real/colins.ts). The first part is run at dawn. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_BOTTEN, STAGE_RANNSJON] = realStages(`Gårdsjö ${ROYAL}`, GARDSJO, 'summer', ['dawn'], '1.5.0', '1.5.0') as [StageDef, StageDef];
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_LARSSATER, STAGE_STOR_JANGEN] = realStages(`Colins ${ROYAL}`, COLINS, 'summer', [], '1.6.0', '1.5.0') as [StageDef, StageDef];
/** Royal Forest in four parts (see real/royalForest.ts). */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SODRA_HULTEBY, STAGE_AMTEN, STAGE_LINDAS, STAGE_LUNGSUND] = realStages(`Royal Forest ${ROYAL}`, ROYAL_FOREST, 'summer', [], '1.5.0', '1.5.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
/** Ängebäckstorp and Ölme in two parts each (see real/angebackstorp.ts, real/olme.ts). The last part is run at dusk. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SUNDSTORP, STAGE_BACKELID] = realStages(`Ängebäckstorp ${ROYAL}`, ANGEBACKSTORP, 'summer', [], '1.5.0', '1.5.0') as [StageDef, StageDef];
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_NIKLASDAMM, STAGE_BROBY] = realStages(`Ölme ${ROYAL}`, OLME, 'summer', [undefined, 'dusk'], '1.6.0', '1.5.0') as [StageDef, StageDef];

/**
 * Vännäs, Sarsjöliden and Kolksele from Rally Sweden in two parts each (see real/vannas.ts, real/sarsjoliden.ts,
 * real/kolksele.ts), driven on gravel in autumn. Holmbäck is run at dusk. Vännäs 1.2.0: heights from Lantmäteriet's
 * laser scan and the stretch through the forest at the start moved onto the track beside it. Sarsjöliden and Kolksele 1.2.0:
 * heights from the laser scan.
 */
export const [STAGE_HAKNAS, STAGE_GRANLUNDSBERGET] = realStages('Vännäs i Rally Sweden', VANNAS, 'autumn', [], '1.4.0', '1.3.0') as [StageDef, StageDef];
export const [STAGE_VASTERBACK, STAGE_ONSKANAS] = realStages('Sarsjöliden i Rally Sweden', SARSJOLIDEN, 'autumn', [], '1.4.0', '1.3.0') as [StageDef, StageDef];
export const [STAGE_YTTERKOLKSELE, STAGE_HOLMBACK] = realStages('Kolksele i Rally Sweden', KOLKSELE, 'autumn', [undefined, 'dusk'], '1.3.0', '1.3.0') as [
  StageDef,
  StageDef,
];

/**
 * Stensjön in four parts and Lövhöjden in two (see real/stensjon.ts, real/lovhojden.ts), from Royal Rally 2026.
 * Sälsjön is run at dawn and Göranstorp at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SALSJON, STAGE_BAKSJON, STAGE_GRASJON, STAGE_SVARTANA] = realStages(`Stensjön ${ROYAL}`, STENSJON, 'summer', ['dawn'], '1.3.0', '1.3.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_VASTANA, STAGE_GORANSTORP] = realStages(`Lövhöjden ${ROYAL}`, LOVHOJDEN, 'summer', [undefined, 'dusk'], '1.3.0', '1.3.0') as [StageDef, StageDef];

/** Träfors, the shakedown stage of Royal Rally 2026, in two parts (see real/trafors.ts). Ölmskog is run at dusk. */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SANDA, STAGE_OLMSKOG] = realStages(`Träfors ${ROYAL}`, TRAFORS, 'summer', [undefined, 'dusk'], '1.3.0', '1.3.0') as [StageDef, StageDef];

/**
 * Västervik from Rally Sweden in five parts (see real/vastervik.ts). Lustigkulla is run at dawn and Ristråsk at dusk.
 * 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
 */
export const [STAGE_LUSTIGKULLA, STAGE_HOGFORSEN, STAGE_GRUBBERGET, STAGE_RONNAS, STAGE_RISTRASK] = realStages(
  'Västervik i Rally Sweden',
  VASTERVIK,
  'winter',
  ['dawn', undefined, undefined, undefined, 'dusk'],
  '1.4.0',
  '1.3.0',
) as [StageDef, StageDef, StageDef, StageDef, StageDef];

const MIDNIGHT_SUN = 'i Midnattssolsrallyt 2025';

/**
 * Dremo in four parts and Älgsjötorp in two (see real/dremo.ts, real/algsjotorp.ts), special stages 1 and 10 of
 * Midnattssolsrallyt 2025 in Södermanland. Kråksten is run at dawn and Samuelstorp at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_KRAKSTEN, STAGE_FALLUDDEN, STAGE_STOCKSJO, STAGE_OLOFSLUND] = realStages(`Dremo ${MIDNIGHT_SUN}`, DREMO, 'summer', ['dawn'], '1.3.0', '1.3.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SVENSTORP, STAGE_SAMUELSTORP] = realStages(`Älgsjötorp ${MIDNIGHT_SUN}`, ALGSJOTORP, 'summer', [undefined, 'dusk'], '1.3.0', '1.3.0') as [
  StageDef,
  StageDef,
];

/**
 * Kåretorp and Stocktorp in two parts each (see real/karetorp.ts, real/stocktorp.ts), special stages 2/4 and 3/5 of
 * Midnattssolsrallyt 2025 in Södermanland. Kärrsätter is run at dawn and Vinsätter at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_KARRSATTER, STAGE_STORA_ASA] = realStages(`Kåretorp ${MIDNIGHT_SUN}`, KARETORP, 'summer', ['dawn'], '1.4.0', '1.3.0') as [StageDef, StageDef];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_VIKMANSTORP, STAGE_VINSATTER] = realStages(`Stocktorp ${MIDNIGHT_SUN}`, STOCKTORP, 'summer', [undefined, 'dusk'], '1.4.0', '1.3.0') as [
  StageDef,
  StageDef,
];

/**
 * A real stage driven backwards: the old finish's runout becomes the run-up to the start, a new runout is
 * added past the old start, and the landmarks are mirrored along the road and to the other side.
 */
function reversed(def: StageDef): StageDef {
  const road = def.points
    .slice(0, -RUNOUT_EXTRA / 20)
    .reverse()
    .map((p): [number, number, number, number] => [p.x, p.z, p.y, p.width]);
  // Each point's surface reaches to the next, so backwards a point takes the one before it's.
  const kept = def.points.slice(0, -RUNOUT_EXTRA / 20);
  const surfaces = kept.map((_, m) => kept[Math.max(0, kept.length - 2 - m)]!.surface);
  // The raw road's length along the spline, start to end.
  const r = STAGE_LENGTHS[def.name]! + START_S + FINISH_MARGIN;
  // Past the old start the road goes on backwards along the previous part, which reaches the old start at b[k].
  const { part, before: prev } = NEIGHBOURS.get(def)!;
  const [k, off] = prev ? joint(prev.road, part.road) : [0, Infinity];
  const before = off < JOINED ? prev : undefined;
  const b = before?.road ?? [];
  const a0 = part.road[0]!;
  const back = before
    ? runOnto(road, b.slice(0, k + 1).reverse().map(([x, z, y, w = 6]): Road[number] => [x - b[k]![0] + a0[0], z - b[k]![1] + a0[1], y - b[k]![2] + a0[2], w]))
    : null;
  const ground: GroundPart[] = [
    ...(def.ground ?? []).map(({ from, to, ...g }) => {
      const end = g.part === part.name && back ? r : from !== undefined ? r - from : undefined;
      return { ...g, ...(to !== undefined ? { from: r - to } : {}), ...(end !== undefined ? { to: end } : {}) };
    }),
    ...(back && hasGround(before!.name) ? [{ part: before!.name, x: a0[0] - b[k]![0], y: a0[2] - b[k]![2], z: a0[1] - b[k]![1], from: r }] : []),
  ];
  return {
    ...def,
    name: `${def.name} baklänges`,
    points: (back ?? withRunout(road)).map(([x, z, y, width = 6], i) => ({ x, z, y, width, surface: surfaces[Math.min(i, surfaces.length - 1)]! })),
    // The road behind the old start would run along the new runout.
    spurs: partSpurs(part, def.winter ? 'snow' : 'gravel', false),
    straightRunout: !back,
    ...(ground.length ? { ground } : {}),
    ...(def.landmarks ? { landmarks: def.landmarks.map((lm) => ({ ...lm, side: (lm.side === 0 ? 0 : -lm.side) as Landmark['side'], from: r - lm.to, to: r - lm.from })) } : {}),
    // Mirrored along the road, and left and right swap.
    ...(def.forest ? { forest: forestRows(r, (s) => {
          const row = forestRow(def.forest!, r - s);
          const n = FOREST_OFFSETS.length;
          let out = row.slice(n, 2 * n) + row.slice(0, n);
          for (let k = 2 * n; k < FOREST_ROW; k += 2) out += row[k + 1]! + row[k]!;
          return out;
        }) } : {}),
  };
}

const STAGE_ASTERUD_BACK = reversed(STAGE_ASTERUD);
const STAGE_STOR_JANGEN_BACK = reversed(STAGE_STOR_JANGEN);
const STAGE_TROLLBERGET_BACK = reversed(STAGE_TROLLBERGET);
const STAGE_VALSFABODA_BACK = reversed(STAGE_VALSFABODA);
const STAGE_FLARKAN_BACK = reversed(STAGE_FLARKAN);
const STAGE_LINDAS_BACK = reversed(STAGE_LINDAS);
const STAGE_BROBY_BACK = reversed(STAGE_BROBY);
const STAGE_HOLMBACK_BACK = reversed(STAGE_HOLMBACK);
const STAGE_GORANSTORP_BACK = reversed(STAGE_GORANSTORP);
const STAGE_RISTRASK_BACK = reversed(STAGE_RISTRASK);
const STAGE_OLMSKOG_BACK = reversed(STAGE_OLMSKOG);
const STAGE_SANDA_BACK = reversed(STAGE_SANDA);
const STAGE_SAMUELSTORP_BACK = reversed(STAGE_SAMUELSTORP);
const STAGE_VINSATTER_BACK = reversed(STAGE_VINSATTER);

/**
 * A whole special stage in one run, stitched from its parts. The parts overlap by about 100 m in the same
 * frame (only the origin differs), so each part is joined where its first points fit the previous part's
 * road; spurs and landmarks move along. Named after its first and last part, or its only one. A new `version` drops older records
 * unless `recordsSince` stays behind; 1.1.0 is the widths from the OSM road types, the next minor version on the
 * stages that turn at a junction the corner there as the map has it, and the one after that on the stages with a bridge
 * its stream on its real course, with the records kept.
 */
function fullStage(source: string, parts: RealStagePart[], winter: boolean, version = '1.1.0', recordsSince = version): StageDef {
  const surface = winter ? ('snow' as const) : ('gravel' as const);
  const road: RealStagePart['road'] = [];
  // Asphalt under snow is snow too.
  const paved: boolean[] = [];
  const spurs: Spur[] = [];
  const landmarks: Landmark[] = [];
  const real: House[] = [];
  const hazards: Hazard[] = [];
  const onward: { x: number; z: number }[][] = [];
  const turns: { x: number; z: number }[] = [];
  const ground: GroundPart[] = [];
  const starts: number[] = [];
  let [ox, oz, oy, os] = [0, 0, 0, 0];
  parts.forEach((part, i) => {
    const a = part.road;
    const next = parts[i + 1]?.road;
    const k = next ? joint(a, next)[0] : a.length;
    // The distance along this part to the joint, measured like the landmarks: along the points in x/z.
    let along = 0;
    for (let j = 1; j <= Math.min(k, a.length - 1); j++) along += Math.hypot(a[j]![0] - a[j - 1]![0], a[j]![1] - a[j - 1]![1]);
    road.push(...a.slice(0, k).map(([x, z, y, w = 6]) => [x + ox, z + oz, y + oy, w] as [number, number, number, number]));
    paved.push(...a.slice(0, k).map((_, j) => !winter && part.surfaces?.[j] === 'a'));
    for (const sp of partSpurs(part, surface, i === 0)) {
      const moved = sp.points.map((p) => ({ x: p.x + ox, z: p.z + oz }));
      // The same junction is in both parts where they overlap.
      if (!spurs.some((s) => Math.hypot(s.points[0]!.x - moved[0]!.x, s.points[0]!.z - moved[0]!.z) < 10)) spurs.push({ ...sp, points: moved });
    }
    real.push(...houses(ROADSIDE[part.name]?.houses, ox, oz, real));
    // The same obstacle can be drawn in both parts where they overlap.
    for (const [x, z, kind] of HAZARDS[part.name] ?? []) if (!hazards.some((h) => Math.hypot(h[0] - x - ox, h[1] - z - oz) < 1)) hazards.push([x + ox, z + oz, kind]);
    if (hasGround(part.name)) ground.push({ part: part.name, x: ox, y: oy, z: oz, ...(i ? { from: os } : {}), ...(next ? { to: os + along } : {}) });
    // The same road is in both parts where they overlap.
    for (const r of roads(ROADSIDE[part.name]?.roads, ox, oz)) if (!onward.some((o) => Math.hypot(o[0]!.x - r[0]!.x, o[0]!.z - r[0]!.z) < 2)) onward.push(r);
    for (const t of roads([ROADSIDE[part.name]?.turns ?? []], ox, oz)[0]!) if (!turns.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < 10)) turns.push(t);
    starts.push(os);
    for (const lm of LANDMARKS[part.name] ?? [])
      if (!next || lm.from < along) landmarks.push({ ...lm, from: lm.from + os, to: (next ? Math.min(lm.to, along) : lm.to) + os });
    if (next) [ox, oz, oy, os] = [ox + a[k]![0], oz + a[k]![1], oy + a[k]![2], os + along];
  });
  const forest = parts.every((p) => FOREST[p.name])
    ? forestRows(starts[starts.length - 1]! + (FOREST[parts[parts.length - 1]!.name]!.length / FOREST_ROW - 1) * FOREST_STEP, (s) => {
        let i = 0;
        while (i + 1 < starts.length && starts[i + 1]! <= s) i++;
        return forestRow(FOREST[parts[i]!.name]!, s - starts[i]!);
      })
    : undefined;
  return {
    name: parts.length === 1 ? parts[0]!.name : `${parts[0]!.name}–${parts[parts.length - 1]!.name}`,
    version,
    recordsSince,
    ...(winter ? { winter } : {}),
    credit: `${source}, hela sträckan · kartdata © OpenStreetMap contributors (ODbL) · höjd © Lantmäteriet (CC BY 4.0)${forest ? FOREST_CREDIT : ''}`,
    points: withRunout(road).map(([x, z, y, width = 6], i) => ({ x, z, y, width, surface: paved[Math.min(i, paved.length - 1)] ? ('asphalt' as const) : surface })),
    spurs,
    runout: FINISH_MARGIN + RUNOUT_EXTRA,
    straightRunout: true,
    landmarks,
    ...(real.length ? { houses: real } : {}),
    ...(hazards.length ? { hazards } : {}),
    ...(onward.length ? { roads: onward } : {}),
    ...(turns.length ? { turns } : {}),
    ...(forest ? { forest } : {}),
    ...(ground.length ? { ground } : {}),
    legs: parts.map((p) => p.name),
  };
}

/**
 * The test track: a fictional closed loop (about 1.6 km), driven lap after lap, with every road surface in turn, a ford and
 * gentle hills. Wavy radius so there are both fast bends and hairpin-like corners; every term is periodic, so the loop closes smoothly.
 */
export const TEST_TRACK: StageDef = (() => {
  // Surface per fraction of the loop, from that fraction onwards.
  const sectors: [number, SurfaceId, number][] = [
    [0, 'gravel', 7],
    [0.16, 'asphalt', 8],
    [0.34, 'gravel', 7],
    [0.44, 'mud', 7],
    [0.56, 'gravel', 7],
    [0.6, 'water', 7],
    [0.62, 'gravel', 7],
    [0.68, 'snow', 7],
    [0.86, 'gravel', 7],
  ];
  const N = 80;
  const points: StagePoint[] = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N;
    const a = f * 2 * Math.PI;
    const r = 230 + 45 * Math.sin(3 * a + 0.5) + 18 * Math.sin(7 * a);
    const [, surface, width] = sectors.filter(([from]) => f >= from).pop()!;
    // The ford lies in a shallow dip.
    const dip = surface === 'water' ? -0.6 : 0;
    points.push({ x: r * Math.sin(a), z: 230 - r * Math.cos(a), y: 4 * Math.sin(2 * a) + 1.5 * Math.sin(5 * a + 1) + dip, width, surface });
  }
  return { name: 'Testbana', version: '1.0.0', recordsSince: '1.0.0', points, loop: true };
})();

/** The whole special stages: the long championships' stages, also under Fri körning and Enstaka lopp. */
export const FULL_STAGES: StageDef[] = [
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts. 1.3.0: Grinsbol's hand-drawn obstacles. 1.5.0: Grinsbol's
  // start on S 668 is asphalt.
  fullStage(`Värmskog ${ROYAL}`, VARMSKOG, false, '1.5.0', '1.5.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Gårdsjö ${ROYAL}`, GARDSJO, false, '1.3.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Colins ${ROYAL}`, COLINS, false, '1.4.0', '1.3.0'),
  // 1.1.0: laser heights and a redrawn end, as its parts. 1.2.0: widths.
  fullStage('Bygdsiljum i Rally Sweden', BYGDSILJUM, true, '1.3.0', '1.3.0'),
  // 1.1.0: laser heights and redrawn stretches, as its parts. 1.2.0: widths.
  fullStage('Bäck i Rally Sweden', BACK, true, '1.3.0', '1.3.0'),
  // 1.1.0: laser heights, as its parts.
  fullStage('Andersvattnet i Rally Sweden', ANDERSVATTNET, true, '1.2.0', '1.1.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Royal Forest ${ROYAL}`, ROYAL_FOREST, false, '1.3.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Ängebäckstorp ${ROYAL}`, ANGEBACKSTORP, false, '1.3.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Ölme ${ROYAL}`, OLME, false, '1.4.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Stensjön ${ROYAL}`, STENSJON, false, '1.3.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Lövhöjden ${ROYAL}`, LOVHOJDEN, false, '1.3.0', '1.3.0'),
  // 1.2.0: laser heights, as its parts.
  fullStage('Västervik i Rally Sweden', VASTERVIK, true, '1.4.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Träfors ${ROYAL}`, TRAFORS, false, '1.3.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Dremo ${MIDNIGHT_SUN}`, DREMO, false, '1.3.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Älgsjötorp ${MIDNIGHT_SUN}`, ALGSJOTORP, false, '1.3.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Kåretorp ${MIDNIGHT_SUN}`, KARETORP, false, '1.4.0', '1.3.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Stocktorp ${MIDNIGHT_SUN}`, STOCKTORP, false, '1.4.0', '1.3.0'),
  // Driven only whole, in the long championships: their parts are not stages of their own.
  fullStage('Hemlinge i Rally Bergslagen 2026', HEMLINGE, false, '1.0.0'),
  fullStage('Lisjö i Rally Bergslagen 2026', LISJO, false, '1.1.0', '1.1.0'),
  fullStage('Staffas i Rally Bergslagen 2026', STAFFAS, false, '1.2.0', '1.1.0'),
  // 1.1.0: the first 2 km on asphalt, as the road is in OpenStreetMap.
  fullStage('Bockhammar i Rally Bergslagen 2026', BOCKHAMMAR, false, '1.1.0'),
  fullStage('Godkärra i Rally Bergslagen 2026', GODKARRA, false, '1.0.0'),
  // 1.1.0: a turning place from the map widens the road; older records still apply.
  fullStage('Ormkärret i Rally Bergslagen 2026', ORMKARRET, false, '1.1.0', '1.0.0'),
  fullStage('Botvidstorp i Rally Bergslagen 2026', BOTVIDSTORP, false, '1.2.0', '1.1.0'),
  fullStage('Trugsbo i Rally Bergslagen 2026', TRUGSBO, false, '1.1.0', '1.1.0'),
  fullStage(`Grönlund ${ROYAL}`, GRONLUND, false, '1.2.0', '1.1.0'),
  fullStage(`Bjurerud ${ROYAL}`, BJURERUD, false, '1.1.0', '1.1.0'),
  fullStage(`Bäckelid ${ROYAL}`, BACKELID, false, '1.2.0', '1.1.0'),
  fullStage(`Ängebäckstorp ${ROYAL} 2026`, ANGEBACKSTORP_2026, false, '1.1.0', '1.1.0'),
  fullStage('Dalvik i Nattkröken 2024', DALVIK, false, '1.1.0', '1.1.0'),
  fullStage('Nya Larsbo i Nattkröken 2024', NYA_LARSBO, false, '1.1.0', '1.0.0'),
  fullStage('Saxrönningen i Nattkröken 2024', SAXRONNINGEN, false, '1.2.0', '1.1.0'),
  fullStage('Vibberbo i Nattkröken 2024', VIBBERBO, false, '1.1.0', '1.1.0'),
  fullStage('Tunkarlsbo i Nattkröken 2024', TUNKARLSBO, false, '1.1.0', '1.1.0'),
  fullStage('Vännäs i Rally Sweden', VANNAS_WHOLE, true, '1.2.0', '1.1.0'),
  // 1.1.0: a turning place from the map widens the road; older records still apply.
  fullStage('Sarsjöliden i Rally Sweden', SARSJOLIDEN_WHOLE, true, '1.3.0', '1.2.0'),
  fullStage('Kolksele i Rally Sweden', KOLKSELE_WHOLE, true, '1.1.0', '1.1.0'),
  fullStage(`SS6 ${MIDNIGHT_SUN}`, OKNABY, false, '1.1.0', '1.1.0'),
  fullStage(`SS7 ${MIDNIGHT_SUN}`, KLICKESTA, false, '1.0.0'),
  fullStage(`SS8 ${MIDNIGHT_SUN}`, TYBBLE, false, '1.1.0', '1.1.0'),
  fullStage(`SS9 ${MIDNIGHT_SUN}`, STUBBETORP, false, '1.1.0', '1.1.0'),
  fullStage(`SS11 ${MIDNIGHT_SUN}`, KNUTSBERG, false, '1.1.0', '1.1.0'),
];

/** All stages, in the order the menus show them. */
export const STAGES: StageDef[] = [
  STAGE_GRINSBOL,
  STAGE_TOLLESRUD,
  STAGE_ASTERUD,
  STAGE_ASTERUD_BACK,
  STAGE_BOTTEN,
  STAGE_RANNSJON,
  STAGE_LARSSATER,
  STAGE_STOR_JANGEN,
  STAGE_STOR_JANGEN_BACK,
  STAGE_ASJON,
  STAGE_ALTARLIDEN,
  STAGE_BERGTJARNEN,
  STAGE_TORPET,
  STAGE_TROLLBERGET,
  STAGE_TROLLBERGET_BACK,
  STAGE_NAS,
  STAGE_RICKLEAN,
  STAGE_VALSFABODA,
  STAGE_VALSFABODA_BACK,
  STAGE_STORBERGET,
  STAGE_HOSJOALVEN,
  STAGE_ROJMYRBERGET,
  STAGE_FLARKAN,
  STAGE_FLARKAN_BACK,
  STAGE_SODRA_HULTEBY,
  STAGE_AMTEN,
  STAGE_LINDAS,
  STAGE_LINDAS_BACK,
  STAGE_LUNGSUND,
  STAGE_SUNDSTORP,
  STAGE_BACKELID,
  STAGE_NIKLASDAMM,
  STAGE_BROBY,
  STAGE_BROBY_BACK,
  STAGE_HAKNAS,
  STAGE_GRANLUNDSBERGET,
  STAGE_VASTERBACK,
  STAGE_ONSKANAS,
  STAGE_YTTERKOLKSELE,
  STAGE_HOLMBACK,
  STAGE_HOLMBACK_BACK,
  STAGE_SALSJON,
  STAGE_BAKSJON,
  STAGE_GRASJON,
  STAGE_SVARTANA,
  STAGE_VASTANA,
  STAGE_GORANSTORP,
  STAGE_GORANSTORP_BACK,
  STAGE_LUSTIGKULLA,
  STAGE_HOGFORSEN,
  STAGE_GRUBBERGET,
  STAGE_RONNAS,
  STAGE_RISTRASK,
  STAGE_RISTRASK_BACK,
  STAGE_SANDA,
  STAGE_OLMSKOG,
  STAGE_OLMSKOG_BACK,
  STAGE_SANDA_BACK,
  STAGE_KRAKSTEN,
  STAGE_FALLUDDEN,
  STAGE_STOCKSJO,
  STAGE_OLOFSLUND,
  STAGE_SVENSTORP,
  STAGE_SAMUELSTORP,
  STAGE_SAMUELSTORP_BACK,
  STAGE_KARRSATTER,
  STAGE_STORA_ASA,
  STAGE_VIKMANSTORP,
  STAGE_VINSATTER,
  STAGE_VINSATTER_BACK,
];

/** Fraction of the stage per surface, measured along straight lines between the control points. */
export function surfaceShares(def: StageDef): Partial<Record<SurfaceId, number>> {
  const len: Partial<Record<SurfaceId, number>> = {};
  let total = 0;
  for (let i = 0; i + 1 < def.points.length; i++) {
    const a = def.points[i]!;
    const b = def.points[i + 1]!;
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    len[a.surface] = (len[a.surface] ?? 0) + d;
    total += d;
  }
  for (const k of Object.keys(len) as SurfaceId[]) len[k]! /= total;
  return len;
}

/** The tyre with the best average grip over the stage's surfaces in this weather. */
export function bestTyre(def: StageDef, weather: Weather = 'clear'): TyreType {
  const shares = Object.entries(surfaceShares(def)) as [SurfaceId, number][];
  const grip = (t: TyreType) => shares.reduce((sum, [surf, share]) => sum + share * gripOf(t, surf, weather), 0);
  return (Object.keys(TYRE_GRIP) as TyreType[]).reduce((best, t) => (grip(t) > grip(best) ? t : best));
}

/** A stage or whole special stage by name; championships can run either. */
export const stageByName = (name: string) => STAGES.find((s) => s.name === name) ?? FULL_STAGES.find((s) => s.name === name);
