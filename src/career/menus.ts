/** The career menus: overview with daily bonus, garage with upgrades, and car dealer. */

import type { CareerState, HistoryEntry } from "../account/protocol";
import { caughtUp, syncAvailable } from "../account/sync";
import { devUnlock } from "../dev";
import { testCarSpecs, type PickOptions, type Showroom } from "../carSelect";
import { decimal, locale, ordinal, t, tn } from "../i18n";
import { applause, backItem, coins, stepValue, LOCK_ICON, fitMaps, moveClick, setHeroImage, showMenu, type MenuOptions } from "../menu";
import { showToast } from "../toast";
import { confetti } from "../confetti";
import { CHAMPIONSHIP_IMAGES, carImage, classImage, stageBackdrop } from "../images";
import { flyMap } from "../mapFlight";
import { basicSpecs } from "../physics/specs";
import { CARS, type CarModel, type Sponsor } from "../physics/params";
import { drawLogo } from "../render/logos";
import { surfaceShares, stageByName, type StageDef } from "../physics/stage";
import { championshipStageTitle, factTile, stageGroups, stagesOpen, stageMapHtml, WREATH, showStagePage, stagePreviewHtml, warmStage, warmWhenIdle, unlockedStageCount } from "../stageMenu";
import { calendarEntries, goals, winPreview, type CalendarEntry, type CalendarFilter } from "./calendar";
import { championshipPreview, rallyMark } from "./championshipPreview";
import { flushPending, GHOST_CHOICES, ghostChoice, leads, setGhostChoice } from "../board";
import { boardKey } from "./board";
import { GHOST_LABELS, stageLeaderboard, weatherLabel, weathersOf } from "../boardMenu";
import { rollWeather, WEATHER_SLOWDOWN, type Weather } from "../physics/weather";
import type { TyreType } from "../physics/surfaces";
import { forcedWeather, stageLights, pickTyre } from "../tyreMenu";
import { startBeams } from "../beams";
import {
  awaitsFirstCar,
  carriesDeals,
  mainBonus,
  mainOn,
  buyCar,
  SERVICE,
  WORKSHOP_RATE,
  serviceBill,
  settleService,
  isWorks,
  HANDBRAKE_NOTICE,
  ownsPart,
  CAR_PRICES,
  claimDailyBonus,
  formatMoney,
  levelOf,
  localDay,
  logged,
  FINISH_PRIZE,
  MEDALS,
  currentCarName,
  levelsOf,
  fittedLevels,
  prizeFor,
  stageTargets,
  STAGE_TARGETS,
  TIER_PRIZE,
  tierInfo,
  tierLabel,
  tierOf,
  TIERS,
  type Tier,
  type Quote,
  offeredParts,
  type BuyResult,
} from "./career";
import {
  lengthHeading,
  afterLeg,
  CHAMPIONSHIPS,
  championshipById,
  enteredEvent,
  championshipPrize,
  difficultyOf,
  carUnlocked,
  championshipUnlocked,
  TIER_WINS,
  tierHint,
  wonTiers,
  hasWon,
  REPEAT_PRIZE,
  tierUnlocked,
  tierWins,
  unlockHint,
  withWin,
  withFinish,
  finishedCount,
  wonDifficulties,
  DIFFICULTIES,
  STANDARD_DIFFICULTIES,
  historyDifficulty,
  legWeather,
  newProgress,
  newUnlocks,
  raceTier,
  raceRivals,
  championshipKm,
  championshipMedals,
  bodyBill,
  partCosts,
  repairCost,
  repairPart,
  repairQuotes,
  type RepairPart,
  type CarDamage,
  type ChampionshipDef,
  type Difficulty,
  type ChampionshipProgress,
  type Unlocks,
} from "./championship";
import { escapeHtml } from "../keybinds";
import { accountFor } from "./ledger";
import { isCup } from "./cupDefs";
import { MASTERS } from "./mastersDef";
import { celebrateQualification, finishMasters, MASTERS_QUALIFIED, MASTERS_TROPHY, qualification } from "./masters";
import { mastersEnding } from "./mastersEnding";
import { mastersTrophy } from "./mastersMenu";
import { finishCup } from "./cups";
import { cupReward, specialMenu, specialTitle } from "./cupMenu";
import type { Invitation } from "../account/invitation";
import { invite, pending, TESTS } from "./invitations";
import { challengeFinish, currentChallenge, offerChallenge, refreshChallenge, challengePrize } from "./challenges";
import { challengeMenu, invitations, challengeTitle } from "./challengeMenu";
import { invitationMenu, markInvitation, noticeStatus } from "./invitationMenu";
import { finishFacts, recordFinish, retireEntry } from "./logbook";
import { decider, finishHeadline, finishStory, gapSeconds, type FinishStory } from "./drama";
import { eventStage, hasServiceBefore, legBrief, rulesOf, scoreEvent, type EventStanding } from "./eventRules";
import { RIVAL_COUNT, standings } from "./rivals";
import { rematchHeadline } from "./rivalView";
import { DIFFICULTY_LABEL, settings } from "../settings";
import { firstTimeChip, formatTime, lampStatus } from "../hud";
import { loadRecord } from "../records";
import { STAGE_LENGTHS } from "../physics/real/lengths";
import {
  ACHIEVEMENTS,
  achievementById,
  addedDamage,
  catchUp,
  championshipEvent,
  guideStep,
  recordChampionship,
  recordRun,
  unlockAll,
  withCount,
  type Award,
  type ChampionshipEvent,
  type Count,
  type RunEvent,
} from "./achievements";
import { DEAL_FINISHES, DEAL_WINS, dealLevel, declineOffer, endDeal, finishesLeft, mainOffers, partsGain, replacedBy, signDeal, sponsorOffers, winCount, withOffers } from "./deals";
import { companyOf, mainSponsor, partners, rateOf, type Company } from "./sponsors";
import { carLevel, ELITE_RIMS, LEVEL_DECOR, LEVEL_RIMS, levelProgress, levelRewards, levelSales, statsOf, topLevel } from "./levels";
import {
  isRacing,
  loadCareer,
  watchCareer,
  loadChampionship,
  loadCalendarTier,
  saveCalendarTier,
  loadNew,
  saveNew,
  saveChampionship,
  saveUnlocks,
  takeStartMoney,
  takeUnlocks,
} from "./store";
import { byLine, cash, commit, countUp, line, list, modelIn, nameOf, nextReward, ownedModels, percent, raceModel, poor, priceHtml } from "./menuParts";
import { showLogbook } from "./logbookMenu";
import { TABS } from "./garageTexts";
import { workshop } from "./garageMenu";
import { carClass, builtTiers, entryTiers, raceSpec } from "./carClass";
import { classOf, classMove } from "./classChoice";
import { suggestClass, tellMoved } from "./classMenu";
import type { RaceSpec } from "./garage";
import { dealerQuote } from "./purchase";
import { equipment, factoryLoan, loanModel, type DealerOrigin, type DealerReturn } from "./testDrive";

function garageGift(name: string) {
  const label = LEVEL_DECOR.some((d) => d.name === name) ? t("Ny dekor", "New decal")
    : LEVEL_RIMS.some((r) => r.name === name) ? t("Nya fälgar", "New rims")
    : t("Ny lackfärg", "New paint colour");
  return `${label}: ${tn(name).toLocaleLowerCase(locale)}`;
}

/** What a car can now wear for the levels it climbed. A works car only gets the rims. */
function levelGifts({ car, from, level }: Extract<Award, { kind: "level" }>) {
  const levels = Array.from({ length: level - from }, (_, i) => from + 1 + i);
  const garage = isWorks(car)
    ? LEVEL_RIMS.filter((r) => !r.metal && levels.includes(r.level)).map((r) => r.name)
    : levels.flatMap((l) => levelRewards(car, l));
  const sales = isWorks(car) ? [] : levels.flatMap(levelSales);
  return [
    { label: t("Du har fått", "You’ve received"), names: garage, format: garageGift },
    { label: t("Kan nu köpas", "Now for sale"), names: sales, format: tn },
  ].filter((group) => group.names.length);
}

/** Two crossed sprigs. Each pointed leaf folds along a curved central vein. */
const laurelSprig = `<path d="M17 79 Q9 73 0 70 A70 70 0 0 1 -49.5 -49.5" fill="none" stroke="#dc9d20" stroke-width="2.5"/>
  ${Array.from({ length: 10 }, (_, i) => {
    const leaf = (angle: number, size: number) => `<g transform="rotate(${angle}) scale(${size})">
      <path d="M0 0 Q-10 -13 -33 0 Q-12 10 0 0"/>
      <path fill="#fff1a0" d="M0 0 Q-10 -13 -33 0 Q-14 -4 0 0"/>
    </g>`;
    return `<g transform="rotate(${9 + i * 14}) translate(0 70)">
      ${i === 9 ? leaf(14, 1) : leaf(-30, 1 - i * .025) + leaf(48, .85 - i * .02)}
    </g>`;
  }).join("")}`;
const levelWreath = `<svg viewBox="-100 -100 200 200" aria-hidden="true">${laurelSprig}<g transform="scale(-1 1)">${laurelSprig}</g></svg>`;

/** Between a championship stage and its standings, including the final stage. */
async function celebrateLevels(awards: Award[]) {
  for (const award of awards) {
    if (award.kind !== "level") continue;
    const gifts = levelGifts(award).map(({ label, names, format }) => factTile(label, names.map((name) => format(name)).join("<br>")));
    const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const done = showMenu({
      title: t("Ny nivå!", "Level up!"),
      subtitle: award.car,
      side: true,
      hero: true,
      body: `<div class="placing level-up">
        <div class="level-wreath">${levelWreath}
          <span>${t("Nivå", "Level")}<b>${award.level}</b></span>
        </div>
        <div class="prize"><small>${t("Nivåbonus", "Level bonus")}</small><b>+${formatMoney(award.prize)}</b></div>
      </div>${gifts.length ? `<div class="facts">${gifts.join("")}</div>` : ""}`,
      items: [{ label: t("Fortsätt", "Continue"), value: 0 }],
    });
    coins();
    if (motion) {
      confetti(3);
      countUp(0, award.prize, (amount) => `+${amount}`, "#menu .level-up .prize b");
    }
    await done;
  }
}

/** The notices for what a career earned: each car's new level, and the achievements, one by one or, when many come at once, together. */
function awardNotices(awards: Award[]): Notice[] {
  const notices: Notice[] = awards
    .filter((a) => a.kind === "level")
    .map((a) => ({
      html: `${t(`${a.car} nådde nivå ${a.level}!`, `The ${a.car} reached level ${a.level}!`)} <span class="ahead">+${formatMoney(a.prize)}</span>${levelGifts(a).map(({ label, names }) => ` ${label}: ${list(names)}.`).join("")}`,
      garage: a.car,
    }));
  const met = awards.flatMap((a) => (a.kind === "achievement" ? (achievementById(a.id) ?? []) : []));
  const prize = met.reduce((sum, a) => sum + a.prize, 0);
  if (met.length > 2)
    notices.push({ html: `${t(`Du har låst upp ${met.length} prestationer!`, `You have unlocked ${met.length} achievements!`)} <span class="ahead">+${formatMoney(prize)}</span>`, achievements: true });
  else
    for (const a of met)
      notices.push({ html: `${t("Prestation upplåst", "Achievement unlocked")}: <b>${tn(a.name)}</b> <span class="ahead">+${formatMoney(a.prize)}</span>`, achievements: true });
  return notices;
}

/** Marks the achievements just unlocked as new, for their Ny badge in the list. */
function markNew(awards: Award[]) {
  const ids = awards.flatMap((a) => (a.kind === "achievement" ? [a.id] : []));
  if (ids.length) saveNew("achievements", [...new Set([...loadNew("achievements"), ...ids])]);
}

/** Notices waiting for the finish screen, so they don't cover the clock while the car rolls out; null = shown at once. */
let held: string[] | null = null;

/** Holds the notices of what a run earned until releaseNotices, e.g. from the finish line to the finish screen. */
export function holdNotices() {
  held ??= [];
}

/** Shows the notices held since holdNotices, and the ones after at once. */
export function releaseNotices() {
  const waiting = held ?? [];
  held = null;
  for (const html of waiting) showToast(html);
}

/** Saves a career that earned awards. */
function saveAwards(career: CareerState, awards: Award[]) {
  commit(career);
  markNew(awards);
}

/** What a run earned besides its prize, as lines on the finish screen; many achievements at once share a line, with their names under it. */
function awardLines(awards: Award[]) {
  const names = awards.flatMap((a) => (a.kind === "achievement" ? [tn(achievementById(a.id)?.name ?? "")] : []));
  return `${awardNotices(awards).map((n) => `<div class="note-line">${n.html}</div>`).join("")}${names.length > 2 ? `<div class="count">${names.join(" · ")}</div>` : ""}`;
}

/** Saves a career that earned awards and shows them as notices; without a Visa button, since the career menu isn't there. */
function commitAwards(career: CareerState, awards: Award[]) {
  saveAwards(career, awards);
  for (const n of awardNotices(awards)) {
    if (held) held.push(n.html);
    else showToast(n.html);
  }
}

/** Saves a career changed from `before`, with the levels and achievements the change earned, and shows them. */
export function commitEarned(before: CareerState, after: CareerState) {
  const { career, awards } = unlockAll(before, after);
  commitAwards(career, awards);
}

/** The career after a finished run, and a finished championship with it, with the levels and achievements they earned. */
function afterRun(career: CareerState, run: RunEvent, champ?: ChampionshipEvent) {
  const driven = recordRun(career, run);
  return unlockAll(career, champ ? recordChampionship(driven, champ) : driven, champ);
}

/**
 * A run outside the career (the weekly challenge or Party), and optionally a counter to raise: adds experience to the
 * car and shows what it earned. Only once synced, since saving on top of an old career would replace a newer one.
 */
export async function recordOutside(run: RunEvent | null, count?: Count) {
  if (devUnlock || !(await caughtUp())) return;
  const career = loadCareer().career;
  const after = count ? withCount(career, count) : career;
  const { career: next, awards } = run ? afterRun(after, run) : unlockAll(career, after);
  commitAwards(next, awards);
}

type Pick = (
  models: CarModel[],
  opts?: PickOptions,
) => Promise<CarModel | null>;
/** Opens the service tent after a stage, with the car and its damage. */
/** The car in a room behind the menus: the service tent after `stage`, or without one the garage. */
type ShowCar = (model: CarModel, damage: CarDamage | null, stage?: StageDef) => Showroom;

const classLabel = (tier: number) => `${t("Klass", "Class")} ${tier}`;
const legOf = (leg: number, of: number) => t(`etapp ${leg + 1} av ${of}`, `stage ${leg + 1} of ${of}`);

/** The way to the first finished stage, over the career menu until it is driven: a tick on what is done, an arrow and "Nu" on what is next. */
function guide(step: 1 | 2 | 3 | null) {
  if (!step || devUnlock) return "";
  const steps = [t("Köp en bil", "Buy a car"), t("Välj tävling", "Choose a competition"), t("Kör första etappen", "Drive the first stage")];
  const state = (n: number) => (n < step ? t("✓ Klart", "✓ Done") : n === step ? t("▶ Nu", "▶ Now") : `${n}`);
  return `<ol class="guide" aria-label="${t("Vägen till första etappen", "The way to the first stage")}">${steps.map((s, i) => `<li${i + 1 === step ? ' aria-current="step"' : ""}><div><small>${state(i + 1)}</small><b>${s}</b></div></li>`).join("")}</ol>`;
}

/** The championship in progress and how far it has come, on the rows that lead to it; null without one. */
export function ongoingLeg() {
  const p = loadChampionship();
  const def = p && championshipById(p.id);
  return p && def ? `${tn(def.name)}, ${legOf(p.leg, def.legs.length)}` : null;
}

const buyMessage = (
  result: BuyResult,
  price: number | undefined,
  done: string,
) =>
  result === "poor"
    ? `<div class="behind">${poor(price ?? 0)}</div>`
    : typeof result === "object"
      ? done
      : "";

type TestDrive = { loan: DealerReturn; model: CarModel };

/** What to drive: car, stage, (for championships) the progress, and the weather and tyres. */
export interface Launch {
  invitation?: Invitation;
  model: CarModel;
  /** The car as entered: what it drives as, and the class its time counts in. */
  spec: RaceSpec;
  stage: StageDef;
  championship: ChampionshipProgress | null;
  weather: Weather;
  tyre: TyreType;
}

/** The next stage of a championship in progress, with the car as it was entered, or null. */
export function resumeChampionship(): Omit<Launch, "weather" | "tyre"> | null {
  const p = loadChampionship();
  const stage = p && eventStage(enteredEvent(p), p.leg);
  const model = p?.spec && raceModel(p.spec);
  return p?.spec && stage && model ? { model, spec: p.spec, stage, championship: p } : null;
}

type Abort = "abort" | "stay";
/**
 * Confirms retiring from the championship. The car is repaired for free, but there is no prize money. `ask` shows the
 * choices on the page the question was opened from, so what is behind them stays.
 */
export async function confirmAbort(ask: (choices: { subtitle: string; items: MenuOptions<Abort>["items"]; cancel: Abort }) => Promise<Abort>): Promise<boolean> {
  const id = loadChampionship()?.id ?? "";
  const cup = isCup(id);
  const final = id === MASTERS.id;
  const c = await ask({
    subtitle: final ? t("Avbryta finalen?", "Retire from the final?") : cup ? t("Avbryta cupen?", "Retire from the cup?") : t("Avbryta mästerskapet?", "Retire from the championship?"),
    items: [
      { label: final ? t("Fortsätt finalen", "Continue the final") : cup ? t("Fortsätt cupen", "Continue the cup") : t("Fortsätt mästerskapet", "Continue the championship"), value: "stay" },
      {
        label: t("Avbryt och laga bilen gratis", "Retire and repair the car for free"),
        note: final ? t("Inget resultat. Du kan starta om från första etappen.", "No result. You can retry from stage one.") : cup ? t("Du får inget cupresultat.", "You get no cup result.") : t("Du får inga prispengar för mästerskapet.", "You get no prize money for the championship."),
        value: "abort",
      },
    ],
    cancel: "stay",
  });
  if (c === "abort") {
    const p = loadChampionship();
    if (p && p.id !== MASTERS.id && !isCup(p.id)) commit(retireEntry(loadCareer().career, p));
    saveChampionship(null);
  }
  return c === "abort";
}

/**
 * A notice in the career menu (HTML). Its Visa button leads to the championship in its class, to a new class among the
 * classes, to the first of the cars at the dealer, to a car in the garage, to the achievements, sponsors or a factory test.
 */
interface Notice {
  html: string;
  champ?: ChampionshipDef;
  tier?: Tier;
  cars?: string[];
  garage?: string;
  achievements?: true;
  sponsors?: true;
  invitation?: true;
  masters?: true;
}

