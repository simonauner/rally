import * as THREE from 'three/webgpu';
import { float, mix, mx_noise_float, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { lite } from '../quality';
import { detailTexture } from './detailTexture';

/**
 * The gravel road's and the asphalt's fine grain come from photographs: Poly Haven's `ground_grey`, `rock_ground_02` and
 * `asphalt_track` (CC0), a colour and a height each, 1024 texels a side. Not in the lite mode, which keeps the drawn
 * stones and so fetches none of the files.
 */
export const photoSurfaces = !lite;

/** The files' addresses. */
const FILES = import.meta.glob<string>('../assets/surfaces/*.jpg', { eager: true, import: 'default' });

/** A repeating picture of `name`, empty until its file has loaded; `loaded` is then called. */
function picture(name: string, colour: boolean, loaded?: () => void): THREE.Texture {
  const tex = new THREE.Texture();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (colour) tex.colorSpace = THREE.SRGBColorSpace;
  new THREE.ImageLoader().load(FILES[`../assets/surfaces/${name}_1k.jpg`]!, (image) => {
    tex.image = image;
    tex.needsUpdate = true;
    loaded?.();
  });
  return tex;
}

const sets = new Map<string, { colour: THREE.Texture; height: THREE.Texture; shown: THREE.UniformNode<'float', number> }>();

/**
 * The photographed surface `name` at `p` (world x, z), repeating every `size` m: `tone` to multiply a ground's own
 * colour by (the picture's colour over its mean, raised to `contrast`, so the ground keeps its colour and gets the
 * picture's grain), and
 * `height`, its relief from 0 to 1. Two layings of the picture, one turned a quarter and larger, take turns in patches
 * some metres across, so that neither's repeat shows down a straight road.
 */
export function photographed(name: string, p: THREE.Node<'vec2'>, size: number, contrast: number): { tone: THREE.Node<'vec3'>; height: THREE.Node<'float'> } {
  if (!sets.has(name)) {
    const shown = uniform(0);
    sets.set(name, { colour: picture(`${name}_diff`, true, () => (shown.value = 1)), height: picture(`${name}_disp`, false), shown });
  }
  const set = sets.get(name)!;
  const a = p.div(size);
  const b = vec2(p.y, p.x.negate()).div(size * 1.31).add(0.37);
  const turn = smoothstep(-0.12, 0.12, mx_noise_float(p.mul(0.23).add(17.3)));
  const colour = mix(detailTexture(set.colour, a).rgb, detailTexture(set.colour, b).rgb, turn);
  // The smallest mipmap is the picture's mean.
  const mean = texture(set.colour, a).level(float(20)).rgb.max(0.02);
  // The ground's own colour alone until the picture has loaded, not black.
  return { tone: mix(vec3(1, 1, 1), colour.div(mean).pow(contrast), set.shown), height: mix(detailTexture(set.height, a).r, detailTexture(set.height, b).r, turn) };
}
