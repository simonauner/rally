import * as THREE from 'three/webgpu';
import { color, mix } from 'three/tsl';
import { rng } from '../physics/rng';
import { isGrinsbol, type Stage } from '../physics/stage';
import { lite } from '../quality';
import { photoSurfaces } from './photoSurfaces';
import { roadNoise, TRACK_DRIFT, TRACK_MID, unpavedLaneMiddle } from './roadShape';
import { WET_DARK } from './stage';
import { stone, stoned } from './stones';
import { COLORS } from './terrain';
import { wetness } from './weather';

/** Stones per metre of gravel road. */
const PER_METRE = lite ? 3 : 6;
/** Drawn from this far behind the car to this far ahead (m): far enough that they are under a pixel when they appear. */
const BEHIND = 10;
const AHEAD = 100;

/**
 * Loose stones lying on gravel and along asphalt shoulders, which whizz past under the camera and give the near road its speed. Only those
 * near the car are drawn: further off they would be specks, and the road's stone texture does the rest.
 * Most lie where the wheels throw them, on the ridge between the wheel tracks and along the edges; few in the tracks.
 * On the photographed road only those along the edges: its picture has the others.
 * Graphics only: the car drives through them.
 */
export class RoadStones {
  readonly mesh: THREE.InstancedMesh;
  private matrices: Float32Array;
  private colors: Float32Array;
  /** Index of the first stone at or past each whole metre along the stage. */
  private firstAt: Int32Array;
  /** The first stone shown now, so the buffers go up only when the stretch changes. */
  private shownFrom = -1;

  constructor(stage: Stage) {
    const r = rng(53);
    const matrices: number[] = [];
    const colors: number[] = [];
    const firstAt = new Int32Array(Math.ceil(stage.length) + 1);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const scale = new THREE.Vector3();
    for (let metre = 0; metre < firstAt.length; metre++) {
      firstAt[metre] = matrices.length / 16;
      if (stage.def.winter || metre >= stage.length) continue;
      const pose = stage.poseAt(metre);
      const hit = stage.project(pose.x, pose.z);
      const paved = hit.surface === 'asphalt';
      if (!paved && hit.surface !== 'gravel') continue;
      const hw = hit.width / 2;
      const lane = unpavedLaneMiddle(hw);
      // Isolated chips between short runs of larger stones on either shoulder.
      // Keep the instance budget and the seeded placement of the following metres.
      const left = paved ? 1 : roadNoise(metre * 0.145, 2.7);
      const right = paved ? 1 : roadNoise(metre * 0.145, 8.3);
      // Left of the direction of travel and along it, as in buildScenery's sideOf.
      const lx = Math.cos(pose.heading);
      const lz = -Math.sin(pose.heading);
      for (let k = 0; k < PER_METRE; k++) {
        const ds = r();
        const s = metre + ds;
        const drift = TRACK_DRIFT.reduce((sum, [a, f, ph]) => sum + a * Math.sin(s * f + ph), 0);
        const zone = r();
        // The photographed gravel has the strips' stones in it, so only those along the edges are laid out.
        if ((paved || photoSurfaces) && (zone < 0.35 || zone >= 0.85)) continue;
        const gauss = (r() + r() + r() - 1.5) / 1.5;
        const ridge = drift + (r() < 0.5 ? -1 : 1) * lane;
        let off = zone < 0.35 ? ridge + gauss * 0.3 : zone < 0.85 ? (r() < 0.5 ? -1 : 1) * (hw - r() * r() * 1.2) : (r() * 2 - 1) * hw;
        if (paved) {
          // Small groups of chips on one shoulder at a time, with clean stretches between.
          const side = Math.sign(off);
          if (roadNoise(s * 0.19, side * 4.7) < 0.12) continue;
          off = side * (hw - r() * r() * 0.58);
        }
        // Out of the packed wheel tracks, where the tyres sweep them away.
        if (Math.abs(Math.abs(Math.abs(off - drift) - lane) - TRACK_MID) < 0.25 && r() < 0.8) continue;
        const deposit = off > 0 ? left : right;
        if (!paved && zone >= 0.35 && zone < 0.85) {
          // Follow an uneven windrow just inside the shoulder, clear of the wheel tracks.
          const strip = Math.max(lane + TRACK_MID + 0.4 + Math.sign(off) * drift, hw - 0.52 - deposit * 0.65);
          off += (Math.sign(off) * strip - off) * Math.max(0, Math.min(0.82, deposit * 1.8));
        }
        off = Math.max(-hw + 0.05, Math.min(hw - 0.05, off));
        const x = pose.x + lz * -ds + lx * off;
        const z = pose.z + lx * ds + lz * off;
        const size = paved ? 0.025 + r() * r() * 0.055 : (0.046 + r() * r() * 0.11) * Math.max(0.4, Math.min(1.38, 0.95 + deposit));
        scale.set(size * (0.8 + r() * 0.5), size * (0.4 + r() * 0.3), size * (0.8 + r() * 0.5));
        if (isGrinsbol(stage.def)) scale.multiplyScalar(0.37);
        q.setFromEuler(e.set((r() - 0.5) * 0.6, r() * Math.PI * 2, (r() - 0.5) * 0.6));
        // A little sunk into the gravel.
        pos.set(x, stage.heightAt(x, z) + scale.y * 0.3, z);
        matrices.push(...m.compose(pos, q, scale).elements);
        const tone = 0.6 + r() * 0.75;
        colors.push(tone, tone * (0.97 + r() * 0.03), tone * (0.94 + r() * 0.06));
      }
    }
    this.matrices = Float32Array.from(matrices);
    this.colors = Float32Array.from(colors);
    this.firstAt = firstAt;
    const material = new THREE.MeshToonNodeMaterial();
    // As the road under them: darker when soaked (WetMaterial).
    material.colorNode = color(COLORS.gravel!).mul(mix(1, WET_DARK, wetness));
    stoned(material);
    const capacity = (BEHIND + AHEAD + 2) * PER_METRE;
    this.mesh = new THREE.InstancedMesh(stone(1, 43, 0), material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.count = 0;
    this.mesh.receiveShadow = true;
    // They move with the car; the mesh's own bounding sphere says nothing about where they are.
    this.mesh.frustumCulled = false;
  }

  /** Shows the stones from BEHIND m behind `along` (m along the stage) to AHEAD m ahead. */
  update(along: number) {
    // shortcut: on a loop stage the stones just past the start line are missing while the car is just before it; fine for now.
    const clamp = (s: number) => Math.max(0, Math.min(this.firstAt.length - 1, Math.floor(s)));
    const first = this.firstAt[clamp(along - BEHIND)]!;
    const n = Math.min(this.firstAt[clamp(along + AHEAD)]! - first, this.mesh.instanceMatrix.count);
    if (first === this.shownFrom && n === this.mesh.count) return;
    this.shownFrom = first;
    (this.mesh.instanceMatrix.array as Float32Array).set(this.matrices.subarray(first * 16, (first + n) * 16));
    (this.mesh.instanceColor!.array as Float32Array).set(this.colors.subarray(first * 3, (first + n) * 3));
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
