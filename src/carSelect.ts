import * as THREE from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { emissive, mrt, output, pass } from 'three/tsl';
import { partCosts, repairPart, type CarDamage, type RepairPart } from './career/championship';
import { lang, locale, t, tn } from './i18n';
import { isShortcut } from './keybinds';
import { backItem, LOCK_ICON, moveClick, showMenu, stepArrow, stepValue } from './menu';
import { Car, LAMP_BROKEN } from './physics/car';
import type { CarModel, CarParams, LightBarMode } from './physics/params';
import { basicSpecs, carSpecs, carSpecSteps, FlatWorld, HARD_STOPS_MAX, score, type CarSpecs } from './physics/specs';
import { TYRE_NAMES } from './physics/surfaces';
import { CarMesh, carModelKey, carModelReady, loadCarModel } from './render/carMesh';
import { contactShadowed, updateContactShadow } from './render/contactShadow';
import { applyLight, gradeSaturation, gradeTint, Headlights, LIGHTS, mirrorSurroundings, roomMirror } from './render/lighting';
import { motionOutput, realPicture } from './render/realLook';
import { nameplate } from './render/logos';
import { applyWeather } from './render/weather';
import { dealerRoom, garageRoom, jackStands, type Room } from './render/workshop';
import { team } from './render/sponsorSigns';
import type { Light } from './physics/stage';
import type { Beams } from './beams';
import { drawnShare, setShowroomActive } from './resolution';
import { lite, SHADOW_SIZE } from './quality';
import { slowLoading } from './slowLoading';

/** The lamps of the car shown. The last only on a car with auxiliary lights. */
const LAMP_CHOICES: ['off' | Beams, string][] = [
  ['off', t('Av', 'Off')],
  ['low', t('Halvljus', 'Low beam')],
  ['high', t('Helljus', 'High beam')],
  ['bar', t('Helljus + ramp', 'High beam + light bar')],
];

/** How strong a room's lamps are in the dark. */
const ROOM_LAMP = 3;
/** How many built cars a showroom keeps (about 5 MB each): most of the car shop, fewer on a phone. */
const KEEP_BUILT = lite ? 6 : 14;
const KEEP_ROOM_MS = 60_000;
const UP = new THREE.Vector3(0, 1, 0);
const _r = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

const num = (x: number, digits = 0) => x.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });

const DRIVE = (p: CarParams) =>
  p.frontShare === 0 ? t('Bakhjulsdrift', 'Rear-wheel drive') : p.frontShare === 1 ? t('Framhjulsdrift', 'Front-wheel drive') : t('Fyrhjulsdrift', 'Four-wheel drive');

interface Row {
  k: string;
  full: string;
  /** Comparable number and whether higher is better; without v the row is not coloured. */
  v?: number;
  more?: boolean;
  /** How a change in v is written, e.g. after upgrades. */
  unit?: string;
  digits?: number;
}

function basicRows(p: CarParams, s: ReturnType<typeof basicSpecs>): Row[] {
  const hp = s.powerKw * 1.36;
  // Rally tyres don't change the tyre type but raise grip, so it has to show here.
  const grip = Math.round((p.gripScale - 1) * 100);
  const gripText = grip ? `, ${grip > 0 ? '+' : '−'}${Math.abs(grip)} % ${t('grepp', 'grip')}` : '';
  const hpUnit = t('hk', 'hp');
  const at = t('vid', 'at');
  return [
    { k: t('Motoreffekt', 'Power'), full: `${num(hp)} ${hpUnit} (${num(s.powerKw)} kW) ${at} ${num(s.powerRpm)} rpm`, v: hp, more: true, unit: hpUnit },
    { k: t('Vridmoment', 'Torque'), full: `${num(s.torqueNm)} Nm ${at} ${num(s.torqueRpm)} rpm`, v: s.torqueNm, more: true, unit: 'Nm' },
    { k: t('Vikt', 'Weight'), full: `${num(p.mass)} kg · ${num(p.mass / hp, 1)} kg/${hpUnit}`, v: p.mass, more: false, unit: 'kg' },
    { k: t('Viktfördelning', 'Weight distribution'), full: `${num(s.frontWeight * 100)}/${num(100 - s.frontWeight * 100)} ${t('fram/bak', 'front/rear')}` },
    { k: t('Drivning', 'Drivetrain'), full: `${DRIVE(p)}, ${p.gearbox.ratios.length} ${t('växlar', 'gears')}` },
    { k: tn('Däck'), full: `${tn(TYRE_NAMES[p.tyre])}, Ø ${num(p.wheelRadius * 200)} cm${gripText}` },
  ];
}

function specRows(p: CarParams, s: CarSpecs): Row[] {
  const z = s.zeroTo100;
  return [
    ...basicRows(p, s),
    { k: '0–100 km/h', full: Number.isNaN(z) ? t('når inte 100', "doesn't reach 100") : `${num(z, 1)} ${t('s på grus', 's on gravel')}`, v: Number.isNaN(z) ? undefined : z, more: false, unit: 's', digits: 1 },
    { k: t('Toppfart', 'Top speed'), full: `${num(s.topSpeedKmh)} km/h`, v: s.topSpeedKmh, more: true, unit: 'km/h' },
    {
      k: tn('Bromsar'),
      full:
        s.hardStops >= HARD_STOPS_MAX
          ? t(`tappar inte av ${HARD_STOPS_MAX} hårda inbromsningar i rad`, `no fade after ${HARD_STOPS_MAX} hard stops in a row`)
          : t(`tappar efter ${s.hardStops} hårda inbromsningar i rad`, `fade after ${s.hardStops} hard stops in a row`),
      v: s.hardStops,
      more: true,
      unit: t('st', 'stops'),
    },
  ];
}

/** Green if the car is better than the other, red if worse; small differences don't count. */
function verdict(a: Row, b: Row): string {
  if (a.v === undefined || b.v === undefined || Math.abs(a.v - b.v) <= Math.abs(b.v) * 0.005) return '';
  return a.v > b.v === a.more ? 'ahead' : 'behind';
}

/** The change from b to a, e.g. "+23 hk", coloured like verdict; empty if it is too small to count. */
function delta(a: Row, b: Row): string {
  const cls = verdict(a, b);
  if (!cls) return '';
  const d = a.v! - b.v!;
  return ` <span class="delta ${cls}">${d > 0 ? '+' : '−'}${num(Math.abs(d), a.digits)} ${a.unit}</span>`;
}

/** On the test track the driver can read the same specifications without opening a showroom. */
export function testCarSpecs(model: CarModel) {
  const params = model.make();
  const specs = carSpecs(params);
  const rows = specRows(params, specs).map(r => `<tr><th>${r.k}</th><td>${r.full}</td></tr>`).join('');
  return `<div class="blurb">${model.blurb[lang]}</div>${starHtml(specs)}<table class="specs car-specs">${rows}</table>`;
}

/** The star plot's axes, clockwise from the top: what the car has in the engine on the right, how it handles on the left. */
const STAR_AXES: { axis: Parameters<typeof score>[1]; name: string; how: string }[] = [
  { axis: 'zeroTo100', name: t('Acceleration', 'Acceleration'), how: t('0–100 km/h på grus', '0–100 km/h on gravel') },
  { axis: 'topSpeedKmh', name: t('Toppfart', 'Top speed'), how: t('på plan asfalt', 'on flat asphalt') },
  { axis: 'hardStops', name: tn('Bromsar'), how: t('hårda inbromsningar i rad utan att tappa', 'hard stops in a row without fade') },
  { axis: 'flickSlide', name: t('Stabilitet', 'Stability'), how: t('hur lite bilen sladdar i en snabb vänster-höger i 80 km/h', 'how little the car slides in a quick left-right at 80 km/h') },
  { axis: 'turnIn', name: t('Styrning', 'Steering'), how: t('hur fort bilen svänger 45° på grus i 70 km/h', 'how fast the car turns 45° on gravel at 70 km/h') },
  { axis: 'snowTo60', name: t('Fäste', 'Traction'), how: t('0–60 km/h på snö', '0–60 km/h on snow') },
];

/** The car as a star plot, with the car before its upgrades as a dashed outline over it if given. */
function starHtml(s: CarSpecs, stock?: CarSpecs): string {
  const R = 78;
  const at = (i: number, r: number) => {
    const a = (i / STAR_AXES.length) * 2 * Math.PI;
    return [Math.sin(a) * r, -Math.cos(a) * r] as const;
  };
  const shape = (c: CarSpecs) => STAR_AXES.map(({ axis }, i) => at(i, (R * score(c, axis)) / 100).map((x) => x.toFixed(1)).join()).join(' ');
  const labels = STAR_AXES.map(({ axis, name, how }, i) => {
    const [x, y] = at(i, R + 12);
    const anchor = Math.abs(x) < 1 ? 'middle' : x > 0 ? 'start' : 'end';
    // Two lines: above the rim at the top, below it at the bottom, centred on the axis at the sides.
    const top = Math.abs(x) < 1 ? (y < 0 ? y - 14 : y + 12) : y - 2;
    return `<g text-anchor="${anchor}"><title>${name}: ${how}</title><text class="score" x="${x}" y="${top}">${num(score(s, axis))}</text><text x="${x}" y="${top + 14}">${name}</text></g>`;
  }).join('');
  const label = STAR_AXES.map(({ axis, name }) => `${name} ${num(score(s, axis))}`).join(', ');
  return `<svg class="star" viewBox="-180 -118 360 236" role="img" aria-label="${label}">${[25, 50, 75, 100].map((r) => `<circle r="${(R * r) / 100}"/>`).join('')}${STAR_AXES.map((_, i) => {
    const [x, y] = at(i, R + 6);
    return `<line x2="${x}" y2="${y}"/>`;
  }).join('')}<polygon points="${shape(s)}"/>${stock ? `<polygon class="vs" points="${shape(stock)}"/>` : ''}${labels}</svg>`;
}

