import type * as THREE from 'three/webgpu';
import { renderGroup, texture, uniform } from 'three/tsl';
import { upscale } from '../quality';
import { followSceneScale } from '../resolution';

const bias = uniform(0).setGroup(renderGroup);
followSceneScale((scale) => (bias.value = Math.log2(scale)));

/** `texture`, as sharp as the finished picture can show when the scene is drawn smaller than it: the GPU picks the mipmap for the scene's size. */
export const detailTexture = (tex: THREE.Texture, uv: THREE.Node<'vec2'>) => (upscale ? texture(tex, uv).bias(bias) : texture(tex, uv));
