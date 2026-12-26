import { JUNCTION_LOOK, JUNCTION_TURN, type Stage } from './stage';
import type { SurfaceId } from './surfaces';

/** The languages of the notes, and of the UI (i18n.ts). */
export type Lang = 'sv' | 'en';

type NoteKind = 'corner' | 'crest' | 'bridge' | 'surface' | 'warning' | 'finish';

export interface PaceNote {
  kind: NoteKind;
  /** Where the note starts and ends along the stage (m). */
  s: number;
  end: number;
  /** Spoken text per language, e.g. "vänster fyra lång, hundra". */
  speech: Record<Lang, string>;
  /** Short text for the screen per language, e.g. "V4 lång · 100". */
  label: Record<Lang, string>;
  /** 1 = left, -1 = right (corners only; a chicane's first corner). */
  dir?: number;
  /** 1 = tightest, 6 = fastest, 7 = slight: flat out, but not at top speed on gravel (corners only). The tightest part, also when it tightens. */
  grade?: number;
  /** Smallest smoothed radius in metres, for estimating the approach speed. */
  radius?: number;
  /** Called together with the note before: a corner straight after a corner ("into"), a corner just over a crest or a hazard in the bend. */
  linked?: boolean;
}

/** Half the window (m) for measuring curvature. */
const WINDOW = 6;
/** Corners gentler than this (radius in m) count as straight. */
const STRAIGHT_R = 200;
/** Radius limits for grades 1..6. */
const GRADE_R = [20, 35, 55, 80, 120, STRAIGHT_R];
/** Bends gentler than a corner but tighter than this (m) are slight: at 200 km/h on gravel they need about 390 m. */
const SLIGHT_R = 450;
const MIN_TURN = 0.3;
/** A slight bend must turn at least this much (rad, about 8°) to be called. */
const MIN_SLIGHT_TURN = 0.14;
const MERGE_GAP = 12;
const LONG = 70;
/** A corner less than this (m) after the corner before follows straight on: "into" (about one corner in ten; 50 m chained a third of them). */
const INTO_GAP = 20;
/**
 * A corner straight into one the other way is a chicane, called as one by its first direction, when both fit in this length (m),
 * each turns this much (rad, about 23–80°: less is only a flick, more is a corner of its own) and the tighter is grade one or two.
 */
const CHICANE = { length: 70, minTurn: 0.4, maxTurn: 1.4, grade: 2 };
/** A corner starting less than this (m) after a crest is called with it ("crest, slight left"): it is hidden until the top. */
const OVER_CREST_GAP = 50;
/** A corner at least this long (m) whose tightest point is in its last third is called by its entry, "tightens into" the tightest grade. */
const TIGHTENS_MIN = 30;
const CREST_SPAN = 15;
const CREST_DROP = 0.5;
/** How close (m) to a surface change a crossing road must join for it to count as a junction. */
const JUNCTION_GAP = 15;

const WORDS = {
  sv: {
    left: 'vänster',
    right: 'höger',
    leftShort: 'V',
    rightShort: 'H',
    grades: ['', 'ett', 'två', 'tre', 'fyra', 'fem', 'sex'],
    slight: (dir: string) => `lätt ${dir}`,
    long: 'lång',
    tightens: 'nyper till',
    into: 'in i',
    chicane: 'chikan',
    crest: 'krön',
    bridge: 'bro',
    junction: 'korsning',
    finish: 'mål',
    surfaces: { gravel: 'grus', asphalt: 'asfalt', mud: 'lera', snow: 'snö', water: 'vatten' } as Record<SurfaceId, string>,
    distances: { 50: 'femtio', 100: 'hundra', 150: 'hundrafemtio', 200: 'tvåhundra', 250: 'tvåhundrafemtio', 300: 'trehundra' } as Record<number, string>,
  },
  en: {
    left: 'left',
    right: 'right',
    leftShort: 'L',
    rightShort: 'R',
    grades: ['', 'one', 'two', 'three', 'four', 'five', 'six'],
    slight: (dir: string) => `slight ${dir}`,
    long: 'long',
    tightens: 'tightens into',
    into: 'into',
    chicane: 'chicane',
    crest: 'crest',
    bridge: 'over bridge',
    junction: 'junction',
    finish: 'finish',
    surfaces: { gravel: 'gravel', asphalt: 'tarmac', mud: 'mud', snow: 'snow', water: 'water' } as Record<SurfaceId, string>,
    distances: { 50: 'fifty', 100: 'one hundred', 150: 'one fifty', 200: 'two hundred', 250: 'two fifty', 300: 'three hundred' } as Record<number, string>,
  },
};
/** The same note in both languages. */
const speak = (f: (w: (typeof WORDS)['sv']) => string): Record<Lang, string> => ({ sv: f(WORDS.sv), en: f(WORDS.en) });

