import { distributionLines, type DistributionLine } from './real/distribution';
import { guardrails, type Guardrail } from './real/guardrails';
import { forestStand } from './forestStand';
import { MAPPED_WIDTHS } from './real/mappedWidths';
import { GRAVEL_PLATFORMS } from './real/gravelWidths';
import { applyRoadProfile } from './roadProfile';
import { ROAD_PROFILES } from './real/profiles';
import { CatmullRomCurve3, Vector3 } from 'three';
import { BALE_RADIUS } from './barriers';
import { FINISH_BOARDS, placeSigns, START_BOARDS, type Sign } from './signs';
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
import { farmBuildings } from './real/farmBuildings';
import { VARMSKOG } from './real/varmskog';
import { VASTERVIK } from './real/vastervik';
import { VIBBERBO } from './real/vibberbo';
import { FOREST, FOREST_MAX_HEIGHT, FOREST_OFFSETS, FOREST_STEP } from './real/forest';
import { LANDMARKS } from './real/landmarks';
import { GROUND_BAND, GROUND_FAR_BAND } from './real/ground';
import { HOUSE_IDS } from './real/houseIds';
import { ROADSIDE } from './real/roadside';
import { COURSE, RUINS, type Ruin } from './real/ruins';
import { HAZARDS } from './real/hazards';
import { STAGE_LENGTHS } from './real/lengths';
import { fineGroundOf, groundOf, hasGround, lakesOf, streamsOf, type FineGround, type GroundPart, type Lake, type StreamPoint } from './ground';
import { mix, rng } from './rng';
import { smooth, TREE_TOP, World, type Trunk } from './world';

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
  kind: 'field' | 'farm' | 'lake' | 'bog' | 'clearcut' | 'power' | 'bridge' | 'culvert' | 'railway' | 'crest';
  side: -1 | 0 | 1;
  from: number;
  to: number;
  /**
   * A lake beyond the corridor: its water starts this far (m) from the centre line, past the land by the road, which
   * keeps its own area and trees. Without it the lake lies by the road.
   */
  shore?: number;
  /** Beyond the corridor the area ends this far (m) from the centre line, and the forest stands again; without it, it goes on. */
  depth?: number;
}

/**
 * Whether a field is an uncut meadow with tall grass rather than a harvested field with bales: about half of them,
 * fixed per field. The map data calls both farmland and meadow 'field'.
 */
export function isMeadow(lm: Landmark): boolean {
  return lm.kind === 'field' && mix(Math.round(lm.from) * 2 + (lm.side > 0 ? 1 : 0)) % 2 === 0;
}

/** Distance from a timber crossarm's centre to either support (m). */
export const POLE_OFFSET = 2.5;
/** How far beyond the road's edge the fence along a field runs (m). */
export const FENCE_OFFSET = 6;

/** Houses, barns, sheds, ruins, posts, rails, bales, rocks and stumps along the stage. They collide; drawn by the renderer. */
export interface Prop {
  kind: 'house' | 'barn' | 'shed' | 'pylon' | 'rail' | 'retainingWall' | 'bale' | 'fence' | 'rock' | 'stump' | 'pillar' | 'kiln';
  x: number;
  z: number;
  y: number;
  /** A fence post's collision post, which Barriers knocks down on a hard hit; a rock's or stump's, which also gives its size. */
  trunk?: Trunk;
  /** Placed by hand (real/hazards.ts): a bale so placed is drawn apart from the field's, for the obstacle editor. */
  drawn?: boolean;
  /** Rotation about y (rad). Made-up houses stand at 0 or 90° in an axis-aligned collision box; real ones at any angle. */
  yaw: number;
  boardSpan?: number;
  wall?: { length: number; rise: number; dry: boolean };
  /** Midpoint of a mapped steel beam. Post offsets run along its horizontal projection. */
  beam?: { length: number; rise: number; post: boolean; last: boolean; raised: boolean; deckEnd: boolean };
  /** A real building's half length (along its local x) and half depth; made-up ones have HOUSE_SIZE. */
  hl?: number;
  hd?: number;
  /** A ruin's height (m) from y (real/ruins.ts). */
  h?: number;
  /** A real building's way in OpenStreetMap, where it is known, which its look goes by (render/houses.ts). */
  id?: number;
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
 * A road on the map around the stage, whole: where the stage runs along it, it is the stage's own road; where it leaves
 * or crosses the stage, it is closed off there. Off the stage's road it lies on the ground, and ends in the forest.
 */
export interface Way {
  points: { x: number; z: number }[];
  width: number;
  surface: SurfaceId;
  /** The road's class (roadside.ts): at a junction the higher one runs through. */
  rank: number;
  /** Both ends join a side road. Do not extend the drive onto the stage. */
  offStage?: boolean;
}

/**
 * Crossing roads in the old shape, as stubs from the stage outwards (own stages saved before ways), as ways: two paved
 * halves from one junction are one road running on through it.
 */
export function spursToWays(spurs: { points: { x: number; z: number }[]; width: number; surface: SurfaceId }[]): Way[] {
  const used = new Set<number>();
  const out: Way[] = [];
  spurs.forEach((sp, i) => {
    if (used.has(i)) return;
    const j = sp.surface !== 'asphalt' ? -1 : spurs.findIndex((o, k) => k > i && !used.has(k) && o.surface === 'asphalt' && Math.hypot(o.points[0]!.x - sp.points[0]!.x, o.points[0]!.z - sp.points[0]!.z) < 1);
    if (j >= 0) used.add(j);
    const points = j >= 0 ? [...spurs[j]!.points.slice().reverse(), ...sp.points.slice(1)] : sp.points;
    out.push({ points, width: sp.width, surface: sp.surface, rank: sp.surface === 'asphalt' ? 3 : 1 });
  });
  return out;
}

/** A real building beside the stage, from the map data (real/houses.ts). */
export interface House {
  x: number;
  z: number;
  yaw: number;
  hl: number;
  hd: number;
  kind: 'house' | 'barn' | 'shed';
  /** Its way in OpenStreetMap (real/houseIds.ts), where known. */
  id?: number;
}

const HOUSE_KINDS = ['house', 'barn', 'shed'] as const;

/** The line with a point at least every `step` m. */
const densify = (pts: { x: number; z: number }[], step: number) => {
  const out = pts.slice(0, 1);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
};

/** How far (m) smoothLine moves a point off the map's line at most. */
const SMOOTH_MAX = 4;
/**
 * The road along the map's points, smoothed: each point the mean of the line within `half` m of it either way along it,
 * a point every `step` m. The map's nodes zig-zag by a few metres (where a junction was drawn off the road, say), which no
 * road does; a window shrinking towards the ends keeps them where they are.
 */
export const smoothLine = (pts: { x: number; z: number }[], step: number, half: number) => {
  const d = densify(pts, 1);
  if (d.length < 3) return densify(pts, step);
  // Running sums over the 1 m line, by arc length.
  const at = [0];
  for (let i = 1; i < d.length; i++) at.push(at[i - 1]! + Math.hypot(d[i]!.x - d[i - 1]!.x, d[i]!.z - d[i - 1]!.z));
  const sx = [0], sz = [0];
  for (const p of d) (sx.push(sx.at(-1)! + p.x), sz.push(sz.at(-1)! + p.z));
  const L = at.at(-1)!;
  const n = Math.max(1, Math.round(L / step));
  const out: { x: number; z: number }[] = [];
  let lo = 0, hi = 0, i = 0;
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n;
    while (i + 1 < d.length && at[i + 1]! <= s) i++;
    const w = Math.min(half, s, L - s);
    while (lo < d.length - 1 && at[lo]! < s - w - 1e-9) lo++;
    while (hi < d.length - 1 && at[hi + 1]! <= s + w + 1e-9) hi++;
    const m = hi - lo + 1;
    const [mx, mz] = w < 0.5 ? [d[i]!.x, d[i]!.z] : [(sx[hi + 1]! - sx[lo]!) / m - d[i]!.x, (sz[hi + 1]! - sz[lo]!) / m - d[i]!.z];
    // The mean cuts inside a tight bend: no point moves more than SMOOTH_MAX m off the line, enough to take out the map's zig-zag.
    const f = w < 0.5 ? 0 : Math.min(1, SMOOTH_MAX / (Math.hypot(mx, mz) || 1));
    out.push(w < 0.5 ? { x: mx, z: mz } : { x: d[i]!.x + mx * f, z: d[i]!.z + mz * f });
  }
  out[0] = { ...pts[0]! };
  out[out.length - 1] = { ...pts.at(-1)! };
  return out;
};
/** A part's roads moved by (ox, oz). */
export const roads = (data: number[][] | undefined, ox = 0, oz = 0) =>
  (data ?? []).map((r) => Array.from({ length: r.length / 2 }, (_, i) => ({ x: r[2 * i]! + ox, z: r[2 * i + 1]! + oz })));

/** A part's houses moved by (ox, oz), with their ids where there is one for every house, leaving out those `have` already holds where two parts overlap. */
export function houses(data: number[] | undefined, ox = 0, oz = 0, have: House[] = [], ids: number[] = []): House[] {
  const known = ids.length * 6 === data?.length;
  const out: House[] = [];
  for (let i = 0; data && i + 5 < data.length; i += 6) {
    const h: House = { x: data[i]! + ox, z: data[i + 1]! + oz, yaw: data[i + 2]!, hl: data[i + 3]!, hd: data[i + 4]!, kind: HOUSE_KINDS[data[i + 5]!]!, ...(known ? { id: ids[i / 6] } : {}) };
    // A building beside the joint of two parts is in both, some metres apart where their roads are fitted differently.
    if (!have.some((o) => (h.id !== undefined && o.id === h.id) || Math.hypot(o.x - h.x, o.z - h.z) < 2)) out.push(h);
  }
  return out;
}

export interface StageDef {
  profile?: string;
  /** Level strip of loose soil outside each gravel edge, in metres. */
  gravelShoulder?: number;
  name: string;
  /**
   * The stage version, major.minor.patch. Major: records and ghost are always reset.
   * Minor: reset only if recordsSince is moved forward. Patch: cosmetic only.
   */
  version: string;
  /** Oldest version (within the same major) whose records and ghost still apply. */
  recordsSince: string;
  points: StagePoint[];
  /** The roads on the map around the stage, including those it runs on. */
  ways?: Way[];
  /** Real buildings from the map data; without them the farms get made-up houses. */
  houses?: House[];
  /** Ruins (real/ruins.ts), in the stage's coordinates. */
  ruins?: Ruin[];
  /** Rocks and stumps drawn by hand (real/hazards.ts), in the stage's coordinates. */
  hazards?: Hazard[];
  /** Turning places on the road from the map data: the road widens into a round pad of radius TURN_R around each. */
  turns?: { x: number; z: number }[];
  /** One-sided ploughed timber landings, in metres along the stage. */
  landings?: TimberLanding[];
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
  distributionLines?: DistributionLine[];
  guardrails?: Guardrail[];
  /** A whole special stage stitched from these stages (StageDef.name), in running order. */
  legs?: string[];
  /** The real forest's crown cover along the road, in the format of real/forest.ts; patches of noise if absent. */
  forest?: string;
  /** Map stage metres to the original forest strips for joined or reversed routes. */
  forestParts?: { part: string; from: number; reverseEnd?: number }[];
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
  /** The way (Stage.ways) whose d, width and surface these are, or -1 for the stage's own road. */
  way: number;
  /** Where along that way: its point index, with the fraction to the next. */
  wayAt: number;
}

const SAMPLE_STEP = 1;
/** A turning place's radius (m): room for a timber lorry to turn, about what Swedish forest roads build. */
const TURN_R = 8;
/** The start and finish lines sit a little in from the spline's ends; after the finish there are at least 80 m to stop on. */
export const START_S = 20;
export const FINISH_MARGIN = 80;
const CELL = 20;
/** The road samples (null far from the road) and map road segments that can matter in a square. */
interface Square { samples: Int32Array | null; segs: Int32Array }
/** The side (m) of the squares that remember which road samples and map roads can be nearest in them (Stage.squareAt). CELL is a multiple of it. */
const SQUARE = 4;
/** Half a square's diagonal (m), with room for rounding. */
const SQUARE_REACH = SQUARE * Math.SQRT1_2 + 1e-6;
/**
 * Metres between candidate trees, each kept as often as the forest data's crown cover says: a spruce's crown covers
 * about this square (1.6 m radius at an average scale), so the crowns cover about as much ground as in the data.
 */
const TREE_SPACING = 3;
const STAND_SPACING = 2.35;
/** The nearest a trunk stands to the road's edge (m). */
const TREE_EDGE = 3;
/** The size of the cells the clearings around buildings are kept in (m): larger than any clearing's radius. */
const CLEAR_CELL = 64;
/** Beyond this distance from the road the terrain is just filler. */
export const STAGE_CORRIDOR = 45;
/** The coarse scenery inside the corridor sinks this far, so it passes under the corridor's edge without poking through. */
export const RING_SINK = 2.5;
/** How far either side of a junction the stage's turn there is measured (m), and the least turn (rad) that closes the road straight on with bales. */
export const JUNCTION_LOOK = 15;
export const JUNCTION_TURN = 0.5;
/** The most a crossing road leaves the stage's way in (rad) to count as straight on. */
const JUNCTION_AHEAD = 0.7;
const JUNCTION_AHEAD_AT = 80;
/** The spacing of the bales across a closed road straight on, end to end (m). */
const BALE_SPACING = 1.35;
/** How much of the stage's direction out of a junction must lie along a barrier (0–1) for arrows on it to show the way. */
const ARROW_ALONG = 0.4;
/** The spacing of a way's points (m), and the turn from the stage's direction under which a way runs along it (cos). */
const WAY_STEP = 2;
const WAY_ALONG = 0.85;
/**
 * How far beyond the stage's road edge a way can end and still meet it (m): the map's junction lies off the stage's
 * centre line where the stage rounds the corner there. The farthest a way's stretch along the stage, from the stage's
 * road on, ends at it rather than running on through it (m). And the shortest stretch off the stage that is closed both
 * where it leaves the stage and where it comes back (m).
 */
const WAY_REACH = 12;
const WAY_ENDS = 25;
const WAY_LOOP = 30;
/** The longest stretch of the stage between two roads it runs along that counts as turning from one onto the other (m). */
const WAY_TURN = 40;
/** How near the stage's centre line a way along it lies where it is the same road (m): the map's fit to the road. */
const WAY_SAME = 1.5;
/**
 * A map road parallel to the stage within this far (m) of its road's edge, for at least WAY_BESIDE_RUN m, is the stage's
 * road: the map and the laser scan the stage was drawn on disagree by that much.
 */
