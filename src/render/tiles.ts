import * as THREE from 'three/webgpu';

/**
 * The default tile size (m) for bushes and the edge forest (dense trees use smaller tiles), and the road in pieces this long, so the ones
 * out of sight are culled. A tile is drawn whole once any of it is within the fog's reach, so smaller tiles draw less in
 * fog and at night; a tile each costs its own draw calls, so smaller ones draw more. On Grinsbol 400 m drew 7.6 M triangles
 * in clear weather, 200 m 4.7 M for the same draw calls, 128 m 4.1 M for a fifth more, and 80 m 3.5 M for three quarters more.
 */
export const TILE = 200;
/** The name of every tiled mesh, which `tileCuller` hides beyond the fog. */
export const TILE_NAME = 'tile';
/** Extra room in metres for wind and for saplings that tip within a tile. */
export const SWAY_MARGIN = 4;

/**
 * Hides the tiles of a built stage (ground, trees, bushes, edge forest) that lie wholly beyond `far` (the fog's far
 * end) from `eye`: frustum culling alone would still draw them up to the camera's far plane, hidden in the fog.
 */
export function tileCuller(stageGroup: THREE.Object3D): (eye: THREE.Vector3, far: number) => void {
  const tiles: { mesh: THREE.Object3D; sphere: THREE.Sphere; limit: number }[] = [];
  stageGroup.traverse((o) => {
    if (o.name !== TILE_NAME) return;
    // An instanced mesh's sphere holds its instances, a plain mesh's its geometry.
    const sphere = o instanceof THREE.InstancedMesh ? o.boundingSphere : (o as THREE.Mesh).geometry.boundingSphere;
    o.updateWorldMatrix(true, false);
    // A flat strip of trees can have a very tall bounding sphere. Test its static
    // world box for each camera (including shadows and reflections) instead.
    // Full-sized falling trees leave the batch. Saplings turn in place.
    if (o instanceof THREE.InstancedMesh) {
      o.computeBoundingBox();
      const bounds = o.boundingBox!.clone().applyMatrix4(o.matrixWorld);
      if (o.userData.root) bounds.expandByScalar(SWAY_MARGIN);
      o.intersectsFrustum = (frustum) => frustum.intersectsBox(bounds);
    }
    tiles.push({ mesh: o, limit: o.userData.groundDetail ? 125 : Infinity, sphere: sphere!.clone().applyMatrix4(o.matrixWorld) });
  });
  return (eye, far) => {
    for (const t of tiles) t.mesh.visible = t.sphere.center.distanceTo(eye) - t.sphere.radius < Math.min(far, t.limit);
  };
}

/**
 * Splits an instanced mesh into one per square of the given size, by where each instance stands, so the ones out of sight are
 * culled; a single mesh along the whole stage is always drawn, in every shadow cascade too.
 */
export function tiled(inst: THREE.InstancedMesh, size = TILE): THREE.InstancedMesh[] {
  const m = inst.instanceMatrix.array;
  const tiles = new Map<string, number[]>();
  for (let i = 0; i < inst.count; i++) {
    const key = `${Math.floor(m[i * 16 + 12]! / size)},${Math.floor(m[i * 16 + 14]! / size)}`;
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, (tile = []));
    tile.push(i);
  }
  const color = new THREE.Color();
  return [...tiles.values()].map((ids) => {
    const out = new THREE.InstancedMesh(inst.geometry, inst.material, ids.length);
    ids.forEach((id, n) => {
      out.instanceMatrix.array.set(m.subarray(id * 16, id * 16 + 16), n * 16);
      if (inst.instanceColor) out.setColorAt(n, color.fromArray(inst.instanceColor.array, id * 3));
    });
    out.castShadow = inst.castShadow;
    out.receiveShadow = inst.receiveShadow;
    out.name = TILE_NAME;
    out.userData.source = ids;
    out.computeBoundingSphere();
    return out;
  });
}
