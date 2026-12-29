import * as THREE from 'three/webgpu';
import { abs, Fn, float, getScreenPosition, getViewPosition, If, interleavedGradientNoise, length, max, min, mix, rtt, screenCoordinate, smoothstep, step, textureSize, uniform, uv, vec2, vec4 } from 'three/tsl';
import { halfBlur } from '../quality';
import type { Effects } from './effects';

/** The shutter time (s): how far the camera travels while one picture is taken. */
const SHUTTER = 1 / 60;
/** The longest streak, as a share of the picture's height, so the road right under the camera doesn't smear whole. */
const LONGEST = 0.06;
const SAMPLES = 10;
/** Under this speed (m/s) the picture is left as it is: the streaks are a few pixels long, and the samples would cost the same as at speed. */
const STANDING = 0.5;
/** 1 while the car moves faster than STANDING (aimSpeedBlur), which the samples are skipped without. */
const moving = uniform(0);

/** The camera's travel during the shutter, in its own view space: the car's velocity, without the camera's turning or shake. */
const travel = uniform(new THREE.Vector3());
/** From the camera's view space to the car's own, and the car's box in it (with its wheels down to the road). */
const viewToCar = uniform(new THREE.Matrix4());
const boxCentre = uniform(new THREE.Vector3());
const boxHalf = uniform(new THREE.Vector3());
/** Margin round the car's box (m), so its outline stays sharp with it. */
const MARGIN = 0.08;
/**
 * The road under the car lies in its box too, and showed sharp under the rear overhang. So the box counts only from
 * CLEARANCE m above the plane the wheels stand on (`ground`: its normal and offset in the car's space), and below that
 * only round the wheels (`wheelAt`, their middles; `wheelSize`, their radius and half width with some margin).
 */
const CLEARANCE = 0.05;
const ground = uniform(new THREE.Vector4(0, 1, 0, 0));
const wheelAt = [0, 1, 2, 3].map(() => uniform(new THREE.Vector3()));
const wheelSize = uniform(new THREE.Vector2());

/**
 * `picture` streaked along how each point moved on the screen while the camera travelled with the car for SHUTTER s:
 * each pixel's place in the world comes from `depth`, and only the camera's travel moves it, not its turning, so the
 * road and verges near the camera streak past while far trees stay sharp even in corners. The car is found from `depth`
 * inside its box, so it stays sharp and never smears onto the road: its pixels are left as they are, and samples that
 * land on it are left out. Samples are offset per pixel, so the streaks show as fine noise rather than steps. Where
 * `sharp` gives 1 the picture is kept the same way (the rain, a streak already).
 */
export function speedBlurred(picture: THREE.TextureNode, depth: THREE.TextureNode, camera: THREE.PerspectiveCamera, sharp?: (at: THREE.Node<'vec2'>) => THREE.Node<'float'>, effects?: Effects): THREE.Node<'vec4'> {
  const projection = uniform(camera.projectionMatrix);
  const projectionInverse = uniform(camera.projectionMatrixInverse);
  const viewAt = (at: THREE.Node<'vec2'>) => getViewPosition(at, depth.sample(at).r, projectionInverse);
  const onCar = (view: THREE.Node<'vec3'>) => {
    const p = viewToCar.mul(vec4(view, 1)).xyz;
    const out = p.sub(boxCentre).abs().sub(boxHalf);
    const onWheel = wheelAt.reduce<THREE.Node<'float'>>((any, c) => {
      const d = p.sub(c);
      return max(any, step(length(d.yz), wheelSize.x).mul(step(abs(d.x), wheelSize.y)));
    }, float(0));
    return step(max(max(out.x, out.y), out.z), 0).mul(max(step(CLEARANCE, p.dot(ground.xyz).add(ground.w)), onWheel));
  };
  const kept = (p: THREE.Node<'vec2'>, view: THREE.Node<'vec3'>) => (sharp ? max(onCar(view), sharp(p)) : onCar(view));
  const at = uv();
  const here = viewAt(at);
  const own = picture.sample(at);
  // A uniform decides, so the GPU skips the samples where the car stands still (the countdown, a stop, the finish).
  // At half size it gives the streaks times how much they cover, and that cover: nothing where the car stands still.
  const streaked = Fn(() => {
    const out = (halfBlur ? vec4(0) : own).toVar();
    If(moving.greaterThan(0.5), () => {
      // Where this point was a shutter ago: the camera then stood `travel` further back, so the point lay that much further on.
      const motion = at.sub(getScreenPosition(here.add(travel), projection));
      const span = motion.mul(min(1, float(LONGEST).div(max(length(motion), 1e-5))));
      const jitter = interleavedGradientNoise(screenCoordinate);
      let sum: THREE.Node<'vec4'> = own;
      let weight: THREE.Node<'float'> = float(1);
      for (let i = 0; i < SAMPLES; i++) {
        const p = at.add(span.mul(jitter.add(i).div(SAMPLES).sub(0.5)));
        const w = kept(p, viewAt(p)).oneMinus();
        sum = sum.add(picture.sample(p).mul(w));
        weight = weight.add(w);
      }
      if (halfBlur) {
        // Streaks of a pixel or two would only show the smaller size: there the picture stays as it is.
        const pixels = length(span.mul(vec2(textureSize(picture) as unknown as THREE.Node<'vec2'>)));
        const cover = kept(at, here).oneMinus().mul(smoothstep(1, 4, pixels));
        out.assign(vec4(sum.div(weight).rgb.mul(cover), cover));
      } else out.assign(mix(sum.div(weight), own, kept(at, here)));
    });
    return out;
  })();
  if (!halfBlur) return streaked;
  const small = rtt(streaked).setResolutionScale(0.5);
  effects?.set('speedBlur', (share) => small.setResolutionScale(0.5 * share));
  const half = small as unknown as THREE.Node<'vec4'>;
  // What is kept is decided again at full size, or the car's outline would take streaks from the road beside it.
  const blur = kept(at, here).oneMinus();
  return vec4(own.rgb.mul(half.a.mul(blur).oneMinus()).add(half.rgb.mul(blur)), own.a);
}

