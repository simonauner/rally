import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarModel } from '../physics/params';

type Fit = {
  /** Lens centres in mm, measured from the car origin. X positions on one side. */
  x: number[];
  y: number;
  z: number;
  radius: number;
  /** A hood moulding tapers into the bonnet at this depth and height. */
  hood?: [depth: number, height: number];
  /** For exposed lights, carry the brackets back to the grille or bumper. */
  back?: number;
  drop?: number;
  black?: boolean;
};

const kvarn: Fit = { x: [89, 267], y: 120, z: 2055, radius: 85, back: 1905 };
const mesa: Fit = { x: [106, 318], y: 221, z: 1880, radius: 98, hood: [315, 176] };

// The same kit fits each car on its own brackets or a moulded bonnet pod.
export const FRONT_LIGHTS: Record<CarModel['body'], Fit> = {
  kvarn240: kvarn,
  kvarn240Turbo: kvarn,
  ljung1600: { x: [182, 506], y: 116, z: 1862, radius: 82, drop: 202, back: 1640 },
  corbeauGt: { x: [99, 297], y: 256, z: 1590, radius: 92, hood: [304, 232] },
  nami16: { x: [83, 249], y: 137, z: 1998, radius: 78, back: 1800 },
  kaze18r: { x: [92, 276], y: 230, z: 1850, radius: 84, hood: [315, 178] },
  bayern3: { x: [84, 252], y: 125, z: 2082, radius: 79, back: 1910 },
  henryTurbo4x4: mesa,
  hoshi4wd: { x: [91, 273], y: 249, z: 2025, radius: 83, hood: [320, 256] },
  volpeTurbo: { x: [91, 273], y: 155, z: 1892, radius: 86, back: 1720 },
  brenner5t: { x: [185, 551], y: 138, z: 2028, radius: 87, drop: 201, back: 1868 },
  soraTurbo: { x: [103, 309], y: 303, z: 1975, radius: 94, hood: [350, 285] },
  soraRally: { x: [105, 313], y: 332, z: 2070, radius: 94, hood: [345, 297], drop: 86, black: true },
  henryHatch: { x: [73, 219, 365], y: 335, z: 2042, radius: 67, hood: [322, 310], black: true },
  corbeauRally: { x: [69, 207, 345], y: 273, z: 1808, radius: 63, hood: [330, 260], black: true },
  arashiTurbo: { x: [96, 288], y: 273, z: 1858, radius: 87, hood: [289, 243] },
};

function centres(f: Fit) {
  return [...f.x.map(x => -x).reverse(), ...f.x].map(x => ({
    x, y: f.y - (Math.abs(x) === f.x[0] ? 0 : f.drop ?? 0),
    z: f.z - (f.hood ? 26 * (x / f.x.at(-1)!) ** 2 : 0),
  }));
}

// A continuous scalloped shell. Each section runs from the lower lip over the
// front edge and back into the bonnet. The short skirts sink into the paint.
function pod(f: Fit) {
  const [depth, end] = f.hood!;
  const lights = centres(f);
  const half = lights.at(-1)!.x + f.radius + 12;
  const vertices: number[] = [], indices: number[] = [];
  const count = lights.length * 16;
  const r = f.radius + 12;
  for (let i = 0; i <= count; i++) {
    const x = (2 * i / count - 1) * half;
    const c = lights.reduce((a, b) => Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b);
    const side = Math.abs(x) / half;
    const z = f.z - 26 * side ** 2 - 17;
    const rise = Math.sqrt(Math.max(0, r*r - (x-c.x)**2));
    const top = c.y + Math.max(rise, 0.53*r);
    const bottom = c.y - r + 4;
    const tail = end - 54 * side ** 2;
    const section: [number, number][] = [
      [bottom - 26, z - 74], [bottom, z - 6], [bottom + 6, z],
      [top - 12, z], [top - 3, z - 4], [top, z - 15],
      [top - 5, z - 52], [top * 0.61 + tail * 0.39, f.z - depth * 0.59],
      [tail, f.z - depth], [bottom - 35, f.z - depth * 0.64],
    ];
    const n = section.length;
    for (const [j, [y, forward]] of section.entries()) {
      vertices.push(x, y, forward);
      const a = i*n+j, b = i*n+(j+1)%n;
      if (i < count) indices.push(a, a+n, b, b, a+n, b+n);
      if (j > 0 && j < n-1) {
        if (i === 0) indices.push(0, j, j+1);
        if (i === count) indices.push(i*n, a+1, a);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildFrontLights(body: CarModel['body'], paint: THREE.Color, lens: THREE.Material) {
  const fit = FRONT_LIGHTS[body];
  const assembly = new THREE.Group();
  assembly.scale.setScalar(0.001);
  const metal = new THREE.MeshStandardNodeMaterial({ color: 0x292d32, roughness: 0.5 });
  const rim = new THREE.MeshStandardNodeMaterial({ color: fit.hood ? 0x888d91 : 0xc3c7c9, roughness: 0.32, metalness: 0.38 });
  const dark: THREE.BufferGeometry[] = [], rings: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  const r = fit.radius;
  const radius = r - 9;
  for (const {x, y, z} of centres(fit)) {
    const shell = new THREE.LatheGeometry([
      new THREE.Vector2(0,-84), new THREE.Vector2(r*.45,-81), new THREE.Vector2(r*.8,-64),
      new THREE.Vector2(r-3,-39), new THREE.Vector2(r-3,-18), new THREE.Vector2(r,-14),
      new THREE.Vector2(r,0), new THREE.Vector2(radius-1,0),
    ], 32).rotateX(Math.PI/2);
    dark.push(shell.translate(x,y,z));
    rings.push(new THREE.TorusGeometry(radius+3, 3.2, 6, 32).translate(x,y,z));
    const face = new THREE.CircleGeometry(radius, 32);
    const pos = face.getAttribute('position');
    face.setAttribute('lens', new THREE.Float32BufferAttribute(Array.from({ length: pos.count }, (_, i) =>
      [pos.getX(i)/radius, pos.getY(i)/radius, radius/1000, radius/1000]).flat(), 4));
    glass.push(face.translate(x,y,z+0.5));
    if (fit.back) {
      const railY = fit.drop && y < fit.y ? y+r+12 : y-r-12;
      const length = z-35-fit.back;
      dark.push(new THREE.BoxGeometry(36, 18, length).translate(x, railY, fit.back+length/2));
      dark.push(new THREE.CylinderGeometry(15, 15, 40, 10).translate(x, (railY+y+Math.sign(railY-y)*(r-14))/2, z-48));
    }
  }
  if (fit.hood) assembly.add(new THREE.Mesh(pod(fit), fit.black ? metal : new THREE.MeshStandardNodeMaterial({ color: paint, roughness: 0.36 })));
  assembly.add(new THREE.Mesh(mergeGeometries(dark), metal), new THREE.Mesh(mergeGeometries(rings), rim), new THREE.Mesh(mergeGeometries(glass), lens));
  assembly.traverse(o => o.castShadow = o.receiveShadow = true);
  return assembly;
}
