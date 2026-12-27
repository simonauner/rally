import * as THREE from 'three/webgpu';
import { context, exp, float, Fn, ivec2, mix, OnAfterRenderPipeline, OnBeforeRenderPipeline, outputStruct, property, texture, textureSize, uv, vec2, vec4 } from 'three/tsl';
import TAAUNode from 'three/addons/tsl/display/TAAUNode.js';
// @ts-expect-error: three ships no types for these
import { clipAABB, flickerReduction, sampleCurrentDepth, samplePreviousDepth } from 'three/addons/tsl/utils/TAAUtils.js';

/**
 * How much a frame's sample weighs where it falls on the middle of a pixel, standing still and moving. Off the middle it
 * weighs less, so what earlier frames put there stays. Less still leaves less shimmer; more in motion keeps up with it.
 */
const WEIGHT_STILL = 0.2;
const WEIGHT_MOVING = 0.4;
/** How far from its neighbours' mean the gathered colour may lie, in their standard deviations, standing still and moving. */
const SPREAD_STILL = 1.5;
const SPREAD_MOVING = 1;

type Node4 = THREE.Node<'vec4'>;
type Node2 = THREE.Node<'vec2'>;

/** `tex` between its pixels with a Catmull-Rom curve, in five reads: read straight, the gathered picture blurs a little more each frame it moves. */
function sharpRead(tex: THREE.TextureNode, at: Node2): Node4 {
  const size = vec2(textureSize(tex) as unknown as Node2);
  const p = at.mul(size).toVar();
  const middle = p.sub(0.5).floor().add(0.5).toVar();
  const f = p.sub(middle).toVar();
  const w0 = f.mul(f.mul(f.mul(-0.5).add(1)).sub(0.5));
  const w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1);
  const w2 = f.mul(f.mul(f.mul(-1.5).add(2)).add(0.5));
  const w3 = f.mul(f).mul(f.mul(0.5).sub(0.5));
  const w12 = w1.add(w2).toVar();
  const a = middle.sub(1).div(size).toVar();
  const b = middle.add(w2.div(w12)).div(size).toVar();
  const c = middle.add(2).div(size).toVar();
  const low = w0.toVar();
  const high = w3.toVar();
  const reads: [Node2, THREE.Node<'float'>][] = [
    [vec2(b.x, a.y), w12.x.mul(low.y)],
    [vec2(a.x, b.y), low.x.mul(w12.y)],
    [b, w12.x.mul(w12.y)],
    [vec2(c.x, b.y), high.x.mul(w12.y)],
    [vec2(b.x, c.y), w12.x.mul(high.y)],
  ];
  let sum: Node4 = vec4(0);
  let weights: THREE.Node<'float'> = float(0);
  for (const [where, weight] of reads) {
    sum = sum.add(tex.sample(where).mul(weight));
    weights = weights.add(weight);
  }
  // The curve dips under nothing beside a bright edge.
  return sum.div(weights).max(0);
}

/** What three keeps private in the node and its types leave out. */
interface Inner {
  _historyRenderTarget: THREE.RenderTarget;
  _previousDepthRenderTarget: THREE.RenderTarget;
  _previousDepthNode: THREE.TextureNode;
  _previousCameraProjectionMatrixInverse: THREE.Node<'mat4'>;
  _previousCameraWorldMatrix: THREE.Node<'mat4'>;
  _cameraWorldMatrixInverse: THREE.Node<'mat4'>;
  _cameraNearFar: Node2;
  _jitterOffset: Node2;
  _resolveMaterial: THREE.NodeMaterial;
  _seedMaterial: THREE.NodeMaterial;
  _textureNode: THREE.TextureNode;
}

/**
 * three's upscaling over time with its weighing replaced (Karis 2014). three's spreads each sample over the scene's
 * pixels, twice as wide as the picture's at half the size, and weighs every frame alike: the picture came out little
 * sharper than one stretched, and in motion softer (docs/rendering/03-upscaling.md).
 */
