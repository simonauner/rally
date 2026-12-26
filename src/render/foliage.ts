import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrixInverse, mix, mx_noise_float, normalViewGeometry, positionGeometry, positionView, select, smoothstep, step, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { SHADOW_SIZE } from '../quality';
import { rng } from '../physics/rng';

/**
 * The foliage: flat cards that carry a drawn bough or spray of leaves, cut out along the drawing. One picture holds every drawing, in cells side by side.
 */
const CELL_W = 512;
const CELL_H = 1024;
/** The cells: a bough from above, leaves and grass sharing a cell, and a spruce in profile. */
export const BOUGH = 0;
export const SPRAY = 1;
export const SPRUCE_PROFILE = 2;
const CELLS = 3;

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

/** Where (u, v) of the tussock of grass lies in the whole picture: it has the upper half of the spray's cell, its foot at v = 0. */
export const grassUv = (u: number, v: number): [number, number] => cellUv(SPRAY, u, 0.515 + v * 0.47);

/** A tussock of grass from the side, in the upper half of the cell at `x0`: blades from a foot in the middle, fanning out and bending over, darker at the foot and behind, lighter at the tips. */
function drawGrass(ctx: CanvasRenderingContext2D, x0: number) {
  const r = rng(229);
  const [cx, foot, top] = [x0 + CELL_W / 2, CELL_H * 0.515, CELL_H * 0.985];
  const blades = Array.from({ length: 150 }, () => ({ x: (r() - 0.5) * CELL_W * 0.5, lean: (r() - 0.5) * 1.5, tall: 0.35 + r() * 0.65, light: 0.4 + r() * 0.6, wide: 5 + r() * 5 }));
  blades.sort((a, b) => a.light - b.light);
  for (const b of blades) {
    const h = (top - foot) * b.tall;
    // Bending further over the higher it gets, away from the middle.
    const sway = (b.lean + b.x / CELL_W) * h * 0.55;
    const [bx, tx, ty] = [cx + b.x, cx + b.x + sway, foot + h];
    for (const [from, to, tone] of [[0, 0.55, 0.55], [0.5, 1, 1]] as const) {
      const at = (k: number): [number, number] => [bx + sway * k * k, foot + (ty - foot) * k];
      ctx.strokeStyle = grey(b.light * tone);
      ctx.lineWidth = b.wide * (1 - from * 0.6);
      ctx.beginPath();
      ctx.moveTo(...at(from));
      ctx.quadraticCurveTo(...at((from + to) / 2), to === 1 ? tx : at(to)[0], to === 1 ? ty : at(to)[1]);
      ctx.stroke();
    }
  }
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
    drawGrass(ctx, CELL_W * SPRAY);
    drawSpruceProfile(ctx, CELL_W * SPRUCE_PROFILE);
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

const BARK_SIZE = 512;
let bark: THREE.DataTexture | undefined;
/** Bark that repeats both ways: in red a conifer's, grey with dark furrows up it; in green a birch's, white with dark scars across it. */
function barkTexture(): THREE.DataTexture {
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
export function carded(material: THREE.NodeMaterial, edge = false): THREE.Node<'vec3'> {
  const kind = attribute('card', 'vec2').x;
  // One wrap around a conifer, two around a birch. V follows local height even on tapered trunks.
  const wood = texture(barkTexture(), vec2(uv().x.mul(step(1.5, kind).add(1)), positionGeometry.y.mul(0.6)));
  material.side = THREE.DoubleSide;
  material.normalNode = normalViewGeometry;
  const bark = vec3(mix(wood.r.mul(1.2), wood.g.mul(0.85), step(1.5, kind)));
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
  const leaf = texture(foliageTexture(), uv());
  // Far off a bough is a few pixels wide and its drawing blurs to half clear, so a lower cut keeps the crowns whole. No noise in it
  // (hashed alpha testing): the anti-aliasing can't smooth it in motion, and the treetops sparkled against the sky.
  const depth = positionView.z.negate();
  const cutAt = (cut: THREE.Node<'float'>) => isCard.not().or(leaf.a.greaterThan(cut));
  material.maskNode = cutAt(mix(0.45, 0.33, smoothstep(25, 70, depth)));
  // The sun's orthographic camera sits far above even the nearest branches. Use metres per
  // shadow texel to keep gaps in the first two cascades and fill in blurred needles farther out.
  const texel = cameraProjectionMatrixInverse.mul(vec4(2 / SHADOW_SIZE, 0, 0, 0)).x;
  material.maskShadowNode = cutAt(mix(0.55, 0.22, smoothstep(0.035, 0.24, texel)));
  return select(isCard, leaf.rgb.mul(1.9), select(kind.greaterThan(2.5), vec3(1), bark));
}

/** The tree material for trees in their own colours: lit smoothly, cards and bark as `carded`. */
export function cardMaterial(edge = false): THREE.MeshLambertNodeMaterial {
  const material = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
  material.colorNode = carded(material, edge);
  return material;
}