/** The star plot's axes and scores as named bars from 0 to 100, on the same scale for every car, each with that of the compared car `ref` outlined under it if given. */
const barsHtml = (s: CarSpecs | undefined, ref?: { name: string; specs: CarSpecs }) =>
  `<table class="bars">${STAR_AXES.map(({ axis, name, how }) => {
    const v = s && Math.round(score(s, axis));
    const r = ref && Math.round(score(ref.specs, axis));
    return `<tr title="${how}"><th>${name}</th><td><i><b style="width: ${v ?? 0}%"></b></i>${ref ? `<i class="vs" role="img" aria-label="${ref.name}: ${r}"><b style="width: ${r}%"></b></i>` : ''}</td><td class="score">${v ?? '…'}</td></tr>`;
  }).join('')}</table>`;

/** Folds .more out and in on small screens (index.html). */
const DETAILS = '<span class="details" data-details role="button"></span>';

export interface SelectorView {
  top: number;
  details: boolean;
  cardTop: number;
}

export interface PickOptions {
  title?: string;
  /** Re-read every time the menu is shown, e.g. the cash that changes after a purchase. */
  subtitle?: () => string;
  history?: (m: CarModel) => Promise<void>;
  /**
   * Replaces Kör: run opens a submenu while the car stays on the turntable, and then
   * the car selector is shown again with the car rebuilt (e.g. with new upgrades).
   * If run returns true the selector closes and the car is returned. `room` shows other models meanwhile, e.g. a new paint.
   * `present`, called with the submenu up, shows the car off: the camera goes down to its front corner, and its name stands over it as its maker writes it.
   */
  shortcuts?: { label: string; run: (m: CarModel, room: Showroom) => Promise<boolean | void> }[];
  action?: { label: string; denied?: (m: CarModel) => boolean | string; confirm?: (m: CarModel) => string; run: (m: CarModel, room: Showroom, present: () => void) => Promise<boolean | void> };
  /** Small text next to the car name, e.g. the price. */
  detail?: (m: CarModel) => string;
  /** The dealer's price and the effect on the player's wallet. */
  offer?: (m: CarModel) => { price: string; balance: string; short: boolean };
  /** HTML under the car's name that stays when the details fold away, e.g. its level in the garage. */
  plaque?: (m: CarModel) => string;
  /** The text of the Kör button, e.g. Spara when the car is only chosen, not driven. */
  pickLabel?: string;
  /** Locked cars can be browsed to but not driven; Kör then becomes a pointer to the career. */
  locked?: (m: CarModel) => boolean;
  /** The button text for a locked car. */
  lockedLabel?: string | ((m: CarModel) => string);
  /**
   * Cars to compare with (e.g. the ones you own, or in the garage the others there); adds a Jämför button that steps through them,
   * each outlined under the bars.
   */
  compare?: CarModel[];
  /** The car as it left the factory; the specs then show what the upgrades changed. */
  stock?: (m: CarModel) => CarModel;
  /** An open showroom to use instead of a new one; the caller closes it, so the car can stay for the next menu. */
  room?: Showroom;
  /** At the car dealer instead of in the player's workshop. */
  dealer?: boolean;
  watchOffer?: (refresh: () => void) => () => void;
  /** A free drive is distinct from the purchase action and never asks for payment. */
  testDrive?: {
    resume?: SelectorView;
    parts: (car: CarModel) => string;
    start: (car: CarModel, view: SelectorView) => void;
  };
  /** The car shown first; otherwise the first one that isn't locked. */
  initial?: CarModel;
  /** A small label after the car's name, e.g. Ny on a car just unlocked at the dealer. */
  badge?: (m: CarModel) => string | undefined;
  /** Called with each car the player browses to, the first one included. */
  onShow?: (m: CarModel) => void;
}

type CarState = 'loading' | 'ready' | 'failed';

export interface Showroom {
  /** Puts the car on the turntable. The picker can give the next cars in browsing order. */
  show(m: CarModel, damage?: CarDamage | null, neighbours?: readonly CarModel[]): void;
  /** Repairs these parts of the car shown: the wheels are straightened, the dents smoothed out, the headlights refitted, and an end on jack stands with nothing left to mend there is dropped. */
  repair(parts: RepairPart[]): void;
  /** Preview the chosen mount, also on cars shown later, and light these `lamps` until the player picks others. Defaults to the roof and no lamps. */
  lightBar(on?: LightBarMode, lamps?: 'off' | Beams): void;
  /** While on, a plain side menu (one without `hero`) leaves the camera as the page before it had it, e.g. under a purchase's receipt. */
  hold(on: boolean): void;
  /** Takes the camera down to the front corner of the car, tilted, until hold is turned off. */
  closeUp(): void;
  /** Turns the camera to a part of the car; the player turns and zooms it from there. Not on a phone. */
  turnTo(view: PartView): void;
  /** Keeps how the car is turned and zoomed; calling what it returns glides back to that. */
  keepView(): () => void;
  /** Whether the car last asked for stands there: until then another car is taken away, so it is never seen under this one's name. */
  state(): CarState;
  /** Called when `state` changes. */
  watch(changed: () => void): void;
  /** Builds the car last asked for again, after it failed. */
  retry(): void;
  close(): void;
}

/**
 * The car's camera under a full-screen page, as in the class pictures (tools/stagePhotos.html's CLASS_CAM): low from
 * its front right, looking at a point beside its right front wheel, car coordinates (x left, y up, z forward).
 */
/** The car picker's camera: the point it circles (car coordinates) and where it starts, from the front, turned to the car's left. */
const PICKER_AIM = new THREE.Vector3(0, 0.7, 0);
const PICKER_YAW = 0.45;
/** The camera's distance, as a share of the class pictures' (the car is closer to fill the screen's left). */
const PICKER_NEAR = 1.05;
const PICKER_PITCH = 0.12;
/** The height in a room that the camera takes as the car's middle (m), about where the cars' own is (0.46–0.58). */
const ROOM_CENTER_Y = 0.5;
/** How long the camera takes from one page's view of the car to the next one's (s). */
const GLIDE = 0.7;
/** The view of a car just bought: round the car from PICKER_YAW's side, low, close to its front corner, leaning (rad) and aimed so far over the corner (m) that the car stands low in the picture, and how long the camera takes there (s). */
const CLOSE = { yaw: -0.78, pitch: -0.06, near: 0.62, zoom: 1.5, roll: 0.07, up: 0.3, glide: 1.6 };
/**
 * The views of a part (Showroom.turnTo): round the car as PICKER_YAW and up as PICKER_PITCH, the point aimed at from
 * the car's middle (m) or the part it is found by, and the zoom as a share of the whole car's.
 */
const PART_VIEWS = {
  wing: { yaw: -2.45, pitch: 0.2, aim: new THREE.Vector3(0, 0.5, -1), zoom: 1.3 },
  rims: { yaw: -1.2, pitch: 0.06, aim: new THREE.Vector3(0, -0.1, 0), zoom: 1.1 },
  exhaust: { yaw: -2.6, pitch: 0.02, aim: 'outlet', zoom: 1.9 },
  brakes: { yaw: -1.2, pitch: 0.06, aim: 'wheel', zoom: 3 },
  bonnet: { yaw: -0.5, pitch: 0.45, aim: new THREE.Vector3(0, 0.2, 1), zoom: 1.5 },
  roof: { yaw: -0.9, pitch: 0.6, aim: new THREE.Vector3(0, 0.6, -0.4), zoom: 1.4 },
  lid: { yaw: -2.6, pitch: 0.4, aim: new THREE.Vector3(0, 0.3, -1.6), zoom: 1.5 },
  window: { yaw: -1.7, pitch: 0.1, aim: new THREE.Vector3(0, 0.4, -0.7), zoom: 1.9 },
  front: { yaw: -0.45, pitch: 0.2, aim: new THREE.Vector3(0, 0.1, 1.2), zoom: 1.6 },
  screen: { yaw: -0.3, pitch: 0.25, aim: new THREE.Vector3(0, 0.6, 0.4), zoom: 1.7 },
} as const;
export type PartView = keyof typeof PART_VIEWS;
const POSE = { from: new THREE.Vector3(-1.6, 0.8, 6.2), look: new THREE.Vector3(-1.0, 0.9, 0.4), fov: 36 };

type Stand = { at: THREE.Vector3; top: THREE.Vector3; front: boolean };
type Built = { car: Car; mesh: CarMesh; stands: Stand[] };

type Place = 'dealer' | { garage: CarModel['body'][] } | { tent: Room };