/**
 * `o`'s box around its own origin, unturned: measured with it moved there for a moment. Only of what is shown: the
 * exhaust's flame waits hidden behind the car, and with it in the box the road there stayed sharp.
 */
function ownBox(o: THREE.Object3D): THREE.Box3 {
  const pos = o.position.clone();
  const quat = o.quaternion.clone();
  o.position.set(0, 0, 0);
  o.quaternion.identity();
  o.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  const add = (x: THREE.Object3D) => {
    if (!x.visible) return;
    const geometry = (x as THREE.Mesh).geometry;
    if (geometry) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      box.union(part.copy(geometry.boundingBox!).applyMatrix4(x.matrixWorld));
    }
    x.children.forEach(add);
  };
  add(o);
  o.position.copy(pos);
  o.quaternion.copy(quat);
  o.updateMatrixWorld(true);
  return box;
}

/**
 * The car's box in its own space, from its body `group` and its `wheels` (separate objects in the scene), measured
 * once where they stand. The group stands at car.pos and car.quat, the space aimSpeedBlur moves the picture into.
 */
export function speedBlurBox(group: THREE.Object3D, wheels: THREE.Object3D[]) {
  const box = ownBox(group);
  const toCar = group.matrixWorld.clone().invert();
  for (const w of wheels) box.union(ownBox(w).translate(w.position.clone().applyMatrix4(toCar)));
  box.expandByScalar(MARGIN);
  box.getCenter(boxCentre.value);
  box.getSize(boxHalf.value).multiplyScalar(0.5);
  const wheel = ownBox(wheels[0]!).getSize(new THREE.Vector3());
  // A wheel turned to steer reaches further across the car.
  wheelSize.value.set(wheel.y / 2 + 0.03, wheel.x / 2 + 0.12);
}

const turn = new THREE.Quaternion();
const one = new THREE.Vector3(1, 1, 1);
const carMatrix = new THREE.Matrix4();
const across = new THREE.Vector3();
const along = new THREE.Vector3();

/** Sets the blur from the car's motion and where its `wheels` stand; call every frame after the camera is placed. */
export function aimSpeedBlur(camera: THREE.PerspectiveCamera, pos: THREE.Vector3, quat: THREE.Quaternion, vel: THREE.Vector3, wheels: THREE.Object3D[]) {
  camera.updateMatrixWorld();
  travel.value.copy(vel).multiplyScalar(SHUTTER).applyQuaternion(camera.getWorldQuaternion(turn).invert());
  carMatrix.compose(pos, quat, one).invert();
  viewToCar.value.multiplyMatrices(carMatrix, camera.matrixWorld);
  wheels.forEach((w, i) => wheelAt[i]!.value.copy(w.position).applyMatrix4(carMatrix));
  // The plane through the wheels' middles, from the front pair and the middle of the rear pair, a radius above the road.
  const [a, b, c, d] = wheelAt.map((u) => u.value).sort((m, n) => n.z - m.z) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  across.subVectors(b, a);
  along.addVectors(c, d).multiplyScalar(0.5).sub(a);
  moving.value = vel.lengthSq() > STANDING * STANDING ? 1 : 0;
  const normal = across.cross(along).normalize();
  if (normal.y < 0) normal.negate();
  ground.value.set(normal.x, normal.y, normal.z, wheelSize.value.x - 0.03 - normal.dot(a));
}
