/** The pace notes as signs (src/noteSigns.ts): the arrow's bend, what merges and how many are shown. */

import { noteSigns } from '../src/noteSigns';
import { generateNotes, type PaceNote } from '../src/physics/pacenotes';
import { START_S, Stage, stageByName } from '../src/physics/stage';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail && ` (${detail})`}`);
  if (!ok) failed++;
};

const text = { sv: 'x', en: 'x' };
const corner = (grade: number, more: Partial<PaceNote> = {}): PaceNote => ({ kind: 'corner', s: 0, end: 1, dir: 1, grade, speech: text, label: text, ...more });
const gravel: PaceNote = { kind: 'surface', s: 0, end: 0, surface: 'gravel', speech: text, label: text };
const signs = (html: string) => html.split('class="sign').length - 1;
const path = (note: PaceNote) => /d="([^"]+)"/.exec(noteSigns([note], 'sv'))![1]!;

const shapes = [1, 2, 3, 4, 5, 6, 7].map((g) => path(corner(g)));
shapes.push(path(corner(1, { turn: 2.5 })), path(corner(2, { entry: 4 })), path(corner(1, { chicane: true })));
check('signs: every kind of corner has its own arrow', new Set(shapes).size === shapes.length && shapes.every((d) => !/NaN|undefined/.test(d)));
check('signs: left and right are mirrored', path(corner(3)) !== path(corner(3, { dir: -1 })));
check('signs: at most three', signs(noteSigns([1, 2, 3, 4, 5].map((g) => corner(g)), 'sv')) === 3 && noteSigns([], 'sv') === '');
const merged = noteSigns([corner(3), gravel, corner(2)], 'sv');
check('signs: a new surface goes under the corner after it', signs(merged) === 2 && merged.includes('på grus'));
check('signs: a new surface with a distance after it keeps its sign', signs(noteSigns([{ ...gravel, gap: 50 }, corner(2)], 'sv')) === 2);

// Grinsbol has junctions, tightening and long corners: what the sign shows is what is said.
const stage = new Stage(stageByName('Grinsbol')!);
const notes = generateNotes(stage, START_S, stage.finish, true);
const wrong = notes.filter((n) => {
  const html = noteSigns([n], 'en');
  const says = n.speech.en;
  return /undefined|NaN/.test(html) || (['junction', 'long', 'slight left', 'slight right', 'jump', 'crest', 'chicane'].some((word) => says.includes(word) !== html.replace(/aria-label="[^"]*"/, '').includes(word))) ||
    says.includes('tightens') !== html.includes(`${n.entry}›${n.grade}</b>`) || says.startsWith('into ') !== !!n.into;
});
check('signs: Grinsbol, all that is said is shown', notes.some((n) => n.entry) && notes.some((n) => n.into) && !wrong.length, wrong.map((n) => n.speech.en).join(' | ') || `${notes.length} notes`);

if (failed) process.exit(1);
