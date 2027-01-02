import * as THREE from 'three/webgpu';
import { float, ivec2, positionView, positionWorld, smoothstep, texture, textureLoad, vec2 } from 'three/tsl';

// Store only occupied 12 m squares along the road. One texel on all four
// sides repeats the neighbouring samples for linear filtering across seams.
const TILE = 12;
const key = (i: number, j: number) => i * 65536 + j;
type Disc = { x: number; z: number; radius: number; strength: number };

/** Static, near-ground occlusion. Overlapping roots take the strongest
 * occluder, so a cluster cannot turn the soil black. */
export class ContactShade {
  private tiles = new Map<number, { i: number; j: number; discs: Disc[] }>();

  add(x: number, z: number, radius: number, strength: number) {
    const disc = { x, z, radius, strength };
    const reach = radius + 0.5;
    for (let j = Math.floor((z - reach) / TILE); j <= Math.floor((z + reach) / TILE); j++) {
      for (let i = Math.floor((x - reach) / TILE); i <= Math.floor((x + reach) / TILE); i++) {
        const k = key(i, j);
        let tile = this.tiles.get(k);
        if (!tile) this.tiles.set(k, tile = { i, j, discs: [] });
        tile.discs.push(disc);
      }
    }
  }

  bake() {
    if (!this.tiles.size) return;
    // Page zero stays clear. Fit long stages into at most 4096² bytes.
    const cols = Math.ceil(Math.sqrt(this.tiles.size + 1));
    const pixels = Math.min(96, Math.floor(4096 / cols) - 2);
    if (pixels < TILE) return;
    const stride = pixels + 2, width = stride * cols, density = pixels / TILE;
    const mask = new Uint8Array(width * width);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const { i, j } of this.tiles.values()) {
      x0 = Math.min(x0, i - 1);
      z0 = Math.min(z0, j - 1);
      x1 = Math.max(x1, i + 1);
      z1 = Math.max(z1, j + 1);
    }
    const nx = x1 - x0 + 1, nz = z1 - z0 + 1;
    const pages = new Uint8Array(2 * nx * nz);
    let index = 0;
    for (const { i, j, discs } of this.tiles.values()) {
      index++;
      const u = index % cols, v = Math.floor(index / cols);
      const page = 2 * ((j - z0) * nx + i - x0);
      pages[page] = u;
      pages[page + 1] = v;
      const start = stride * (v * width + u);
      for (const d of discs) {
        const cx = (d.x - i * TILE) * density + 0.5, cz = (d.z - j * TILE) * density + 0.5;
        const r = Math.max(1.45, d.radius * density);
        const left = Math.max(0, Math.ceil(cx - r)), right = Math.min(stride - 1, cx + r);
        for (let z = Math.max(0, Math.ceil(cz - r)); z <= Math.min(stride - 1, cz + r); z++) {
          const row = start + z * width;
          const h = 1 - ((z - cz) / r) ** 2;
          for (let x = left; x <= right; x++) {
            const falloff = h - ((x - cx) / r) ** 2;
            if (falloff > 0) mask[row + x] = Math.max(mask[row + x]!, Math.round(255 * d.strength * falloff ** 2));
          }
        }
      }
    }
    this.tiles.clear();
    const lookup = new THREE.DataTexture(pages, nx, nz, THREE.RGFormat);
    const atlas = new THREE.DataTexture(mask, width, width, THREE.RedFormat);
    atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
    lookup.needsUpdate = atlas.needsUpdate = true;

    // Low plants reuse their existing instance colours. Sample at the
    // root once rather than looking up the map on every grass fragment.
    function at(x: number, z: number) {
      const i = Math.floor(x / TILE), j = Math.floor(z / TILE);
      if (i < x0 || j < z0 || i > x1 || j > z1) return 0;
      const p = 2 * ((j - z0) * nx + i - x0);
      const u = pages[p]! * stride + 1 + Math.floor((x - i * TILE) * density);
      const v = pages[p + 1]! * stride + 1 + Math.floor((z - j * TILE) * density);
      return mask[v * width + u]! / 255;
    }

    const grid = positionWorld.xz.div(TILE);
    const cell = grid.floor().sub(vec2(x0, z0)).clamp(vec2(0), vec2(nx - 1, nz - 1));
    const page = textureLoad(lookup, ivec2(cell)).rg.mul(255).round();
    const uv = page.mul(stride).add(grid.fract().mul(pixels)).add(1).div(width);
    const shade = texture(atlas, uv).level(float(0)).r.mul(smoothstep(23, 45, positionView.length()).oneMinus());
    return { shade, at, atlas, lookup };
  }
}
