import { JUNCTION_LOOK, JUNCTION_TURN, type Stage } from './stage';
import type { SurfaceId } from './surfaces';

/** The languages of the notes, and of the UI (i18n.ts). */
export type Lang = 'sv' | 'en';

type NoteKind = 'corner' | 'crest' | 'jump' | 'bridge' | 'surface' | 'warning' | 'finish';

export interface PaceNote {
  kind: NoteKind;
  /** Where the note starts and ends along the stage (m). */
  s: number;
  end: number;
  /** Spoken text per language, e.g. "vänster fyra lång, hundra". */
  speech: Record<Lang, string>;
  /** The whole note as short text per language, e.g. "V4 lång · 100": the accessible name of its sign on the screen (noteSigns.ts). */
  label: Record<Lang, string>;
  /** 1 = left, -1 = right (a corner, a chicane's first corner or the side an obstacle is on). */
  dir?: number;
  /** 1 = tightest, 6 = fastest, 7 = slight: flat out, but not at top speed on gravel (corners only). The tightest part, also when it tightens. */
  grade?: number;
  /** The grade to turn in at, when the corner tightens into `grade`. */
  entry?: number;
  /** How much the corner turns in all (rad). */
  turn?: number;
  long?: boolean;
  chicane?: boolean;
  /** The corner or surface change is where the stage turns onto another road. */
  junction?: boolean;
  /** The surface the road changes to. */
  surface?: SurfaceId;
  /** Where to keep on the road over a crest or jump. */
  line?: Line;
  /** The corner follows straight on the corner before. */
  into?: boolean;
  /** Distance (m) from this note to the next, rounded down to 50 m; left out below 50. */
  gap?: number;
  /** Smallest smoothed radius in metres, for estimating the approach speed. */
  radius?: number;
  /** Where the minimum radius occurs. The bend may tighten after a crest. */
  tightestAt?: number;
  /** Called together with the note before: a corner straight after a corner ("into"), a corner just over a crest or a hazard in the bend. */
  linked?: boolean;
  /** Position and minimum squared speed (m²/s²) for a clear flight. */
  takeoff?: { at: number; speed2: number };
  /** A ripple below the crest threshold is silent unless it launches the car. */
  jumpOnly?: boolean;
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
// A sustained change of grade across 70 m distinguishes a crest from a short ripple.
const CREST_CONTEXT = 35;
const CREST_CONTEXT_DROP = 1.5;
const CREST_GAP = 60;
// Estimate clearance 12 m into free flight at a reference 100 km/h. Allow for
// suspension travel so a brief unloading of the wheels stays a crest.
const FLIGHT_DISTANCE = 12;
const REFERENCE_SPEED2 = (100 / 3.6) ** 2;
// Express the 20 cm reserve at 100 km/h as a fraction of ballistic drop.
// The same 12 m take less time at high speed, so a fixed reserve would
// miss lower, fast flights. Preserve the reference classification at 100.
const GRAVITY_TERM = 0.5 * 9.81 * FLIGHT_DISTANCE ** 2;
const RESERVE = 0.2;
const FLIGHT_TERM = GRAVITY_TERM + RESERVE * REFERENCE_SPEED2;
/** How close (m) to a surface change a crossing road must join for it to count as a junction. */
const JUNCTION_GAP = 15;

export const WORDS = {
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
    hairpin: 'hårnål',
    crest: 'krön',
    jump: 'hopp',
    hold: { left: 'håll vänster', middle: 'håll mitten', right: 'håll höger' },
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
    hairpin: 'hairpin',
    crest: 'crest',
    jump: 'jump',
    hold: { left: 'keep left', middle: 'keep middle', right: 'keep right' },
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

/** Derives notes from the stage geometry and map data: corners (and where they tighten), crests, jumps, bridges, surface changes, junctions and the finish. */
export function generateNotes(stage: Stage, startS: number, finishS: number, includeFastJumps = false): PaceNote[] {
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
    let tightest = a;
    for (let i = a; i <= b; i++) if (Math.abs(k[i]!) > Math.abs(k[tightest]!)) tightest = i;
    let entry = grade;
    if (grade < 7 && b - a >= TIGHTENS_MIN) {
      const third = Math.floor((b - a) / 3);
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
      entry: tightens ? entry : undefined,
      turn,
      long,
      junction: called,
      radius: r,
      tightestAt: tightest,
      speech: speak((w) =>
        grade === 7 ? w.slight(dir > 0 ? w.left : w.right) : `${called ? `${w.junction}, ` : ''}${dir > 0 ? w.left : w.right} ${w.grades[entry]}${long ? ` ${w.long}` : ''}${tightens ? `, ${w.tightens} ${w.grades[grade]}` : ''}`,
      ),
      label: speak((w) => (grade === 7 ? w.slight(dir > 0 ? w.leftShort : w.rightShort) : `${called ? `${w.junction} ` : ''}${dir > 0 ? w.leftShort : w.rightShort}${entry}${tightens ? `›${grade}` : ''}${long ? ` ${w.long}` : ''}`)),
    });
  }

