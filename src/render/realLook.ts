import * as THREE from 'three/webgpu';
import { unpackRGBToNormal, packNormalToRGB, float, getScreenPosition, getViewPosition, max, min, mix, normalView, property, reflect, rtt, sample, smoothstep, step, textureSize, uniform, uv, vec2, vec3, vec4, velocity } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import type { FogBanks } from './fogBanks';
import { lite, upscale } from '../quality';
import { followSceneScale, type EffectTier } from '../resolution';
import { gatheredPicture } from './gathered';
import { canopy, sunDirection } from './lighting';
import { speedBlurred } from './speedBlur';
import type { Effects } from './effects';
import { sunColor, sunStrength } from './sunRays';

/**
 * The light: every toon material is lit smoothly, not in the two steps three gives it, so a side turned from the
 * sun is as dark as the sky leaves it, and the brightest of the picture is rolled off instead of clipped.
 */
export function realLighting(renderer: THREE.WebGPURenderer) {
  // Leaves the colours as they were tuned, up to the highlights.
  renderer.toneMapping = THREE.NeutralToneMapping;
  // Exposed for the sunlit patches, so the shade is dark and the light between the trunks is what shines.
  renderer.toneMappingExposure = 1;
  // Materials made as MeshToonMaterial become this one in the renderer, so this reaches them too.
  THREE.MeshToonNodeMaterial.prototype.setupLightingModel = () => new THREE.PhongLightingModel(false);
}

/** How bright the lit air is, and how much steeper than straight the picture's curve is round middle grey. */
const SHAFTS = 2.2;
/** How much of the lit air is left in front of the ground, 0–1: more of it veils the road's edges and posts into a bend against the sun. */
const ROAD_SHAFTS = 0.3;
const CONTRAST = 1.12;
/** The occlusion fades out between these distances (m). */
const AO_FROM = 25;
const AO_TO = 70;

/** Change existing render targets and uniforms without rebuilding shaders while driving. */
export class PictureBudget {
  glare?: ReturnType<typeof bloom>;
  lamps?: ReturnType<typeof bloom>;
  occlusion?: ReturnType<typeof ao>;
  shafts?: ReturnType<typeof godrays>;
  /** The scene's share of the picture's size (resolution.ts), as three measures the effects' sizes against the picture. */
  scale = 1;
  /** Set by the timing of the effects only. */
  effects?: Effects;

  update(tier: EffectTier) {
    if (this.effects) return; // The parked effect profiler owns these settings.
    const reduced = tier !== 'full';
    const bloomScale = reduced && !lite && upscale ? 0.375 : 0.5;
    this.glare?.setResolutionScale(bloomScale);
    this.lamps?.setResolutionScale(bloomScale);
    if (this.occlusion) this.occlusion.resolutionScale = (reduced ? 0.42 : 0.5) * this.scale;
    if (this.shafts) this.shafts.raymarchSteps.value = reduced ? 24 : 36;
  }
}

/**
 * The picture from `scenePass`, which must also draw `velocity`: darkened where surfaces meet, lit by the shafts
 * the sun throws between what shadows `shaftLight` (none without one), gathered over the frames into smooth edges, and
 * darker towards the corners.
 */
/**
 * How much of a mirror a pixel is, 0–1, which the wet ground says (stage.ts) and nothing else does.
 */
export const mirrorAmount = property('float', 'MirrorAmount');

/** Which way a mirror leans from the surface it was drawn on, in the camera's space: the rings rain raises in a pool (stage.ts). */
export const mirrorLean = property('vec3', 'MirrorLean');

/**
 * How much a pixel of open water shows of what stands far off beyond it, 0–1, and how far its ripples lean that image
 * sideways and upwards: which the water says (landmarks.ts) and nothing else does.
 */
export const farMirror = property('float', 'FarMirror');
export const farLean = property('vec2', 'FarLean');
/** The mirror output's blue is a normal's z from 0.5 up; below WATER_UNDER it is open water's share of far mirror, times WATER_SHARE. */
const WATER_SHARE = 0.4;
const WATER_UNDER = 0.45;
/** The largest lean the mirror output holds, either way. */
const LEAN_REACH = 0.08;
/** How far off (m) what the water mirrors is taken to stand: the far shore. */
const FAR_SHORE = 1000;

