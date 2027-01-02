import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrixInverse, mix, mx_noise_float, normalViewGeometry, positionGeometry, positionView, positionWorld, referenceAttribute, select, smoothstep, step, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { SHADOW_SIZE } from '../quality';
import { rng } from '../physics/rng';
import { detailTexture } from './detailTexture';
import { crownLighting, herbLighting, lowLighting } from './lighting';

/**
 * The foliage: flat cards that carry a drawn bough or spray of leaves, cut out along the drawing. One picture holds every drawing, in cells side by side.
 */
const CELL_W = 512;
const CELL_H = 1024;
/** The cells: a bough from above, leaves and grass sharing a cell, a spruce in profile, and conifer sprays. */
export const BOUGH = 0;
export const SPRAY = 1;
export const SPRUCE_PROFILE = 2;
export const CONIFER = 3;
const CELLS = 4;

/** Where (u, v) of cell `cell` lies in the whole picture; v = 0 is the foot of a drawing. */
export const cellUv = (cell: number, u: number, v: number): [number, number] => [(cell + u) / CELLS, v];

const grey = (v: number) => {
  const g = Math.round(255 * Math.min(1, Math.max(0, v)));
  return `rgb(${g},${g},${g})`;
};

/** A canvas `w` by `h` drawn on by `draw`, as bytes; what is left clear is `fill` grey, so the drawing's edges don't darken when it is seen small. */
function drawn(w: number, h: number, fill: number, draw: (ctx: CanvasRenderingContext2D) => void): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.lineCap = 'round';
  draw(ctx);
  const data = new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]! < 16) data[i] = data[i + 1] = data[i + 2] = fill;
  return data;
}

/** A conifer's bough seen from above, its foot at the bottom middle of the cell at `x0`: a stem with twigs to both sides, longest halfway out, all set with needles that are lighter towards the tips. */
function drawBough(ctx: CanvasRenderingContext2D, x0: number) {
  const r = rng(211);
  const cx = x0 + CELL_W / 2;
  const needles = (x: number, y: number, dx: number, dy: number, len: number, light: number) => {
    for (let d = 3; d < len; d += 4) {
      for (const side of [-1, 1]) {
        const lean = side * (0.45 + r() * 0.4);
        const [nx, ny] = [dx * Math.cos(lean) - dy * Math.sin(lean), dx * Math.sin(lean) + dy * Math.cos(lean)];
        const n = 11 + r() * 8;
        ctx.strokeStyle = grey((0.45 + r() * 0.4) * light);
        ctx.lineWidth = 2.2 + r();
        ctx.beginPath();
        ctx.moveTo(x + dx * d, y + dy * d);
        ctx.lineTo(x + dx * d + nx * n, y + dy * d + ny * n);
        ctx.stroke();
      }
    }
  };
  ctx.strokeStyle = 'rgb(120,100,80)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, CELL_H * 0.96);
  ctx.stroke();
  for (let t = 0.03; t < 0.95; t += 0.024) {
    // As wide as the card it lies on (trees.ts): from nothing at the foot to the full width 55 % out, and in to the tip.
    const half = (CELL_W / 2) * (t < 0.55 ? 0.06 + (0.94 * t) / 0.55 : (1 - t) / 0.45) * 0.94;
    for (const side of [-1, 1]) {
      // No two twigs alike, and here and there one is missing, so the bough's edge is ragged and the sky shows through it.
      if (r() < 0.1) continue;
      const a = 0.7 + r() * 0.55;
      const [dx, dy] = [side * Math.sin(a), Math.cos(a)];
      const len = Math.min((half * (0.4 + r() * 0.6)) / Math.sin(a), (CELL_H * (0.985 - t)) / Math.cos(a));
      const y = t * CELL_H;
      ctx.strokeStyle = 'rgb(110,95,75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx + dx * len, y + dy * len);
      ctx.stroke();
      const light = (0.8 + 0.5 * t) * (0.7 + r() * 0.5);
      needles(cx, y, dx, dy, len, light);
      // Fork the longer twigs near their ends, with lighter new growth.
      if (len > 95) needles(cx + dx * len * 0.6, y + dy * len * 0.6, side * 0.36, 0.93, len * 0.38, light * 1.15);
    }
  }
  needles(cx, 0, 0, 1, CELL_H * 0.97, 1.1);
}