  // Group adjacent convex samples into one feature. Keep the early warning
  // position for crests, but locate a jump at its strongest takeoff.
  const y = stage.ys;
  const drop = (i: number, span: number, heights = y) => 2 * heights[i]! - heights[i - span]! - heights[i + span]!;
  const summits: PaceNote[] = [];
  const launches: { at: number; rise: number }[] = [];
  let lastSummit: PaceNote | undefined;
  const stop = Math.min(finishS, n - CREST_SPAN);
  for (let i = Math.max(CREST_SPAN, Math.floor(startS) + 1); i < stop; i++) {
    if (drop(i, CREST_SPAN) <= CREST_DROP) continue;
    const first = i;
    let sustained = false;
    let confirmed = !stage.referenceYs;
    let rise = 0;
    let at = first;
    do {
      // Require a sustained bend in both surveys somewhere on this crest.
      // A predicted takeoff always uses the actual driven profile alone.
      if (i >= CREST_CONTEXT && i + CREST_CONTEXT < n) {
        if (drop(i, CREST_CONTEXT) > CREST_CONTEXT_DROP) sustained = true;
        if (!confirmed && drop(i, CREST_CONTEXT, stage.referenceYs) > CREST_CONTEXT_DROP) confirmed = true;
      }
      const slope = (y[i]! - y[i - 5]!) / 5;
      // Solve gap = slope * distance + height loss - g * distance² / (2 * speed²).
      const margin = y[i]! + slope * FLIGHT_DISTANCE - y[i + FLIGHT_DISTANCE]!;
      if (margin > rise) {
        rise = margin;
        at = i;
      }
      i++;
    } while (i < stop && drop(i, CREST_SPAN) > CREST_DROP);
    if (rise > 0) launches.push({ at, rise });
    // Preserve the reference survey for route generation and the order of ordinary notes.
    const kind = FLIGHT_TERM / rise < REFERENCE_SPEED2 ? 'jump' : 'crest';
    if (kind === 'crest' && (!sustained || !confirmed)) continue;
    const pos = kind === 'jump' ? at : first;
    if (lastSummit && pos - 5 - lastSummit.s < CREST_GAP) {
      if (kind !== 'jump' || lastSummit.kind === 'jump') continue;
      summits.pop();
    }
    const words = speak((w) => w[kind]);
    lastSummit = { kind, s: pos - 5, end: pos + 5, speech: words, label: { ...words } };
    summits.push(lastSummit);
  }
  // Two close lips (e.g. Åsjön) share the early call and the lower launch threshold.
  // Keep speed-only warnings out of corner linking and distance calculations.
  const extras: PaceNote[] = [];
  for (const { at, rise } of launches) {
    const near = (note: PaceNote) => Math.abs(note.s + 5 - at) < CREST_GAP;
    const crest = summits.find(near);
    // On unconfirmed ripples keep the full 20 cm reserve at every speed.
    if (!crest && (!includeFastJumps || rise <= RESERVE)) continue;
    const speed2 = crest ? FLIGHT_TERM / rise : GRAVITY_TERM / (rise - RESERVE);
    const summit = crest ?? extras.find(near);
    if (summit) {
      if (!summit.takeoff || speed2 < summit.takeoff.speed2) summit.takeoff = { at, speed2 };
    } else if (speed2 < (250 / 3.6) ** 2) {
      extras.push({
        kind: 'jump', s: at - 5, end: at + 5, takeoff: { at, speed2 }, jumpOnly: true,
        speech: speak((w) => w.jump), label: speak((w) => w.jump),
      });
    }
  }
  notes.push(...summits);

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
      surface,
      junction: atJunction,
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
      entry: undefined,
      long: false,
      chicane: true,
      junction,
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
      kind: 'warning', s, end: s + length, dir: side,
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
    if ((next.kind === 'warning' || next.kind === 'jump') && current.kind === 'corner' && next.s <= current.end) next.linked = true;
    // A warning in a bend does not break an 'into' between its two corners.
    const previous = current.kind === 'warning' && current.linked ? notes[i - 1]! : current;
    if (next.kind === 'corner' && previous.kind === 'corner' && next.s - end < INTO_GAP) {
      next.linked = next.into = true;
      for (const lang of ['sv', 'en'] as const) (next.speech[lang] = `${WORDS[lang].into} ${next.speech[lang]}`), (next.label[lang] = `» ${next.label[lang]}`);
    }
    if (next.kind === 'corner' && (current.kind === 'crest' || current.kind === 'jump') && next.s - end < OVER_CREST_GAP) next.linked = true;
    const gap = Math.min(300, Math.floor((next.s - end) / 50) * 50);
    if (gap < 50) continue;
    notes[i]!.gap = gap;
    for (const lang of ['sv', 'en'] as const) {
      notes[i]!.speech[lang] += `, ${WORDS[lang].distances[gap]}`;
      notes[i]!.label[lang] += ` · ${gap}`;
    }
  }
  if (!extras.length) return notes;
  const combined = notes.concat(extras).sort((a, b) => a.s - b.s);
  // An optional warning inserted inside a linked phrase must not split it.
  for (let i = combined.length - 2; i >= 0; i--) {
    if (combined[i]!.jumpOnly && combined[i + 1]!.linked) combined[i]!.linked = true;
  }
  return combined;
}

