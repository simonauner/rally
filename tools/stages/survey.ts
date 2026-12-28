/** Export the original metre samples and the laser survey in the same frame.
 * Run through profiles.py. Keep the line, junction radii, surface changes and
 * the actual joins of the game, including reversed runs and full stages. */
import { Stage, START_S } from '../../src/physics/stage';
import { FULL_STAGES, STAGES } from '../../src/physics/stages';
import { GROUND_FILES } from '../../src/physics/real/ground';
import { loadGround } from '../../src/physics/loadGround';
import { generateNotes } from '../../src/physics/pacenotes';

// Andersvattnet already carries the adaptive heights in the control points.
const routes = [...STAGES, ...FULL_STAGES].filter(def => !def.ground?.some(p => GROUND_FILES[p.part] === 'andersvattnet'));
console.log(JSON.stringify(routes.map(def => def.name)));
for (const def of routes) {
  await loadGround(def.ground);
  const stage = new Stage({ ...def, profile: undefined });
  const end = Math.floor(stage.finish / 20) * 20;
  const reference = Array.from(stage.ys.slice(0, end + 1));
  // fineAcross already follows the scanned road where it deviates from OSM.
  const scan = reference.map((_, i) => {
    let sum = 0;
    for (let j = -2; j <= 2; j++) sum += stage.fineAcross(i, j);
    return sum / 5;
  });
  if (scan.every(Number.isNaN)) throw new Error('Missing ground for ' + def.name);
  const bridges = stage.landmarks.filter(l => l.kind === 'bridge' || l.kind === 'railway').map(l => l.from);
  const junctions = stage.barriers.map(b => b.s);
  const headings = Array.from({ length: end / 20 + 1 }, (_, i) => stage.poseAt(20 * i).heading);
  const jumps = generateNotes(stage, START_S, stage.finish).filter(n => n.kind === 'jump').map(n => n.s + 5);
  console.log(JSON.stringify({name: def.name, reference, scan, headings, bridges, junctions, jumps}));
}
