import { WORDS, type Lang, type PaceNote } from './physics/pacenotes';

/** As many signs as are read at a glance: the note being called and two after it. */
const SHOWN = 3;
/** A corner turning at least this much (rad) is drawn as a hairpin. */
const HAIRPIN_TURN = (135 * Math.PI) / 180;

/** How much (degrees) and how wide the arrow bends per grade; 7 is slight. Exaggerated, so that neighbouring grades look different. */
const BEND = [0, 125, 100, 78, 58, 42, 28, 14];
const RADIUS = [0, 5, 7, 10, 14, 19, 28, 50];

/** Each symbol is drawn twice in a 28 × 28 box: a wide black stroke under the coloured one gives the same outline as the text. */
const symbol = (d: string) =>
  `<svg viewBox="0 0 28 28" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}" stroke="#000" stroke-width="8"/><path d="${d}" stroke="currentColor" stroke-width="4"/></svg>`;

/** An arrow seen from above, driven from the bottom: stretches of a length and a turn to the right (degrees), mirrored for a left. */
function arrow(stretches: [length: number, turn: number][], dir: number): string {
  let [x, y, heading] = [0, 0, -90];
  const points = [[x, y]];
  const ahead = (length: number, angle: number) => [x + length * Math.cos((angle * Math.PI) / 180), y + length * Math.sin((angle * Math.PI) / 180)];
  for (const [length, turn] of stretches) {
    const steps = Math.ceil(Math.abs(turn) / 8) || 1;
    for (let i = 0; i < steps; i++) {
      [x, y] = ahead(length / steps, heading + turn / steps / 2) as [number, number];
      heading += turn / steps;
      points.push([x, y]);
    }
  }
  const [tip, left, right] = [[x, y], ahead(6.5, heading - 137), ahead(6.5, heading + 137)];
  // Fitted to the box with room for half the outline, and no more than a little enlarged.
  const all = [...points, left, right];
  const range = (axis: number) => [Math.min(...all.map((p) => p[axis]!)), Math.max(...all.map((p) => p[axis]!))] as const;
  const [[x0, x1], [y0, y1]] = [range(0), range(1)];
  const scale = Math.min(1.1, 24 / Math.max(x1 - x0, y1 - y0));
  const at = (p: number[]) => `${(14 - dir * (p[0]! - (x0 + x1) / 2) * scale).toFixed(1)} ${(14 + (p[1]! - (y0 + y1) / 2) * scale).toFixed(1)}`;
  return symbol(`M${points.map(at).join('L')}M${at(left)}L${at(tip)}L${at(right)}`);
}

const arc = (grade: number): [number, number] => [(RADIUS[grade]! * BEND[grade]! * Math.PI) / 180, BEND[grade]!];

const isHairpin = (n: PaceNote) => !n.entry && !n.chicane && (n.turn ?? 0) >= HAIRPIN_TURN;

function cornerArrow(n: PaceNote): string {
  const dir = n.dir!;
  const grade = n.grade!;
  if (n.chicane) return arrow([[5, 0], [9, 75], [5, 0], [9, -75], [5, 0]], dir);
  if (isHairpin(n)) return arrow([[15, 0], [5 * Math.PI, 180], [9, 0]], dir);
  // Gently in, then a hook that is sharper the tighter it gets.
  if (n.entry) return arrow([[6, 0], [17, BEND[n.entry]! * 0.4], [9, BEND[grade]!], [5, 0]], dir);
  return arrow([[9, 0], arc(grade), [7, 0]], dir);
}

const SYMBOLS = {
  crest: symbol('M1 22C7 22 8 9 14 9S21 22 27 22'),
  // A ramp and the flight off it.
  jump: symbol('M1 25H13V18ZM9 11 25 4M17 2 25 4 22 12'),
  bridge: symbol('M1 11H27M5 23A9 8 0 0 1 23 23'),
  junction: symbol('M14 25V3M3 14H25'),
  surface: symbol('M5 5H23V23H5ZM14 5V23M5 14H23'),
  warning: symbol('M14 3 27 25H1ZM14 11V16M14 20.5V20.6'),
  finish: symbol('M5 26V4C12 0 16 8 24 4V16C16 20 12 12 5 16'),
};

const on = (surface: NonNullable<PaceNote['surface']>, lang: Lang) =>
  `${surface === 'mud' || surface === 'water' ? (lang === 'sv' ? 'i' : 'in') : lang === 'sv' ? 'på' : 'on'} ${WORDS[lang].surfaces[surface]}`;

/** What the symbol and the figure don't say, in small text below them; a line breaks only between phrases. */
function caption(n: PaceNote, lang: Lang, surface?: PaceNote['surface']): string {
  const w = WORDS[lang];
  const words: (string | false | undefined)[] = [];
  if (n.kind === 'corner') {
    words.push(n.junction && w.junction, n.grade === 7 && w.slight(n.dir! > 0 ? w.left : w.right), n.chicane && w.chicane, isHairpin(n) && w.hairpin, n.long && w.long);
  } else if (n.kind === 'surface') words.push(n.junction && w.junction, w.surfaces[n.surface!]);
  else if (n.kind === 'warning') words.push(n.label[lang].split(' · ')[0]!.toLowerCase());
  else words.push(w[n.kind], n.line && w.hold[n.line]);
  if (surface) words.push(on(surface, lang));
  return words.filter(Boolean).map((phrase) => `<span>${phrase}</span>`).join(' ');
}

/** The called notes as a row of signs, nearest first and largest. */
export function noteSigns(notes: PaceNote[], lang: Lang): string {
  // A new surface just before a corner is said under the corner, so that it doesn't take a sign's place.
  const signs: { note: PaceNote; surface?: PaceNote['surface'] }[] = [];
  for (const [i, note] of notes.entries()) {
    const before = notes[i - 1];
    const merges = (a: PaceNote | undefined, b: PaceNote | undefined) => a?.kind === 'surface' && !a.junction && !a.gap && b?.kind === 'corner';
    if (merges(note, notes[i + 1])) continue;
    signs.push({ note, surface: merges(before, note) ? before!.surface : undefined });
  }
  if (!signs.length) return '';
  const html = signs.slice(0, SHOWN).map(({ note: n, surface }, i) => {
    const corner = n.kind === 'corner';
    const figure = corner && n.grade! < 7 && !n.chicane ? `<b>${n.entry ? `${n.entry}›` : ''}${n.grade}</b>` : '';
    const picture = corner ? cornerArrow(n) : n.kind === 'surface' && n.junction ? SYMBOLS.junction : SYMBOLS[n.kind as keyof typeof SYMBOLS];
    // Red is for the sharpest corners and for obstacles.
    const colour = n.kind === 'warning' ? 'g1' : corner ? `g${n.grade}` : '';
    const sign = `<div class="sign ${i ? '' : 'now '}${colour}" role="img" aria-label="${n.label[lang]}"><div>${picture}${figure}</div><small>${caption(n, lang, surface)}</small></div>`;
    const next = signs[i + 1]?.note;
    const link = next?.into && i + 1 < SHOWN ? '<span class="gap into">»</span>' : `<span class="gap">${n.gap ?? ''}</span>`;
    return [sign, link] as const;
  });
  const [[now, link], ...rest] = html as [(typeof html)[number], ...typeof html];
  return `<div class="row">${now}<div class="next">${link}${rest.flat().join('')}</div></div>`;
}
