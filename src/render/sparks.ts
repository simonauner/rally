import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, mix, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { Car } from '../physics/car';
import type { DamageEvent } from '../physics/collision';
import type { Prop } from '../physics/stage';
import type { SurfaceId } from '../physics/surfaces';
import { lite } from '../quality';

/** Sparks that glow at once; the oldest give way to new ones. */
const MAX = lite ? 128 : 512;
/** A hit throws a spark per this many Ns over the least one that throws any, at most `MOST`. */
const LEAST = 400;
const PER_SPARK = lite ? 500 : 250;
const MOST = 24;
/** A spark is drawn as the way it flew in this long (s), this wide (m). */
const STREAK = 0.035;
const WIDTH = 0.02;
const GRAVITY = 9.82;
/** The ground the underbody strikes sparks from; soil, snow and water give none. */
const HARD: SurfaceId[] = ['asphalt', 'gravel'];
/** A hit this near a bridge rail's post (m) was against the rail: the event has the body's point, not what it met. */
const REACH = 1.15;

/**
 * The sparks the body throws where it strikes the road under it or scrapes along a bridge's rail, and nothing else it
 * can run into. Short streaks, white-hot to orange, thrown along the surface and away from the car,
 * falling and gone in under a second. A spark is its start, its speed there and when it was thrown; the graphics card
 * works out where it is from those. Pure graphics, doesn't affect the physics.
 */
export class Sparks {
  readonly mesh: THREE.Mesh;
  private start = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private velocity = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
  /** When the spark was thrown, and how long it glows. */
  private born = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private now = uniform(0);
  private next = 0;
  private rails: Prop[];
  private at = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private slide = new THREE.Vector3();
  private out = new THREE.Vector3();
  private v = new THREE.Vector3();

  /** `props`: the stage's, for its bridge rails. */
  constructor(props: Prop[] = []) {
    this.rails = props.filter((p) => p.kind === 'rail');
    // The square's corners: x across the streak, y from its head (0) to its tail (1).
    const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry() as unknown as THREE.InstancedBufferGeometry);
    geometry.setAttribute('start', this.start).setAttribute('velocity', this.velocity).setAttribute('born', this.born);
    geometry.instanceCount = MAX;
    // Black, so all of its colour is its own light. Fog would be added as light of its own.
    const material = new THREE.MeshToonNodeMaterial({ color: 0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    // The outline pass draws a hull round every toon material, which would frame each spark.
    Object.assign(material, { isMeshToonMaterial: false, isMeshToonNodeMaterial: false });
    const start = attribute('start', 'vec3');
    const velocity = attribute('velocity', 'vec3');
    const born = attribute('born', 'vec2');
    const age = this.now.sub(born.x).min(born.y);
    // The tail is where the head was a moment ago, so the streak lies along the spark's own path and grows out of the hit.
    const t = age.sub(uv().y.mul(STREAK)).max(0);
    const place = start.add(velocity.mul(t)).sub(vec3(0, GRAVITY / 2, 0).mul(t.mul(t)));
    const flying = velocity.sub(vec3(0, GRAVITY, 0).mul(t));
    const across = flying.cross(place.sub(cameraPosition)).add(vec3(0, 1e-6, 0)).normalize();
    // A spark that has gone out is no wider than nothing.
    material.positionNode = place.add(across.mul(uv().x.sub(0.5)).mul(age.lessThan(born.y).select(WIDTH, 0)));
    // As a lit lamp (carMesh.ts), it blooms where the lamps do.
    const heat = age.div(born.y.max(0.01)).oneMinus();
    material.emissiveNode = mix(vec3(1, 0.25, 0.03), vec3(1, 0.8, 0.45), heat.mul(heat)).mul(heat.mul(2).add(1));
    material.opacityNode = smoothstep(1, 0.2, uv().x.mul(2).sub(1).abs()).mul(uv().y.oneMinus()).mul(heat.mul(4).min(1));
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Throws sparks from the hits among `events` that were against a hard road or a bridge's rail. */
  emit(car: Car, events: DamageEvent[]) {
    const first = this.next;
    for (const e of events) {
      const count = Math.floor(Math.min(MOST, (e.impulse - LEAST) / PER_SPARK) + Math.random());
      if (count <= 0) continue;
      const at = this.at.copy(e.local).applyQuaternion(car.quat).add(car.pos);
      const hard =
        e.kind === 'ground'
          ? HARD.includes(car.world.surfaceAt(at.x, at.z))
          : this.rails.some((p) => Math.hypot(p.x - at.x, p.z - at.z) < REACH);
      if (!hard) continue;
      const n = this.normal.copy(e.normal).applyQuaternion(car.quat);
      const along = (v: THREE.Vector3) => v.addScaledVector(n, -v.dot(n));
      // What is ground off the body leaves with some of its speed along the surface, and out from under the car: level,
      // or a hit low on the body would send it into the ground.
      along(car.pointVelocity(this.out.subVectors(at, car.pos), this.slide));
      along(this.out.setY(0)).normalize();
      const speed = 2 + 6 * Math.min(1, e.impulse / 6000);
      for (let i = 0; i < count; i++) {
        const k = this.next++ % MAX;
        const v = along(this.v.randomDirection()).addScaledVector(this.out, 0.7).multiplyScalar(speed * (0.3 + 0.7 * Math.random()));
        v.addScaledVector(this.slide, 0.2 + 0.6 * Math.random()).addScaledVector(n, 1.5 * Math.random());
        this.start.setXYZ(k, at.x, at.y, at.z);
        this.velocity.setXYZ(k, v.x, Math.abs(v.y) + 0.4 * speed * Math.random(), v.z);
        this.born.setXY(k, this.now.value, 0.3 + 0.5 * Math.random());
      }
    }
    if (this.next !== first) for (const a of [this.start, this.velocity, this.born]) a.needsUpdate = true;
  }

  /** `dt`: the game's time since the last frame (s), which the sparks fly and cool by. */
  update(dt: number) {
    this.now.value += dt;
  }
}