/** One extra atlas column. The lower square is a forked pine limb seen from
 * above. The upper square is a spruce's hanging side shoots, seen in profile. */
function drawConiferSprays(ctx: CanvasRenderingContext2D) {
  const r = rng(337);
  ctx.save();
  ctx.translate(CELL_W * CONIFER, 0);
  ctx.beginPath();
  ctx.rect(2, 1, CELL_W - 4, CELL_H - 2);
  ctx.clip();
  ctx.lineCap = 'round';
  function stroke(x: number, y: number, u: number, v: number, width: number, value: number) {
    ctx.beginPath();
    ctx.strokeStyle = grey(value);
    ctx.lineWidth = width;
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  }
  // Light new needles cluster around the ends of bare, woody forks.
  const shoot = (x: number, y: number, angle: number, length: number, light: number) => {
    const dx = Math.sin(angle), dy = Math.cos(angle);
    stroke(x, y, x + dx * length, y + dy * length, 4, light * 0.53);
    for (let i = 0; i < length; i += 2.4) {
      const t = i / length;
      const span = (5 + 9 * Math.sin(t * Math.PI)) * (0.62 + 0.52 * r());
      for (const sign of [-1, 1]) {
        const a = angle + sign * (0.4 + r() * 0.88);
        const u = x + dx * i, v = y + dy * i;
        stroke(u, v, u + span * Math.sin(a), v + span * Math.cos(a), 1.75 + r() * 2.3, light * (0.52 + 0.4 * r() + 0.22 * t));
      }
    }
  };
  // Keep the woody base visible after mip filtering, even across a sky gap.
  stroke(256, 1, 256, 94, 32, 0.41);
  stroke(256, 84, 256, 222, 19, 0.44);
  stroke(256, 210, 256, 456, 10, 0.48);
  for (let tier = 0; tier < 6; tier++) {
    for (const sign of [-1, 1]) {
      const y = 55 + tier * 58 + r() * 25;
      const reach = 184 * (1 - Math.abs(tier - 2) * 0.19) * (0.8 + r() * 0.2);
      const x = 256 + sign * reach, tip = y + 94 + r() * 35;
      stroke(256, y, x, tip, 9, 0.4);
      // Leave a gap between the inner and terminal tufts on each fork.
      const gap = 1 + Math.floor(r() * 3);
      for (let i = 0; i < 6; i++) {
        if (i === gap) continue;
        const t = 0.23 + i * 0.151;
        const u = 256 + sign * t * reach, v = y + t * (tip - y);
        const a = sign * (i % 2 ? 1.17 : 0.24);
        shoot(u, v, a, 34 + r() * 32, 0.68 + 0.34 * t);
        if (i >= 4 || r() < 0.55) shoot(u, v, a - sign * 0.48, 28 + r() * 24, 0.75 + 0.26 * r());
      }
    }
  }
  // Upright terminal tufts thicken the centre in profile. The outer
  // forks still let light between the tips.
  for (let i = 0; i < 10; i++) {
    for (const sign of [-1, 1]) {
      const y = 108 + 35 * i;
      const end = 256 + sign * (11 + 36 * r());
      stroke(256, y, end, y + 22, 6, 0.53);
      shoot(end, y + 22, sign * r() * 0.74, 39 + 14 * r(), 0.82 + 0.18 * r());
    }
  }
  shoot(256, 434, 0, 60, 1);
  // Long, uneven curtains of twigs. Leave breaks between groups.
  ctx.translate(0, CELL_W);
  stroke(5, 499, 504, 499, 10, 0.57);
  for (let i = 0; i < 42; i++) {
    const x = 10 + i * 11.6, t = x / CELL_W;
    if (r() < 0.24) continue;
    const length = (42 + 326 * Math.sin(t * Math.PI)) * (0.38 + 0.74 * r());
    const arc = Math.min(471 - x, 12 + 45 * r());
    for (let j = 0; j < length; j += 23) {
      const u = x + arc * Math.sin(1.7 * j / length);
      const v = 497 - j;
      stroke(u, v, x + arc * Math.sin(1.7 * (j + 23) / length), v - 23, 5, 0.45);
      shoot(u, v, Math.PI - (0.18 + r() * 0.62), 25 + r() * 27, 0.48 + 0.38 * r() + t * 0.12);
    }
  }
  ctx.restore();
}

