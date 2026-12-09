import * as THREE from 'three/webgpu';
import { POLE_HEIGHT, POLE_RADIUS, type Barriers } from '../physics/barriers';
import type { Stage } from '../physics/stage';

const COLORS = { post: 0x2b2b2b, red: 0xd32f2f, white: 0xf5f5f5 };

/** Edge posts: red snow poles in winter, white otherwise. */
export const poleColor = (stage: Stage) => (stage.def.winter ? 0xd8432f : 0xffffff);

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * The barrier parts and knocked-over edge posts, which follow the physics in physics/barriers.ts. A fallen post
 * is hidden in the stage's instanced posts (the tiles in `stageGroup` with `poleIds`) and drawn on its own.
 */
export function buildBarriers(barriers: Barriers, stage: Stage, stageGroup: THREE.Object3D) {
  const group = new THREE.Group();
  const mats = Object.fromEntries(Object.entries(COLORS).map(([k, color]) => [k, new THREE.MeshToonMaterial({ color })]));
  const meshes = barriers.parts.map((p) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p.size.x, p.size.y, p.size.z), mats[p.color]);
    m.castShadow = true;
    group.add(m);
    return m;
  });

  const instances = new Map<number, { mesh: THREE.InstancedMesh; n: number; matrix: THREE.Matrix4 }>();
  stageGroup.traverse((o) => {
    const ids = o.userData.poleIds as number[] | undefined;
    if (!ids) return;
    const mesh = o as THREE.InstancedMesh;
    ids.forEach((id, n) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(n, matrix);
      instances.set(id, { mesh, n, matrix });
    });
  });
  const poleGeo = new THREE.CylinderGeometry(POLE_RADIUS, POLE_RADIUS, POLE_HEIGHT, 6);
  const poleMat = new THREE.MeshToonMaterial({ color: poleColor(stage) });
  const fallen: THREE.Mesh[] = [];
  const setInstance = (pole: number, matrix: THREE.Matrix4) => {
    const inst = instances.get(pole);
    if (!inst) return;
    inst.mesh.setMatrixAt(inst.n, matrix);
    inst.mesh.instanceMatrix.needsUpdate = true;
  };

  const update = () => {
    barriers.parts.forEach((p, i) => {
      meshes[i]!.position.copy(p.pos);
      meshes[i]!.quaternion.copy(p.quat);
    });
    // After a reset the posts stand again (also if a post fell again in the same frame).
    if (fallen.some((m, i) => m.userData.pole !== barriers.fallen[i]?.pole)) {
      for (const m of fallen.splice(0)) {
        setInstance(m.userData.pole, instances.get(m.userData.pole)?.matrix ?? HIDDEN);
        group.remove(m);
      }
    }
    for (let i = fallen.length; i < barriers.fallen.length; i++) {
      setInstance(barriers.fallen[i]!.pole, HIDDEN);
      const m = new THREE.Mesh(poleGeo, poleMat);
      m.userData.pole = barriers.fallen[i]!.pole;
      m.castShadow = true;
      group.add(m);
      fallen.push(m);
    }
    barriers.fallen.forEach((p, i) => {
      fallen[i]!.position.copy(p.pos);
      fallen[i]!.quaternion.copy(p.quat);
    });
  };
  update();
  return { group, update };
}