type Line = 'left' | 'middle' | 'right';
type Road = Pick<Stage, 'xs' | 'ys' | 'zs' | 'widths' | 'finish'>;

/** Positive lateral displacement is left in the direction of travel. */
function placement(road: Road, at: number, jump: boolean, speed2: number): Line | undefined {
  const { xs, ys, zs, widths } = road;
  const end = Math.min(Math.floor(road.finish), ys.length - 1);
  if (at < 6 || at + 12 > end) return;
  const sightTarget = Math.min(end, at + 30);
  if (!jump) {
    // From a driver's eye 45 m before the crest, is the road 30 m beyond it hidden?
    const from = Math.max(0, at - 45);
    const to = sightTarget;
    const eye = ys[from]! + 1.2;
    const slope = (ys[to]! - eye) / (to - from);
    let blind = false;
    for (let i = from + 1; i < to; i++) {
      if (ys[i]! > eye + slope * (i - from) + 0.1) {
        blind = true;
        break;
      }
    }
    if (!blind) return;
  }

  // At a jump continue the launch tangent until it meets the road again.
  // A crest uses the same initial lookahead, then checks the hidden road below.
  let target = at + FLIGHT_DISTANCE;
  if (jump) {
    const slope = (ys[at]! - ys[at - 5]!) / 5;
    while (target < Math.min(end, at + 80)) {
      const d = target - at;
      if (ys[at]! + slope * d - 4.905 * d * d / speed2 <= ys[target]!) break;
      target++;
    }
  }
  const dx = xs[at]! - xs[at - 6]!;
  const dz = zs[at]! - zs[at - 6]!;
  const length = Math.hypot(dx, dz);
  if (!length) return;
  const offset = (i: number) => ((xs[i]! - xs[at]!) * dz - (zs[i]! - zs[at]!) * dx) / length;
  const width = Math.min(widths[at]!, widths[target]!);
  if (width < 4) return 'middle';
  // If the road moves under the car, favour that side at takeoff. This
  // takes precedence over setting up on the outside of the next bend.
  const shift = offset(target);
  const tolerance = Math.max(0.5, width * 0.1);
  if (Math.abs(shift) >= tolerance) return shift > 0 ? 'left' : 'right';
  // Check the exit after landing, or the whole blind section for a crest.
  const limit = Math.min(end, target + 40);
  const exit = Math.min(end, target + 10);
  let through: number;
  if (jump) {
    // A bend starting at touchdown can still look straight 10 m later.
    // Follow it through the first 20 m before setting up for a later turn.
    through = Math.min(end, target + 20);
  } else {
    // The lip can be well before the summit. Follow the first significant
    // bend through the blind section before considering an outside setup.
    let summit = at;
    while (summit < limit && ys[summit + 1]! > ys[summit]!) summit++;
    through = Math.min(limit, Math.max(sightTarget, summit + FLIGHT_DISTANCE));
  }
  for (let i = exit; i <= through; i++) {
    const drift = offset(i);
    if (Math.abs(drift) >= 2 * tolerance) return drift > 0 ? 'left' : 'right';
  }
  for (let i = target + 15; i <= limit; i += 5) {
    const turn = offset(i) - shift;
    if (Math.abs(turn) > width / 2) return turn > 0 ? 'right' : 'left';
  }
  return 'middle';
}