/** A spray of leaves on thin twigs, round and ragged at the edge, in the lower half of the cell at `x0`: dark leaves behind and light ones in front. */
function drawSpray(ctx: CanvasRenderingContext2D, x0: number) {
  const r = rng(223);
  const [cx, cy] = [x0 + CELL_W / 2, CELL_W / 2];
  ctx.strokeStyle = 'rgb(90,80,70)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(cx + Math.cos(a + 0.4) * 110, cy + Math.sin(a + 0.4) * 110, cx + Math.cos(a) * 215, cy + Math.sin(a) * 215);
    ctx.stroke();
  }
  const leaves = Array.from({ length: 340 }, () => ({ a: r() * Math.PI * 2, d: 232 * Math.sqrt(r()) ** 0.85, turn: r() * Math.PI * 2, size: 0.8 + r() * 0.5, light: 0.4 + r() * 0.6 }));
  leaves.sort((p, q) => p.light - q.light);
  for (const l of leaves) {
    ctx.save();
    ctx.translate(cx + Math.cos(l.a) * l.d, cy + Math.sin(l.a) * l.d);
    ctx.rotate(l.turn);
    ctx.scale(l.size, l.size);
    // A pointed oval with a lighter half, so each leaf reads on its own.
    ctx.fillStyle = grey(l.light * 0.85);
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.quadraticCurveTo(-4, 12, 17, 0);
    ctx.quadraticCurveTo(-4, -12, -16, 0);
    ctx.fill();
    ctx.fillStyle = grey(l.light);
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.quadraticCurveTo(-4, 12, 17, 0);
    ctx.fill();
    ctx.restore();
  }
}

// Four patches share the old grass cell. Inset the UVs to leave a strip
// of clear pixels between neighbours as the mipmaps blend at distance.
export const grassUv = (u: number, v: number): [number, number] => cellUv(SPRAY, 0.008 + u * 0.484, 0.51 + v * 0.23);

/** Shadow-receiving ground plants have no bark. Keep the same brightness
 * as the tree cards, without fetching their wood texture or testing card IDs. */
export function groundPlantMaterial(grass = false, herbs = false) {
  const mat = new THREE.MeshLambertNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const coords = grass || herbs ? varying(uv().add(referenceAttribute('userData.grassOffset', 'vec2') as unknown as THREE.Node<'vec2'>)) : uv();
  const blade = detailTexture(herbs ? herbTexture() : foliageTexture(), coords);
  mat.normalNode = normalViewGeometry;
  mat.setupLightingModel = herbs ? herbLighting : lowLighting;
  mat.maskNode = blade.a.greaterThan(mix(0.45, 0.33, smoothstep(25, 70, positionView.z.negate())));
  mat.colorNode = blade.rgb.mul(herbs ? 1.65 : 1.9);
  return mat;
}

export function grassOffsets(ids: number[], types: Uint8Array) {
  const offsets = new Float32Array(ids.length * 2);
  ids.forEach((id, i) => {
    const type = types[id]!;
    offsets[i * 2] = (type % 2) * 0.5 / CELLS;
    offsets[i * 2 + 1] = type >= 2 ? 0.25 : 0;
  });
  return new THREE.InstancedBufferAttribute(offsets, 2);
}

/** Several overlapping feet in one card. Short blades hold together in
 * the mipmaps while the sparse stalks break up the skyline at close range. */
