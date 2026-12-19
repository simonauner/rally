import * as THREE from 'three/webgpu';
import { float, mix, mx_noise_float, smoothstep, texture, vec2 } from 'three/tsl';
import { lite } from '../quality';

/**
 * A trial (`?ytor`, dev server only, off again with `?ytor=0`): the gravel road's and the asphalt's fine grain from photographs instead of from
 * drawn stones, to compare. The pictures are Poly Haven's `ground_grey`, `rock_ground_02` and `asphalt_track` (CC0), a
 * colour and a height each, 1024 texels a side.
 */
// The menus' links drop the query, so a tab that had `?ytor` keeps the photographs until it is closed or gets `?ytor=0`.
const asked = import.meta.env.DEV ? new URLSearchParams(location.search).get('ytor') : null;
if (asked === '0') sessionStorage.removeItem('ytor');
else if (asked !== null) sessionStorage.setItem('ytor', '1');
export const photoSurfaces = import.meta.env.DEV && !lite && !!sessionStorage.getItem('ytor');

// Only the dev server asks for the files, so a build carries none of them.
const FILES = import.meta.env.DEV ? import.meta.glob<string>('../assets/surfaces/*.jpg', { import: 'default' }) : {};

/** A repeating picture of `name`, empty until its file has loaded. */
function picture(name: string, colour: boolean): THREE.Texture {
  const tex = new THREE.Texture();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (colour) tex.colorSpace = THREE.SRGBColorSpace;
  void FILES[`../assets/surfaces/${name}_1k.jpg`]!().then((url) =>
    new THREE.ImageLoader().load(url, (image) => {
      tex.image = image;
      tex.needsUpdate = true;
    }),
  );
  return tex;
}

const sets = new Map<string, { colour: THREE.Texture; height: THREE.Texture }>();

/**
 * The photographed surface `name` at `p` (world x, z), repeating every `size` m: `tone` to multiply a ground's own
 * colour by (the picture's colour over its mean, raised to `contrast`, so the ground keeps its colour and gets the
 * picture's grain), and
 * `height`, its relief from 0 to 1. Two layings of the picture, one turned a quarter and larger, take turns in patches
 * some metres across, so that neither's repeat shows down a straight road.
 */
export function photographed(name: string, p: THREE.Node<'vec2'>, size: number, contrast: number): { tone: THREE.Node<'vec3'>; height: THREE.Node<'float'> } {
  if (!sets.has(name)) sets.set(name, { colour: picture(`${name}_diff`, true), height: picture(`${name}_disp`, false) });
  const set = sets.get(name)!;
  const a = p.div(size);
  const b = vec2(p.y, p.x.negate()).div(size * 1.31).add(0.37);
  const turn = smoothstep(-0.12, 0.12, mx_noise_float(p.mul(0.23).add(17.3)));
  const colour = mix(texture(set.colour, a).rgb, texture(set.colour, b).rgb, turn);
  // The smallest mipmap is the picture's mean. Not zero while the file loads.
  const mean = texture(set.colour, a).level(float(20)).rgb.max(0.02);
  return { tone: colour.div(mean).pow(contrast), height: mix(texture(set.height, a).r, texture(set.height, b).r, turn) };
}