// Keep the last room and its bounded car cache together. A different room has different
// lights, and adding a car to the garage changes the sponsors on the walls.
function createDisplay(renderer: THREE.WebGPURenderer, place: Place, key: string | null) {
  const room = place === 'dealer' ? dealerRoom() : 'garage' in place ? garageRoom(place.garage) : place.tent;
  const scene = new THREE.Scene();
  const inside = room.inside;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, inside ? 600 : 100);
  // The game's own picture (main.ts).
  const scenePass = pass(scene, camera, { samples: 0 });
  const pipeline = new THREE.RenderPipeline(renderer, scenePass);
  // Bloom on the lamps' lenses as in the game's dark (main.ts); strength 0 while the lights are on.
  scenePass.setMRT(mrt({ output, emissive, velocity: motionOutput() }));
  const glow = bloom(scenePass.getTextureNode('emissive'), 0, 0.5, 0);
  // Without the stage's grade: the garage stays as it is.
  pipeline.outputNode = realPicture(scenePass, camera, null, false, false).add(glow);
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  // Otherwise the Blender cars' dense meshes self-shadow in blotches, worst on panels edge-on to the sun (the 240's
  // rear panel). The same as in the game (main.ts).
  sun.shadow.normalBias = 0.04;
  const turntable = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.1, 64), contactShadowed(new THREE.MeshToonNodeMaterial({ color: 0x8f9396 })));
  turntable.receiveShadow = true;
  scene.add(hemi, sun, sun.target);
  if (!inside) scene.add(turntable);
  /** The room's own lamps, lit in the dark. */
  const lampsAt = room.lamps ?? [new THREE.Vector3(1, 3.4, 2)];
  const roomLamps = lampsAt.map(() => new THREE.PointLight(0xffe9c4, 0, 0, 0.8));
  // The sun and lamp turn with the room (see the frame loop), so their light comes from the same side of it. They stand
  // in the scene itself: hung in the turning room, the photographic look's car paint went black in their light.
  scene.add(room.group, ...roomLamps);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 40 });
  // Three keys lit materials by light identity. Move the same four spots between cars
  // so a new car does not invalidate the room's shaders or the previous cars' shaders.
  const rear = new THREE.Group();
  const spots = Array.from({ length: 4 }, () => new THREE.SpotLight(0xb00800, 0));
  for (const spot of spots) rear.add(spot, spot.target);
  scene.add(rear);

  const holder = new THREE.Group();
  const headlights = new Headlights();
  scene.add(holder, headlights.group);

  const built = new Map<string, Built>();
  function dispose() {
    for (const b of built.values()) b.mesh.dispose();
    built.clear();
    pipeline.dispose();
    scenePass.dispose();
    glow.dispose();
    turntable.geometry.dispose();
    turntable.material.dispose();
    sun.shadow.dispose();
    // The room is made for this showroom alone; its sponsor boards have textures of their own.
    room.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of [o.material].flat() as THREE.MeshLambertMaterial[]) {
        m.map?.dispose();
        m.dispose();
      }
    });
  }
  return { renderer, key, room, scene, camera, scenePass, pipeline, glow, hemi, sun, turntable, busy: false,
    lampsAt, roomLamps, rear, spots, holder, headlights, built, dispose };
}

type Display = ReturnType<typeof createDisplay>;
let parked: Display | undefined;

// A neighbouring car can still be uploading when the menu closes. Retain the
// display for immediate reuse, but never destroy its targets during a compile.
function discard(display: Display) {
  if (display.busy) void compiling.then(display.dispose);
  else display.dispose();
}

let expiry: number;
export function releaseShowroom() {
  clearTimeout(expiry);
  if (parked) discard(parked);
  parked = undefined;
}

// A compile can still be finishing after its menu closes. Three shares compile state across scenes.
let compiling = Promise.resolve();

/**
 * The turntable behind the menu: the car spins slowly and can be turned with the mouse. The
 * `room` (render/workshop.ts) stands around the turntable and turns with the camera, so the car is what spins in it; in one seen from `inside` the
 * car stands still and only the player moves the camera. `stageLight` is the time of day of the stage it is shown for.
 */