/**
 * What the scene pass draws to its `mirror` output for realPicture's mirror images: the normal, and how much of a
 * mirror it is; of open water instead its ripples' lean and its share of far mirror, where the normal is straight up.
 */
export const mirrorOutput = () => {
  const normal = normalView.add(mirrorLean).normalize();
  const surface = packNormalToRGB(vec3(normal.xy, normal.z.max(0)));
  const water = vec3(farLean.div(LEAN_REACH * 2).add(0.5), farMirror.mul(WATER_SHARE));
  return vec4(mix(surface, water, step(1e-3, farMirror)), mirrorAmount);
};

/**
 * 1 on what has its occlusion baked in, which the car says (carMesh.ts) and nothing else does. The one worked out from
 * the screen would shade it twice, and in blotches: under a rear wing its few samples hit the thin blade or miss it.
 */
export const bakedShade = property('float', 'BakedShade');

/** 1 on what is drawn as a streak of its own motion (the rain): the speed blur leaves it as it is and keeps it off the ground. */
export const ownStreak = property('float', 'OwnStreak');
/** At and above this in the motion's blue, the pixel is such a streak (motionOutput). */
const STREAK_OVER = 1.5;

/**
 * What the scene pass draws to its `velocity` output for realPicture: the motion, and beside it the baked shade,
 * with 2 more on a streak of its own (also when its material adds itself to what is there).
 */
export const motionOutput = () => vec4(velocity as unknown as THREE.Node<'vec2'>, bakedShade.add(ownStreak.mul(2)), 1); // three's types don't say it is a node

/**
 * `mirrors`: what is a mirror shows what is on the screen where it looks. `water`: open water shows the far shore that
 * is on the screen. For either the scene pass must also draw `mirror` (mirrorOutput).
 */
