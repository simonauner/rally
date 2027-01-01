import * as THREE from 'three/webgpu';
import { cameraPosition, float, Fn, positionGeometry, positionLocal, positionPrevious, referenceAttribute, renderGroup, sin, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { sceneTime, previousSceneTime } from './sceneTime';
import { SWAY_MARGIN } from './tiles';
import { outsideCar } from './plantMask';
import type { Weather } from '../physics/weather';

/** Where the wind blows from: the south-west, the most common in Sweden (rad in the stage's frame, z north and x west). */
export const WIND_FROM = (3 / 4) * Math.PI;
/** The way it blows, over the ground. */
export const WIND_WAY = new THREE.Vector2(-Math.sin(WIND_FROM), -Math.cos(WIND_FROM));
const ALONG = vec2(WIND_WAY.x, WIND_WAY.y);
const ACROSS = vec2(WIND_WAY.y, -WIND_WAY.x);

/** How far the wind leans a treetop 12 m up (m), by the weather. */
const STRENGTH: Record<Weather, number> = { clear: 0.3, wetClear: 0.3, overcast: 0.32, wetOvercast: 0.32, rain: 0.5, fog: 0.1, snowfall: 0.25, thaw: 0.3 };

// Once per pass, not once per tile.
const strength = uniform(0).setGroup(renderGroup);

/** Blows as the weather does, from half to one and a half times as hard by chance: no two stages alike. */
export const setWind = (weather: Weather) => void (strength.value = STRENGTH[weather] * (0.5 + Math.random()));

/** Where each plant stands, for its material to read: the last column of its matrix, in the buffer that is already there. */
function rooted(mesh: THREE.InstancedMesh) {
  mesh.userData.root = new THREE.InterleavedBufferAttribute(mesh.instanceMatrix as unknown as THREE.InterleavedBuffer, 4, 12);
  // What bends out of the tile's sphere must not be culled.
  if (mesh.boundingSphere) mesh.boundingSphere.radius += SWAY_MARGIN;
}

export type Sway = { height?: number; tremble?: number; flexibility?: number; fade?: number };

// Stiff boughs follow the trunk without the rapid flutter of leaves.
export const CONIFER_SWAY: Sway = { flexibility: 0.1, tremble: 0 };

/**
 * Bends what `material` draws with the wind: a point `height` m over the root by the full lean, one near the root by the
 * square of its height, and one far up in step with it, or the tallest trees would bow double. The whole plant follows the
 * wind at its root, with gusts that travel over the forest. `tremble`: how much of the lean a point 1 m out from the stem
 * goes up and down by. Its meshes must be `rooted`.
 */
function swaying(material: THREE.NodeMaterial, { height = 12, tremble = 0.12, flexibility = 1, fade }: Sway) {
  material.positionNode = Fn((_: unknown, builder: THREE.NodeBuilder) => {
    const root = referenceAttribute('userData.root', 'vec4') as unknown as THREE.Node<'vec4'>;
    const at = root.xyz.toVar();
    const up = positionLocal.y.sub(at.y).max(0).toVar();
    const [x, z] = [at.xz.dot(ALONG).toVar(), at.xz.dot(ACROSS).toVar()];
    const own = at.x.mul(1.7).add(at.z.mul(2.3)).toVar();
    // Far off the sway is less than a pixel.
    // The same for both frames: the camera's own step changes it by millimetres.
    const near = smoothstep(90, 160, at.distance(cameraPosition)).oneMinus();
    const lean = up.mul(up).mul(2).div(up.add(height).mul(height)).mul(strength.mul(flexibility)).mul(near).toVar();
    const out = positionGeometry.xz.length();
    const inner = positionGeometry.dot(vec3(1.9, 1.1, 2.3)).add(own).toVar();
    const moved = (time: THREE.Node<'float'>) => {
      // Fronts 60 m apart at 6 m/s, stronger and weaker along their length.
      const gust = sin(x.mul(0.105).sub(time.mul(0.63))).mul(0.5).add(0.5)
        .mul(sin(z.mul(0.05).add(x.mul(0.037)).sub(time.mul(0.23))).mul(0.35).add(0.65)).toVar();
      const loose = gust.add(0.4);
      const along = gust.mul(1.4).add(0.3).add(sin(time.mul(2.1).add(own)).mul(loose).mul(0.3));
      const side = sin(time.mul(1.7).add(own.mul(1.3))).mul(loose).mul(0.3);
      const push = ALONG.mul(along).add(ACROSS.mul(side)).mul(lean);
      const flutter = tremble
        ? sin(time.mul(5.3).add(inner)).add(sin(time.mul(8.1).add(inner.mul(1.7))).mul(0.5)).mul(loose).mul(out).mul(strength.mul(tremble)).mul(near).mul(up.min(1))
        : float(0);
      // Lower small plants into their matching ground tint before their
      // whole tile leaves the view. Keep the same offset for motion vectors.
      const sink = fade ? smoothstep(fade * 0.6, fade, at.distance(cameraPosition)).mul(up.add(0.08)) : 0;
      return vec3(push.x, flutter.sub(sink), push.y);
    };
    if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) positionPrevious.addAssign(moved(previousSceneTime));
    return positionLocal.add(moved(sceneTime));
  })();
  // The far cascades are drawn every second and fourth frame: a moving shadow would step.
  material.castShadowPositionNode = positionLocal;
}

/** The plants of `meshes`, which share a material, sway as `swaying` says. */
export function swayed(meshes: THREE.InstancedMesh[], sway: Sway = {}): THREE.InstancedMesh[] {
  if (meshes.length) swaying(outsideCar(meshes[0]!.material as THREE.NodeMaterial), sway);
  meshes.forEach(rooted);
  return meshes;
}
