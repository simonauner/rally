import * as THREE from 'three/webgpu';
import { TILE_NAME } from './tiles';

/**
 * Let the loading screen cover the cost of building the pipelines of scenery first seen down the road.
 * Use the actual colour attachments, lights, shadow maps and reflection camera. A screen compile misses
 * both the scene's multiple outputs and the single output in the paint reflection.
 *
 * One mesh per material, even for a long stage. Prefer a tile already in view. For tiles hidden
 * by distance ask for no instances or vertices: Three creates the pipeline before checking the
 * draw count. Instanced tiles share geometry, so only change the count on the instance batch.
 */
export function prepareStagePipelines(stage: THREE.Object3D) {
  const samples = new Map<THREE.Material, THREE.Mesh>();
  stage.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    // The dwarf pines at landmarks can be a single untiled batch, first seen in the mirror.
    if (o.name !== TILE_NAME && !(o.visible && o.geometry.hasAttribute('card'))) return;
    const previous = samples.get(o.material);
    if (!previous || (!previous.visible && o.visible)) samples.set(o.material, o);
  });

  const restore: (() => void)[] = [];
  for (const mesh of samples.values()) {
    const { visible, frustumCulled } = mesh;
    if (!visible) {
      if (mesh instanceof THREE.InstancedMesh) {
        const count = mesh.count;
        mesh.count = 0;
        restore.push(() => { mesh.count = count; });
      } else {
        const range = mesh.geometry.drawRange;
        const count = range.count;
        range.count = 0;
        restore.push(() => { range.count = count; });
      }
    }
    mesh.visible = true;
    mesh.frustumCulled = false;
    restore.push(() => {
      mesh.visible = visible;
      mesh.frustumCulled = frustumCulled;
    });
  }
  return () => { for (const undo of restore) undo(); };
}
