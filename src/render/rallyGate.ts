import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three/webgpu';
import type { ChampionshipDef } from '../career/championship';
import { rallyMark } from '../career/championshipPreview';
import { tn } from '../i18n';
import { START_S, type Stage } from '../physics/stage';

/** A removable sign on the approach side of the standard start gantry (stage.ts).
 * Use the direction of this run, even on a reversed stage. */
export function rallyGate(stage: Stage, def: ChampionshipDef) {
  const mark = rallyMark(def.id);
  if (!mark) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#11233d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'white';
  ctx.font = 'italic 900 78px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(tn(def.name).toUpperCase(), 512, 92, 750);
  ctx.fillStyle = mark.ink;
  for (const x of [16, 912]) {
    ctx.setTransform(4, 0, 0, 4, x, 16);
    ctx.fill(new Path2D(mark.path));
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const p = stage.poseAt(START_S);
  const width = stage.project(p.x, p.z).width + 1.6;
  const sign = new Mesh(new PlaneGeometry(width, 0.84), new MeshBasicMaterial({ map }));
  sign.rotation.y = Math.PI + p.heading;
  sign.position.set(p.x, stage.heightAt(p.x, p.z) + 4.6, p.z);
  sign.translateZ(0.09);
  return sign;
}