export const CALL_RATE = 1.25;

// Estimate the slower reading so a fallback English voice has time too.
// At normal speed allow about 160 words/minute, longer for spoken distances.
export function speechSeconds(text: Record<Lang, string>): number {
  const duration = (phrase: string) => {
    let seconds = 0;
    for (const word of phrase.split(/\s+/)) {
      if (!word) continue;
      seconds += /^\d/.test(word) ? 0.9 : 0.38 + Math.max(0, word.length - 7) * 0.045;
      if (word.endsWith(',')) seconds += 0.2;
      if (word.endsWith('.')) seconds += 0.4;
    }
    return seconds / CALL_RATE;
  };
  return Math.max(duration(text.sv), duration(text.en));
}

/** Keeps track of which notes the co-driver has called. */
export class NoteCaller {
  private next = 0;
  private lastS = NaN;
  private lastSpeed2 = 0;
  private acceleration = 0;
  private readonly decisions = new Map<PaceNote, PaceNote>();

  constructor(
    readonly notes: PaceNote[],
    private readonly gripAt?: (s: number) => number,
    private readonly road?: Road,
  ) {}

  /** The next note becomes the first one after s, e.g. after a restart or teleport. */
  seek(s: number) {
    this.decisions.clear();
    this.lastS = NaN;
    this.acceleration = 0;
    this.next = this.notes.findIndex((n) => n.s > s);
    if (this.next < 0) this.next = this.notes.length;
  }

  private resolve(note: PaceNote, s: number, speed: number): PaceNote | null {
    const original = note.kind;
    if (!note.takeoff || (original !== 'jump' && original !== 'crest')) return note;
    const { at, speed2 } = note.takeoff;
    // Extrapolate only the next three seconds. A corner before the lip
    // limits speed by available grip, with room to accelerate after its exit.
    const distance = Math.min(Math.max(0, at - s), 3 * speed);
    let predicted = speed ** 2 + 2 * this.acceleration * distance;
    if (this.gripAt) {
      for (const bend of this.notes) {
        if (bend.s > at) break;
        const apex = bend.tightestAt ?? bend.s;
        if (!bend.radius || apex <= s || apex > at || bend.grade === 7) continue;
        // The driver may already be too close to brake to the ideal corner speed.
        const grip = 9.81 * this.gripAt(apex);
        const reachable = speed ** 2 - 2 * 0.85 * grip * (apex - s);
        const cornerSpeed2 = Math.max(grip * bend.radius, reachable);
        predicted = Math.min(predicted, cornerSpeed2 + 2 * Math.max(0, this.acceleration) * Math.max(0, at - bend.end));
      }
    }
    const kind = predicted > speed2 ? 'jump' : 'crest';
    if (kind === 'crest' && note.jumpOnly) return null;
    const line = this.road && placement(this.road, at, kind === 'jump', predicted);
    if (kind === original && !line) return note;
    const wording = (text: Record<Lang, string>, separator: string) => {
      const phrase = (lang: Lang) => {
        const w = WORDS[lang];
        return text[lang].replace(w[original], w[kind] + (line ? separator + w.hold[line] : ''));
      };
      return { sv: phrase('sv'), en: phrase('en') };
    };
    return { ...note, kind, line, speech: wording(note.speech, ', '), label: wording(note.label, ' · ') };
  }

