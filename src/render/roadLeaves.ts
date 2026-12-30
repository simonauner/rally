import * as THREE from 'three/webgpu';
import { attribute, BRDF_Lambert, cos, diffuseColor, exp, mix, positionGeometry, sin, smoothstep, uniform, vec3 } from 'three/tsl';
import type { Car } from '../physics/car';
import { rng } from '../physics/rng';
import type { Stage } from '../physics/stage';
import { lite } from '../quality';
import { AUTUMN_LEAVES, DECIDUOUS, WET_DARK } from './stage';
import { wetness } from './weather';

/** Leaves per metre of road and side where every tree is broadleaved: this year's in autumn, else what is left of last year's. */
const PER_METRE = (lite ? 0.5 : 1) * 70;
const SUMMER_SHARE = 0.35;
/** Last year's leaves, brown and bleached. */
const OLD_LEAVES = [0x8a6a3c, 0x7a5a34, 0x9c7c4a, 0x6e5230, 0xa58a56];
/** Drawn from this far behind the car, where the last of those it whirled up settle, to this far ahead (m). */
const BEHIND = 60;
const AHEAD = 100;
/** The car's tail from its middle (m): the leaves rise behind it, not through it. */
const TAIL = 2.2;
/** Seconds after the tail has passed at which a leaf is highest, and how high (m) behind a fast car. */
const RISE = 0.2;
const HEIGHT = 0.7;

/** How much of a lamp's light a leaf gets, however low it shines: as the gravel (GroundLighting, stage.ts). */
const LAMP_SHARE = 0.7;

/**
 * Lit as everything else by the sun and the sky. By its own flat normal a leaf would get next to nothing of the
 * headlights, which graze the road, and lie black on lit gravel.
 */
class LeafLighting extends THREE.PhongLightingModel {
  constructor() {
    super(false);
  }

  override direct(data: THREE.LightingModelDirectInput, builder: THREE.NodeBuilder) {
    const { light } = data.lightNode as unknown as { light?: THREE.Light };
    if (light instanceof THREE.DirectionalLight) return super.direct(data, builder);
    const lit = (data.lightColor as THREE.Node<'vec3'>).mul(LAMP_SHARE);
    (data.reflectedLight.directDiffuse as THREE.Node<'vec3'>).addAssign(lit.mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb }) as unknown as THREE.Node<'vec3'>));
  }
}

/**
 * Fallen leaves along a road through broadleaved forest: in drifts by the edges, with tails combed out over the lane,
 * and whirled up behind the car. Only those near the car are drawn. Graphics only.
 */
export class RoadLeaves {
  readonly mesh: THREE.Mesh;
  /** Per leaf: where it lies, and a random number that turns, tilts and times it. */
  private places: Float32Array;
  private tones: Float32Array;
  private place: THREE.InstancedBufferAttribute;
  private tone: THREE.InstancedBufferAttribute;
  /** Index of the first leaf at or past each whole metre along the stage. */
  private firstAt: Int32Array;
  private shownFrom = -1;
  private shown = 0;
  private carPos = uniform(new THREE.Vector3());
  private carForward = uniform(new THREE.Vector3(0, 0, 1));
  private carSpeed = uniform(0);

