import * as THREE from 'three/webgpu';
import { Fn, ivec2, mix, textureLoad, vec4 } from 'three/tsl';
import { NOISE_REPEAT, noiseSlope } from './roadShape';

let picture: THREE.DataTexture | undefined;

/** The noise's slopes, (x, z) each -2 to 2: a texel for every whole number, with those of its four corners in its four channels. */
function slopes(): THREE.DataTexture {
  if (picture) return picture;
  const N = NOISE_REPEAT;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      for (let c = 0; c < 4; c++) {
        const [a, b] = noiseSlope(x + (c & 1), y + (c >> 1));
        data[(y * N + x) * 4 + c] = (a + 2) * 8 + b + 2;
      }
  picture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  picture.needsUpdate = true;
  return picture;
}

/**
 * three's mx_noise_float at a vec2, but with the hash behind it read from a picture instead of worked out: it is done anew for
 * each corner of each noise, some hundred steps a time, and the road has about thirty noises a pixel. The same pattern to
 * the last decimals, but it repeats every NOISE_REPEAT whole numbers, as roadNoise (roadShape.ts) does.
 */
export const groundNoise = Fn(([p]: [THREE.Node<'vec2'>]) => {
  const at = p.toVar();
  const cell = at.floor().toVar();
  const f = at.sub(cell).toVar();
  const texel = cell.sub(cell.div(NOISE_REPEAT).floor().mul(NOISE_REPEAT));
  const packed = textureLoad(slopes(), ivec2(texel)).mul(255).round().toVar();
  const x = packed.div(8).floor().toVar();
  const y = packed.sub(x.mul(8));
  const corners = x.sub(2).mul(vec4(f.x, f.x.sub(1), f.x, f.x.sub(1))).add(y.sub(2).mul(vec4(f.y, f.y, f.y.sub(1), f.y.sub(1)))).toVar();
  const fade = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toVar();
  const across = mix(corners.xz, corners.yw, fade.x).toVar();
  return mix(across.x, across.y, fade.y).mul(0.6616);
}) as unknown as (p: THREE.Node<'vec2'>) => THREE.Node<'float'>;