/** A call as the co-driver could make it on a stage, to hear a voice with in the settings. */
export const SAMPLE_CALL = speak((w) => `${w.left} ${w.grades[5]}, ${w.into} ${w.right} ${w.grades[2]}, ${w.crest}, ${w.distances[100]}`);

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Derives notes from the stage geometry and map data: corners (and where they tighten), crests, bridges, surface changes, junctions and the finish. */
export function generateNotes(stage: Stage, startS: number, finishS: number): PaceNote[] {
  // The stage is sampled once per metre, so the sample index equals the distance.
  const n = stage.xs.length;
  const heading = (i: number) => {
    const a = Math.max(0, Math.min(n - 2, i));
    return Math.atan2(stage.xs[a + 1]! - stage.xs[a]!, stage.zs[a + 1]! - stage.zs[a]!);
  };
  // Curvature per metre; positive = left (heading increases towards +X).
  const k = new Float64Array(n);
  for (let i = 0; i < n; i++) k[i] = wrap(heading(i + WINDOW) - heading(i - WINDOW)) / (2 * WINDOW);

  const notes: PaceNote[] = [];

  // Corners: contiguous stretches with the same direction and a radius below r.
  const bends = (r: number) => {
    const groups: { a: number; b: number; dir: number; maxK: number }[] = [];
    for (let i = 0; i < n; i++) {
      const ki = Math.abs(k[i]!);
      if (ki < 1 / r) continue;
      const dir = Math.sign(k[i]!);
      const last = groups[groups.length - 1];
      if (last && last.dir === dir && i - last.b <= MERGE_GAP) (last.b = i), (last.maxK = Math.max(last.maxK, ki));
      else groups.push({ a: i, b: i, dir, maxK: ki });
    }
    return groups;
  };
  // Slight bends are found separately, so they never change the extent of a real corner, and only where no corner is called:
  // one may hold a short part tighter than a corner's radius that turns too little to be called itself.
  const junctions = stage.barriers.map((b) => Math.round(b.s));
  // Where the stage turns at a junction, the turn there is called on its own, "junction, right one": merged with the bend
  // before it, it was called by that bend's grade ("right six, tightens into one"), and with the one after, as long.
  const junctionTurns = junctions.filter((s) => Math.abs(wrap(heading(s + JUNCTION_LOOK) - heading(s - JUNCTION_LOOK))) > JUNCTION_TURN);
  const maxKOf = (a: number, b: number) => {
    let m = 0;
    for (let i = a; i <= b; i++) m = Math.max(m, Math.abs(k[i]!));
    return m;
  };
  // shortcut: splits at the first junction turn in a corner only; a corner holding two never occurs on the stages yet.
  const splitAtJunction = (g: { a: number; b: number; dir: number; maxK: number }) => {
    const js = junctionTurns.find((s) => s >= g.a - JUNCTION_LOOK && s <= g.b + JUNCTION_LOOK && Math.sign(wrap(heading(s + JUNCTION_LOOK) - heading(s - JUNCTION_LOOK))) === g.dir);
    if (js === undefined) return [{ ...g, junction: false }];
    // The junction's turn: out from its tightest point while the corner is at least half as tight or tighter than grade four,
    // so the bends either side keep their own grade, and whole when less than MERGE_GAP is left on a side.
    let t = Math.max(g.a, js - JUNCTION_LOOK);
    for (let i = t; i <= Math.min(g.b, js + JUNCTION_LOOK); i++) if (k[i]! * g.dir > k[t]! * g.dir) t = i;
    const edge = Math.min((k[t]! * g.dir) / 2, 1 / GRADE_R[3]!);
    let [ca, cb] = [t, t];
    while (ca > g.a && k[ca - 1]! * g.dir >= edge) ca--;
    while (cb < g.b && k[cb + 1]! * g.dir >= edge) cb++;
    if (ca - g.a < MERGE_GAP) ca = g.a;
    if (g.b - cb < MERGE_GAP) cb = g.b;
    return [
      [g.a, ca - 1],
      [ca, cb],
      [cb + 1, g.b],
    ]
      .filter(([a, b]) => b! >= a!)
      .map(([a, b]) => ({ a: a!, b: b!, dir: g.dir, maxK: maxKOf(a!, b!), junction: a === ca }));
  };
  /** Where a junction's turn is called, from and to (m). */
  const calledJunctions: [number, number][] = [];
  const corners = bends(STRAIGHT_R).flatMap(splitAtJunction).map((g) => ({ ...g, slight: false }));
  for (const { a, b, dir, maxK, slight, junction } of [...corners, ...bends(SLIGHT_R).map((g) => ({ ...g, slight: true, junction: false }))]) {
    if (slight && notes.some((x) => x.s <= b && x.end >= a)) continue;
    // A corner mostly past the finish is never driven at speed.
    if (a < startS || (a + b) / 2 > finishS) continue;
    const r = 1 / maxK;
    const turn = Math.abs(wrap(heading(b) - heading(a)));
    // A short bend too tight to be slight but turning too little to be a corner is called slight, not dropped.
    const grade = turn < MIN_TURN ? 7 : GRADE_R.findIndex((g) => r < g) + 1 || 7;
    if (turn < (grade === 7 ? MIN_SLIGHT_TURN : MIN_TURN)) continue;
    const long = grade < 7 && b - a > LONG;
    // The grade to turn in at, when the corner tightens: the tightest point lies in the last third and the first third is faster.
    let entry = grade;
    if (grade < 7 && b - a >= TIGHTENS_MIN) {
      const third = Math.floor((b - a) / 3);
      let tightest = a;
      for (let i = a; i <= b; i++) if (Math.abs(k[i]!) > Math.abs(k[tightest]!)) tightest = i;
      let entryK = 0;
      for (let i = a; i <= a + third; i++) entryK = Math.max(entryK, Math.abs(k[i]!));
      if (tightest > b - third) entry = GRADE_R.findIndex((g) => 1 / entryK < g) + 1 || 6;
    }
    const tightens = entry > grade;
    const called = junction && grade < 7;
    if (called) calledJunctions.push([a, b]);
    notes.push({
      kind: 'corner',
      s: a,
      end: b,
      dir,
      grade,
      radius: r,
      speech: speak((w) =>
        grade === 7 ? w.slight(dir > 0 ? w.left : w.right) : `${called ? `${w.junction}, ` : ''}${dir > 0 ? w.left : w.right} ${w.grades[entry]}${long ? ` ${w.long}` : ''}${tightens ? `, ${w.tightens} ${w.grades[grade]}` : ''}`,
      ),
      label: speak((w) => (grade === 7 ? w.slight(dir > 0 ? w.leftShort : w.rightShort) : `${called ? `${w.junction} ` : ''}${dir > 0 ? w.leftShort : w.rightShort}${entry}${tightens ? `›${grade}` : ''}${long ? ` ${w.long}` : ''}`)),
    });
  }

  // Crests: the road is clearly convex vertically.
  let lastCrest = -Infinity;
  for (let i = CREST_SPAN; i < n - CREST_SPAN; i++) {
    const drop = stage.ys[i - CREST_SPAN]! + stage.ys[i + CREST_SPAN]! - 2 * stage.ys[i]!;
    if (drop < -CREST_DROP && i - lastCrest > 40 && i > startS && i < finishS) {
      notes.push({ kind: 'crest', s: i - 5, end: i + 5, speech: speak((w) => w.crest), label: speak((w) => w.crest) });
      lastCrest = i;
    }
  }

  // Bridges over streams and railways: the road is narrow between the rails, and a crest often hides it.
  for (const lm of stage.landmarks) {
    if ((lm.kind !== 'bridge' && lm.kind !== 'railway') || lm.from < startS || lm.from > finishS) continue;
    notes.push({ kind: 'bridge', s: lm.from - 7, end: lm.from + 7, speech: speak((w) => w.bridge), label: speak((w) => w.bridge) });
  }

  // Surface changes; where a crossing road joins, the stage turns onto a new road at a junction, unless its turn said so already.
  for (let i = 1; i < n; i++) {
    if (stage.surfaces[i] === stage.surfaces[i - 1] || i < startS || i > finishS) continue;
    const surface = stage.surfaces[i]!;
    const atJunction = junctions.some((js) => Math.abs(js - i) < JUNCTION_GAP) && !calledJunctions.some(([a, b]) => i >= a - JUNCTION_GAP && i <= b + JUNCTION_GAP);
    notes.push({
      kind: 'surface',
      s: i,
      end: i,
      speech: speak((w) => (atJunction ? `${w.junction}, ${w.surfaces[surface]}` : w.surfaces[surface])),
      label: speak((w) => (atJunction ? `${w.junction} ${w.surfaces[surface]}` : w.surfaces[surface])),
    });
  }

  // A loop has no finish.
  if (Number.isFinite(finishS)) notes.push({ kind: 'finish', s: finishS, end: finishS, speech: speak((w) => w.finish), label: speak((w) => w.finish) });
  notes.sort((x, y) => x.s - y.s);

  // Two tight corners in one flick of the wheel leave no time for a call each: "chicane right", not "right four, into left one".
  const turnOf = (c: PaceNote) => Math.abs(wrap(heading(c.end) - heading(c.s)));
  for (let i = 0; i < notes.length - 1; i++) {
    const [a, b] = [notes[i]!, notes[i + 1]!];
    if (a.kind !== 'corner' || b.kind !== 'corner' || a.dir === b.dir || b.s - a.end >= INTO_GAP || b.end - a.s > CHICANE.length) continue;
    const grade = Math.min(a.grade!, b.grade!);
    if (grade > CHICANE.grade || [a, b].some((c) => turnOf(c) < CHICANE.minTurn || turnOf(c) > CHICANE.maxTurn)) continue;
    const junction = calledJunctions.some(([s]) => s === a.s || s === b.s);
    notes.splice(i, 2, {
      ...a,
      end: b.end,
      grade,
      radius: Math.min(a.radius!, b.radius!),
      speech: speak((w) => `${junction ? `${w.junction}, ` : ''}${w.chicane} ${a.dir! > 0 ? w.left : w.right}`),
      label: speak((w) => `${junction ? `${w.junction} ` : ''}${w.chicane} ${a.dir! > 0 ? w.leftShort : w.rightShort}`),
    });
  }

  // Warn once per landing, at the first stack. Keep the warning separate so a driver
  // starting partway through the bend still hears it before reaching the timber.
  for (const { stacks, side } of stage.def.landings ?? []) {
    if (!stacks.length) continue;
    const [s, length] = stacks[0]!;
    if (s < startS || s > finishS) continue;
    const left = side > 0;
    notes.push({
      kind: 'warning', s, end: s + length,
      speech: { sv: `Varning, hinder till ${left ? 'vänster' : 'höger'}`, en: `Caution, obstacle on the ${left ? 'left' : 'right'}` },
      label: { sv: left ? 'Hinder vänster' : 'Hinder höger', en: left ? 'Obstacle left' : 'Obstacle right' },
    });
  }
  if (stage.def.landings) notes.sort((a, b) => a.s - b.s);

  // Distance from where everything so far ends to the next note, rounded down to 50 m; a corner close after a corner comes "into" it,
  // and one just over a crest is called with the crest.
  let end = -Infinity;
  for (let i = 0; i < notes.length - 1; i++) {
    end = Math.max(end, notes[i]!.end);
    const next = notes[i + 1]!;
    const current = notes[i]!;
    if (next.kind === 'warning' && current.kind === 'corner' && next.s <= current.end) next.linked = true;
    // A warning in a bend does not break an 'into' between its two corners.
    const previous = current.kind === 'warning' && current.linked ? notes[i - 1]! : current;
    if (next.kind === 'corner' && previous.kind === 'corner' && next.s - end < INTO_GAP) {
      next.linked = true;
      for (const lang of ['sv', 'en'] as const) (next.speech[lang] = `${WORDS[lang].into} ${next.speech[lang]}`), (next.label[lang] = `» ${next.label[lang]}`);
    }
    if (next.kind === 'corner' && notes[i]!.kind === 'crest' && next.s - end < OVER_CREST_GAP) next.linked = true;
    const gap = Math.min(300, Math.floor((next.s - end) / 50) * 50);
    if (gap < 50) continue;
    for (const lang of ['sv', 'en'] as const) {
      notes[i]!.speech[lang] += `, ${WORDS[lang].distances[gap]}`;
      notes[i]!.label[lang] += ` · ${gap}`;
    }
  }
  return notes;
}