/** Two to ten as the first word of a sentence; digits beyond that. */
const countWord = (n: number) =>
  t(["Två", "Tre", "Fyra", "Fem", "Sex", "Sju", "Åtta", "Nio", "Tio"], ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"])[n - 2] ?? String(n);

/** The notices after a championship or factory test: what the win unlocked, and the prize money. */
function noticesOf(u: Unlocks, prize: number): Notice[] {
  const champs = u.championships.flatMap((id) => championshipById(id) ?? []);
  const notices: Notice[] = [];
  // Class 1 goes without saying; with several classes at once, no single one fits the notice.
  const k = u.openedIn.length === 1 && u.openedIn[0] !== 1 ? u.openedIn[0] : undefined;
  const inClass = k ? t(` i klass ${k}`, ` in class ${k}`) : "";
  if (champs.length === 1)
    notices.push({ html: t(`Mästerskapet ${tn(champs[0]!.name)} är nu upplåst${inClass}!`, `The ${tn(champs[0]!.name)} championship is now unlocked${inClass}!`), champ: champs[0] });
  else if (champs.length)
    notices.push({ html: t(`${countWord(champs.length)} nya mästerskap är nu upplåsta${inClass}!`, `${countWord(champs.length)} new championships are now unlocked${inClass}!`), champ: champs[0] });
  for (const k of u.tiers) notices.push({ html: t(`${tierLabel(k)} är nu upplåst!`, `${tierLabel(k)} is now unlocked!`), tier: k });
  if (u.cars.length === 1) notices.push({ html: t(`Bilen ${u.cars[0]} är nu upplåst!`, `The ${u.cars[0]} is now unlocked!`), cars: u.cars });
  else if (u.cars.length)
    notices.push({ html: t(`${countWord(u.cars.length)} nya bilar är nu upplåsta!`, `${countWord(u.cars.length)} new cars are now unlocked!`), cars: u.cars });
  for (const name of u.rims ?? []) notices.push({ html: t(`${tn(name)} är nu upplåsta för alla dina bilar!`, `${tn(name)} are now unlocked for all your cars!`), garage: Object.keys(loadCareer().career.garage)[0] });
  if (prize > 0) notices.push({ html: t(`Du har fått ${formatMoney(prize)} i prispengar till kassan!`, `You have won ${formatMoney(prize)} in prize money, added to your cash!`) });
  return notices;
}

/**
 * The career main menu. Hands out the daily bonus the first time each day, once synced. Returns what to
 * drive, or null if the player backs out. With `gained` (e.g. prize money from a finished championship)
 * and the daily bonus, the cash counts up from the old amount, with a coin sound, the first time the menu is shown.
 */
export async function careerMenu(
  pick: Pick,
  showCar: ShowCar,
  photos: Photos,
  gained = 0,
  resume = false,
  returning?: DealerReturn,
  returnToTest = false,
): Promise<Launch | TestDrive | null> {
  // Back from a page, the tab it was opened from.
  let last: string | undefined;
  const visitDealer = async (cars: string[] = [], back?: DealerReturn) => {
    const first = awaitsFirstCar(loadCareer().career);
    const next = await dealer(pick, cars, back?.origin, back);
    if (next && "loan" in next) return next;
    if (next && "champ" in next) {
      const launch = await championshipMenu(loadCareer().career, pick, showCar, photos, next.champ, next.tier);
      if (launch) return launch;
    } else if (next) await garage(pick, next.garage);
    if (first && !awaitsFirstCar(loadCareer().career)) last = "champ";
  };
  // A track visit tears down the showroom. Reopen it before the career overview can run its daily rewards.
  if (returning) {
    const { origin } = returning;
    last = origin.page;
    const launch = await visitDealer([], returning);
    if (launch) return launch;
    if (origin.page === "ladder") {
      const drive = await ladder(pick, undefined, origin.car);
      if (drive) return drive;
    } else if (origin.page === "champ") {
      const def = championshipById(origin.id);
      const current = loadCareer().career;
      if (def && !loadChampionship() && entryTiers(current, def).includes(origin.tier)) {
        rememberTier(origin.tier);
        const tier = carsIn(current, origin.tier).length ? origin.tier : undefined;
        const launch = await championshipMenu(current, pick, showCar, photos, def, tier);
        if (launch) return launch;
      }
    }
  }
  if (returnToTest) {
    last = "special";
    const launch = await invitationMenu();
    if (launch) return launch;
  }
  const due = claimDailyBonus(loadCareer().career, localDay()).bonus > 0;
  // Without the account's latest career the bonus waits for a later visit.
  const synced = due && (await caughtUp());
  // Read after the sync, which may have brought a newer career.
  let career = loadCareer().career;
  const invited = offerChallenge(refreshChallenge(invite(career)));
  if (invited !== career) commit((career = invited));
  const bonus = synced ? claimDailyBonus(career, localDay()) : { career, bonus: 0 };
  let message = "";
  if (bonus.bonus > 0) {
    career = bonus.career;
    commit(career);
    message = `${t("Dagens besök", "Today's visit")}: <span class="ahead">+${formatMoney(bonus.bonus)}</span>`;
  }
  // Levels and achievements the career already meets, e.g. from before they existed. Saved only once synced, like the bonus.
  let caught = catchUp(career);
  if (caught.awards.length && (synced || (await caughtUp()))) {
    caught = catchUp(loadCareer().career);
    if (caught.awards.length) {
      career = caught.career;
      commit(career);
      markNew(caught.awards);
    }
  } else caught = { career, awards: [] };
  const calls: Notice[] = [];
  if (!loadChampionship() && Object.keys(career.garage).length && !career.specialClaims?.includes(MASTERS_QUALIFIED) &&
      qualification(career).qualified && (synced || await caughtUp())) {
    const current = loadCareer().career;
    const qualified = celebrateQualification(current);
    if (qualified !== current) {
      commit((career = qualified));
      calls.push({ html: t("Du är klar för Mästarfinalen! Tio etapper väntar under Specialtävlingar.", "You qualified for the Masters Final! Ten stages await in Special events."), masters: true });
      confetti();
    }
  }
  // Told once per account: seeing it is a change to the career, so it waits for a sync like the rest.
  if (career.notices && (await caughtUp())) {
    const { notices, ...told } = loadCareer().career;
    if (notices) commit((career = told));
    if (notices?.includes(HANDBRAKE_NOTICE)) {
      const braked = Object.keys(told.garage).find((car) => ownsPart(told, car, "handbrake1") && ownsPart(told, car, "hydrohandbrake1"));
      calls.push({ html: t("En bil har nu bara en handbroms monterad åt gången. Den hydrauliska (+40 %) sitter på; tillsammans gav de två +68 %. Du äger båda.", "A car now has one handbrake fitted at a time. The hydraulic one (+40%) is on; together the two gave +68%. You own both."), garage: braked });
    }
  }
  // The offers the wins since the last time have brought; the main sponsors' is worth a reminder after each championship.
  if (withOffers(career) !== career && (await caughtUp())) {
    const before = loadCareer().career;
    career = withOffers(before);
    // The draws are saved also when no one called.
    if (career !== before) commit(career);
    const had = sponsorOffers(before);
    const fresh = sponsorOffers(career).filter((c) => !had.includes(c));
    // A career with wins from before the deals: one notice, which also says where the parts' decals went.
    if (fresh.length && !before.sponsors && gained === 0) calls.push({ html: t("Företag betalar nu för att synas på din bil, i stället för dekalerna från delarna. Du har avtal att välja!", "Companies now pay to be seen on your car, in place of the decals from its parts. You have deals to choose!"), sponsors: true });
    else for (const list of byKind(before, fresh)) if (list.length) calls.push({ html: callers(before, list), sponsors: true });
  }
  if (gained > 0 && mainOffers(career).length) calls.push({ html: t("Du kan välja en huvudsponsor.", "You can choose a main sponsor."), sponsors: true });
  const earned = caught.awards.reduce((sum, a) => sum + a.prize, 0);
  let countFrom = career.money - gained - bonus.bonus - earned;
  // Shown with this menu, where their Visa buttons leave from; those still up when the player moves on come back with it.
  let notices = [...noticesOf(takeUnlocks(), gained), ...awardNotices(caught.awards), ...calls];
  // Straight from the main menu to the championship in progress; Back from it is this menu.
  if (resume && loadChampionship()) {
    const launch = await ongoingMenu(showCar);
    if (launch) return launch;
    last = "champ";
  }
  for (;;) {
    // Purchases have already counted down and jingled; here only income counts up.
    countFrom = Math.min(countFrom, career.money);
    const ongoing = loadChampionship();
    const inCup = ongoing && isCup(ongoing.id);
    const inFinal = ongoing?.id === MASTERS.id;
    // A new career starts without a car, and the last one can be sold: then there is only the dealer.
    const noCar = Object.keys(career.garage).length === 0;
    const firstCar = awaitsFirstCar(career);
    // Visa on a notice closes the menu with the notice's place in the list.
    let leave!: (notice: string) => void;
    const left = new Promise<string>((r) => (leave = r));
    const offers = invitations(career);
    const unread = offers.filter(o => o.badge);
    const featured = unread[0] ?? offers[0];
    const specialItems = featured || (!ongoing && !noCar) ? [{
      label: specialTitle(), value: "special", image: featured?.image ?? carImage("Ljung 1600 S"),
      note: offers.length ? offers.map(o => o.title + " · " + o.detail).join("<br>")
        : t("Tävla med olika byggen och samla unika priser. Cuperna har egna resultat.", "Race different builds and collect unique prizes. Cups have their own results."),
      badge: unread.length ? String(unread.length) : undefined,
    }] : [];
    const fresh = unread.filter(o => o.value === "factory"
      ? !noticeStatus(career.invitation!.id) : noticeStatus("challenge") !== String(career.challenge!.issued));
    if (!offers.length || fresh.length) notices = notices.filter(n => !n.invitation);
    if (fresh.length) {
      const first = fresh[0]!;
      const html = fresh.length > 1 ? t("Du har två nya inbjudningar.", "You have two new invitations.")
        : first.value === "factory" ? t(`${first.title.split(" ")[0]} bjuder in dig till ett fabrikstest.`, `${first.title.split(" ")[0]} invites you to a factory test.`)
        : t(`Ny inbjudan · ${first.label}`, `New invitation · ${first.label}`);
      notices.unshift({ html, invitation: true });
      for (const item of fresh) {
        if (item.value === "factory") markInvitation(career.invitation!.id, "shown");
        else markInvitation("challenge", `${career.challenge!.issued}`);
      }
    }
    const toasts = notices.map((n, i) => showToast(n.html, n.champ || n.tier || n.cars || n.garage !== undefined || n.achievements || n.sponsors || n.invitation || n.masters ? { label: t("Visa", "Show"), run: () => leave(`notice ${i}`) } : undefined));
    const snapshot = career;
    const owned = Object.keys(career.garage).map(tierOf);
    const carTier = owned.length ? (Math.max(...owned) as Tier) : 1;
    const recommendation = !ongoing && !noCar ? careerSuggestion(career) : undefined;
    const champsWon = CHAMPIONSHIPS.filter((ch) => wonTiers(career, ch).length).length;
    const gotAchievements = ACHIEVEMENTS.filter((a) => career.achievements?.[a.id]).length;
    const dealerTitle = t("Bilhandlare", "Car dealer");
    const dealerItem = {
      // A new driver's only choice says it all on its button.
      title: firstCar ? "" : dealerTitle,
      label: firstCar ? t("Välj din första bil", "Choose your first car") : dealerTitle,
      note: firstCar ? undefined : t("Fler bilar, i varje klass du har låst upp.", "More cars, in every class you have unlocked."),
      // A class up from your best car: what there is to buy next.
      image: classImage(noCar ? 1 : Math.min(TIERS.length, carTier + 1)),
      value: "dealer",
    };
    // As the championship list: the tab's picture over the whole screen, what it is under the heading, its count at the bottom right.
    const menu = showMenu<string>({
      title: firstCar ? t("Kom igång med din karriär", "Get your career started") : t("Karriär", "Career"),
      // The starting money is handed out at the dealer, and the first day's bonus with it.
      subtitle: firstCar ? undefined : cash(formatMoney(countFrom)),
      side: true,
      hero: true,
      body: guide(guideStep(career, !!ongoing)) + (firstCar ? "" : message) || undefined,
      items: noCar
        ? [dealerItem, ...specialItems, backItem("back")]
        : [
            {
              label: inFinal ? t("Fortsätt finalen", "Continue the final") : inCup ? t("Fortsätt cupen", "Continue the cup") : t("Mästerskap", "Championships"),
              title: recommendation ? "" : undefined,
              note: recommendation?.html ?? (inFinal || inCup ? ongoing.car : `${t(
                "Flera etapper i följd där skadorna följer med och lagas för pengar, men prispengarna är större.",
                "Several stages in a row where the damage carries over and costs money to repair, but the prize money is bigger.",
              )}${trophyCabinet(career) ?? ""}`),
              detail: ongoing
                ? `${t("Pågår", "In progress")}: ${ongoingLeg()}`
                : champsWon ? `${champsWon}/${CHAMPIONSHIPS.length} ${t("vunna", "won")}` : undefined,
              progress: ongoing || !champsWon ? undefined : champsWon / CHAMPIONSHIPS.length,
              image: inFinal || inCup ? carImage(ongoing.car) : CHAMPIONSHIP_IMAGES[ongoing?.id ?? recommendation?.id ?? CHAMPIONSHIPS[0]!.id],
              value: "champ",
            },
            ...specialItems,
            {
              label: t("Enstaka lopp", "Single stage"),
              note: singleStageAbout(),
              detail: `${unlockedStageCount(career)} ${t("etapper upplåsta", "stages unlocked")}`,
              image: CHAMPIONSHIP_IMAGES.myrkullarallyt,
              value: "stage",
            },
            {
              label: t("Garage", "Garage"),
              note: garageCards(career),
              title: `Garage · ${owned.length} ${t(owned.length === 1 ? "bil" : "bilar", owned.length === 1 ? "car" : "cars")}`,
              image: classImage(carTier),
              value: "garage",
            },
            dealerItem,
            {
              label: t("Sponsorer", "Sponsors"),
              note: t("Avtal som sänker priset på delar och service, mot att namnet syns på dina bilar.", "Deals that cut the price of parts and service, for a name on your cars."),
              detail: sponsorsDetail(career),
              image: SPONSORS_IMAGE,
              badge: sponsorDecisions(career) ? String(sponsorDecisions(career)) : undefined,
              value: "sponsors",
            },
            {
              label: t("Klasser", "Classes"),
              note: `${t(`Vinn ${TIER_WINS} mästerskap i en klass för att låsa upp nästa.`, `Win ${TIER_WINS} championships in a class to unlock the next.`)}<div class="class-chips">${TIERS.map((k) =>
                tierUnlocked(career, k)
                  ? `<span class="class-chip open">${t("Klass", "Class")} ${k} ${t("upplåst", "unlocked")}</span>`
                  : `<span class="class-chip locked">${LOCK_ICON}${t("Klass", "Class")} ${k} ${t("låst", "locked")}</span>`,
              ).join("")}</div>`,
              // The top class, the goal.
              image: classImage(TIERS.length),
              value: "ladder",
            },
            {
              label: t("Prestationer", "Achievements"),
              note: t("Mål att jaga, med pengar för varje.", "Goals to chase, with money for each."),
              detail: achievementsDetail(career),
              progress: gotAchievements / ACHIEVEMENTS.length,
              image: ACHIEVEMENTS_IMAGE,
              value: "achievements",
            },
            {
              label: t("Historik", "History"),
              note: t("Allt du har kört och köpt, senast först.", "Everything you have driven and bought, newest first."),
              detail: career.history?.length ? `${career.history.length} ${t("händelser", career.history.length === 1 ? "event" : "events")}` : undefined,
              image: HISTORY_IMAGE,
              value: "history",
            },
            // Dev server only: every kind of notice at once, to try them without winning a championship.
            ...(import.meta.env.DEV ? [{ label: t("Visa toast", "Show toast"), detail: "dev", value: "toast" }, { label: t("Profiler", "Profiles"), detail: "dev", value: "profiles" }] : []),
            backItem("back"),
          ],
      initial: last,
      cancel: "back",
      until: left,
      onSelect: (tab) => {
        if (tab === "garage") fillCards(photos, snapshot);
      },
    });
    // The tab's contents are replaced on hover. Listen on the panel that stays in place.
    let selectedCar: string | undefined;
    let selectedChamp: ChampionshipDef | null = null;
    let selectedTier: Tier | undefined;
    document.querySelector("#menu .hero-info")?.addEventListener("click", (event) => {
      const car = (event.target as Element).closest<HTMLElement>("[data-garage-car]")?.dataset.garageCar;
      if (car && career.garage[car]) {
        selectedCar = car;
        leave("garage");
      }
      const compartment = (event.target as Element).closest<HTMLElement>("[data-trophy]");
      if (compartment) {
        selectedChamp = championshipById(compartment.dataset.trophy!);
        // Open the calendar in the trophy shelf’s class.
        selectedTier = Number(compartment.dataset.tier) as Tier;
        leave("champ");
      }
    });
    if (countFrom !== career.money && !firstCar) {
      coins();
      countUp(countFrom, career.money);
    }
    countFrom = career.money;
    const c = await menu;
    last = c;
    // The notice whose Visa closed the menu, if one did.
    const via = c.startsWith("notice ") ? notices[Number(c.slice(7))] : undefined;
    notices = notices.filter((_, i) => toasts[i]!());
    if (import.meta.env.DEV && c === "profiles") await (await import("../devProfiles")).profileMenu();
    if (c === "toast") {
      saveNew("championships", ["vinterrallyt", "tallmoklassikern", "ljunghedsrallyt", "israllyt"]);
      saveNew("cars", ["Kvarn 240 Turbo", "Kaze 1.8 R", "Bayern 3 Sport"]);
      notices = [
        ...noticesOf({ championships: ["ljunghedsrallyt"], openedIn: [2], tiers: [], cars: [] }, 0),
        ...noticesOf({ championships: ["vinterrallyt", "forsrallyt"], openedIn: [1, 2], tiers: [2], cars: ["Kvarn 240 Turbo", "Kaze 1.8 R", "Bayern 3 Sport"], rims: ["Hoshiblå fälgar"] }, 75000),
        ...awardNotices([{ kind: "level", car: Object.keys(career.garage)[0] ?? "Kvarn 240 GL", from: 2, level: 3, prize: 1500 }, { kind: "achievement", id: "clean-1", prize: 1000 }]),
        ...awardNotices(ACHIEVEMENTS.slice(0, 7).map((a) => ({ kind: "achievement", id: a.id, prize: a.prize }))),
      ];
    }
    message = "";
    if (c === "back") return null;
    if (c === "special" || via?.invitation || via?.masters) {
      last = "special";
      notices = notices.filter((n) => !n.invitation);
      let focus: "factory" | "challenge" | "masters" | undefined = via?.masters ? "masters" : undefined;
      for (;;) {
        const selected = await specialMenu(invitations, focus);
        if (!selected) break;
        if (typeof selected === "string") focus = selected;
        const next = selected === "factory" ? await invitationMenu()
          : selected === "challenge" ? await challengeMenu() : selected;
        if (next && "event" in next) {
          const now = loadCareer().career;
          const v = next.terms;
          const eligible = entryTiers(now, next.event).find(k =>
            (v.id !== "rival" || k === v.tier) && carsIn(now, k).some(car => !("car" in v) || car === v.car));
          const launch = await championshipMenu(now, pick, showCar, photos, next.event, eligible);
          if (launch) return launch;
        } else if (next && "dealer" in next) {
          const launch = await visitDealer([next.dealer]);
          if (launch) return launch;
        } else if (next) return next;
      }
    }
    if (c === "stage") {
      const launch = await singleStageMenu(showCar, photos);
      if (launch) return launch;
    }
    if (c === "champ" || via?.champ) {
      const launch = ongoing
        ? await ongoingMenu(showCar)
        : await championshipMenu(career, pick, showCar, photos, selectedChamp ?? via?.champ, selectedTier);
      if (launch) return launch;
    }
    if (c === "history") await history(career);
    if (c === "achievements" || via?.achievements) await achievements();
    if (c === "sponsors" || via?.sponsors) await sponsors(showCar);
    if (via?.garage) await garage(pick, via.garage);
    if (c === "ladder" || via?.tier) {
      const drive = await ladder(pick, via?.tier);
      if (drive) return drive;
    }
    if (c === "garage") await garage(pick, selectedCar);
    if (c === "dealer" || via?.cars) {
      const launch = await visitDealer(via?.cars);
      if (launch) return launch;
    }
    career = loadCareer().career;
    const refreshed = refreshChallenge(career);
    if (refreshed !== career) commit((career = refreshed));
  }
}

/** What a single stage is, on its tab in the career menu and over its list of rallies. */
let lastSingleTier: Tier | undefined;
const singleTitle = (free: boolean) => free ? t("Fri körning", "Free drive") : t("Enstaka lopp", "Single stage");

function stageResult(stage: StageDef, tier: Tier, free: boolean) {
  const best = loadRecord(stage, tier);
  if (free) {
    const status = best ? formatTime(best.time) : t("Okörd", "Unplayed");
    const html = `<div class="entry-results"><div><h3>${t("Personbästa", "Personal best")}</h3>
      <div class="stage-best">${status}</div>${escapeHtml(best?.car ?? "")}</div>
      <div><h3>${t("Fri körning", "Free drive")}</h3>${t("Kör mot klockan utan prispengar.", "Race the clock without prize money.")}</div></div>`;
    return { status, html, played: !!best, gold: false, timed: false };
  }
  const targets = stageTargets(stage.name, tier);
  const medal = best && targets ? targets.findIndex(limit => best.time <= limit) : -1;
  const status = best ? [medal >= 0 ? tn(MEDALS[medal]!.name) : "", formatTime(best.time)].filter(Boolean).join(" · ") : t("Okörd", "Unplayed");
  const rows: [string, string, number][] = targets ? [
    ...MEDALS.map((m, i): [string, string, number] => [trophy(i + 1).replace(/aria-label="[^"]*"/, `aria-label="${tn(m.name)}"`), formatTime(targets[i]!), m.prize * TIER_PRIZE[tier]]),
    [FLAG, "", FINISH_PRIZE * TIER_PRIZE[tier]],
  ] : [];
  const card = prizeCard(rows, best && medal < 0 ? 3 : medal);
  const html = `<div class="entry-results">
    <div><h3>${t("Medaljtider och priser", "Medal times and prizes")}</h3>${card}</div>
    <div><h3>${t("Personbästa", "Personal best")}</h3><div class="stage-best">${best ? formatTime(best.time) : "—"}</div>
    ${best ? escapeHtml(best.car ?? "") : t("Okörd", "Unplayed")}</div></div>`;
  return { status, html, played: !!best, gold: medal === 0, timed: !!targets };
}

function singlePreview(stage: StageDef, champ: ChampionshipDef, tier: Tier, extra: string) {
  return `<div class="rally-preview" data-event="${stage.name}"><strong>${tn(champ.name)} · ${t("Klass", "Class")} ${tier}</strong>
    <h2>${tn(stage.name)}</h2><div class="route-facts">${stagePreviewHtml(stage, false)}</div>${extra}</div>`;
}

// Factory builds use the same class calculation as the record saved after the run.
const stockClass = (name: string) => carClass(name, levelsOf(name, { fitted: {} }));
const stockCars = (tier: Tier) => CARS.map(nameOf).filter(name => stockClass(name).tier === tier);

function drivingFilters() {
  const groups = [
    { key: "surface", label: t("Underlag", "Surface"), options: [
      [tn("Grus"), (s: StageDef) => !!surfaceShares(s).gravel],
      [tn("Asfalt"), (s: StageDef) => !!surfaceShares(s).asphalt],
      [tn("Snö"), (s: StageDef) => !!surfaceShares(s).snow],
    ] },
    { key: "length", label: t("Längd", "Length"), options: [
      ["< 5 km", (s: StageDef) => STAGE_LENGTHS[s.name]! < 5000],
      ["5–10 km", (s: StageDef) => STAGE_LENGTHS[s.name]! >= 5000 && STAGE_LENGTHS[s.name]! < 10000],
      ["10+ km", (s: StageDef) => STAGE_LENGTHS[s.name]! >= 10000],
    ] },
    { key: "light", label: t("Ljus", "Light"), options: [
      [t("Dag", "Day"), (s: StageDef) => !s.light || s.light === "day"],
      [t("Gryning", "Dawn"), (s: StageDef) => s.light === "dawn"],
      [t("Skymning", "Dusk"), (s: StageDef) => s.light === "dusk"],
      [t("Natt", "Night"), (s: StageDef) => s.light === "night"],
    ] },
  ] as const;
  return groups.map(g => ({ ...g, index: -1 }));
}

/** Free drive shares the calendar and car cards, with factory cars and no career transactions. */
export async function singleStageMenu(showCar: ShowCar | null, photos: Photos): Promise<Launch | null> {
  const free = !showCar;
  const conditions = drivingFilters();
  let emptyFocus = "all";
  const filters = ["all", "new", "gold", "best"] as const;
  const labels = { all: t("Alla", "All"), new: t("Okörda", "Unplayed"), gold: t("Saknar guld", "Missing gold"), best: t("Personbästa", "Personal bests") };
  let filter: typeof filters[number] = "all";
  const scroll = { top: 0 };
  let last: string | undefined;
  if (!free) void flushPending();
  const owned = builtTiers(loadCareer().career);
  const preferred = lastSingleTier ?? lastTier;
  let tier: Tier = free ? 1 : owned.has(preferred) ? preferred : TIERS.find(k => owned.has(k)) ?? 1;
  const groups = stageGroups();
  for (;;) {
    const { career } = loadCareer();
    const built = free ? new Set(TIERS.filter(k => stockCars(k).length)) : builtTiers(career);
    const needsCar = t("Du behöver en bil i denna klass.", "You need a car in this class.");
    const led = leads();
    const entries = groups.flatMap(({ c, legs }) => legs.map(name => {
      const stage = stageByName(name)!;
      return { stage, c, open: stagesOpen(career, c), ...stageResult(stage, tier, free) };
    }));
    const matches = (row: typeof entries[number], key: typeof filter) => key === "all" ||
      row.open && (key === "new" ? !row.played : key === "gold" ? row.timed && !row.gold : row.played);
    const shown = entries.filter(row => free
      ? conditions.every(g => g.index < 0 || g.options[g.index]![1](row.stage))
      : matches(row, filter));
    const action = (id: string, label: string) => `<button data-keys="action" data-stage="${id}"><span>${label}</span></button>`;
    let choose!: (id: string) => void;
    const until = new Promise<string>(resolve => { choose = resolve; });
    const menu: Promise<string | Tier> = showMenu<string | Tier>({
      title: singleTitle(free), side: true, hero: true, calendar: true, scroll, until,
      heroImage: shown.length ? undefined : classImage(tier),
      onSelect: id => warmWhenIdle(shown.find(row => row.open && row.stage.name === id)?.stage),
      items: [
        ...TIERS.map((k, i) => ({
          heading: i ? undefined : t("Klass", "Class"), label: `${t("Klass", "Class")} ${k}`,
          title: tierLabel(k), value: k, chosen: k === tier, locked: !built.has(k) && !tierUnlocked(career, k),
          note: built.has(k) ? tierInfo(k) : tierUnlocked(career, k) ? needsCar : tierHint(career, k),
        })),
        ...(free ? [
          { heading: t("Filter", "Filter"), label: t("Alla", "All"), value: "all", chosen: conditions.every(g => g.index < 0),
            note: t("Visa alla etapper.", "Show all stages.") },
          ...conditions.map(g => ({
            label: (g.options[g.index]?.[0] ?? g.label) + " ›", value: g.key, chosen: g.index >= 0,
            title: g.label, note: t("Tryck för att växla. Alla nollställer filtren.", "Press to cycle. All clears the filters.") +
              (shown.length ? "" : `<p>${t("Inga träffar.", "No matches.")} ${action("all", t("Visa alla", "Show all"))}</p>`),
          })),
        ] : filters.map((key, i) => {
          const count = entries.filter(row => matches(row, key)).length;
          return {
            heading: i ? undefined : t("Filter", "Filter"),
            label: labels[key] + (i ? ` <small>${count}</small>` : ""), value: key, chosen: key === filter,
            title: labels[key], note: count ? singleStageAbout() : `${t("Inga träffar.", "No matches.")} ${action("all", t("Visa alla", "Show all"))}`,
          };
        })),
        ...shown.map(({ stage, c, open, status, html }, i) => {
          const key = free ? null : boardKey(stage, tier);
          const image = stageBackdrop(stage.name);
          const buttons = (built.has(tier) ? action(stage.name, t("Välj bil →", "Choose car →")) : needsCar) +
            (syncAvailable && key ? action("board:" + stage.name, t("Topplista", "Leaderboard")) : "");
          return {
            heading: shown[i - 1]?.c !== c ? tn(c.name) : undefined,
            label: `<img alt="" loading="lazy" src="${image}"><b>${tn(stage.name)}</b><small>${open ? (key && led.has(key) ? WREATH : "") + status : t("Låst", "Locked")}</small>`,
            value: stage.name, image, locked: !open, title: "",
            note: singlePreview(stage, c, tier, open ? `${html}<p class="rally-actions">${buttons}</p>` : `<p>${unlockHint(career, c, 1)}</p>`),
          };
        }),
        backItem(""),
      ],
      initial: last ?? shown.find(row => row.open)?.stage.name ?? (free ? shown[0]?.stage.name ?? emptyFocus : filter), cancel: "",
    });
    document.querySelector("#menu .calendar .hero-info")!.addEventListener("click", event => {
      const id = (event.target as Element).closest("button")?.dataset.stage;
      if (id) choose(id);
    });
    const id = await menu;
    if (!id) return null;
    const group = free && conditions.find(g => g.key === id);
    if (group) {
      group.index = group.index + 1 === group.options.length ? -1 : group.index + 1;
      last = undefined;
      emptyFocus = group.key;
      scroll.top = 0;
      continue;
    }
    const key = filters.find(f => f === id);
    if (typeof id === "number" || key) {
      if (typeof id === "number") {
        tier = id;
        if (!free) lastSingleTier = id;
      } else if (key) {
        filter = key;
        if (free) conditions.forEach(g => { g.index = -1; });
      }
      last = undefined;
      scroll.top = 0;
      continue;
    }
    last = id.replace(/^board:/, "");
    const row = shown.find(r => r.stage.name === last);
    if (!row?.open) continue;
    if (id.startsWith("board:") || (!built.has(tier) && syncAvailable)) await stageLeaderboard(row.stage, tier);
    else if (!built.has(tier)) showToast(needsCar);
    else {
      const launch = await singleSetup(row.stage, row.c, tier, showCar, photos);
      if (launch) return launch;
    }
  }
}

/** Only the player's builds, or the stock starter car before the first purchase. */
export async function testTrackMenu(photos: Photos): Promise<CarModel | null> {
  const { career } = loadCareer();
  const owned = ownedModels(career);
  const models = new Map((owned.length ? owned : [CARS[0]!]).map(m => [nameOf(m), m]));
  const cars = [...models.keys()].map(name => ({
    name, ...(owned.length ? classOf(career, name) : stockClass(name)),
  }));
  let selected = cars[0]!;
  let focus = cars.length === 1 ? "drive" : selected.name;
  const title = tn("Testbana");
  const specs = t("Specifikationer", "Specifications");
  for (;;) {
    const model = models.get(selected.name)!;
    const params = model.make();
    const hp = Math.round(basicSpecs(params).powerKw * 1.36);
    const layout = {
      title, side: true, hero: true, calendar: "stage" as const, heroImage: carImage(selected.name),
      body: `<div class="rally-preview" data-event="${selected.name}">
        <strong>${classLabel(selected.tier)} · ${selected.points} ${t("poäng", "points")}</strong><h2>${selected.name}</h2>
        <div class="route-facts"><div class="facts">
          ${factTile(t("Motoreffekt", "Power"), `${hp} ${t("hk", "hp")}`)}
          ${factTile(t("Vikt", "Weight"), `${Math.round(params.mass).toLocaleString(locale)} kg`)}
          ${factTile(t("Drivning", "Drivetrain"), params.frontShare === 0 ? "RWD" : params.frontShare === 1 ? "FWD" : "4WD")}
        </div></div>
        <p>${t("← Raksträcka med gupp och hopp", "← Straight with bumps and jumps")}<br>
        ${t("Slinga med alla underlag →", "Loop with every surface →")}</p></div>`,
    };
    const menu = showMenu<string>({
      ...layout, still: focus === "specs" || (cars.length > 1 && focus === "drive"),
      items: [
        ...cars.map(({ name, points }, i) => ({
          heading: i ? undefined : owned.length ? t("Välj bil", "Choose car") : t("Lånebil", "Loan car"),
          label: carCardHtml(name, `${points} ${t("poäng", "points")}`),
          garageCar: name, chosen: name === selected.name, value: name,
        })),
        { label: t("Kör →", "Drive →"), value: "drive" },
        { label: specs, value: "specs" },
        backItem("back"),
      ],
      initial: focus, cancel: "back",
    });
    photos(document.querySelector("#menu .garage-fleet")!, models);
    const choice = await menu;
    if (choice === "back") return null;
    if (choice === "drive") return model;
    if (choice === "specs") {
      await showMenu({
        ...layout, still: true,
        itemsIntro: `<div class="track-specs"><h3>${specs}</h3>${testCarSpecs(model)}</div>`,
        items: [backItem(false)], cancel: false,
      });
      focus = "specs";
    } else {
      selected = cars.find(c => c.name === choice)!;
      focus = "drive";
    }
  }
}

async function singleSetup(stage: StageDef, champ: ChampionshipDef, tier: Tier, showCar: ShowCar | null, photos: Photos): Promise<Launch | null> {
  const free = !showCar;
  const forced = forcedWeather();
  let choice: Weather | undefined = forced;
  let weather = choice ?? rollWeather(stage, Math.random());
  let car: string | undefined;
  let focus: string | undefined;
  warmStage(stage);
  for (;;) {
    const { career } = loadCareer();
    const cars = free ? stockCars(tier) : carsIn(career, tier);
    if (!cars.length) return null;
    if (!car || !cars.includes(car)) car = cars[0]!;
    let dir = 1;
    const turn = (d: -1 | 1) => { dir = d; };
    const next = <V>(values: readonly V[], value: V) => values[(values.indexOf(value) + dir + values.length) % values.length]!;
    const menu = showMenu<string>({
      title: singleTitle(free), side: true, hero: true, still: !!focus, calendar: "stage", heroImage: stageBackdrop(stage.name),
      body: singlePreview(stage, champ, tier, stageMapHtml(stage, weather)),
      items: [
        ...cars.map((name, i) => ({
          heading: i ? undefined : cars.length === 1 ? t("Din bil", "Your car") : t("Välj bil", "Choose car"),
          label: carCardHtml(name, `${(free ? stockClass(name) : classOf(career, name)).points} ${t("poäng", "points")}`),
          garageCar: name, chosen: name === car, value: name,
        })),
        { label: t("Väder", "Weather"), detail: stepValue((choice ? "" : t("Slumpat · ", "Random · ")) + weatherLabel(stage, weather)), value: "weather", step: turn },
        { label: t("Spökbil", "Ghost"), detail: stepValue(GHOST_LABELS[ghostChoice()]), value: "ghost", step: turn },
        { label: t("Bilinställningar →", "Car setup →"), value: "setup" },
        backItem("back"),
      ],
      initial: focus ?? (cars.length > 1 ? car : "setup"), cancel: "back",
    });
    if (free) photos(document.querySelector("#menu .garage-fleet")!, new Map(CARS.map(m => [nameOf(m), m])));
    else fillCards(photos, career);
    const id = await menu;
    if (!id || id === "back") return null;
    focus = id;
    if (cars.includes(id)) {
      car = id;
      focus = "weather";
    } else if (id === "weather") {
      choice = forced ?? next([undefined, ...weathersOf(stage)], choice);
      weather = choice ?? rollWeather(stage, Math.random());
    } else if (id === "ghost") setGhostChoice(next(GHOST_CHOICES, ghostChoice()));
    else if (id === "setup") {
      const name = car;
      if (!showCar) {
        const model = CARS.find(m => nameOf(m) === name)!;
        const tyre = await pickTyre(stage, weather, model);
        if (!tyre) continue;
        return { model, spec: raceSpec(name, levelsOf(name, { fitted: {} })), stage, championship: null, weather, tyre };
      }
      if (classMove(career, name)) {
        await inGarage(showCar, name, (room, show) => tellMoved(name, room, show));
        if (!carsIn(loadCareer().career, tier).includes(name)) return null;
      }
      const current = loadCareer().career;
      const selected = ownedModels(current).find(m => nameOf(m) === name);
      if (!selected || classOf(current, name).tier !== tier) return null;
      const frozen = isRacing(name) ? fittedLevels(current, name) : undefined;
      const tyre = await pickTyre(stage, weather, selected, true, 0, null, null, frozen);
      if (!tyre) continue;
      // Read the final settings after the same preparation screen used by championship stages.
      const spec = raceSpec(name, fittedLevels(loadCareer().career, name));
      const model = raceModel(spec);
      if (!model || spec.tier !== tier) return null;
      return { model, spec, stage, championship: null, weather, tyre };
    }
  }
}

const singleStageAbout = () => t("Prispengar efter tid, och bilen lagas gratis efteråt.", "Prize money by time, and the car is repaired for free afterwards.");

/** The career tabs' pictures that their pages keep behind them. */
const ACHIEVEMENTS_IMAGE = CHAMPIONSHIP_IMAGES.israllyt;
const HISTORY_IMAGE = CHAMPIONSHIP_IMAGES.hostrallyt;
const SPONSORS_IMAGE = CHAMPIONSHIP_IMAGES.sommarrallyt;

/** The offers of new deals, and those to extend a deal. */
const byKind = (career: CareerState, offers: Company[]) => {
  const own = partners(career);
  return [offers.filter((c) => !own.includes(c)), offers.filter((c) => own.includes(c))] as const;
};

/** Who wants their name on the car, or to extend their deal: a list of one kind. */
const callers = (career: CareerState, list: Company[]) =>
  partners(career).includes(list[0]!)
    ? list.length === 1
      ? t(`${list[0]!.sponsor.name} vill utöka samarbetet`, `${list[0]!.sponsor.name} wants to extend your deal`)
      : t(`${list.length} sponsorer vill utöka samarbetet`, `${list.length} sponsors want to extend your deals`)
    : list.length === 1
    ? t(`${list[0]!.sponsor.name} vill synas på din bil`, `${list[0]!.sponsor.name} wants its name on your car`)
    : t(`${list.length} sponsorer vill synas på din bil`, `${list.length} sponsors want their names on your car`);

/** What waits for the driver's answer: how many offers of each kind, a card each on the sponsors' page. */
function sponsorsWaiting(career: CareerState): [count: number, what: string][] {
  const [fresh, more] = byKind(career, sponsorOffers(career));
  const n = fresh.length;
  const rows: [number, string][] = [
    [n, n === 1 ? t("erbjudande från en sponsor", "offer from a sponsor") : t("erbjudanden från sponsorer", "offers from sponsors")],
    [more.length, more.length === 1 ? t("erbjudande om utökat avtal", "offer to extend a deal") : t("erbjudanden om utökade avtal", "offers to extend deals")],
    [mainOffers(career).length, t("erbjudanden från huvudsponsorer", "offers from main sponsors")],
  ];
  return rows.filter(([count]) => count);
}

/** How many things there are to decide on: each sponsor, and which main sponsor. */
const sponsorDecisions = (career: CareerState) => sponsorOffers(career).length + (mainOffers(career).length ? 1 : 0);

/** How many deals the driver has and what waits, on the sponsors' tab. */
function sponsorsDetail(career: CareerState) {
  if (!winCount(career)) return t("efter första segern", "after your first win");
  const n = partners(career).length;
  const plate = (count: number, what: string, kind = "") => `<div><span class="cash${kind}"><small>${count}</small><b>${what}</b></span></div>`;
  return plate(n, t("avtal", n === 1 ? "deal" : "deals"), " quiet") + sponsorsWaiting(career).map(([count, what]) => plate(count, what)).join("");
}

const plates = new Map<string, string>();
/** The company's logo on its colour, as on a sponsor board. */
function logoPlate(sp: Sponsor) {
  let src = plates.get(sp.name);
  if (!src) {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 160;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = sp.bg ?? "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    drawLogo(ctx, sp, canvas.width * 0.84, canvas.height * 0.62);
    plates.set(sp.name, (src = canvas.toDataURL()));
  }
  return `<img class="logo-plate" src="${src}" alt="${sp.name}">`;
}

const rateText = (c: Company, rate = c.rate) => (rate === 1 ? t("gratis", "free") : percent(c, rate));
/** Only signed extensions count, even while the next offer is pending. */
function extensionBadge(career: CareerState, c: Company) {
  const count = dealLevel(career, c);
  return count ? `<b class="deal-level">${t("Utökat", "Extended")} x${count}</b>` : "";
}
/** The company's discount once its offer is signed, or that of the deal there is. */
const offeredRate = (career: CareerState, c: Company) => rateOf(signDeal(career, c.sponsor.name) ?? career, c);
/** Money saved, or what is lost where the new deal gives less. */
const gainHtml = (kr: number) => (kr < 0 ? `<span class="behind">${formatMoney(-kr)} ${t("dyrare", "more")}</span>` : kr ? `<span class="ahead">${formatMoney(kr)}</span>` : formatMoney(0));

/**
 * A company's card: its logo and discount, what it saves on each car against the deals the driver has today (or, for a
 * signed deal without an offer to extend it, against having no deal with it), and each area's discount beside that of the smaller deal it would replace.
 */
function dealCard(career: CareerState, c: Company) {
  const name = c.sponsor.name;
  const extending = partners(career).includes(c) && sponsorOffers(career).includes(c);
  const signed = partners(career).includes(c) && !extending;
  const before = signed ? { ...career, sponsors: { ...career.sponsors!, deals: career.sponsors!.deals.filter((d) => d.name !== name) } } : career;
  const after = signed ? career : (signDeal(career, name) ?? career);
  const rate = rateOf(after, c);
  const now = extending ? rateOf(career, c) : 0;
  const cars = Object.keys(career.garage).filter((car) => carriesDeals(career, car));
  const item = c.service === undefined ? undefined : SERVICE[c.service]!;
  const service = (car: string) => (item ? Math.round((100_000 / item.interval) * item.price * WORKSHOP_RATE[tierOf(car)] * (rate - now)) : 0);
  const hasParts = !!(c.groups || c.parts);
  const gains = cars.map((car) => ({ car, ...partsGain(before, after, car, c) }));
  const total = gains.reduce((sum, g) => sum + g.saved, 0);
  const rows = gains.map((g) => `<tr><th>${g.car}</th><td>${g.missing ? gainHtml(g.saved) : t("alla monterade", "all fitted")}</td>${item ? `<td>${gainHtml(service(g.car))}</td>` : ""}</tr>`);
  const replaced = signed ? [] : replacedBy(career, c);
  const area = (what: string, was?: Company) =>
    `<tr><th>${what}</th><td><b>${rateText(c, rate)}</b>${was ? ` <s class="${rateOf(career, was) > rate ? "behind" : ""}">${rateText(was, rateOf(career, was))}</s>` : ""}</td>${replaced.length ? `<td>${was ? logoPlate(was.sponsor) : ""}</td>` : ""}</tr>`;
  const left = finishesLeft(career, name);
  const ongoing = signed || extending;
  const terms =
    ongoing && !left
      ? t("Du kan avsluta avtalet när du vill.", "You can end the deal whenever you like.")
      : t(`Avtalet kan avslutas efter ${ongoing ? left : DEAL_FINISHES} fullföljda mästerskap${ongoing ? " till" : ""}.`, `The deal can be ended after ${ongoing ? left : DEAL_FINISHES}${ongoing ? " more" : ""} finished ${ongoing && left === 1 ? "championship" : "championships"}.`);
  return `<div class="deal-head">${logoPlate(c.sponsor)}<small>${extensionBadge(career, c)}${terms}</small></div><table class="specs deal-areas"><tr class="head"><th>${t("Område", "Area")}</th><td>${t("Rabatt", "Discount")}</td>${replaced.length ? `<td>${t("Ersätter avtal", "Replaces deal")}</td>` : ""}</tr>${area(c.about(), extending ? c : undefined)}${replaced.map((p) => area(p.about(), p)).join("")}</table>${
    hasParts && cars.length
      ? `<div class="section"><h2>${t("Du sparar", "You save")}${total > 0 ? ` <span class="chip">${formatMoney(total)} ${t("på delar", "on parts")}</span>` : ""}</h2><table class="specs"><tr class="head"><th></th><td>${t("delar som saknas", "missing parts")}</td>${item ? `<td>${t("service per 100 km", "service per 100 km")}</td>` : ""}</tr>${rows.join("")}</table></div>`
      : ""
  }`;
}

/** The driver's sponsors, and the companies with an offer. */
async function sponsors(showCar: ShowCar) {
  let last: string | undefined;
  for (;;) {
    const { career } = loadCareer();
    const [offers, more] = byKind(career, sponsorOffers(career));
    const wins = winCount(career);
    const next = [
      [DEAL_WINS.first, t("den första sponsorn", "the first sponsor")],
      [DEAL_WINS.main, t("en huvudsponsor", "a main sponsor")],
    ].find(([n]) => wins < Number(n));
    const lower = (text: string) => text[0]!.toLowerCase() + text.slice(1);
    // Everything to decide on is a card: who asks and for what, over the companies to choose between.
    const card = (chip: string, title: string, about: string, list: Company[], signed = false) =>
      list.map((c, i) => ({
        heading: i ? undefined : `<div class="deal-call"><span class="chip">${chip}</span><b>${title}</b><p>${about}</p></div>`,
        label: `${logoPlate(c.sponsor)}<span class="sells">${c.about()}</span>`,
        detail: signed ? rateText(c, rateOf(career, c)) + extensionBadge(career, c) : rateText(c, offeredRate(career, c)),
        value: c.sponsor.name,
      }));
    const mains = mainOffers(career);
    const name = await showMenu<string>({
      title: t("Sponsorer", "Sponsors"),
      side: true,
      hero: true,
      heroImage: SPONSORS_IMAGE,
      body: `<div>${t("Avtalen gäller alla dina bilar utom fabriksbilar i fabrikslivré.", "The deals hold for all your cars but works cars in works livery.")}${next ? ` ${t(`${next[0]} ${next[0] === 1 ? "seger" : "segrar"} öppnar ${next[1]} (${wins}/${next[0]}).`, `${next[0]} ${next[0] === 1 ? "win opens" : "wins open"} ${next[1]} (${wins}/${next[0]}).`)}` : ""}</div>`,
      items: [
        ...card(
          offers.length > 1 ? t("Väntande erbjudanden", "Pending offers") : t("Väntande erbjudande", "Pending offer"),
          offers.length ? callers(career, offers) : "",
          offers.length > 1
            ? t("Skriv på med dem du vill ha. Nya kan höra av sig när du vinner mästerskap.", "Sign with those you want. New ones may call when you win championships.")
            : offers[0]?.rate === 1
              ? t(`Erbjuder ${lower(offers[0].about())} gratis.`, `Offers ${lower(offers[0].about())} for free.`)
              : offers[0]
                ? t(`Erbjuder ${rateText(offers[0])} på ${lower(offers[0].about())}.`, `Offers ${rateText(offers[0])} on ${lower(offers[0].about())}.`)
                : "",
          offers,
        ),
        ...card(
          t("Erbjudande om utökning", "Extension offer"),
          more.length ? callers(career, more) : "",
          more.length === 1
            ? t(`Erbjuder ${rateText(more[0]!, offeredRate(career, more[0]!))} på ${lower(more[0]!.about())}, i stället för ${rateText(more[0]!, rateOf(career, more[0]!))}.`, `Offers ${rateText(more[0]!, offeredRate(career, more[0]!))} on ${lower(more[0]!.about())}, up from ${rateText(more[0]!, rateOf(career, more[0]!))}.`)
            : t("De ger större rabatt än i dag.", "They give bigger discounts than today."),
          more,
        ),
        ...card(
          t("Huvudsponsor", "Main sponsor"),
          t(`${mains.length} huvudsponsorer vill ha hela bilen, välj en`, `${mains.length} main sponsors want the whole car, choose one`),
          t("Bilen får sponsorns livré, och du får extra prispengar i varje mästerskap.", "The car wears the sponsor's livery, and you get extra prize money in every championship."),
          mains,
        ),
        ...card(
          t("Dina avtal", "Your deals"),
          t(`${partners(career).length} på bilen`, `${partners(career).length} on the car`),
          t("Välj ett avtal för att se vad det ger eller avsluta det.", "Choose a deal to see what it gives or to end it."),
          [...partners(career)].sort((a, b) => Number(b.tier === "main") - Number(a.tier === "main")),
          true,
        ),
        backItem(""),
      ],
      initial: last,
      cancel: "",
    });
    const c = companyOf(name);
    if (!c) return;
    last = name;
    if (c.tier === "main") await mainCompany(c, showCar);
    else await company(c);
  }
}

/** One company: what it gives, and signing, declining or ending the deal. */
async function company(c: Company) {
  const { career } = loadCareer();
  const name = c.sponsor.name;
  const signed = partners(career).includes(c);
  const offer = sponsorOffers(career).includes(c);
  const left = finishesLeft(career, name);
  const choice = await showMenu<"sign" | "decline" | "end" | "back">({
    title: name,
    path: [t("Karriär", "Career"), t("Sponsorer", "Sponsors")],
    side: true,
    hero: true,
    heroImage: SPONSORS_IMAGE,
    backWithItems: true,
    body: dealCard(career, c),
    items: [
      ...(offer && signed ? [{ label: t("Utöka avtalet", "Extend the deal"), value: "sign" as const, confirm: () => t(`Utöka avtalet med ${name}?`, `Extend the deal with ${name}?`) }] : []),
      ...(offer && !signed ? [{ label: t("Skriv på", "Sign"), value: "sign" as const, confirm: () => t(`Skriva på med ${name}?`, `Sign with ${name}?`) }] : []),
      ...(offer ? [{ label: t("Tacka nej", "Decline"), value: "decline" as const }] : []),
      ...(signed
        ? [
            {
              label: t("Avsluta avtalet", "End the deal"),
              value: "end" as const,
              denied: () => left > 0 && t(`Först om ${left} fullföljda mästerskap.`, `Not until ${left} more finished ${left === 1 ? "championship" : "championships"}.`),
              confirm: () => t(`Avsluta avtalet med ${name}?`, `End the deal with ${name}?`),
            },
          ]
        : []),
      backItem("back" as const),
    ],
    cancel: "back",
  });
  // Read again: a sync may have brought a newer career while the menu was open.
  const now = loadCareer().career;
  const after = choice === "sign" ? signDeal(now, name) : choice === "end" ? endDeal(now, name) : choice === "decline" ? declineOffer(now, name) : null;
  if (after) commit(after);
}

/** A main sponsor, over the garage: every owned car in its livery or as it is today, and signing or ending the deal. */
async function mainCompany(c: Company, showCar: ShowCar) {
  const name = c.sponsor.name;
  const { career } = loadCareer();
  const signed = partners(career).includes(c);
  // As it would be with the deal, the works cars in the sponsor's livery too; for a signed deal, without it.
  const without = { ...career, sponsors: { ...career.sponsors!, deals: career.sponsors!.deals.filter((d) => d.name !== name) } };
  const deal = signed ? career : (signDeal(career, name) ?? career);
  const withDeal = { ...deal, garage: Object.fromEntries(Object.entries(deal.garage).map(([car, own]) => [car, isWorks(car) ? { ...own, sponsorLivery: true } : own])) };
  const cars = CARS.filter((m) => career.garage[nameOf(m)]);
  const as = (i: number, bare: boolean) => modelIn(cars[i]!, () => (bare ? without : withDeal));
  const left = finishesLeft(career, name);
  const gone = signed ? "" : replacedBy(career, c).map((p) => p.sponsor.name).join(", ");
  const pays = t(`+${Math.round(c.rate * 100)} % på prispengarna i varje mästerskap, om bilen bär livrén.`, `+${Math.round(c.rate * 100)}% on the prize money of every championship, if the car wears the livery.`);
  const works = cars.some((m) => isWorks(nameOf(m))) ? ` ${t("Fabriksbilar byter du livré på i verkstaden.", "Works cars change livery in the workshop.")}` : "";
  const terms = `${pays}${works} ${t("Din egen lack och dina fälgar sparas.", "Your own paint and rims are kept.")}${gone && ` ${t(`Ersätter ${gone}.`, `Replaces ${gone}.`)}`}${signed ? "" : ` ${t(`Avtalet kan avslutas efter ${DEAL_FINISHES} fullföljda mästerskap.`, `The deal can be ended after ${DEAL_FINISHES} finished championships.`)}`}`;
  let shown = 0;
  let bare = false;
  let last: string | undefined;
  const room = showCar(as(shown, bare), null);
  for (;;) {
    const choice = await showMenu<string>({
      title: name,
      path: [t("Karriär", "Career"), t("Sponsorer", "Sponsors")],
      side: true,
      hero: true,
      carView: true,
      orbit: true,
      onSelect: (v) => {
        const i = Number(v);
        if (!Number.isInteger(i) || i === shown) return;
        shown = i;
        room.show(as(i, bare));
      },
      items: [
        signed
          ? {
              label: t("Avsluta avtalet", "End the deal"),
              note: terms,
              value: "end",
              denied: () => left > 0 && t(`Först om ${left} fullföljda mästerskap.`, `Not until ${left} more finished ${left === 1 ? "championship" : "championships"}.`),
              confirm: () => t(`Avsluta avtalet med ${name}?`, `End the deal with ${name}?`),
            }
          : { label: t("Skriv på", "Sign"), note: terms, value: "sign", confirm: () => t(`Skriva på med ${name}?`, `Sign with ${name}?`) },
        { label: t("Livré", "Livery"), detail: bare ? t("utan avtal", "without the deal") : name, value: "swap" },
        ...cars.map((m, i) => ({ label: nameOf(m), value: String(i) })),
        backItem("back"),
      ],
      initial: last,
      cancel: "back",
    });
    last = choice;
    if (choice === "swap") {
      bare = !bare;
      room.show(as(shown, bare));
    } else if (choice === "back" || choice === "sign" || choice === "end") {
      // Read again: a sync may have brought a newer career while the menu was open.
      const now = loadCareer().career;
      const after = choice === "sign" ? signDeal(now, name) : choice === "end" ? endDeal(now, name) : null;
      if (after) commit(after);
      room.close();
      return;
    }
  }
}

/** Automatic fallbacks for locked events should not replace the player's choice. */
let lastTier = loadCalendarTier();
function rememberTier(tier: Tier) {
  lastTier = tier;
  saveCalendarTier(tier);
}

/** What a championship is and how championships and classes unlock, over the championship list. */
const unlockRules = () =>
  t(
    `Flera etapper i följd med samma bil mot ${RIVAL_COUNT} andra förare. Skadorna följer med mellan etapperna, och totaltiden avgör. Varje vinst i en klass öppnar ett mästerskap till, och ${TIER_WINS} vinster öppnar nästa klass.`,
    `Several stages in a row with the same car against ${RIVAL_COUNT} other drivers. Damage carries over between the stages, and the total time decides. Every win in a class opens one more championship, and ${TIER_WINS} wins open the next class.`,
  );

function calendarStatus(row: CalendarEntry) {
  if (!row.open) return t("Låst", "Locked");
  if (row.next) return t(`Prova ${DIFFICULTY_LABEL[row.next]}`, `Try ${DIFFICULTY_LABEL[row.next]}`);
  if (row.highest) return t("Elitseger", "Elite win");
  if (row.goal === "rematch") return (row.place ? ordinal(row.place) + " · " : "") + t("Revansch", "Rematch");
  return t("Ej kört", "Unplayed");
}

type CalendarStep = "difficulty" | "start";

/** The second position of the calendar. The event stays put while the driver picks a level and confirms. */
function calendarSetup(career: CareerState, tier: Tier, row: CalendarEntry, preview: string, step: CalendarStep, focus: Difficulty, photos: Photos, selectedCar?: string) {
  const { def } = row;
  const cars = carsIn(career, tier);
  const ready = step === "start";
  const extra = t("Snabbt och jämnt tempo som inte anpassas efter dig.", "Fast, consistent pace unaffected by your times.")
    + (career.eliteWins?.length ? "" : " " + t("Första segern ger elitvioletta fälgar.", "First win unlocks Elite violet rims."));
  const hint = `<span class="elite-hint">${eliteTrophy()}${extra}</span>`;
  const challenge = currentChallenge(career);
  const preferred = challenge?.state === "accepted" && "car" in challenge && challenge.event === def.id ? challenge.car : undefined;
  const car = cars.find(c => c === selectedCar) ?? cars.find(c => c === preferred) ?? cars[0]!;
  const carHeading = cars.length === 1 ? t("Din bil", "Your car") : t("Välj bil", "Choose car");
  const winIcon = `<svg class="difficulty-win" viewBox="0 0 24 24" role="img" aria-label="${t("Vunnen", "Won")}">
    <path d="M6 5H2a6 7 0 0 0 6 7M18 5h4a6 7 0 0 1-6 7" fill="none" stroke="currentColor" stroke-width="2"/>
    <path fill="currentColor" d="M6 2h12v6a6 6 0 0 1-5 6v4h4v3H7v-3h4v-4a6 6 0 0 1-5-6Z"/></svg>`;
  const cards = ready ? cars.map((name, i) => ({
    heading: i === 0 ? carHeading : undefined,
    label: carCardHtml(name, `${classOf(career, name).points} ${t("poäng", "points")}`),
    garageCar: name,
    value: { car: name },
    chosen: name === car,
  })) : [];
  const initial = cards.length > 1 && !selectedCar ? cards.find(card => card.chosen)!.value : "start";
  const menu = showMenu<Difficulty | { car: string } | "start" | "legs" | "back">({
    title: t("Mästerskap", "Championships"),
    side: true,
    hero: true,
    calendar: "entry",
    heroImage: CHAMPIONSHIP_IMAGES[def.id],
    body: preview,
    items: [
      ...DIFFICULTIES.map((d, i) => ({
        heading: i === 0 ? t("Välj svårighet", "Choose difficulty") : undefined,
        label: (hasWon(career, def, tier, d) ? winIcon : "") + DIFFICULTY_LABEL[d].replace(/^./, c => c.toUpperCase()),
        value: d,
        chosen: ready && d === settings.difficulty,
      })),
      ...cards,
      ...(ready ? [{ heading: hint, label: t("Starta →", "Start →"), value: "start" as const }] : []),
      { heading: ready ? undefined : hint, label: t("Se etapper", "See stages"), value: "legs" },
      backItem("back" as const),
    ],
    footer: ready ? `<div class="entry-results">${championshipPrizesHtml(career, def, tier)}${resultsSection(career, def, tier)}</div>` : undefined,
    initial: ready ? initial : focus,
    cancel: "back",
  });
  if (ready) fillCards(photos, career);
  return { menu, car };
}

function nextGoal(entries: CalendarEntry[]) {
  return goals.map(goal => entries.find(row => row.goal === goal)).find(Boolean);
}

function careerSuggestion(career: CareerState) {
  const available = entryTiers(career, CHAMPIONSHIPS[0]!);
  const built = available.filter(k => carsIn(career, k).length);
  const tier = built.includes(lastTier) ? lastTier : built[0];
  if (!tier) return;
  const entries = calendarEntries(career, tier);
  const row = nextGoal(entries);
  if (!row) return;
  const cabinet = trophyCabinet(career);
  const id = row.def.id;
  const html = `<div class="career-next"><div>
    ${calendarDetail(career, tier, row, entries, true, true)}
    <div class="rally-actions"><button data-keys="press" data-trophy="${id}" data-tier="${tier}"><span>${t("Välj svårighet", "Choose difficulty")} →</span></button></div>
    </div>${cabinet ? `<div>${cabinet}</div>` : ""}</div>`;
  return { id, html };
}

function calendarDetail(career: CareerState, tier: Tier, row: CalendarEntry, entries: CalendarEntry[], suggested: boolean, entering = false) {
  const { def, open, highest, next, place } = row;
  const lines: string[] = [];
  if (!open) lines.push(unlockHint(career, def, tier));
  else if (highest) {
    const level = DIFFICULTY_LABEL[highest];
    lines.push(t(`Du har vunnit på ${level} i klass ${tier}.`, `You’ve won on ${level} in class ${tier}.`));
    if (next) lines.push(t(`Sikta på en seger på ${DIFFICULTY_LABEL[next]}.`, `Aim for a win on ${DIFFICULTY_LABEL[next]}.`));
  } else {
    lines.push(row.goal === "unplayed"
      ? t(`Du har inget resultat här i klass ${tier} än.`, `You have no result here in class ${tier} yet.`)
      : place ? t(`Du kom ${ordinal(place)} som bäst. Ta revansch i klass ${tier}!`, `Your best finish was ${ordinal(place)}. Try again in class ${tier}!`)
      : t(`Du har tagit dig i mål. Sikta på din första seger i klass ${tier}.`, `You have finished here. Aim for your first win in class ${tier}.`));
    const { opensClass, rallies } = winPreview(career, tier, row, entries);
    if (opensClass) lines.push(t(`En seger öppnar klass ${tier + 1}.`, `A win unlocks class ${tier + 1}.`));
    else if (rallies.length > 1) lines.push(t(`En seger öppnar ${rallies.length} mästerskap.`, `A win unlocks ${rallies.length} championships.`));
    else if (rallies.length) {
      const name = tn(rallies[0]!.def.name);
      lines.push(t(`En seger öppnar ${name}.`, `A win unlocks ${name}.`));
    }
  }
  return `<div class="rally-preview" data-event="${def.id}">
    <strong>${suggested ? t(`Nästa förslag / Klass ${tier}`, `Up next / Class ${tier}`) : tierLabel(tier)}</strong>
    <h2>${tn(def.name)}</h2>
    <div class="route-facts">${championshipFacts(def)}</div>
    <p>${lines.join("<br>")}</p>
    ${entering ? "" : `<div class="rally-actions">${open ? `<button data-keys="action" data-enter="${def.id}"><span>${t("Välj svårighet", "Choose difficulty")} →</span></button>` : ""}
    <button data-keys="action" data-legs="${def.id}"><span>${t("Se etapper", "See stages")}</span></button></div>`}</div>`;
}

/** Keep the calendar in unlock order even when the highlighted suggestion is further down. */
async function championshipMenu(
  career: CareerState,
  pick: Pick,
  showCar: ShowCar,
  photos: Photos,
  show?: ChampionshipDef,
  startTier?: Tier,
): Promise<Launch | TestDrive | null> {
  const unseen = new Set(loadNew("championships"));
  let last = show?.id;
  let step: CalendarStep | undefined;
  let selectedCar: string | undefined;
  let focus: Difficulty = settings.difficulty;
  const scroll = { top: 0 };
  let filter: CalendarFilter = "all";
  let tier = lastTier;
  if (show) {
    const open = entryTiers(career, show);
    if (startTier && open.includes(startTier)) {
      tier = startTier;
      rememberTier(tier);
      if (carsIn(career, startTier).length) step = "difficulty";
    } else if (!open.includes(tier)) tier = open[0] ?? tier;
  }
  for (;;) {
    const available = entryTiers(career, CHAMPIONSHIPS[0]!);
    if (!available.includes(tier)) tier = available[0]!;
    const entries = calendarEntries(career, tier);
    const filters = ["all", ...goals] as const;
    const labels = { all: t("Alla", "All"), unplayed: t("Ej körda", "Unplayed"), rematch: t("Revansch", "Rematch"), higher: t("Högre nivå", "Level up") };
    const hints = {
      all: unlockRules(),
      unplayed: t("Öppna mästerskap där du saknar resultat i klassen.", "Open championships with no result in this class."),
      rematch: t("Mästerskap där du har gått i mål men ännu inte vunnit.", "Championships you’ve finished but haven’t won yet."),
      higher: t("Mästerskap du har vunnit där du kan prova en högre svårighetsgrad.", "Championships you’ve won where you can try a higher difficulty."),
    };
    const shown = entries.filter(row => filter === "all" || row.goal === filter);
    const defs = shown.map(row => row.def);
    const suggested = nextGoal(shown);
    const initial = shown.find(row => row.def.id === last) ?? suggested ?? shown.find(row => row.open);
    if (step && initial) {
      if (startTier) {
        focus = initial.next ?? settings.difficulty;
        startTier = undefined;
      }
      if (unseen.delete(initial.def.id)) saveNew("championships", [...unseen]);
      warmWhenIdle(stageByName(initial.def.legs[0]!));
      const preview = calendarDetail(career, tier, initial, entries, initial === suggested, true);
      const { menu, car } = calendarSetup(career, tier, initial, preview, step, focus, photos, selectedCar);
      const choice = await menu;
      if (choice === "back") step = step === "start" ? "difficulty" : undefined;
      else if (typeof choice === "object") selectedCar = choice.car;
      else if (choice === "legs") await browseLegs(initial.def);
      else if (choice === "start") {
        selectedCar = car;
        const launch = await launchChampionship(initial.def, tier, car, showCar);
        if (launch) return launch;
        career = loadCareer().career;
      } else {
        settings.difficulty = focus = choice;
        step = "start";
      }
      continue;
    }
    selectedCar = undefined;
    let choose!: (value: string) => void;
    const until = new Promise<string>(resolve => { choose = resolve; });
    const menu: Promise<string | Tier> = showMenu<string | Tier>({
      title: t("Mästerskap", "Championships"),
      side: true,
      hero: true,
      calendar: true,
      scroll,
      until,
      heroImage: shown.length ? undefined : classImage(tier),
      items: [
        ...TIERS.map((k, i) => ({
          heading: i === 0 ? t("Klass", "Class") : undefined,
          label: `${t("Klass", "Class")} ${k}`,
          detail: `${tierWins(career, k)}/${CHAMPIONSHIPS.length}`,
          title: tierLabel(k),
          note: available.includes(k) ? tierInfo(k) : tierHint(career, k),
          value: k,
          chosen: k === tier,
          locked: !available.includes(k),
        })),
        ...filters.map((key, i) => {
          const count = entries.filter(row => row.goal === key).length;
          const empty = key !== "all" && !count;
          return {
            heading: i === 0 ? t("Filter", "Filter") : undefined,
            label: labels[key] + (key === "all" ? "" : ` <small>${count}</small>`),
            title: labels[key],
            note: hints[key] + (empty ? `<p>${t(`Inga träffar i klass ${tier}.`, `No matches in class ${tier}.`)} <button data-keys="action" data-enter="all"><span>${t("Visa alla", "Show all")}</span></button></p>` : ""),
            chosen: key === filter,
            value: key,
          };
        }),
        ...shown.map((row, i) => ({
          heading: lengthHeading(defs, i),
          label: `<img alt="" loading="lazy" src="${CHAMPIONSHIP_IMAGES[row.def.id]}"><b>${tn(row.def.name)}</b>
            <small class="${row.highest === "elite" || row.next === "elite" ? "elite" : ""}">${calendarStatus(row)}</small>`,
          title: "",
          note: calendarDetail(career, tier, row, entries, row === suggested),
          image: CHAMPIONSHIP_IMAGES[row.def.id],
          badge: unseen.has(row.def.id) && row.open && !row.highest ? t("Ny", "New") : undefined,
          value: row.def.id,
          locked: !row.open,
        })),
        backItem(""),
      ],
      initial: initial?.def.id ?? filter,
      cancel: "",
    });
    const preview = document.querySelector<HTMLElement>("#menu .calendar .hero-info")!;
    preview.addEventListener("click", event => {
      const action = (event.target as Element).closest("button")?.dataset;
      if (action?.enter) choose(action.enter);
      if (action?.legs) choose("legs:" + action.legs);
    });
    const id = await menu;
    if (!id) return null;
    if (typeof id === "string" && id.startsWith("legs:")) {
      const def = shown.find(item => item.def.id === id.slice(5))?.def;
      if (def) {
        last = def.id;
        await browseLegs(def);
      }
      continue;
    }
    step = undefined;
    const selected = filters.find(key => key === id);
    if (typeof id === "number" || selected) {
      if (typeof id === "number") {
        tier = id;
        rememberTier(tier);
      } else if (selected) filter = selected;
      last = undefined;
      scroll.top = 0;
      continue;
    }
    const row = shown.find(item => item.def.id === id);
    if (!row?.open) continue;
    last = row.def.id;
    const drive = await prepareClass(row.def, tier, pick, showCar);
    if (drive) return drive;
    career = loadCareer().career;
    if (carsIn(career, tier).length && entryTiers(career, row.def).includes(tier)) {
      focus = row.next ?? settings.difficulty;
      step = "difficulty";
    }
  }
}

/** Lucide's wrench (ISC). */
const WRENCH_ICON =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>';

/** The route summary stays in view while the player chooses a difficulty. */
function championshipFacts(def: ChampionshipDef) {
  const { legs, intro, surface, light } = championshipPreview(def);
  const mark = rallyMark(def.id);
  const badge = mark ? `<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="${mark.ink}" d="${mark.path}"/></svg>` : "";
  const service = legs[0]!.service ? `<div class="class-chips"><span class="class-chip">${WRENCH_ICON}${t("Service mellan etapperna", "Service between stages")}</span></div>` : "";
  return `<div class="facts">${factTile(t(`${legs.length} etapper`, `${legs.length} stages`), `${decimal(championshipKm(def))} km`)}${factTile(t("Underlag", "Surface"), surface)}${factTile(t("Ljus", "Light"), light)}</div>
    <div class="rally-route">${intro ? `<div class="rally-intro">${badge}${intro}</div>` : ""}
    ${service}</div>`;
}

function rallyTrophy(def: ChampionshipDef) {
  const mark = rallyMark(def.id);
  return mark ? `<svg class="trophy" viewBox="0 0 24 30" role="img" aria-label="${t("Vinst", "Win")}"><path fill="#ffce55" d="${mark.path}"/><path fill="#e69f3b" d="M6 24H18L21 29H3Z"/></svg>` : trophy(1);
}

/** A history row as [what, details]. */
function describe(e: HistoryEntry): [string, string] {
  const money =
    e.amount > 0
      ? `<span class="ahead">+${formatMoney(e.amount)}</span>`
      : e.amount < 0
        ? `−${formatMoney(-e.amount)}`
        : "";
  const parts = (...xs: (string | false | undefined)[]) =>
    xs.filter(Boolean).join(" · ");
  if (e.kind === "stage")
    return [
      tn(e.name),
      parts(
        e.time !== undefined && formatTime(e.time),
        e.medal ? tn(e.medal) : t("i mål", "finished"),
        e.car,
        e.tier && classLabel(e.tier),
        money,
      ),
    ];
  if (e.kind === "championship")
    return [
      tn(e.name),
      parts(
        e.elite && DIFFICULTY_LABEL.elite,
        !!e.place && `${trophy(e.place)}${ordinal(e.place)} ${t("av", "of")} ${e.of}`,
        e.time !== undefined && formatTime(e.time),
        e.car,
        e.tier && classLabel(e.tier),
        money,
      ),
    ];
  if (e.kind === "upgrade") return [tn(e.name), parts(e.car, money)];
  return [`${e.amount > 0 ? t("Sålde", "Sold") : t("Köpte", "Bought")} ${e.name}`, money];
}

/** An amethyst crown sits beside the standard trophies without adding a missing award to a complete shelf. */
function eliteTrophy() {
  return `<svg class="trophy" viewBox="0 0 24 24" role="img" aria-label="${t("Elitpokal", "Elite trophy")}">
    <path d="M2 5L8 9L12 2L16 9L22 5L19 17H5Z" fill="#af80ff" stroke="#e5d6ff" stroke-width="1.2"/>
    <path d="M12 5L15 12L12 16L9 12Z" fill="#fff"/><path d="M5 19H19L21 22H3Z" fill="#e1caff"/></svg>`;
}

/** A gold trophy per difficulty the championship is won on in the class, with 1–3 stars for easy, medium and hard (not medal colours, which read as places). `all` shows the missing ones dimmed. */
function difficultyTrophies(career: CareerState, def: ChampionshipDef, tier: Tier, all = false) {
  const on = wonDifficulties(career, def, tier);
  const standard = STANDARD_DIFFICULTIES.filter((d) => all || on.includes(d))
    .map((d) => `<span class="won ${on.includes(d) ? "" : "missing"}" title="${tn(def.name)}, ${t("klass", "class")} ${tier}: ${on.includes(d) ? t("vunnet", "won") : t("inte vunnet", "not won")} ${t("på", "on")} ${DIFFICULTY_LABEL[d]}">${rallyTrophy(def)}<span class="stars">${"★".repeat(DIFFICULTIES.indexOf(d) + 1)}</span></span>`)
    .join("");
  return standard + (on.includes("elite") ? `<span class="won" title="${tn(def.name)} · ${DIFFICULTY_LABEL.elite}">${eliteTrophy()}<span class="stars" style="color:#e1caff">◆</span></span>` : "");
}

const entryChip = (tier: Tier) =>
  `<span class="chip">${t("Klass", "Class")} ${tier} · ${DIFFICULTY_LABEL[settings.difficulty]}</span>`;

/** Keep the place, time and car together. Class-wide records mix difficulties. */
function resultsSection(career: CareerState, def: ChampionshipDef, tier: Tier) {
  const difficulty = settings.difficulty;
  // Older history can lack the difficulty even when several levels were available.
  const best = (career.history ?? [])
    .filter(e => e.kind === "championship" && e.name === def.name && e.place && e.car
      && (e.tier ?? tierOf(e.car)) === tier && (e.elite ? "elite" : e.difficulty) === difficulty)
    .sort((a, b) => a.place! - b.place! || (a.time ?? Infinity) - (b.time ?? Infinity))[0];
  // Wins survive after the detailed entry drops out of the history.
  const place = hasWon(career, def, tier, difficulty) ? 1 : best?.place;
  const run = best?.place === place ? best : undefined;
  const facts = place
    ? [ordinal(place), run?.time !== undefined && formatTime(run.time), run?.car].filter(Boolean).join(" · ")
    : t("Inga sparade resultat", "No recorded results");
  return `<div class="section"><h3>${t("Dina resultat", "Your results")} ${entryChip(tier)}</h3><div class="won-row">${facts}</div></div>`;
}

/** A championship's prize money in a class on the current difficulty, for its page beside the stage facts. */
function championshipPrizesHtml(career: CareerState, def: ChampionshipDef, tier: Tier) {
  const won = hasWon(career, def, tier, settings.difficulty);
  const prizes = championshipMedals(def, tier, settings.difficulty, won).map((m, i): [string, string, number] => [trophy(i + 1), ordinal(i + 1), m.prize]);
  prizes.push([FLAG, t("Målgång", "Finish"), championshipPrize(def, tier, 4, settings.difficulty, won).prize]);
  const main = mainSponsor(career);
  const extra = main ? `<div class="note-line">${t(`${main.sponsor.name} lägger på ${Math.round(main.rate * 100)} % om bilen bär livrén`, `${main.sponsor.name} adds ${Math.round(main.rate * 100)}% if the car wears the livery`)}</div>` : "";
  const card = prizeCard(prizes, -1, "", (won ? `<div class="note-line">${t(`Redan vunnet: ${REPEAT_PRIZE * 100} %`, `Already won: ${REPEAT_PRIZE * 100}%`)}</div>` : "") + extra);
  return `<div class="section"><h3>${t("Prispengar", "Prize money")} ${entryChip(tier)}</h3><div class="prize-cards">${card}</div></div>`;
}

/**
 * The career overview's trophy cabinet: a shelf per class open to the player, with a compartment per championship open in it,
 * its name and a trophy per difficulty, the ones not won yet dimmed. A compartment opens the championship. None before the first win.
 */
function trophyCabinet(career: CareerState): string | undefined {
  if (!CHAMPIONSHIPS.some((ch) => wonTiers(career, ch).length)) return undefined;
  const shelves = TIERS.map((k) => ({ k, shown: CHAMPIONSHIPS.filter((ch) => entryTiers(career, ch).includes(k)) })).filter(({ shown }) => shown.length);
  const won = shelves.reduce((n, { k, shown }) => n + shown.reduce((m, ch) => m + wonDifficulties(career, ch, k).filter(d => d !== "elite").length, 0), 0);
  const elite = career.eliteWins?.length ?? 0;
  const all = shelves.reduce((n, { shown }) => n + shown.length * STANDARD_DIFFICULTIES.length, 0);
  const html = shelves
    .map(({ k, shown }) => `<div class="chip">${classLabel(k)}</div><div class="cabinet">${shown
      .map((ch) => `<button data-keys="press" data-trophy="${ch.id}" data-tier="${k}"><small>${tn(ch.name)}</small><span>${difficultyTrophies(career, ch, k, true)}</span></button>`)
      .join("")}</div>`)
    .join("");
  return `<h1>${t("Pokalskåp", "Trophy cabinet")}</h1><div class="subtitle">${won}/${all} ${elite ? t("vanliga pokaler", "standard trophies") : t("pokaler", "trophies")}${elite ? ` · ${elite} ${DIFFICULTY_LABEL.elite}` : ""}</div><div class="body trophy-cabinet">${html}</div>`;
}

const dateOf = (at: number) =>
  new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" });

/** Everything the player has done in the career, newest first. */
async function history(career: CareerState) {
  const list = [...(career.history ?? [])].reverse();
  const rows = list.map((e) => {
    const [what, detail] = describe(e);
    return `<tr><th>${dateOf(e.at)}</th><td><b>${what}</b><br>${detail}</td></tr>`;
  });
  await showMenu({
    title: t("Historik", "History"),
    subtitle: cash(formatMoney(career.money)),
    side: true,
    hero: true,
    heroImage: HISTORY_IMAGE,
    body: rows.length
      ? `<table class="specs">${rows.join("")}</table>`
      : `<div>${t("Inget än. Kör en etapp eller köp något så hamnar det här.", "Nothing yet. Drive a stage or buy something and it ends up here.")}</div>`,
    items: [backItem(0)],
    cancel: 0,
  });
}

/** How many achievements are unlocked, and how many are new, for the career menu. */
function achievementsDetail(career: CareerState) {
  const got = ACHIEVEMENTS.filter((a) => career.achievements?.[a.id]).length;
  const fresh = loadNew("achievements").filter((id) => career.achievements?.[id]).length;
  return `${got}/${ACHIEVEMENTS.length}${fresh ? ` · <span class="ahead">${fresh} ${t(fresh === 1 ? "ny" : "nya", "new")}</span>` : ""}`;
}

/** The numbers behind the achievements: the distance, stages, gold times and flawless stages of all cars together. */
function totalsHtml(career: CareerState) {
  const all = Object.values(career.cars ?? {});
  const sum = (k: keyof NonNullable<CareerState["cars"]>[string]) => all.reduce((n, s) => n + s[k], 0);
  return `<table class="specs"><tr><th>${t("Kört", "Driven")}</th><td>${decimal(sum("m") / 1000)} km, ${sum("stages")} ${t("etapper", "stages")}</td></tr><tr><th>${t("Guldtider", "Gold times")}</th><td>${sum("gold")}</td></tr><tr><th>${t("Felfria etapper", "Flawless stages")}</th><td>${sum("clean")}</td></tr></table>`;
}

/**
 * The achievements: unlocked ones with their date, locked ones with how far the career is. Those unlocked but not
 * looked at yet have a Ny badge, which goes once the list is left.
 */
async function achievements() {
  const career = catchUp(loadCareer().career).career;
  const fresh = new Set(loadNew("achievements"));
  const rows = ACHIEVEMENTS.map((a) => {
    const at = career.achievements?.[a.id];
    const progress = !at && a.progress?.(career);
    const have = progress ? (progress[2] === "km" ? decimal(progress[0], 0) : String(progress[0])) : "";
    const bar = progress ? `<span class="goal">${meter(progress[0] / progress[1])}${have} / ${progress[1].toLocaleString(locale)}${progress[2] ? ` ${progress[2]}` : ""}</span>` : "";
    const badge = at && fresh.has(a.id) ? `<i class="badge">${t("Ny", "New")}</i>` : "";
    const state = at ? `<span class="got">✓</span>` : LOCK_ICON;
    return `<tr class="${at ? "unlocked" : "locked"}"><th>${state}</th><td><b>${tn(a.name)}</b>${badge}<span class="goal">${a.goal()}</span>${bar}</td><td>${at ? dateOf(at) : `+${formatMoney(a.prize)}`}</td></tr>`;
  });
  const got = ACHIEVEMENTS.filter((a) => career.achievements?.[a.id]).length;
  await showMenu({
    title: t("Prestationer", "Achievements"),
    subtitle: `${got} ${t("av", "of")} ${ACHIEVEMENTS.length} ${t("upplåsta", "unlocked")}`,
    side: true,
    hero: true,
    heroImage: ACHIEVEMENTS_IMAGE,
    body: `<div>${t(
      "Mål för hela karriären. Varje prestation ger en engångssumma när den låses upp; bilarna går dessutom upp i nivå ju längre de kör. Belöningarna är pengar och utseende, aldrig prestanda.",
      "Goals for the whole career. Each achievement pays a one-off sum when it unlocks; the cars also climb in level the further they drive. The rewards are money and looks, never performance.",
    )}</div>${totalsHtml(career)}<table class="specs achievements">${rows.join("")}</table>`,
    items: [backItem(0)],
    cancel: 0,
  });
  saveNew("achievements", [...fresh].filter((id) => !career.achievements?.[id]));
}

/** The cars of the class, cheapest first. */
const carsOf = (tier: Tier) => Object.keys(CAR_PRICES).filter((car) => tierOf(car) === tier).sort((a, b) => CAR_PRICES[a]! - CAR_PRICES[b]!);

type Photos = (cards: HTMLElement, models: Map<string, CarModel>) => void;

/** Puts the photos of the player's cars, as they are built, on the car cards on screen. */
function fillCards(photos: Photos, career: CareerState) {
  const cards = document.querySelector<HTMLElement>("#menu .garage-fleet");
  if (cards) photos(cards, new Map(CARS.filter((m) => career.garage[nameOf(m)]).map((m) => [nameOf(m), modelIn(m, () => career)])));
}

/** What is on a car's card: its picture, which fillCards replaces with a photo, its name and a tag. */
const carCardHtml = (car: string, tag: string, detail = "") =>
  `<img loading="lazy" src="${carImage(car, false)}" alt=""><b>${car}${detail && `<span>${detail}</span>`}</b><small>${tag}</small>`;

/** Same sales classes and order as Classes, with only the player's cars. */
function garageCards(career: CareerState) {
  const groups = TIERS.map((tier) => {
    const cars = carsOf(tier).filter((car) => career.garage[car]);
    if (!cars.length) return "";
    const cards = cars.map((car) => {
      const level = carLevel(statsOf(career, car), isWorks(car));
      return `<button class="fleet-card" data-keys="press" data-garage-car="${car}">${carCardHtml(car, `${t("Nivå", "Level")} ${level}`)}</button>`;
    });
    return `<section><h3>${tierLabel(tier)}</h3><div>${cards.join("")}</div></section>`;
  });
  return `<div class="garage-fleet">${groups.join("")}</div>`;
}

/** The classes, each with what it is, what unlocks it and its cars; a car opens the garage or the dealer. Opens on the first car of the class `show`. */
async function ladder(pick: Pick, show?: Tier, selected?: string) {
  let last = selected ?? (show ? carsOf(show)[0]! : "");
  for (;;) {
    const career = loadCareer().career;
    const car = await showMenu<string>({
      title: t("Klasser", "Classes"),
      subtitle: cash(formatMoney(career.money)),
      side: true,
      hero: true,
      body: `<div>${t(
        `Bilarna säljs i klasser efter drivning och effekt, och tävlar i den klass de är byggda för. Varje klass har egna tider och rekord. Vinn ${TIER_WINS} mästerskap i en klass för att låsa upp nästa hos bilhandlaren, eller bygg upp en bil till den.`,
        `The cars are sold in classes by drive and power, and compete in the class they are built for. Each class has its own times and records. Win ${TIER_WINS} championships in a class to unlock the next at the dealer, or build a car up to it.`,
      )}</div>`,
      items: [
        ...TIERS.flatMap((k) =>
          carsOf(k).map((name, i) => ({
            heading: i ? undefined : `${tierLabel(k)}${tierUnlocked(career, k) ? "" : LOCK_ICON}`,
            label: name,
            note: `<span>${tierLabel(k)}</span><span>${tierInfo(k)}</span>${tierUnlocked(career, k) ? "" : `<span>${tierHint(career, k)}</span>`}`,
            detail: career.garage[name] ? `<span class="ahead">✓ ${t("i garaget", "in the garage")}</span>` : formatMoney(CAR_PRICES[name]!),
            image: carImage(name),
            value: name,
          })),
        ),
        backItem(""),
      ],
      initial: last || undefined,
      cancel: "",
    });
    if (!car) return;
    last = car;
    if (career.garage[car]) await garage(pick, car);
    else {
      const result = await dealer(pick, [car], { page: "ladder", car });
      if (result && "loan" in result) return result;
      if (result && "garage" in result) await garage(pick, result.garage);
    }
  }
}

/** The garage: the turntable in the player's workshop, with the upgrades as a submenu. Opens on the car `show`. */
async function garage(pick: Pick, show?: string) {
  const cars = ownedModels(loadCareer().career);
  await pick(cars, {
    title: "Garage",
    initial: cars.find((m) => nameOf(m) === show),
    compare: cars,
    subtitle: () => cash(formatMoney(loadCareer().career.money)),
    history: (m) => showLogbook(loadCareer().career, nameOf(m)),
    shortcuts: [
      { label: TABS.builds, run: (m, room) => workshop(m, room, "builds") },
      { label: TABS.looks, run: (m, room) => workshop(m, room, "looks") },
    ],
    action: { label: TABS.performance, run: (m, room) => workshop(m, room) },
    stock: (m) => CARS.find((c) => nameOf(c) === nameOf(m))!,
    detail: (m) => {
      const car = nameOf(m);
      const career = loadCareer().career;
      const parts = offeredParts(career, car);
      if (isWorks(car)) return t("fabriksbyggd tävlingsbil", "works-built rally car");
      return `${classDetail(car)} · ${parts.filter((u) => levelOf(career, car, u.id)).length}/${parts.length} ${t("delar monterade", "parts fitted")}`;
    },
    plaque: (m) => levelPlaque(loadCareer().career, nameOf(m)),
  });
}

/** A bar filled to `share` (0..1). */
const meter = (share: number) => `<span class="meter"><i style="width:${Math.round(Math.min(1, Math.max(0, share)) * 100)}%"></i></span>`;

/** The car's level with a bar to the next one, the distance driven and the medals, for the garage. */
function levelPlaque(career: CareerState, car: string) {
  const s = statsOf(career, car);
  const works = isWorks(car);
  const level = carLevel(s, works);
  const next = levelProgress(s, works);
  const medals = ([["guld", s.gold], ["silver", s.silver], ["brons", s.bronze]] as const)
    .filter(([, n]) => n)
    .map(([m, n]) => `${n} ${tn(m)}`);
  const facts = [
    `${decimal(s.m / 1000)} km`,
    s.stages && `${s.stages} ${t("etapper", s.stages === 1 ? "stage" : "stages")}`,
    medals.length && medals.join(", "),
    s.clean && `${s.clean} ${t(s.clean === 1 ? "felfri" : "felfria", "flawless")}`,
    s.wins && `${s.wins} ${t(s.wins === 1 ? "mästerskapsseger" : "mästerskapssegrar", s.wins === 1 ? "championship win" : "championship wins")}`,
  ].filter(Boolean);
  // A road car has how far it is in its own line (nextReward).
  const bar = next
    ? `<span title="${t(`Nivå ${level + 1} vid ${next.to} km`, `Level ${level + 1} at ${next.to} km`)}">${meter((next.km - next.from) / (next.to - next.from))}${works ? `${t("nästa", "next")}: ${next.to} km` : ""}</span>`
    : `<span>${t("högsta nivån", "the top level")}</span>`;
  return `<div class="plaque"><span class="level${level === topLevel(works) ? " max" : ""}">${t("Nivå", "Level")} ${level}</span>${bar}<span>${facts.join(" · ")}</span>${nextReward(career, car)}</div>`;
}

/**
 * The dealer: the same turntable as the car picker. Opens on the first of the cars in `show`.
 * A car unlocked but not looked at yet has a Ny badge after its name; the ones seen here lose it when the dealer is left.
 */
/**
 * Where the dealer sends the player after a purchase: to the garage with the new car, or before any championship
 * straight to the first one the new car can start. Undefined if they went back instead.
 */
type AfterPurchase = { champ: ChampionshipDef; tier: Tier } | { garage: string };

async function dealer(pick: Pick, show: string[] = [], origin: DealerOrigin = { page: "dealer" }, returning?: DealerReturn): Promise<AfterPurchase | TestDrive | undefined> {
  const fresh = loadNew("cars");
  const seen = new Set<string>();
  let next: AfterPurchase | undefined;
  for (;;) {
    let career = loadCareer().career;
    const first = Object.keys(career.garage).length === 0;
    // The cars that can be bought first, so the arrows don't pass locked ones between them; each group in the ladder's order.
    const forSale = CARS.filter((m) => !career.garage[nameOf(m)]).map((m) => factoryLoan(m).model).sort(
      (a, b) => Number(!carUnlocked(career, nameOf(a))) - Number(!carUnlocked(career, nameOf(b))),
    );
    if (!forSale.length) {
      await showMenu({
        title: t("Bilhandlare", "Car dealer"),
        side: true,
        body: t("Du äger redan alla bilar.", "You already own every car."),
        items: [backItem(0)],
        cancel: 0,
      });
      return;
    }
    const priceOf = (m: CarModel) => dealerQuote(career, nameOf(m)).price;
    // The first visit hands out the starting money: the wallet stands at nothing until it counts up.
    let empty = awaitsFirstCar(career) && takeStartMoney();
    if (empty)
      setTimeout(() => {
        empty = false;
        coins();
        countUp(0, loadCareer().career.money, cash, "#menu .car-cash");
      }, 500);
    const resume = returning && loanModel(career, returning.car) ? returning : undefined;
    let loan: DealerReturn | undefined;
    const bought = await pick(forSale, {
      title: t("Bilhandlare", "Car dealer"),
      dealer: true,
      compare: ownedModels(career),
      initial: forSale.find((m) => resume ? nameOf(m) === resume.car : show.includes(nameOf(m))),
      watchOffer: (refresh) => watchCareer(() => {
        career = loadCareer().career;
        refresh();
      }),
      testDrive: {
        resume,
        parts: (m) => list(equipment(nameOf(m))),
        start: (m, view) => { loan = { ...view, car: nameOf(m), origin }; },
      },
      badge: (m) => (fresh.includes(nameOf(m)) && carUnlocked(career, nameOf(m)) ? t("Ny", "New") : undefined),
      onShow: (m) => seen.add(nameOf(m)),
      subtitle: () => cash(formatMoney(empty ? 0 : career.money)),
      detail: (m) => tierLabel(tierOf(nameOf(m))),
      offer: (m) => {
        const { price, balance: left } = dealerQuote(career, nameOf(m));
        const caption = left < 0 ? t("Saknas", "Short by") : t("Kvar efter köp", "Remaining after purchase");
        return { price: formatMoney(price), balance: `${caption} ${formatMoney(Math.abs(left))}`, short: left < 0 };
      },
      locked: (m) => !!career.garage[nameOf(m)] || !carUnlocked(career, nameOf(m)),
      lockedLabel: (m) => career.garage[nameOf(m)] ? t("Redan i garaget", "Already in the garage") : tierHint(career, tierOf(nameOf(m))),
      action: {
        label: t("Köp bil", "Buy car"),
        denied: (m) => buyCar(loadCareer().career, nameOf(m)) === "poor" && poor(priceOf(m)),
        confirm: (m) =>
          t(`Köpa ${nameOf(m)} för ${formatMoney(priceOf(m))}?`, `Buy the ${nameOf(m)} for ${formatMoney(priceOf(m))}?`),
        run: async (m, room, present) => {
          const name = nameOf(m);
          const owned = loadCareer().career;
          const before = owned.money;
          const result = carUnlocked(owned, name) ? buyCar(owned, name) : "unknown";
          if (typeof result === "object") {
            // Owning more cars counts towards achievements.
            commitEarned(owned, result);
            coins();
          }
          const now = loadCareer().career;
          const raced = !!loadChampionship() || (now.history ?? []).some((e) => e.kind === "championship");
          const champ = raced || origin.page !== "dealer" ? undefined : CHAMPIONSHIPS.find((ch) => championshipUnlocked(now, ch, tierOf(name)));
          const toGarage: AfterPurchase = { garage: name };
          const isBought = typeof result === "object";
          // Its colour is free to choose now, unless it can't be repainted.
          const paintable = isBought && !isWorks(name) && !mainOn(now, name);
          let go: "champ" | "garage" | "paint" | "back";
          for (let from = before, initial: "paint" | undefined; ; initial = "paint") {
            const menu = showMenu<"champ" | "garage" | "paint" | "back">({
              title: isBought ? t("Bil köpt!", "Car bought!") : t("Inget köp", "No purchase"),
              subtitle: cash(formatMoney(from)),
              side: true,
              // What was bought stands over the car (present).
              body: buyMessage(result, CAR_PRICES[name], ""),
              items: isBought
                ? [
                    ...(champ ? [{ label: t("Starta första mästerskapet", "Start your first championship"), detail: tn(champ.name), value: "champ" as const }] : []),
                    { label: t("Till garaget", "To the garage"), value: "garage" as const },
                    ...(paintable ? [{ label: t("Välj kulör", "Choose the colour"), detail: t("en fabriksfärg ingår", "one factory colour included"), value: "paint" as const }] : []),
                    { label: first ? t("← Tillbaka", "← Back") : t("← Tillbaka till bilhandlaren", "← Back to the dealer"), value: "back" },
                  ]
                : [{ label: "OK", value: "back" }],
              initial,
              cancel: "back",
            });
            // The saved career, which may also hold the prize of an achievement the purchase unlocked.
            if (isBought) {
              present();
              const money = loadCareer().career.money;
              if (from !== money) countUp(from, money);
              from = money;
            }
            go = await menu;
            if (go !== "paint") break;
            await workshop(m, room, "paint");
          }
          if (go === "champ" && champ) next = { champ, tier: tierOf(name) };
          else if (go === "garage") next = toGarage;
          return typeof result === "object";
        },
      },
    });
    returning = undefined;
    if (loan) {
      const model = loanModel(loadCareer().career, loan.car);
      if (!model) continue;
      saveNew("cars", fresh.filter((car) => !seen.has(car)));
      return { loan, model };
    }
    // After a purchase the dealer is shown again without the bought car; after the first one, or on the way onward, back to the career.
    if (!bought || first || next) {
      saveNew("cars", fresh.filter((car) => !seen.has(car)));
      return next;
    }
  }
}

function serviceLine(bill: ReturnType<typeof serviceBill>) {
  if (!bill.cost || devUnlock) return "";
  const saved = bill.saved.map((s) => ` · ${s.name} ${t("sparade", "saved")} ${formatMoney(s.amount)}`).join("");
  return `<div class="note-line">Service −${formatMoney(bill.cost)} · ${bill.items.map(i => i.name).join(", ")} · ${t("högst halva prissumman", "up to half the prize")}${saved}</div>`;
}

/** Pays out prize money for a single run, adds it to the car's experience and returns the lines for the finish screen. */
export function awardPrize(
  stageName: string,
  time: number,
  { car, tier }: RaceSpec,
  damage: CarDamage,
): string {
  const { medal, prize } = prizeFor(stageName, time, tier);
  const career = loadCareer().career;
  const paid = logged(
    { ...career, money: career.money + prize },
    { kind: "stage", name: stageName, car, tier, time, medal, amount: prize },
  );
  const bill = serviceBill(career, car, STAGE_LENGTHS[stageName] ?? 0, prize);
  const { career: next, awards } = afterRun(settleService(paid, car, bill), { mode: "single", stage: stageName, car, tier, time, before: null, after: damage });
  saveAwards(next, awards);
  return `${prizeLine(prize, medal ? tn(medal) : undefined)}${awardLines(awards)}${serviceLine(bill)}<div class="note-line">${t("Bilen lagas gratis efter enstaka lopp.", "The car is repaired for free after a single stage.")}</div>`;
}

/** The prize money on a finish screen: a label over the amount large in yellow, and the medal as a chip. */
export const prizeLine = (prize: number, medal?: string) =>
  `<div class="prize"><small>${t("Prispengar", "Prize money")}</small><b>+${formatMoney(prize)}</b>${medal ? `<span class="chip">${medal}</span>` : ""}</div>`;

/** "You're 3rd of 8" with the place large; `won` replaces it on a win. */
export const placingHtml = (place: number, of: number, lead: string, won?: string) =>
  `<div class="placing">${place === 1 && won ? `<b>${won}</b>` : `${lead} <b>${ordinal(place)}</b> ${t("av", "of")} ${of}`}</div>`;

/** Championship in progress: preview and service before the next stage, as between stages. */
async function ongoingMenu(showCar: ShowCar): Promise<Launch | null> {
  const launch = resumeChampionship();
  if (!launch) {
    saveChampionship(null);
    return null;
  }
  const p = launch.championship!;
  const def = enteredEvent(p);
  const left = await beforeLeg(
    def,
    p.car,
    p.leg,
    p.damage ?? WHOLE,
    // Service only opens after a stage, and the tent stands in that one's light as it did before the player left.
    (d) => showCar(launch.model, d, p.leg > 0 ? eventStage(def, p.leg - 1) : undefined),
    legWeather(p),
    true,
  );
  if (!left) return null;
  // p is from before service, which saved the repairs paid there.
  const championship = hasServiceBefore(def, p.leg)
    ? { ...p, damage: repairCost(left.damage) === 0 ? null : left.damage, repairs: loadChampionship()?.repairs }
    : p;
  saveChampionship(championship);
  return left.later ? null : { ...launch, championship, weather: left.weather, tyre: left.tyre };
}

/** Browses the championship's stages with the same preview as before each stage, but without weather (it is rolled at start). */
async function browseLegs(def: ChampionshipDef) {
  const n = def.legs.length;
  let leg = 0;
  // Arrows as in the car picker; no <button> since showMenu turns every button in the menu into a menu item.
  const titleHtml = () => championshipStageTitle(def, leg, true);
  const bodyHtml = () => {
    const stage = stageByName(def.legs[leg]!);
    return stage ? stagePreviewHtml(stage) : "";
  };
  const warm = () => {
    for (const d of [1, -1]) {
      const stage = stageByName(def.legs[(leg + d + n) % n]!);
      if (stage) warmStage(stage);
    }
  };
  const step = (d: number) => {
    moveClick();
    leg = (leg + d + n) % n;
    document.querySelector("#menu h1")!.innerHTML = titleHtml();
    flyMap(menu, () => {
      document.querySelector("#menu .body")!.innerHTML = bodyHtml();
      fitMaps(menu);
    });
    setHeroImage(stageBackdrop(def.legs[leg]!));
    warm();
  };
  const click = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-leg]");
    if (el) step(Number(el.dataset.leg));
  };
  const menu = document.getElementById("menu")!;
  menu.addEventListener("click", click);
  const left = showMenu({
    title: titleHtml(),
    side: true,
    hero: true,
    // The choices (here only Back) at the right of the stage's panel, as on the other pages about a stage.
    carView: true,
    backWithItems: true,
    heroImage: stageBackdrop(def.legs[0]!),
    stepper: n > 1 ? { label: t("byter etapp", "changes stage"), step } : undefined,
    body: bodyHtml(),
    items: [backItem(0)],
    cancel: 0,
  });
  warm();
  await left;
  menu.removeEventListener("click", click);
}

/** Explain class changes before entry and offer a way to get a suitable car. */
async function prepareClass(def: ChampionshipDef, tier: Tier, pick: Pick, showCar: ShowCar) {
  for (const car of Object.keys(loadCareer().career.garage)) {
    const moved = classMove(loadCareer().career, car);
    if (moved && (moved.from === tier || moved.to === tier)) await inGarage(showCar, car, (room, show) => tellMoved(car, room, show));
  }
  if (!carsIn(loadCareer().career, tier).length) return carFor(def, tier, pick, showCar);
}

/** The player's cars in the class as they are built now, and those sold in it or lower that are built past it. */
const carsIn = (career: CareerState, tier: Tier) => Object.keys(career.garage).filter((car) => classOf(career, car).tier === tier);
const tooHigh = (career: CareerState, tier: Tier) => Object.keys(career.garage).filter((car) => tierOf(car) <= tier && classOf(career, car).tier > tier);

/** The car's class and points as it is built now, under its name before an entry. */
const classDetail = (car: string) => {
  const { tier, points } = classOf(loadCareer().career, car);
  return `${t("Klass", "Class")} ${tier} · ${points} ${t("poäng", "points")}`;
};

/** Shows the car in the room as it would be in a career, or as it is. */
const showIn = (room: Showroom, car: string) => {
  const factory = CARS.find((m) => nameOf(m) === car)!;
  return (career?: CareerState) => room.show(modelIn(factory, career ? () => career : () => loadCareer().career));
};

/** Opens the garage with the car for one of its pages. */
async function inGarage(showCar: ShowCar, car: string, page: (room: Showroom, show: (career?: CareerState) => void) => Promise<unknown>) {
  const room = showCar(ownedModels(loadCareer().career).find((m) => nameOf(m) === car)!, null);
  await page(room, showIn(room, car));
  room.close();
}

/** A class without a car built for it: a suggestion for one built past it, or the dealer. */
async function carFor(def: ChampionshipDef, tier: Tier, pick: Pick, showCar: ShowCar) {
  // A car in a championship is locked, but then no other can be entered either.
  const down = tooHigh(loadCareer().career, tier);
  const choice = !down.length
    ? "dealer"
    : await showMenu<string>({
        title: tierLabel(tier),
        path: [t("Karriär", "Career"), t("Mästerskap", "Championships"), tn(def.name)],
        side: true,
        hero: true,
        heroImage: classImage(tier),
        body: `<div>${t("Ingen av dina bilar är byggd för klassen. Se minsta möjliga ändring för en du har, eller köp en ny.", "None of your cars is built for the class. See the smallest change to one you have, or buy a new one.")}</div>`,
        items: [
          ...down.map((car) => ({ label: t(`Förslag för ${car}`, `Suggestion for the ${car}`), detail: classDetail(car), value: car })),
          { label: t("Till bilhandlaren", "To the dealer"), value: "dealer" },
          backItem(""),
        ],
        cancel: "",
      });
  if (choice === "dealer") {
    const result = await dealer(pick, carsOf(tier), { page: "champ", id: def.id, tier });
    if (result && "loan" in result) return result;
    if (result && "garage" in result) await garage(pick, result.garage);
  } else if (choice) await inGarage(showCar, choice, (room, show) => suggestClass(choice, room, show, tier));
}

/** From Start: the car (picked in the garage if there are several in the class), the tyres and the first stage. */
async function launchChampionship(def: ChampionshipDef, tier: Tier, car: string, showCar: ShowCar): Promise<Launch | null> {
  const career = loadCareer().career;
  const model = ownedModels(career).find(m => nameOf(m) === car);
  const stage = stageByName(def.legs[0]!);
  if (!stage || !model || classOf(career, car).tier !== tier) return null;
  const garage = showCar(model, null);
  const seed = Math.floor(Math.random() * 2 ** 31);
  // Freeze the advertised field, but take the car's final settings when leaving the setup page.
  const entry = newProgress(def, car, seed, settings.difficulty, raceSpec(car, fittedLevels(career, car)), career.rivalHistory);
  const weather = legWeather(entry, 0);
  // The same preview as between stages, with an intact car; it closes the garage on every way out.
  const left = await beforeLeg(def, car, 0, WHOLE, () => garage, weather, false, entry);
  if (!left || left.later) return null;
  // Entered as it stands after the tyres' page, which has the settings. In another class since it was picked (a sync brought another build): choose again.
  const spec = raceSpec(car, fittedLevels(loadCareer().career, car));
  const entered = raceModel(spec);
  if (spec.tier !== tier || raceTier(entry) !== tier || !entered) return null;
  const progress = { ...entry, spec, attemptId: Date.now().toString(36) + "-" + seed };
  saveChampionship(progress);
  return { model: entered, spec, stage, championship: progress, weather: left.weather, tyre: left.tyre };
}

const WHOLE: CarDamage = {
  body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 },
  wheels: [0, 0, 0, 0],
  powerFactor: 1,
  lamps: [0, 0],
};