  constructor(stage: Stage) {
    const r = rng(71);
    const places: number[] = [];
    const tones: number[] = [];
    const firstAt = new Int32Array(Math.ceil(stage.length) + 1);
    const c = new THREE.Color();
    const palette = stage.def.autumn ? AUTUMN_LEAVES : OLD_LEAVES;
    const most = PER_METRE * (stage.def.autumn ? 1 : SUMMER_SHARE);
    for (let metre = 0; metre < firstAt.length; metre++) {
      firstAt[metre] = places.length / 4;
      if (stage.def.winter || metre >= stage.length) continue;
      const pose = stage.poseAt(metre);
      const hit = stage.project(pose.x, pose.z);
      if (hit.surface !== 'gravel' && hit.surface !== 'asphalt') continue;
      const hw = hit.width / 2;
      // Left of the direction of travel and along it, as in buildScenery's sideOf.
      const lx = Math.cos(pose.heading);
      const lz = -Math.sin(pose.heading);
      for (const side of [1, -1]) {
        if (!stage.wooded(metre, side, 3)) continue;
        const share = stage.broadleafAt(pose.x + lx * side * (hw + 3), pose.z + lz * side * (hw + 3), metre) ?? (stage.def.autumn ? DECIDUOUS : 0);
        // The wind gathers them into drifts some tens of metres long, and here and there combs a tail out over the lane.
        const drift = 0.25 + 1.5 * Math.max(0, Math.sin(metre * 0.13 + side * 1.9) * Math.sin(metre * 0.031 + side));
        const tail = Math.max(0, Math.sin(metre * 0.41 + side * 0.7) * Math.sin(metre * 0.057 - side)) ** 2;
        for (let n = share * most * drift + r(); n >= 1; n--) {
          const ds = r();
          // Most by the edge and on the verge beside it, fewer further in.
          const off = side * (hw + 0.3 - r() * r() * hw * (0.6 + tail));
          const x = pose.x + lz * -ds + lx * off;
          const z = pose.z + lx * ds + lz * off;
          places.push(x, stage.heightAt(x, z) + 0.02, z, r());
          c.setHex(palette[Math.floor(r() * palette.length)]!).multiplyScalar(0.75 + r() * 0.4);
          tones.push(c.r, c.g, c.b);
        }
      }
    }
    this.places = Float32Array.from(places);
    this.tones = Float32Array.from(tones);
    this.firstAt = firstAt;
    const span = BEHIND + AHEAD + 2;
    let capacity = 1;
    for (let m = 0; m < firstAt.length; m++) capacity = Math.max(capacity, firstAt[Math.min(firstAt.length - 1, m + span)]! - firstAt[m]!);
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.tone = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    // A dry leaf, 1 long from stalk to tip and curled up along its midrib: lying flat it would be a pixel deep from
    // the car's camera, and gone.
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 0.32, 0.24, 0, 0, 0, 0.5, -0.32, 0.24, 0], 3));
    leaf.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    leaf.setIndex([0, 2, 1, 0, 3, 2]);
    const geometry = new THREE.InstancedBufferGeometry().copy(leaf as unknown as THREE.InstancedBufferGeometry);
    geometry.setAttribute('place', this.place).setAttribute('tone', this.tone);
    geometry.instanceCount = 0;
    const material = new THREE.MeshToonNodeMaterial({ side: THREE.DoubleSide });
    material.setupLightingModel = () => new LeafLighting();
    const place = attribute('place', 'vec4');
    const seed = place.w;
    /** A number 0–1 of the leaf's own, a different one for each `k`. */
    const own = (k: number) => seed.mul(k).fract();
    const from = place.xyz.sub(this.carPos);
    const along = from.dot(this.carForward);
    const aside = from.sub(this.carForward.mul(along)).length();
    // shortcut: the leaf is where the car's wake puts it now, not thrown and left to fall, so it settles where it lay
    // and follows a car that turns; give each leaf a flight of its own (as sparks.ts) if that shows.
    const age = along.negate().sub(TAIL).max(0).div(this.carSpeed.max(1)).div(own(3).mul(0.6).add(0.7));
    const raised = age.div(RISE).mul(exp(age.div(RISE).oneMinus()));
    const reach = exp(aside.mul(aside).div(-1.6)).mul(smoothstep(4, 22, this.carSpeed)).mul(own(7).mul(0.7).add(0.3));
    const up = raised.mul(reach);
    // Lying, it is turned any way and tilted a little; in the air it tumbles.
    const tilt = own(13).sub(0.5).mul(1.1).add(up.mul(own(17).mul(8).add(5)));
    const yaw = own(29).mul(Math.PI * 2).add(up.mul(own(31).sub(0.5).mul(9)));
    const size = own(37).mul(0.07).add(0.08);
    const flat = positionGeometry.mul(size);
    const tilted = vec3(flat.x, flat.y.mul(cos(tilt)).sub(flat.z.mul(sin(tilt))), flat.y.mul(sin(tilt)).add(flat.z.mul(cos(tilt))));
    const turned = vec3(tilted.x.mul(cos(yaw)).add(tilted.z.mul(sin(yaw))), tilted.y, tilted.z.mul(cos(yaw)).sub(tilted.x.mul(sin(yaw))));
    const whirl = age.mul(9).add(own(41).mul(Math.PI * 2));
    const swept = vec3(sin(whirl), 0, cos(whirl)).mul(up).mul(0.35).add(this.carForward.mul(up).mul(0.5));
    material.positionNode = place.xyz.add(turned).add(swept).add(vec3(0, up.mul(HEIGHT), 0));
    // As the road under them: darker when soaked (WetMaterial).
    material.colorNode = attribute('tone', 'vec3').mul(mix(1, WET_DARK, wetness));
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    // They move with the car; the mesh's own bounding sphere says nothing about where they are.
    this.mesh.frustumCulled = false;
  }

  /** Shows the leaves around `along` (m along the stage), whirled up by `car` as it passes. */
  update(along: number, car: Car) {
    this.carPos.value.copy(car.pos);
    this.carSpeed.value = car.vel.length();
    if (this.carSpeed.value > 1) this.carForward.value.copy(car.vel).divideScalar(this.carSpeed.value);
    // shortcut: on a loop stage the leaves just past the start line are missing while the car is just before it (as the stones).
    const clamp = (s: number) => Math.max(0, Math.min(this.firstAt.length - 1, Math.floor(s)));
    const first = this.firstAt[clamp(along - BEHIND)]!;
    const n = Math.min(this.firstAt[clamp(along + AHEAD)]! - first, this.place.count);
    if (first === this.shownFrom && n === this.shown) return;
    this.shownFrom = first;
    this.shown = n;
    (this.place.array as Float32Array).set(this.places.subarray(first * 4, (first + n) * 4));
    (this.tone.array as Float32Array).set(this.tones.subarray(first * 3, (first + n) * 3));
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    this.mesh.visible = n > 0;
    this.place.needsUpdate = true;
    this.tone.needsUpdate = true;
  }
}
