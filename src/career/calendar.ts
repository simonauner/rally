/** The championship browser reads a single class. A suggestion never changes the saved difficulty or career. */
import type { CareerState } from "../account/protocol";
import { TIERS, type Tier } from "./career";
import { entryTiers } from "./carClass";
import {
  bestPlace, CHAMPIONSHIPS, DIFFICULTIES, finishedCount, tierUnlocked, withWin, wonDifficulties,
} from "./championship";

export const goals = ["unplayed", "rematch", "higher"] as const;
export type CalendarFilter = "all" | typeof goals[number];

export function calendarEntries(career: CareerState, tier: Tier) {
  return CHAMPIONSHIPS.map(def => {
    const open = entryTiers(career, def).includes(tier);
    const wins = wonDifficulties(career, def, tier);
    const highest = [...DIFFICULTIES].reverse().find(d => wins.includes(d));
    const next = highest && DIFFICULTIES[DIFFICULTIES.indexOf(highest) + 1];
    const place = bestPlace(career, def, tier);
    // The history can lose older placings. The finish counter and wins last beyond it.
    const finished = !!place || finishedCount(career, def, tier).driven > 0;
    const goal: typeof goals[number] | undefined = !open ? undefined
      : highest ? (next ? "higher" : undefined) : finished ? "rematch" : "unplayed";
    return { def, open, highest, next, place, goal };
  });
}

export type CalendarEntry = ReturnType<typeof calendarEntries>[number];

/** Use the actual entry rules, including classes reached by building a car. */
export function winPreview(career: CareerState, tier: Tier, entry: CalendarEntry, entries: CalendarEntry[]) {
  const after = withWin(career, entry.def, tier);
  const nextTier = TIERS[TIERS.indexOf(tier) + 1];
  const opensClass = nextTier !== undefined && !tierUnlocked(career, nextTier) && tierUnlocked(after, nextTier);
  const rallies = entries.filter(row => !row.open && entryTiers(after, row.def).includes(tier));
  return { opensClass, rallies };
}