export function realPicture(scenePass: THREE.PassNode, camera: THREE.PerspectiveCamera, shaftLight: THREE.DirectionalLight | null, mirrors: boolean, water: boolean, banks?: FogBanks, daylight?: THREE.Node<'float'>, budget?: PictureBudget): THREE.Node<'vec4'> {
  const drawn = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  let colour: THREE.Node<'vec4'> = drawn;
  /** What is drawn at the scene's size, not the picture's: sets it from the scene's share. */
  const sized: ((scale: number) => void)[] = [(scale) => scenePass.setResolutionScale(scale)];
  // One output of eight bits holds both, the normal packed as a colour (mirrorOutput): WebGPU allows four outputs of
  // this size, and the picture, the lamps' glow and the motion are three.
  if (mirrors || water) scenePass.getTexture('mirror').type = THREE.UnsignedByteType;
  if (mirrors) {
    const mirror = scenePass.getTextureNode('mirror').a;
    const normal = sample((at) => unpackRGBToNormal(scenePass.getTextureNode('mirror').sample(at).rgb));
    // Still water is a clean mirror: no roughness to blur it by.
    const images = ssr(drawn, depth, normal as unknown as THREE.Node<'vec3'>, { metalnessNode: mirror, roughnessNode: float(0), camera });
    // With zero roughness only level zero is sampled, an unfiltered copy.
    // Three r187 still needs the roughness node to build its shader. Bypass
    // the copy and its four blur passes by sampling the ray hits directly.
    const reflected = images.getTextureNode();
    const hits = images.getRenderTarget().texture;
    if (reflected.value !== hits && reflected.value.mipmaps?.length) {
      reflected.value.mipmaps.length = 0;
      reflected.value = hits;
    }
    sized.push((scale) => (images.resolutionScale = 0.5 * scale));
    // A step every tenth pixel along the ray: its default of every other pixel took over half the frame in rain and showed no different.
    images.quality.value = 0.1;
    images.maxDistance.value = 60;
    images.thickness.value = 1.5;
    // Where it found something on the screen (alpha: how far off), that takes the place of the sky the ground drew
    // there (lighting.ts' mirroredAt); the image itself comes fainter the further off and the steeper it is seen.
    const found = step(1e-3, images.a).mul(mirror);
    colour = vec4(drawn.rgb.mul(found.mul(-0.7).add(1)).add(images.rgb.mul(mirror)), drawn.a);
  }
  if (water) {
    // A lake lies flat and its far shore far off, so where on the screen the shore's mirror image comes from is known
    // without searching along the ray: one read of the picture for each pixel of water.
    // shortcut: only what is on the screen and beyond the water is mirrored, as if it stood FAR_SHORE m off; the water's
    // own made-up treeline (landmarks.ts) shows elsewhere. A mirrored camera, drawing the scene twice, shows it all.
    const packed = scenePass.getTextureNode('mirror');
    const inverse = uniform(camera.projectionMatrixInverse);
    const here = getViewPosition(uv(), depth.r, inverse);
    const up = uniform(camera.matrixWorldInverse).mul(vec4(0, 1, 0, 0)).xyz;
    // The ripples lean a true image less than the made-up one, which they were tuned for: at their full lean a far
    // treeline is scattered into the sky over it.
    const lean = packed.rg.sub(0.5).mul(LEAN_REACH * 2 * 0.4);
    const way = reflect(here.normalize(), up).add(up.mul(lean.y)).add(vec3(lean.x, 0, 0));
    const to = getScreenPosition(here.add(way.mul(FAR_SHORE)), uniform(camera.projectionMatrix));
    // A ripple at the screen's side shows the picture's last column rather than nothing.
    const at = vec2(to.x.clamp(0, 1), to.y);
    // Not what stands nearer than the water (a tree on this shore, the car), which it mirrors elsewhere if at all, nor
    // other water, nor from behind the camera; and fading out towards the screen's top, where the picture ends.
    const beyond = step(getViewPosition(at, depth.sample(at).r, inverse).z, here.z).mul(step(WATER_UNDER, packed.sample(at).b));
    const inside = smoothstep(0, 0.15, min(at.y, at.y.oneMinus()));
    const shown = packed.b.div(WATER_SHARE).mul(step(packed.b, WATER_UNDER)).mul(beyond).mul(inside).mul(step(way.z, -0.01));
    colour = vec4(mix(colour.rgb, drawn.sample(at).rgb, shown), colour.a);
  }
  // Half the size and a few samples a frame: its noise is smoothed away below.
  // Without normals it works them out from the depth, which three allows and its types don't.
  const occlusion = ao(depth, null as unknown as THREE.Node, camera);
  if (budget) budget.occlusion = occlusion;
  sized.push((scale) => {
    occlusion.resolutionScale = 0.5 * scale;
    if (budget) budget.scale = scale;
  });
  occlusion.radius.value = 1.2;
  // Deeper than it works out, so the car and the tufts sit on the ground in flat light too.
  occlusion.scale.value = daylight ? 1.38 : 1.6;
  // Not far off: there a crease is a facet's edge seen from afar, and it would dim every other facet of a tree in the fog, like snow on its boughs.
  const lens = uniform(camera.projectionMatrixInverse);
  const reachAt = (at: THREE.Node<'vec2'>) => getViewPosition(at, depth.sample(at).r, lens).z.negate();
  const reach = reachAt(uv()).toVar();
  // Its noise stands still and is evened out over the tile it repeats in: reads a pixel and a half apart, hardly any from
  // another surface. Left to the gathering over frames, it crawled where the occlusion is deep, as behind the garage's shelves.
  const dimmed = occlusion.getTextureNode();
  const pixel = vec2(1.5).div(textureSize(dimmed) as unknown as THREE.Node<'vec2'>); // three can divide by it, its types don't say so
  let sum: THREE.Node<'float'> = float(0);
  let weights: THREE.Node<'float'> = float(0);
  for (const x of [-1, 0, 1])
    for (const y of [-1, 0, 1]) {
      const at = uv().add(pixel.mul(vec2(x, y)));
      const weight = reachAt(at).sub(reach).abs().div(reach).mul(-50).exp();
      sum = sum.add(dimmed.sample(at).r.mul(weight));
      weights = weights.add(weight);
    }
  const shaded = mix(sum.div(weights), 1, smoothstep(AO_FROM, AO_TO, reach));
  let lit: THREE.Node<'vec3'> = colour.rgb.mul(mix(shaded, 1, scenePass.getTextureNode('velocity').b.min(1)));
  if (shaftLight) {
    const shafts = godrays(depth, camera, shaftLight);
    // Half-resolution shafts are already accumulated by the temporal resolve.
    if (budget) budget.shafts = shafts;
    sized.push((scale) => (shafts.resolutionScale = 0.5 * scale));
    shafts.raymarchSteps.value = 36;
    shafts.density.value = 1.1;
    shafts.maxDensity.value = 0.75;
    // Lit air scatters most of its light onwards, so the shafts show looking towards the sun and are a faint haze away
    // from it. The sky's own colour already is all the air in front of it, so away from the sun it keeps that colour.
    const way = uniform(camera.matrixWorld).mul(vec4(getViewPosition(uv(), depth.r, uniform(camera.projectionMatrixInverse)).normalize(), 0)).xyz;
    const towards = way.dot(sunDirection).max(0).pow(4).mul(0.55).add(step(depth.r, 0.9999999).mul(0.25));
    // Looking down at the road, up to the horizon and a little above it, where the far bend and its posts stand.
    const clear = mix(ROAD_SHAFTS, 1, max(smoothstep(-0.02, 0.14, way.y), step(0.9999999, depth.r)));
    // Among trees the air is full of what they shed and breathe out; in the open there is far less in it to light up.
    lit = lit.add(sunColor.mul(sunStrength).mul(towards).mul(shafts.getTextureNode().r).mul(mix(0.4, 1, canopy)).mul(clear).mul(SHAFTS));
  }
  if (banks) lit = banks.apply(lit, depth.r, camera);
  const small = rtt(vec4(lit, colour.a));
  sized.push((scale) => small.setResolutionScale(scale));
  const gathered = (upscale ? gatheredPicture : traa)(small, depth, scenePass.getTextureNode('velocity'), camera);
  const unfollow = followSceneScale((scale) => sized.forEach((set) => set(scale)));
  // In speed the road and verges near the camera streak past, the car left sharp; none in the lite mode. After the
  // gathering, which would take the streaks' noise for detail, and before the glare, so a streaked light glows as one.
  const sharp = (at: THREE.Node<'vec2'>) => step(STREAK_OVER, scenePass.getTextureNode('velocity').sample(at).b);
  const smooth = lite ? gathered : speedBlurred((gathered as unknown as { getTextureNode(): THREE.TextureNode }).getTextureNode(), depth, camera, sharp, budget?.effects); // three has it, its types don't
  // What is brighter than white paper in the sun (the sky round the sun, glints, lamps) spills a little light around it.
  const glare = bloom(smooth, 0.3, 0.7, 1);
  // The scene pass owns the lifetime of these targets, including a parked showroom's.
  scenePass.addEventListener('dispose', () => {
    unfollow();
    occlusion.dispose();
    small.dispose();
    gathered.dispose();
    glare.dispose();
  });
  if (budget) budget.glare = glare;
  if (budget?.effects) {
    const { effects } = budget;
    const { scale } = budget;
    effects.set('glare', (share) => glare.setResolutionScale(0.5 * share));
    effects.set('occlusion', (share) => (occlusion.resolutionScale = 0.5 * scale * share));
    const { shafts } = budget;
    if (shafts) effects.set('shafts', (share) => (shafts.resolutionScale = 0.5 * scale * share));
    // The scene and all that follows its size.
    effects.set('scene', (share) => sized.forEach((set) => set(scale * share)));
  }
  const corner = uv().sub(0.5).lengthSq();
  // In daylight preserve detail in shaded foliage. Compress only the bright end before
  // NeutralToneMapping rolls it off, keeping the hue of glints on paint and glass.
  if (daylight) {
    const exposed = smooth.rgb.add(glare.rgb).max(0).mul(daylight);
    const peak = max(exposed.r, max(exposed.g, exposed.b));
    const shoulder = peak.sub(0.55).max(0).mul(0.18).add(1);
    return vec4(exposed.mul(corner.mul(-0.29).add(1.02)).div(shoulder), smooth.a);
  }
  // A film's curve round middle grey: the shade a little deeper and the light a little brighter, each colour by itself.
  const developed = smooth.rgb.add(glare.rgb).max(0).div(0.18).pow(CONTRAST).mul(0.18);
  return vec4(developed.mul(corner.mul(-0.45).add(1.03)), smooth.a);
}