  // The distance is valid only when spoken. Keep the HUD and stored notes unchanged.
  private approach(note: PaceNote, s: number): PaceNote {
    if (!this.gripAt || note.kind !== 'corner' || note.linked || note.s - s < 100 || this.active(s).length) return note;
    const metres = Math.round((note.s - s) / 10) * 10;
    const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
    return { ...note, speech: {
      sv: `Om ${metres} meter. ${sentence(note.speech.sv)}`,
      en: `In ${metres} metres. ${sentence(note.speech.en)}`,
    } };
  }

  /** Work backwards from each braking point, keeping the usual three/five second minimum lead. */
  update(s: number, speed: number, queuedSeconds = 0): PaceNote[] {
    // Estimate acceleration from Δv² = 2aΔs, smoothed over 15 m so gear
    // changes and individual frames have little influence on the forecast.
    const ds = s - this.lastS;
    if (ds > 0 && ds < 50) {
      const a = Math.max(-7, Math.min(5, (speed ** 2 - this.lastSpeed2) / (2 * ds)));
      this.acceleration += (a - this.acceleration) * (1 - Math.exp(-ds / 15));
    } else if (ds !== 0 || speed < 1) this.acceleration = 0;
    this.lastS = s;
    this.lastSpeed2 = speed ** 2;
    const lead = (n: PaceNote) => n.grade !== undefined && n.grade <= 2
      ? Math.min(250, Math.max(60, speed * 5))
      : Math.min(150, Math.max(40, speed * 3));
    // Do not extrapolate straight-line speed through a tighter bend already called.
    let previousIndex = this.next - 1;
    while (this.notes[previousIndex]?.jumpOnly) previousIndex--;
    const previous = this.notes[previousIndex];
    const approachingBend = previous?.radius && previous.grade !== 7 && previous.s > s;
    let last = this.next;
    const preview: (PaceNote | null)[] = [];
    let spoken = queuedSeconds;
    let hasSpeech = false;
    for (let j = this.next; j < this.notes.length; j++) {
      const original = this.notes[j]!;
      const distance = original.s - s;
      const linked = last === j && j > this.next && original.linked;
      // Keep the normal search local so a dense stretch cannot pull in ever
      // more unrelated calls. Allow the first instruction and its linked
      // turns to need more than 320 m on a fast approach.
      if (distance > 320 && j > this.next && !original.linked) break;
      const note = this.resolve(original, s, speed);
      const call = note && !hasSpeech ? this.approach(note, s) : note;
      if (call) {
        // Include the pause at each join and leave 1.5 s after the last word to react.
        spoken += (hasSpeech ? 0.2 / CALL_RATE : 0) + speechSeconds(call.speech);
        hasSpeech = true;
      }
      preview.push(call);
      let braking = 0;
      if (this.gripAt && note?.radius && note.grade !== 7 && !(approachingBend && previous.radius! <= note.radius)) {
        // v² = a*r at the bend. Allow some grip for steering during braking.
        const targetSquared = 9.81 * this.gripAt(note.s) * note.radius;
        if (speed * speed > targetSquared) {
          const decel = 0.85 * 9.81 * this.gripAt(s);
          braking = (speed * speed - targetSquared) / (2 * decel);
        }
      }
      const required = note ? braking + speed * Math.max(3, spoken + 1.5) : 0;
      const ahead = Math.max(lead(original), required);
      if (distance <= ahead || linked) last = j + 1;
    }
    // Forecasts for later crests may still change. Freeze only the ones actually called.
    const out: PaceNote[] = [];
    for (let i = this.next; i < last; i++) {
      const note = preview[i - this.next];
      if (!note) continue;
      if (note.takeoff) this.decisions.set(this.notes[i]!, note);
      out.push(note);
    }
    this.next = last;
    return out;
  }

  /** Called notes the car has not passed yet. */
  active(s: number): PaceNote[] {
    const visible: PaceNote[] = [];
    for (let i = 0; i < this.next; i++) {
      const note = this.notes[i]!;
      if (note.end <= s) continue;
      const shown = this.decisions.get(note) ?? (note.jumpOnly ? null : note);
      if (shown) visible.push(shown);
    }
    return visible;
  }
}
