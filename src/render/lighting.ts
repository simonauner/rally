import * as THREE from 'three/webgpu';
import { Fn, Loop, float, getViewPosition, uv, cameraPosition, cos, cubeTexture, dot, faceDirection, fog, fract, max, mix, mx_fractal_noise_float, normalView, positionLocal, positionView, positionViewDirection, positionWorld, rangeFogFactor, renderGroup, select, sin, smoothstep, time, uniform, vec3, vec4 } from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { LAMP_BROKEN, type Car } from '../physics/car';
import type { Light } from '../physics/stage';
import { lite, SHADOW_SIZE } from '../quality';
import { sunColor, sunDisc, sunStrength } from './sunRays';

interface LightPreset {
  sky: number;
  fog: [near: number, far: number];
  hemi: [sky: number, ground: number, intensity: number];
  sun: [color: number, intensity: number];
  /** Sun position relative to the car; a low sun gives long shadows. */
  sunOffset: [number, number, number];
  headlights: boolean;
  /** Bloom strength around the lamps' lenses; only the dark makes them glow out into the picture. */
  bloom: number;
  /** The whole picture's colour cast and saturation (1 = unchanged), so each time of day has one mood. */
  grade: [r: number, g: number, b: number, saturation: number];
  /** What the sky and the haze turn to towards a low sun, and how much (0–1); away from it they keep `sky`. */
  sunward: [color: number, amount: number];
  /** How strongly the sun shines into the picture when the camera faces it (render/sunRays.ts); a low sun most. */
  rays: number;
}

/**
 * Lighting per time of day. Day has a warm sun a third of the way up, so the forest shades most of the road and the
 * light comes in between the trunks, and a cooler, weaker sky to light the shade; the rest are darker with a lower sun.
 */
export const LIGHTS: Record<Light, LightPreset> = {
  day: { sky: 0xcfe3ee, fog: [120, 520], hemi: [0xc8d8f2, 0x6c6a54, 0.95], sun: [0xffdcaa, 2.5], sunOffset: [58, 30, -35], headlights: false, bloom: 0, grade: [1.03, 1, 0.95, 0.9], sunward: [0xfff0d8, 0.5], rays: 0.5 },
  dawn: { sky: 0xe8c3a8, fog: [80, 380], hemi: [0xd8ced2, 0x625050, 0.9], sun: [0xffb47a, 1.7], sunOffset: [70, 16, 40], headlights: true, bloom: 0.4, grade: [1.15, 1, 0.78, 1.1], sunward: [0xffc890, 0.5], rays: 0.2 },
  // The sun a few degrees up: its own light is orange, never pink, and what it doesn't reach is lit by a blue-grey sky.
  dusk: { sky: 0x66708c, fog: [50, 260], hemi: [0x8490b4, 0x3a322e, 0.4], sun: [0xffa654, 1], sunOffset: [-70, 10, 30], headlights: true, bloom: 0.7, grade: [1.02, 0.97, 0.98, 0.95], sunward: [0xf09a58, 0.85], rays: 0.3 },
  night: { sky: 0x020306, fog: [20, 140], hemi: [0x34406c, 0x0c0c14, 0.008], sun: [0x9fb3ff, 0.01], sunOffset: [30, 60, 40], headlights: true, bloom: 1, grade: [0.9, 0.96, 1.1, 0.75], sunward: [0x020306, 0], rays: 0 },
};

/** Unlit lines on the car (shut lines) dim with the ambient light, or they glow at night. 1 = day. */
export const ambientLevel = uniform(1).setGroup(renderGroup);
/**
 * The sky's colour from the light (applyLight) and then the weather (applyWeather), also for what reflects it. This and
 * the rest of the fog's uniforms are in the render group: three.js doesn't send others to objects that stand still.
 */
export const skyTone = uniform(new THREE.Color()).setGroup(renderGroup);

