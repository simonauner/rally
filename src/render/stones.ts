import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, materialColor, mix, normalViewGeometry, normalWorldGeometry, positionWorld, smoothstep } from 'three/tsl';
import { rng } from '../physics/rng';
import { drawnTile } from './foliage';
import { bumped } from './lighting';
import { towards } from './trees';
import { detailTexture } from './detailTexture';

/**
 * The stone of this radius: a rounded lump with a few faces broken flat, smooth between them.
 */
export function stone(radius: number, seed: number, detail = 2): THREE.BufferGeometry {
  const r = rng(seed);
  const geo = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
  const breaks = Array.from({ length: 7 }, () => ({ way: towards(r() * Math.PI * 2, Math.acos(1 - 2 * r())), at: 0.62 + r() * 0.3 }));
  const p = geo.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Pulled in to each break's plane where it lies outside it.
    let k = 1;
    for (const b of breaks) k = Math.min(k, b.at / Math.max(1e-3, v.dot(b.way)));
    p.setXYZ(i, ...v.multiplyScalar(k * radius * (0.96 + r() * 0.08)).toArray());
  }
  geo.computeVertexNormals();
  // Unused, but the block it stands in for has it.
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.count * 2), 2));
  return geo;
}

let picture: THREE.DataTexture | undefined;
/**
 * A stone's face, repeating: blotches of lighter and darker mineral, its grains, and cracks running across it. In red
 * its tone around a half, in green its height from 0 to 1 (the cracks lowest), in blue where a crust of lichen grows.
 */
function stoneTexture(): THREE.DataTexture {
  if (picture) return picture;
  const N = 512;
  const r = rng(307);
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
  const ink = (tone: number, height: number, lichen: number) => `rgb(${byte(tone)},${byte(height)},${byte(lichen)})`;
  const blotches = Array.from({ length: 320 }, () => ({ x: r() * N, y: r() * N, rad: 14 + r() * 60, tone: 0.34 + r() * 0.3, height: 0.5 + r() * 0.3 }));
  const grains = Array.from({ length: 9000 }, () => ({ x: r() * N, y: r() * N, rad: 0.5 + r() * 1.4, tone: r() < 0.4 ? 0.74 + r() * 0.2 : 0.16 + r() * 0.2 }));
  // Each wanders on from where it began, turning a little at every step, and some fork.
  const cracks = Array.from({ length: 34 }, () => {
    let x = r() * N;
    let y = r() * N;
    let a = r() * Math.PI * 2;
    const points = [[x, y]];
    for (let i = 4 + Math.floor(r() * 12); i > 0; i--) {
      a += (r() - 0.5) * 1.1;
      const step = 8 + r() * 22;
      points.push([(x += Math.cos(a) * step), (y += Math.sin(a) * step)]);
    }
    return { points, wide: 1.2 + r() * r() * 3 };
  });
  const crusts = Array.from({ length: 46 }, () => {
    const x = r() * N;
    const y = r() * N;
    const spread = 5 + r() * 14;
    return Array.from({ length: 5 + Math.floor(r() * 14) }, () => ({ x: x + (r() - 0.5) * 2 * spread, y: y + (r() - 0.5) * 2 * spread, rad: 3 + r() * 9, tone: 0.6 + r() * 0.08 }));
  }).flat();
  const data = drawnTile(N, N, ink(0.5, 0.62, 0), (ctx) => {
    for (const b of blotches) {
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.rad);
      g.addColorStop(0, ink(b.tone, b.height, 0));
      g.addColorStop(1, `rgba(${byte(b.tone)},${byte(b.height)},0,0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.rad, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const g of grains) {
      ctx.fillStyle = ink(g.tone, 0.66, 0);
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    // A worn, darker hollow along each crack, and in it the crack itself.
    for (const [widen, tone, height] of [
      [3.2, 0.36, 0.38],
      [1, 0.12, 0.02],
    ] as const) {
      for (const c of cracks) {
        ctx.strokeStyle = ink(tone, height, 0);
        ctx.lineWidth = c.wide * widen;
        ctx.beginPath();
        c.points.forEach(([x, y], i) => (i ? ctx.lineTo(x!, y!) : ctx.moveTo(x!, y!)));
        ctx.stroke();
      }
    }
    for (const c of crusts) {
      ctx.fillStyle = ink(c.tone, 0.78, 1);
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.rad, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  picture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.magFilter = THREE.LinearFilter;
  picture.generateMipmaps = true;
  picture.anisotropy = 4;
  picture.needsUpdate = true;
  return picture;
}

/** Metres one repeat of the stone's picture covers, and how deep its relief is. */
const REPEAT = 1.1;
const RELIEF = 0.012;
/** The moss on a stone that has lain long, as the forest floor's (FLOOR in stage.ts). */
export const MOSS = 0x5a7438;
/** The crust of lichen: pale grey-green. */
const LICHEN = 0xa3a68a;

/**
 * Lays a stone's face on `material`, in its own colour: the picture by the stone's place in the world, from the three
 * sides and each where the stone faces it, so no side is smeared and stones lying together share their grain. With
 * `top`, the stone has lain long: lichen grows on it, and what faces up is covered in that colour (moss, or snow).
 */
export function stoned<T extends THREE.NodeMaterial>(material: T, top?: number): T {
  const p = positionWorld.div(REPEAT);
  const facing = normalWorldGeometry.abs().pow(4);
  const share = facing.div(facing.x.add(facing.y).add(facing.z));
  const face = detailTexture(stoneTexture(), p.zy).mul(share.x).add(detailTexture(stoneTexture(), p.xz.add(0.37)).mul(share.y)).add(detailTexture(stoneTexture(), p.xy.add(0.71)).mul(share.z));
  const bare = ((material.colorNode ?? materialColor) as THREE.Node<'vec3'>).mul(face.r.sub(0.5).mul(1.2).add(1));
  if (top === undefined) material.colorNode = bare;
  else {
    const crusted = mix(bare, color(LICHEN).mul(face.r.add(0.45)), face.b.mul(0.55));
    // On what faces up, ragged by the stone's own grain, and in patches some decimetres across.
    const patches = detailTexture(stoneTexture(), p.xz.mul(0.21).add(0.53)).r;
    const cover = smoothstep(0.62, 0.9, normalWorldGeometry.y.add(face.r.sub(0.5).mul(0.8))).mul(smoothstep(0.4, 0.52, patches));
    material.colorNode = mix(crusted, color(top).mul(face.g.mul(0.5).add(0.7)), cover);
  }
  material.normalNode = bumped(normalViewGeometry, face.g.mul(RELIEF));
  return material;
}