const PART_NAMES: Record<RepairPart, string> = {
  body: t("karossen", "the body"),
  wheels: t("hjulen", "the wheels"),
  engine: t("motorn", "the engine"),
  lamps: t("strålkastarna", "the headlights"),
  lightBar: t("extraljusen", "the auxiliary lights"),
};

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Itemize the body repair when it includes bumper work. The discount applies once to the whole job. */
function bodyBillHtml(d: CarDamage, tier: Tier, quote: Quote) {
  const { panels, bumpers } = bodyBill(d, tier);
  if (!bumpers.some(item => item.cost)) return "";
  const row = (label: string, cost: number) =>
    `<tr><th scope="row">${label}</th><td>${cost < 0 ? "−" : ""}${formatMoney(Math.abs(cost))}</td></tr>`;
  const rows = panels ? [row(t("Plåtarbete", "Bodywork"), panels)] : [];
  for (const { end, replace, clips, cost } of bumpers) {
    if (!cost) continue;
    const front = end === "front";
    const label = replace
      ? front ? t("Ny främre stötfångare", "New front bumper") : t("Ny bakre stötfångare", "New rear bumper")
      : front ? t("Stötfångarfästen fram", "Front bumper clips") : t("Stötfångarfästen bak", "Rear bumper clips");
    rows.push(row(replace ? label : `${label} × ${clips}`, cost));
  }
  if (quote.price < quote.list) rows.push(row(t("Sponsorrabatt", "Sponsor discount"), quote.price - quote.list));
  return `<table class="specs body-bill"><thead><tr><th>${tn("Kaross")}</th><td>${formatMoney(quote.price)}</td></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

/** The car's damage at service as a tile per part, the ones that cost to repair marked red, the body's damaged sides under its worst. */
function damageHtml(d: CarDamage, tier: Tier) {
  const b = d.body;
  const hurt = partCosts(d, tier);
  const sides = ([["front", t("fram", "front")], ["rear", t("bak", "rear")], ["left", t("vänster", "left")], ["right", t("höger", "right")], ["roof", t("tak", "roof")]] as const)
    .filter(([k]) => b[k] > 0)
    .map(([k, name]) => `${name} ${pct(b[k])}`);
  const worstBody = Math.max(b.front, b.rear, b.left, b.right, b.roof);
  const worstWheel = Math.max(...d.wheels);
  const tile = (part: RepairPart, label: string, value: string, detail = "") =>
    `<div${hurt[part] > 0 ? ' class="hurt"' : ""}><small>${label}</small><b>${value}</b>${detail ? `<span>${detail}</span>` : ""}</div>`;
  return `<div class="facts damage">${[
    tile("body", tn("Kaross"), worstBody > 0 ? pct(worstBody) : hurt.body ? t("skadad", "damaged") : t("hel", "intact"), sides.join(" · ")),
    tile("wheels", t("Hjul", "Wheels"), worstWheel > 0 ? pct(worstWheel) : t("hela", "intact"), worstWheel > 0 ? t("värsta hjulet", "worst wheel") : ""),
    tile("engine", tn("Motor"), pct(d.powerFactor), t("effekt", "power")),
    hurt.lightBar ? tile("lightBar", tn("Extraljus"), d.lightBar === 1 ? t("tappade", "lost") : pct(d.lightBar!)) : "",
    tile("lamps", t("Strålkastare", "Headlights"), lampStatus(d.lamps ?? [0, 0])),
  ].join("")}</div>`;
}

/**
 * After a championship stage. Between stages: a preview of the next stage and then service where the player repairs with their own money,
 * drives on damaged or retires. After the last: total time and prize money. Returns the tyres when
 * the next stage is to be loaded, otherwise the prize money (0 if the player retires) on the way to the career. At service the car stands with its damage on
 * the turntable from showCar.
 */
const MEDAL_COLORS = [
  ["#fff6b0", "#f2c200", "#a87b00"],
  ["#ffffff", "#c9ced6", "#7d848f"],
  ["#ffd9b0", "#d4884a", "#8a4f1f"],
];

/** Shiny trophy in gold, silver or bronze for places 1–3, otherwise just the number. */
export function trophy(place: number) {
  const c = MEDAL_COLORS[place - 1];
  if (!c) return `<span class="trophy">${place}.</span>`;
  const id = `trophy${place}`;
  return `<svg class="trophy" viewBox="0 0 24 24" role="img" aria-label="${ordinal(place)}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".45" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient></defs><path d="M6 5H3.5v1.5A3.5 3.5 0 0 0 7 10M18 5h2.5v1.5A3.5 3.5 0 0 1 17 10" fill="none" stroke="url(#${id})" stroke-width="1.6"/><path d="M6 3h12v4a6 6 0 0 1-4.5 5.8V16h2.5v2.5H8V16h2.5v-3.2A6 6 0 0 1 6 7zM6.5 19.5h11v2h-11z" fill="url(#${id})" stroke="${c[2]}" stroke-width=".6"/><path d="M8.3 4.5v2.5a4 4 0 0 0 1.6 3.2" fill="none" stroke="#fff" stroke-opacity=".8" stroke-linecap="round"/></svg>`;
}

/** A chequered flag for having driven. */
export const FLAG =
  `<svg class="trophy" viewBox="0 0 24 24" role="img" aria-label="${t('kört', 'driven')}"><path d="M5 2.5v20" stroke="#ccc" stroke-width="1.6" stroke-linecap="round"/><rect x="5.8" y="3" width="15" height="10" fill="#fff" stroke="#222" stroke-width=".6"/><path d="M5.8 3h3.75v3.33H5.8zM13.3 3h3.75v3.33H13.3zM9.55 6.33h3.75v3.33H9.55zM17.05 6.33h3.75v3.33h-3.75zM5.8 9.67h3.75V13H5.8zM13.3 9.67h3.75V13H13.3z" fill="#222"/></svg>`;
/**
 * A prize card (the stage view's, the weekly challenge's and a championship's): a row per prize with its icon, a time
 * or place and the money, the row at `got` lit, with `head` above (a class chip) and `foot` below (your best).
 */
export function prizeCard(rows: [icon: string, label: string, money: number][], got = -1, head = "", foot = "") {
  return `<div class="prize-card">${head}<table>${rows.map(([icon, label, money], i) => `<tr${i === got ? ' class="got"' : ""}><th>${icon}</th><td>${label}</td><td>${formatMoney(money)}</td></tr>`).join("")}</table>${foot}</div>`;
}
/** Position on a stage as a round badge, in gold, silver and bronze for 1–3. */
export const posBadge = (place: number) =>
  `<span class="pos p${place}">${place}</span>`;
/** The position of time `t` among `all`, sharing places on a tie. */
const rankOf = (t: number, all: number[]) =>
  1 + all.filter((x) => x < t).length;

function deciderHtml(p: ChampionshipProgress, stage: StageDef, weather: Weather) {
  const best = isCup(p.id) || p.id === MASTERS.id ? undefined : loadRecord(stage, raceTier(p))?.time;
  const km = (STAGE_LENGTHS[stage.name] ?? 0) / 1000;
  const gold = STAGE_TARGETS[stage.name]?.[0];
  const battle = decider(p.rivals, p.times, km, gold && gold * WEATHER_SLOWDOWN[weather], best, stage.name);
  if (!battle) return "";
  const { place, target, nearby, comparison } = battle;
  const title = place === 1 ? t("Försvara ledningen", "Defend the lead")
    : place === 2 ? t("Jaga segern", "Chase the win")
    : place === 3 ? t("Försvara pallplatsen", "Defend the podium")
    : t("Jaga pallplatsen", "Chase the podium");
  const gap = gapSeconds(Math.abs(target.gap));
  const name = escapeHtml(target.name);
  const aim = target.gap === 0 ? t(`Samma tid som ${name}. Håll jämna steg!`, `Level with ${name}. Match their pace!`)
    : target.gap > 0 ? t(`Ta in <b>${gap} s</b> på ${name}.`, `Gain <b>${gap} s</b> on ${name}.`)
    : t(`Du har <b>${gap} s</b> till godo på ${name}.`, `You lead ${name} by <b>${gap} s</b>.`);
  const rate = target.perKm ? `<div>≈ ${gapSeconds(target.perKm)} s/km · ${decimal(km)} km ${t("kvar", "left")}</div>` : "";
  const others = nearby.map((r) => {
    const delta = r.gap === 0 ? t("lika", "level") : `${gapSeconds(Math.abs(r.gap))} s ${r.gap > 0 ? t("före", "ahead") : t("efter", "behind")}`;
    return `<div>${ordinal(r.place)} ${escapeHtml(r.name)} · ${delta}</div>`;
  }).join("");
  const projection = comparison
    ? `<div class="note-line">${t("Riktmärke mot rivalen", "Estimated target")} <b>${formatTime(comparison.estimate)}</b><br>${t("Ditt rekord", "Your best")} ${formatTime(comparison.best)}</div>`
    : "";
  return `<div class="decider"><div class="section"><h2>${title}</h2>${aim}${rate}<div class="note-line">${t("Du ligger", "You're")} ${ordinal(place)}</div>${others}${projection}</div></div>`;
}

/** The championship standings: position, name and total time, gap to the leader. */
export function standingsHtml(table: EventStanding[]) {
  const lead = table[0]!.total;
  const rows = table
    .map((s, i) => {
      const name = s.player ? `<b>${tn(s.name)}</b>` : s.name;
      const gap =
        i === 0 ? formatTime(s.total) : `+${gapSeconds(s.total - lead)}`;
      return `<tr${s.player ? ' class="you"' : ""}><th>${trophy(s.place ?? i + 1)}${name}${s.bonus ? ` <small>−${s.bonus} s</small>` : ""}</th><td>${gap}</td></tr>`;
    })
    .join("");
  return `<table class="specs standings"><tr class="head"><th></th><td>${t("totalt", "total")}</td></tr>${rows}</table>`;
}

/** The result of the latest stage: position, name, time and gap to the stage winner. */
function legResultHtml(table: EventStanding[]) {
  const byLeg = [...table].sort((a, b) => a.last - b.last);
  const best = byLeg[0]!.last;
  const rows = byLeg
    .map((s, i) => {
      const name = s.player ? `<b>${tn(s.name)}</b>` : s.name;
      return `<tr${s.player ? ' class="you"' : ""}><th>${posBadge(s.bonus === undefined ? i + 1 : byLeg.findIndex(row => row.last === s.last) + 1)}${name}${s.bonus ? ` <small>−${s.bonus} s</small>` : ""}</th><td>${formatTime(s.last)}</td><td>${i === 0 ? "" : `+${gapSeconds(s.last - best)}`}</td></tr>`;
    })
    .join("");
  return `<table class="specs standings">${rows}</table>`;
}

/**
 * The second screen of the final result: the stage records in the class it was driven in (and whether this run set them), then facts about
 * the run and the player's earlier runs of the championship. `before` is the history before this run was logged.
 */
function finalFactsHtml(story: FinishStory, def: ChampionshipDef, p: ChampionshipProgress, times: number[], total: number, before: HistoryEntry[], prev: ReturnType<typeof finishedCount>, runs: ReturnType<typeof finishedCount>, rematch: string) {
  const tier = raceTier(p);
  const rivals = p.rivals!;
  const records = def.legs
    .map((leg, i) => {
      const stage = stageByName(leg);
      const rec = stage && loadRecord(stage, tier);
      // The record is saved at the finish, so a stage time equal to it is this run's.
      const isNew = rec?.time === times[i];
      const delta = rec && !isNew ? `<span class="delta behind">+${decimal(times[i]! - rec.time, 2)}</span>` : "";
      // The car under the stage's name, so the row fits beside the time and the badge.
      const badge = p.firsts?.includes(i) ? firstTimeChip() : `<b class="new-record">${t("NYTT REKORD", "NEW RECORD")}</b>`;
      return `<tr><th>${tn(leg)}${rec?.car ? `<small>${currentCarName(rec.car)}</small>` : ""}</th><td>${rec ? formatTime(rec.time) : "–"}</td><td>${isNew ? badge : delta}</td></tr>`;
    })
    .join("");
  const newRecords = def.legs.filter((leg, i) => {
    const stage = stageByName(leg);
    return stage && !p.firsts?.includes(i) && loadRecord(stage, tier)?.time === times[i];
  }).length;

  // Per stage: the player's position, the best rival and the gap to them (negative = ahead).
  const legs = def.legs.map((leg, i) => {
    const best = rivals.reduce((b, r) => (r.times[i]! < b.times[i]! ? r : b));
    return { leg, time: times[i]!, rival: best, gap: times[i]! - best.times[i]!, kmh: (STAGE_LENGTHS[leg] ?? 0) / 1000 / (times[i]! / 3600) };
  });
  const wins = legs.filter((l) => l.gap < 0);
  const widest = wins.reduce<(typeof legs)[number] | null>((b, l) => (!b || l.gap < b.gap ? l : b), null);
  const worst = legs.reduce((b, l) => (l.gap > b.gap ? l : b));
  const fastest = legs.reduce((b, l) => (l.kmh > b.kmh ? l : b));
  const medals = MEDALS.map((m) => [m.name, legs.filter((l) => prizeFor(l.leg, l.time, tier).medal === m.name).length] as const).filter(([, n]) => n);
  const km = championshipKm(def);

  const earlier = before.filter((e) => e.kind === "championship" && e.name === def.name);
  const earned = earlier.reduce((sum, e) => sum + e.amount, 0);

  const row = (label: string, value: string) => `<tr><th>${label}</th><td>${value}</td></tr>`;
  const tile = (label: string, value: string, detail = "") => `<div><small>${label}</small><b>${value}</b>${detail ? `<span>${detail}</span>` : ""}</div>`;
  const tiles = [
    tile(t("Etappsegrar", "Stage wins"), `${wins.length}/${def.legs.length}`),
    newRecords && tile(t("Nya rekord", "New records"), `${newRecords}/${def.legs.length}`),
    tile(t("Snittfart", "Average"), `${Math.round(km / (total / 3600))} km/h`, `${decimal(km)} km`),
    tile(t("Svårighet", "Difficulty"), DIFFICULTY_LABEL[difficultyOf(p)]),
    tile(t("Kört", "Driven"), runs.driven === 1 ? t("första gången", "the first time") : t(`${runs.driven} gånger`, `${runs.driven} times`), runs.driven === 1 ? "" : t(`vunnet ${runs.won}`, `won ${runs.won}`)),
  ];
  const facts = [
    rematch && row(t("Inbördes möten", "Head-to-head"), `<span class="rematch">${rematch}</span>`),
    medals.length && row(t("Medaljtider", "Medal times"), medals.map(([m, n]) => `${n} ${tn(m)}`).join(", ")),
    story.lateLead && row(t("Sista etappen", "Final stage"), story.margin <= 0 ? t("Tog ledningen", "Took the lead") : t("Tappade ledningen", "Lost the lead")),
    story.comeback > 0 && row(t("Upphämtning", "Comeback"), `${ordinal(Math.max(...story.positions))} → ${ordinal(story.positions.at(-1)!)}`),
    story.recovered > 0 && row(t("Intaget på ledaren", "Deficit erased"), `${gapSeconds(story.recovered)} s`),
    widest && row(t("Störst ledning", "Biggest margin"), `${tn(widest.leg)}, ${gapSeconds(-widest.gap)} s ${t("före", "ahead of")} ${widest.rival.name}`),
    worst.gap > 0 && row(t("Tuffast", "Toughest"), `${tn(worst.leg)}, ${gapSeconds(worst.gap)} s ${t("efter", "behind")} ${worst.rival.name}`),
    row(t("Snabbast", "Fastest"), `${tn(fastest.leg)}, ${Math.round(fastest.kmh)} km/h`),
    prev.best !== undefined && row(t("Personbästa", "Personal best"), total < prev.best ? `<b class="ahead">${t("nytt!", "new!")} −${decimal(prev.best - total, 2)} s</b>` : `${formatTime(prev.best)}${prev.car ? ` (${currentCarName(prev.car)})` : ""}`),
    earned > 0 && row(t("Intjänat här förut", "Earned here before"), formatMoney(earned)),
  ];
  return `<div class="facts">${tiles.filter(Boolean).join("")}</div><div class="section"><h2>${t("Höjdpunkter", "Highlights")}</h2><table class="specs">${facts.filter(Boolean).join("")}</table></div><div class="section"><h2>${t("Etapprekord", "Stage records")} <span class="chip">${classLabel(tier)}</span></h2><table class="specs standings records">${records}</table></div>`;
}

/** The last screen of the final result: what the championship paid and cost. Achievements pay outside it. */
function financesHtml(place: number, prize: number, bonus: 0 | { name: string; amount: number }, bill: ReturnType<typeof serviceBill>, repairs: number, extra: { name: string; amount: number } | undefined) {
  const signed = (n: number) => `${n < 0 ? "−" : n > 0 ? "+" : ""}${formatMoney(Math.abs(n))}`;
  const row = (label: string, amount: number, detail = "") => `<tr><th>${label}${detail ? `<small>${detail}</small>` : ""}</th><td>${signed(amount)}</td></tr>`;
  // The bill is after the discounts, which get rows of their own; nothing is charged under ?unlock.
  const { cost, saved, items } = devUnlock ? { cost: 0, saved: [], items: [] } : bill;
  const discount = saved.reduce((sum, s) => sum + s.amount, 0);
  const sponsor = (name: string, label: string) => `<span class="by">${logoPlate(companyOf(name)!.sponsor)}${label}</span>`;
  const rows = [
    bonus && row(sponsor(bonus.name, t("Huvudsponsor", "Main sponsor")), bonus.amount),
    extra && row(extra.name, extra.amount),
    row("Service", -(cost + discount), items.length ? `${items.map((i) => i.name).join(", ")} · ${t("högst halva prissumman", "up to half the prize")}` : ""),
    ...saved.map((s) => row(sponsor(s.name, t("Rabatt", "Discount")), s.amount)),
    row(t("Reparationer", "Repairs"), -repairs),
  ];
  return `<div class="finances"><div class="purse">${place <= 3 ? trophy(place) : FLAG}${prizeLine(prize)}</div><table class="specs standings records">${rows.filter(Boolean).join("")}</table><div class="net"><span>${t("Netto", "Net")}</span><b>${signed(prize + (extra?.amount ?? 0) + (bonus ? bonus.amount : 0) - cost - repairs)}</b></div></div>`;
}

/** After a championship stage: its result, then the standings and service, or the final result. `first`: there was no record to beat. */
export async function championshipLegDone(
  p: ChampionshipProgress,
  time: number,
  resultBody: string,
  first: boolean,
  damage: CarDamage,
  showCar: (d: CarDamage) => Showroom,
): Promise<{ tyre: TyreType } | { prize: number }> {
  const def = enteredEvent(p);
  const times = [...p.times, time];
  const total = times.reduce((a, b) => a + b, 0);
  // Another tab, or a finish that came twice, may have counted this stage or ended the championship: it pays once.
  const stored = loadChampionship();
  if (stored?.id !== p.id || stored.seed !== p.seed || stored.leg !== p.leg || stored.attemptId !== p.attemptId) {
    await showMenu({
      title: tn(def.name),
      side: true,
      hero: true,
      body: `${resultBody}<div class="note-line">${t("Etappen är redan räknad eller mästerskapet avslutat, så tiden ger inget mer.", "The stage has already been counted or the championship ended, so this time adds nothing.")}</div>`,
      items: [{ label: t("Till karriären", "To the career"), value: 0 }],
    });
    return { prize: 0 };
  }
  const tier = raceTier(p);
  const run: RunEvent = { mode: "championship", stage: def.legs[p.leg]!, car: p.car, tier, time, before: p.damage, after: damage };
  // Kept in the progress, so the championship knows at its end whether any stage added damage.
  const scuffed = !!p.scuffed || addedDamage(p.damage, damage);
  p = { ...raceRivals(p, time), ...(scuffed && { scuffed }), ...(first && { firsts: [...(p.firsts ?? []), p.leg] }) };
  const table = scoreEvent(def, times.length, standings(p.rivals!, times));
  const player = table.find(s => s.player)!;
  const place = player.place ?? table.indexOf(player) + 1;
  const legRows = times.map((own, i) => {
    const rank = player.bonus !== undefined && i === def.legs.length - 1
      ? rankOf(player.last, table.map(s => s.last))
      : rankOf(own, p.rivals!.map(v => v.times[i]!));
    return `<tr><th>${tn(def.legs[i]!)}</th><td>${formatTime(own)}${posBadge(rank)}</td></tr>`;
  }).join("");

  if (times.length === def.legs.length) {
    const career = loadCareer().career;
    const cup = isCup(p.id) ? p.id : undefined;
    if (cup || p.id === MASTERS.id) {
      const settled = cup ? refreshChallenge(finishCup(career, p, place, player.total)) : finishMasters(career, p, time);
      const bonus = player.bonus === undefined ? "" : `<tr><th>${t("Körtid", "Elapsed time")}</th><td>${formatTime(total)}</td></tr>
        <tr><th>${t("Finalbonus", "Final stage bonus")}</th><td>${player.bonus ? "−" : ""}${player.bonus} s</td></tr>`;
      commit(settled);
      saveChampionship(null);
      const key = cup ?? MASTERS_TROPHY;
      const claimed = !career.specialClaims?.includes(key) && settled.specialClaims?.includes(key);
      const prize = settled.money - career.money;
      const award = !claimed || (cup && prize) ? "" : cup
        ? cupReward(cup) + " · " + t("Upplåst i garaget under Utseende", "Unlocked in the garage under Looks")
        : mastersTrophy();
      const victory = cup ? t("Du vann cupen!", "You won the cup!") : t("Du vann Mästarfinalen!", "You won the Masters Final!");
      const firstMastersWin = !cup && claimed;
      if (firstMastersWin) {
        applause();
        await mastersEnding(settled, p.car, player.total);
      }
      await showMenu({
        title: tn(def.legs[p.leg]!),
        subtitle: tn(def.name),
        side: true,
        hero: true,
        body: `${resultBody}${legResultHtml(table)}`,
        items: [{ label: t("Se slutresultat", "See the final result"), value: 0 }],
      });
      if (!firstMastersWin && (cup || place <= 3)) applause();
      if (place === 1) confetti();
      await showMenu({
        title: tn(def.name),
        subtitle: cup ? t("Cupresultat", "Cup result") : undefined,
        side: true,
        hero: true,
        body: `${placingHtml(place, table.length, t("Du kom", "You finished"), victory)}${award}${prize ? prizeLine(prize) : ""}
          <div class="section"><h2>${t("Slutställning", "Final standings")}</h2>${standingsHtml(table)}</div>
          <div class="section"><table class="specs standings">${legRows}${bonus}<tr class="total"><th>${t("Totalt", "Total")}</th><td>${formatTime(player.total)}</td></tr></table></div>`,
        items: [{ label: t("Till karriären", "To the career"), value: 0 }],
      });
      return { prize };
    }
    const story = finishStory(p.rivals!, times);
    const { prize } = championshipPrize(def, tier, place, difficultyOf(p), hasWon(career, def, tier, difficultyOf(p)));
    const bonus = mainBonus(career, p.car, prize);
    const won = withFinish(place === 1 ? withWin(career, def, tier, difficultyOf(p)) : career, def, place, total, p.car, tier);
    // For the career menu's notices, on the other side of the page reload, and the Ny badges in the championship menu.
    const unlocked = newUnlocks(career, won, entryTiers);
    saveUnlocks(unlocked);
    // A championship already open in another class is not new: the notice about the class is enough.
    const fresh = { cars: unlocked.cars, championships: unlocked.championships.filter((id) => !entryTiers(career, championshipById(id)!).length) };
    for (const kind of ["championships", "cars"] as const) saveNew(kind, [...new Set([...loadNew(kind), ...fresh[kind]])]);
    const finished = logged(
      {
        ...won,
        money: career.money + prize + bonus,
      },
      {
        kind: "championship",
        name: def.name,
        car: p.car,
        tier,
        place,
        of: table.length,
        time: total,
        ...historyDifficulty(difficultyOf(p)),
        amount: prize + bonus,
      },
    );
    const event = championshipEvent(career, def, p.car, place, difficultyOf(p), times, !scuffed, p.repairs ?? 0, p.spec);
    const bill = serviceBill(career, p.car, championshipKm(def) * 1000, prize);
    const earned = afterRun(settleService(finished, p.car, bill), run, event);
    const facts = finishFacts(def, p, times, story, prize, bonus, bill, earned.awards);
    const settled = challengeFinish(invite(recordFinish(earned.career, facts), unlocked.tiers), def.id, place, facts);
    const active = currentChallenge(career);
    const extra = active && settled.challenge?.state === "won"
      ? { name: challengeTitle(active), amount: challengePrize(active.id) } : undefined;
    const factory = settled.invitation;
    saveAwards(settled, earned.awards);
    saveChampionship(null);
    await showMenu({
      title: championshipStageTitle(def, times.length - 1),
      side: true,
      hero: true,
      body: `${resultBody}${legResultHtml(table)}`,
      items: [{ label: earned.awards.some((a) => a.kind === "level") ? t("Fortsätt", "Continue") : t("Se slutresultat", "See the final result"), value: 0 }],
    });
    await celebrateLevels(earned.awards);
    // Three screens of their own, the final result, its numbers and its money: just the car and them, no other UI.
    document.body.classList.add("final-results");
    applause();
    if (place === 1) confetti();
    const headline = finishHeadline(story, career.logbooks?.[p.car]?.closest?.value);
    const eliteAward = place === 1 && difficultyOf(p) === "elite"
      ? `<div class="note-line">${eliteTrophy()}${t("Elitseger", "Elite win")}${career.eliteWins?.length ? "" : " · " + tn(ELITE_RIMS.name) + " " + t("upplåsta i garaget", "unlocked in the garage")}</div>` : "";
    const details = await showMenu({
      title: `<span class="rally-name">${tn(def.name)}</span>`,
      subtitle: t("Slutresultat", "Final result"),
      side: true,
      hero: true,
      body: `${placingHtml(place, table.length, t("Du kom", "You finished"), headline)}${place !== 1 && headline ? `<b>${headline}</b>` : ""}${eliteAward}${prizeLine(prize)}${bonus ? `<div class="note-line">${mainOn(career, p.car)!.sponsor.name} <span class="ahead">+${formatMoney(bonus)}</span></div>` : ""}${awardLines(earned.awards.filter((a) => a.kind !== "level"))}<div class="section"><h2>${t("Slutställning", "Final standings")}</h2>${standingsHtml(table)}</div><div class="section"><h2>${t("Dina etapper", "Your stages")}</h2><table class="specs standings">${legRows}<tr class="total"><th>${t("Totalt", "Total")}</th><td>${formatTime(total)}</td></tr></table></div>`,
      items: [
        { label: t("Se ekonomin", "See the finances"), value: false },
        { label: t("Se siffrorna", "See the numbers"), value: true },
      ],
    });
    if (details) await showMenu({
      title: `<span class="rally-name">${tn(def.name)}</span>`,
      subtitle: t("I siffror", "By the numbers"),
      side: true,
      hero: true,
      body: finalFactsHtml(story, def, p, times, total, career.history ?? [], finishedCount(career, def, tier), finishedCount(won, def, tier), rematchHeadline(p, career.rivalHistory, settled.rivalHistory)),
      items: [{ label: t("Se ekonomin", "See the finances"), value: 0 }],
    });
    await showMenu({
      title: `<span class="rally-name">${tn(def.name)}</span>`,
      subtitle: t("Ekonomiskt resultat", "Financial result"),
      side: true,
      hero: true,
      body: financesHtml(place, prize, bonus && { name: mainOn(career, p.car)!.sponsor.name, amount: bonus }, bill, p.repairs ?? 0, extra) +
        (currentChallenge(career) && settled.challenge?.state === "expired" ? line(t("Inbjudan har löpt ut.", "The invitation has expired.")) : "") +
        (factory && factory.id !== career.invitation?.id && pending(factory)
          ? line(t(`${TESTS[factory.id].car.split(" ")[0]} bjuder in dig till ett fabrikstest. Se Specialtävlingar i karriärmenyn.`, `${TESTS[factory.id].car.split(" ")[0]} invited you to a factory test. See Special events in the career menu.`), "ahead")
          : ""),
      items: [{ label: t("Avsluta mästerskapet", "Finish the championship"), title: "", note: t("Bilen lagas och står hel i garaget.", "The car is repaired and waits intact in the garage."), value: 0 }],
    });
    document.body.classList.remove("final-results");
    return { prize: prize + bonus + (extra?.amount ?? 0) };
  }

  // Saved right away, so the stage counts even if the tab is closed before service.
  saveChampionship(afterLeg(p, time, damage, false));
  const earned = isCup(p.id) || p.id === MASTERS.id ? null : afterRun(loadCareer().career, run);
  if (earned) saveAwards(earned.career, earned.awards);
  await showMenu({
    title: championshipStageTitle(def, times.length - 1),
    side: true,
    hero: true,
    body: `${resultBody}${earned ? awardLines(earned.awards.filter((a) => a.kind !== "level")) : ""}${legResultHtml(table)}`,
    items: [{ label: t("Fortsätt", "Continue"), value: 0 }],
  });
  if (earned) await celebrateLevels(earned.awards);
  // The standings on a screen of their own after the stage result, as the final result follows the last stage.
  await showMenu({
    title: `<span class="rally-name">${tn(def.name)}</span>`,
    side: true,
    hero: true,
    subtitle: t(`Ställning efter etapp ${times.length} av ${def.legs.length}`, `Standings after stage ${times.length} of ${def.legs.length}`),
    body: `${placingHtml(place, table.length, t("Du ligger", "You're"))}${standingsHtml(table)}`,
    items: [{ label: t("Fortsätt", "Continue"), value: 0 }],
  });

  const left = await beforeLeg(
    def,
    p.car,
    times.length,
    damage,
    showCar,
    legWeather(p, times.length),
  );
  if (!left) return { prize: 0 };
  // p is from before service, which saved the repairs paid there.
  saveChampionship({ ...afterLeg(p, time, left.damage, repairCost(left.damage) === 0), repairs: loadChampionship()?.repairs });
  return left.later ? { prize: 0 } : { tyre: left.tyre };
}

/**
 * Before stage `leg` (0-based): a preview of the stage and service where the player repairs with their own money,
 * drives on damaged, saves for later (`pausable`) or retires. Returns the car's damage and whether
 * the player chose to continue later, or null if the championship was abandoned. Start goes via the tyre choice, whose
 * Back leads to the screen where start was chosen (the preview or service).
 */
async function beforeLeg(
  def: ChampionshipDef,
  car: string,
  leg: number,
  damage: CarDamage,
  showCar: (d: CarDamage) => Showroom,
  weather: Weather,
  pausable = leg > 0,
  entry?: ChampionshipProgress,
): Promise<
  | { damage: CarDamage; later: true }
  | { damage: CarDamage; later: false; weather: Weather; tyre: TyreType }
  | null
> {
  const nextName = def.legs[leg]!;
  const nextStage = eventStage(def, leg);
  const service = hasServiceBefore(def, leg);
  const briefing = () => {
    const text = legBrief(def, leg, damage);
    return text ? `<div class="decider">${text}</div>` : "";
  };
  weather = forcedWeather() ?? weather;
  // The tent opens on the first visit to service and stays behind the preview. Before the first stage the car stands
  // in the garage from the start.
  let room: Showroom | null = leg === 0 ? showCar(damage) : null;
  let message = "";
  let atService = false;
  // The row last chosen at service, so the highlight stays after a repair.
  let chosen: RepairPart | "all" | "go" | "back" | undefined;
  let countFrom = loadCareer().career.money;
  // After the first stage the car is the one entered, whatever the garage has.
  const progress = pausable ? loadChampionship() : null;
  const spec = progress?.spec;
  const battle = rulesOf(def).scoring === "total" && progress && progress.id === def.id && leg === def.legs.length - 1 && nextStage
    ? deciderHtml(progress, nextStage, weather) : "";
  const model = (spec && raceModel(spec)) ?? ownedModels(loadCareer().career).find((m) => nameOf(m) === car)!;
  const hasBar = model.make().lightBar;
  const start = async () => {
    const tyre = await pickTyre(nextStage!, weather, model, true, leg, def, room, spec?.parts, damage.lightBar === 1, entry ?? (leg === 0 ? progress : null));
    if (!tyre) return null;
    room?.close();
    return { damage, later: false as const, weather, tyre };
  };
  // A new entry: Start in the calendar goes straight to the tyres, and Back from them returns to it.
  if (entry) {
    const s = await start();
    if (!s) room?.close();
    return s;
  }
  for (;;) {
    // The tent keeps the light of the stage just driven, but the car is made ready for the next one.
    if (nextStage) {
      const mount = stageLights(nextStage);
      const fitted = hasBar && damage.lightBar !== 1 ? mount : "off";
      room?.lightBar(mount, startBeams(nextStage.light, weather, fitted));
    }
    // With the sponsors' discounts; 0 exactly when nothing is damaged.
    const replace = damage.lightBar === 1;
    const quotes = repairQuotes(loadCareer().career, damage, car);
    const cost = Object.values(quotes).reduce((sum, q) => sum + q.price, 0);
    if (!atService) {
      const page = { title: championshipStageTitle(def, leg), stageName: nextName, room, weather };
      const c = await showStagePage<"service" | "go" | "later" | "abort">(nextStage, {
        ...page,
        itemsIntro: battle + briefing(),
        items: [
          ...(service
            ? [{ label: t("Till service", "To service"), value: "service" as const }]
            : []),
          // The stage starts from the tyres' screen after this one, so this row leads there rather than saying Starta etappen twice.
          {
            label: t("Till start", "To the start"),
            detail: cost > 0 ? t("utan att laga", "without repairing") : undefined,
            value: "go",
          },
          ...(pausable
            ? [{ label: t("Spara och fortsätt senare", "Save and continue later"), value: "later" as const }]
            : []),
          { label: def.id === MASTERS.id ? t("Avbryt finalen", "Retire from the final") : isCup(def.id) ? t("Avbryt cupen", "Retire from the cup") : t("Avbryt mästerskapet", "Retire from the championship"), value: "abort" },
        ],
        cancel: service ? "service" : pausable ? "later" : "abort",
      });
      if (c === "go") {
        const s = await start();
        if (s) return s;
        continue;
      }
      if (c === "later") {
        room?.close();
        return { damage, later: true };
      }
      if (c === "abort") {
        if (await confirmAbort((choices) => showStagePage(nextStage, { ...page, ...choices }))) {
          room?.close();
          return null;
        }
        continue;
      }
      atService = true;
      room ??= showCar(damage);
      continue;
    }
    const money = loadCareer().career.money;
    const parts = Object.fromEntries(Object.entries(quotes).map(([k, q]) => [k, q.price])) as Record<RepairPart, number>;
    const broken = (Object.keys(parts) as RepairPart[]).filter(
      (k) => parts[k] > 0,
    );
    const menu = showMenu<RepairPart | "all" | "go" | "back">({
      title: `<small class="rally">${t("Nästa", "Next")}: ${tn(nextName)}</small>Service`,
      initial: chosen,
      subtitle: cash(formatMoney(countFrom)),
      side: true,
      // Over the tent and the car, the choices in a column like the garage's upgrades.
      hero: true,
      carView: true,
      backWithItems: true,
      body: `${briefing()}${message}${damageHtml(damage, tierOf(car))}${bodyBillHtml(damage, tierOf(car), quotes.body)}${cost > 0 ? `<div class="prize cost"><small>${t("Totalt", "Total")}</small><b>${formatMoney(cost)}</b></div>` : `<div class="note-line">${t("Bilen är hel.", "The car is intact.")}</div>`}`,
      items: [
        ...(broken.length > 1
          ? [
              {
                label: replace ? t("Laga allt och köp ny ramp", "Repair all and buy new lights") : t("Laga allt", "Repair everything"),
                detail: formatMoney(cost),
                value: "all" as const,
                denied: () => money < cost && poor(cost),
                confirm: () => replace ? t(`Laga allt och köp en ny ljusramp för ${formatMoney(cost)}?`, `Repair all and buy new lights for ${formatMoney(cost)}?`) : t(`Laga allt för ${formatMoney(cost)}?`, `Repair everything for ${formatMoney(cost)}?`),
              },
            ]
          : []),
        ...broken.map((k) => ({
          label: replace && k === "lightBar" ? t("Köp ny ljusramp", "Buy new auxiliary lights") : `${t("Laga", "Repair")} ${PART_NAMES[k]}`,
          detail: priceHtml(quotes[k]),
          note: byLine(loadCareer().career, quotes[k]).slice(3) || undefined,
          value: k,
          denied: () => money < parts[k] && poor(parts[k]),
          confirm: () => replace && k === "lightBar" ? t(`Köp en ny ljusramp för ${formatMoney(parts[k])}?`, `Buy new auxiliary lights for ${formatMoney(parts[k])}?`) : t(`Laga ${PART_NAMES[k]} för ${formatMoney(parts[k])}?`, `Repair ${PART_NAMES[k]} for ${formatMoney(parts[k])}?`),
        })),
        {
          label: cost > 0 ? t("Kör vidare utan att laga", "Drive on without repairing") : t("Kör nästa etapp", "Drive the next stage"),
          value: "go",
        },
        backItem("back"),
      ],
      cancel: "back",
    });
    if (countFrom !== money)
      countUp(countFrom, money);
    countFrom = money;
    const c = await menu;
    chosen = c === "back" ? undefined : c;
    if (c === "back") {
      atService = false;
      message = "";
      continue;
    }
    if (c !== "go") {
      const fix = c === "all" ? broken : [c];
      const price = c === "all" ? cost : parts[c];
      // Read again: a sync may have brought a newer career while the menu was open.
      const career = loadCareer().career;
      if (career.money < price) {
        message = `<div class="behind">${poor(price)}</div>`;
        continue;
      }
      const saved = fix.reduce((sum, k) => sum + quotes[k].list - quotes[k].price, 0);
      commit(accountFor({ ...career, money: career.money - price }, car, "repairs", price, saved));
      coins();
      damage = fix.reduce(repairPart, damage);
      // Saved along with the money, so closing the page at service can't lose a paid repair.
      const progress = loadChampionship();
      if (progress) saveChampionship({ ...progress, damage: repairCost(damage) === 0 ? null : damage, repairs: (progress.repairs ?? 0) + price });
      room?.repair(fix);
      message = `<div class="ahead">${replace && fix.includes("lightBar") ? t("Ny ramp monterad", "New lights fitted") : c === "all" ? t("Lagad", "Repaired") : `${t("Lagade", "Repaired")} ${PART_NAMES[c]}`} ${t("för", "for")} ${formatMoney(price)}.</div>`;
      continue;
    }
    const s = await start();
    if (s) return s;
  }
}