/** Towards the scene's shadow-casting sun (every scene adds it directly). */
export const sunDirection = uniform(new THREE.Vector3(0, 1, 0)).setGroup(renderGroup).onRenderUpdate(({ scene }, self) => {
  const sun = scene?.children.find((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight && o.castShadow);
  return sun ? self.value.subVectors(sun.position, sun.target.position).normalize() : undefined;
});
/** The preset's `sunward`, from the light (applyLight) and then the weather (applyWeather). */
const sunwardColor = uniform(new THREE.Color()).setGroup(renderGroup);
export const sunwardAmount = uniform(0).setGroup(renderGroup);

/** Height of the volumetric fog in dips, set by applyWeather. */
export const NO_FOG_LAYER = -1e6;
export const fogLevel = uniform(NO_FOG_LAYER).setGroup(renderGroup);
/** How much of the sky the clouds cover, 0 (a clear day's scattered clouds) to 1 (overcast); from the weather (applyWeather). */
export const cloudiness = uniform(0).setGroup(renderGroup);

/** The sky's colour looking `way` (world, normalised), warmer towards a low sun: also for what mirrors it. */
export const skyAt = (way: THREE.Node<'vec3'>) => {
  // A wide lobe round the sun, lower than it is broad, as the warm light lies along the horizon.
  const near = way.dot(sunDirection).max(0).pow(4).mul(way.y.max(0).mul(-2.5).exp());
  const sky = mix(skyTone, sunwardColor, near.mul(sunwardAmount));
  // The haze also glows towards the sun at any height, as lit air does.
  return sky.add(sunColor.mul(sunStrength).mul(way.dot(sunDirection).max(0).pow(4)).mul(0.16));
};

/**
 * The sky looking `way`: the haze's colour at the horizon, deeper upwards, under drifting clouds that
 * are lit by the day, brightest round the sun, and close into one grey cover with `cloudiness`.
 */
function cloudySky(way: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const haze = skyAt(way);
  const up = way.y.max(0);
  const open = mix(haze, haze.mul(vec3(0.4, 0.58, 0.9)), up.pow(0.6).mul(cloudiness.oneMinus()));
  // The clouds lie on a flat layer overhead, so they crowd together towards the horizon.
  const over = way.xz.div(up.add(0.18)).mul(0.55).add(time.mul(0.003));
  const puff = mx_fractal_noise_float(vec3(over, time.mul(0.002)), 5, 2.1, 0.55);
  const cover = smoothstep(mix(0.0, -1.2, cloudiness), mix(0.5, -0.5, cloudiness), puff).mul(smoothstep(0.02, 0.2, way.y));
  // Lit white by the day and dark at night; thick ones are darker in the middle, and all of them glow towards the sun.
  const lit = mix(mix(haze, vec3(ambientLevel.min(1)), 0.85), haze, cloudiness).mul(smoothstep(0.2, 1.1, puff).mul(-0.28).add(1));
  const glow = sunColor.mul(sunStrength).mul(way.dot(sunDirection).max(0).pow(8)).mul(0.5);
  return mix(open, lit.add(glow), cover);
}

/** How much forest stands round the car, 0 (open ground) to 1 (trees on both sides); main.ts follows the stage with it. */
export const canopy = uniform(0.5).setGroup(renderGroup);

/**
 * What a mirror shows looking `way` (world, normalised): the sky with its clouds above a ragged
 * treeline as high as the forest round the car stands close (`canopy`), the forest below it as trunks and crowns, lit on the side the sun shines at
 * and dark against it, and under the horizon the ground.
 * shortcut: the same forest everywhere, also on open ground; render a cube map at the car (three's CubeCamera) to show what is really there.
 */
function mirroredAt(way: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const treeline = mix(0.14, 0.62, canopy);
  const ragged = way.y.add(mx_fractal_noise_float(way.mul(vec3(6, 1, 6)), 3).mul(0.12));
  // Round the horizon the forest is columns, light crowns between dark gaps, more so lower down where the trunks stand.
  const round = way.xz.normalize();
  const columns = mx_fractal_noise_float(vec3(round.mul(9), way.y.mul(1.5)), 2).mul(0.5).add(1);
  const facingSun = round.dot(sunDirection.xz.normalize()).negate().mul(0.5).add(0.5);
  const lit = sunColor.mul(sunStrength).mul(facingSun.pow(2)).mul(way.y.div(treeline).clamp(0, 1)).mul(1.6);
  const forest = vec3(0.15, 0.2, 0.12).mul(lit.add(skyTone)).mul(columns);
  const ground = vec3(0.3, 0.28, 0.24).mul(skyTone);
  const below = mix(ground, forest, smoothstep(-0.06, 0.03, way.y));
  return mix(below, cloudySky(vec3(way.x, way.y.max(0.02), way.z).normalize()), smoothstep(treeline.sub(0.04), treeline.add(0.04), ragged));
}

/** What stands round the car, drawn by mirrorSurroundings from the car's middle: sharp at level 0, blurred in its mipmaps. */
const surroundings = new THREE.CubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const surroundingsCamera = new THREE.CubeCamera(0.3, 150, surroundings);
/** Where a side is drawn before it is copied in: the wheels mirror the cube too, and nothing may be drawn into what it reads. */
const sideDrawn = new THREE.RenderTarget(256, 256, { type: THREE.HalfFloatType });
const sidePlace = new THREE.Vector3();
/** Which cascades' shadow maps are asked for this frame, kept while the cube is drawn. */
const due: boolean[] = [];
/** 1 once all six sides of `surroundings` are drawn; until then, and where nothing draws them, the car and the wet road mirror `mirroredAt`. */
const surrounded = uniform(0).setGroup(renderGroup);
/** How many frames ago each side was drawn. */
const ages = [Infinity, Infinity, Infinity, Infinity, Infinity, Infinity];
const sideFaces = new THREE.Vector3();
const lookingAt = new THREE.Vector3();

/**
 * The side to draw next: the oldest, counting the ones upwards and ahead of `camera` up to four times as old as the others.
 * A steep rear window mirrors what is above the car and a flat one what is ahead, sharply, so there an old picture stutters.
 */
function nextSide(camera: THREE.Camera): number {
  camera.getWorldDirection(lookingAt);
  let next = 0;
  let most = 0;
  surroundingsCamera.children.forEach((c, i) => {
    c.getWorldDirection(sideFaces);
    const overdue = ++ages[i]! * Math.max(0.25, sideFaces.y, sideFaces.dot(lookingAt));
    if (overdue > most) [next, most] = [i, overdue];
  });
  ages[next] = 0;
  return next;
}

/** The layer of what the surroundings cube leaves out; the camera that draws the stage enables it (`mirrorless`). */
const MIRRORLESS = 1;
/**
 * Leaves `o` and what it holds out of the surroundings cube: rain, dust and sparks are specks in a 256-pixel picture that
 * the paint blurs away, and rain alone is thousands of quads to draw again every frame. The camera must `layers.enable(MIRRORLESS)`.
 */
export function mirrorless<T extends THREE.Object3D>(o: T, camera: THREE.Camera): T {
  o.traverse((x) => x.layers.set(MIRRORLESS));
  camera.layers.enable(MIRRORLESS);
  return o;
}

/**
 * The reflection map of a room the car is shown in (carSelect.ts): grey walls and floor, and strip lights across the
 * ceiling, mirrored by direction as `mirroredAt` is. Drawn instead of the cube there, as the strips would be a few pixels
 * wide in it and lost in the paint's blur. `yaw` is the room's turn, `across` 1 where the rows are spaced along z.
 */
export const roomMirror = { on: uniform(0).setGroup(renderGroup), yaw: uniform(0).setGroup(renderGroup), height: uniform(2).setGroup(renderGroup), spacing: uniform(2).setGroup(renderGroup), across: uniform(1).setGroup(renderGroup), offset: uniform(0).setGroup(renderGroup), strength: uniform(1).setGroup(renderGroup) };
function roomAt(way: THREE.Node<'vec3'>, blur: THREE.Node<'float'>): THREE.Node<'vec3'> {
  const [c, s] = [cos(roomMirror.yaw), sin(roomMirror.yaw)];
  const local = vec3(way.x.mul(c).sub(way.z.mul(s)), way.y, way.x.mul(s).add(way.z.mul(c)));
  const up = local.y;
  const onCeiling = local.xz.mul(roomMirror.height.div(up.max(0.05)));
  const across = select(roomMirror.across.greaterThan(0.5), onCeiling.y, onCeiling.x);
  const away = fract(across.sub(roomMirror.offset).div(roomMirror.spacing).add(0.5)).sub(0.5).abs().mul(roomMirror.spacing);
  const soft = blur.mul(0.06).add(0.04);
  const strip = smoothstep(soft.add(0.12), 0.12, away);
  const ceiling = smoothstep(0.2, 0.55, up);
  const reach = smoothstep(9, 4, onCeiling.length());
  const walls = mix(vec3(0.05, 0.05, 0.055), vec3(0.28, 0.29, 0.3), smoothstep(-0.05, 0.05, up));
  return mix(walls, vec3(0.12, 0.12, 0.12), ceiling).add(vec3(1, 0.97, 0.9).mul(strip.mul(ceiling).mul(reach).mul(roomMirror.strength).mul(4)));
}

/** What the car's paint and glass, and the wet road round it, mirror looking `way`, `blur` mipmap levels out of focus (0: sharp). */
export const mirroredRoundCar = (way: THREE.Node<'vec3'>, blur: THREE.Node<'float'>): THREE.Node<'vec3'> =>
  mix(mix(mirroredAt(way), cubeTexture(surroundings.texture, way).level(blur).rgb, surrounded), roomAt(way, blur), roomMirror.on);

/**
 * Draws one more side of what stands round `at` (the car's middle) for its paint and glass to mirror, with `hidden`
 * (the car and what has fallen off it) out of the picture: drawn there, a part that comes off would need shaders of its
 * own, which froze the game for a second and a half at the first hit. Six calls make it whole; then the sides `camera`
 * (the one the car is seen by) sees most of in the car are drawn more often (`nextSide`).
 * shortcut: mirrored as if it all stood far off, and a side is some frames old (about three upwards and ahead, twelve elsewhere), so what is near sits a little out of place at speed; correct for the distance (a box round the car) if it shows.
 * shortcut: the shadows are the ones fitted to the driver's view, so some of what the driver cannot see is sunlit in the mirror; nothing to upgrade to short of a shadow map of its own.
 */
export function mirrorSurroundings(renderer: THREE.WebGPURenderer, scene: THREE.Scene, sun: THREE.DirectionalLight, camera: THREE.Camera, at: THREE.Vector3, ...hidden: THREE.Object3D[]) {
  if (surroundingsCamera.coordinateSystem !== renderer.coordinateSystem) {
    surroundingsCamera.coordinateSystem = renderer.coordinateSystem;
    surroundingsCamera.updateCoordinateSystem();
  }
  surroundingsCamera.position.copy(at);
  surroundingsCamera.updateMatrixWorld();
  const first = ages.every((age) => age === Infinity);
  const side = nextSide(camera);
  // The cascades' shadow maps are drawn anew for every camera that looks, which would be the whole forest once more;
  // what cascadedShadows has asked for this frame waits for the picture. A sun of one shadow map (the car screens') has none.
  const cascades = (sun.shadow as unknown as { shadowNode?: CSMShadowNode }).shadowNode?.lights ?? [];
  cascades.forEach((light, i) => {
    due[i] = light.shadow!.needsUpdate;
    light.shadow!.needsUpdate = false;
  });
  for (const o of hidden) o.visible = false;
  const target = renderer.getRenderTarget();
  // The cube has no texture to copy into until something is drawn to it.
  if (first) {
    renderer.setRenderTarget(surroundings, 0);
    renderer.clear();
  }
  renderer.setRenderTarget(sideDrawn);
  renderer.render(scene, surroundingsCamera.children[side] as THREE.Camera);
  renderer.setRenderTarget(target);
  renderer.copyTextureToTexture(sideDrawn.texture, surroundings.texture, null, sidePlace.set(0, 0, side));
  for (const o of hidden) o.visible = true;
  cascades.forEach((light, i) => (light.shadow!.needsUpdate = due[i]!));
  if (ages.every(Number.isFinite)) surrounded.value = 1;
}

/** Draws `scene`'s sky, and the fog in the same colours, warmer towards a low sun. Call once; the light and weather set the rest. */
export function sunwardSky(scene: THREE.Scene) {
  // The sky is drawn on a sphere round the origin, whatever the camera's place.
  scene.backgroundNode = cloudySky(positionLocal.normalize());
  const amount = fogAmount();
  // Fog dims what it hides before it hides it (extinction runs ahead of in-scattering), so a dark tree half way into it is
  // darker than the fog, not frosted; at 0 and 1 the colour is the sky's, so the horizon has no seam.
  const dimmed = amount.mul(amount.oneMinus()).mul(MID_DIM * 4).oneMinus();
  scene.fogNode = fog(skyAt(positionWorld.sub(cameraPosition).normalize()).mul(dimmed), amount);
}

const fogReach = (end: 'near' | 'far') => uniform(1).setGroup(renderGroup).onRenderUpdate(({ scene: s }) => (s?.fog as THREE.Fog | null | undefined)?.[end]);
const [fogNear, fogFar] = [fogReach('near'), fogReach('far')];
/** From the weather (applyWeather): how thick the fog is per metre in the open, or 0 for the preset's fog from `near` to `far`. */
export const mistDensity = uniform(0).setGroup(renderGroup);
/** 1 = thins out evenly, 2 = clear close up and closing in fast (as real fog does). */
export const mistPower = uniform(1).setGroup(renderGroup);
/** How much thicker the mist is among trees: 1 + this × `canopy`. */
const FOREST_MIST = 0.2;
/** How much darker than the sky the fog's colour is half way in, 0–1. */
const MID_DIM = 0.3;

/** Distance haze for weather without full volumetric fog. */
export function fogAmount(): THREE.Node<'float'> {
  const dist = positionWorld.distance(cameraPosition);
  // The air also hazes what is near a little, more with every metre, as far as the fog reaches.
  const hazed = max(rangeFogFactor(fogNear, fogFar), dist.div(fogFar).mul(-0.8).exp().oneMinus());
  // Mist thins out exponentially and lies thicker among trees, and its last stretch before `far` closes in on the fog's colour, so nothing is cut off sharply where the tiles end.
  const air = dist.mul(mistDensity.mul(canopy.mul(FOREST_MIST).add(1))).pow(mistPower).negate().exp().oneMinus();
  const misted = air.add(smoothstep(0.64, 1, dist.div(fogFar)).mul(air.oneMinus()));
  return select(mistDensity.greaterThan(0), misted, hazed);
}

/** How much a surface mirrors (Schlick): `f0` looking straight at it, nearly everything along it. */
export const schlick = (f0: number, normal: THREE.Node<'vec3'> = normalView): THREE.Node<'float'> => positionViewDirection.dot(normal).clamp(0, 1).oneMinus().pow(5).mul(1 - f0).add(f0);

/** The colour grade's cast and saturation, from the light (applyLight) and then the weather (applyWeather). */
export const gradeTint = uniform(new THREE.Color(1, 1, 1));
export const gradeSaturation = uniform(1);

const LUMA = vec3(0.2126, 0.7152, 0.0722);

/** The colour that comes out of `graded` as `c`, for what should look the same in every light and weather. */
export function ungraded(c: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const uncast = c.div(vec3(gradeTint.r, gradeTint.g, gradeTint.b));
  const luma = vec3(dot(uncast, LUMA));
  return uncast.sub(luma).div(gradeSaturation).add(luma);
}

/** A stage's picture in its grade: saturation around the luminance, then the colour cast. */
export function graded(picture: THREE.Node<'vec4'>): THREE.Node<'vec4'> {
  const luma = vec3(dot(picture.rgb, LUMA));
  return vec4(mix(luma, picture.rgb, gradeSaturation).mul(gradeTint), picture.a);
}

export function applyLight(scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, preset: LightPreset) {
  gradeTint.value.setRGB(preset.grade[0], preset.grade[1], preset.grade[2]);
  gradeSaturation.value = preset.grade[3];
  sunColor.value.setHex(preset.sun[0]);
  sunStrength.value = preset.rays;
  sunDisc.value = preset.rays > 0 ? 1 : 0;
  sunwardColor.value.setHex(preset.sunward[0]);
  sunwardAmount.value = preset.sunward[1];
  scene.background = new THREE.Color(preset.sky);
  skyTone.value.setHex(preset.sky);
  scene.fog = new THREE.Fog(preset.sky, ...preset.fog);
  hemi.color.setHex(preset.hemi[0]);
  hemi.groundColor.setHex(preset.hemi[1]);
  hemi.intensity = preset.hemi[2];
  ambientLevel.value = preset.hemi[2] / LIGHTS.day.hemi[2];
  sun.color.setHex(preset.sun[0]);
  sun.intensity = preset.sun[1];
}

/** Under this the sun is off but for a trace of moonlight: its shadows are not drawn (`cascadedShadows`), and the weather's `sunlit` is 0. */
export const SUN_OFF = 0.1;

/** View depths where each shadow cascade ends, in metres; the last one fades out towards its end. Lite: shadows end sooner. */
const CASCADE_ENDS = lite ? [20, 80] : [20, 60, 200];
/** The widest vertical field of view any camera uses (main.ts). */
const WIDEST_FOV = 75;

/**
 * Cascaded shadows: one shadow map per slice of the view, sharp near the camera and coarse far off.
 * Returns a function to call every frame, which says which cascades are drawn this frame (the nearest every frame, the
 * next every second, the farthest every third, none while the sun is off) and refits them when the window's shape changes.
 * shortcut: a farther cascade's map and its matrix are both up to two frames old, so what it shows lags the world by that
 * much (a moving shadow far off); draw every cascade every frame if that shows.
 */
export function cascadedShadows(sun: THREE.DirectionalLight, camera: THREE.PerspectiveCamera): () => void {
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  // The far slices are hundreds of metres deep along the light. The bias is a fraction of that depth (about 6 cm
  // in the nearest cascade; the node scales it up for the farther ones).
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 1000;
  sun.shadow.bias = -0.00006;
  const csm = new CSMShadowNode(sun, {
    cascades: CASCADE_ENDS.length,
    maxFar: CASCADE_ENDS.at(-1),
    mode: 'custom',
    // How far towards the sun a tree may stand and still cast into a slice.
    lightMargin: 100,
    customSplitsCallback: (_count, _near, far, breaks) => breaks.push(...CASCADE_ENDS.map((end) => end / far)),
  });
  csm.fade = true;
  Object.assign(sun.shadow, { shadowNode: csm });

  let fittedAspect = 0;
  let frame = 0;
  return () => {
    // The cascades are made at the first render, which draws them all. A map is drawn when this says so, never by itself.
    // At night (the sun's strength is set before the first frame) the maps keep that first picture: a trace of moonlight shows no shadow.
    const lit = sun.intensity >= SUN_OFF;
    csm.lights.forEach((light, i) => {
      light.shadow!.autoUpdate = false;
      light.shadow!.needsUpdate = lit && frame % (i + 1) === 0;
    });
    frame++;
    // The node has no camera before the first render.
    if (!csm.camera || camera.aspect === fittedAspect) return;
    fittedAspect = camera.aspect;
    // Fitted to the widest view, so the shadow texels don't change size (and shimmer) as the view widens with speed.
    const fov = camera.fov;
    camera.fov = WIDEST_FOV;
    csm.updateFrustums();
    camera.fov = fov;
    camera.updateProjectionMatrix();
  };
}

/**
 * The sun's light for the second cascade (20 m out to its end), which has a shadow map of its own: what the light
 * shafts are marched through.
 * shortcut: three makes the cascades' lights at the first render, in its private _init, so this calls it early; give the shafts a shadow map of their own if that breaks.
 */
export function shaftLight(sun: THREE.DirectionalLight, camera: THREE.PerspectiveCamera, renderer: THREE.WebGPURenderer): THREE.DirectionalLight {
  const csm = (sun.shadow as unknown as { shadowNode: CSMShadowNode & { _init(at: { camera: THREE.Camera; renderer: THREE.Renderer }): void } }).shadowNode;
  if (!csm.lights.length) csm._init({ camera, renderer });
  // The cascade's own light doesn't say what kind it is, which the shafts ask.
  return Object.create(csm.lights[1]!, { isDirectionalLight: { value: true } }) as THREE.DirectionalLight;
}

/** Lamp positions in the car's local coordinates (x = left). */
const LAMP_POS = [
  [0.6, 0.0, 2.0],
  [-0.6, 0.0, 2.0],
] as const;

/** What a headlamp's light is tinted by: `warmth` -1 a cold white projector or xenon lamp, 0 halogen, 1 an old yellow tungsten bulb. */
export function lampTint(warmth: number): [number, number, number] {
  const [r, g, b] = warmth < 0 ? [0.65, 0.93, 1.8] : [1.1, 0.93, 0.6];
  const k = Math.abs(warmth);
  return [1 + (r - 1) * k, 1 + (g - 1) * k, 1 + (b - 1) * k];
}

/** The headlights' light before a car's lamps tint it. */
const BEAM = new THREE.Color(0xfff2d0);
const tint = new THREE.Color();
const tinted = new THREE.Color();

/** How far the roof light bar reaches, twice the headlights' 120 m. */
export const BAR_REACH = 240;

/** Two headlights that follow the car; a damaged lamp shines dimmer and a broken one not at all. */
export class Headlights {
  readonly group = new THREE.Group();
  private spots: THREE.SpotLight[];
  /** Faint light thrown back onto the car by the lit snow around it, so the body isn't a black silhouette. */
  private bounce = new THREE.PointLight(0xd8e0ff, 0, 7, 2);
  /** The roof light bar's wide beam, out over the road edges and twice as far as the headlights; off without a bar. */
  private bar = new THREE.SpotLight(0xf4f6ff, 0, BAR_REACH, 0.75, 0.5, 0.6);

  constructor(private readonly lowBeams = false, private readonly night = false) {
    this.spots = LAMP_POS.map(([x, y, z]) => {
      // Soft all the way out, so the beam has no edge: full along the road, fading over the verges and up in the trees.
      // Fades slowly with distance, or the snow at the bonnet burns out before the road ahead is lit.
      const s = new THREE.SpotLight(BEAM, 0, lowBeams ? (night ? 65 : 42) : 120, lowBeams ? 0.48 : 0.8, 1, 0.6);
      s.position.set(x, y, z);
      // Dip and spread the beams in fog or morning mist to pick out both verges.
      if (lowBeams) s.target.position.set(x * 8, y - 3, z + 30);
      else s.target.position.set(x * 5, y + 2, z + 30);
      this.group.add(s, s.target);
      return s;
    });
    // Above and a little behind the car, so it reaches the roof, the sides and the rear.
    this.bounce.position.set(0, 2.6, -1.2);
    this.group.add(this.bounce);
    if (lowBeams) {
      this.bar.distance = night ? 60 : 38;
      this.bar.angle = 0.45;
    }
    this.bar.target.position.set(0, lowBeams ? (night ? -2.5 : -5) : -1.5, 30);
    this.group.add(this.bar, this.bar.target);
  }

  /** Integrate single scattering up to the first opaque surface, including rays ending in sky. */
  scatter(picture: THREE.Node<'vec4'>, depth: THREE.Node<'float'>, camera: THREE.Camera, {
    range, density: base, morning, rainy, samples, denseFog,
  }: { range: number; density: number; morning: boolean; rainy: boolean; samples: number; denseFog: boolean }) {
    const inverse = uniform(new THREE.Matrix4()).onFrameUpdate(() => this.group.matrix.clone().invert());
    const world = uniform(camera.matrixWorld);
    const lens = uniform(camera.projectionMatrixInverse);
    const lamps = [...this.spots, this.bar].map(light => ({
      origin: uniform(light.position),
      axis: uniform(new THREE.Vector3()).onFrameUpdate(() => new THREE.Vector3().subVectors(light.target.position, light.position).normalize()),
      power: uniform(new THREE.Color()).onFrameUpdate(() => light.color.clone().multiplyScalar(light.intensity)),
    }));
    return Fn(() => {
      const view = getViewPosition(uv(), depth, lens);
      const ray = world.mul(vec4(view.normalize(), 0)).xyz;
      const eye = world.mul(vec4(0, 0, 0, 1));
      const start = inverse.mul(eye).xyz;
      const dir = inverse.mul(vec4(ray, 0)).xyz;
      const reach = view.length().min(range || 120);
      // Open ground holds more mist. Canopy follows the car with a smooth transition.
      const boost = rainy ? 0.15 : morning ? 0.35 : 0;
      const ambient = boost ? canopy.oneMinus().mul(boost).add(1).mul(base) : float(base);
      // Keep the beams legible against bright daytime fog without blowing out night scenes.
      const gain = skyTone.g.mul(2.4).add(0.14);
      const sum = vec3(0).toVar();
      const transmission = float(1).toVar();
      // Quadratic spacing keeps samples close together near the bonnet.
      Loop(samples, ({ i }) => {
        const u = float(i).add(0.5).div(samples);
        const t = reach.mul(u).mul(u);
        const ds = reach.mul(u).mul(2 / samples);
        const height = eye.y.add(ray.y.mul(t));
        const pool = smoothstep(-2, 2, fogLevel.sub(height));
        // Clear-air haze is uniform across a sightline. Sampling periodic wisps over
        // hundreds of metres made distant trees pulse as the camera moved.
        let density = rainy ? ambient.mul(pool.mul(0.2).add(1)) : max(pool.mul(morning ? 0.022 : 0.055), ambient);
        if (denseFog) {
          const air = eye.xyz.add(ray.mul(t));
          const wisps = sin(dot(air, vec3(0.42, 1.3, 0.18))).mul(sin(dot(air, vec3(-0.15, 0.7, 0.55))));
          // Fade fine detail before the sample spacing exceeds half a wavelength.
          const detail = smoothstep(1, 3, ds).oneMinus();
          density = density.mul(wisps.mul(detail).mul(0.48).add(1));
        }
        const loss = density.mul(ds).negate().exp().oneMinus().toVar();
        const point = start.add(dir.mul(t));
        for (const [index, lamp] of lamps.entries()) {
          const offset = point.sub(lamp.origin);
          const along = dot(offset, lamp.axis);
          const spread = index === 2 ? (this.lowBeams ? (this.night ? 0.45 : 0.32) : 0.55) : (this.lowBeams ? 0.32 : 0.19);
          const radius = along.max(0).mul(spread).add(0.16);
          const side = offset.sub(lamp.axis.mul(along));
          // Let the upper fringe catch the fog at night, even without a roof bar.
          const profile = this.lowBeams ? side.mul(vec3(1, this.night ? 1.3 : 4, 1)) : side;
          const cone = smoothstep(0, 1, dot(profile, profile).div(radius.mul(radius))).oneMinus();
          const falloff = smoothstep(0, 0.6, along).div(along.max(0).mul(0.21).add(1));
          const incoming = density.mul(along.max(0)).negate().exp();
          sum.addAssign(lamp.power.mul(cone.mul(falloff).mul(incoming).mul(loss).mul(transmission).mul(gain)));
        }
        transmission.mulAssign(loss.oneMinus());
      });
      // Each segment replaces the light it extinguishes with diffuse skylight.
      // The same transmission weights both the road and the lamps, even with broken lights.
      // Blend out distant geometry before tile culling. The sky already includes horizon haze.
      const through = range ? transmission.mul(smoothstep(range * 0.7, range, reach).oneMinus()) : transmission;
      const background = select(depth.greaterThanEqual(1), picture.rgb, mix(skyAt(ray), picture.rgb, through));
      return vec4(background.add(sum), picture.a);
    })();
  }

  /** `warmth` as in BodyShape.lampWarmth: the beam is as warm or cold as the lamps' glass. */
  update(car: Car, warmth = 0) {
    this.group.position.copy(car.pos);
    this.group.quaternion.copy(car.quat);
    this.group.updateMatrix();
    // The beam's white through the lamps' tint, scaled so that its brightest channel stays where it was.
    tinted.copy(BEAM).multiply(tint.setRGB(...lampTint(warmth)));
    tinted.multiplyScalar(1 / Math.max(tinted.r, tinted.g, tinted.b));
    this.spots.forEach((s, i) => {
      s.color.copy(tinted);
      const dmg = car.lamps[i]!;
      s.intensity = dmg >= LAMP_BROKEN ? 0 : (this.lowBeams && !this.night ? 3 : 5.5) * (1 - 0.6 * dmg);
    });
    this.bounce.intensity = (0.5 * (this.spots[0]!.intensity + this.spots[1]!.intensity)) / 23;
    const roof = car.damage.roof;
    this.bar.position.set(0, car.params.body.topY + 0.1, 0.3);
    this.bar.intensity = !car.params.lightBar || roof >= LAMP_BROKEN ? 0 : (this.lowBeams ? (this.night ? 4 : 1.2) : 6.5) * (1 - 0.6 * roof);
  }

  /** Dark but still in the scene: hiding the lights changes every lit material's shaders, which recompile in one long frame. */
  off() {
    for (const l of [...this.spots, this.bounce, this.bar]) l.intensity = 0;
  }
}

/**
 * The normal of a surface raised `height` m along `normal` (view space), from the height's change between neighbouring
 * pixels: Mikkelsen's bump mapping of unparametrized surfaces, unnormalized so that the slopes are true to the metres.
 */
export const bumped = (normal: THREE.Node<'vec3'>, height: THREE.Node<'float'>): THREE.Node<'vec3'> => {
  const sx = positionView.dFdx();
  const sy = positionView.dFdy();
  const r1 = sy.cross(normal);
  const r2 = normal.cross(sx);
  const det = sx.dot(r1).mul(faceDirection);
  const grad = det.sign().mul(height.dFdx().mul(r1).add(height.dFdy().mul(r2)));
  return det.abs().mul(normal).sub(grad).normalize();
};