/** Keeps track of which notes the co-driver has called. */
export class NoteCaller {
  private next = 0;

  constructor(
    readonly notes: PaceNote[],
    private readonly gripAt?: (s: number) => number,
  ) {}

  /** The next note becomes the first one after s, e.g. after a restart or teleport. */
  seek(s: number) {
    this.next = this.notes.findIndex((n) => n.s > s);
    if (this.next < 0) this.next = this.notes.length;
  }

  /**
   * Notes to call now: about three seconds ahead (40–150 m), but five seconds ahead
   * (60–250 m) for tight corners (grade 1–2) that need long braking. Extend this up to 320 m when
   * the approach speed and available grip require more braking distance. Notes before a tight corner
   * are called together with it, so the order is kept, and a linked note (into, over a crest) is called with the one before.
   */
  update(s: number, speed: number): PaceNote[] {
    const lead = (n: PaceNote) => n.grade !== undefined && n.grade <= 2
      ? Math.min(250, Math.max(60, speed * 5))
      : Math.min(150, Math.max(40, speed * 3));
    // Do not extrapolate straight-line speed through a tighter bend already called.
    const previous = this.notes[this.next - 1];
    const approachingBend = previous?.radius && previous.grade !== 7 && previous.s > s;
    let last = this.next;
    for (let j = this.next; j < this.notes.length; j++) {
      const note = this.notes[j]!;
      const distance = note.s - s;
      if (distance > 320) break;
      let ahead = lead(note);
      if (this.gripAt && note.radius && note.grade !== 7 && !(approachingBend && previous.radius! <= note.radius)) {
        // v² = a*r at the bend. Allow some grip for steering during braking.
        const targetSquared = 9.81 * this.gripAt(note.s) * note.radius;
        if (speed * speed > targetSquared) {
          const decel = 0.85 * 9.81 * this.gripAt(s);
          const braking = (speed * speed - targetSquared) / (2 * decel);
          // Budget for speech and reaction, including notes that must be read first.
          const seconds = 3 + 0.8 * (j - this.next);
          ahead = Math.max(ahead, braking + speed * seconds);
        }
      }
      if (distance <= ahead) last = j + 1;
    }
    while (last > this.next && this.notes[last]?.linked) last++;
    const out = this.notes.slice(this.next, last);
    const first = out[0];
    // Speak a distance to the first feature only on a clear approach. Never change the stored
    // note: the distance is valid at call time, not on the HUD or on a later restart.
    if (this.gripAt && first?.kind === 'corner' && !first.linked && first.s - s >= 100 &&
        !this.notes.slice(0, this.next).some((n) => n.end > s)) {
      const metres = Math.round((first.s - s) / 10) * 10;
      // A sentence boundary gives the browser voice a stronger pause than the commas between calls.
      const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
      out[0] = { ...first, speech: {
        sv: `Om ${metres} meter. ${sentence(first.speech.sv)}`,
        en: `In ${metres} metres. ${sentence(first.speech.en)}`,
      } };
    }
    this.next = last;
    return out;
  }

  /** Called notes the car has not passed yet. */
  active(s: number): PaceNote[] {
    return this.notes.slice(0, this.next).filter((n) => n.end > s);
  }
}