class GatheredNode extends TAAUNode {
  setup(builder: THREE.NodeBuilder) {
    const own = this as unknown as Inner;
    const { beautyNode, depthNode, velocityNode, camera } = this;
    for (const node of [depthNode, velocityNode, beautyNode]) (node as unknown as { build(b: THREE.NodeBuilder): void }).build(builder);
    // As three's: the scene is shifted by a part of a pixel each frame.
    const { renderPipeline, context: { renderPipelineState: state } } = builder as unknown as { renderPipeline: unknown; context: { renderPipelineState: { viewOffsetOwner?: unknown } } };
    if (renderPipeline && !state.viewOffsetOwner) {
      state.viewOffsetOwner = this;
      OnBeforeRenderPipeline(() => {
        const { width, height } = (beautyNode as unknown as { renderTarget: THREE.RenderTarget }).renderTarget;
        this.setViewOffset(width, height);
      });
      OnAfterRenderPipeline(() => this.clearViewOffset());
    }
    const before = own._previousDepthRenderTarget.depthTexture!;
    before.format = depthNode.value.format as THREE.DepthTexture['format'];
    before.type = depthNode.value.type;

    const history = texture(own._historyRenderTarget.textures[0]!);
    const colour = property('vec4');
    // three's history has a second picture, unused here.
    const spare = property('vec4');
    const written = outputStruct(colour, spare);
    const resolve = Fn(() => {
      const at = uv();
      const small = vec2(textureSize(beautyNode) as unknown as Node2).toVar();
      const ratio = vec2(textureSize(history) as unknown as Node2).x.div(small.x).toVar();
      const p = at.mul(small).toVar();
      // The scene's pixel (m, n) was drawn at m + 0.5 + the frame's shift.
      const nearest = p.sub(own._jitterOffset.add(0.5)).round().toVar();
      const near = sampleCurrentDepth(depthNode, nearest, own._cameraNearFar) as unknown as { get(name: string): THREE.Node };
      const closest = near.get('closestDepth') as THREE.Node<'float'>;
      const farthest = near.get('farthestDepth') as THREE.Node<'float'>;
      const moved = velocityNode.load(near.get('closestPositionTexel') as Node2).xy.mul(vec2(0.5, -0.5)).toVar();
      const from = at.sub(moved).toVar();
      const depthThen = samplePreviousDepth(own._previousDepthNode, from, own._previousCameraProjectionMatrixInverse, own._previousCameraWorldMatrix, own._cameraWorldMatrixInverse, own._cameraNearFar, camera) as unknown as THREE.Node<'float'>;
      const inside = from.greaterThanEqual(0).all().and(from.lessThanEqual(1).all());
      const edge = farthest.sub(closest).greaterThan(this.edgeDepthDiff);
      const uncovered = closest.sub(depthThen).greaterThan(this.depthThreshold);
      const known = inside.and(edge.or(uncovered.not()));

      // 1 where nothing moves, 0 from one of the scene's pixels a frame.
      const still = moved.mul(small).length().oneMinus().saturate().toVar();
      // A sample counts for the picture's pixels close to it, so detail finer than the scene's pixels builds up. In motion
      // it reaches a little further, or the pixels between samples lag behind and show as a pattern of dots.
      const narrow = ratio.mul(mix(1, ratio, still)).mul(-2.29).toVar();
      const wide = vec4(0).toVar();
      const wideWeight = float(0).toVar();
      const sharp = vec4(0).toVar();
      const sharpWeight = float(0).toVar();
      const mean = vec4(0).toVar();
      const square = vec4(0).toVar();
      for (const x of [-1, 0, 1])
        for (const y of [-1, 0, 1]) {
          const tap = nearest.add(vec2(x, y));
          const off = p.sub(tap.add(0.5).add(own._jitterOffset)).toVar();
          const c = beautyNode.load(ivec2(tap)).max(0).toVar() as unknown as Node4;
          const w = exp(off.dot(off).mul(-2.29)).toVar();
          wide.addAssign(c.mul(w));
          wideWeight.addAssign(w);
          const s = exp(off.dot(off).mul(narrow)).toVar();
          sharp.addAssign(c.mul(s));
          sharpWeight.addAssign(s);
          mean.addAssign(c.div(9));
          square.addAssign(c.mul(c).div(9));
        }
      const soft = wide.div(wideWeight.max(1e-5));
      const crisp = sharp.div(sharpWeight.max(1e-5));
      const spread = square.sub(mean.mul(mean)).max(0).sqrt().mul(mix(SPREAD_MOVING, SPREAD_STILL, still)).toVar();
      const [low, high] = [mean.sub(spread), mean.add(spread)];
      const gathered = clipAABB(mean, sharpRead(history, from), low, high) as unknown as Node4;
      const weight = sharpWeight.min(1).mul(mix(WEIGHT_MOVING, WEIGHT_STILL, still));
      colour.assign(known.select(flickerReduction(crisp, gathered, weight) as unknown as Node4, soft));
      spare.assign(vec4(0));
      return vec4(0);
    });
    const shared = context((builder as unknown as { getSharedContext(): object }).getSharedContext()) as unknown as THREE.NodeMaterial['contextNode'];
    own._resolveMaterial.contextNode = shared;
    own._resolveMaterial.colorNode = resolve();
    own._resolveMaterial.outputNode = written as unknown as Node4;
    own._seedMaterial.contextNode = shared;
    own._seedMaterial.colorNode = Fn(() => {
      colour.assign(beautyNode.sample(uv()));
      spare.assign(vec4(0));
      return vec4(0);
    })();
    own._seedMaterial.outputNode = written as unknown as Node4;
    return own._textureNode;
  }
}

/** `scene`, drawn small, gathered over the frames into a picture of the canvas's size. */
export const gatheredPicture = (scene: THREE.TextureNode, depth: THREE.TextureNode, motion: THREE.TextureNode, camera: THREE.Camera) => new GatheredNode(scene, depth, motion, camera);