export function showroom(renderer: THREE.WebGPURenderer, place: Place, stageLight?: Light): Showroom {
  setShowroomActive(true);
  const roomKey = place === 'dealer' ? 'dealer' : 'garage' in place ? JSON.stringify(place.garage) : null;
  if (!roomKey || parked?.renderer !== renderer || parked.key !== roomKey) releaseShowroom();
  let roomReady = !!parked;
  const display = parked ?? createDisplay(renderer, place, roomKey);
  parked = undefined;
  clearTimeout(expiry);
  const { room, scene, camera, scenePass, pipeline, glow, hemi, sun, turntable, lampsAt, roomLamps,
    rear, spots, holder, headlights, built } = display;
  const inside = room.inside;
  // Inside the tent the pose's camera stops a step in from the nearest wall, its view widened to frame the car the same.
  const poseFull = POSE.from.distanceTo(POSE.look);
  const poseDistance = inside ? Math.min(poseFull, Math.min(inside.x, inside.z) - 0.8) : poseFull;
  const poseFov = THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(POSE.fov / 2)) * poseFull) / poseDistance));
  // Use the room's attachments for both compilation and the first off-screen draw.
  const withSceneTarget = <T>(run: () => T) => {
    const target = renderer.getRenderTarget();
    const was = renderer.getMRT();
    renderer.setRenderTarget(scenePass.renderTarget);
    renderer.setMRT(scenePass.getMRT());
    try {
      return run();
    } finally {
      renderer.setRenderTarget(target);
      renderer.setMRT(was);
    }
  };
  // The staged car contains no lights. Use the actual camera and room lights.
  const compile = (staged: THREE.Object3D, current?: () => boolean) => {
    const run = async () => {
      if (closed || (current && !current())) return;
      display.busy = true;
      try {
        await withSceneTarget(() => renderer.compileAsync(staged, camera, scene));
      } finally {
        display.busy = false;
      }
    };
    const next = compiling.then(run);
    compiling = next.catch(() => undefined);
    return next;
  };
  // The camera is to the left of the panel, which sits on the right; on a narrow or tall screen the panel is at
  // the bottom (the same media query as in index.html), so the car moves up instead.
  const bottom = matchMedia('(max-width: 899px), (max-aspect-ratio: 4/3)');
  const baseFov = 32;
  /** Under a full-screen page (showMenu's hero): the car as in the class pictures, see POSE. */
  let posed = false;
  /** See Showroom.hold. */
  let acting = false;
  /** See Showroom.closeUp. */
  let close = false;
  /** On the car picker's page the posed car stands left of the card and the mouse orbits the camera around it. */
  let picker = false;
  const menu = document.getElementById('menu')!;
  /** On a page with a column of choices over a card (showMenu's orbit): upright the car then stands higher, clear of them. */
  let column = false;
  /** Beside the card with the whole car in view, and room to zoom; not in the tent, whose walls are too near. */
  const beside = () => picker && !inside;
  /** See Showroom.turnTo. */
  let part: PartView | undefined;
  // Give the full side profile a little more room until the player chooses a zoom.
  let manualZoom: number | undefined;
  const defaultZoom = () => (bottom.matches ? 1 : 1.27 + 0.22 * Math.cos(pickerYaw()) ** 2) * (part ? PART_VIEWS[part].zoom : 1);
  let poseYaw = 0;
  // From the car's other side, so its nose points in towards the middle of the screen.
  const pickerYaw = () => (part ? PART_VIEWS[part].yaw : beside() ? -PICKER_YAW : PICKER_YAW) + poseYaw;
  let posePitch = 0;
  /** The page's angle of view, zoom and how far the picture is shifted (shares of the screen); `film` is a shift to the side and `rise` one upwards that temporal anti-aliasing keeps, as it sets the view offset itself. */
  const frame = { fov: baseFov, zoom: 1, x: 0, y: 0, film: 0, rise: 0, roll: 0 };
  /** The view the camera glides from, and the seconds left of the glide. */
  const from = { at: new THREE.Vector3(), look: new THREE.Vector3(), frame: { ...frame } };
  let gliding = 0;
  let glideTime = GLIDE;
  /** What the camera looks at, and its picture, as last drawn. */
  const look = new THREE.Vector3();
  const drawn = { ...frame };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const { updateProjectionMatrix } = camera;
  camera.updateProjectionMatrix = () => {
    updateProjectionMatrix.call(camera);
    if (!drawn.rise) return;
    camera.projectionMatrix.elements[9]! -= 2 * drawn.rise;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  };
  /** Call when the camera's view is about to change at once: it glides there from what is on screen. */
  const glide = (time = GLIDE) => {
    // At the origin nothing has been drawn yet.
    if (still.matches || camera.position.lengthSq() === 0) return;
    from.at.copy(camera.position);
    from.look.copy(look);
    Object.assign(from.frame, drawn);
    gliding = glideTime = time;
  };
  const project = () => {
    const w = innerWidth;
    const h = innerHeight;
    // Close to the car inside a room, so a wide angle, wider still on a screen too narrow for the car.
    frame.fov = posed ? poseFov : inside ? (w < h ? 80 : 58) : baseFov;
    frame.roll = close ? CLOSE.roll : 0;
    frame.film = beside() && !bottom.matches ? 0.2 : 0;
    // Keep the car above the dealer's actions on a phone.
    frame.rise = w >= h ? 0 : column ? 0.2 : picker && menu.querySelector('.dealer-card') ? 0.14 : 0;
    frame.zoom = beside() ? (manualZoom ?? defaultZoom()) : 1;
    if (beside() && !bottom.matches) {
      // The car is centred in the left 60 %, with room for a long car seen side-on.
      frame.fov = Math.max(poseFov, THREE.MathUtils.radToDeg(2 * Math.atan((1.14 * h) / w)));
      [frame.x, frame.y] = [0, 0];
    } else if (picker && w < h) {
      // Upright, the whole width is the car's: between the heading and the card at the bottom.
      frame.fov = Math.max(poseFov, THREE.MathUtils.radToDeg(2 * Math.atan((0.55 * h) / w)));
      [frame.x, frame.y] = [0, 0.03];
    } else if (posed) {
      // On the picker's page the car sits a tenth of the height higher, clear of the vignette at the bottom.
      [frame.x, frame.y] = picker ? [0.2, 0.1] : [0, 0];
    } else [frame.x, frame.y] = bottom.matches ? [0, 0.17] : [0.19, 0];
  };
  let stillFrames = 0;
  const resize = () => {
    stillFrames = 0;
    renderer.setSize(innerWidth, innerHeight);
    project();
  };
  resize();
  addEventListener('resize', resize);

  // The same in a room before the car has loaded, for every car and on jack stands, so the camera stays put.
  let center = new THREE.Vector3(0, ROOM_CENTER_Y, 0);
  const mirrorAt = new THREE.Vector3();
  let car: Car | null = null;
  let mesh: CarMesh | null = null;
  /** Seconds left of an ongoing repair. */
  let healing = 0;
  /** The damaged car's jack stands: where under the body each holds it (car coordinates), its saddle (world), and which end it holds up. */
  let stands: Stand[] = [];
  let standMesh: THREE.Mesh | null = null;
  /** The damage of the car shown, as repaired so far. */
  let mending: CarDamage | null = null;
  /** Seconds left of the car moving on its own, after stands are pulled out or wheels straightened. */
  let live = 0;
  /** The stands push the body up where it would sink below their saddles: a contact that only pushes, and holds no sideways. */
  const hold = (c: Car, on: typeof stands) => {
    for (let pass = 0; pass < 4; pass++)
      for (const s of on) {
        _r.copy(s.at).applyQuaternion(c.quat);
        const gap = c.pos.y + _r.y - s.top.y;
        if (gap > 0) continue;
        // The impulse that stops the point sinking and lifts it back out, over the inertia the body has there.
        const k = 1 / c.params.mass + c.invInertiaWorld(_a.crossVectors(_r, UP), _b).cross(_r).y;
        const J = (-gap * 40 - c.pointVelocity(_r, _a).y) / k;
        if (J > 0) c.applyImpulse(_a.set(0, J, 0), _r);
      }
  };
  // Let the car settle on its suspension so the wheels end up right. Handbrake only: braking at standstill engages reverse,
  // and a front-wheel-drive car then reverses off the turntable.
  const step = (c: Car, on: typeof stands) => {
    c.step(1 / 240, { throttle: 0, brake: 0, steer: 0, handbrake: 1 });
    hold(c, on);
  };
  const settle = (c: Car, on: typeof stands = []) => {
    for (let i = 0; i < 480; i++) step(c, on);
  };
  /** Which ends stand on jack stands: the front for the engine or the front wheels, the rear for the rear wheels, while there is a repair to pay for. */
  const raised = (p: CarParams, d: CarDamage) => {
    const parts = partCosts(d);
    const total = d.wheels.reduce((a, b) => a + b, 0);
    // An axle with a tenth of the wheels' damage or more, so a scratch on the other one lifts only one end.
    const axle = (front: boolean) => parts.wheels > 0 && d.wheels.reduce((a, w, i) => a + (p.wheels[i]!.front === front ? w : 0), 0) >= total * 0.1;
    return { front: parts.engine > 0 || axle(true), rear: axle(false) };
  };
  /** Lifts the settled car onto jack stands, high enough for the wheels to hang free. */
  const jack = (c: Car, d: CarDamage): typeof stands => {
    const p = c.params;
    const up = raised(p, d);
    if (!up.front && !up.rear) return [];
    const zF = p.wheels.find((w) => w.front)!.mount[2];
    const zR = p.wheels.find((w) => !w.front)!.mount[2];
    const lift = Math.max(...c.wheels.map((w) => p.susp.maxLen - w.length)) + 0.1;
    const [hF, hR] = [up.front ? lift : 0, up.rear ? lift : 0];
    // Raised and pitched about the car's own x axis, an end left down keeping its height at its axle.
    const slope = (hF - hR) / (zF - zR);
    c.pos.y += hF - zF * slope;
    c.quat.multiply(new THREE.Quaternion().setFromAxisAngle(_a.set(1, 0, 0), -Math.asin(slope)));
    c.vel.set(0, 0, 0);
    c.angVel.set(0, 0, 0);
    // Under the sills, a little inside the wheels.
    const x = p.trackFront / 2 - 0.2;
    return [true, false]
      .filter((front) => up[front ? 'front' : 'rear'])
      .flatMap((front) =>
        [x, -x].map((sx) => {
          const at = new THREE.Vector3(sx, p.body.bottomY, front ? zF - 0.45 : zR + 0.45);
          return { at, top: at.clone().applyQuaternion(c.quat).add(c.pos), front };
        }),
      );
  };
  const placeStands = () => {
    if (standMesh) {
      standMesh.removeFromParent();
      standMesh.geometry.dispose();
      (standMesh.material as THREE.Material).dispose();
    }
    standMesh = stands.length ? jackStands(stands.map((s) => s.top)) : null;
    if (standMesh) holder.add(standMesh);
  };
  let closed = false;
  let browsing = 0;
  let state: CarState = 'loading';
  let changed = () => {};
  let retry = () => {};
  /** Another car than the wanted one is mounted, moved out of sight: hidden, its lamps' lights would go too, and every shader be compiled anew. */
  let away = false;
  const setAway = (on: boolean) => {
    away = on;
    holder.position.y = on ? -1000 : 0;
  };
  const status = document.createElement('div');
  status.id = 'car-status';
  status.role = 'status';
  const drawStatus = (loading: boolean) => {
    status.textContent = '';
    // The light round its edge starts anywhere in its round.
    if (loading) status.innerHTML = `<svg aria-hidden="true"><rect width="100%" height="100%" pathLength="100" style="animation-delay: ${-1.6 * Math.random()}s"/></svg>${t('Laddar bil…', 'Loading car…')}`;
    else if (state === 'failed') {
      const again = document.createElement('button');
      again.textContent = t('Försök igen', 'Try again');
      again.onclick = () => retry();
      status.append(t('Bilen kunde inte laddas.', 'The car could not be loaded.'), again);
    }
  };
  const slow = slowLoading(drawStatus);
  /** The car shown is being redone, e.g. in another paint: the garage's highlighted choice shows it (index.html). */
  const changing = slowLoading((on) => document.body.classList.toggle('car-changing', on));
  const setState = (next: CarState) => {
    const same = next === state;
    state = next;
    if (!slow(next === 'loading' && (!car || away))) drawStatus(false);
    changing(next === 'loading' && !!car && !away);
    if (!same) changed();
  };
  // The same model can be requested again while its paint or parts are being rebuilt.
  let request = 0;
  let selected: string | null = null;
  let queue: CarModel[] = [];
  let firstDraw: string | undefined;
  let warming: { key: string; done: Promise<void> } | undefined;
  const show = (m: CarModel, damage?: CarDamage | null, neighbours: readonly CarModel[] = []) => {
    if (closed) return;
    const id = ++request;
    selected = damage ? null : carModelKey(m);
    queue = [...neighbours];
    firstDraw = undefined;
    retry = () => show(m, damage, neighbours);
    const ready = selected !== null && built.has(selected);
    const hide = place !== 'dealer' || (!away && !ready);
    if (car && hide && car.params.name !== m.make().name) {
      setAway(true);
      live = 0;
      lamps();
    }
    setState('loading');
    // Skip cars browsed past quickly and leave the arrows responsive.
    clearTimeout(browsing);
    const start = () => {
      build(id, m, damage).catch((e: unknown) => {
        console.error(e);
        if (id === request && state === 'loading') setState('failed');
      });
    };
    // A zero-delay timer can run after the next draw, flashing an empty showroom
    // between two cached cars. Mount the ready car in this turn instead.
    if (place === 'dealer' && ready) {
      start();
      return;
    }
    const wait = car && !ready && warming?.key !== selected;
    browsing = window.setTimeout(start, wait ? (place === 'dealer' ? 115 : 150) : 0);
  };
  // Construct off-screen. Only the foreground request may change the visible car or loading notice.
  const prepare = async (m: CarModel, damage: CarDamage | null | undefined, current: () => boolean) => {
    const c = new Car(m.make(), new FlatWorld('asphalt'));
    if (damage) {
      Object.assign(c.damage, damage.body);
      c.wheels.forEach((w, i) => (w.damage = damage.wheels[i] ?? 0));
      c.lightBarDamage = damage.lightBar ?? 0;
      if (damage.lamps) c.lamps = [...damage.lamps];
    }
    settle(c);
    const on = damage ? jack(c, damage) : [];
    settle(c, on);
    const nextMesh = await CarMesh.forShowroom(c, m);
    if (!current()) return nextMesh.dispose();
    const staged = new THREE.Group();
    nextMesh.addTo(staged);
    if (damage) nextMesh.dentFrom(damage.body, damage.lost, damage.hits, damage.glass);
    nextMesh.update();
    // Compile with the lamp meshes in their normal state.
    nextMesh.setLamps(false, c.lamps, false);
    // Compiled off-screen while the old car keeps turning: compiled at its first frame, the shaders froze the page for up to a second.
    try {
      await compile(staged, current);
    } catch (error) {
      nextMesh.dispose();
      throw error;
    }
    // Again: the first update leaves the dark holes behind the lamps showing, to be compiled with the rest.
    nextMesh.update();
    if (!current()) return nextMesh.dispose();
    return { car: c, mesh: nextMesh, stands: on };
  };
  const keep = (key: string, next: Built) => {
    // Most recently used last. Never evict the car currently on the turntable.
    built.delete(key);
    built.set(key, next);
    for (const [k, old] of built) {
      if (built.size <= KEEP_BUILT) break;
      if (old.mesh === mesh) continue;
      built.delete(k);
      old.mesh.dispose();
    }
  };

  // Only one neighbour at a time. If selected mid-build, let the same work finish.
  // An unrelated selection cancels it at the next boundary before expensive GPU work.
  const warmNext = () => {
    if (warming || acting || !picker || document.hidden) return;
    // compileAsync leaves first-use work such as shadow draws. Use a separate
    // idle frame for it, without post-processing or presenting the result.
    if (firstDraw) {
      const key = firstDraw;
      firstDraw = undefined;
      const next = built.get(key);
      if (!next) return;
      const staged = new THREE.Group();
      next.mesh.addTo(staged);
      scene.add(staged);
      try {
        withSceneTarget(() => renderer.render(scene, camera));
      } catch {
        // Retry normally on selection, as for a failed background compile.
        built.delete(key);
        next.mesh.dispose();
      } finally {
        scene.remove(staged);
      }
      return;
    }
    if (!queue.length) return;
    const m = queue.shift()!;
    const key = carModelKey(m);
    const cached = built.get(key);
    if (cached) return keep(key, cached);
    const id = request;
    const current = () => !closed && (id === request || selected === key);
    const warm = async () => {
      if (!carModelReady(m)) await loadCarModel(m);
      if (!current() || !carModelReady(m) || key !== carModelKey(m)) return;
      const next = await prepare(m, null, current);
      if (!next) return;
      if (current() && !built.has(key)) {
        keep(key, next);
        if (place === 'dealer' && id === request) firstDraw = key;
      } else next.mesh.dispose();
    };
    const done = warm().catch(() => {
      // A speculative fetch can fail. Selecting the car retries with the normal error UI.
    }).finally(() => { warming = undefined; });
    warming = { key, done };
  };

  const build = async (id: number, m: CarModel, damage?: CarDamage | null) => {
    if (warming && warming.key === selected) await warming.done;
    while (id === request && !carModelReady(m)) await loadCarModel(m);
    if (id !== request) return;
    // Damaged cars are never shared. Read paint, wheels and upgrades afresh on every visit.
    const key = damage ? null : carModelKey(m);
    const cached = key === null ? undefined : built.get(key);
    const next = cached ?? await prepare(m, damage, () => id === request);
    if (!next) return;
    if (id !== request) return next.mesh.dispose();
    if (key !== null) keep(key, next);
    // A damaged car is never shown again.
    if (mesh && ![...built.values()].some((b) => b.mesh === mesh)) mesh.dispose();
    car = next.car;
    mesh = next.mesh;
    holder.clear();
    mesh.addTo(holder);
    mesh.group.add(rear);
    healing = 0;
    live = 0;
    stands = next.stands;
    placeStands();
    mending = damage ?? null;
    center = car.pos.clone();
    center.y = ROOM_CENTER_Y;
    turntable.position.set(center.x, -0.05, center.z);
    room.group.position.set(center.x, 0, center.z);
    sun.target.position.copy(room.group.position);
    setAway(false);
    lamps();
    setState('ready');
  };
  const light: Light = stageLight ?? 'day';
  /** The light bar as chosen before a stage (lightBar); unset, on the roof. */
  let bar: LightBarMode | undefined;
  /** What the player or lightBar has lit. */
  let lit: 'off' | Beams = 'off';
  /** What lightBar last asked for: asked again (each page of the service does), the player's own pick stays. */
  let asked: 'off' | Beams = 'off';
  /** Lights the car's lamps. Off, they are only dark (Headlights.off), so switching them compiles nothing. */
  const lamps = () => {
    stillFrames = 0;
    let barWorks = false;
    let beams = lit;
    if (car && mesh) {
      mesh.fitLightBar(bar);
      barWorks = mesh.hasLightBar && car.lightBarDamage < LAMP_BROKEN;
      if (beams === 'bar' && !barWorks) beams = 'high';
      car.params.lightBar = beams === 'bar';
      if (beams !== 'off' && !away) headlights.update(car, mesh.lampWarmth, mesh.frontBeam, beams === 'low');
      mesh.setLamps(beams === 'off' ? false : beams === 'low' ? 'dipped' : true, car.lamps, false);
      mesh.projectRearLights(spots);
    }
    if (beams === 'off' || away) headlights.off();
    glow.strength.value = beams === 'off' ? LIGHTS[light].bloom : Math.max(LIGHTS[light].bloom, LIGHTS.dawn.bloom);
    lights.querySelectorAll<HTMLElement>('[data-lamps]').forEach((b) => {
      b.ariaChecked = String(b.dataset.lamps === beams);
      if (b.dataset.lamps === 'bar') b.hidden = !barWorks;
    });
  };
  const lights = document.createElement('div');
  lights.id = 'garage-lights';
  lights.role = 'radiogroup';
  lights.ariaLabel = t('Bilens ljus', 'Car lights');
  lights.innerHTML = LAMP_CHOICES.map(([l, label]) => `<button role="radio" data-lamps="${l}">${label}</button>`).join('');
  // Also resets ambientLevel and the wetness, so the room is lit as it should and the car dry whatever stage was driven last.
  applyLight(scene, hemi, sun, LIGHTS[light]);
  applyWeather(scene, hemi, sun, 'clear');
  // The picture is not graded here (pipeline above), and a lit lamp's glass must not make up for a grade that isn't there.
  gradeTint.value.setRGB(1, 1, 1);
  gradeSaturation.value = 1;
  scene.fog = null;
  // Faint moonlight as behind the main menu, or only the lamps would show.
  if (light === 'night') {
    hemi.intensity = 0.08;
    sun.intensity = 0.12;
  }
  if (inside) {
    // The cloth keeps the sun out (workshop.ts) and lets a third of it through, scattered and as warm as it is.
    hemi.color.lerp(sun.color, 0.5);
    hemi.intensity += sun.intensity / 3;
    // White cloth all round throws the light back up.
    hemi.groundColor.copy(hemi.color).multiplyScalar(1.6);
  }
  if (room.lit) {
    // Strip lights, not the sky: a neutral fill, a soft key for the shadow, and the tubes' own light.
    hemi.color.setHex(0xe8eef5);
    hemi.groundColor.setHex(0xa8a8a4);
    hemi.intensity = 0.6;
    sun.color.setHex(0xf4f8ff);
    sun.intensity = 0.7;
  }
  for (const lamp of roomLamps) {
    lamp.color.setHex(room.lit ? 0xf0f6ff : 0xffe9c4);
    lamp.intensity = room.lit ? ROOM_LAMP * 0.6 : LIGHTS[light].headlights ? ROOM_LAMP : 0;
  }
  lamps();
  lights.onclick = (e) => {
    const l = (e.target as Element).closest<HTMLElement>('[data-lamps]')?.dataset.lamps;
    if (!l) return;
    lit = l as 'off' | Beams;
    lamps();
  };
  document.body.append(lights, status);
  const repair = (parts: RepairPart[]) => {
    if (!car || !mesh || !mending) return;
    if (parts.includes('lightBar')) {
      car.lightBarDamage = 0;
      lamps();
    }
    if (parts.includes('lamps')) {
      mesh.refitHeadlights();
      car.lamps = [0, 0];
      lamps();
    }
    if (parts.includes('wheels')) car.wheels.forEach((w) => (w.damage = 0));
    if (parts.includes('body')) {
      car.glass.fill(0);
      healing = 0.9;
    }
    mending = parts.reduce(repairPart, mending);
    // The stands of an end with nothing left to mend are pulled out at once, and it drops onto its springs.
    const up = raised(car.params, mending);
    const kept = stands.filter((s) => up[s.front ? 'front' : 'rear']);
    if (kept.length < stands.length) {
      stands = kept;
      placeStands();
    }
    live = 4;
  };

  // The turntable: spins on its own and follows the mouse while dragging.
  let yaw = 0.7;
  const poseLook = new THREE.Vector3();
  const poseDir = new THREE.Vector3();
  const glideFrom = new THREE.Spherical();
  const glideTo = new THREE.Spherical();
  let pitch = inside ? 0.25 : 0.18;
  let dragging = false;
  let idle = 0;
  const overCar = (e: Event) => !(e.target as Element).closest(
    picker ? '.body, .items, h1, .subtitle, .page-tabs, .keyhint, .aside, .corner, button' : '.panel, .corner',
  );
  const zoomTo = (zoom: number) => {
    manualZoom = THREE.MathUtils.clamp(zoom, 0.8, part ? 5 : 2.5);
    project();
  };
  const wheel = (e: WheelEvent) => {
    if (!beside() || !overCar(e)) return;
    e.preventDefault();
    // Trackpad pinches arrive as Ctrl+wheel in Chromium and Firefox.
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
    zoomTo(frame.zoom * Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)));
  };
  const resetZoom = (e: MouseEvent) => {
    if (!beside() || !overCar(e)) return;
    manualZoom = undefined;
    project();
  };
  // Safari sends trackpad pinches as gesture events. Touchscreen pinches use pointer events below.
  let gestureZoom: number | undefined;
  const gesture = (e: Event) => {
    if (e.type === 'gesturestart') gestureZoom = beside() && overCar(e) && !pointers.size ? frame.zoom : undefined;
    if (gestureZoom === undefined) return;
    e.preventDefault();
    if (e.type === 'gestureend') gestureZoom = undefined;
    else if (beside() && 'scale' in e && typeof e.scale === 'number') zoomTo(gestureZoom * e.scale);
  };
  const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
  const pointers = new Map<number, PointerEvent>();
  const span = () => {
    const [a, b] = pointers.values();
    return Math.max(1, Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY));
  };
  const down = (e: PointerEvent) => {
    if (!overCar(e) || pointers.size >= (beside() ? 2 : 1)) return;
    pointers.set(e.pointerId, e);
    dragging = true;
    menu.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const distance = pointers.size === 2 ? span() : 0;
    pointers.set(e.pointerId, e);
    idle = 0;
    if (distance) {
      zoomTo(frame.zoom * span() / distance);
      return;
    }
    const dx = e.clientX - prev.clientX;
    const dy = e.clientY - prev.clientY;
    yaw -= dx * 0.008;
    poseYaw -= dx * 0.008;
    if (beside() && manualZoom === undefined) project();
    posePitch = Math.min(0.6, Math.max(-0.1, posePitch + dy * 0.004));
    pitch = Math.min(inside ? 0.42 : 0.9, Math.max(inside ? 0.1 : 0.02, pitch + dy * 0.004));
  };
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    dragging = pointers.size > 0;
  };
  menu.addEventListener('pointerdown', down);
  menu.addEventListener('pointermove', move);
  menu.addEventListener('lostpointercapture', up);
  menu.addEventListener('wheel', wheel, { passive: false });
  menu.addEventListener('dblclick', resetZoom);
  for (const type of gestures) menu.addEventListener(type, gesture, { passive: false });
  // The same without a mouse: Q E turn and R F zoom while held, as the gamepad's right stick and triggers do. The
  // showroom listens before the menu on it, which takes every key.
  const held = new Set<string>();
  const key = (e: KeyboardEvent) => void (e.type === 'keydown' && !(e.target instanceof HTMLInputElement) && !isShortcut(e) ? held.add(e.code) : held.delete(e.code));
  const letGo = () => held.clear();
  addEventListener('keydown', key, true);
  addEventListener('keyup', key, true);
  addEventListener('blur', letGo);
  const turnByKeys = (dt: number) => {
    const pad = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
    const stick = (i: number) => { const v = pad?.axes[i] ?? 0; return Math.abs(v) > 0.2 ? v : 0; };
    const on = (code: string) => Number(held.has(code));
    const turn = on('KeyE') - on('KeyQ') + stick(2);
    const tilt = stick(3);
    const zoom = on('KeyR') - on('KeyF') + (pad?.buttons[7]?.value ?? 0) - (pad?.buttons[6]?.value ?? 0);
    if (turn || tilt) {
      poseYaw += turn * dt * 1.6;
      posePitch = Math.min(0.6, Math.max(-0.1, posePitch + tilt * dt * 0.6));
      if (manualZoom === undefined) project();
    }
    if (zoom && beside()) zoomTo(frame.zoom * Math.exp(zoom * dt));
  };

  /** The point the camera circles, in the world. */
  const aimAt = (out: THREE.Vector3) => {
    const aim = part ? PART_VIEWS[part].aim : PICKER_AIM;
    if (typeof aim !== 'string') return out.copy(aim).add(center);
    // The pipe low in the picture, with the car over it.
    if (aim === 'outlet' && mesh?.exhaustTip(out)) return out.setY(out.y + 0.2);
    const wheel = car?.params.wheels.find((w) => w.mount[0] < 0 && w.front === (aim === 'wheel'));
    // Without a pipe to be seen: under the rear bumper.
    return wheel ? out.set(...wheel.mount).add(_a.set(center.x, car!.pos.y, center.z)).add(_b.set(0, 0, aim === 'outlet' ? -0.7 : 0)) : out.copy(center);
  };

  const lastPose = new THREE.Matrix4();
  const lastProjection = new THREE.Matrix4();
  let lastShare = 0;
  // Until then the canvas still has the last picture drawn on it, e.g. the stage just driven (index.html).
  document.body.classList.toggle('room-loading', !roomReady);
  // Compile the room before its first draw too. The car can be assembled in parallel.
  if (!roomReady) void compile(scene).catch(console.error).finally(() => { roomReady = true; });
  let last = performance.now();
  renderer.setAnimationLoop((now: number) => {
    if (!roomReady) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    idle += dt;
    if (live > 0 && car && mesh) {
      live -= dt;
      for (let i = Math.round(dt * 240); i > 0; i--) step(car, stands);
      mesh.update();
      if (lit !== 'off') lamps();
    }
    if (healing > 0 && mesh) {
      healing -= dt;
      if (healing > 0) mesh.heal(Math.exp(-dt * 5));
      else mesh.repair(mending?.lost);
    }
    // Start spinning again a while after release.
    // Slow: a faster spin makes people motion-sick on large screens.
    if (!dragging && !inside && idle > 2) yaw += dt * 0.15;
    const nowPosed = menu.classList.contains('hero') && menu.firstChild !== null;
    const nowPicker = !!menu.querySelector('h1 .car-title') || (menu.classList.contains('carview') && (menu.classList.contains('orbit') || !menu.querySelector('.panel > .body')));
    // A plain side menu shown on hold keeps the camera as it was.
    const nowColumn = menu.classList.contains('orbit');
    if (!(acting && !nowPosed) && (nowPosed !== posed || nowPicker !== picker || nowColumn !== column)) {
      // Before the first car there is only an empty scene: the page opens where its camera belongs.
      if (car) glide();
      posed = nowPosed;
      picker = nowPicker;
      column = nowColumn;
      resize();
    }
    if (posed && picker) turnByKeys(dt);
    if (posed) {
      if (picker) {
        // Orbits the car's middle at a fixed distance, from its front to begin with (car coordinates).
        const a = close ? CLOSE.yaw + poseYaw : pickerYaw();
        const p = (close ? CLOSE.pitch : part ? PART_VIEWS[part].pitch : PICKER_PITCH) + posePitch;
        aimAt(poseLook);
        if (close && car) poseLook.set(center.x - 0.35, center.y + 0.25, center.z + car.params.wheels.find((w) => w.front)!.mount[2]);
        poseDir.set(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p));
      } else {
        poseLook.copy(POSE.look).add(center);
        poseDir.copy(POSE.from).sub(POSE.look).normalize();
      }
      camera.position.copy(poseLook).addScaledVector(poseDir, picker ? poseDistance * (close ? CLOSE.near : PICKER_NEAR) : poseDistance);
      look.copy(poseLook);
      if (close && !bottom.matches) look.y += CLOSE.up;
      // The turntable carries on from here once the page closes.
      yaw = Math.atan2(camera.position.x - center.x, camera.position.z - center.z);
    } else {
      const at = (r: number) => camera.position.set(center.x + Math.sin(yaw) * Math.cos(pitch) * r, center.y + Math.sin(pitch) * r, center.z + Math.cos(yaw) * Math.cos(pitch) * r);
      // Inside, a step in from the nearest wall.
      at(inside ? Math.min(inside.x, inside.z) - 0.8 : 14);
      look.set(center.x, center.y - 0.1, center.z);
    }
    Object.assign(drawn, frame);
    if (gliding > 0) {
      gliding = Math.max(0, gliding - dt);
      const k = THREE.MathUtils.smootherstep(1 - gliding / glideTime, 0, 1);
      // Round the car the shorter way, not straight through it.
      const a = glideFrom.setFromVector3(_a.copy(from.at).sub(center));
      const b = glideTo.setFromVector3(_b.copy(camera.position).sub(center));
      const turn = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
      a.set(THREE.MathUtils.lerp(a.radius, b.radius, k), THREE.MathUtils.lerp(a.phi, b.phi, k), a.theta + turn * k);
      camera.position.setFromSpherical(a).add(center);
      look.lerpVectors(from.look, look, k);
      for (const key of ['fov', 'zoom', 'x', 'y', 'film', 'rise', 'roll'] as const) drawn[key] = THREE.MathUtils.lerp(from.frame[key], frame[key], k);
    }
    camera.lookAt(look);
    camera.rotateZ(drawn.roll);
    camera.fov = drawn.fov;
    camera.zoom = drawn.zoom;
    camera.filmOffset = (drawn.film * camera.getFilmWidth() * 2 * (innerWidth / innerHeight) * Math.tan(THREE.MathUtils.degToRad(drawn.fov / 2))) / drawn.zoom;
    camera.setViewOffset(innerWidth, innerHeight, innerWidth * drawn.x, innerHeight * drawn.y, innerWidth, innerHeight);
    // Give temporal anti-aliasing time to converge, then keep the finished picture.
    // Continuing to jitter a stationary car makes fine edges crawl.
    // While skipping cars the dealer can stay empty across several key presses.
    // Reuse that view until the camera moves or the selected model arrives.
    const empty = place === 'dealer' && away;
    if (posed && (empty || (state === 'ready' && !away)) && live <= 0 && healing <= 0) {
      camera.updateMatrix();
      const share = drawnShare(renderer);
      if (share !== lastShare || !lastPose.equals(camera.matrix) || !lastProjection.equals(camera.projectionMatrix)) {
        stillFrames = 0;
        lastShare = share;
        lastPose.copy(camera.matrix);
        lastProjection.copy(camera.projectionMatrix);
      }
      if (stillFrames >= (empty ? 3 : 32)) {
        if (!empty) warmNext();
        return;
      }
      stillFrames++;
    } else stillFrames = 0;
    updateContactShadow(away ? null : car);
    if (!inside) room.group.rotation.y = yaw;
    room.group.updateMatrixWorld();
    room.group.localToWorld(sun.position.set(5, 10, 6));
    roomLamps.forEach((lamp, i) => room.group.localToWorld(lamp.position.copy(lampsAt[i]!)));
    if (room.roof) room.roof.group.visible = camera.position.y < room.roof.top;
    // A car compiling in the background leaves its target set between its steps (compile above).
    renderer.setRenderTarget(null);
    renderer.setMRT(null);
    // The paint mirrors the room it stands in, as the car does on a stage (main.ts).
    roomMirror.on.value = room.mirror ? 1 : 0;
    if (room.mirror) {
      roomMirror.yaw.value = room.group.rotation.y;
      roomMirror.height.value = room.mirror.height;
      roomMirror.spacing.value = room.mirror.spacing;
      roomMirror.across.value = room.mirror.across;
      roomMirror.offset.value = room.mirror.offset;
      roomMirror.strength.value = room.mirror.strength ?? 1;
    }
    // A room with a mirror of its own replaces the cube in what the paint mirrors (mirroredRoundCar), so it is not drawn there.
    if (!room.mirror) mirrorSurroundings(renderer, scene, sun, camera, mirrorAt.copy(center).setY(center.y + 0.6), holder);
    pipeline.render();
    document.body.classList.remove('room-loading');
  });

  return {
    show,
    repair,
    hold(on) {
      acting = on;
      if (on || !close) return;
      glide();
      close = false;
      manualZoom = undefined;
      project();
    },
    closeUp() {
      glide(CLOSE.glide);
      close = true;
      [poseYaw, posePitch, manualZoom] = [0, 0, CLOSE.zoom];
      project();
    },
    turnTo(view) {
      // On a phone the choices and the card would cover most of it.
      if (bottom.matches) return;
      glide();
      part = view;
      [poseYaw, posePitch, manualZoom] = [0, 0, undefined];
      project();
    },
    keepView() {
      const kept = [poseYaw, posePitch, manualZoom, part] as const;
      return () => {
        if (kept[0] === poseYaw && kept[1] === posePitch && kept[2] === manualZoom && kept[3] === part) return;
        glide();
        [poseYaw, posePitch, manualZoom, part] = kept;
        project();
      };
    },
    lightBar(on, beams = 'off') {
      if (beams !== asked || on !== bar) lit = asked = beams;
      bar = on;
      lamps();
    },
    state: () => state,
    watch(f) {
      changed = f;
    },
    retry: () => retry(),
    close() {
      if (closed) return;
      clearTimeout(browsing);
      slow(false);
      status.remove();
      changing(false);
      request++;
      closed = true;
      document.body.classList.remove('room-loading');
      roomMirror.on.value = 0;
      renderer.setAnimationLoop(null);
      setShowroomActive(false);
      lights.remove();
      camera.updateProjectionMatrix = updateProjectionMatrix;
      camera.position.set(0, 0, 0);
      scene.add(rear);
      for (const spot of spots) spot.intensity = 0;
      holder.clear();
      holder.position.y = 0;

      removeEventListener('resize', resize);
      removeEventListener('keydown', key, true);
      removeEventListener('keyup', key, true);
      removeEventListener('blur', letGo);
      menu.removeEventListener('pointerdown', down);
      menu.removeEventListener('pointermove', move);
      menu.removeEventListener('lostpointercapture', up);
      menu.removeEventListener('wheel', wheel);
      menu.removeEventListener('dblclick', resetZoom);
      for (const type of gestures) menu.removeEventListener(type, gesture);
      stands = [];
      placeStands();
      if (mesh && ![...built.values()].some((b) => b.mesh === mesh)) mesh.dispose();
      if (!roomKey || lite || !built.size) discard(display);
      else {
        parked = display;
        expiry = window.setTimeout(releaseShowroom, KEEP_ROOM_MS);
      }
    },
  };
}

