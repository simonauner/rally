import * as THREE from 'three/webgpu';
import { unpackRGBToNormal, packNormalToRGB, float, getViewPosition, mix, normalView, property, sample, step, uniform, uv, vec4, velocity } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { canopy, sunDirection } from './lighting';
import { sunColor, sunStrength } from './sunRays';

/**
 * The `?real` trial's light: every toon material is lit smoothly instead of in two steps, so a side turned from the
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
const CONTRAST = 1.12;

/**
 * The trial's picture from `scenePass`, which must also draw `velocity`: darkened where surfaces meet, lit by the shafts
 * the sun throws between what shadows `shaftLight` (none without one), gathered over the frames into smooth edges, and
 * darker towards the corners.
 */
/**
 * How much of a mirror a pixel is, 0–1, which the wet ground says (stage.ts) and nothing else does.
 */
export const mirrorAmount = property('float', 'MirrorAmount');

/** Which way a mirror leans from the surface it was drawn on, in the camera's space: the rings rain raises in a pool (stage.ts). */
export const mirrorLean = property('vec3', 'MirrorLean');

/** What the scene pass draws to its `mirror` output for realPicture's mirror images: the normal, and how much of a mirror it is. */
export const mirrorOutput = () => vec4(packNormalToRGB(normalView.add(mirrorLean).normalize()), mirrorAmount);

/**
 * The share of a pixel's light, 0–1, that is a mirror image, which the car says (carMesh.ts) and nothing else does.
 * A crease near the surface dims the light that falls on it, not what it mirrors.
 */
export const mirroredShare = property('float', 'MirroredShare');

/** What the scene pass draws to its `velocity` output for realPicture: the motion, and beside it the mirrored share. */
export const motionOutput = () => vec4(velocity as unknown as THREE.Node<'vec2'>, mirroredShare, 1); // three's types don't say it is a node

/** `mirrors`: the scene pass also draws `mirror` (mirrorOutput), and what is a mirror shows what is on the screen where it looks. */
export function realPicture(scenePass: THREE.PassNode, camera: THREE.PerspectiveCamera, shaftLight: THREE.DirectionalLight | null, mirrors: boolean): THREE.Node<'vec4'> {
  const drawn = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  let colour: THREE.Node<'vec4'> = drawn;
  if (mirrors) {
    // One output of eight bits holds both, the normal packed as a colour (mirrorOutput): WebGPU allows four outputs of
    // this size, and the picture, the lamps' glow and the motion are three.
    scenePass.getTexture('mirror').type = THREE.UnsignedByteType;
    const mirror = scenePass.getTextureNode('mirror').a;
    const normal = sample((at) => unpackRGBToNormal(scenePass.getTextureNode('mirror').sample(at).rgb));
    // Still water is a clean mirror: no roughness to blur it by.
    const images = ssr(drawn, depth, normal as unknown as THREE.Node<'vec3'>, { metalnessNode: mirror, roughnessNode: float(0), camera });
    images.resolutionScale = 0.5;
    // A step every tenth pixel along the ray: its default of every other pixel took over half the frame in rain and showed no different.
    images.quality.value = 0.1;
    images.maxDistance.value = 60;
    images.thickness.value = 1.5;
    // Where it found something on the screen (alpha: how far off), that takes the place of the sky the ground drew
    // there (lighting.ts' mirroredAt); the image itself comes fainter the further off and the steeper it is seen.
    const found = step(1e-3, images.a).mul(mirror);
    colour = vec4(drawn.rgb.mul(found.mul(-0.7).add(1)).add(images.rgb.mul(mirror)), drawn.a);
  }
  // Half the size and a few samples a frame: the gathering over frames below smooths its noise away.
  // Without normals it works them out from the depth, which three allows and its types don't.
  const occlusion = ao(depth, null as unknown as THREE.Node, camera);
  occlusion.resolutionScale = 0.5;
  occlusion.useTemporalFiltering = true;
  occlusion.radius.value = 1.2;
  // What the surface mirrors is not dimmed with it: on a bright mirror image the occlusion's noise crawls, which the
  // gathering over frames only takes a third of.
  let lit: THREE.Node<'vec3'> = colour.rgb.mul(mix(occlusion.getTextureNode().r, 1, scenePass.getTextureNode('velocity').b));
  if (shaftLight) {
    const shafts = godrays(depth, camera, shaftLight);
    shafts.density.value = 1.1;
    shafts.maxDensity.value = 0.75;
    // Lit air scatters most of its light onwards, so the shafts show looking towards the sun and are a faint haze away
    // from it. The sky's own colour already is all the air in front of it, so away from the sun it keeps that colour.
    const way = uniform(camera.matrixWorld).mul(vec4(getViewPosition(uv(), depth.r, uniform(camera.projectionMatrixInverse)).normalize(), 0)).xyz;
    const towards = way.dot(sunDirection).max(0).pow(4).mul(0.55).add(step(depth.r, 0.9999999).mul(0.25));
    // Among trees the air is full of what they shed and breathe out; in the open there is far less in it to light up.
    lit = lit.add(sunColor.mul(sunStrength).mul(towards).mul(shafts.getTextureNode().r).mul(mix(0.4, 1, canopy)).mul(SHAFTS));
  }
  const smooth = traa(vec4(lit, colour.a), depth, scenePass.getTextureNode('velocity'), camera);
  // What is brighter than white paper in the sun (the sky round the sun, glints, lamps) spills a little light around it.
  const glare = bloom(smooth, 0.3, 0.7, 1);
  const corner = uv().sub(0.5).lengthSq();
  // A film's curve round middle grey: the shade a little deeper and the light a little brighter, each colour by itself.
  const developed = smooth.rgb.add(glare.rgb).max(0).div(0.18).pow(CONTRAST).mul(0.18);
  return vec4(developed.mul(corner.mul(-0.45).add(1.03)), smooth.a);
}