const WAY_BESIDE = 8;
const WAY_BESIDE_RUN = 40;
const WAY_PARALLEL = 0.97;
/** A gap this short (m) between two stretches of a way along the stage, within WAY_GAP_OFF m of its road, is along it too. */
const WAY_GAP = 60;
const WAY_GAP_OFF = 16;
/** Half the window (m) a map road's line is smoothed over: a paved road's wide, a forest road's short, keeping its bends. */
const WAY_SMOOTH_PAVED = 25;
const WAY_SMOOTH = 8;
/** A map road's height is the ground's averaged over this far (m) either way along it, eased into the ground over WAY_BED_EDGE m. */
const WAY_BED_SMOOTH = 12;
const WAY_BED_EDGE = 3;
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
/** How deep a lake's bed lies below its water (m), as deep as the shore's ramp lets it. */
const LAKE_BED = 1.6;
/**
 * How far out from a map lake's shore its bed reaches that depth (m), over the laser heights; beyond them, where made-up
 * hills can stand tens of metres above the water, how far they take to come down to it.
 */
const LAKE_SHELF = 10;
const LAKE_SHELF_FAR = 80;
/**
 * How far above a map lake's water the ground inside its shoreline starts to stay land (m), over the laser heights and
 * beyond them: the map draws some shores tens of metres off (Bredsjön at Tunkarlsbo), and there the laser is right.
 */
const LAKE_LAND = 1;
const LAKE_LAND_FAR = 4;
/** The dig of a map lake's bed at ground y, `shore` 0..1 from the shore out to its full depth. */
const lakeDig = (y: number, lake: Lake, shore: number, land: number) =>
  Math.max(y - (lake.y - LAKE_BED), 0) * shore * (1 - smooth(land, land * 4, y - lake.y));
/** A map lake's water lies at least LAKE_BELOW_ROAD m below the road where it comes within LAKE_ROAD_GAP m of its edge. */
const LAKE_ROAD_GAP = 6;
const LAKE_BELOW_ROAD = 0.8;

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
  /** Half bed width in metres. A culverted brook has no measured cross-section. */
  bed: number;
  points: StreamPoint[];
  box: [number, number, number, number] | null;
}

/** Whether (x, z) lies within `m` m of the box round the stretch of a course whose channel is dug. */
const byBox = ({ box }: Course, x: number, z: number, m: number) => !!box && x > box[0] - m && z > box[1] - m && x < box[2] + m && z < box[3] + m;

/** A stream's channel `off` m from its middle, where its water lies at `y`: the flat bed, and the banks sloping up from it. */
const channelY = (y: number, off: number, bed = STREAM_BED) => y - STREAM_DEPTH + Math.max(0, off - bed) / 1.2;

/** Each value averaged with up to r on either side. */
function mean(a: Float32Array, r: number): Float32Array {
  return Float32Array.from(a, (_, i) => {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(a.length - 1, i + r); k++, count++) sum += a[k]!;
    return sum / count;
  });
}

/** A map road near a point: how far off its middle is (m), and where along it, as StageHit.wayAt. */
interface NearWay {
  leg: number;
  way: number;
  d: number;
  at: number;
}

/** Height of the ploughed bank above the road (m), `out` m outside its edge. */
const snowbankHeight = (out: number) => SNOWBANK_HEIGHT * smooth(0.3, 1.4, out) * (1 - smooth(2.4, 4.5, out));

/** The rolling hills of the terrain away from the road (m), also used by the scenery beyond the corridor. */
const terrainHills = (x: number, z: number) => 1.8 * Math.sin(x * 0.021 + 1) * Math.cos(z * 0.017) + 0.9 * Math.sin(z * 0.043 + x * 0.029);

/** Forest density 0.1–1 for stages without real forest data: patches of thin and thick forest a few hundred metres across. */
const forestNoise = (x: number, z: number) =>
  Math.min(1, Math.max(0.1, 0.6 + 0.45 * Math.sin(x * 0.0061 + 2) * Math.cos(z * 0.0047 + 1) + 0.25 * Math.sin((x - z) * 0.013)));

/** How tall the trees at (x, z) stand against the forest's own height: in groups some tens of metres across, a gap of young ones here, a few old ones there. */
export const standHeight = (x: number, z: number) =>
  0.95 + 0.1 * Math.sin(x * 0.11 + 1.3 * Math.sin(z * 0.047)) + 0.1 * Math.sin(z * 0.13 + 1.7 * Math.sin(x * 0.039) + 2);

// Logs across the driving direction, stacks parallel to it, in metres.
export const LOG_LENGTH = 6;
interface TimberLanding {
  from: number;
  to: number;
  side: number;
  stacks: [start: number, length: number, height: number, diameter: number][];
}

// The mapped road temporarily runs beside the driven line here, then rejoins it.
const NAS_LANDINGS: TimberLanding[] = [
  { from: 1030, to: 1180, side: 1, stacks: [
    [1056, 16, 3.8, 0.33], [1074, 9, 1.7, 0.43], [1088, 20, 3.1, 0.29],
    [1117, 8, 2.4, 0.38], [1130, 13, 3.5, 0.34],
  ] },
  { from: 1295, to: 1385, side: 1, stacks: [
    [1321, 10, 2.2, 0.3], [1334, 18, 3.9, 0.41],
  ] },
  { from: 2160, to: 2310, side: -1, stacks: [
    [2186, 11, 3.2, 0.36], [2205, 17, 2.6, 0.32], [2224, 9, 2, 0.42],
    [2240, 14, 4, 0.38], [2260, 11, 1.6, 0.29],
  ] },
];