function drawGrass(ctx: CanvasRenderingContext2D, type: number, variant = 0) {
  const r = rng(229 + type * 17 + variant * 47);
  const foot = 15;
  const blades = Array.from({ length: type === 1 ? 145 : 265 }, () => {
    const x = 0.08 + r() * 0.84;
    const tuft = Math.sin(17 * x + 0.6) + Math.cos(32 * x);
    const seed = r() < (type === 0 ? 0.09 : 0.018);
    const tall = (seed ? 0.74 : 0.28 + r() * 0.36) + tuft * 0.095;
    const lean = (r() - 0.5) * 0.37 + 0.075 * Math.cos(17 * x);
    return { x, tall, lean, seed, light: 0.52 + r() * 0.48, wide: seed ? 2 : 3 + r() * 4 };
  });
  blades.sort((a, b) => a.light - b.light);
  for (const b of blades) {
    const x = b.x * CELL_W;
    const h = CELL_H * 0.47 * b.tall * (type === 0 ? 1 : 0.73);
    const dx = Math.max(0.02 - b.x, Math.min(0.98 - b.x, b.lean)) * CELL_W;
    const tip = x + dx;
    // Taper each blade along a bowed centre line.
    const tone = b.light * 255;
    ctx.fillStyle = b.seed ? `rgb(${tone},${tone * 0.87},${tone * 0.61})` : grey(b.light);
    ctx.beginPath();
    ctx.moveTo(x - b.wide, foot);
    ctx.quadraticCurveTo(x + dx * 0.22 - b.wide * 0.5, foot + h * 0.68, tip, foot + h);
    ctx.quadraticCurveTo(x + dx * 0.22 + b.wide * 0.5, foot + h * 0.68, x + b.wide, foot);
    ctx.fill();
    if (b.seed) {
      ctx.beginPath();
      ctx.ellipse(tip, foot + h, 2.5, 15, -Math.atan2(dx, h), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Broad leaves in the shade, daisies or willowherb on open banks.
 * Draw the stalks and flowers here once, without any extra meshes. */
function drawPatch(ctx: CanvasRenderingContext2D, type: number) {
  ctx.save();
  ctx.translate(CELL_W * (SPRAY + (type % 2) * 0.5), CELL_H * (type >= 2 ? 0.75 : 0.5));
  ctx.scale(0.5, 0.5);
  ctx.beginPath();
  ctx.rect(4, 8, 504, 490);
  ctx.clip();
  drawGrass(ctx, type);
  const stems = type === 1 ? 17 : type === 0 ? 0 : 7;
  const r = rng(843 + type);
  for (let i = 0; i < stems; i++) {
    const x = 89 + r() * 334;
    const dx = (r() - 0.5) * 138;
    const y = 214 + r() * 166;
    ctx.strokeStyle = '#9baf68';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.quadraticCurveTo(x, y * 0.7, x + dx, y);
    ctx.stroke();
    if (type === 1) {
      // Offset pairs of leaves along the same curve as the stem.
      for (let j = 0; j < 8; j++) {
        const t = 0.26 + j * 0.10;
        const side = j % 2 ? 1 : -1;
        const reach = 20 + 20 * r();
        ctx.fillStyle = grey(0.62 + 0.36 * r());
        ctx.beginPath();
        ctx.ellipse(x + dx * t * t + side * reach * 0.72, 12 + (y - 12) * t * (1.4 - 0.4 * t), reach, 8 + r() * 9, side * (0.25 + 0.6 * r()), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const purple = type === 3;
      ctx.fillStyle = purple ? '#eb9aff' : i % 3 ? '#fffef5' : '#ffcc35';
      for (let j = 0; j < (purple ? 9 : 5); j++) {
        const a = j * Math.PI * 0.4;
        ctx.beginPath();
        ctx.ellipse(x + dx + (purple ? (j % 2 ? 8 : -8) : 11 * Math.cos(a)), y + (purple ? j * 10 : 10 * Math.sin(a)), 10, 7, a, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/** A canvas `w` by `h` filled with `fill` and drawn on by `draw` nine times over, so what crosses an edge comes back in at the other: it repeats both ways. */
export const drawnTile = (w: number, h: number, fill: string, draw: (ctx: CanvasRenderingContext2D) => void): Uint8Array =>
  drawn(w, h, 128, (ctx) => {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
    for (const dx of [-w, 0, w]) {
      for (const dy of [-h, 0, h]) {
        ctx.save();
        ctx.translate(dx, dy);
        draw(ctx);
        ctx.restore();
      }
    }
  });

/** Side view of the shorter sprays inside a spruce. Positive canvas Y
 * runs up the trunk in the data texture. The long branches are still geometry. */
function drawSpruceProfile(ctx: CanvasRenderingContext2D, x0: number) {
  const r = rng(131);
  const mid = x0 + CELL_W / 2;
  for (let tier = 0; tier < 25; tier++) {
    const k = tier / 24;
    for (const side of [-1, 1]) {
      const y = 172 + k * 818 + (r() - 0.5) * 32;
      const span = (14 + 218 * (1 - k) ** 0.72) * (0.66 + 0.34 * r());
      const drop = 14 + span * (0.31 + 0.19 * r());
      const light = 0.68 + 0.25 * r();
      // Dark hanging needles below. The highlights take the colour of sunlit tips or snow.
      for (let i = 0; i < 2; i++) {
        for (let u = 0; u < 1; u += 5 / span) {
          const x = mid + side * span * u;
          const h = y - drop * u * (1.55 - 0.55 * u);
          const length = (12 + span * 0.25) * (1 - u * 0.6) * (0.52 + r() * 0.6);
          ctx.beginPath();
          if (i === 0) {
            ctx.strokeStyle = grey(0.17 + r() * 0.2);
            ctx.lineWidth = 6 + r() * 6;
            ctx.moveTo(x, h);
            ctx.quadraticCurveTo(x + side * length * 0.45, h - length * 0.35, x + side * length * 0.52, h - length);
          } else {
            if (r() < 0.16) continue;
            ctx.strokeStyle = grey(light * (0.59 + 0.32 * u + 0.1 * r()));
            ctx.lineWidth = 4 + length * 0.38;
            ctx.moveTo(x, h);
            ctx.lineTo(x + side * length * 0.36, h - length * 0.34);
          }
          ctx.stroke();
        }
      }
    }
  }
}

let foliage: THREE.DataTexture | undefined;
/** The picture of every drawing, made at the first call: grey, for the tree's own colour to tint, and clear between the needles and leaves. */
function foliageTexture(): THREE.DataTexture {
  if (foliage) return foliage;
  const data = drawn(CELL_W * CELLS, CELL_H, 150, (ctx) => {
    drawBough(ctx, CELL_W * BOUGH);
    drawSpray(ctx, CELL_W * SPRAY);
    for (let type = 0; type < 4; type++) drawPatch(ctx, type);
    drawSpruceProfile(ctx, CELL_W * SPRUCE_PROFILE);
    drawConiferSprays(ctx);
  });
  foliage = new THREE.DataTexture(data, CELL_W * CELLS, CELL_H, THREE.RGBAFormat);
  foliage.colorSpace = THREE.SRGBColorSpace;
  foliage.generateMipmaps = true;
  foliage.minFilter = THREE.LinearMipmapLinearFilter;
  foliage.magFilter = THREE.LinearFilter;
  foliage.anisotropy = 4;
  foliage.needsUpdate = true;
  return foliage;
}

// A side view rooted at (0, 0.46). Branches arch upwards before the
// fine shoots hang down. Positive canvas Y is up in a DataTexture.
let winterTwigs: THREE.DataTexture | undefined;
function twigTexture(): THREE.DataTexture {
  if (winterTwigs) return winterTwigs;
  const r = rng(467);
  const data = drawn(512, 512, 190, (ctx) => {
    const stroke = (x: number, y: number, dx: number, rise: number, drop: number, width: number) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = grey(0.64 + 0.32 * r());
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + dx * 0.5, y + rise * 0.5, x + dx, y + rise - drop);
      ctx.stroke();
    };
    for (let i = 0; i < 4; i++) {
      const span = 324 + 100 * r();
      const lift = 42 + i * 109;
      const sag = 128 + i * 10 + r() * 55;
      stroke(0, 236, span, lift, sag, 4.5);
      for (let j = 0; j < 8; j++) {
        const t = 0.19 + (j + r()) * 0.098;
        const x = t * span;
        const y = 236 + t * (lift - sag * t);
        const dx = (0.62 - t * 0.46) * (130 + r() * 108);
        const rise = 55 + r() * 90 - t * 93;
        const fall = 60 + r() * 77;
        stroke(x, y, dx, rise, fall, 3.2);
        for (const u of [0.4, 0.72]) {
          stroke(x + u * dx, y + u * (rise - fall * u), 14 + r() * 36, 20 * r(), 24 + r() * 48, 2.1);
        }
      }
    }
  });
  const tile = new THREE.DataTexture(data, 512, 512);
  tile.colorSpace = THREE.SRGBColorSpace;
  tile.generateMipmaps = true;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.needsUpdate = true;
  winterTwigs = tile;
  return tile;
}

const BARK_SIZE = 512;
let bark: THREE.DataTexture | undefined;
/** Bark that repeats both ways: in red a conifer's, grey with dark furrows up it; in green a birch's, white with dark scars across it. */
export function barkTexture(): THREE.DataTexture {
  if (bark) return bark;
  const r = rng(227);
  const BARK_W = 128, BARK_H = 256;
  const scars = Array.from({ length: 46 }, () => ({ x: r() * BARK_W, y: r() * BARK_H, len: 5 + r() * 22, wide: 1 + r() * 2.2, patch: r() < 0.12 }));
  const smooth = drawnTile(BARK_SIZE, BARK_SIZE, grey(0.9), (ctx) => {
    ctx.scale(BARK_SIZE / BARK_W, BARK_SIZE / BARK_H);
    for (const s of scars) {
      ctx.strokeStyle = ctx.fillStyle = grey(s.patch ? 0.2 : 0.12 + 0.3 * (s.wide / 3.2));
      ctx.lineWidth = s.wide;
      ctx.beginPath();
      if (s.patch) {
        // Where a bough has been: a dark wedge with whiskers out to the sides.
        ctx.moveTo(s.x - 9, s.y);
        ctx.lineTo(s.x, s.y + 12);
        ctx.lineTo(s.x + 9, s.y);
        ctx.fill();
      } else {
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + s.len, s.y);
        ctx.stroke();
      }
    }
  });
  // The birch pattern stays in green. A neutral red keeps the wood tinted even if the image fails to load.
  for (let i = 0; i < smooth.length; i += 4) smooth[i] = 146;
  const tile = new THREE.DataTexture(smooth, BARK_SIZE, BARK_SIZE, THREE.RGBAFormat);
  // Pine Bark by Dimitrios Savva (CC0), https://polyhaven.com/a/pine_bark. Share the existing lookup and mipmaps.
  const image = new Image();
  image.onload = () => {
    const pixels = drawn(BARK_SIZE, BARK_SIZE, 0, (ctx) => ctx.drawImage(image, 0, 0));
    for (let i = 0; i < smooth.length; i += 4) smooth[i] = THREE.MathUtils.clamp((pixels[i]! - 83) * 2.3 + 146, 0, 255);
    tile.needsUpdate = true;
  };
  image.src = new URL('../assets/pine-bark.webp', import.meta.url).href;
  // TextureCan Wood 0027 (CC0), https://www.texturecan.com/details/221/
  // Keep the procedural marks as a fallback and a few larger scars for distant mips.
  const birch = new Image();
  birch.onload = () => {
    const pixels = drawn(BARK_SIZE, BARK_SIZE, 0, (ctx) => ctx.drawImage(birch, 0, 0, BARK_SIZE, BARK_SIZE));
    for (let i = 1; i < smooth.length; i += 4) {
      const light = THREE.MathUtils.clamp((pixels[i]! - 118) * 3.4 + 135, 14, 255);
      smooth[i] = light * (0.52 + smooth[i]! / 480);
    }
    tile.needsUpdate = true;
  };
  birch.src = new URL('../assets/birch-bark.webp', import.meta.url).href;
  bark = tile;
  bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  bark.generateMipmaps = true;
  bark.minFilter = THREE.LinearMipmapLinearFilter;
  bark.magFilter = THREE.LinearFilter;
  bark.needsUpdate = true;
  return bark;
}

/** What the first number of a vertex's `card` attribute says it is part of (the second: whether it takes the tree's colour): wood in a conifer's rough bark, a card of the foliage picture, wood in a birch's bark. */
export const WOOD = 0;
export const CARD = 1;
export const BIRCH_WOOD = 2;
/** Neither: its own colour as it is, such as the snow on a bough. */
export const PLAIN = 3;
/** A far tree's crown, a plain cone or lump: mottled, and cut into teeth along its lower edge, as boughs hang. */
export const FAR = 4;

/**
 * Makes `material` draw a tree of cards and wood (trees.ts) and returns what to multiply its colour by: the cards are
 * cut out along their drawing, less strictly far off where the drawing blurs, and lit by the normals they were given
 * whichever side is seen, so a crown is lit as one rounded thing; the wood takes its bark.
 */
export function carded(material: THREE.NodeMaterial, edge = false, bare = false, winterBark = false, roughBark = false): THREE.Node<'vec3'> {
  const kind = attribute('card', 'vec2').x;
  // One wrap per trunk keeps dark birch scars visible from the road. V follows local height even on tapered trunks.
  const wood = detailTexture(barkTexture(), vec2(uv().x, positionGeometry.y.mul(roughBark ? 1.45 : 0.6)));
  material.side = THREE.DoubleSide;
  material.normalNode = normalViewGeometry;
  const barkShade = winterBark ? wood.r.sub(0.55).mul(1.8).add(0.72).max(0.14)
    .mul(mx_noise_float(positionGeometry.mul(vec3(5, 2.5, 5))).mul(0.4).add(1)) : roughBark ? wood.r.sub(0.48).mul(2.15).add(0.87).max(0.18) : wood.r.mul(1.2);
  const bark = vec3(mix(barkShade, wood.g.mul(1.26), step(1.5, kind)));
  // Only the edge forest has solid, mottled crowns. Keep its noise out of the
  // detailed foliage shader and the alpha texture out of the edge forest.
  if (edge) {
    const isFar = kind.greaterThan(3.5);
    const teeth = uv().x.mul(11).fract().sub(0.5).abs().mul(0.56);
    material.maskNode = isFar.not().or(uv().y.greaterThan(teeth));
    material.maskShadowNode = material.maskNode;
    const mottled = vec3(mx_noise_float(positionGeometry.mul(vec3(5, 2.5, 5))).mul(0.4).add(1));
    return select(isFar, mottled, select(kind.greaterThan(2.5), vec3(1), bark));
  }
  const isCard = kind.greaterThan(0.5).and(kind.lessThan(1.5));
  material.setupLightingModel = () => crownLighting(isCard);
  const leaf = detailTexture(bare ? twigTexture() : foliageTexture(), uv());
  // Far off a bough is a few pixels wide and its drawing blurs to half clear, so a lower cut keeps the crowns whole. No noise in it
  // (hashed alpha testing): the anti-aliasing can't smooth it in motion, and the treetops sparkled against the sky.
  const depth = positionView.z.negate();
  const cutAt = (cut: THREE.Node<'float'>) => isCard.not().or(leaf.a.greaterThan(cut));
  material.maskNode = cutAt(bare ? mix(0.34, 0.16, smoothstep(12, 70, depth)) : mix(0.45, 0.33, smoothstep(25, 70, depth)));
  // The sun's orthographic camera sits far above even the nearest branches. Use metres per
  // shadow texel to keep gaps in the first two cascades and fill in blurred needles farther out.
  const texel = cameraProjectionMatrixInverse.mul(vec4(2 / SHADOW_SIZE, 0, 0, 0)).x;
  material.maskShadowNode = cutAt(mix(0.55, 0.22, smoothstep(0.035, 0.24, texel)));
  if (bare) {
    // Vary rime in stands. Only the terminal sprays catch it, leaving the wood dark.
    const frost = varying(smoothstep(-0.7, 0.86, positionWorld.x.mul(0.12).sin().add(positionWorld.z.mul(0.17).cos())));
    return select(isCard, leaf.rgb.mul(mix(vec3(0.24, 0.18, 0.16), vec3(1.02, 1.09, 1.19), frost)), bark);
  }
  return select(isCard, leaf.rgb.mul(1.9), select(kind.greaterThan(2.5), vec3(1), bark));
}

/** The tree material for trees in their own colours: lit smoothly, cards and bark as `carded`. */
export function cardMaterial(edge = false, bare = false, winterBark = false, roughBark = false): THREE.MeshLambertNodeMaterial {
  const material = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
  material.colorNode = carded(material, edge, bare, winterBark, roughBark);
  return material;
}

// Three columns share geometry across two sets of five variants. Store
// the offset in the same slot that the verge uses for its grass types.
export const HERB_ROWS = 10;
export function herbOffsets(ids: number[], rows: number[]) {
  const values = new Float32Array(ids.length * 2);
  ids.forEach((id, i) => { values[2 * i + 1] = rows[id]! / HERB_ROWS; });
  return new THREE.InstancedBufferAttribute(values, 2);
}

let herbs: THREE.DataTexture | undefined;

/** Five drawings each of bilberry, lingonberry, grass, heather and
 * two fern forms. Draw leaflets along the midrib so they bend together. */
function drawHerbs(ctx: CanvasRenderingContext2D, row: number) {
  const r = rng(527 + 541 * row);
  const dry = row >= HERB_ROWS / 2;
  ctx.strokeStyle = '#9b895a';
  for (let i = 0; i < 13; i++) {
    const x = 68 + 375 * r();
    const lean = (x - 256) * 0.24 + 35 * (r() - 0.5);
    const h = dry ? 195 + 138 * r() : 235 + 215 * r();
    ctx.beginPath();
    ctx.lineWidth = 6;
    ctx.moveTo(x, 6);
    ctx.quadraticCurveTo(x, h * 0.58, x + lean, h);
    ctx.stroke();
    for (let j = 0; j < 11; j++) {
      const t = 0.19 + j * 0.079, side = j % 2 ? 1 : -1;
      const span = dry ? 14 + r() * 11 : 15 + r() * 18;
      ctx.fillStyle = grey(0.51 + t * 0.19 + 0.3 * r());
      ctx.beginPath();
      ctx.ellipse(x + lean * t * t + side * span * 0.72, h * t + span * 0.44, span, 8 + r() * 9, side * (0.25 + 0.59 * r()), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.translate(512, 0);
  if (!dry) drawGrass(ctx, 0, row);
  else {
    for (let i = 0; i < 48; i++) {
      const x = 70 + r() * 372, h = 157 + r() * 242;
      const bend = (x - 256) * 0.24;
      ctx.beginPath();
      ctx.lineWidth = 8;
      ctx.moveTo(x, 4);
      ctx.lineTo(x + bend, h);
      ctx.stroke();
      for (let j = 0; j < 19; j++) {
        const t = 0.29 + j * 0.038;
        ctx.fillStyle = j > 14 && i % 3 === 0 ? '#f394cc' : grey(0.52 + r() * 0.43);
        ctx.beginPath();
        ctx.ellipse(x + bend * t + (j % 2 ? 6 : -6), t * h, 5, 14, j % 2 ? -0.5 : 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.translate(768, 8);
  ctx.beginPath();
  ctx.strokeStyle = '#c0cb8e';
  ctx.lineWidth = 10;
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 480);
  ctx.stroke();
  const pairs = dry ? 14 : 19;
  for (let i = 0; i < pairs; i++) for (const side of [-1, 1]) {
    const t = i / pairs, y = 56 + t * 415 + side * 4;
    const x = side * (214 - 184 * t * t) * (0.86 + r() * 0.14);
    ctx.fillStyle = grey(0.64 + 0.28 * r());
    ctx.beginPath();
    ctx.moveTo(0, y - 9);
    ctx.quadraticCurveTo(x * 0.55, y, x, y + (dry ? 51 : 34));
    ctx.quadraticCurveTo(x * 0.42, y + 14 + 19 * (1 - t), 0, y + 10);
    ctx.fill();
  }
}

function herbTexture() {
  if (herbs) return herbs;
  const cell = 192;
  const data = drawn(cell * 3, cell * HERB_ROWS, 172, ctx => {
    ctx.scale(cell / 512, cell / 512);
    for (let row = 0; row < HERB_ROWS; row++) {
      ctx.save();
      ctx.translate(0, row * 512);
      ctx.beginPath();
      ctx.rect(0, 7, 1536, 498);
      ctx.clip();
      drawHerbs(ctx, row);
      ctx.restore();
    }
  });
  herbs = new THREE.DataTexture(data, cell * 3, cell * HERB_ROWS);
  herbs.colorSpace = THREE.SRGBColorSpace;
  herbs.generateMipmaps = true;
  herbs.minFilter = THREE.LinearMipmapLinearFilter;
  herbs.magFilter = THREE.LinearFilter;
  herbs.anisotropy = 4;
  herbs.needsUpdate = true;
  return herbs;
}
