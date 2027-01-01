import * as THREE from 'three/webgpu';
import { mix, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { lite } from '../quality';
import { detailTexture } from './detailTexture';
import { groundNoise } from './groundNoise';

/**
 * The gravel road's and the asphalt's fine grain come from photographs: Poly Haven's `ground_grey`, `rock_ground_02` and
 * `asphalt_track` (CC0), a colour and a height each, 1024 texels a side. Not in the lite mode, which keeps the drawn
 * stones and so fetches none of the files.
 */
export const photoSurfaces = !lite;

/** The files' addresses. */
const FILES = import.meta.glob<string>('../assets/surfaces/*.jpg', { eager: true, import: 'default' });

/** `tex`: the colour with the height in its alpha, so that the shader reads both at once. `mean`: the colour's mean. `shown`: 1 once the files have loaded. */
interface Surface { tex: THREE.DataTexture; mean: THREE.UniformNode<'vec3', THREE.Vector3>; shown: THREE.UniformNode<'float', number> }

const surfaces = new Map<string, Surface>();

/** The file's pixels, bottom row first, as a texture made straight from the file has them. */
async function pixels(file: string): Promise<ImageData> {
  const image = await new THREE.ImageLoader().loadAsync(FILES[`../assets/surfaces/${file}_1k.jpg`]!);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width, image.height];
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(1, -1);
  ctx.drawImage(image, 0, -image.height);
  return ctx.getImageData(0, 0, image.width, image.height);
}

async function fill({ tex, mean, shown }: Surface, name: string) {
  const [colour, height] = await Promise.all([pixels(`${name}_diff`), pixels(`${name}_disp`)]);
  const { data } = colour;
  const linear = Float32Array.from({ length: 256 }, (_, v) => THREE.MathUtils.clamp(new THREE.Color().setRGB(v / 255, 0, 0, THREE.SRGBColorSpace).r, 0, 1));
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) sum[c]! += linear[data[i + c]!]!;
    data[i + 3] = height.data[i]!;
  }
  mean.value.fromArray(sum).multiplyScalar(4 / data.length);
  tex.image = { data: new Uint8Array(data.buffer), width: colour.width, height: colour.height };
  tex.needsUpdate = true;
  shown.value = 1;
}

function surface(name: string): Surface {
  let made = surfaces.get(name);
  if (!made) {
    const tex = new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.RepeatWrapping, THREE.RepeatWrapping, THREE.LinearFilter, THREE.LinearMipmapLinearFilter, 8, THREE.SRGBColorSpace);
    tex.generateMipmaps = true;
    surfaces.set(name, (made = { tex, mean: uniform(new THREE.Vector3(1, 1, 1)), shown: uniform(0) }));
    void fill(made, name);
  }
  return made;
}

/** Which of a photographed surface's two layings shows at `p`, 0 to 1. */
export const takingTurns = (p: THREE.Node<'vec2'>) => smoothstep(-0.12, 0.12, groundNoise(p.mul(0.23).add(17.3)));

/**
 * The photographed surface `name` at `p` (world x, z), repeating every `size` m: `tone` to multiply a ground's own
 * colour by (the picture's colour over its mean, raised to `contrast`, so the ground keeps its colour and gets the
 * picture's grain), and
 * `height`, its relief from 0 to 1. Two layings of the picture, one turned a quarter and larger, take turns in patches
 * some metres across, so that neither's repeat shows down a straight road; `turn` is takingTurns at `p`, worked out once
 * for all the surfaces of a ground.
 */
export function photographed(name: string, p: THREE.Node<'vec2'>, size: number, contrast: number, turn: THREE.Node<'float'>): { tone: THREE.Node<'vec3'>; height: THREE.Node<'float'> } {
  const { tex, mean, shown } = surface(name);
  const a = p.div(size);
  const b = vec2(p.y, p.x.negate()).div(size * 1.31).add(0.37);
  const read = mix(detailTexture(tex, a), detailTexture(tex, b), turn).toVar();
  // The ground's own colour alone until the picture has loaded, not black.
  return { tone: mix(vec3(1, 1, 1), read.rgb.div(mean.max(0.02)).pow(contrast), shown), height: read.a };
}

/** One fetch per layer. Poly Haven CC0, forest_leaves_02 by Rob Tuytel,
 * forest_ground_06 by Charlotte Baglioni and lichen_rock by Rico Cilliers.
 * Keep the surveyed ground tint and use the relative brightness of each
 * scan. The three different repeats meet at height-dependent boundaries. */
export function forestGrain(p: THREE.Node<'vec2'>, soil: THREE.Node<'float'>) {
  function layer(name: string, coords: THREE.Node<'vec2'>) {
    const { tex, mean, shown } = surface(name);
    const read = detailTexture(tex, coords).toVar();
    const grain = read.rgb.div(mean.max(0.02)).min(3);
    return { tone: mix(vec3(1), grain, shown), height: mix(0.5, read.a, shown) };
  }
  const moss = layer('forest_leaves_02', p.div(2.85));
  const earth = layer('forest_ground_06', vec2(p.y, p.x.negate()).div(1.98));
  const rock = layer('lichen_rock', p.div(1.56));
  const bare = smoothstep(0.38, 0.89, soil.add(earth.height.sub(moss.height).mul(0.68)));
  const crust = smoothstep(0.58, 1.12, soil.add(rock.height.sub(0.56).mul(1.45))).mul(0.48);
  const height = mix(mix(moss.height, earth.height, bare), rock.height, crust);
  const tone = mix(mix(moss.tone, earth.tone, bare), rock.tone, crust);
  return { tone, height };
}