/**
 * The car selector: the car stands on the turntable behind the menu. Returns the chosen car, or null if
 * the player backs out.
 */
export async function pickCar(renderer: THREE.WebGPURenderer, cars: CarModel[], opts: PickOptions = {}): Promise<CarModel | null> {
  const room = opts.room ?? showroom(renderer, opts.dealer ? 'dealer' : { garage: cars.map((m) => m.body) });
  if (opts.dealer) room.lightBar('off');
  // Never the car itself: in the garage the cars compared with are the ones browsed.
  const others = () => (opts.compare ?? []).filter((o) => o !== cars[current]);
  const locked = (m: CarModel) => opts.locked?.(m) ?? false;
  let current = Math.max(0, cars.findIndex((m) => (opts.initial ? m === opts.initial : !locked(m))));
  const drive = opts.testDrive;
  const scroll = { top: drive?.resume?.top ?? 0 };
  let reference: CarModel | undefined;
  /** Not under its own bars, when the garage is browsed to it. */
  const outlined = () => (reference === cars[current] ? undefined : reference);
  const extraOf = (list: CarModel[], m: CarModel, detail = '') => [list.length > 1 ? `${list.indexOf(m) + 1}/${list.length}` : '', detail].filter(Boolean).join(' · ');
  // The card can show power, weight and drivetrain immediately. Simulating the complete
  // performance bars in one idle callback can still block the next key for 80 ms.
  interface CardData {
    params: CarParams;
    rows: Row[];
    steps: ReturnType<typeof carSpecSteps>;
    specs?: CarSpecs;
  }
  const data = new Map<CarModel, CardData>();
  const dataOf = (m: CarModel) => {
    if (!data.has(m)) {
      const params = m.make();
      data.set(m, { params, rows: basicRows(params, basicSpecs(params)), steps: carSpecSteps(params) });
    }
    return data.get(m)!;
  };
  let generation = 0;
  const measure = async (models: CarModel[]) => {
    const id = ++generation;
    for (const m of models) {
      const card = dataOf(m);
      if (card.specs) continue;
      while (!card.specs) {
        await new Promise<void>((done) => setTimeout(done, 0));
        if (id !== generation) return;
        const start = performance.now();
        do {
          const result = card.steps.next();
          if (result.done) {
            card.specs = result.value;
            card.rows = specRows(card.params, result.value);
            break;
          }
        } while (performance.now() - start < 5);
      }
      if (browsing && (m === cars[current] || m === outlined())) {
        const bars = document.querySelector('#menu .panels:not(.out-fwd, .out-back) .car-card .bars');
        if (bars) bars.outerHTML = scores(cars[current]!);
      }
    }
  };
  const rowHtml = (m: CarModel, i: number) => {
    const stock = opts.stock?.(m);
    const r = dataOf(m).rows[i]!;
    return `<tr><th>${r.k}</th><td>${r.full}${stock ? delta(r, dataOf(stock).rows[i]!) : ''}</td></tr>`;
  };
  const equipment = (m: CarModel) => {
    const parts = drive?.parts(m) || t('Standardutrustning', 'Standard equipment');
    const offer = opts.offer?.(m);
    const price = offer ? `<b>${offer.price} · ${offer.balance}${locked(m) ? `<br>${pickLabel(m)}` : ''}</b><br>` : '';
    return `<div class="section"><h2>${t('Fabriksutförande', 'Factory spec')}</h2><div class="blurb">${price}${parts}</div></div>`;
  };
  /** All of the car's values, for Specifikationer. */
  const specsHtml = async (m: CarModel) => {
    const stock = opts.stock?.(m);
    await measure(stock ? [m, stock] : [m]);
    return `<div class="blurb">${m.blurb[lang]}</div>${drive ? equipment(m) : ''}${starHtml(dataOf(m).specs!, stock && dataOf(stock).specs!)}<table class="specs car-specs">${dataOf(m).rows.map((_, i) => rowHtml(m, i)).join('')}</table>`;
  };
  const dealer = !!opts.dealer;
  const specifications = t('Specifikationer', 'Specifications');
  const scores = (m: CarModel) => {
    const ref = outlined();
    const specs = ref && dataOf(ref).specs;
    return barsHtml(dataOf(m).specs, ref && specs ? { name: ref.make().name, specs } : undefined);
  };
  const bodyHtml = (m: CarModel) => {
    // Power, weight and drivetrain; the text last: it differs in length, and above them it would move the rows from car to car.
    // .more folds away on small screens so the car shows above the panel.
    return `<div class="car-card${dealer ? ' dealer-card' : ''}">${opts.plaque?.(m) ?? ''}<div class="more">${scores(m)}<table class="specs car-specs">${[0, 2, 4].map((i) => rowHtml(m, i)).join('')}</table>${opts.shortcuts ? '' : `<div class="blurb">${m.blurb[lang]}</div>`}</div>${DETAILS}</div>`;
  };
  /** The page's heading as in a stage's: the picker's title (and its subtitle, e.g. the wallet) small, over the car's name with arrows. */
  const headingHtml = (m: CarModel) => {
    const badge = opts.badge?.(m);
    const arrow = (d: -1 | 1) => stepArrow('data-step', d);
    const name = `${m.make().name}${locked(m) ? LOCK_ICON : ''}${badge ? `<i class="badge">${badge}</i>` : ''}`;
    const offer = opts.offer?.(m);
    const price = offer ? `<span class="cash"><small>${t('Pris', 'Price')}</small><b>${offer.price}</b></span>` : '';
    const sub = (opts.subtitle?.() ?? '') + price;
    return `<small class="rally">${opts.title ?? t('Välj bil', 'Choose car')}</small>${sub ? `<span class="car-cash">${sub}</span>` : ''}<span class="car-title leg-nav${dealer || opts.shortcuts ? ' showroom-title' : ''}">${cars.length > 1 ? arrow(-1) : ''}${name}${cars.length > 1 ? arrow(1) : ''}</span>`;
  };
  const headingNodes = (m: CarModel) => [...new DOMParser().parseFromString(headingHtml(m), 'text/html').body.childNodes];
  /** Changes the panel (its text, or folding the details) with a smooth transition to the new height. */
  const reflow = (change: (body: Element, panel: HTMLElement) => void) => {
    const body = document.querySelector('#menu .body');
    const panel = body?.closest<HTMLElement>('.panel');
    if (!body || !panel) return;
    // Measured mid-animation if you browse quickly.
    const from = panel.offsetHeight;
    panel.getAnimations().forEach((a) => a.cancel());
    change(body, panel);
    const to = panel.offsetHeight;
    // Hide overflow while it runs: the new content overflows the shorter height and would flash a scrollbar.
    if (from !== to) panel.animate({ height: [`${from}px`, `${to}px`], overflow: ['hidden', 'hidden'] }, { duration: 200, easing: 'ease-out' });
  };
  const render = () => {
    reflow((body) => (body.innerHTML = bodyHtml(cars[current]!)));
    renderHeading();
  };
  const renderHeading = () => {
    const m = cars[current]!;
    document.querySelector('#menu h1')?.replaceChildren(...headingNodes(m));
    const sub = document.querySelector('#menu .subtitle');
    if (sub) sub.innerHTML = extraOf(cars, m, opts.detail?.(m));
  };
  const pickLabel = (m: CarModel) => (locked(m) ? ((typeof opts.lockedLabel === 'function' ? opts.lockedLabel(m) : opts.lockedLabel) ?? t('Lås upp i Karriär-läget', 'Unlock in career mode')) : (opts.action?.label ?? opts.pickLabel ?? t('Kör', 'Drive')));
  const actionLabel = (m: CarModel) => {
    const offer = opts.offer?.(m);
    const label = pickLabel(m);
    if (!offer) return label;
    if (locked(m)) return `${t('Låst', 'Locked')} · ${offer.price}<span class="note">${offer.balance}<br>${label}</span>`;
    if (room.state() === 'failed') return t('Försök igen', 'Try again');
    return `${label} · ${offer.price}<span class="note${offer.short ? ' behind' : ''}">${offer.balance}</span>`;
  };
  const driveLabel = t('Provkör gratis', 'Free test drive');
  const driveDetail = (m: CarModel) => locked(m) ? undefined : t('Fabriksutförande', 'Factory spec');
  /** An only car to compare with is named at once, as there is no other to choose. */
  const compareRow = () => {
    const list = others();
    const ref = outlined();
    return { label: `${t('Jämför', 'Compare')}${list.length === 1 ? ` ${list[0]!.make().name}` : ''}`, detail: ref && list.length > 1 ? stepValue(ref.make().name) : undefined };
  };
  /** The car's own page is up, whose choices follow the car browsed to. */
  let browsing = false;
  const drawPick = () => {
    if (!browsing) return;
    const m = cars[current]!;
    // The previous page can still be mounted during a transition or with reduced motion.
    const buttons = [...document.querySelectorAll('#menu .panels:not(.out-fwd, .out-back) .items > button')];
    if (others().length) {
      const { label, detail } = compareRow();
      buttons[0]!.innerHTML = `<span>${label}</span>${detail ? `<small>${detail}</small>` : ''}`;
    }
    if (drive) {
      const test = buttons.at(-2);
      test?.classList.toggle('locked', locked(m));
      if (test) test.innerHTML = `<span>${driveLabel}${locked(m) ? LOCK_ICON : ''}</span>${locked(m) ? '' : `<small>${driveDetail(m)}</small>`}`;
    }
    // The last choice; Tillbaka is beside the heading.
    const btn = buttons.at(-1);
    if (btn?.classList.contains('flipped')) return;
    btn?.classList.toggle('locked', locked(m));
    if (btn) btn.innerHTML = `<span>${actionLabel(m)}${locked(m) ? LOCK_ICON : ''}</span>`;
  };
  /** At the dealer nothing is bought before the car itself is seen; choosing one that failed fetches it again. */
  const waiting = () => {
    if (!dealer || room.state() === 'ready') return false;
    if (room.state() === 'failed') room.retry();
    return t('Laddar bil…', 'Loading car…');
  };
  if (dealer) room.watch(drawPick);
  const stopWatching = opts.watchOffer?.(() => {
    if (!browsing) return;
    renderHeading();
    drawPick();
  });
  let shown: CarModel | null = null;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const show = (m: CarModel, direction = 1) => {
    if (m === shown) return;
    shown = m;
    opts.onShow?.(m);
    const neighbours: CarModel[] = [];
    if (!lite && !saveData && cars.length > 1) {
      neighbours.push(cars[(current + direction + cars.length) % cars.length]!);
      if (cars.length > 2) neighbours.push(cars[(current - direction + cars.length) % cars.length]!);
    }
    const ref = outlined();
    const specs = ref ? [m, ref, ...neighbours] : [m, ...neighbours];
    const stock = opts.stock?.(m);
    if (stock) specs.push(stock);
    void measure(specs);
    room.show(m, null, neighbours);
    render();
    drawPick();
  };
  show(cars[current]!);

  const menu = document.getElementById('menu')!;
  const step = (d: number) => {
    // While the buy row is flipped for confirmation the car stays still: ← → chooses Ja/Nej.
    if (menu.querySelector('button.flipped')) return;
    moveClick();
    current = (current + d + cars.length) % cars.length;
    show(cars[current]!, d);
  };
  const click = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-step], [data-details]');
    if (el?.dataset.details !== undefined) reflow((_, panel) => panel.classList.toggle('open'));
    // The arrows in the Jämför row are the row's own.
    if (el?.dataset.step && !el.closest('button')) step(Number(el.dataset.step));
  };
  menu.addEventListener('click', click);

  let pick: 'pick' | 'compare' | 'back' | 'specs' | 'history' | 'drive' | number;
  let focus: typeof pick = drive?.resume ? 'drive' : 'pick';
  /** Which way the Jämför row goes: on with Enter, either way with ← → and its arrows. */
  let compareStep: 1 | -1 = 1;
  for (;;) {
    const page: Promise<typeof pick> = showMenu<typeof pick>({
      title: headingHtml(cars[current]!),
      subtitle: extraOf(cars, cars[current]!, opts.detail?.(cars[current]!)),
      side: true,
      // Over the car, seen as in the class pictures (showroom's POSE).
      hero: true,
      stepper: cars.length > 1 ? { label: t('byter bil', 'changes car'), step } : undefined,
      body: bodyHtml(cars[current]!),
      // Stacked: ← → are for browsing the cars, and for the Jämför row's value while it is highlighted. Köp, the last of them, is where it opens.
      items: [
        ...(others().length ? [{ ...compareRow(), step: (d: 1 | -1) => (compareStep = d), value: 'compare' as const }] : []),
        { label: specifications, value: 'specs' },
        ...(opts.history ? [{ label: t('Bilens historia', 'Car history'), value: 'history' as const }] : []),
        ...(drive ? [{ label: driveLabel, detail: driveDetail(cars[current]!), value: 'drive' as const, locked: locked(cars[current]!), denied: () => locked(cars[current]!) ? pickLabel(cars[current]!) : waiting() }] : []),
        ...(opts.shortcuts ?? []).map(({ label }, value) => ({ label, value })),
        { label: actionLabel(cars[current]!), value: 'pick', locked: locked(cars[current]!), denied: () => (locked(cars[current]!) ? pickLabel(cars[current]!) : waiting()) || (opts.action?.denied?.(cars[current]!) ?? false), confirm: opts.action?.confirm && (() => opts.action!.confirm!(cars[current]!)) },
        backItem('back'),
      ],
      initial: focus,
      onUnflip: dealer ? drawPick : undefined,
      scroll: drive && scroll,
      still: focus === 'compare',
      cancel: 'back',
    });
    // The card itself can scroll separately from the choices, and folds on narrow screens.
    const card = menu.querySelector<HTMLElement>('.body');
    const panel = card?.closest('.panel');
    let cardTop = 0;
    if (drive && card) {
      if (focus === 'drive' && drive.resume) {
        panel?.classList.toggle('open', drive.resume.details);
        card.scrollTop = drive.resume.cardTop;
      }
      cardTop = card.scrollTop;
      card.onscroll = () => { cardTop = card.scrollTop; };
    }
    browsing = true;
    pick = await page;
    browsing = false;
    focus = typeof pick === 'number' || pick === 'history' || pick === 'specs' || pick === 'compare' ? pick : 'pick';
    if (pick === 'history') {
      await opts.history!(cars[current]!);
      continue;
    }
    if (pick === 'specs') {
      const m = cars[current]!;
      await showMenu({
        title: `<small class="rally">${specifications}</small><span class="car-title">${m.make().name}</span>`,
        subtitle: opts.detail?.(m),
        side: true,
        hero: true,
        body: `<div class="car-card">${await specsHtml(m)}</div>`,
        items: [backItem(false)],
        cancel: false,
      });
      continue;
    }
    if (pick === 'compare') {
      const list = others();
      const ref = outlined();
      // On to the next car; an only one is shown and hidden.
      reference = !ref ? list[0] : list.length > 1 ? list[(list.indexOf(ref) + compareStep + list.length) % list.length] : undefined;
      compareStep = 1;
      if (reference) void measure([cars[current]!, reference]);
      continue;
    }
    if (pick === 'drive') {
      drive!.start(cars[current]!, { top: scroll.top, details: !!panel?.classList.contains('open'), cardTop });
      break;
    }
    if (pick === 'back' || !opts.action) break;
    // The car you browsed to, not the one shown when the menu opened.
    const m = cars[current]!;
    room.hold(true);
    const action = typeof pick === 'number' ? opts.shortcuts![pick]! : opts.action;
    const close = await action.run(m, room, () => {
      room.closeUp();
      // Goes with the menu it is in.
      const plate = nameplate(team(m.body), m.make().name);
      plate.classList.add('nameplate');
      menu.append(plate);
    }).finally(() => room.hold(false));
    if (close) break;
    data.clear();
    shown = null;
    show(m);
  }

  generation++;
  stopWatching?.();
  if (!opts.room) room.close();
  menu.removeEventListener('click', click);
  return pick === 'back' ? null : cars[current]!;
}
