import * as THREE from 'three/webgpu';
import type { Barriers } from '../physics/barriers';
import type { Stage } from '../physics/stage';
import { pictureBox } from './pictureBox';

const COLORS = { post: 0x2b2b2b, red: 0xd32f2f, white: 0xf5f5f5 };

/** A red arrow head on white, pointing right as seen, or left; side by side the boards read as one row, >>>>. */
function arrowTexture(dir: 'left' | 'right') {
  const [w, h] = [128, 104];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f5f5f5';
  g.fillRect(0, 0, w, h);
  if (dir === 'left') g.setTransform(-1, 0, 0, 1, w, 0);
  g.fillStyle = '#d32f2f';
  g.beginPath();
  for (const [x, y] of [[0.04, 0], [0.54, 0], [0.96, 0.5], [0.54, 1], [0.04, 1], [0.46, 0.5]] as const) g.lineTo(x * w, y * h);
  g.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Edge posts: red snow poles in winter, white otherwise. */
export const poleColor = (stage: Stage) => (stage.def.winter ? 0xd8432f : 0xffffff);

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * The barrier parts, knocked-over edge posts, broken fences and sponsor signs, which follow the physics in physics/barriers.ts.
 * A fallen part is hidden in the stage's instanced meshes (those in `stageGroup` with `fallKind` and `fallIds`)
 * and drawn on its own with the same material.
 */
export function buildBarriers(barriers: Barriers, stageGroup: THREE.Object3D) {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const post = new THREE.MeshToonMaterial({ color: COLORS.post });
  // The barriers' parts in one mesh of boxes for the plain ones and one for each way the arrows point: a mesh a part
  // was up to two thirds of the draw calls on Grinsbol, many of them for barriers hidden in the fog.
  const boards: { mesh: THREE.InstancedMesh; parts: Barriers['parts'] }[] = [];
  const addBoards = (geometry: THREE.BufferGeometry, material: THREE.Material, parts: Barriers['parts']) => {
    if (!parts.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    mesh.castShadow = true;
    // They stand along the whole stage, and move when hit.
    mesh.frustumCulled = false;
    boards.push({ mesh, parts });
    group.add(mesh);
    return mesh;
  };
  const isArrow = (p: Barriers['parts'][number]) => p.color === 'left' || p.color === 'right';
  const plain = barriers.parts.filter((p) => !isArrow(p));
  const painted = addBoards(box, new THREE.MeshToonMaterial(), plain);
  plain.forEach((p, i) => painted!.setColorAt(i, new THREE.Color(COLORS[p.color as keyof typeof COLORS])));
  // The arrows on the side towards the stage (-z).
  for (const dir of ['left', 'right'] as const) {
    const parts = barriers.parts.filter((p) => p.color === dir);
    if (parts.length) addBoards(pictureBox(1, 1, 1, 'back'), new THREE.MeshToonMaterial({ map: arrowTexture(dir) }), parts);
  }

  // A tree may be in more than one mesh: a birch's trunk and its crown.
  const instances = new Map<string, { mesh: THREE.InstancedMesh; n: number; matrix: THREE.Matrix4 }[]>();
  const signs: THREE.Object3D[] = [];
  const saplings: { mesh: THREE.InstancedMesh; n: number; matrix: THREE.Matrix4 }[] = [];
  stageGroup.traverse((o) => {
    if (o.userData.signId !== undefined) signs.push(o);
    if (o.userData.sapling) {
      const mesh = o as THREE.InstancedMesh;
      for (let n = 0; n < mesh.count; n++) {
        const matrix = new THREE.Matrix4();
        mesh.getMatrixAt(n, matrix);
        saplings.push({ mesh, n, matrix });
      }
    }
    const ids = o.userData.fallIds as number[] | undefined;
    if (!ids) return;
    const mesh = o as THREE.InstancedMesh;
    ids.forEach((id, n) => {
      if (id < 0) return;
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(n, matrix);
      const key = `${o.userData.fallKind}:${id}`;
      instances.set(key, [...(instances.get(key) ?? []), { mesh, n, matrix }]);
    });
  });
  const foot = new THREE.Vector3();
  const size = new THREE.Vector3();
  barriers.plant(saplings.map(({ mesh, matrix }) => {
    foot.setFromMatrixPosition(matrix);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    return { x: foot.x, y: foot.y, z: foot.z, height: mesh.geometry.boundingBox!.max.y * size.setFromMatrixScale(matrix).y };
  }));
  /** The saplings drawn lying or falling, and whether they have come to rest: turned where they stand in their tile, so they cost no draw calls. */
  const flat = new Map<number, boolean>();
  const setSapling = (k: number, quat: THREE.Quaternion | null) => {
    const { mesh, n, matrix: stood } = saplings[k]!;
    if (quat) matrix.makeRotationFromQuaternion(quat).multiply(shift.copy(stood).setPosition(0, 0, 0)).copyPosition(stood);
    mesh.setMatrixAt(n, quat ? matrix : stood);
    mesh.instanceMatrix.needsUpdate = true;
  };
  const fallen: THREE.Object3D[] = [];
  const setInstance = (key: string, matrix: THREE.Matrix4 | null) => {
    for (const inst of instances.get(key) ?? []) {
      inst.mesh.setMatrixAt(inst.n, matrix ?? inst.matrix);
      inst.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  const turn = new THREE.Matrix4();
  const shift = new THREE.Matrix4();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();

  /** What a fallen part of `kind` that stood as `all` is drawn with: a tree is a mesh of one for each of its instances, so it keeps their colours. */
  const single = (kind: string, all: { mesh: THREE.InstancedMesh; n: number }[]): THREE.Object3D => {
    if (kind === 'tree') {
      const tree = new THREE.Group();
      for (const { mesh, n } of all) {
        const one = new THREE.InstancedMesh(mesh.geometry, mesh.userData.still ?? mesh.material, 1); // a felled tree doesn't sway
        if (mesh.instanceColor) one.setColorAt(0, color.fromArray(mesh.instanceColor.array, n * 3));
        one.castShadow = true;
        one.frustumCulled = false;
        tree.add(one);
      }
      return tree;
    }
    // The fence parts' boxes have their foot at the origin, the physics turns them about the middle; the poles' and
    // bales' meshes are centred already.
    const inst = all[0];
    const m = new THREE.Mesh(!inst || kind === 'fencePost' || kind === 'fenceSlat' ? box : inst.mesh.geometry, inst?.mesh.material ?? post);
    m.castShadow = true;
    return m;
  };

  // One of each kind of part that can fall, too small to see: the first frame, behind the loading screen, builds their
  // shaders, which froze the game when the first one was knocked over.
  const warmed = new THREE.Group();
  const seen = new Set<string>();
  for (const [key, all] of instances) {
    const kind = key.split(':')[0]!;
    const looks = `${kind}:${all.map(({ mesh }) => `${mesh.geometry.id},${[mesh.material].flat().map((m) => m.id)}`)}`;
    if (seen.has(looks)) continue;
    seen.add(looks);
    const o = single(kind, all);
    o.traverse((m) => {
      m.frustumCulled = false;
      if (m instanceof THREE.InstancedMesh) m.setMatrixAt(0, HIDDEN);
    });
    if (kind !== 'tree') o.scale.setScalar(0);
    warmed.add(o);
  }
  group.add(warmed);
  let updates = 0;

  const update = () => {
    // Called once below and once before the first frame is drawn.
    if (++updates === 3) group.remove(warmed);
    for (const { mesh, parts } of boards) {
      parts.forEach((p, i) => {
        const m = matrix.compose(p.pos, p.quat, p.size).elements;
        const drawn = mesh.instanceMatrix.array;
        // Nearly always all of them stand still, and nothing is sent to the GPU.
        if (m.every((v, k) => Math.fround(v) === drawn[i * 16 + k])) return;
        mesh.setMatrixAt(i, matrix);
        mesh.instanceMatrix.needsUpdate = true;
      });
    }
    for (const m of signs) {
      const p = barriers.signs[m.userData.signId as number]!;
      // Drawn from its foot, the physics turns it about its middle.
      m.quaternion.copy(p.quat);
      m.position.set(0, -p.size.y / 2, 0).applyQuaternion(p.quat).add(p.pos);
    }
    for (const k of flat.keys()) {
      if (barriers.flattened.has(k)) continue;
      flat.delete(k);
      setSapling(k, null);
    }
    for (const [k, p] of barriers.flattened) {
      if (flat.get(k)) continue;
      setSapling(k, p.quat);
      flat.set(k, p.resting);
    }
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
      const all = instances.get(key);
      setInstance(key, HIDDEN);
      const m = single(f.kind, all ?? []);
      if (f.kind !== 'tree' && (!all || f.kind === 'fencePost' || f.kind === 'fenceSlat')) m.scale.copy(f.size);
      // A broken wire fence loses its strands without throwing a wooden rail.
      if (f.kind === 'fenceSlat' && all?.[0]?.mesh.userData.wire) m.visible = false;
      m.userData.key = key;
      group.add(m);
      fallen.push(m);
    }
    barriers.fallen.forEach((p, i) => {
      if (p.kind === 'tree') {
        // Its instance as it stood, turned about its foot.
        turn.makeRotationFromQuaternion(p.quat).premultiply(shift.makeTranslation(p.pos.x, p.pos.y, p.pos.z)).multiply(shift.makeTranslation(-p.pos.x, -p.pos.y, -p.pos.z));
        (instances.get(fallen[i]!.userData.key) ?? []).forEach((inst, k) => {
          const one = fallen[i]!.children[k] as THREE.InstancedMesh;
          one.setMatrixAt(0, matrix.multiplyMatrices(turn, inst.matrix));
          one.instanceMatrix.needsUpdate = true;
        });
        return;
      }
      fallen[i]!.position.copy(p.pos);
      fallen[i]!.quaternion.copy(p.quat);
    });
  };
  update();
  return { group, update };
}
