import * as THREE from 'three/webgpu';
import { float, smoothstep, texture, uniform, vec2, vec4 } from 'three/tsl';
import { lite } from '../quality';

// Only explicit shadow casters and opaque ground should stop a beam.
// The depth pass would otherwise turn the verge's grass cards into solid walls.
export function blocksFogLight(object: THREE.Object3D, material: THREE.Material) {
  return object.castShadow || (object.receiveShadow && !(object instanceof THREE.InstancedMesh) && !material.transparent);
}

// A shared view for each end of the car. Set it back from the lenses so
// the two beams fit in one frustum even just beyond the bumper.
class LampDepth {
  readonly camera: THREE.PerspectiveCamera;
  readonly target: THREE.RenderTarget;
  readonly projection = uniform(new THREE.Matrix4());

  constructor(readonly front: boolean) {
    const width = (front ? 512 : 128) / (lite ? 2 : 1);
    this.camera = new THREE.PerspectiveCamera(front ? 64 : 94, 2, 0.65, front ? 90 : 9);
    this.target = new THREE.RenderTarget(width, width / 2, {
      depthTexture: new THREE.DepthTexture(width, width / 2),
    });
  }

  draw(renderer: THREE.WebGPURenderer, scene: THREE.Scene, car: THREE.Group, lens: THREE.Vector3) {
    const c = this.camera;
    c.position.set(0, lens.y, lens.z + (this.front ? -0.85 : 1.1)).applyQuaternion(car.quaternion).add(car.position);
    c.quaternion.copy(car.quaternion);
    if (this.front) c.rotateY(Math.PI);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, c);
    this.projection.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    // Convert clip coordinates to texture coordinates, including WebGL's [-1,1] depth.
    const z = c.coordinateSystem === THREE.WebGPUCoordinateSystem ? 1 : 0.5;
    this.projection.value.premultiply(bias.set(
      0.5, 0, 0, 0.5,
      0, -0.5, 0, 0.5,
      0, 0, z, 1 - z,
      0, 0, 0, 1,
    ));
  }

  blocked(p: THREE.Node<'vec3'>) {
    const clip = this.projection.mul(vec4(p, 1));
    const at = clip.xyz.div(clip.w.max(0.1));
    const depth = texture(this.target.depthTexture!, at.xy).level(float(0)).r;
    const edge = at.xy.sub(0.5).abs();
    const inside = smoothstep(0.43, 0.5, edge.x.max(edge.y)).oneMinus();
    // Depth is reciprocal distance. Bias the receiver a few cm towards the lamp.
    return smoothstep(0.015, 0.06, at.z.sub(depth).mul(clip.w.mul(clip.w)))
      .mul(inside).mul(smoothstep(0.65, 1, clip.w)).mul(smoothstep(this.camera.far * 0.8, this.camera.far, clip.w).oneMinus());
  }
}

const bias = new THREE.Matrix4();

export class FogShadows {
  readonly front = new LampDepth(true);
  readonly rear = new LampDepth(false);
  readonly strength = uniform(new THREE.Vector3());
  private readonly depth = new THREE.MeshBasicNodeMaterial({ colorWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.NoBlending });

  constructor(readonly sun?: THREE.DirectionalLight) {}

  draw(renderer: THREE.WebGPURenderer, scene: THREE.Scene, car: THREE.Group, front: THREE.Vector3, rear: THREE.Vector3) {
    const { y, z } = this.strength.value;
    if (!y && !z) return;
    const target = renderer.getRenderTarget();
    const render = renderer.getRenderObjectFunction();
    const material = scene.overrideMaterial;
    const visible = car.visible;
    try {
      car.visible = false;
      scene.overrideMaterial = this.depth;
      renderer.setRenderObjectFunction((object, ...args) => {
        // Terrain receives ordinary shadows but also blocks low beams over crests.
        if (blocksFogLight(object, args[3])) renderer.renderObject(object, ...args);
      });
      if (y) this.front.draw(renderer, scene, car, front);
      if (z) this.rear.draw(renderer, scene, car, rear);
    } finally {
      renderer.setRenderTarget(target);
      renderer.setRenderObjectFunction(render);
      scene.overrideMaterial = material;
      car.visible = visible;
    }
  }

  // Reuse the sun's middle cascade. Its matrix already maps to [0,1].
  shade(p: THREE.Node<'vec3'>) {
    const shadow = this.sun?.shadow;
    if (!shadow?.map?.depthTexture) return float(0);
    const at = uniform(shadow.matrix).mul(vec4(p, 1)).xyz;
    const lit = texture(shadow.map.depthTexture, vec2(at.x, at.y.oneMinus())).compare(at.z.sub(0.00015)).r;
    const edge = at.xy.sub(0.5).abs();
    return lit.oneMinus().mul(smoothstep(0.42, 0.5, edge.x.max(edge.y)).oneMinus()).mul(this.strength.x);
  }
}
