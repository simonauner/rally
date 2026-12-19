import * as THREE from 'three/webgpu';
import { getViewPosition, uniform, uv, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { sunDirection } from './lighting';
import { sunColor, sunStrength } from './sunRays';

/**
 * The `?real` trial's light: every toon material is lit smoothly instead of in two steps, so a side turned from the
 * sun is as dark as the sky leaves it, and the brightest of the picture is rolled off instead of clipped.
 */
export function realLighting(renderer: THREE.WebGPURenderer) {
  // Leaves the colours as they were tuned, up to the highlights.
  renderer.toneMapping = THREE.NeutralToneMapping;
  // Materials made as MeshToonMaterial become this one in the renderer, so this reaches them too.
  THREE.MeshToonNodeMaterial.prototype.setupLightingModel = () => new THREE.PhongLightingModel(false);
}

/**
 * The trial's picture from `scenePass`, which must also draw `velocity`: darkened where surfaces meet, lit by the shafts
 * the sun throws between what shadows `shaftLight` (none without one), gathered over the frames into smooth edges, and
 * darker towards the corners.
 */
export function realPicture(scenePass: THREE.PassNode, camera: THREE.PerspectiveCamera, shaftLight: THREE.DirectionalLight | null): THREE.Node<'vec4'> {
  const colour = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  // Half the size and a few samples a frame: the gathering over frames below smooths its noise away.
  // Without normals it works them out from the depth, which three allows and its types don't.
  const occlusion = ao(depth, null as unknown as THREE.Node, camera);
  occlusion.resolutionScale = 0.5;
  occlusion.useTemporalFiltering = true;
  occlusion.radius.value = 1.2;
  let lit: THREE.Node<'vec3'> = colour.rgb.mul(occlusion.getTextureNode().r);
  if (shaftLight) {
    const shafts = godrays(depth, camera, shaftLight);
    // Lit air scatters most of its light onwards, so the shafts show looking towards the sun and are a faint haze away from it.
    const way = uniform(camera.matrixWorld).mul(vec4(getViewPosition(uv(), depth.r, uniform(camera.projectionMatrixInverse)).normalize(), 0)).xyz;
    const towards = way.dot(sunDirection).max(0).pow(4).mul(0.8).add(0.2);
    lit = lit.add(sunColor.mul(sunStrength).mul(towards).mul(shafts.getTextureNode().r));
  }
  const smooth = traa(vec4(lit, colour.a), depth, scenePass.getTextureNode('velocity'), camera);
  // What is brighter than white paper in the sun (the sky round the sun, glints, lamps) spills a little light around it.
  const glare = bloom(smooth, 0.3, 0.7, 1);
  const corner = uv().sub(0.5).lengthSq();
  return vec4(smooth.rgb.add(glare.rgb).mul(corner.mul(-0.45).add(1.03)), smooth.a);
}
