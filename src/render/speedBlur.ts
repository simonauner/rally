import * as THREE from 'three/webgpu';
import { float, getScreenPosition, getViewPosition, interleavedGradientNoise, length, max, min, mix, screenCoordinate, step, uniform, uv, vec4 } from 'three/tsl';

/** The shutter time (s): how far the camera travels while one picture is taken. */
const SHUTTER = 1 / 60;
/** The longest streak, as a share of the picture's height, so the road right under the camera doesn't smear whole. */
const LONGEST = 0.06;
const SAMPLES = 10;

/** The camera's travel during the shutter, in its own view space: the car's velocity, without the camera's turning or shake. */
const travel = uniform(new THREE.Vector3());
/** From the camera's view space to the car's own, and the car's box in it (with its wheels down to the road). */
const viewToCar = uniform(new THREE.Matrix4());
const boxCentre = uniform(new THREE.Vector3());
const boxHalf = uniform(new THREE.Vector3());
/** Margin round the car's box (m), so its outline stays sharp with it. */
const MARGIN = 0.08;

/**
 * `picture` streaked along how each point moved on the screen while the camera travelled with the car for SHUTTER s:
 * each pixel's place in the world comes from `depth`, and only the camera's travel moves it, not its turning, so the
 * road and verges near the camera streak past while far trees stay sharp even in corners. The car is found from `depth`
 * inside its box, so it stays sharp and never smears onto the road: its pixels are left as they are, and samples that
 * land on it are left out. Samples are offset per pixel, so the streaks show as fine noise rather than steps. Where
 * `sharp` gives 1 the picture is kept the same way (the rain, a streak already).
 */
export function speedBlurred(picture: THREE.TextureNode, depth: THREE.TextureNode, camera: THREE.PerspectiveCamera, sharp?: (at: THREE.Node<'vec2'>) => THREE.Node<'float'>): THREE.Node<'vec4'> {
  const projection = uniform(camera.projectionMatrix);
  const projectionInverse = uniform(camera.projectionMatrixInverse);
  const viewAt = (at: THREE.Node<'vec2'>) => getViewPosition(at, depth.sample(at).r, projectionInverse);
  const onCar = (view: THREE.Node<'vec3'>) => {
    const out = viewToCar.mul(vec4(view, 1)).xyz.sub(boxCentre).abs().sub(boxHalf);
    return step(max(max(out.x, out.y), out.z), 0);
  };
  const kept = (p: THREE.Node<'vec2'>, view: THREE.Node<'vec3'>) => (sharp ? max(onCar(view), sharp(p)) : onCar(view));
  const at = uv();
  const here = viewAt(at);
  // Where this point was a shutter ago: the camera then stood `travel` further back, so the point lay that much further on.
  const motion = at.sub(getScreenPosition(here.add(travel), projection));
  const span = motion.mul(min(1, float(LONGEST).div(max(length(motion), 1e-5))));
  const jitter = interleavedGradientNoise(screenCoordinate);
  const own = picture.sample(at);
  let sum: THREE.Node<'vec4'> = own;
  let weight: THREE.Node<'float'> = float(1);
  for (let i = 0; i < SAMPLES; i++) {
    const p = at.add(span.mul(jitter.add(i).div(SAMPLES).sub(0.5)));
    const w = kept(p, viewAt(p)).oneMinus();
    sum = sum.add(picture.sample(p).mul(w));
    weight = weight.add(w);
  }
  return mix(sum.div(weight), own, kept(at, here));
}

/** `o`'s box around its own origin, unturned: measured with it moved there for a moment. */
function ownBox(o: THREE.Object3D): THREE.Box3 {
  const pos = o.position.clone();
  const quat = o.quaternion.clone();
  o.position.set(0, 0, 0);
  o.quaternion.identity();
  o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o);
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
}

const turn = new THREE.Quaternion();
const one = new THREE.Vector3(1, 1, 1);
const carMatrix = new THREE.Matrix4();

/** Sets the blur from the car's motion; call every frame after the camera is placed. */
export function aimSpeedBlur(camera: THREE.PerspectiveCamera, pos: THREE.Vector3, quat: THREE.Quaternion, vel: THREE.Vector3) {
  camera.updateMatrixWorld();
  travel.value.copy(vel).multiplyScalar(SHUTTER).applyQuaternion(camera.getWorldQuaternion(turn).invert());
  viewToCar.value.multiplyMatrices(carMatrix.compose(pos, quat, one).invert(), camera.matrixWorld);
}
