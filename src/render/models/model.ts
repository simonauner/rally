import * as THREE from 'three/webgpu';

/**
 * A car model from Blender (blender/export.py): the 'body' shell and loose details, with one material
 * per vertex. Material names are looked up in the car's palette in carMesh.ts.
 */
interface ModelPart {
  name: string;
  /** The part's origin in car coordinates. */
  at: [number, number, number];
  /** On a tyre and a rim: the lip of the rim (the car's own, for a tyre), its radius and how far out it reaches (x, m). */
  lip?: [number, number];
  /** Base64: positions in mm (int16, relative to `at`), material index (uint8) and triangles (uint16). */
  pos: string;
  mat: string;
  /** Base64, on cast panels: each point's normal (int8 × 3) where the surface's own is known, 0 0 0 where the triangles' is used. */
  nor?: string;
  /** Base64, when the car was exported with `-- ao`: each point's baked ambient occlusion (uint8, 255 = open). */
  occ?: string;
  index: string;
}

export interface ModelData {
  materials: string[];
  parts: ModelPart[];
}

export function bytes(b64: string): ArrayBuffer {
  const s = atob(b64);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a.buffer;
}

/** A thing with a picture on it, from blender/pictured.py. Base64: positions, normals, texture coordinates and triangles. */
export interface PicturedData {
  /** The positions' unit (mm); 0.1 without it. */
  step?: number;
  /** Base64, on a thing in plain colours: each point's place in `colors` (uint8). Its picture is only the occlusion. */
  mat?: string;
  colors?: number[];
  pos: string;
  nor: string;
  uv: string;
  index: string;
}

/** Its geometry; `mirrored` swaps left and right. */
export function picturedGeometry(d: PicturedData, mirrored = false): THREE.BufferGeometry {
  const pos = Float32Array.from(new Int16Array(bytes(d.pos)), (v) => (v * (d.step ?? 0.1)) / 1000);
  const nor = Float32Array.from(new Int8Array(bytes(d.nor)), (v) => v / 127);
  const index = new Uint16Array(bytes(d.index));
  if (mirrored) {
    for (let i = 0; i < pos.length; i += 3) {
      pos[i]! *= -1;
      nor[i]! *= -1;
    }
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bytes(d.uv)), 2, true));
  if (d.mat) {
    const colors = d.colors!.map((c) => new THREE.Color(c).toArray());
    g.setAttribute('color', new THREE.Float32BufferAttribute([...new Uint8Array(bytes(d.mat))].flatMap((m) => colors[m]!), 3));
  }
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/**
 * Computes the normals from the triangles and turns each by its 'lean': what the surface's own normal differed from
 * the triangles' when the part was whole. A cast panel is so shaded as its even surface and not as its few
 * triangles, which glossy paint shows as blotches, and a dent still turns the normals where it is.
 */
export function shade(g: THREE.BufferGeometry) {
  // A body panel's windows are drawn as a mesh of their own on the same vertices (separateWindows), so its own index leaves them out.
  const index = (g.userData.whole as THREE.BufferAttribute | undefined) ?? g.index!;
  const normal = g.getAttribute('normal') as THREE.BufferAttribute;
  const n = normal.array as Float32Array;
  addTriangles(g.getAttribute('position').array as Float32Array, index.array, n);
  const lean = g.getAttribute('lean')?.array;
  for (let i = 0; i < n.length; i += 3) {
    let x = n[i]!, y = n[i + 1]!, z = n[i + 2]!;
    let l = Math.sqrt(x * x + y * y + z * z) || 1;
    x /= l;
    y /= l;
    z /= l;
    if (lean) {
      x += lean[i]!;
      y += lean[i + 1]!;
      z += lean[i + 2]!;
      l = Math.sqrt(x * x + y * y + z * z) || 1;
      x /= l;
      y /= l;
      z /= l;
    }
    n[i] = x;
    n[i + 1] = y;
    n[i + 2] = z;
  }
  normal.needsUpdate = true;
}

/**
 * Sums up in `n` each vertex's triangles' normals, a large triangle counting for more: three's computeVertexNormals on
 * the plain arrays, several times as fast. It runs in the middle of a crash.
 */
function addTriangles(p: Float32Array, index: ArrayLike<number>, n: Float32Array) {
  n.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]! * 3, b = index[t + 1]! * 3, c = index[t + 2]! * 3;
    const bx = p[b]!, by = p[b + 1]!, bz = p[b + 2]!;
    const ux = p[c]! - bx, uy = p[c + 1]! - by, uz = p[c + 2]! - bz;
    const vx = p[a]! - bx, vy = p[a + 1]! - by, vz = p[a + 2]! - bz;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[a]! += x;
    n[a + 1]! += y;
    n[a + 2]! += z;
    n[b]! += x;
    n[b + 1]! += y;
    n[b + 2]! += z;
    n[c]! += x;
    n[c + 1]! += y;
    n[c + 2]! += z;
  }
}

/** The part's geometry with the attribute 'mat' (material index) and 'rest' (rest position, for colour fields that should follow dents). */
export function partGeometry(p: ModelPart): THREE.BufferGeometry {
  const mm = new Int16Array(bytes(p.pos));
  const pos = new Float32Array(mm.length);
  for (let i = 0; i < mm.length; i++) pos[i] = mm[i]! / 1000;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('rest', new THREE.BufferAttribute(pos.slice(), 3));
  g.setAttribute('mat', new THREE.BufferAttribute(Float32Array.from(new Uint8Array(bytes(p.mat))), 1));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(p.index)), 1));
  if (p.occ) g.setAttribute('occ', new THREE.BufferAttribute(Float32Array.from(new Uint8Array(bytes(p.occ)), (o) => o / 255), 1));
  g.computeVertexNormals();
  if (p.nor) {
    const own = new Int8Array(bytes(p.nor));
    const normal = g.getAttribute('normal');
    const lean = new Float32Array(own.length);
    const v = new THREE.Vector3();
    for (let i = 0; i < normal.count; i++) {
      v.set(own[i * 3]!, own[i * 3 + 1]!, own[i * 3 + 2]!);
      if (v.lengthSq() > 0) v.normalize().sub({ x: normal.getX(i), y: normal.getY(i), z: normal.getZ(i) }).toArray(lean, i * 3);
    }
    g.setAttribute('lean', new THREE.BufferAttribute(lean, 3));
    shade(g);
  }
  return g;
}