const RICKLEAN_LANDINGS: TimberLanding[] = [
  // Empty by the bog.
  { from: 245, to: 350, side: -1, stacks: [] },
  { from: 500, to: 635, side: -1, stacks: [
    [528, 15, 3.6, 0.35], [546, 9, 2.1, 0.42], [565, 19, 3.2, 0.31], [588, 12, 2.7, 0.38],
  ] },
  // Just two low stacks on the approach to the crest.
  { from: 740, to: 915, side: -1, stacks: [
    [774, 8, 1.6, 0.32], [788, 10, 1.9, 0.37],
  ] },
  // Leave the junction at 2243 m clear.
  { from: 2160, to: 2300, side: -1, stacks: [
    [2188, 13, 2.5, 0.39], [2205, 16, 3.4, 0.34], [2260, 10, 1.8, 0.3],
  ] },
];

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
  /** Long-scale reference for distinguishing sustained crests from survey ripples. */
  readonly referenceYs?: Float64Array;
  readonly widths: Float64Array;
  readonly surfaces: SurfaceId[];
  readonly length: number;
  /** The finish line along the stage (m). */
  readonly finish: number;
  /** The roads on the map (StageDef.ways), curved through their points every WAY_STEP m, their stretches along the stage on its centre line. */
  readonly ways: Way[];
  /** Per way and point: 0 off the stage's road, 1 along it (the same road), 2 across it. */
  readonly wayState: Uint8Array[];
  /** Per way, the stretches of the stage that run along it: [from, to] in metres along the stage. */
  readonly wayAlong: [number, number][][];
  /**
   * Per way, whether it runs on through where it meets the stage (a road the stage leaves or crosses): a paved one takes
   * the junction over from the stage's road on its width, where a road ending at the stage stops at its edge.
   */
  readonly wayThrough: boolean[];
  /** Per sample (SAMPLE_STEP m apart), the way the stage takes its surface from there, or -1 for its own road. */
  private readonly owner: Int32Array;
  /** The ways' segments that withWays looks at (those not along the stage, near it): start, direction, way; and by cell. */
  private readonly segs: { ax: Float64Array; az: Float64Array; ex: Float64Array; ez: Float64Array; way: Int32Array; at: Int32Array };
  /** Indices where a way doubles back at a junction. */
  private readonly wayFolds: number[][] = [];
  /** Each way's road height at its points (wayProfile), worked out when first needed. */
  private readonly wayYs: Float32Array[] = [];
  private readonly railShoulders?: Float32Array[];
  private profiling = false;
  private readonly segGrid = new Map<number, number[]>();
  /** What project and roadsAt need to look at in each square, filled in as they ask (squareAt). */
  private readonly squares = new Map<number, Square>();
  private built = false;
  /** The widest half width of a way that takes junctions over, so withWays knows how far to look. */
  private readonly overReach: number;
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
  /**
   * Barriers across the roads that leave the stage, one where each meets it. Local x runs across the road. `s` is where
   * the road meets the stage (m along it), `heading` the road's direction out at the barrier, `way` its index in ways. `arrow`: the way the stage turns there
   * (1 left, -1 right) as seen on the barrier's face, 0 where it doesn't turn or the arrows would not show the way.
   */
  readonly barriers: { x: number; z: number; y: number; yaw: number; halfWidth: number; s: number; heading: number; way: number; arrow: -1 | 0 | 1 }[];
  /** The sponsor boards at the start and finish; none on a loop. */
  readonly signs: Sign[];
  /** Edge posts every 25 metres on both sides of the road, foot on the ground; s is the distance along the stage. */
  readonly poles: { x: number; z: number; y: number; s: number }[] = [];
  private grid = new Map<number, number[]>();
  /** The grid with only every fourth road sample, which is all nearbyRoadY reads. */
  private sparseGrid = new Map<number, number[]>();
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
  /**
   * The lakes from the map, where the parts' ground has them: their water is drawn, and their bed dug, inside their
   * shoreline. Null on a stage without (an own stage), whose lakes lie along the road as its 'lake' landmarks say.
   */
  readonly lakes: Lake[] | null;
  readonly distributionLines: Prop[][] = [];
  readonly props: Prop[] = [];
  readonly timberStacks: { x: number; z: number; yaw: number; s: number; length: number; height: number; diameter: number }[] = [];

  /** Extra metres from the normal road edge, tapering into each end of the landing. */
  landingWidth(s: number, side: number): number {
    if (!this.def.landings) return 0;
    for (const l of this.def.landings) {
      if (l.side === side && s > l.from && s < l.to) return 10 * smooth(0, 25, Math.min(s - l.from, l.to - s));
    }
    return 0;
  }

  override readonly packedSnow: boolean;

  constructor(def: StageDef) {
    super();
    this.boxes.length = 0;
    this.def = def;
    this.packedSnow = !!def.winter;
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
    // The map's roads, a point every WAY_STEP m, each point off the stage's road, along it or across it. Along it, the
    // way is the stage's own road (one road on the map), so its points move onto the stage's centre line: the spline
    // and the map's line between the same nodes never show as two roads.
    this.ways = [];
    this.wayState = [];
    this.wayAlong = [];
    this.wayThrough = [];
    /** Per road that leaves the stage: its line from where it meets the stage's road outwards, and its way. */
    const leaving: { way: number; line: { x: number; z: number }[] }[] = [];
    const segList: number[][] = [[], [], [], [], [], []];
    let overReach = 0;
    const centre = (s: number) => {
      const i = Math.min(this.xs.length - 2, Math.max(0, Math.floor(s / SAMPLE_STEP)));
      const t = s / SAMPLE_STEP - i;
      return { x: this.xs[i]! + (this.xs[i + 1]! - this.xs[i]!) * t, z: this.zs[i]! + (this.zs[i + 1]! - this.zs[i]!) * t };
    };
    const length = (pts: { x: number; z: number }[]) => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - pts[i]!.x, p.z - pts[i]!.z), 0);
    for (const way of def.ways ?? []) {
      const n = this.ways.length;
      // A road the map ends within WAY_REACH m of the stage's road meets it: it is carried on to the stage's centre line.
      const reach = way.offStage ? [] : [way.points[0]!, way.points[way.points.length - 1]!].map((p) => {
        const h = this.project(p.x, p.z);
        return h.d > h.width / 2 && h.d <= h.width / 2 + WAY_REACH ? centre(h.s) : null;
      });
      const mapped = [...(reach[0] ? [reach[0]] : []), ...way.points, ...(reach[1] ? [reach[1]] : [])];
      const pts = smoothLine(mapped, WAY_STEP, way.surface === 'asphalt' ? WAY_SMOOTH_PAVED : WAY_SMOOTH);
      const state = new Uint8Array(pts.length);
      const near = new Float64Array(pts.length);
      const halfWidth = new Float64Array(pts.length);
      const at = new Float64Array(pts.length);
      const along: [number, number][] = [];
      pts.forEach((p, i) => {
        const h = this.project(p.x, p.z);
        [near[i], halfWidth[i]] = [h.d, h.width / 2];
        if (way.offStage || h.d > h.width / 2 + WAY_BESIDE) return;
        const a = pts[Math.max(0, i - 1)]!;
        const b = pts[Math.min(pts.length - 1, i + 1)]!;
        const s = h.s;
        const heading = this.poseAt(s).heading;
        const cos = Math.abs(((b.x - a.x) * Math.sin(heading) + (b.z - a.z) * Math.cos(heading)) / (Math.hypot(b.x - a.x, b.z - a.z) || 1));
        // 3: beside the stage's road and parallel to it, the stage's road if it carries on so for WAY_BESIDE_RUN m.
        if (h.d <= h.width / 2 + 1) state[i] = cos >= WAY_ALONG ? 1 : 2;
        else if (cos >= WAY_PARALLEL) state[i] = 3;
        at[i] = s;
      });
      for (let i = 0; i < pts.length; i++) {
        if (state[i] !== 1 && state[i] !== 3) continue;
        let j = i;
        while (j + 1 < pts.length && (state[j + 1] === 1 || state[j + 1] === 3)) j++;
        const beside = (j - i) * WAY_STEP >= WAY_BESIDE_RUN;
        for (let k = i; k <= j; k++) if (state[k] === 3) state[k] = beside ? 1 : 0;
        i = j;
      }
      // Where the map's line wanders off the stage's for a few metres, the stretches either side are one.
      for (let i = 0, last = -1; i < pts.length; i++) {
        if (state[i] !== 1) continue;
        const landing = last >= 0 && i - last > 1 && def.landings?.some(({ from, to }) =>
          Math.min(at[last]!, at[i]!) >= from - 20 && Math.max(at[last]!, at[i]!) <= to + 20);
        if (last >= 0 && i - last > 1 && (landing || (i - last - 1) * WAY_STEP <= WAY_GAP)) {
          const gap = Array.from({ length: i - last - 1 }, (_, k) => last + 1 + k);
          const hits = gap.map((k) => this.project(pts[k]!.x, pts[k]!.z));
          const ahead = Math.abs(at[i]! - at[last]!) <= (i - last) * WAY_STEP + 20;
          if (ahead && hits.every((h) => h.d <= h.width / 2 + WAY_GAP_OFF))
            gap.forEach((k, n) => ((state[k] = 1), (at[k] = hits[n]!.s)));
        }
        last = i;
      }
      // Where the way leaves the stage, it is already turning away from the stage's centre line before it leaves its
      // road: from the last point within WAY_SAME m of where the map has it along the stage (its median distance from
      // the centre line) on, it is its own road, across the stage's.
      // The innermost point still along the stage at each end of a stretch, and the way out from it.
      const ends: [number, number][] = [];
      for (let i = 0; i < pts.length; i++) {
        if (state[i] !== 1) continue;
        let j = i;
        while (j + 1 < pts.length && state[j + 1] === 1) j++;
        const offset = Array.from(near.subarray(i, j + 1)).sort((a, b) => a - b)[(j - i) >> 1]!;
        for (const [end, dir] of [[i, 1], [j, -1]] as const) {
          if (end === (dir > 0 ? 0 : pts.length - 1)) continue;
          let k = end;
          for (let walked = 0; k >= i && k <= j && near[k]! > offset + WAY_SAME && walked < WAY_TURN; k += dir, walked += WAY_STEP) state[k] = 2;
          if (k >= i && k <= j) ends.push([k, -dir]);
        }
        i = j;
      }
      // A paved road runs straight on through a junction, but the stage's centre line has already turned away by the time
      // it leaves the road (it rounds the map's corner). So the road eases back from the stage's line to its own over the
      // WAY_TURN m before it, as it is its own where the stage leaves, instead of bending there. 0: on the stage's line, 1: its own.
      const back = new Float64Array(pts.length);
      const paved = way.surface === 'asphalt';
      if (paved)
        for (const [k, out] of ends)
          for (let m = k, walked = 0; m >= 0 && m < pts.length && state[m] === 1 && walked < WAY_TURN; m -= out, walked += WAY_STEP) back[m] = Math.max(back[m]!, 1 - walked / WAY_TURN);
      // Off the stage, the way eases from the stage's centre line back to its own line over WAY_TURN m.
      const eased = pts.map((p) => ({ ...p }));
      for (const [k, out] of paved ? [] : ends) {
        const c = centre(at[k]!);
        const [dx, dz] = [c.x - pts[k]!.x, c.z - pts[k]!.z];
        for (let m = k + out, walked = WAY_STEP; m >= 0 && m < pts.length && state[m] !== 1 && walked < WAY_TURN; m += out, walked += WAY_STEP) {
          const f = 1 - walked / WAY_TURN;
          eased[m] = { x: eased[m]!.x + dx * f, z: eased[m]!.z + dz * f };
        }
      }
      for (let i = 0; i < pts.length; i++) {
        if (state[i] === 1 || (eased[i]!.x === pts[i]!.x && eased[i]!.z === pts[i]!.z)) continue;
        pts[i] = eased[i]!;
        near[i] = this.project(pts[i]!.x, pts[i]!.z).d;
      }
      for (let i = 0; i < pts.length; i++) {
        if (state[i] !== 1) continue;
        const c = centre(at[i]!);
        pts[i] = back[i] ? { x: c.x + (pts[i]!.x - c.x) * back[i]!, z: c.z + (pts[i]!.z - c.z) * back[i]! } : c;
        const last = along[along.length - 1];
        if (last && i && state[i - 1] === 1) [last[0], last[1]] = [Math.min(last[0], at[i]!), Math.max(last[1], at[i]!)];
        else along.push([at[i]!, at[i]!]);
      }
      // Each stretch off the stage's road that gets clear of it: closed where it meets the stage at either end. A way
      // that ends near the stage, where the stage rounds the map's junction, meets it at the stage's centre line.
      // It runs on through the stage there unless the stage's road holds no more of it than a road ending there would.
      let through = false;
      for (let i = 0; !way.offStage && i < pts.length; i++) {
        if (state[i]) continue;
        let j = i;
        while (j + 1 < pts.length && !state[j + 1]) j++;
        const run = pts.slice(i, j + 1);
        const from = i > 0 ? pts[i - 1]! : near[i]! <= halfWidth[i]! + WAY_REACH ? centre(this.project(run[0]!.x, run[0]!.z).s) : null;
        const to = j < pts.length - 1 ? pts[j + 1]! : near[j]! <= halfWidth[j]! + WAY_REACH ? centre(this.project(run[j - i]!.x, run[j - i]!.z).s) : null;
        // A stretch back onto the stage within WAY_LOOP m leads nowhere (the end of a road the stage turns onto, past the
        // stage's rounded corner): no closure.
        const clear = run.some((_, k) => near[i + k]! > halfWidth[i + k]! + 2) && !(from && to && length(run) < WAY_LOOP);
        const ends = (stretch: Uint8Array) => !stretch.includes(0) && length(pts.slice(0, stretch.length + 1)) <= WAY_ENDS;
        if (clear && from) {
          leaving.push({ way: n, line: [from, ...run] });
          if (i > 0 && !ends(state.subarray(0, i))) through = true;
        }
        if (clear && to) {
          leaving.push({ way: n, line: [to, ...run.slice().reverse()] });
          if (j < pts.length - 1 && !(state.subarray(j + 1).every((v) => v) && length(pts.slice(j + 1)) <= WAY_ENDS)) through = true;
        }
        i = j;
      }
      // A paved way is also drawn as a separate ribbon. Where the route
      // follows a narrow mapped road, let the stage supply its wider sections.
      let width = way.width;
      if (def.gravelShoulder && way.surface === 'asphalt') {
        for (const [a, b] of along) {
          if (b - a < 40) continue;
          for (let i = Math.ceil(a / SAMPLE_STEP); i <= Math.floor(b / SAMPLE_STEP); i++) {
            if (this.surfaces[i] === 'asphalt' && this.widths[i]! <= 5) width = Math.min(width, this.widths[i]!);
          }
        }
      }
      if (through && way.surface === 'asphalt') overReach = Math.max(overReach, width / 2);
      // The segments not along the stage, near it: beyond the corridor's wall a car can't reach them.
      for (let i = 0; i + 1 < pts.length; i++) {
        if ((state[i] === 1 && state[i + 1] === 1) || Math.min(near[i]!, near[i + 1]!) > STAGE_CORRIDOR + 10) continue;
        const k = segList[0]!.length;
        segList[0]!.push(pts[i]!.x);
        segList[1]!.push(pts[i]!.z);
        segList[2]!.push(pts[i + 1]!.x - pts[i]!.x);
        segList[3]!.push(pts[i + 1]!.z - pts[i]!.z);
        segList[4]!.push(n);
        segList[5]!.push(i);
        const r = width / 2;
        for (let cx = Math.floor((Math.min(pts[i]!.x, pts[i + 1]!.x) - r) / CELL); cx <= Math.floor((Math.max(pts[i]!.x, pts[i + 1]!.x) + r) / CELL); cx++)
          for (let cz = Math.floor((Math.min(pts[i]!.z, pts[i + 1]!.z) - r) / CELL); cz <= Math.floor((Math.max(pts[i]!.z, pts[i + 1]!.z) + r) / CELL); cz++) {
            const key = this.key(cx, cz);
            const list = this.segGrid.get(key);
            if (list) list.push(k);
            else this.segGrid.set(key, [k]);
          }
      }
      // A snapped road end can double back in less than WAY_LOOP.
      // Split at the tightest turn so both legs contribute to the bed.
      const folds: number[] = [];
      let lowest = 0;
      for (let i = 1; i < pts.length - 1; i++) {
        const a = pts[Math.max(0, i - 3)]!, b = pts[i]!, c = pts[Math.min(pts.length - 1, i + 3)]!;
        const dot = (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z);
        if (dot < lowest) {
          if (lowest < 0) folds.pop();
          folds.push(i);
          lowest = dot;
        } else if (dot >= 0) lowest = 0;
      }
      this.wayFolds.push(folds);
      this.ways.push({ ...way, width, points: pts });
      this.wayState.push(state);
      this.wayAlong.push(along);
      this.wayThrough.push(through);
    }
    // Along a way the stage's road is that road: its surface, and at least its width (the stage widens in tight corners).
    // Where the stage turns from one road onto another, the stretch between takes the surface of the road it turns onto:
    // the road it leaves keeps its own on its width, as it runs on through (withWays).
    const own = (this.owner = new Int32Array(this.xs.length).fill(-1));
    this.wayAlong.forEach((along, n) => {
      for (const [a, b] of along) for (let i = Math.ceil(a / SAMPLE_STEP); i <= Math.floor(b / SAMPLE_STEP); i++) own[i] = n;
    });
    for (let i = own.length - 2; i >= 0; i--) {
      if (own[i]! >= 0 || own[i + 1]! < 0) continue;
      let j = i;
      while (j > 0 && own[j - 1]! < 0) j--;
      if (j > 0 && (i - j + 1) * SAMPLE_STEP <= WAY_TURN) own.fill(own[i + 1]!, j, i + 1);
      i = j;
    }
    own.forEach((n, i) => {
      if (n < 0) return;
      this.surfaces[i] = this.ways[n]!.surface;
      // A nominal way width must not overwrite the gravel or plough profile.
      if (def.winter || (def.gravelShoulder && this.surfaces[i] === 'gravel')) return;
      if (this.wayAlong[n]!.some(([a, b]) => i * SAMPLE_STEP >= a && i * SAMPLE_STEP <= b)) this.widths[i] = Math.max(this.widths[i]!, this.ways[n]!.width);
    });
    // A scan can pick up the channel below a bridge. Fit the driving
    // corridor to the nearer fixed beam, then taper back over 20 m.
    if (def.guardrails?.length) {
      if (!def.winter) this.railShoulders = [new Float32Array(xs.length), new Float32Array(xs.length)];
      const railWidth = new Float32Array(xs.length).fill(Infinity);
      const influence = new Float32Array(xs.length);
      for (const { points, deck, masonry, boardFence } of def.guardrails) for (let k = 1; k < points.length; k++) {
        if (masonry || boardFence) continue;
        const [x, z] = points[k - 1]!, [ex, ez] = points[k]!;
        const length = Math.hypot(ex - x, ez - z);
        const c = (ex - x) / length, sn = (ez - z) / length;
        for (let i = 0; i < xs.length; i++) {
          const dx = xs[i]! - x, dz = zs[i]! - z;
          const along = dx * c + dz * sn;
          const taper = Math.max(0, -along, along - length);
          if (taper > 20) continue;
          const d = Math.abs(dx * sn - dz * c);
          if (d <= 2.5 || d > 5) continue;
          // Away from bridges the verge supports the beam. Extend only
          // that shoulder, keeping the mapped driving width unchanged.
          if (!deck && this.railShoulders) {
            const j = Math.min(i + 1, xs.length - 1);
            const left = dz * (xs[j]! - xs[i]!) - dx * (zs[j]! - zs[i]!) > 0;
            const strip = this.railShoulders[left ? 1 : 0]!;
            strip[i] = Math.max(strip[i]!, d + 0.1 - this.widths[i]! / 2 - taper * 0.15);
            continue;
          }
          railWidth[i] = Math.min(railWidth[i]!, 2 * (d - 0.35) + taper * 0.1);
          if (deck) influence[i] = Math.max(influence[i]!, 1 - smooth(0, 20, taper));
        }
      }
      for (let i = 0; i < xs.length; i++) {
        const w = railWidth[i]!;
        if (Number.isFinite(w)) this.widths[i] = Math.min(w, this.widths[i]! + (w - this.widths[i]!) * influence[i]!);
      }
    }
    this.segs = { ax: Float64Array.from(segList[0]!), az: Float64Array.from(segList[1]!), ex: Float64Array.from(segList[2]!), ez: Float64Array.from(segList[3]!), way: Int32Array.from(segList[4]!), at: Int32Array.from(segList[5]!) };
    this.overReach = overReach;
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
    if (def.profile) {
      this.referenceYs = this.ys.slice();
      applyRoadProfile(this.ys, def.profile);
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
    for (const { open } of def.ruins ?? []) for (const [x, z, r] of open) this.addClearing(x, z, r);
    this.lakes = def.ground ? lakesOf(def.ground) : null;
    // A lake's water lies LAKE_BELOW_ROAD under the road where it runs beside it (the map's shore and the laser
    // heights' road need not agree to the metre).
    for (const lake of this.lakes ?? [])
      for (let i = 0; i < xs.length; i += 2) {
        const p = this.poseAt(i * SAMPLE_STEP);
        const off = this.widths[i]! / 2 + LAKE_ROAD_GAP;
        for (const side of [1, -1])
          if (lake.contains(p.x + Math.cos(p.heading) * off * side, p.z - Math.sin(p.heading) * off * side)) lake.y = Math.min(lake.y, this.ys[i]! - LAKE_BELOW_ROAD);
      }
    for (const { part, points } of def.ground ? streamsOf(def.ground) : []) {
      let course: Course = { points: [], box: null, bed: STREAM_BED };
      const end = () => {
        if (course.points.length > 1) this.courses.push(course);
        course = { points: [], box: null, bed: STREAM_BED };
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
      const c = lm.kind === 'bridge' || lm.kind === 'culvert' ? this.crossing(lm.from) : null;
      if (!c) return lm;
      const at = { ...lm, from: c.s, to: c.s };
      if (lm.kind === 'culvert') {
        c.course.bed = 0.6;
        return at;
      }
      crossings.set(at, c.course);
      const top = this.ys[Math.round(c.s)]! - BRIDGE_CLEAR;
      for (const q of c.course.points.slice(c.i)) q.y = Math.min(q.y, top);
      return at;
    });
    // A longer watercourse can have both kinds of crossing. Keep its bridge span clear.
    for (const course of crossings.values()) course.bed = STREAM_BED;
    this.area = [new Int16Array(xs.length).fill(-1), new Int16Array(xs.length).fill(-1)];
    this.landmarks.forEach((lm, k) => {
      if (lm.side === 0) return;
      const a = this.area[lm.side > 0 ? 0 : 1];
      // A lake keeps its stretch where a later area overlaps it, so its shore ramp ends before the next area starts. One
      // beyond the corridor takes none.
      if (!lm.shore) for (let i = Math.max(0, Math.round(lm.from)); i <= Math.min(xs.length - 1, Math.round(lm.to)); i++) if (a[i]! < 0 || this.landmarks[a[i]!]!.kind !== 'lake') a[i] = k;
      if (lm.kind === 'lake' && !this.lakes) {
        let y = Infinity;
        // The laser heights are flat over water, so the most common height (to 0.1 m) out in the lake's band is its
        // surface, often metres below the road. The water lies just above it, so it doesn't float over the real shore.
        const seen = new Map<number, number>();
        let n = 0;
        for (let i = Math.max(0, Math.round(lm.from)); i <= Math.min(xs.length - 1, Math.round(lm.to)); i++) {
          y = Math.min(y, this.ys[i]!);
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
    this.barriers = leaving.flatMap(({ way, line: p }) => {
      // As close to the stage as possible without standing on it, along the road that leaves it.
      const sp = this.ways[way]!;
      const at = this.project(p[0]!.x, p[0]!.z);
      const [junction, clear] = [at.s, at.width / 2 + 2];
      // Where the stage turns at the junction and the road leads straight on (toward its point JUNCTION_AHEAD_AT m out:
      // it can bend away farther on), it is closed square across with a row of bales in front of the barrier, so it reads
      // as no way through from afar; the whole row off the stage's road.
      const before = this.poseAt(junction - JUNCTION_LOOK).heading, after = this.poseAt(junction + JUNCTION_LOOK).heading;
      const angle = (h: number) => Math.abs(Math.atan2(Math.sin(h - before), Math.cos(h - before)));
      const lead = p.find((q) => Math.hypot(q.x - p[0]!.x, q.z - p[0]!.z) >= JUNCTION_AHEAD_AT) ?? p[p.length - 1]!;
      const straight = angle(after) > JUNCTION_TURN && angle(Math.atan2(lead.x - p[0]!.x, lead.z - p[0]!.z)) < JUNCTION_AHEAD;
      const off = (x: number, z: number) => {
        const h = this.project(x, z);
        return h.d >= h.width / 2 + 0.5;
      };
      // Square to the stage, as tape is strung: along its edge, following a bend the stage turns in at the junction;
      // across its line only past the stage's end, where a road carries on from it. Long enough to close the crossing
      // road at its angle. Straight on, square across the road.
      const shape = (x: number, z: number, dx: number, dz: number) => {
        const yaw = Math.atan2(dx, dz);
        if (straight) return { across: yaw, halfWidth: sp.width / 2 + 0.6 };
        const on = this.project(x, z);
        const heading = this.poseAt(on.s).heading;
        const past = on.s < 1 || on.s > this.length - 1;
        const square = (past ? [0, 1, 2, 3] : [1, 3]).map((k) => heading + (k * Math.PI) / 2);
        const across = square.reduce((b, h) => (Math.cos(yaw - h) > Math.cos(yaw - b) ? h : b));
        return { across, halfWidth: (sp.width / 2 + 0.6) / Math.max(0.5, Math.abs(Math.cos(yaw - across))) };
      };
      // Both its ends off the stage's road, where the stage bends away beside it too.
      const clearAt = (x: number, z: number, dx: number, dz: number) => {
        if (this.project(x, z).d < clear) return false;
        const { across, halfWidth } = shape(x, z, dx, dz);
        const [ex, ez] = [Math.cos(across) * halfWidth, -Math.sin(across) * halfWidth];
        return off(x + ex, z + ez) && off(x - ex, z - ez);
      };
      let i = 0, a = p[0]!, len = 0, dx = 0, dz = 0, t = 0;
      for (; i + 1 < p.length; i++) {
        a = p[i]!;
        len = Math.hypot(p[i + 1]!.x - a.x, p[i + 1]!.z - a.z);
        [dx, dz, t] = [(p[i + 1]!.x - a.x) / len, (p[i + 1]!.z - a.z) / len, 0];
        while (t < len && !clearAt(a.x + dx * t, a.z + dz * t, dx, dz)) t += 0.5;
        if (t < len || i + 2 === p.length) break;
      }
      // A road that never gets clear of the stage's road (a stub beside it) is not closed.
      if (t >= len) return [];
      let x = a.x + dx * t;
      let z = a.z + dz * t;
      const yaw = Math.atan2(dx, dz);
      const { across, halfWidth } = shape(x, z, dx, dz);
      if (straight) {
        const [fx, fz] = [Math.sin(across), Math.cos(across)];
        const n = Math.ceil((2 * halfWidth) / BALE_SPACING);
        for (let k = 0; k < n; k++) {
          const off = (k - (n - 1) / 2) * BALE_SPACING;
          const [bx, bz] = [x + fx * BALE_RADIUS + fz * off, z + fz * BALE_RADIUS - fx * off];
          this.props.push({ kind: 'bale', x: bx, z: bz, y: this.heightAt(bx, bz), yaw: across });
        }
        [x, z] = [x + fx * (2 * BALE_RADIUS + 0.5), z + fz * (2 * BALE_RADIUS + 0.5)];
      }
      // Arrows where the stage turns, on a barrier whose face the driver sees and the road on leads along, not away from.
      const turn = Math.atan2(Math.sin(after - before), Math.cos(after - before)) > 0 ? 1 : -1;
      const shows = angle(after) > JUNCTION_TURN && Math.cos(across - before) > 0 && Math.sin(after - across) * turn > ARROW_ALONG;
      return [{ x, z, y: this.heightAt(x, z), yaw: across, halfWidth, s: junction, heading: yaw, way, arrow: shows ? turn : 0 }];
    });
    for (let s = 0; s < this.length; s += 25) {
      const p = this.poseAt(s);
      const hw = this.project(p.x, p.z).width / 2 + 1.2;
      for (const k of [-1, 1]) {
        if (this.landingWidth(s, k)) continue;
        // Left of the direction of travel: heading 0 = +Z, left = +X.
        const x = p.x + Math.cos(p.heading) * hw * k;
        const z = p.z - Math.sin(p.heading) * hw * k;
        if (this.roadAt(x, z).d < 4) continue; // not in the middle of a crossing road
        if (this.railways.some((r) => Math.abs(s - r.s) < RAIL_SPAN + 2)) continue; // not down in a railway cutting
        if (this.streams.some((r) => Math.abs(s - r.s) < BRIDGE_SPAN + 2)) continue;
        this.poles.push({ x, z, y: this.heightAt(x, z), s });
      }
    }
    // Worked out again when next needed, with all of the ground known (the lakes are set partway through).
    this.wayYs.length = 0;
    this.signs = def.loop ? [] : [...placeSigns(this, START_S, START_BOARDS, false), ...placeSigns(this, this.finish, FINISH_BOARDS, true)];
    this.built = true;
  }

  /**
   * Average road height around (x, z): every fourth metre of road within about 35 m beyond the nearest,
   * weighted so the nearest count most. `d` is the distance to the nearest point and `nearY` the road's height there.
   */
  private nearbyRoadY(x: number, z: number, d: number, nearY: number): number {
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
    return weight > 0 ? sum / weight : nearY;
  }

  /**
   * Forest in the corridor along the roads, from TREE_EDGE m off the road edge: one jittered candidate per cell.
   * Surveyed forest can resolve groups of thinner stems near the road.
   */
  private placeTrees() {
    // Try finer cells close to the car. Thin the extra candidates back out at
    // distance, where the original crown footprint is a better approximation.
    const surveyed = !!this.def.forest;
    const spacing = surveyed ? STAND_SPACING : TREE_SPACING;
    const base = (spacing / TREE_SPACING) ** 2;
    const cells = new Set<number>();
    const W = 1 << 15;
    for (let k = 0; k < this.xs.length; k++) {
      const p = this.poseAt(k);
      const [lx, lz] = [Math.cos(p.heading), -Math.sin(p.heading)];
      for (let off = -STAGE_CORRIDOR; off <= STAGE_CORRIDOR; off += spacing / 2) {
        cells.add((Math.floor((p.x + lx * off) / spacing) + W / 2) * W + Math.floor((p.z + lz * off) / spacing) + W / 2);
      }
    }
    const treeEdge = this.packedSnow ? BANK_WALL_AT + BANK_WALL_THICKNESS : TREE_EDGE;
    for (const cell of cells) {
      const r = rng(mix(cell));
      const x = (Math.floor(cell / W) - W / 2 + 0.15 + r() * 0.7) * spacing;
      const z = ((cell % W) - W / 2 + 0.15 + r() * 0.7) * spacing;
      const centre = this.project(x, z, STAGE_CORRIDOR);
      const roadEdge = centre.d - centre.width / 2;
      const centreDistance = centre.d; // withWays changes the hit in place.
      const draw = r();
      // Beyond the dense strip even full cover cannot accept this candidate.
      if (centreDistance >= 24 && draw > base) continue;
      const { d, width, s, side } = this.withWays(centre, x, z);
      if (d < width / 2 + treeEdge || d > STAGE_CORRIDOR - 2 || !this.wooded(s, side, roadEdge, 0, centreDistance) || this.clearAt(x, z) > 0) continue;
      // Forest rows are measured from the stage, even where a side road
      // lies closer to the tree (the road by the lake, for example).
      const stand = forestStand(this, x, z, s);
      const cover = stand?.cover ?? this.forestAt(x, z, s, centreDistance);
      const near = surveyed ? smooth(24, 11, centreDistance) : 0;
      // Preserve the original expected number per hectare at distance.
      // Let dense stands fill the finer grid, leaving sparse forest open.
      const density = near * smooth(0.08, 0.72, cover);
      const patch = density ? Math.sin(x * 0.53 + z * 0.23) * Math.cos(z * 0.45) : 0;
      // Group stems without filling every gap. Limit extra stems even
      // under closed canopy, where overlapping crowns cost the most.
      let chance = cover * (base + density * (0.18 + 0.25 * patch));
      if (stand && near) {
        // Short crowns need more stems for the same cover. Keep the same
        // candidate grid and never fill a cell with zero measured cover.
        chance *= 1 + near * (stand.young * (0.75 + 0.35 * patch) - 0.28 * stand.maturePine);
      }
      if (draw > chance) continue;
      const thick = 0.7 + r() * 0.9;
      // Where the laser data gives the height of the tallest trees, most trees are a little lower; young
      // forest is slim too, but old forest grows taller, not wider.
      const h = stand?.height ?? this.treeHeightAt(x, z, s);
      const tall = h === null ? thick : Math.max(0.4, (h / TREE_TOP) * (0.7 + r() * 0.35));
      const scale = Math.min(thick, tall) * (1 - 0.17 * density) * (1 - 0.32 * (stand?.young ?? 0));
      if (this.inStream(x, z) || this.waterAt(x, z) !== null) continue;
      // The sampled P95 already captures most of the variation between stands.
      const variation = standHeight(x, z);
      const factor = variation + (stand?.local ?? 0) * (1 - variation);
      this.trunks.push({ x, z, y: this.heightAt(x, z), r: 0.33 * scale, scale, tall: tall * factor });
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

  /** Whether (x, z) lies in one of the map's houses, or within `margin` m of its walls. */
  inHouse(x: number, z: number, margin: number): boolean {
    return !!this.def.houses?.some((h) => {
      const [dx, dz, c, s] = [x - h.x, z - h.z, Math.cos(h.yaw), Math.sin(h.yaw)];
      return Math.abs(dx * c - dz * s) < h.hl + margin && Math.abs(dx * s + dz * c) < h.hd + margin;
    });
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
  wooded(s: number, side: number, edge: number, d = 0, sampleDistance = 10): boolean {
    const area = this.areaAt(s, side);
    if (area && area.lm.kind !== 'lake' && d <= (area.lm.depth ?? Infinity)) {
      // Require measured cover before allowing a wooded bog or field margin.
      const margin = area.lm.kind === 'field' && edge < FENCE_OFFSET - 0.75;
      if ((!margin && area.lm.kind !== 'bog') || !this.def.forest) return false;
      if (margin) {
        // Only between the road and the fence, never in the field itself.
        const p = this.beside(s, side * sampleDistance);
        const stand = forestStand(this, p.x, p.z, s);
        if (!stand || stand.cover < 0.2 || stand.height < 3) return false;
      } else {
        const i = Math.max(0, Math.min(this.xs.length - 2, Math.round(s)));
        const x = this.xs[i]! + side * (this.zs[i + 1]! - this.zs[i]!);
        const z = this.zs[i]! - side * (this.xs[i + 1]! - this.xs[i]!);
        if (this.forestAt(x, z, s, edge + this.widths[i]! / 2) < 0.2) return false;
      }
    }
    for (const lm of this.landmarks) {
      const ds = Math.abs(s - lm.from);
      if (lm.kind === 'power' && ds < 16) return false; // the power line corridor
      if (lm.kind === 'bridge' && ds < 10) return false;
      if (lm.kind === 'railway' && ds < 14) return false; // the cutting and the track's corridor
      if (lm.kind === 'crest' && ds < 50 && edge < 18) return false; // room for the spectators (crowdSpots.ts)
    }
    return true;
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
    const polePair = (x: number, z: number, yaw: number) => {
      this.props.push({ kind: 'pylon', x, z, y: this.sceneryHeightAt(x, z), yaw });
      for (const off of [-POLE_OFFSET, POLE_OFFSET]) hidden(x + Math.sin(yaw) * off, z + Math.cos(yaw) * off, 0.18);
    };
    for (const line of this.def.distributionLines ?? []) {
      if (line.length < 2) continue;
      this.distributionLines.push(line.map(([x, z], i) => {
        const [ax, az] = line[Math.max(0, i - 1)]!, [bx, bz] = line[Math.min(line.length - 1, i + 1)]!;
        hidden(x, z, 0.13);
        return { kind: 'pylon', x, z, y: this.sceneryHeightAt(x, z), yaw: Math.atan2(az - bz, bx - ax) };
      }));
    }
    for (const { points, deck, masonry, boardFence } of this.def.guardrails ?? []) for (let k = 1; k < points.length; k++) {
      const [x, z] = points[k - 1]!, [ex, ez] = points[k]!;
      if (boardFence) {
        const length = Math.hypot(ex - x, ez - z);
        const count = Math.max(1, Math.round(length / 2.5));
        const yaw = Math.atan2(ex - x, ez - z);
        for (let i = 0; i < count; i++) {
          const t = (i + 0.5) / count, px = x + (ex - x) * t, pz = z + (ez - z) * t;
          this.props.push({ kind: 'fence', x: px, z: pz, y: this.heightAt(px, pz), yaw,
            boardSpan: length / count, trunk: hidden(px, pz, 0.12, yaw) });
        }
        continue;
      }
      if (masonry) {
        const length = Math.hypot(ex - x, ez - z);
        const yaw = Math.atan2(ex - x, ez - z);
        const start = this.heightAt(x, z), end = this.heightAt(ex, ez);
        this.props.push({ kind: 'retainingWall', x: (x + ex) / 2, z: (z + ez) / 2, y: (start + end) / 2,
          yaw, wall: { length, rise: end - start, dry: masonry === 'dry' } });
        const steps = Math.ceil(length / 0.4);
        for (let i = k === 1 ? 0 : 1; i <= steps; i++) {
          hidden(x + (ex - x) * i / steps, z + (ez - z) * i / steps, 0.28, yaw);
        }
        continue;
      }
      const raised = !!deck && k > deck[0] && k <= deck[1];
      // Two beam pieces per post spacing keep spark hits close to a prop.
      const count = 2 * Math.max(1, Math.round(Math.hypot(ex - x, ez - z) / 3));
      const dx = (ex - x) / count, dz = (ez - z) / count;
      const yaw = Math.atan2(dx, dz), length = Math.hypot(dx, dz);
      let y = this.heightAt(x, z);
      if (k === 1) hidden(x, z, 0.12, yaw);
      for (let i = 1; i <= count; i++) {
        const bx = x + i * dx, bz = z + i * dz;
        const by = this.heightAt(bx, bz);
        this.props.push({
          kind: 'rail', x: bx - dx / 2, z: bz - dz / 2, y: (y + by) / 2, yaw,
          beam: {
            length, rise: by - y, post: i % 2 === 1, last: i === count && k === points.length - 1,
            raised, deckEnd: k === deck?.[1] && i === count,
          },
        });
        hidden(bx - dx / 2, bz - dz / 2, 0.12, yaw);
        hidden(bx, bz, 0.12, yaw);
        y = by;
      }
    }
    for (const { stacks, side } of this.def.landings ?? []) {
      for (const [start, length, height, diameter] of stacks) {
        const s = start + length / 2;
        const { x, z, heading: yaw } = this.poseAt(s);
        const c = Math.cos(yaw), sn = Math.sin(yaw);
        const off = side * (this.project(x, z).width / 2 + 2.5 + LOG_LENGTH / 2);
        const stack = { x: x + c * off, z: z - sn * off, yaw, s, length, height, diameter };
        this.timberStacks.push(stack);
        // Solid perimeter, like the mapped buildings. Logs lie across the road direction.
        const halfX = (LOG_LENGTH - 1) / 2, halfZ = (length - 1) / 2;
        for (let i = -halfX; i <= halfX; i++) for (let j = -halfZ; j <= halfZ; j++) {
          if (Math.abs(i) === halfX || Math.abs(j) === halfZ) hidden(stack.x + i * c + j * sn, stack.z - i * sn + j * c, 0.5);
        }
      }
    }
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
          if (!free(p.x, p.z, 5) || this.inStream(p.x, p.z) || this.inHouse(p.x, p.z, 1.5)) continue;
          this.props.push({ kind: 'fence', x: p.x, z: p.z, y: this.heightAt(p.x, p.z), yaw: p.heading, trunk: hidden(p.x, p.z, 0.12, p.heading) });
        }
        for (let s = lm.from + 15; s < lm.to - 15; s += 30) {
          if (r() < 0.45 || isMeadow(lm)) continue;
          const n = 1 + Math.floor(r() * 3);
          const off = lm.side * (hw(s) + 11 + r() * 22);
          for (let k = 0; k < n; k++) {
            const p = this.beside(s + k * 1.7, off + (r() - 0.5) * 1.5);
            if (!free(p.x, p.z, 9) || this.inHouse(p.x, p.z, 1)) continue;
            // No collision post: Barriers pushes the bales around.
            this.props.push({ kind: 'bale', x: p.x, z: p.z, y: this.heightAt(p.x, p.z), yaw: r() * Math.PI });
          }
        }
      } else if (lm.kind === 'power') {
        for (const side of [-1, 1]) {
          const p = this.beside(lm.from, side * (hw(lm.from) + 17));
          if (!free(p.x, p.z, 10)) continue;
          polePair(p.x, p.z, p.heading);
        }
      } else if (lm.kind === 'bridge' || lm.kind === 'railway') {
        // A mapped pair already includes both the approaches and deck.
        const centre = this.poseAt(lm.from);
        if (lm.kind === 'bridge' && this.def.guardrails?.some(({ points, deck }) =>
          deck && points.slice(deck[0], deck[1] + 1).some(([x, z]) => Math.hypot(x - centre.x, z - centre.z) < BRIDGE_SPAN))) continue;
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
      this.props.push({ kind: h.kind, x: h.x, z: h.z, y, yaw: h.yaw, hl: h.hl, hd: h.hd, id: h.id });
      if (Math.min(...corners.map((p) => this.project(p.x, p.z).d)) > CORRIDOR_WALL + 1) continue;
      for (let k = 0; k < 4; k++) {
        const a = corners[k]!;
        const b = corners[(k + 1) % 4]!;
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
        for (let i = 0; i < n; i++) hidden(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, 0.6);
      }
    }
    for (const { yaw, pillars, kiln } of this.def.ruins ?? []) {
      const stand = (kind: 'pillar' | 'kiln', x: number, z: number, half: number, h: number) => {
        this.props.push({ kind, x, z, y: this.sceneryHeightAt(x, z), yaw, hl: half, hd: half, h });
        if (this.project(x, z).d - half < CORRIDOR_WALL + 1) hidden(x, z, half * 1.1);
      };
      for (const [x, z, width, courses] of pillars) stand('pillar', x, z, width / 2, courses * COURSE);
      stand('kiln', ...kiln);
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
   * The road samples and map road segments that can matter somewhere in the square (x, z) lies in, in the order the rings
   * of cells round it give them. A stage and a car ask about the same few metres over and over, and going through the
   * cells each time was most of the physics' time.
   */
  private squareAt(x: number, z: number): Square {
    const qx = Math.floor(x / SQUARE);
    const qz = Math.floor(z / SQUARE);
    const key = this.key(qx, qz);
    const known = this.squares.get(key);
    if (known) return known;
    const mx = (qx + 0.5) * SQUARE;
    const mz = (qz + 0.5) * SQUARE;
    const cx = Math.floor(mx / CELL);
    const cz = Math.floor(mz / CELL);

    let near: number[] = [];
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) near.push(...(this.grid.get(this.key(i, j)) ?? []));
    const off = near.map((k) => Math.hypot(this.xs[k]! - mx, this.zs[k]! - mz));
    const most = off.reduce((a, d) => Math.min(a, d), Infinity) + 2 * SQUARE_REACH;
    // Farther from the road the nearest sample may lie outside these cells.
    const samples = most <= CELL ? Int32Array.from(near.filter((_, n) => off[n]! <= most)) : null;

    const { ax, az, ex, ez, way } = this.segs;
    near = [];
    for (let r = 0; r <= 1; r++)
      for (let i = cx - r; i <= cx + r; i++)
        for (let j = cz - r; j <= cz + r; j += i === cx - r || i === cx + r ? 1 : 2 * r || 1) near.push(...(this.segGrid.get(this.key(i, j)) ?? []));
    near = [...new Set(near)];
    const edges = near.map((k) => {
      const t = Math.min(1, Math.max(0, ((mx - ax[k]!) * ex[k]! + (mz - az[k]!) * ez[k]!) / (ex[k]! * ex[k]! + ez[k]! * ez[k]! || 1)));
      return Math.hypot(ax[k]! + ex[k]! * t - mx, az[k]! + ez[k]! * t - mz) - this.ways[way[k]!]!.width / 2;
    });
    const reach = Math.max(WAY_BED_EDGE + SQUARE_REACH, edges.reduce((a, d) => Math.min(a, d), Infinity) + 2 * SQUARE_REACH);
    const square = { samples, segs: Int32Array.from(near.filter((_, n) => edges[n]! <= reach)) };
    this.squares.set(key, square);
    return square;
  }

  /**
   * Nearest point on the centre line, as a new object for every call: a shared one was kept and written over.
   * With maxD, points further away than that give d = Infinity (the other fields don't apply then), without
   * searching the whole stage; that makes building the terrain many times faster.
   */
  project(x: number, z: number, maxD = Infinity): StageHit {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = -1;
    let bestD2 = Infinity;
    // Not while the stage is being built: it asks once about each place, so a square costs more than it saves.
    const samples = this.built ? this.squareAt(x, z).samples : null;
    if (samples)
      for (let n = 0; n < samples.length; n++) {
        const k = samples[n]!;
        const dx = this.xs[k]! - x;
        const dz = this.zs[k]! - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = k;
        }
      }
    // Else search in growing rings until the hit is guaranteed to be the nearest.
    for (let r = 1; !samples && r < 64; r++) {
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
      if (r * CELL >= maxD) return { s: 0, d: Infinity, roadY: 0, width: 0, surface: 'gravel', side: 1, way: -1, wayAt: 0 };
    }
    if (best < 0) best = 0;

    // Refine against the segments on both sides of the nearest sample.
    let near = Math.sqrt(bestD2);
    let seg = best;
    let u = 0;
    for (const a of [best - 1, best]) {
      const b = a + 1;
      if (a < 0 || b >= this.xs.length) continue;
      const ex = this.xs[b]! - this.xs[a]!;
      const ez = this.zs[b]! - this.zs[a]!;
      const t = Math.min(1, Math.max(0, ((x - this.xs[a]!) * ex + (z - this.zs[a]!) * ez) / (ex * ex + ez * ez)));
      const d = Math.hypot(this.xs[a]! + ex * t - x, this.zs[a]! + ez * t - z);
      if (d <= near) {
        near = d;
        seg = a;
        u = t;
      }
    }
    const b = Math.min(seg + 1, this.xs.length - 1);
    const ex = this.xs[b]! - this.xs[seg]!;
    const ez = this.zs[b]! - this.zs[seg]!;
    return {
      s: (seg + u) * SAMPLE_STEP,
      d: near,
      roadY: this.ys[seg]! + (this.ys[b]! - this.ys[seg]!) * u,
      width: this.widths[seg]! + (this.widths[b]! - this.widths[seg]!) * u,
      surface: this.surfaces[seg]!,
      side: (x - this.xs[seg]!) * ez - (z - this.zs[seg]!) * ex >= 0 ? 1 : -1,
      way: -1,
      wayAt: 0,
    };
  }

  /** The way whose road the stage runs on, or turns onto, at s m along it, and so takes its surface from; -1 on its own road. */
  wayOwning(s: number): number {
    return this.owner[Math.min(this.owner.length - 1, Math.max(0, Math.round(s / SAMPLE_STEP)))]!;
  }

  /**
   * Like project, but the nearest road of the stage and the crossing roads. For a crossing road
   * d, width and surface apply; s and roadY are still the stage's.
   */
  roadAt(x: number, z: number, maxD = Infinity): StageHit {
    return this.withWays(this.project(x, z, maxD), x, z);
  }

  /**
   * Turns the hit `h` from `project` (writes to it) into a way's if one is closer than the stage. Within the width of a
   * paved road that runs on through the junction the tarmac wins, however near the other road's middle: a gravel road
   * ends at a paved one's edge, not across it. `skip` leaves one way out.
   */
  withWays(h: StageHit, x: number, z: number, withPaved = true, skip = -1): StageHit {
    // Keep project() and the driving line centred on the original road. For roadAt,
    // half the returned width is the distance to the edge on the queried side.
    const extra = this.landingWidth(h.s, h.side);
    h.width += 2 * extra;
    // A nearby spur must not put its snowbank across a ploughed landing.
    if (extra && h.d <= h.width / 2) return h;
    let nearest = h.d - extra;
    let paved = h.surface === 'asphalt' && h.d <= h.width / 2;
    const { ax, az, ex, ez, way, at } = this.segs;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    // Ring by ring of cells: a segment r rings out lies at least (r - 1) cells away. An index loop, since this runs
    // some 75 times per physics step.
    for (let r = 0; (r - 1) * CELL <= Math.min(STAGE_CORRIDOR + 20, paved ? h.d : Math.max(h.d, this.overReach)); r++) {
      for (let i = cx - r; i <= cx + r; i++) {
        for (let j = cz - r; j <= cz + r; j += i === cx - r || i === cx + r ? 1 : 2 * r) {
          const list = this.segGrid.get(this.key(i, j));
          if (!list) continue;
          for (let n = 0; n < list.length; n++) {
            const k = list[n]!;
            const w = way[k]!;
            const sp = this.ways[w]!;
            if (w === skip || (!withPaved && sp.surface === 'asphalt')) continue;
            const t = Math.min(1, Math.max(0, ((x - ax[k]!) * ex[k]! + (z - az[k]!) * ez[k]!) / (ex[k]! * ex[k]! + ez[k]! * ez[k]! || 1)));
            const d = Math.hypot(ax[k]! + ex[k]! * t - x, az[k]! + ez[k]! * t - z);
            const onPaved = this.wayThrough[w]! && sp.surface === 'asphalt' && d <= sp.width / 2;
            if (onPaved ? !paved || d < nearest : !paved && d < nearest) {
              nearest = d;
              h.d = d;
              h.width = sp.width;
              h.surface = sp.surface;
              h.way = w;
              h.wayAt = at[k]! + t;
              paved = onPaved;
            }
          }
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
  fineAcross(i: number, o: number, shift = this.fineShift?.[i] ?? 0): number {
    if (!this.fineGround) return NaN;
    const a = Math.max(0, i - 1);
    const b = Math.min(this.xs.length - 1, i + 1);
    const ex = this.xs[b]! - this.xs[a]!;
    const ez = this.zs[b]! - this.zs[a]!;
    const l = Math.hypot(ex, ez) || 1;
    return this.fineGround.at(this.xs[i]! + (ez / l) * (o + shift), this.zs[i]! - (ex / l) * (o + shift), i * SAMPLE_STEP);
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
    const stageHw = stage.width / 2 + this.landingWidth(stageS, stageSide);
    const nearY = stage.roadY;
    // How far outside the nearest road's edge, and not how far from its middle and how wide it is: those two jump where
    // the nearest road changes, and the ground would step with them.
    const roads = this.roadsAt(x, z, stageD - stageHw);
    let shoulder = stage.surface === 'gravel' ? this.def.gravelShoulder ?? 0 : 0;
    if (shoulder && this.railShoulders) {
      const strip = this.railShoulders[stageSide > 0 ? 1 : 0]!;
      const u = Math.max(0, Math.min(strip.length - 1, stageS / SAMPLE_STEP));
      const i = Math.min(Math.floor(u), strip.length - 2);
      shoulder = Math.max(shoulder, strip[i]! + (strip[i + 1]! - strip[i]!) * (u - i));
    }
    const out = Math.min(stageD - stageHw - shoulder, roads.out);
    // Beyond the stage's road edge the terrain follows an average of the surrounding road, not just the nearest
    // point: otherwise there is a ridge on the inside of tight corners and hairpins, where the nearest
    // point jumps to another part of the road. The distance is measured to the stage even next to a crossing
    // road, which then follows the same average. The road and the road edge have the road's own height.
    const blend = smooth(stageHw + 2, stageHw + 12, stageD);
    const roadY = blend > 0 ? nearY + (this.nearbyRoadY(x, z, stageD, nearY) - nearY) * blend : nearY;
    // Winter roads have ploughed snowbanks where other roads have a ditch.
    const edge = this.def.winter ? snowbankHeight(out) : -0.35 * smooth(shoulder ? 0 : 0.3, 1.5, out) * (1 - smooth(2.5, 4.5, out));
    const bank = smooth(2.5, 8, out) * 0.12 * (out - 2.5);
    // The real ground where there is some, eased in from the stage's road edge (the road and the ways keep their own
    // height there, and the map is fitted to the road to within a few metres); else a made-up bank and hills.
    const real = this.realGround(x, z, stageD, stageS);
    const hills = real === null ? smooth(4, 30, out) * terrainHills(x, z) : 0;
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
      // Ease across a wider strip on scanned gravel roads. The narrower road
      // can bring the join between terrain resolutions onto a steep bank.
      const transition = shoulder ? smooth(5.15, 9.15, stageD - stageHw) : smooth(5.5, 8.5, stageD - stageHw);
      let ground = Number.isNaN(y) ? real! : lifted + (real! - lifted) * transition;
      // On the stage's road the tilted plane; a crossing road leaves it for the real ground, which its sides then meet,
      // over FINE_EDGE m from the stage's edge and either side of where the crossing road is the nearer.
      // How far left of the middle; past the stage's ends that is less than stageD, whose side flips there.
      const left = ((x - this.xs[k0]!) * ez - (z - this.zs[k0]!) * ex) / (Math.hypot(ex, ez) || 1);
      const plane = nearY + at(this.fineTilt!) * left;
      const crossing = smooth(0, FINE_EDGE, stageD - stageHw) * smooth(-FINE_EDGE, FINE_EDGE, stageD - stageHw - roads.out);
      const snow = this.def.winter ? edge : 0;
      const road = plane + (roadY + (real! - roadY) * smooth(stageHw + 1.5, stageHw + FINE_SPUR_TO, stageD) - plane) * crossing;
      if (this.def.winter) {
        const cut = road + FINE_SNOW_RISE * Math.max(0, out - FINE_SNOW_FROM);
        // Round the crest where a steep cut meets the surveyed hillside.
        // Leave the road and the ploughed bank itself untouched.
        const overlap = Math.max(0, 1 - Math.abs(ground - cut));
        ground = Math.min(ground, cut) - 0.25 * overlap * overlap * smooth(FINE_SNOW_TO, FINE_SNOW_TO + 1, out);
      }
      const ease = this.def.winter ? smooth(FINE_SNOW_FROM, FINE_SNOW_TO, out) : smooth(0, FINE_EDGE, out);
      h += (road + (ground - road) * ease + snow - h) * fineW;
    }
    if (area) {
      // Fields, farmyards and bogs are flatter than the forest (clear-cuts keep their hills); the lake bed lies below the water surface out to
      // the horizon, with a long shore so there is no steep edge.
      if (area.lm.kind === 'lake') {
        if (!this.lakes) h -= Math.max(h - (this.lakeLevel.get(area.lm)! - LAKE_BED), 0) * this.lakeT(area.lm, x, z) * smooth(stageHw + 3, stageHw + 16, stageD);
      }
      else if (area.lm.kind !== 'clearcut') h -= hills * 0.75 * area.t * smooth(stageHw + 3, stageHw + 12, stageD);
    }
    // A map road off the stage is level across and smooth along, as built, not the scan's ground under it: eased into the
    // ground beside it over WAY_BED_EDGE m, and from the stage's road edge, which keeps its own height, over as much.
    if (stageD > stageHw && !this.profiling) {
      const bed = this.wayBed(roads.near);
      if (bed.weight > 0) h += (bed.y - h) * bed.weight * smooth(stageHw, stageHw + WAY_BED_EDGE, stageD);
    }
    // A map lake's bed inside its shoreline, the verges of the road and its crossing roads left as they are.
    const lake = out > 2 ? this.lakeAt(x, z) : null;
    if (lake) h -= lakeDig(h, lake, smooth(2, 6, out) * smooth(0, LAKE_SHELF, lake.inside(x, z, LAKE_SHELF)), LAKE_LAND);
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
      h = Math.min(h, deck ? channelY(y, off) : Math.max(channelY(y, off, c.bed), nearY - (stageD - stageHw - 0.5) / 1.5));
    }
    const cut = this.railways.length && stageD > stageHw + DECK_EDGE ? this.railCut(x, z) : null;
    // Beside the bridge's deck the ground falls straight to the cutting; elsewhere the road's embankment slopes 1:1.5 down to it.
    if (cut) h = Math.min(h, Math.abs(cut.along) < RAIL_SPAN ? cut.y : Math.max(cut.y, nearY - (stageD - stageHw - 0.5) / 1.5));
    return h;
  }

  /**
   * A way's road height at each of its points: the ground under its middle (the coarse scenery's beyond the corridor),
   * averaged over WAY_BED_SMOOTH m either way along it, as a built road is level across and smooth along.
   */
  wayProfile(w: number): Float32Array {
    let ys = this.wayYs[w];
    if (!ys) {
      const P = this.ways[w]!.points;
      this.profiling = true;
      const raw = Float32Array.from(P, (p) => this.sceneryHeightAt(p.x, p.z));
      this.profiling = false;
      ys = this.wayYs[w] = mean(raw, Math.round(WAY_BED_SMOOTH / WAY_STEP));
    }
    return ys;
  }

  /**
   * How far (m) outside the nearest map road's edge (x, z) lies, negative on it, and the roads whose bed reaches there:
   * how far from its middle and where along it. Looks only a little farther than `stageOut`, how far outside the
   * stage's own road it lies: past that the road doesn't matter.
   */
  private roadsAt(x: number, z: number, stageOut: number): { out: number; near: NearWay[] } {
    const near: NearWay[] = [];
    // The cell round (x, z) and those next to it, by the square.
    let out = this.built ? this.roadsIn(this.squareAt(x, z).segs, x, z, Infinity, near) : Infinity;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    // Then ring by ring of cells, as withWays. A segment lies in every cell its road's width covers, so one r rings out has
    // its edge at least (r - 1) cells away.
    for (let r = this.built ? 2 : 0; (r - 1) * CELL <= Math.min(STAGE_CORRIDOR + 20, Math.max(WAY_BED_EDGE, Math.min(stageOut + FINE_EDGE, out))); r++) {
      for (let i = cx - r; i <= cx + r; i++) {
        for (let j = cz - r; j <= cz + r; j += i === cx - r || i === cx + r ? 1 : 2 * r) {
          const list = this.segGrid.get(this.key(i, j));
          if (list) out = this.roadsIn(list, x, z, out, near);
        }
      }
    }
    return { out, near };
  }

  /** Adds the roads among map road segments `list` whose bed reaches (x, z) to `near`, and gives the least of `out` and how far outside their edges it lies. */
  private roadsIn(list: ArrayLike<number>, x: number, z: number, out: number, near: NearWay[]): number {
    const { ax, az, ex, ez, way, at } = this.segs;
    for (let n = 0; n < list.length; n++) {
      const k = list[n]!;
      const w = way[k]!;
      const t = Math.min(1, Math.max(0, ((x - ax[k]!) * ex[k]! + (z - az[k]!) * ez[k]!) / (ex[k]! * ex[k]! + ez[k]! * ez[k]! || 1)));
      const d = Math.hypot(ax[k]! + ex[k]! * t - x, az[k]! + ez[k]! * t - z);
      const edge = d - this.ways[w]!.width / 2;
      out = Math.min(out, edge);
      if (edge >= WAY_BED_EDGE) continue;
      // A road that loops back on itself counts once per stretch.
      let leg = 0;
      const folds = this.wayFolds[w]!;
      while (leg < folds.length && at[k]! >= folds[leg]!) leg++;
      const same = near.find((o) => o.way === w && o.leg === leg && Math.abs(o.at - at[k]! - t) * WAY_STEP < WAY_LOOP);
      if (!same) near.push({ way: w, leg, d, at: at[k]! + t });
      else if (d < same.d) [same.d, same.at] = [d, at[k]! + t];
    }
    return out;
  }

  /**
   * The map roads' height where `near` reach (roadsAt), and how much of it the ground takes: all of it on a road, none
   * WAY_BED_EDGE m outside. Where roads meet it is the average of theirs, each weighing less the farther off its middle
   * is: with the nearest one's alone the ground would step where the nearest changes, and stop a car dead.
   */
  private wayBed(near: NearWay[]): { y: number; weight: number } {
    let sum = 0, weights = 0, weight = 0;
    for (const n of near) {
      const hw = this.ways[n.way]!.width / 2;
      const w = 1 - smooth(0, hw + WAY_BED_EDGE, n.d);
      sum += w * this.wayHeight(n.way, n.at);
      weights += w;
      weight = Math.max(weight, 1 - smooth(hw, hw + WAY_BED_EDGE, n.d));
    }
    return weights > 0 ? { y: sum / weights, weight } : { y: 0, weight: 0 };
  }

  /** A way's road height at wayAt (wayProfile between its points). */
  private wayHeight(w: number, wayAt: number): number {
    const ys = this.wayProfile(w);
    const i = Math.min(ys.length - 2, Math.max(0, Math.floor(wayAt)));
    return ys[i]! + (ys[i + 1]! - ys[i]!) * Math.min(1, wayAt - i);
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
      this.courses.some((c) => byBox(c, x, z, reach) && this.byCourse(c, x, z).off < c.bed + 2.5)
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
    const edge = this.project(ex, ez);
    const a = this.landmarks.length ? this.areaAt(edge.s, edge.side) : null;
    const lake = a?.lm.kind === 'lake' && !this.lakes ? 1 - this.lakeT(a.lm, ex, ez) : 1;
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
    // A map lake's bed, from a shelf at the shore; beyond the real ground the made-up hills come down to it slowly.
    const bed = out > 0 ? this.lakeAt(x, z) : null;
    const shelf = real === null ? LAKE_SHELF_FAR : LAKE_SHELF;
    if (bed) y -= lakeDig(y, bed, smooth(0, shelf, bed.inside(x, z, shelf)), real === null ? LAKE_LAND_FAR : LAKE_LAND);
    return { y, edge, area: a && d <= (a.lm.depth ?? Infinity) ? a : null };
  }

  /** The ground's height anywhere: the corridor's terrain within it, the coarse scenery's beyond. */
  sceneryHeightAt(x: number, z: number): number {
    const h = this.project(x, z);
    return h.d <= STAGE_CORRIDOR ? this.heightAt(x, z) : this.outerHeight(x, z, Math.round(h.s / SAMPLE_STEP), h.d).y;
  }

  /** The map lake (lakes) whose shoreline (x, z) lies inside, or null; its ground may stand above the water (waterAt). */
  lakeAt(x: number, z: number): Lake | null {
    for (const lake of this.lakes ?? []) if (lake.contains(x, z)) return lake;
    return null;
  }

  /** The water surface of a lake or stream at (x, z), or null. */
  waterAt(x: number, z: number): number | null {
    if (this.lakes) {
      const lake = this.lakeAt(x, z);
      if (!lake) return null;
      const h = this.project(x, z);
      return h.d > h.width / 2 + 1 && this.sceneryHeightAt(x, z) < lake.y ? lake.y : null;
    }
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
    const { d, width, s, side } = this.project(x, z);
    const out = d - width / 2 - this.landingWidth(s, side);
    return this.heightAt(x, z) - snowbankHeight(Math.min(out, this.roadsAt(x, z, out).out));
  }

  override surfaceAt(x: number, z: number): SurfaceId {
    const { d, width, surface } = this.roadAt(x, z);
    // On roads with an explicit shoulder the loose soil starts at the visible edge.
    const margin = surface === 'gravel' && this.def.gravelShoulder ? 0 : 0.3;
    if (d <= width / 2 + margin) return surface;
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
/** The length (m) of a line through these points, each x and z first. */
export const lineLength = (a: readonly (readonly number[])[]) => a.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0]! - a[i - 1]![0]!, p[1]! - a[i - 1]![1]!) : 0), 0);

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

// The original 6/7/8 m classes distinguish tracks, minor and larger roads.
// Use them only where the terrain scan cannot resolve the road edges.
const nominalGravel = (width: number) => 2 + width / 2;
const GRAVEL_SHOULDER = 0.25;

const nominalPlough = (width: number) => width >= 8 ? width - 1.5 : Math.max(4.6, width - 2);

// Use the original map frame for both seasons, before joins and reversals.
function profiledPart(part: RealStagePart, winter: boolean): RealStagePart {
  const scan = GRAVEL_PLATFORMS[part.name];
  const mapped = MAPPED_WIDTHS[part.name];
  const spans = mapped?.[0] === part.road.length ? mapped[1] : [];
  const road: Road = part.road.map(([x, z, y, width = 6], i) => {
    const mappedWidth = spans.find(([start, end]) => i >= start && i < end)?.[2];
    const sample = scan?.length === part.road.length ? scan[i] : undefined;
    const platform = sample && sample !== '-' ? 3.5 + (sample.charCodeAt(0) - 65) / 4 : undefined;
    if (winter) {
      // The scan includes shoulders. Allow 25 cm in total for the banks,
      // with room for a plough on a narrow platform. An explicit width
      // takes precedence, including on tracks narrower than the scan.
      const nominal = nominalPlough(width) + 0.25;
      const ploughed = platform === undefined ? nominal : Math.min(nominal, Math.max(4.2, platform - 0.25));
      return [x, z, y, mappedWidth ?? ploughed];
    }
    const lane = mappedWidth ?? (part.surfaces?.[i] === 'a' ? width :
      platform === undefined ? nominalGravel(width) : platform - 2 * GRAVEL_SHOULDER);
    return [x, z, y, lane];
  });
  return { ...part, road };
}

/** Map roads moved into the stage frame, covered by snow in winter. */
const partWays = (part: RealStagePart, surface: 'snow' | 'gravel', ox = 0, oz = 0): Way[] =>
  (ROADSIDE[part.name]?.ways ?? []).map(w => {
    const material = surface === 'gravel' && w.surface === 'a' ? 'asphalt' : surface;
    const width = material === 'gravel' ? nominalGravel(w.width) : w.width;
    // Match in the map frame before joining routes. Side-road widths are estimates.
    const [x, z] = w.points;
    const points = roads([w.points], ox, oz)[0]!;
    if (part.name === 'Botten' && x === -121.3 && z === -100.1)
      return { points, width: 3, surface: material, rank: w.rank };
    if (part.name === 'Öknaby') {
      // Drive 1055073079 loops back to 1055072910, with one shared entrance.
      if (x === 161 && z === -259.1) return { points, width: 2.8, surface: material, rank: w.rank, offStage: true };
      if (x === 169.9 && z === -440.1) return { points, width: 4, surface: material, rank: w.rank };
      if (x === 2604.1 && z === -1309.3) return { points, width: 4, surface: material, rank: w.rank };
    }
    return { points, width, surface: material, rank: w.rank };
  });

/**
 * Ways from several parts in one frame, where the parts overlap and so do their roads: each way's points within 3 m of a
 * way already taken are left out, and the pieces left at least 8 m long are kept.
 */
function mergeWays(parts: Way[][]): Way[] {
  const taken = new Set<number>();
  const cell = (x: number, z: number) => (Math.floor(x / 3) + 32768) * 65536 + Math.floor(z / 3) + 32768;
  const near = (p: { x: number; z: number }) => [-3, 0, 3].some((a) => [-3, 0, 3].some((b) => taken.has(cell(p.x + a, p.z + b))));
  const out: Way[] = [];
  for (const ways of parts) {
    const kept: Way[] = [];
    for (const way of ways) {
      const pts = densify(way.points, 3);
      for (let i = 0; i < pts.length; i++) {
        if (near(pts[i]!)) continue;
        let j = i;
        while (j + 1 < pts.length && !near(pts[j + 1]!)) j++;
        if ((j - i) * 3 >= 8) kept.push({ ...way, points: pts.slice(i, j + 1) });
        i = j;
      }
    }
    for (const way of kept) for (const p of way.points) taken.add(cell(p.x, p.z));
    out.push(...kept);
  }
  return out;
}

/** Each real stage part (realStages) and the part before it, for its reversed stage's runout. */
const NEIGHBOURS = new WeakMap<StageDef, { part: RealStagePart; before?: RealStagePart }>();

function partHouses(part: string, ox = 0, oz = 0, have: House[] = []): House[] {
  const mapped = houses(ROADSIDE[part]?.houses, ox, oz, have, HOUSE_IDS[part]);
  for (const h of farmBuildings[part] ?? []) {
    const moved = { ...h, x: h.x + ox, z: h.z + oz };
    if (have.some(o => o.id === h.id)) continue;
    const i = mapped.findIndex(o => o.id === h.id);
    if (i < 0) mapped.push(moved);
    else mapped[i] = moved;
  }
  return mapped;
}

/** One part of a real stage, from open map data. */
export interface RealStagePart {
  name: string;
  /** The centre line: [x west, z north, y height above the start, width (6 m if absent)], in metres from the start point. */
  road: ([number, number, number] | [number, number, number, number])[];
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
  parts = parts.map(part => profiledPart(part, season === 'winter'));
  return parts.map((part, i) => {
    // Past the finish the road goes on as the next part's, with its ground, where there is a next part.
    const a = part.road;
    const [k, off] = parts[i + 1] ? joint(a, parts[i + 1]!.road) : [0, Infinity];
    const after = off < JOINED ? parts[i + 1] : undefined;
    const shift = ([x, z, y, w]: Road[number]): Road[number] => [x + a[k]![0] - after!.road[0]![0], z + a[k]![1] - after!.road[0]![1], y + a[k]![2] - after!.road[0]![2], w ?? 6];
    const onward = after ? runOnto(a, [a[a.length - 1]!, ...after.road.slice(a.length - k).map(shift)]) : null;
    const end = lineLength(a);
    const ground: GroundPart[] = [
      ...(hasGround(part.name) ? [{ part: part.name, x: 0, y: 0, z: 0, ...(onward ? { to: end } : {}) }] : []),
      ...(onward && hasGround(after!.name) ? [{ part: after!.name, x: a[k]![0] - after!.road[0]![0], y: a[k]![2] - after!.road[0]![2], z: a[k]![1] - after!.road[0]![1], from: end }] : []),
    ];
    const buildings = partHouses(part.name);
    const def: StageDef = {
      name: part.name,
      version,
      recordsSince,
      ...(season === 'winter' ? { winter: true } : season === 'autumn' ? { autumn: true } : {}),
      ...(light[i] ? { light: light[i] } : {}),
      credit: `${source}, del ${i + 1} av ${parts.length} · kartdata © OpenStreetMap contributors (ODbL) · höjd © Lantmäteriet (CC BY 4.0)${FOREST[part.name] ? FOREST_CREDIT : ''}`,
      // Past the part's own points (the runout) the surface of its last one.
      points: (onward ?? withRunout(a)).map(([x, z, y, width = 6], j) => ({ x, z, y, width, surface: surface === 'gravel' && part.surfaces?.[Math.min(j, a.length - 1)] === 'a' ? ('asphalt' as const) : surface })),
      ways: partWays(part, surface),
      distributionLines: distributionLines[part.name],
      guardrails: guardrails[part.name],
      runout: FINISH_MARGIN + RUNOUT_EXTRA,
      ...(onward ? {} : { straightRunout: true }),
      ...(LANDMARKS[part.name] ? { landmarks: LANDMARKS[part.name] } : {}),
      ...(buildings.length ? { houses: buildings } : {}),
      ...(RUINS[part.name] ? { ruins: [RUINS[part.name]!] } : {}),
      ...(HAZARDS[part.name]?.length ? { hazards: HAZARDS[part.name] } : {}),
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
 * don't apply. 1.7.0: adaptive laser profile on all four parts.
 */
export const [STAGE_STORBERGET, STAGE_HOSJOALVEN, STAGE_ROJMYRBERGET, STAGE_FLARKAN] = realStages(
  'Andersvattnet i Rally Sweden',
  ANDERSVATTNET,
  'winter',
  [undefined, undefined, undefined, 'dusk'],
  '1.7.0',
  '1.6.0',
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
  '1.9.0',
  '1.7.0',
) as [StageDef, StageDef, StageDef, StageDef, StageDef];

/**
 * Bäck from Rally Sweden in three parts (see back.ts). The last part is run at dusk, like the afternoon loop.
 * 1.3.0: heights from Lantmäteriet's laser scan and the stretches over a lake and fields redrawn on its roads, so
 * older records don't apply. 1.4.0: widths from the OSM road types.
 */
export const [STAGE_NAS, STAGE_RICKLEAN, STAGE_VALSFABODA] = realStages('Bäck i Rally Sweden', BACK, 'winter', [undefined, undefined, 'dusk'], '1.8.0', '1.6.0') as [
  StageDef,
  StageDef,
  StageDef,
];

// 1.7.0: the timber landings on Näs and Rickleån leave the driving line unchanged.
STAGE_NAS.version = '1.9.0';
STAGE_NAS.landings = NAS_LANDINGS;
STAGE_RICKLEAN.version = '1.9.0';
STAGE_RICKLEAN.landings = RICKLEAN_LANDINGS;

const ROYAL = 'i Royal Rally of Scandinavia';

/** Värmskog in three parts (see real/varmskog.ts). The last part is run at dusk. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply. 1.5.0: hand-drawn obstacles (real/hazards.ts) on Grinsbol.
// Grinsbol 1.7.0: its start on S 668 is asphalt, so older records don't apply. 1.9.0: the hand-drawn obstacles are gone; records still apply.
export const [STAGE_GRINSBOL, STAGE_TOLLESRUD, STAGE_ASTERUD] = realStages(`Värmskog ${ROYAL}`, VARMSKOG, 'summer', [undefined, undefined, 'dusk'], '1.9.0', '1.7.0').map((def) =>
  def.name === 'Grinsbol' ? {
    ...def,
    version: '1.14.0',
    recordsSince: '1.8.0',
  } : def,
) as [
  StageDef,
  StageDef,
  StageDef,
];
/** Gårdsjö and Colins in two parts each (see real/gardsjo.ts, real/colins.ts). The first part is run at dawn. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_BOTTEN, STAGE_RANNSJON] = realStages(`Gårdsjö ${ROYAL}`, GARDSJO, 'summer', ['dawn'], '1.8.0', '1.6.0') as [StageDef, StageDef];
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply. 1.9.0: the crest's open ground and crowd by the
// top of the road; older records still apply.
export const [STAGE_LARSSATER, STAGE_STOR_JANGEN] = realStages(`Colins ${ROYAL}`, COLINS, 'summer', [], '1.10.0', '1.7.0') as [StageDef, StageDef];
/** Royal Forest in four parts (see real/royalForest.ts). */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SODRA_HULTEBY, STAGE_AMTEN, STAGE_LINDAS, STAGE_LUNGSUND] = realStages(`Royal Forest ${ROYAL}`, ROYAL_FOREST, 'summer', [], '1.8.0', '1.6.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
/** Ängebäckstorp and Ölme in two parts each (see real/angebackstorp.ts, real/olme.ts). The last part is run at dusk. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SUNDSTORP, STAGE_BACKELID] = realStages(`Ängebäckstorp ${ROYAL}`, ANGEBACKSTORP, 'summer', [], '1.8.0', '1.6.0') as [StageDef, StageDef];
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_NIKLASDAMM, STAGE_BROBY] = realStages(`Ölme ${ROYAL}`, OLME, 'summer', [undefined, 'dusk'], '1.9.0', '1.7.0') as [StageDef, StageDef];

/**
 * Vännäs, Sarsjöliden and Kolksele from Rally Sweden in two parts each (see real/vannas.ts, real/sarsjoliden.ts,
 * real/kolksele.ts), driven on gravel in autumn. Holmbäck is run at dusk. Vännäs 1.2.0: heights from Lantmäteriet's
 * laser scan and the stretch through the forest at the start moved onto the track beside it. Sarsjöliden and Kolksele 1.2.0:
 * heights from the laser scan.
 */
export const [STAGE_HAKNAS, STAGE_GRANLUNDSBERGET] = realStages('Vännäs i Rally Sweden', VANNAS, 'autumn', [], '1.7.0', '1.5.0') as [StageDef, StageDef];
export const [STAGE_VASTERBACK, STAGE_ONSKANAS] = realStages('Sarsjöliden i Rally Sweden', SARSJOLIDEN, 'autumn', [], '1.7.0', '1.5.0') as [StageDef, StageDef];
export const [STAGE_YTTERKOLKSELE, STAGE_HOLMBACK] = realStages('Kolksele i Rally Sweden', KOLKSELE, 'autumn', [undefined, 'dusk'], '1.6.0', '1.4.0') as [
  StageDef,
  StageDef,
];

/**
 * Stensjön in four parts and Lövhöjden in two (see real/stensjon.ts, real/lovhojden.ts), from Royal Rally 2026.
 * Sälsjön is run at dawn and Göranstorp at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SALSJON, STAGE_BAKSJON, STAGE_GRASJON, STAGE_SVARTANA] = realStages(`Stensjön ${ROYAL}`, STENSJON, 'summer', ['dawn'], '1.6.0', '1.4.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_VASTANA, STAGE_GORANSTORP] = realStages(`Lövhöjden ${ROYAL}`, LOVHOJDEN, 'summer', [undefined, 'dusk'], '1.6.0', '1.4.0') as [StageDef, StageDef];


/**
 * Västervik from Rally Sweden in five parts (see real/vastervik.ts). Lustigkulla is run at dawn and Ristråsk at dusk.
 * 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
 */
export const [STAGE_LUSTIGKULLA, STAGE_HOGFORSEN, STAGE_GRUBBERGET, STAGE_RONNAS, STAGE_RISTRASK] = realStages(
  'Västervik i Rally Sweden',
  VASTERVIK,
  'winter',
  ['dawn', undefined, undefined, undefined, 'dusk'],
  '1.7.0',
  '1.5.0',
) as [StageDef, StageDef, StageDef, StageDef, StageDef];

const MIDNIGHT_SUN = 'i Midnattssolsrallyt 2025';

/**
 * Dremo in four parts and Älgsjötorp in two (see real/dremo.ts, real/algsjotorp.ts), special stages 1 and 10 of
 * Midnattssolsrallyt 2025 in Södermanland. Kråksten is run at dawn and Samuelstorp at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_KRAKSTEN, STAGE_FALLUDDEN, STAGE_STOCKSJO, STAGE_OLOFSLUND] = realStages(`Dremo ${MIDNIGHT_SUN}`, DREMO, 'summer', ['dawn'], '1.6.0', '1.4.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SVENSTORP, STAGE_SAMUELSTORP] = realStages(`Älgsjötorp ${MIDNIGHT_SUN}`, ALGSJOTORP, 'summer', [undefined, 'dusk'], '1.6.0', '1.4.0') as [
  StageDef,
  StageDef,
];

/**
 * Kåretorp and Stocktorp in two parts each (see real/karetorp.ts, real/stocktorp.ts), special stages 2/4 and 3/5 of
 * Midnattssolsrallyt 2025 in Södermanland. Kärrsätter is run at dawn and Vinsätter at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_KARRSATTER, STAGE_STORA_ASA] = realStages(`Kåretorp ${MIDNIGHT_SUN}`, KARETORP, 'summer', ['dawn'], '1.7.0', '1.5.0') as [StageDef, StageDef];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_VIKMANSTORP, STAGE_VINSATTER] = realStages(`Stocktorp ${MIDNIGHT_SUN}`, STOCKTORP, 'summer', [undefined, 'dusk'], '1.7.0', '1.5.0') as [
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
    forestParts: [{ part: def.name, from: 0, reverseEnd: r }],
    points: (back ?? withRunout(road)).map(([x, z, y, width = 6], i) => ({ x, z, y, width, surface: surfaces[Math.min(i, surfaces.length - 1)]! })),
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
const STAGE_SAMUELSTORP_BACK = reversed(STAGE_SAMUELSTORP);
const STAGE_VINSATTER_BACK = reversed(STAGE_VINSATTER);

/**
 * A whole special stage in one run, stitched from its parts. The parts overlap by about 100 m in the same
 * frame (only the origin differs), so each part is joined where its first points fit the previous part's
 * road; ways and landmarks move along. Named after its first and last part, or its only one. A new `version` drops older records
 * unless `recordsSince` stays behind; 1.1.0 is the widths from the OSM road types, the next minor version on the
 * stages that turn at a junction the corner there as the map has it, and the one after that on the stages with a bridge
 * its stream on its real course, with the records kept. The latest one, on the parts too, is the buildings OpenStreetMap lacks
 * (tools/stages/footprints.py) and no fence in a house; the records are kept.
 */
function fullStage(source: string, parts: RealStagePart[], winter: boolean, version = '1.1.0', recordsSince = version): StageDef {
  parts = parts.map(part => profiledPart(part, winter));
  const surface = winter ? ('snow' as const) : ('gravel' as const);
  const road: RealStagePart['road'] = [];
  // Asphalt under snow is snow too.
  const paved: boolean[] = [];
  const ways: Way[][] = [];
  const landmarks: Landmark[] = [];
  const real: House[] = [];
  const ruins: Ruin[] = [];
  const hazards: Hazard[] = [];
  const turns: { x: number; z: number }[] = [];
  const ground: GroundPart[] = [];
  const starts: number[] = [];
  const landings: TimberLanding[] = [];
  const lines: DistributionLine[] = [];
  const rails: Guardrail[] = [];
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
    ways.push(partWays(part, surface, ox, oz));
    for (const line of distributionLines[part.name] ?? []) lines.push(line.map(([x, z]) => [x + ox, z + oz]));
    for (const rail of guardrails[part.name] ?? []) {
      rails.push({ ...rail, points: rail.points.map(([x, z]) => [x + ox, z + oz]) });
    }
    real.push(...partHouses(part.name, ox, oz, real));
    const ruin = RUINS[part.name];
    if (ruin) {
      const moved = <T extends [number, number, ...number[]]>([x, z, ...rest]: T) => [x + ox, z + oz, ...rest] as T;
      ruins.push({ yaw: ruin.yaw, pillars: ruin.pillars.map(moved), kiln: moved(ruin.kiln), open: ruin.open.map(moved) });
    }
    // The same obstacle can be drawn in both parts where they overlap.
    for (const [x, z, kind] of HAZARDS[part.name] ?? []) if (!hazards.some((h) => Math.hypot(h[0] - x - ox, h[1] - z - oz) < 1)) hazards.push([x + ox, z + oz, kind]);
    if (hasGround(part.name)) ground.push({ part: part.name, x: ox, y: oy, z: oz, ...(i ? { from: os } : {}), ...(next ? { to: os + along } : {}) });
    for (const t of roads([ROADSIDE[part.name]?.turns ?? []], ox, oz)[0]!) if (!turns.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < 10)) turns.push(t);
    starts.push(os);
    const local = part.name === 'Näs' ? NAS_LANDINGS : part.name === 'Rickleån' ? RICKLEAN_LANDINGS : [];
    for (const { from, to, side, stacks } of local) {
      landings.push({
        from: from + os, to: to + os, side,
        stacks: stacks.map(([s, length, height, diameter]) => [s + os, length, height, diameter]),
      });
    }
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
    ways: mergeWays(ways),
    ...(lines.length ? { distributionLines: lines } : {}),
    ...(rails.length ? { guardrails: rails } : {}),
    ...(landings.length ? { landings } : {}),
    runout: FINISH_MARGIN + RUNOUT_EXTRA,
    straightRunout: true,
    landmarks,
    ...(real.length ? { houses: real } : {}),
    ...(ruins.length ? { ruins } : {}),
    ...(hazards.length ? { hazards } : {}),
    ...(turns.length ? { turns } : {}),
    ...(forest ? { forest } : {}),
    ...(ground.length ? { ground } : {}),
    legs: parts.map((p) => p.name),
    forestParts: parts.map((p, i) => ({ part: p.name, from: starts[i]! })),
  };
}

/** Length of each of the test track's two straights, and the radius of the bends between them (m). */
const TEST_STRAIGHT = 600;
const TEST_BEND = 60;
const TEST_QUARTER = (TEST_BEND * Math.PI) / 2;
/** Where each straight ends and its bend starts, in metres before the track's end. */
export const TEST_STRAIGHT_ENDS = [TEST_STRAIGHT + 3 * TEST_QUARTER, TEST_QUARTER];
/** The test track's start on the old loop, as a fraction of it: where it bulges out the most, so the straights stay clear of it. */
const TEST_FORK = 0.055;

/**
 * What the test track's straights do to the suspension, in driving order: where it starts (m along its straight), how long
 * it is and its height over the road there. First bumps and dips, then the jumps on the way back to the start, each with a
 * run-up.
 */
export const TEST_OBSTACLES: { straight: 0 | 1; name: string; from: number; length: number; height: (d: number) => number }[] = (() => {
  const hump = (length: number, h: number) => (d: number) => (h * (1 - Math.cos((2 * Math.PI * d) / length))) / 2;
  // A straight ramp up, a sharp lip and a shorter slope down behind it.
  const jump = (up: number, down: number, h: number) => (d: number) => (d < up ? h * (d / up) ** 1.5 : h * (1 - smooth(up, up + down, d)));
  return [
    { straight: 0, name: 'small bump', from: 120, length: 4, height: hump(4, 0.08) },
    { straight: 0, name: 'medium bump', from: 170, length: 4, height: hump(4, 0.12) },
    { straight: 0, name: 'large bump', from: 220, length: 5, height: hump(5, 0.18) },
    { straight: 0, name: 'washboard', from: 280, length: 40, height: hump(5, 0.08) },
    { straight: 0, name: 'dip', from: 370, length: 24, height: hump(24, -0.5) },
    { straight: 0, name: 'deep dip', from: 450, length: 40, height: hump(40, -1.6) },
    { straight: 1, name: 'small jump', from: 120, length: 20, height: jump(12, 8, 0.4) },
    { straight: 1, name: 'medium jump', from: 250, length: 24, height: jump(14, 10, 0.8) },
    { straight: 1, name: 'large jump', from: 400, length: 30, height: jump(16, 14, 1.3) },
  ];
})();

/**
 * The test track: two fictional closed loops that meet at the start, where the driver picks one. One way (about 1.6 km) has
 * every road surface in turn, a ford and gentle hills; its radius is wavy so there are both fast bends and hairpin-like
 * corners, and every term is periodic, so it closes smoothly. The other way goes out and back on two gravel straights with
 * bumps and jumps (TEST_OBSTACLES). They are one line in a figure of eight, as a car can only drive near the stage's line.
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
  const at = (f: number): StagePoint => {
    const a = f * 2 * Math.PI;
    const r = 230 + 45 * Math.sin(3 * a + 0.5) + 18 * Math.sin(7 * a);
    const [, surface, width] = sectors.filter(([from]) => f >= from).pop()!;
    // The ford lies in a shallow dip.
    const dip = surface === 'water' ? -0.6 : 0;
    return { x: r * Math.sin(a), z: 230 - r * Math.cos(a), y: 4 * Math.sin(2 * a) + 1.5 * Math.sin(5 * a + 1) + dip, width, surface };
  };
  const start = at(TEST_FORK);
  const q = at(TEST_FORK + 1e-4);
  const l = Math.hypot(q.x - start.x, q.z - start.z);
  // Along the road at the start, and out from the loop there.
  const [ux, uz] = [(q.x - start.x) / l, (q.z - start.z) / l];
  const [vx, vz] = [uz, -ux];
  const slope = (q.y - start.y) / l;
  const points: StagePoint[] = [];
  for (let i = 0; i < N; i++) points.push(at((TEST_FORK + i / N) % 1));
  const quarter = TEST_QUARTER;
  const total = 2 * TEST_STRAIGHT + 4 * quarter;
  for (let d = 0; d <= total; d++) {
    const [first, second] = [d - quarter, d - 3 * quarter - TEST_STRAIGHT];
    const over = TEST_OBSTACLES.map((o) => ({ o, at: (o.straight ? second : first) - o.from })).find(({ o, at }) => at >= 0 && at <= o.length);
    if (d % 20 && !over) continue;
    // How far along the start's road and how far out: a quarter turn, a straight, half a turn, a straight, a quarter turn.
    const bend = (Math.min(first, 0) + Math.min(Math.max(first - TEST_STRAIGHT, 0), 2 * quarter) + Math.max(second - TEST_STRAIGHT, 0)) / TEST_BEND + Math.PI / 2;
    const run = Math.min(Math.max(first, 0), TEST_STRAIGHT) - Math.min(Math.max(second, 0), TEST_STRAIGHT);
    const [along, out] = [TEST_BEND * Math.sin(bend), TEST_BEND * (1 - Math.cos(bend)) + run];
    // The start's slope runs out over the bends beside it.
    const end = total - d;
    const y = start.y + slope * (d * Math.max(0, 1 - d / quarter) ** 2 - end * Math.max(0, 1 - end / quarter) ** 2);
    points.push({ x: start.x + ux * along + vx * out, z: start.z + uz * along + vz * out, y: y + (over ? over.o.height(over.at) : 0), width: 7, surface: 'gravel' });
  }
  points.push({ ...points[0]! });
  return { name: 'Testbana', version: '1.1.0', recordsSince: '1.1.0', points, loop: true };
})();

/** The whole special stages: the long championships' stages, also under Fri körning and Enstaka lopp. */
export const FULL_STAGES: StageDef[] = [
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts. 1.3.0: Grinsbol's hand-drawn obstacles. 1.5.0: Grinsbol's
  // start on S 668 is asphalt.
  fullStage(`Värmskog ${ROYAL}`, VARMSKOG, false, '1.9.0', '1.6.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Gårdsjö ${ROYAL}`, GARDSJO, false, '1.6.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Colins ${ROYAL}`, COLINS, false, '1.8.0', '1.5.0'),
  // 1.1.0: laser heights and a redrawn end, as its parts. 1.2.0: widths.
  fullStage('Bygdsiljum i Rally Sweden', BYGDSILJUM, true, '1.6.0', '1.4.0'),
  // 1.1.0: laser heights and redrawn stretches, as its parts. 1.2.0: widths.
  fullStage('Bäck i Rally Sweden', BACK, true, '1.8.0', '1.4.0'),
  // 1.4.0: adaptive heights and the full 100 m overlap at the first joint, restoring 20 m of road.
  fullStage('Andersvattnet i Rally Sweden', ANDERSVATTNET, true, '1.4.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Royal Forest ${ROYAL}`, ROYAL_FOREST, false, '1.6.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Ängebäckstorp ${ROYAL}`, ANGEBACKSTORP, false, '1.6.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Ölme ${ROYAL}`, OLME, false, '1.7.0', '1.5.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Stensjön ${ROYAL}`, STENSJON, false, '1.6.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Lövhöjden ${ROYAL}`, LOVHOJDEN, false, '1.6.0', '1.4.0'),
  // 1.2.0: laser heights, as its parts.
  fullStage('Västervik i Rally Sweden', VASTERVIK, true, '1.7.0', '1.5.0'),
  // Royal Rally 2026's shakedown, driven only whole (Vänerrallyt). 1.2.0: heights from Lantmäteriet's laser scan.
  fullStage(`Träfors ${ROYAL}`, TRAFORS, false, '1.6.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Dremo ${MIDNIGHT_SUN}`, DREMO, false, '1.6.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Älgsjötorp ${MIDNIGHT_SUN}`, ALGSJOTORP, false, '1.6.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Kåretorp ${MIDNIGHT_SUN}`, KARETORP, false, '1.7.0', '1.5.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Stocktorp ${MIDNIGHT_SUN}`, STOCKTORP, false, '1.7.0', '1.5.0'),
  // Driven only whole, in the long championships: their parts are not stages of their own.
  fullStage('Hemlinge i Rally Bergslagen 2026', HEMLINGE, false, '1.3.0', '1.1.0'),
  fullStage('Lisjö i Rally Bergslagen 2026', LISJO, false, '1.4.0', '1.2.0'),
  fullStage('Staffas i Rally Bergslagen 2026', STAFFAS, false, '1.5.0', '1.3.0'),
  // 1.1.0: the first 2 km on asphalt, as the road is in OpenStreetMap. 1.4.0: the pond and open ground at Bockhammar; older
  // records still apply.
  fullStage('Bockhammar i Rally Bergslagen 2026', BOCKHAMMAR, false, '1.5.0', '1.2.0'),
  fullStage('Godkärra i Rally Bergslagen 2026', GODKARRA, false, '1.3.0', '1.1.0'),
  // 1.1.0: a turning place from the map widens the road; older records still apply. 1.4.0: the ruins at Trummelsberg; older records
  // still apply.
  fullStage('Ormkärret i Rally Bergslagen 2026', ORMKARRET, false, '1.5.0', '1.2.0'),
  fullStage('Botvidstorp i Rally Bergslagen 2026', BOTVIDSTORP, false, '1.5.0', '1.3.0'),
  fullStage('Trugsbo i Rally Bergslagen 2026', TRUGSBO, false, '1.4.0', '1.2.0'),
  fullStage(`Grönlund ${ROYAL}`, GRONLUND, false, '1.5.0', '1.3.0'),
  fullStage(`Bjurerud ${ROYAL}`, BJURERUD, false, '1.4.0', '1.2.0'),
  fullStage(`Bäckelid ${ROYAL}`, BACKELID, false, '1.5.0', '1.3.0'),
  fullStage(`Ängebäckstorp ${ROYAL} 2026`, ANGEBACKSTORP_2026, false, '1.4.0', '1.2.0'),
  fullStage('Dalvik i Nattkröken 2024', DALVIK, false, '1.4.0', '1.2.0'),
  fullStage('Nya Larsbo i Nattkröken 2024', NYA_LARSBO, false, '1.4.0', '1.2.0'),
  fullStage('Saxrönningen i Nattkröken 2024', SAXRONNINGEN, false, '1.5.0', '1.3.0'),
  fullStage('Vibberbo i Nattkröken 2024', VIBBERBO, false, '1.4.0', '1.2.0'),
  fullStage('Tunkarlsbo i Nattkröken 2024', TUNKARLSBO, false, '1.4.0', '1.2.0'),
  fullStage('Vännäs i Rally Sweden', VANNAS_WHOLE, true, '1.5.0', '1.3.0'),
  // 1.1.0: a turning place from the map widens the road; older records still apply.
  fullStage('Sarsjöliden i Rally Sweden', SARSJOLIDEN_WHOLE, true, '1.6.0', '1.4.0'),
  fullStage('Kolksele i Rally Sweden', KOLKSELE_WHOLE, true, '1.4.0', '1.2.0'),
  fullStage(`SS6 ${MIDNIGHT_SUN}`, OKNABY, false, '1.4.0', '1.2.0'),
  fullStage(`SS7 ${MIDNIGHT_SUN}`, KLICKESTA, false, '1.3.0', '1.1.0'),
  fullStage(`SS8 ${MIDNIGHT_SUN}`, TYBBLE, false, '1.4.0', '1.2.0'),
  fullStage(`SS9 ${MIDNIGHT_SUN}`, STUBBETORP, false, '1.4.0', '1.2.0'),
  fullStage(`SS11 ${MIDNIGHT_SUN}`, KNUTSBERG, false, '1.4.0', '1.2.0'),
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

// Profiles are measured along the actual driven line, including reversed runs and joins.
for (const def of [...STAGES, ...FULL_STAGES]) {
  // Apply once after assembling full stages and creating reversed versions.
  // Branches retain their own road class at junctions.
  if (def.winter) def.ways = def.ways?.map(w => ({ ...w, width: Math.min(w.width, nominalPlough(w.width) - 0.25) }));
  else def.gravelShoulder ??= GRAVEL_SHOULDER;
  if (def.forest) def.forestParts ??= [{ part: def.name, from: 0 }];
  // Forest collision revisions: finer grid, local stands, native roadside samples and crown patches.
  // Keep recordsSince unchanged so existing times still count.
  const [major, minor] = def.version.split('.');
  const updatedRoadOrPoles = def.landmarks?.some(lm => lm.kind === 'power');
  const updatedBank = def.landmarks?.some(lm => lm.kind === 'culvert') || def.guardrails?.some(g => g.masonry === 'retaining');
  const revisedRoadside = def.ground?.some(g => ['Norenberg', 'Ytterkolksele', 'Pengfors', 'Brännfors', 'Öknaby'].includes(g.part));
  const mappedWidth = !def.winter && def.ground?.some(g => MAPPED_WIDTHS[g.part]);
  def.version = `${major}.${Number(minor) + 1 + (mappedWidth ? 1 : 0) + (revisedRoadside ? 1 : 0) + (updatedBank ? 1 : 0) + (updatedRoadOrPoles ? 3 : 2) + (def.forest ? 4 : 0) + (def.winter ? 1 : 0) + (def.guardrails?.length ? 1 : 0) + (def.distributionLines?.length ? 1 : 0)}.0`;
  const profile = ROAD_PROFILES[def.name];
  if (profile) def.profile = profile;
}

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
