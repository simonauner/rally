import * as THREE from 'three/webgpu';
import { BRDF_Lambert, cameraPosition, cos, cubeTexture, diffuseColor, dot, faceDirection, float, Fn, fog, frameId, fwidth, If, interleavedGradientNoise, lightViewPosition, max, mix, mx_fractal_noise_float, normalView, positionLocal, positionView, positionViewDirection, positionWorld, rangeFogFactor, renderGroup, screenCoordinate, select, sin, smoothstep, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { sceneTime } from './sceneTime';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { LAMP_BROKEN, type Car } from '../physics/car';
import { hashText } from '../physics/rng';
import type { Weather } from '../physics/weather';
import type { Light, StageDef } from '../physics/stage';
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
 * Lighting per time of day. Day has a warm sun at about 34 degrees, so the forest shades most of the road and the
 * light comes in between the trunks, and a cooler, weaker sky to light the shade; the rest are darker with a lower sun.
 */
export const LIGHTS: Record<Light, LightPreset> = {
  day: { sky: 0xcfe3ee, fog: [120, 520], hemi: [0xd3dff1, 0x85816f, 1.04], sun: [0xffedcf, 1.92], sunOffset: [58, 46, -35], headlights: false, bloom: 0, grade: [1, 1, 0.99, 0.86], sunward: [0xfff4e3, 0.43], rays: 0.41 },
  dawn: { sky: 0xe8c3a8, fog: [80, 380], hemi: [0xd8ced2, 0x625050, 0.9], sun: [0xffb47a, 1.7], sunOffset: [70, 16, 40], headlights: true, bloom: 0.4, grade: [1.15, 1, 0.78, 1.1], sunward: [0xffc890, 0.5], rays: 0.2 },
  // The sun a few degrees up: its own light is orange, never pink, and what it doesn't reach is lit by a blue-grey sky.
  dusk: { sky: 0x66708c, fog: [50, 260], hemi: [0x8490b4, 0x3a322e, 0.4], sun: [0xffa654, 1], sunOffset: [-70, 10, 30], headlights: true, bloom: 0.7, grade: [1.02, 0.97, 0.98, 0.95], sunward: [0xf09a58, 0.85], rays: 0.3 },
  night: { sky: 0x020306, fog: [20, 140], hemi: [0x34406c, 0x0c0c14, 0.008], sun: [0x9fb3ff, 0.01], sunOffset: [30, 60, 40], headlights: true, bloom: 1, grade: [0.9, 0.96, 1.1, 0.75], sunward: [0x020306, 0], rays: 0 },
};

/** Daylight by landscape. The angles are degrees above the horizon and around
 * the world Y axis from +X towards -Z. The sky lights both shadows and reflections. */
const summer = { elevation: 38, bearing: 25, sky: 0xb9dbf4, sunlight: 0xffefcf, shade: 0xcadff7, ground: 0x85836a, glow: 0xfff3dd };
const pine = { elevation: 27, bearing: 53, sky: 0xcbd6e7, sunlight: 0xffdfb8, shade: 0xc5d4eb, ground: 0x857663, glow: 0xffe6d3 };
const lake = { elevation: 33, bearing: 12, sky: 0xb8d7f0, sunlight: 0xfff3df, shade: 0xc0dbf7, ground: 0x7d8171, glow: 0xf6faff };
const field = { elevation: 46, bearing: 42, sky: 0xafd5f5, sunlight: 0xfff4de, shade: 0xd5e5fb, ground: 0x948965, glow: 0xfff5dc };
const autumn = { elevation: 24, bearing: 46, sky: 0xc6d4e5, sunlight: 0xffd5a5, shade: 0xc9d6f1, ground: 0x917455, glow: 0xffdfbb };
const snow = { elevation: 21, bearing: 32, sky: 0xcbdaf0, sunlight: 0xffd49e, shade: 0xc1cff0, ground: 0x9295a3, glow: 0xffefd7 };
const byRally: Record<string, typeof summer> = {
  tallmoklassikern: pine, myrkullarallyt: pine, dalarnarallyt: pine, malardalsrallyt: pine,
  sjorallyt: lake, vanerrallyt: lake, ljunghedsrallyt: lake,
  sommarrallyt: field, sormlandsrallyt: field, midsommarrallyt: field,
  forsrallyt: { ...snow, elevation: 24, bearing: 26 },
  israllyt: { ...snow, elevation: 17, sunlight: 0xffd2a0 },
  kustrallyt: { ...snow, bearing: 52, sky: 0xbdd8f4, sunlight: 0xffebd1 },
};

/** Set once when loading a stage. Weather still controls visibility, clouds and
 * the balance of direct and diffuse light in applyWeather. */
export function stageLight(stage: Pick<StageDef, 'name' | 'light' | 'winter' | 'autumn'>, weather: Weather, rally?: string): LightPreset {
  const time = stage.light ?? 'day';
  if (time !== 'day') return LIGHTS[time];
  const base = LIGHTS.day;
  const brightSnow = stage.winter && weather === 'clear';
  const season = stage.winter ? snow : stage.autumn ? autumn : summer;
  const local = rally ? byRally[rally] ?? season : season;
  const seed = hashText(stage.name.replace(/ baklänges$/, ''));
  const bearing = THREE.MathUtils.degToRad(local.bearing + seed % 31 - 15);
  const height = THREE.MathUtils.degToRad(local.elevation + seed % 9 - 4);
  const reach = 80 * Math.cos(height);
  const sunOffset: LightPreset['sunOffset'] = [reach * Math.cos(bearing), 80 * Math.sin(height), -reach * Math.sin(bearing)];
  // A break in the cloud after rain gives paler sunlight and more skylight.
  // Thick cloud loses the warm cast; keep the local colour mainly in ground bounce.
  const clear = weather === 'clear';
  const clearing = weather === 'wetClear';
  const sun = clear ? local.sunlight : clearing ? 0xfff5e4 : 0xf1f5ff;
  const sky = clear ? local.sky : clearing ? 0xd6e5ed : weather === 'rain' ? 0xb4c4d2 : base.sky;
  const shade = clear ? local.shade : clearing ? 0xdceafb : weather === 'rain' ? 0xbdcddd : 0xd9e1eb;
  return {
    ...base, sky, sunOffset,
    // Separate the distant rows of trees in clear winter air. Other
    // weathers retain their own visibility and mist curves.
    fog: brightSnow ? [85, 440] : base.fog,
    grade: brightSnow ? [1, 1, 1.02, 0.84] : base.grade,
    hemi: [shade, local.ground, brightSnow ? 1.05 : base.hemi[2] * (clearing ? 1.1 : 1)],
    sun: [sun, brightSnow ? 2.35 : base.sun[1] * (clearing ? 0.87 : 1)],
    sunward: [local.glow, clear ? 0.55 : 0.36],
    rays: base.rays * (clearing ? 0.72 : 1),
  };
}

/** How strong the time of day's ambient light is, for what is drawn unlit (dust, clouds, drops on the car). 1 = day. */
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

/** Under this, a fog that lies in the dips, thick as `fogLayerNear`/`fogLayerFar` inside it. Set by applyWeather. */
export const NO_FOG_LAYER = -1e6;
export const fogLevel = uniform(NO_FOG_LAYER).setGroup(renderGroup);
export const fogLayerNear = uniform(1).setGroup(renderGroup);
export const fogLayerFar = uniform(2).setGroup(renderGroup);
/** How soft the layer's edge is, in metres. */
const FOG_EDGE = 4;

/** How thick the layered fog is between the camera and here: from the share of that line which lies in the layer. */
function layeredFog(): THREE.Node<'float'> {
  // How far into the layer a height is, 0–1 across its soft edge; along the line it changes linearly, so its mean is exact.
  const into = (y: THREE.Node<'float'>) => fogLevel.sub(y).div(FOG_EDGE).add(0.5);
  const integral = (u: THREE.Node<'float'>) => u.clamp(0, 1).pow(2).mul(0.5).add(u.sub(1).max(0));
  const a = into(cameraPosition.y);
  const b = into(positionWorld.y);
  const d = b.sub(a);
  const share = select(d.abs().lessThan(1e-3), b.clamp(0, 1), integral(b).sub(integral(a)).div(d));
  return smoothstep(fogLayerNear, fogLayerFar, positionWorld.distance(cameraPosition).mul(share));
}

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
export function cloudySky(way: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const haze = skyAt(way);
  const up = way.y.max(0);
  const open = mix(haze, haze.mul(vec3(0.4, 0.58, 0.9)), up.pow(0.6).mul(cloudiness.oneMinus()));
  // The clouds lie on a flat layer overhead, so they crowd together towards the horizon.
  const over = way.xz.div(up.add(0.18)).mul(0.55).add(sceneTime.mul(0.003));
  const puff = mx_fractal_noise_float(vec3(over, sceneTime.mul(0.002)), 5, 2.1, 0.55);
  const cover = smoothstep(mix(0.0, -1.2, cloudiness), mix(0.5, -0.5, cloudiness), puff).mul(smoothstep(0.02, 0.2, way.y));
  // Lit white by the day and dark at night; thick ones are darker in the middle, and all of them glow towards the sun.
  const lit = mix(mix(haze, vec3(ambientLevel.min(1)), 0.85), haze, cloudiness).mul(smoothstep(0.2, 1.1, puff).mul(-0.28).add(1));
  const glow = sunColor.mul(sunStrength).mul(way.dot(sunDirection).max(0).pow(8)).mul(0.5);
  return mix(open, lit.add(glow), cover);
}

/** How much forest stands round the car, 0 (open ground) to 1 (trees on both sides); main.ts follows the stage with it. */
export const canopy = uniform(0.5).setGroup(renderGroup);
/** Clear daylight on a non-winter stage. Reset for each scene, including the garage. */
export const forestDay = uniform(0).setGroup(renderGroup);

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
/** Where a side is drawn before it is copied in: the wet road mirrors the cube too, and nothing may be drawn into what it reads. */
const sideDrawn = new THREE.RenderTarget(256, 256, { type: THREE.HalfFloatType });
const sidePlace = new THREE.Vector3();
/** Which cascades' shadow maps are asked for this frame, kept while the cube is drawn. */
const due: boolean[] = [];
/** 1 once all six sides of `surroundings` are drawn; until then, and where nothing draws them, the car and the wet road mirror `mirroredAt`. */
const surrounded = uniform(0).setGroup(renderGroup);
/** How many frames ago each side was drawn. */
const ages = [Infinity, Infinity, Infinity, Infinity, Infinity, Infinity];
/** Where the car stood when the side looking along +x, -x, +y, -y, +z and -z in the world was drawn. */
const drawnFrom = ages.map(() => new THREE.Vector3(Infinity));
/** How far the car has come since (m), in the same order. */
const come = ages.map(() => new THREE.Vector3());
const comeSince = uniformArray<'vec3'>(come, 'vec3').setGroup(renderGroup);
/** Across the car, and so across the road: that way the trees stand near. */
const across = uniform(new THREE.Vector3(1, 0, 0)).setGroup(renderGroup);
const sideFaces = new THREE.Vector3();
const lookingAt = new THREE.Vector3();
const offFlank = new THREE.Vector3();

/**
 * The side to draw next: the oldest, counting the ones upwards and ahead of `camera` up to four times as old as the others.
 * A steep rear window mirrors what is above the car and a flat one what is ahead, sharply, so there an old picture stutters.
 * So do the doors of `car` with what is behind the camera, the more the more it is seen from the side.
 */
function nextSide(camera: THREE.Camera, car: THREE.Object3D): number {
  camera.getWorldDirection(lookingAt);
  across.value.setFromMatrixColumn(car.matrixWorld, 0).normalize();
  const sideOn = Math.abs(lookingAt.dot(across.value));
  offFlank.copy(lookingAt).reflect(across.value);
  let next = 0;
  let most = 0;
  surroundingsCamera.children.forEach((c, i) => {
    c.getWorldDirection(sideFaces);
    const overdue = ++ages[i]! * Math.max(0.25, sideFaces.y, sideFaces.dot(lookingAt), sideFaces.dot(offFlank) * sideOn);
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
  // How much of what a pixel sees is strip, its edges softened by the blur. Where the car's shape squeezes the ceiling into
  // a few pixels, as along the grille's edge, the rows even out in it: narrower than a pixel they crawled.
  const row = across.sub(roomMirror.offset).div(roomMirror.spacing);
  const wide = blur.mul(0.06).add(0.04).div(roomMirror.spacing).add(fwidth(row));
  const half = blur.mul(0.03).add(0.14).div(roomMirror.spacing);
  /** The strips' summed width from row 0 to `at`, in rows. */
  const lit = (at: THREE.Node<'float'>) => at.round().mul(half).mul(2).add(at.sub(at.round()).clamp(half.negate(), half));
  const strip = lit(row.add(wide.mul(0.5))).sub(lit(row.sub(wide.mul(0.5)))).div(wide);
  const ceiling = smoothstep(0.2, 0.55, up);
  const reach = smoothstep(9, 4, onCeiling.length());
  const walls = mix(vec3(0.05, 0.05, 0.055), vec3(0.28, 0.29, 0.3), smoothstep(-0.05, 0.05, up));
  return mix(walls, vec3(0.12, 0.12, 0.12), ceiling).add(vec3(1, 0.97, 0.9).mul(strip.mul(ceiling).mul(reach).mul(roomMirror.strength).mul(4)));
}

/** How far off the trees beside the road are taken to stand (m). */
const TREES_OFF = 10;
/**
 * Where in the cube what now stands `way` is found: each side was drawn some frames ago, from where the car stood then, and
 * read by direction alone it stood still until it was drawn anew and then jumped. What is beside the car, along straight
 * walls `TREES_OFF` away, glides past; what is ahead, behind and above the road is far off and stays.
 */
function whereDrawn(way: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const size = way.abs();
  const side = (along: THREE.Node<'float'>, first: number) => select(along.lessThan(0), first + 1, first);
  const seenIn = select(size.x.greaterThanEqual(max(size.y, size.z)), side(way.x, 0), select(size.y.greaterThanEqual(size.z), side(way.y, 2), side(way.z, 4)));
  return way.mul(TREES_OFF).add(comeSince.element(seenIn).mul(way.dot(across).abs()));
}

/** What the car's paint and glass, and the wet road round it, mirror looking `way`, `blur` mipmap levels out of focus (0: sharp). */
export const mirroredRoundCar = (way: THREE.Node<'vec3'>, blur: THREE.Node<'float'>): THREE.Node<'vec3'> =>
  Fn(() => {
    // Both switches are uniform across the draw. Once the cube is ready,
    // skip the procedural forest and clouds on every reflective pixel.
    const reflected = vec3(0).toVar();
    If(roomMirror.on.greaterThan(0), () => {
      reflected.assign(roomAt(way, blur));
    }).ElseIf(surrounded.greaterThan(0), () => {
      reflected.assign(cubeTexture(surroundings.texture, whereDrawn(way)).level(blur).rgb);
    }).Else(() => {
      reflected.assign(mirroredAt(way));
    });
    return reflected;
  })();

function updateParallax(at: THREE.Vector3) {
  come.forEach((to, i) => {
    to.subVectors(at, drawnFrom[i]!);
    // Put somewhere else, or never drawn.
    if (!(to.length() < 30)) to.set(0, 0, 0);
  });
}

/**
 * Draws one more side of what stands round `at` (the car's middle) for its paint and glass to mirror, with `car`
 * and what stands in the scene beside it (`others`: its wheels, what has fallen off it) out of the picture: a wheel
 * mirrors the cube and would mirror itself, and a part that comes off would need shaders of its own there, which froze the game for a second and a half at the first hit. Six calls make it whole; then the sides `camera`
 * (the one the car is seen by) sees most of in the car are drawn more often (`nextSide`).
 * shortcut: a side is some frames old (about three upwards and ahead, twelve elsewhere; from the side about four, what the doors mirror too), and `whereDrawn` takes all beside the road to stand equally far off, so what is nearer or farther sits a little out of place at speed; correct by the real distance (a depth cube) if it shows.
 * shortcut: the shadows are the ones fitted to the driver's view, so some of what the driver cannot see is sunlit in the mirror; nothing to upgrade to short of a shadow map of its own.
 */
export function mirrorSurroundings(renderer: THREE.WebGPURenderer, scene: THREE.Scene, sun: THREE.DirectionalLight, camera: THREE.Camera, at: THREE.Vector3, car: THREE.Object3D, others: THREE.Object3D[] = [], defer = false) {
  if (surroundingsCamera.coordinateSystem !== renderer.coordinateSystem) {
    surroundingsCamera.coordinateSystem = renderer.coordinateSystem;
    surroundingsCamera.updateCoordinateSystem();
  }
  surroundingsCamera.position.copy(at);
  surroundingsCamera.updateMatrixWorld();
  const first = ages.every((age) => age === Infinity);
  // The cascades' shadow maps are drawn anew for every camera that looks, which would be the whole forest once more;
  // what cascadedShadows has asked for this frame waits for the picture. A sun of one shadow map (the car screens') has none.
  const cascades = (sun.shadow as unknown as { shadowNode?: CSMShadowNode }).shadowNode?.lights ?? [];
  // Once all faces exist, leave the most expensive shadow frame free. Keep the reflection moving
  // with the car even on that frame. Always refresh after a car teleport.
  if (surrounded.value && (defer || cascades[2]?.shadow?.needsUpdate) && drawnFrom.every((p) => p.distanceToSquared(at) < 225)) {
    updateParallax(at);
    return;
  }
  const hidden = [car, ...others];
  const side = nextSide(camera, car);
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
  const { x, y, z } = surroundingsCamera.children[side]!.getWorldDirection(sideFaces);
  drawnFrom[[x, -x, y, -y, z, -z].findIndex((along) => along > 0.5)]!.copy(at);
  updateParallax(at);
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

/** How much of the picture here is fog, 0–1: by the distance to it, and thicker where the layered fog lies. */
export function fogAmount(): THREE.Node<'float'> {
  const dist = positionWorld.distance(cameraPosition);
  // The air also hazes what is near a little, more with every metre, as far as the fog reaches.
  // Separate successive stands in daylight without washing out the road next to the car.
  const airDepth = dist.div(fogFar);
  const scatter = smoothstep(25, 115, dist).mul(smoothstep(360, 520, fogFar)).mul(0.24).add(0.8);
  // Less sky scattered into the shaded foreground. Keep the distant haze and
  // the fog cutoff so the tree line still blends into the horizon.
  const shelter = forestDay.mul(canopy).mul(smoothstep(55, 190, dist).oneMinus());
  const hazed = max(rangeFogFactor(fogNear, fogFar), airDepth.mul(scatter.sub(shelter.mul(0.42))).negate().exp().oneMinus());
  // Mist thins out exponentially and lies thicker among trees, and its last stretch before `far` closes in on the fog's colour, so nothing is cut off sharply where the tiles end.
  const air = dist.mul(mistDensity.mul(canopy.mul(FOREST_MIST).add(1))).pow(mistPower).negate().exp().oneMinus();
  const misted = air.add(smoothstep(0.64, 1, dist.div(fogFar)).mul(air.oneMinus()));
  return max(select(mistDensity.greaterThan(0), misted, hazed), layeredFog());
}

/** How far (m) the far land shows on a clear day, whose fog ends at CLEAR_FOG m, before its haze leaves a third of it; shorter by the square of a nearer fog. */
const FAR_CLEAR = 2300;
const CLEAR_FOG = LIGHTS.day.fog[1];
/**
 * On a stage with far land the near fog counts up to this much, and from there the far land's haze takes over, so it never
 * thins out with distance: over half in clear weather and all of it in thick fog, where far land would else outlast the trees.
 */
const nearFogMost = fogFar.sub(120).div(CLEAR_FOG - 120).clamp(0, 1).mul(-0.45).add(1);
/** What the air in front of far forest does to its colour before it hides it: blue. */
const FAR_BLUE = vec3(0.5, 0.72, 0.95);

/**
 * The fog on a stage with far land (farLand.ts), after `sunwardSky`: as elsewhere until it is `nearFogMost`, then a haze that
 * lets the land beyond show, the less the thicker the weather's fog.
 */
export function farHaze(scene: THREE.Scene) {
  const dist = positionWorld.distance(cameraPosition);
  const own = dist.mul(CLEAR_FOG ** 2 / FAR_CLEAR).div(fogFar.mul(fogFar)).negate().exp().oneMinus();
  const amount = max(max(own, fogAmount().min(nearFogMost)), max(layeredFog(), smoothstep(4000, 5800, dist)));
  const dimmed = amount.mul(amount.oneMinus()).mul(MID_DIM * 4).oneMinus();
  const air = mix(vec3(dimmed), mix(FAR_BLUE, vec3(1), amount), smoothstep(350, 900, dist));
  scene.fogNode = fog(skyAt(positionWorld.sub(cameraPosition).normalize()).mul(air), amount);
}

/**
 * How much of something tall beyond the trees the air hides, 0-1: as far land, but on any stage. `low` is how much of the fog
 * among the trees it also stands in (0 high up).
 */
export function skylineHaze(low: THREE.Node<'float'>): THREE.Node<'float'> {
  const dist = positionWorld.distance(cameraPosition);
  const own = dist.mul(CLEAR_FOG ** 2 / FAR_CLEAR).div(fogFar.mul(fogFar)).negate().exp().oneMinus();
  return max(max(own, fogAmount().mul(low)), layeredFog());
}

/**
 * Whether a pixel of something that stands up from the ground shows through `farHaze`: past `nearFogMost` it is thinned out
 * pixel by pixel, so against the sky it fades as in the usual fog, and against far land it does not turn into a white ghost.
 */
export const throughHaze = (): THREE.Node<'bool'> =>
  interleavedGradientNoise(screenCoordinate).add(float(frameId.mod(8)).mul(0.618)).fract().lessThan(fogAmount().oneMinus().div(nearFogMost.oneMinus().max(1e-3)));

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

/** Luminance at which the night's black still takes half of what is there: it keeps the unlit sky and forest black. */
const NIGHT_BLACK = 0.001;

/**
 * A graded night picture, made ready for NeutralToneMapping. That takes nearly all of a dark colour's weakest channel off
 * all three, which by day only clears a slight haze but at night leaves what the headlights reach beside the road several
 * times too dark and in glaring colours: grey bark turns rust red. What it will take is added here first.
 */
export function nightTones(picture: THREE.Node<'vec4'>): THREE.Node<'vec4'> {
  const rgb = picture.rgb.max(0);
  const luma = dot(rgb, LUMA);
  const dark = rgb.mul(luma.div(luma.add(NIGHT_BLACK))).toVar();
  // The inverse of its toe: it takes x - 6.25x² where the weakest channel x is under 0.08, and 0.04 above that.
  const least = dark.r.min(dark.g).min(dark.b);
  const weakest = least.min(0.04);
  // Not where the colour is meant to be glaring: the tail lights and their glow on the road would go pink.
  const peak = dark.r.max(dark.g).max(dark.b);
  const dull = smoothstep(0.65, 0.82, peak.sub(least).div(peak.max(1e-5))).oneMinus();
  return vec4(dark.add(weakest.sqrt().mul(0.4).sub(weakest).mul(dull)), picture.a);
}

export function applyLight(scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, preset: LightPreset) {
  forestDay.value = 0;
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
 * next every second, the farthest every fourth (sixth under pressure), none while the sun is off) and refits them when the window's shape changes.
 * shortcut: a farther cascade's map and its matrix are both up to five frames old, so what it shows lags the world by that
 * much (a moving shadow far off); draw every cascade every frame if that shows.
 */
export function cascadedShadows(sun: THREE.DirectionalLight, camera: THREE.PerspectiveCamera): (reduced: boolean) => boolean {
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  // The far slices are hundreds of metres deep along the light. The bias is a fraction of that depth (about 6 cm
  // in the nearest cascade; the node scales it up for the farther ones).
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 1000;
  sun.shadow.bias = -0.00006;
  // Spread the same PCF samples a little wider on the high resolution map.
  sun.shadow.radius = lite ? 1 : 1.45;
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
  return (reduced) => {
    // The cascades are made at the first render, which draws them all. A map is drawn when this says so, never by itself.
    // At night (the sun's strength is set before the first frame) the maps keep that first picture: a trace of moonlight shows no shadow.
    const lit = sun.intensity >= SUN_OFF;
    csm.lights.forEach((light, i) => {
      light.shadow!.autoUpdate = false;
      // Keep the two distant maps on separate frames. Always refresh all three on a refit.
      light.shadow!.needsUpdate = lit && (camera.aspect !== fittedAspect || i === 0 || (i === 1 ? frame % 2 === 0 : frame % (reduced ? 6 : 4) === 1));
    });
    // Under pressure leave the even frames to the middle shadow map. The far
    // map already skips the reflection on frame 1, leaving faces on 3 and 5.
    const deferReflection = reduced && (lit ? frame % 2 === 0 : frame % 6 === 2 || frame % 6 === 4);
    frame++;
    // The node has no camera before the first render.
    if (!csm.camera || camera.aspect === fittedAspect) return deferReflection;
    fittedAspect = camera.aspect;
    // Fitted to the widest view, so the shadow texels don't change size (and shimmer) as the view widens with speed.
    const fov = camera.fov;
    camera.fov = WIDEST_FOV;
    csm.updateFrustums();
    camera.fov = fov;
    camera.updateProjectionMatrix();
    return false;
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

/** Lit as everything else by the sun and the sky, but by a lamp with `share` of its light, given how far the surface faces it (the cosine, -1 to 1). */
class LampLighting extends THREE.PhongLightingModel {
  constructor(
    private readonly share: (facing: THREE.Node<'float'>) => THREE.Node<'float'>,
    private readonly leaf?: THREE.Node<'float'>,
  ) {
    super(false);
  }

  override direct(data: THREE.LightingModelDirectInput, builder: THREE.NodeBuilder) {
    const { light } = data.lightNode as unknown as { light?: THREE.Light };
    if (light instanceof THREE.DirectionalLight) {
      super.direct(data, builder);
      if (this.leaf) {
        // The cascades have already attenuated lightColor. Only leaves
        // reached by the sun transmit light towards the camera.
        const direction = data.lightDirection as THREE.Node<'vec3'>;
        const through = smoothstep(0.06, 0.91, positionViewDirection.dot(direction).negate());
        const rim = normalView.dot(positionViewDirection).abs().oneMinus();
        const scatter = rim.mul(rim).mul(0.38).add(0.24).mul(through).mul(this.leaf).mul(forestDay);
        const lightThrough = (data.lightColor as THREE.Node<'vec3'>).mul(diffuseColor.rgb).mul(vec3(1.05, 0.95, 0.46));
        (data.reflectedLight.directDiffuse as THREE.Node<'vec3'>).addAssign(lightThrough.mul(scatter));
      }
      return;
    }
    const lit = (data.lightColor as THREE.Node<'vec3'>).mul(this.share(normalView.dot(data.lightDirection as THREE.Node<'vec3'>)));
    (data.reflectedLight.directDiffuse as THREE.Node<'vec3'>).addAssign(lit.mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb }) as unknown as THREE.Node<'vec3'>));
  }
}

/**
 * For fallen leaves and low plants, whose normals point up so that the sun and the sky light them as the ground. The
 * headlights graze the ground, so by those normals they would get next to nothing and stand black on a lit verge.
 * They get as much as the gravel, however low the lamp shines (GroundLighting, stage.ts).
 */
export const lowLighting = () => new LampLighting(() => float(0.7));

/** Sun through the leaf tips, attenuated by the same cascades as the
 * diffuse term. The headlights keep their grazing-angle correction. */
class HerbLighting extends LampLighting {
  override direct(data: THREE.LightingModelDirectInput, builder: THREE.NodeBuilder) {
    super.direct(data, builder);
    const { light } = data.lightNode as unknown as { light?: THREE.Light };
    if (!(light instanceof THREE.DirectionalLight)) return;
    const through = positionViewDirection.dot(data.lightDirection as THREE.Node<'vec3'>).negate().max(0).pow(3);
    const rim = (data.lightColor as THREE.Node<'vec3'>).mul(diffuseColor.rgb).mul(vec3(0.13, 0.115, 0.046)).mul(through);
    (data.reflectedLight.directDiffuse as THREE.Node<'vec3'>).addAssign(rim);
  }
}
export const herbLighting = () => new HerbLighting(() => float(0.7));

/** How much of a lamp's light needles and leaves get at most by `crownLighting`, where they face it. */
const CROWN_SHARE = 0.8;

/**
 * For trees of cards (trees.ts), `isCard` where the needles and leaves are. A spruce's boughs are lit as facing mostly
 * up, for the sun, which left them nearly black in the headlights. Needles and twigs throw light back from every side,
 * so those turned from the lamp get some too, but less, which keeps the crown's shape. The wood is lit as it stands.
 */
export const crownLighting = (isCard: THREE.Node<'bool'>, leaf?: THREE.Node<'float'>) =>
  new LampLighting((facing) => {
    const plain = facing.clamp();
    return select(isCard, plain.max(facing.mul(0.5).add(0.5).mul(CROWN_SHARE)), plain);
  }, leaf);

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

/** How far the high beam reaches (m). */
const HIGH_REACH = 120;
/** How far the auxiliary lights reach, four times the high beam. */
export const BAR_REACH = 480;
/** Half the angle of the light bar's whole beam (rad). */
const BAR_ANGLE = 0.75;
/** The bar's two driving lamps on top of its two spreads: how many times brighter they make the middle. */
const BAR_CORE = 24;
/** How far from its middle the driving lamps' beam fades (tangent of the angle): out to the sides, up into the trees, and down, where it passes over the road near the car or the snow there burns out. */
const BAR_CORE_SIZE = { side: 0.12, up: 0.09, down: 0.02 };

/** How much of the bar's light is left on a winter stage: snow throws back so much that all of it burns the road ahead out to plain white. */
const BAR_ON_SNOW = 0.27;

/** How far the dipped beam reaches (m), and how much of its light still gets over its cut-off. */
const DIPPED = { reach: 75, over: 0.05 };
/** Half the angle of a headlight's whole beam (rad). */
const LAMP_ANGLE = 0.8;

/** Two headlights that follow the car; a damaged lamp shines dimmer and a broken one not at all. */
export class Headlights {
  readonly group = new THREE.Group();
  readonly spots: readonly THREE.SpotLight[];
  /** Faint light thrown back onto the car by the lit snow around it, so the body isn't a black silhouette. */
  private bounce = new THREE.PointLight(0xd8e0ff, 0, 7, 2);
  /**
   * Both mounts combine a spread over the road's edges and a narrow beam far
   * ahead, drawn as one light since each costs in every pixel; off without a bar.
   */
  readonly bar = new THREE.SpotLight(0xf4f6ff, 0, BAR_REACH, BAR_ANGLE, 0.5, 0.6);
  /** 1 with the dipped beam, 0 with the high one: a uniform, so changing beams compiles nothing. */
  private cut = uniform(0).setGroup(renderGroup);

  constructor(private snow = false) {
    this.spots = LAMP_POS.map(([x, y, z]) => {
      // Soft all the way out, so the beam has no edge: full along the road, fading over the verges and up in the trees.
      // Fades slowly with distance, or the snow at the bonnet burns out before the road ahead is lit.
      const s = new THREE.SpotLight(BEAM, 0, HIGH_REACH, LAMP_ANGLE, 1, 0.6);
      s.position.set(x, y, z);
      // A little up and outward: the snow next to the car gets less of it, the trees and the road's edges in corners more.
      s.target.position.set(x * 5, y + 2, z + 30);
      // The dipped beam is cut off just under level, so it lights the road but not the trees or far ahead. The beam's own axis points a little up.
      const level = -2 / 30;
      Object.assign(s, {
        colorNode: Fn(([at]: [THREE.Node<'vec3'>]) => {
          const up = at.y.sub(0.5).mul(2 * Math.tan(LAMP_ANGLE)).sub(level);
          return vec3(mix(1, smoothstep(0.012, -0.03, up).mul(1 - DIPPED.over).add(DIPPED.over), this.cut));
        }),
      });
      this.group.add(s, s.target);
      return s;
    });
    // Above and a little behind the car, so it reaches the roof, the sides and the rear.
    this.bounce.position.set(0, 2.6, -1.2);
    this.group.add(this.bounce);
    // three's types leave out the node that colours a spotlight by where in its beam a point lies (0–1 across it).
    Object.assign(this.bar, {
      colorNode: Fn(([at]: [THREE.Node<'vec3'>]) => {
        const from = at.xy.sub(0.5).mul(2 * Math.tan(BAR_ANGLE));
        const out = from.div(vec2(BAR_CORE_SIZE.side, select(from.y.greaterThan(0), BAR_CORE_SIZE.up, BAR_CORE_SIZE.down)));
        // Keep the spread and the distant beam. Close to the car the centre washes out pale gravel.
        const core = out.dot(out).negate().exp().mul(BAR_CORE);
        if (this.snow) return vec3(core.add(1));
        const distance = lightViewPosition(this.bar).sub(positionView).length();
        const strength = mix(0.35, 1, smoothstep(45, HIGH_REACH, distance));
        return vec3(core.mul(strength).add(1));
      }),
    });
    this.group.add(this.bar, this.bar.target);
  }

  /** `warmth` as in BodyShape.lampWarmth: the beam is as warm or cold as the lamps' glass. `dipped`: the dipped beam, not the high one. */
  update(car: Car, warmth = 0, front?: { y: number; z: number }, dipped = false) {
    this.cut.value = dipped ? 1 : 0;
    this.group.position.copy(car.pos);
    this.group.quaternion.copy(car.quat);
    // The beam's white through the lamps' tint, scaled so that its brightest channel stays where it was.
    tinted.copy(BEAM).multiply(tint.setRGB(...lampTint(warmth)));
    tinted.multiplyScalar(1 / Math.max(tinted.r, tinted.g, tinted.b));
    this.spots.forEach((s, i) => {
      s.color.copy(tinted);
      s.distance = dipped ? DIPPED.reach : HIGH_REACH;
      const dmg = car.lamps[i]!;
      s.intensity = dmg >= LAMP_BROKEN ? 0 : 5.5 * (1 - 0.6 * dmg);
    });
    this.bounce.intensity = (0.5 * (this.spots[0]!.intensity + this.spots[1]!.intensity)) / 23;
    if (front) this.bar.position.set(0, front.y / 1000, front.z / 1000 + 0.02);
    else this.bar.position.set(0, car.params.body.topY + 0.1, 0.3);
    // Level, so the driving lamps' beam runs along the road rather than into it.
    this.bar.target.position.set(0, this.bar.position.y, 30);
    this.bar.intensity = 6.5 * (this.snow ? BAR_ON_SNOW : 1) * car.auxiliaryIntensity;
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
