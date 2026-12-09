import * as THREE from 'three/webgpu';
import type { Barriers } from '../physics/barriers';
import type { Stage } from '../physics/stage';

const COLORS = { post: 0x2b2b2b, red: 0xd32f2f, white: 0xf5f5f5 };

/** Edge posts: red snow poles in winter, white otherwise. */
export const poleColor = (stage: Stage) => (stage.def.winter ? 0xd8432f : 0xffffff);

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * The barrier parts, knocked-over edge posts and broken fences, which follow the physics in physics/barriers.ts.
 * A fallen part is hidden in the stage's instanced meshes (those in `stageGroup` with `fallKind` and `fallIds`)
 * and drawn on its own with the same material.
 */
export function buildBarriers(barriers: Barriers, stageGroup: THREE.Object3D) {
  const group = new THREE.Group();
  const mats = Object.fromEntries(Object.entries(COLORS).map(([k, color]) => [k, new THREE.MeshToonMaterial({ color })]));
  const meshes = barriers.parts.map((p) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p.size.x, p.size.y, p.size.z), mats[p.color]);
    m.castShadow = true;
    group.add(m);
    return m;
  });

  const instances = new Map<string, { mesh: THREE.InstancedMesh; n: number; matrix: THREE.Matrix4 }>();
  stageGroup.traverse((o) => {
    const ids = o.userData.fallIds as number[] | undefined;
    if (!ids) return;
    const mesh = o as THREE.InstancedMesh;
    ids.forEach((id, n) => {
      if (id < 0) return;
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(n, matrix);
      instances.set(`${o.userData.fallKind}:${id}`, { mesh, n, matrix });
    });
  });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const fallen: THREE.Mesh[] = [];
  const setInstance = (key: string, matrix: THREE.Matrix4 | null) => {
    const inst = instances.get(key);
    if (!inst) return;
    inst.mesh.setMatrixAt(inst.n, matrix ?? inst.matrix);
    inst.mesh.instanceMatrix.needsUpdate = true;
  };

  const update = () => {
    barriers.parts.forEach((p, i) => {
      meshes[i]!.position.copy(p.pos);
      meshes[i]!.quaternion.copy(p.quat);
    });
    const keyOf = (i: number) => {
      const f = barriers.fallen[i];
      return f && `${f.kind}:${f.id}`;
    };
    // After a reset the parts stand again (also if something fell again in the same frame).
    if (fallen.some((m, i) => m.userData.key !== keyOf(i))) {
      for (const m of fallen.splice(0)) {
        setInstance(m.userData.key, null);
        group.remove(m);
      }
    }
    for (let i = fallen.length; i < barriers.fallen.length; i++) {
      const f = barriers.fallen[i]!;
      const key = keyOf(i)!;
      const inst = instances.get(key);
      setInstance(key, HIDDEN);
      // The fence parts' boxes have their foot at the origin, the physics turns them about the middle; the poles' and
      // bales' meshes are centred already.
      const boxed = !inst || f.kind === 'fencePost' || f.kind === 'fenceSlat';
      const m = new THREE.Mesh(boxed ? box : inst.mesh.geometry, inst?.mesh.material ?? mats.post);
      if (boxed) m.scale.copy(f.size);
      m.userData.key = key;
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
