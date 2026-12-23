/** The career menus: overview with daily bonus, garage with upgrades, and car dealer. */

import type { CareerState, HistoryEntry } from "../account/protocol";
import { caughtUp, syncNow } from "../account/sync";
import { devUnlock, sponsorDeals } from "../dev";
import type { PickOptions, Showroom } from "../carSelect";
import { decimal, locale, ordinal, t, tn } from "../i18n";
import { applause, backItem, coins, LOCK_ICON, fitMaps, moveClick, setHeroImage, showMenu, stepArrow, type MenuOptions } from "../menu";
import { showToast } from "../toast";
import { confetti } from "../confetti";
import { CHAMPIONSHIP_IMAGES, carImage, classImage, stageBackdrop } from "../images";
import { flyMap } from "../mapFlight";
import { CARS, type CarModel, type Sponsor } from "../physics/params";
import { drawLogo } from "../render/logos";
import { stageByName, type StageDef } from "../physics/stage";
import { factTile, pickStage, showStagePage, stagePreviewHtml, warmStage, warmWhenIdle, stageTitle, unlockedStageCount } from "../stageMenu";
import { stageBoardMenu } from "../boardMenu";
import { rollWeather, type Weather } from "../physics/weather";
import type { TyreType } from "../physics/surfaces";
import { forcedWeather, pickSetting, pickTyre } from "../tyreMenu";
import {
  applyUpgrades,
  awaitsFirstCar,
  carriesDeals,
  dealDecals,
  dressWorks,
  mainBonus,
  mainOn,
  quote,
  sponsorsOf,
  type Quote,
  buyCar,
  salePrice,
  sellCar,
  SERVICE,
  WORKSHOP_RATE,
  serviceBill,
  settleService,
  buyPaint,
  fitRims,
  isWorks,
  buyUpgrade,
  fitPart,
  fittedLevels,
  HANDBRAKE_NOTICE,
  offerPart,
  ownsPaint,
  ownsPart,
  paintQuote,
  PAINTS,
  CAR_PRICES,
  claimDailyBonus,
  formatMoney,
  levelOf,
  localDay,
  logged,
  FINISH_PRIZE,
  MEDALS,
  currentCarName,
  prizeFor,
  stageTargets,
  TIER_PRIZE,
  tierInfo,
  tierLabel,
  tierOf,
  TIERS,
  type Tier,
  upgradesFor,
  settingOf,
  type Upgrade,
  type BuyResult,
} from "./career";
import {
  lengthHeading,
  afterLeg,
  CHAMPIONSHIPS,
  championshipById,
  championshipPrize,
  difficultyOf,
  carUnlocked,
  championshipUnlocked,
  closestTier,
  TIER_WINS,
  openTiers,
  tierHint,
  wonTiers,
  bestPlace,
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
  legWeather,
  newProgress,
  newUnlocks,
  raceRivals,
  championshipKm,
  championshipMedals,
  partCosts,
  repairCost,
  repairPart,
  repairQuotes,
  type RepairPart,
  type CarDamage,
  type ChampionshipDef,
  type ChampionshipProgress,
  type Unlocks,
} from "./championship";
import { RIVAL_COUNT, standings, type Standing } from "./rivals";
import { DIFFICULTY_LABEL, settings } from "../settings";
import { formatTime, lampStatus } from "../hud";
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
import { DEAL_FINISHES, DEAL_WINS, declineOffer, endDeal, finishesLeft, mainOffers, partsGain, replacedBy, signDeal, sponsorOffers, winCount, withOffers } from "./deals";
import { companyOf, mainSponsor, partners, rateOf, type Company } from "./sponsors";
import { carLevel, LEVEL_PAINTS, LEVEL_RIMS, levelProgress, MAX_LEVEL, statsOf } from "./levels";
import {
  loadCareer,
  loadChampionship,
  loadNew,
  saveNew,
  saveCareer,
  saveChampionship,
  saveUnlocks,
  takeStartMoney,
  takeUnlocks,
} from "./store";

const nameOf = (m: CarModel) => m.make().name;

/** Saves a changed career and syncs it with the account. */
export function commit(career: CareerState) {
  saveCareer(career);
  void syncNow();
}

/** The notices for what a career earned: each car's new level, and the achievements, one by one or, when many come at once, together. */
function awardNotices(awards: Award[]): Notice[] {
  const notices: Notice[] = awards
    .filter((a) => a.kind === "level")
    .map((a) => ({
      html: `${t(`${a.car} nådde nivå ${a.level}!`, `The ${a.car} reached level ${a.level}!`)} <span class="ahead">+${formatMoney(a.prize)}</span>${
        LEVEL_PAINTS.some((p) => p.level === a.level) && !isWorks(a.car) ? ` ${t("Ny lack i garaget.", "A new paint in the garage.")}` : ""
      }${LEVEL_RIMS.some((r) => r.level === a.level) ? ` ${t("Nya fälgar i garaget.", "New rims in the garage.")}` : ""}`,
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

/** Saves a career that earned awards and shows them as notices, e.g. at the finish; without a Visa button, since the career menu isn't there. */
function commitAwards(career: CareerState, awards: Award[]) {
  commit(career);
  markNew(awards);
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

/** A car as it is in the career that `read` gives, which is read when the car is built, so a purchase or new paint shows up immediately. */
function modelIn(m: CarModel, read: () => CareerState): CarModel {
  const car = nameOf(m);
  const main = () => (sponsorDeals ? mainOn(read(), car) : undefined);
  return {
    ...m,
    make: () => applyUpgrades(m.make(), fittedLevels(read(), car)),
    // A works car's livery carries its sponsor; its parts add no decals.
    // With sponsor deals, the name of a part's maker is no longer on the car for free.
    sponsors: () => {
      if (sponsorDeals) return dealDecals(read(), car);
      return isWorks(car) ? [] : sponsorsOf(fittedLevels(read(), car));
    },
    // The main sponsor's colours go over the driver's own, which are kept for when the deal ends.
    get paint() {
      return main()?.livery!.paint ?? read().garage[car]?.paint ?? m.paint;
    },
    get rims() {
      return main()?.rims ?? read().garage[car]?.rims;
    },
    get livery() {
      const livery = main()?.livery;
      return livery ? () => livery : m.livery;
    },
  };
}

/** Owned cars. */
export const ownedModels = (career: CareerState): CarModel[] => CARS.filter((m) => career.garage[nameOf(m)]).map((m) => modelIn(m, () => loadCareer().career));

type Pick = (
  models: CarModel[],
  opts?: PickOptions,
) => Promise<CarModel | null>;
/** Opens the service tent after a stage, with the car and its damage. */
/** The car in a room behind the menus: the service tent after `stage`, or without one the garage. */
type ShowCar = (model: CarModel, damage: CarDamage | null, stage?: StageDef) => Showroom;

/** The denied text shown in the row when the money doesn't reach. */
const poor = (price: number) => t(`Du har inte råd: det kostar ${formatMoney(price)}.`, `You can't afford it: it costs ${formatMoney(price)}.`);

/** A price, with the ordinary one struck through before it where a sponsor gives a discount. */
const priceHtml = (q: Quote) => (q.by ? `<s>${formatMoney(q.list)}</s> ${q.price ? formatMoney(q.price) : t("gratis", "free")}` : formatMoney(q.price));
const percent = (c: Company, rate = c.rate) => `${c.tier === "main" ? "+" : "−"}${Math.round(rate * 100)}${t(" %", "%")}`;
/** Who gives the discount, after a row's text. */
const byLine = (career: CareerState, q: Quote) => (q.by ? ` · ${q.by.sponsor.name} ${percent(q.by, rateOf(career, q.by))}` : "");

/** A garage screen's heading with the car on a line above it, as a stage's rally above its name. */
const carTitle = (car: string, title: string) => `<small class="rally">${car}</small>${title}`;
/** The wallet under a heading: a slanted plate with a yellow label and the amount (countUp animates it). */
const cash = (money: string) => `<span class="cash"><small>${t("Kassa", "Cash")}</small><b>${money}</b></span>`;

/** The question a part's row flips to: it replaces the row, so it names the part. */
const buyFor = (name: string, price: number) => t(`Köpa ${name} för ${formatMoney(price)}?`, `Buy ${name} for ${formatMoney(price)}?`);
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

/** What to drive: car, stage, (for championships) the progress, and the weather and tyres. */
interface Launch {
  model: CarModel;
  stage: StageDef;
  championship: ChampionshipProgress | null;
  weather: Weather;
  tyre: TyreType;
}

/** The next stage of a championship in progress, with the car and its upgrades, or null. */
export function resumeChampionship(): Omit<Launch, "weather" | "tyre"> | null {
  const p = loadChampionship();
  const def = p && championshipById(p.id);
  const stage = def && stageByName(def.legs[p.leg]!);
  const model =
    p && ownedModels(loadCareer().career).find((m) => nameOf(m) === p.car);
  return p && stage && model ? { model, stage, championship: p } : null;
}

type Abort = "abort" | "stay";
/**
 * Confirms retiring from the championship. The car is repaired for free, but there is no prize money. `ask` shows the
 * choices on the page the question was opened from, so what is behind them stays.
 */
export async function confirmAbort(ask: (choices: { subtitle: string; items: MenuOptions<Abort>["items"]; cancel: Abort }) => Promise<Abort>): Promise<boolean> {
  const c = await ask({
    subtitle: t("Avbryta mästerskapet?", "Retire from the championship?"),
    items: [
      { label: t("Fortsätt mästerskapet", "Continue the championship"), value: "stay" },
      {
        label: t("Avbryt och laga bilen gratis", "Retire and repair the car for free"),
        note: t("Du får inga prispengar för mästerskapet.", "You get no prize money for the championship."),
        value: "abort",
      },
    ],
    cancel: "stay",
  });
  if (c === "abort") saveChampionship(null);
  return c === "abort";
}

/**
 * A notice in the career menu (HTML). Its Visa button leads to the championship in its class, to the first of the cars
 * at the dealer, to a car in the garage, to the achievements or to the sponsors.
 */
interface Notice {
  html: string;
  champ?: ChampionshipDef;
  cars?: string[];
  garage?: string;
  achievements?: true;
  sponsors?: true;
}

/** Two to ten as the first word of a sentence; digits beyond that. */
const countWord = (n: number) =>
  t(["Två", "Tre", "Fyra", "Fem", "Sex", "Sju", "Åtta", "Nio", "Tio"], ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"])[n - 2] ?? String(n);

/** The notices after a championship: what the win unlocked, and the prize money. */
function noticesOf(u: Unlocks, prize: number): Notice[] {
  const champs = u.championships.flatMap((id) => championshipById(id) ?? []);
  const notices: Notice[] = [];
  if (champs.length === 1)
    notices.push({ html: t(`Mästerskapet ${tn(champs[0]!.name)} är nu upplåst!`, `The ${tn(champs[0]!.name)} championship is now unlocked!`), champ: champs[0] });
  else if (champs.length)
    notices.push({ html: t(`${countWord(champs.length)} nya mästerskap är nu upplåsta!`, `${countWord(champs.length)} new championships are now unlocked!`), champ: champs[0] });
  for (const k of u.tiers) notices.push({ html: t(`${tierLabel(k)} är nu upplåst!`, `${tierLabel(k)} is now unlocked!`) });
  if (u.cars.length === 1) notices.push({ html: t(`Bilen ${u.cars[0]} är nu upplåst!`, `The ${u.cars[0]} is now unlocked!`), cars: u.cars });
  else if (u.cars.length)
    notices.push({ html: t(`${countWord(u.cars.length)} nya bilar är nu upplåsta!`, `${countWord(u.cars.length)} new cars are now unlocked!`), cars: u.cars });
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
  gained = 0,
  resume = false,
): Promise<Launch | null> {
  const due = claimDailyBonus(loadCareer().career, localDay()).bonus > 0;
  // Without the account's latest career the bonus waits for a later visit.
  const synced = due && (await caughtUp());
  // Read after the sync, which may have brought a newer career.
  let career = loadCareer().career;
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
  if (sponsorDeals && withOffers(career) !== career && (await caughtUp())) {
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
  if (sponsorDeals && gained > 0 && mainOffers(career).length) calls.push({ html: t("Du kan välja en huvudsponsor.", "You can choose a main sponsor."), sponsors: true });
  const earned = caught.awards.reduce((sum, a) => sum + a.prize, 0);
  let countFrom = career.money - gained - bonus.bonus - earned;
  // Shown with this menu, where their Visa buttons leave from; those still up when the player moves on come back with it.
  let notices = [...noticesOf(takeUnlocks(), gained), ...awardNotices(caught.awards), ...calls];
  // Back from a page, the tab it was opened from.
  let last: string | undefined;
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
    // A new career starts without a car, and the last one can be sold: then there is only the dealer.
    const noCar = Object.keys(career.garage).length === 0;
    const firstCar = awaitsFirstCar(career);
    // Visa on a notice closes the menu with the notice's place in the list.
    let leave!: (notice: string) => void;
    const left = new Promise<string>((r) => (leave = r));
    const toasts = notices.map((n, i) => showToast(n.html, n.champ || n.cars || n.garage !== undefined || n.achievements || n.sponsors ? { label: t("Visa", "Show"), run: () => leave(`notice ${i}`) } : undefined));
    const owned = Object.keys(career.garage).map(tierOf);
    const carTier = owned.length ? (Math.max(...owned) as Tier) : 1;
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
        ? [dealerItem, backItem("back")]
        : [
            {
              label: t("Mästerskap", "Championships"),
              note: `${t(
                "Flera etapper i följd där skadorna följer med och lagas för pengar, men prispengarna är större.",
                "Several stages in a row where the damage carries over and costs money to repair, but the prize money is bigger.",
              )}${trophyCabinet(career) ?? ""}`,
              detail: ongoing
                ? `${t("Pågår", "In progress")}: ${ongoingLeg()}`
                : champsWon ? `${champsWon}/${CHAMPIONSHIPS.length} ${t("vunna", "won")}` : undefined,
              progress: ongoing || !champsWon ? undefined : champsWon / CHAMPIONSHIPS.length,
              image: CHAMPIONSHIP_IMAGES[ongoing?.id ?? CHAMPIONSHIPS[0]!.id],
              value: "champ",
            },
            {
              label: t("Enstaka lopp", "Single stage"),
              note: singleStageAbout(),
              detail: `${unlockedStageCount(career)} ${t("etapper upplåsta", "stages unlocked")}`,
              image: CHAMPIONSHIP_IMAGES.myrkullarallyt,
              value: "stage",
            },
            {
              label: t("Garage", "Garage"),
              note: t("Dina bilar: delar, lack och fälgar.", "Your cars: parts, paint and rims."),
              detail: Object.keys(career.garage).length === 1 ? t("1 bil", "1 car") : `${Object.keys(career.garage).length} ${t("bilar", "cars")}`,
              image: classImage(carTier),
              value: "garage",
            },
            dealerItem,
            ...(sponsorDeals
              ? [
                  {
                    label: t("Sponsorer", "Sponsors"),
                    note: t("Avtal som sänker priset på delar och service, mot att namnet syns på dina bilar.", "Deals that cut the price of parts and service, for a name on your cars."),
                    detail: sponsorsDetail(career),
                    image: SPONSORS_IMAGE,
                    badge: sponsorDecisions(career) ? String(sponsorDecisions(career)) : undefined,
                    value: "sponsors",
                  },
                ]
              : []),
            {
              label: t("Klasser", "Classes"),
              note: t(`Vinn ${TIER_WINS} mästerskap i en klass för att låsa upp nästa.`, `Win ${TIER_WINS} championships in a class to unlock the next.`),
              detail: `${TIERS.filter((k) => tierUnlocked(career, k)).length}/${TIERS.length} ${t("upplåsta", "unlocked")}`,
              progress: TIERS.filter((k) => tierUnlocked(career, k)).length / TIERS.length,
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
        ...noticesOf({ championships: ["ljunghedsrallyt"], tiers: [], cars: [] }, 0),
        ...noticesOf({ championships: ["vinterrallyt", "forsrallyt"], tiers: [2], cars: ["Kvarn 240 Turbo", "Kaze 1.8 R", "Bayern 3 Sport"] }, 75000),
        ...awardNotices([{ kind: "level", car: Object.keys(career.garage)[0] ?? "Kvarn 240 GL", level: 3, prize: 1500 }, { kind: "achievement", id: "clean-1", prize: 1000 }]),
        ...awardNotices(ACHIEVEMENTS.slice(0, 7).map((a) => ({ kind: "achievement", id: a.id, prize: a.prize }))),
      ];
    }
    message = "";
    if (c === "back") return null;
    if (c === "stage") {
      // A championship's stages one at a time with their leaderboards; the medal times and their prize money as a table.
      const tiers = TIERS.filter((k) => tierUnlocked(career, k));
      // The gold time in the highest class unlocked, the one the player is likely to drive.
      const top = tiers.at(-1)!;
      const gold = (s: StageDef) => {
        const g = stageTargets(s.name, top);
        return g ? `${t("guld under", "gold under")} ${formatTime(g[0])}${tiers.length > 1 ? ` ${t("i klass", "in class")} ${top}` : ""}` : "";
      };
      // A card per class: the medal times with their money, the finish money, and your best, whose medal row is lit.
      const prizes = (s: StageDef) => {
        if (!stageTargets(s.name)) return "";
        const card = (k: (typeof tiers)[number]) => {
          const targets = stageTargets(s.name, k)!;
          const best = loadRecord(s, k);
          const medal = best ? targets.findIndex((x) => best.time <= x) : -1;
          const got = !best ? -1 : medal < 0 ? 3 : medal;
          const rows: [string, string, number][] = [
            ...MEDALS.map((m, i): [string, string, number] => [trophy(i + 1).replace(/aria-label="[^"]*"/, `aria-label="${tn(m.name)}"`), formatTime(targets[i]!), m.prize * TIER_PRIZE[k]]),
            [FLAG, "", FINISH_PRIZE * TIER_PRIZE[k]],
          ];
          const yours = best
            ? `<b>${formatTime(best.time)}</b>${best.car ? `<span>${best.car}</span>` : ""}`
            : `<span>${t("inte kört än", "not driven yet")}</span>`;
          return prizeCard(rows, got, tiers.length > 1 ? `<div class="chip">${t("Klass", "Class")} ${k}</div>` : "", `<div class="best"><small>${t("Din bästa", "Your best")}</small>${yours}</div>`);
        };
        return `<div class="section"><h2>${t("Prispengar", "Prize money")}</h2><div class="prize-cards">${tiers.map(card).join("")}</div></div>`;
      };
      const chosen: { weather?: Weather } = {};
      // Back from the car goes to the stage's page as it was left.
      for (let stage: StageDef | null | undefined; (stage = await pickStage(t("Enstaka lopp", "Single stage"), gold, (champ, stages, start) => stageBoardMenu(champ, stages, tiers, chosen, prizes, true, start), stage ?? undefined, singleStageAbout())); ) {
        // As for a championship: the car in the garage (also the only one, to see what is driven), then the tyres; Back from the tyres goes to the car picker.
        const weather = forcedWeather() ?? chosen.weather ?? rollWeather(stage, Math.random());
        const owned = ownedModels(career);
        for (;;) {
          const garage = showCar(owned[0]!, null);
          const model = await pick(owned, { room: garage });
          const tyre = model ? await pickTyre(stage, weather, model, true, 0, null, garage) : null;
          garage.close();
          if (model && tyre) return { model, stage, championship: null, weather, tyre };
          if (!model) break;
        }
      }
    }
    if (c === "champ" || via?.champ) {
      const launch = ongoing
        ? await ongoingMenu(showCar)
        : await championshipMenu(career, pick, showCar, via?.champ);
      if (launch) return launch;
    }
    if (c === "history") await history(career);
    if (c === "achievements" || via?.achievements) await achievements();
    if (c === "sponsors" || via?.sponsors) await sponsors(showCar);
    if (via?.garage) await garage(pick, via.garage);
    if (c === "ladder") await ladder(pick);
    if (c === "garage") await garage(pick);
    if (c === "dealer" || via?.cars) {
      const next = await dealer(pick, via?.cars);
      if (next && "champ" in next) {
        const launch = await pickClass(next.champ, pick, showCar, next.tier);
        if (launch) return launch;
      } else if (next) await garage(pick, next.garage);
      // With the first car bought, on to what the guide says is next.
      if (firstCar && !awaitsFirstCar(loadCareer().career)) last = "champ";
    }
    career = loadCareer().career;
  }
}

/** What a single stage is, on its tab in the career menu and over its list of rallies. */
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
  return `<div class="deal-head">${logoPlate(c.sponsor)}<small>${terms}</small></div><table class="specs deal-areas"><tr class="head"><th>${t("Område", "Area")}</th><td>${t("Rabatt", "Discount")}</td>${replaced.length ? `<td>${t("Ersätter avtal", "Replaces deal")}</td>` : ""}</tr>${area(c.about(), extending ? c : undefined)}${replaced.map((p) => area(p.about(), p)).join("")}</table>${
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
    const card = (chip: string, title: string, about: string, list: Company[], rate = offeredRate) =>
      list.map((c, i) => ({
        heading: i ? undefined : `<div class="deal-call"><span class="chip">${chip}</span><b>${title}</b><p>${about}</p></div>`,
        label: `${logoPlate(c.sponsor)}<span class="sells">${c.about()}</span>`,
        detail: rateText(c, rate(career, c)),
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
          t("Sponsor", "Sponsor"),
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
          t("Utökat avtal", "Extended deal"),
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
          rateOf,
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
    title: `<small class="rally">${t("Sponsor", "Sponsor")}</small>${name}`,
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

/** The class last picked for a championship, highlighted first in the class picker. */
let lastTier: Tier = 1;

/** What a championship is and how championships and classes unlock, over the championship list. */
const unlockRules = () =>
  t(
    `Flera etapper i följd med samma bil mot ${RIVAL_COUNT} andra förare. Skadorna följer med mellan etapperna, och totaltiden avgör. Varje vinst i en klass öppnar ett mästerskap till, och ${TIER_WINS} vinster öppnar nästa klass.`,
    `Several stages in a row with the same car against ${RIVAL_COUNT} other drivers. Damage carries over between the stages, and the total time decides. Every win in a class opens one more championship, and ${TIER_WINS} wins open the next class.`,
  );

/**
 * The championships over their pictures, the short ones and then the long ones, in the order they unlock. One is
 * locked until it is open in a class; its text names the classes it is open in. Starts on `show`, or the first open
 * one not won in any class. A championship unlocked in its first class but not opened yet has a Ny badge on its tab.
 */
async function championshipMenu(
  career: CareerState,
  pick: Pick,
  showCar: ShowCar,
  show?: ChampionshipDef,
): Promise<Launch | null> {
  const unseen = new Set(loadNew("championships"));
  let last = show?.id ?? (CHAMPIONSHIPS.find((ch) => openTiers(career, ch).length && !wonTiers(career, ch).length) ?? CHAMPIONSHIPS[0]!).id;
  for (;;) {
    const id = await showMenu<string>({
      title: t("Mästerskap", "Championships"),
      subheading: `<span class="call">${t("Välj mästerskap", "Choose a championship")}</span>`,
      side: true,
      hero: true,
      body: `<div>${unlockRules()}</div>`,
      items: [
        ...CHAMPIONSHIPS.map((ch, i) => ({
          heading: lengthHeading(CHAMPIONSHIPS, i),
          label: tn(ch.name),
          note: championshipCard(career, ch),
          image: CHAMPIONSHIP_IMAGES[ch.id],
          badge: unseen.has(ch.id) && openTiers(career, ch).length ? t("Ny", "New") : undefined,
          value: ch.id,
          locked: !openTiers(career, ch).length,
        })),
        backItem(""),
      ],
      initial: last,
      cancel: "",
    });
    const def = championshipById(id);
    if (!def) return null;
    last = id;
    if (!openTiers(career, def).length) continue;
    if (unseen.delete(id)) saveNew("championships", [...unseen]);
    // Back from the class page goes to this list.
    const launch = await pickClass(def, pick, showCar);
    if (launch) return launch;
  }
}

/** The classes the championship is open in: a chip each, with a trophy for the ones won and a padlock for the locked, or what unlocks it. */
function openInClasses(career: CareerState, def: ChampionshipDef) {
  const open = openTiers(career, def);
  const won = wonTiers(career, def);
  const chips = TIERS.map((k) => {
    const state = won.includes(k) ? "won" : open.includes(k) ? "open" : "locked";
    return `<span class="class-chip ${state}">${state === "won" ? trophy(1) : state === "locked" ? LOCK_ICON : ""}${t("Klass", "Class")} ${k}</span>`;
  }).join("");
  return `<div class="open-in"><h3>${t("Öppet i klass", "Open in class")}</h3><div class="class-chips">${chips}</div>${open.length ? "" : `<p>${unlockHint(career, def, closestTier(career, def))}</p>`}</div>`;
}

/** The championship's stage count, length, stages and open classes: the card on its page, shown from the list on. */
const championshipFacts = (career: CareerState, def: ChampionshipDef) =>
  `<div class="facts">${factTile(t("Etapper", "Stages"), String(def.legs.length))}${factTile(t("Längd", "Length"), `${decimal(championshipKm(def))} km`)}</div><ol class="leg-list">${def.legs.map((l) => `<li>${tn(l)}</li>`).join("")}</ol>${openInClasses(career, def)}`;

/** The championship's card under its heading, on the list and on the class page: with a class also its prize money and your results. */
const championshipCard = (career: CareerState, def: ChampionshipDef, tier?: Tier) =>
  `<div class="body">${championshipFacts(career, def)}${tier ? `<div class="rewards">${championshipPrizesHtml(career, def, tier)}${resultsSection(career, def, tier)}</div>` : ""}</div>`;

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
        money,
      ),
    ];
  if (e.kind === "championship")
    return [
      tn(e.name),
      parts(
        !!e.place && `${trophy(e.place)}${ordinal(e.place)} ${t("av", "of")} ${e.of}`,
        e.time !== undefined && formatTime(e.time),
        e.car,
        money,
      ),
    ];
  if (e.kind === "upgrade") return [tn(e.name), parts(e.car, money)];
  return [`${e.amount > 0 ? t("Sålde", "Sold") : t("Köpte", "Bought")} ${e.name}`, money];
}

/** A gold trophy per difficulty the championship is won on in the class, with 1–3 stars for easy, medium and hard (not medal colours, which read as places). `all` shows the missing ones dimmed. */
function difficultyTrophies(career: CareerState, def: ChampionshipDef, tier: Tier, all = false) {
  const on = wonDifficulties(career, def, tier);
  return DIFFICULTIES.filter((d) => all || on.includes(d))
    .map((d) => `<span class="won ${on.includes(d) ? "" : "missing"}" title="${tn(def.name)}, ${t("klass", "class")} ${tier}: ${on.includes(d) ? t("vunnet", "won") : t("inte vunnet", "not won")} ${t("på", "on")} ${DIFFICULTY_LABEL[d]}">${trophy(1)}<span class="stars">${"★".repeat(DIFFICULTIES.indexOf(d) + 1)}</span></span>`)
    .join("");
}

/** The player's results in a championship in a class: the difficulties won, and the best place and total time with its car. */
function resultsHtml(career: CareerState, def: ChampionshipDef, tier: Tier) {
  const place = bestPlace(career, def, tier);
  const { best, car } = finishedCount(career, def, tier);
  const facts = [place && ordinal(place), best !== undefined && formatTime(best), car].filter(Boolean).join(" · ");
  return `<h1>${t("Dina resultat", "Your results")}</h1><div class="body"><div class="won-row">${difficultyTrophies(career, def, tier, true)}${facts ? `<span>${facts}</span>` : ""}</div></div>`;
}

/** The player's results as a section of the championship's card, like the page's "Your results" panel. */
function resultsSection(career: CareerState, def: ChampionshipDef, tier: Tier) {
  return `<div class="section">${resultsHtml(career, def, tier).replace("<h1>", "<h2>").replace("</h1>", "</h2>")}</div>`;
}

/** A championship's prize money in a class on the current difficulty, for its page beside the stage facts. */
function championshipPrizesHtml(career: CareerState, def: ChampionshipDef, tier: Tier) {
  const won = hasWon(career, def, tier, settings.difficulty);
  const prizes = championshipMedals(def, tier, settings.difficulty, won).map((m, i): [string, string, number] => [trophy(i + 1), ordinal(i + 1), m.prize]);
  prizes.push([FLAG, t("Målgång", "Finish"), championshipPrize(def, tier, 4, settings.difficulty, won).prize]);
  const main = sponsorDeals ? mainSponsor(career) : undefined;
  const extra = main ? `<div class="note-line">${t(`${main.sponsor.name} lägger på ${Math.round(main.rate * 100)} % om bilen bär livrén`, `${main.sponsor.name} adds ${Math.round(main.rate * 100)}% if the car wears the livery`)}</div>` : "";
  const card = prizeCard(prizes, -1, "", (won ? `<div class="note-line">${t(`Redan vunnet: ${REPEAT_PRIZE * 100} %`, `Already won: ${REPEAT_PRIZE * 100}%`)}</div>` : "") + extra);
  return `<div class="section"><h2>${t("Prispengar", "Prize money")} <span class="chip">${t("Klass", "Class")} ${tier} · ${DIFFICULTY_LABEL[settings.difficulty]}</span></h2><div class="prize-cards">${card}</div></div>`;
}

/**
 * The career overview's trophy cabinet: a shelf per class unlocked, with a compartment per championship open in it,
 * its name and a trophy per difficulty, the ones not won yet dimmed. None before the first win.
 */
function trophyCabinet(career: CareerState): string | undefined {
  if (!CHAMPIONSHIPS.some((ch) => wonTiers(career, ch).length)) return undefined;
  const shelves = TIERS.filter((k) => tierUnlocked(career, k)).map((k) => ({ k, shown: CHAMPIONSHIPS.filter((ch) => championshipUnlocked(career, ch, k)) }));
  const won = shelves.reduce((n, { k, shown }) => n + shown.reduce((m, ch) => m + wonDifficulties(career, ch, k).length, 0), 0);
  const all = shelves.reduce((n, { shown }) => n + shown.length * DIFFICULTIES.length, 0);
  const html = shelves
    .map(({ k, shown }) => `<div class="chip">${classLabel(k)}</div><div class="cabinet">${shown
      .map((ch) => `<div><small>${tn(ch.name)}</small><span>${difficultyTrophies(career, ch, k, true)}</span></div>`)
      .join("")}</div>`)
    .join("");
  return `<h1>${t("Pokalskåp", "Trophy cabinet")}</h1><div class="subtitle">${won}/${all} ${t("pokaler", "trophies")}</div><div class="body trophy-cabinet">${html}</div>`;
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

/**
 * The way to every car: what to win for it, with a lock on the steps not reached. An owned car opens in the garage,
 * any other at the dealer, and Back from there returns here.
 */
/** The cars of the class, cheapest first. */
const carsOf = (tier: Tier) => Object.keys(CAR_PRICES).filter((car) => tierOf(car) === tier).sort((a, b) => CAR_PRICES[a]! - CAR_PRICES[b]!);

/** The classes, each with what it is, what unlocks it and its cars; a car opens the garage or the dealer. */
async function ladder(pick: Pick) {
  let last = "";
  for (;;) {
    const career = loadCareer().career;
    const car = await showMenu<string>({
      title: t("Klasser", "Classes"),
      subtitle: cash(formatMoney(career.money)),
      side: true,
      hero: true,
      body: `<div>${t(
        `Bilarna delas in i klasser efter drivning och effekt. Varje klass har egna tider och rekord. Vinn ${TIER_WINS} mästerskap i en klass för att låsa upp nästa.`,
        `The cars are grouped in classes by drive and power. Each class has its own times and records. Win ${TIER_WINS} championships in a class to unlock the next.`,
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
    else await dealer(pick, [car]);
  }
}

/** Counts the cash in the menu subtitle up or down over 1.5 s, fast at first and slowing towards the end. */
function countUp(
  from: number,
  to: number,
  text = cash,
  at = "#menu .subtitle",
) {
  const el = document.querySelector(at);
  const start = performance.now();
  const tick = (now: number) => {
    if (!el?.isConnected) return;
    const u = Math.min(1, (now - start) / 1500);
    el.innerHTML = text(
      formatMoney(Math.round(from + (to - from) * (1 - (1 - u) ** 3))),
    );
    // The amount shines while it counts.
    el.classList.toggle("counting", u < 1);
    if (u < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** The garage: the turntable in the player's workshop, with the upgrades as a submenu. Opens on the car `show`. */
async function garage(pick: Pick, show?: string) {
  const cars = ownedModels(loadCareer().career);
  await pick(cars, {
    title: "Garage",
    initial: cars.find((m) => nameOf(m) === show),
    compare: cars,
    subtitle: () => cash(formatMoney(loadCareer().career.money)),
    action: { label: t("Verkstad", "Workshop"), run: (m, preview) => upgrades(m, preview) },
    stock: (m) => CARS.find((c) => nameOf(c) === nameOf(m))!,
    detail: (m) => {
      const car = nameOf(m);
      const career = loadCareer().career;
      const parts = upgradesFor(car);
      if (isWorks(car)) return t("fabriksbyggd tävlingsbil", "works-built rally car");
      return `${parts.filter((u) => levelOf(career, car, u.id)).length}/${parts.length} ${t("delar monterade", "parts fitted")}`;
    },
    plaque: (m) => levelPlaque(loadCareer().career, nameOf(m)),
  });
}

/** A bar filled to `share` (0..1). */
const meter = (share: number) => `<span class="meter"><i style="width:${Math.round(Math.min(1, Math.max(0, share)) * 100)}%"></i></span>`;

/** The car's level with a bar to the next one, the distance driven and the medals, for the garage. */
function levelPlaque(career: CareerState, car: string) {
  const s = statsOf(career, car);
  const level = carLevel(s);
  const next = levelProgress(s);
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
  const bar = next
    ? `<span title="${t(`Nivå ${level + 1} vid ${next.to} km`, `Level ${level + 1} at ${next.to} km`)}">${meter((next.km - next.from) / (next.to - next.from))}${t("nästa", "next")}: ${next.to} km</span>`
    : `<span>${t("högsta nivån", "the top level")}</span>`;
  return `<div class="plaque"><span class="level${level === MAX_LEVEL ? " max" : ""}">${t("Nivå", "Level")} ${level}</span>${bar}<span>${facts.join(" · ")}</span></div>`;
}

async function upgrades(model: CarModel, preview: (m: CarModel) => void) {
  const car = nameOf(model);
  let last: string | undefined;
  for (;;) {
    const career = loadCareer().career;
    const groups = [...new Set(upgradesFor(car).map((u) => u.group))];
    const works = isWorks(car);
    const main = sponsorDeals ? mainSponsor(career) : undefined;
    const worn = sponsorDeals ? mainOn(career, car) : undefined;
    const decided = worn && (() => t(`${worn.sponsor.name} bestämmer färgen så länge avtalet gäller.`, `${worn.sponsor.name} decides the colour while the deal lasts.`));
    const offer = salePrice(career, car);
    const metres = career.garage[car]?.metres ?? 0;
    const group = await showMenu<string>({
      title: car,
      subtitle: cash(formatMoney(career.money)),
      side: true,
      hero: true,
      carView: true,
      orbit: true,
      body: works ? `<div class="ahead">${t("Fabriksbyggd tävlingsbil: tävlingsdelarna är monterade från start, och de ställbara ställer du fritt. Ingen omlackering.", "Works-built rally car: its competition parts come fitted, and you set the adjustable ones freely. No repaint.")}</div>` : "",
      items: [
        ...groups.map((g) => {
          const parts = upgradesFor(car).filter((u) => u.group === g);
          return {
            label: tn(g),
            detail: `${parts.filter((u) => levelOf(career, car, u.id)).length}/${parts.length} ${t("monterade", "fitted")}`,
            value: g,
          };
        }),
        ...(works
          ? main
            ? [{ label: t("Livré", "Livery"), detail: worn ? worn.sponsor.name : t("fabrikslivré", "works livery"), value: "livery" }]
            : []
          : [
              {
                label: t("Lack", "Paint"),
                detail: worn?.sponsor.name ?? tn(PAINTS.find((p) => p.color === career.garage[car]?.paint)?.name ?? t("fabrikslack", "factory paint")),
                value: "paint",
                denied: decided,
              },
            ]),
        {
          label: t("Fälgar", "Rims"),
          detail: worn?.sponsor.name ?? tn(LEVEL_RIMS.find((r) => r.color === career.garage[car]?.rims)?.name ?? t("fabriksfälgar", "factory rims")),
          value: "rims",
          denied: decided,
        },
        { label: t("Service", "Service"), detail: `${decimal(metres / 1000)} km`, value: "service" },
        ...(offer ? [{ label: t("Sälj bil", "Sell car"), detail: formatMoney(offer), value: "sell" }] : []),
        backItem(""),
      ],
      initial: last,
      cancel: "",
    });
    if (!group) return;
    if (group === "service") {
      const rows = SERVICE.map(({ name, interval, price }, service) =>
        `<tr><th>${name}</th><td>${decimal((interval - metres % interval) / 1000)} km</td><td>${priceHtml(quote(career, car, { service }, price * WORKSHOP_RATE[tierOf(car)]))}</td></tr>`).join("");
      await showMenu({
        title: t("Nästa service", "Next service"),
        subtitle: car,
        body: `<table class="specs">${rows}</table><div class="note-line">${t("Tabellen visar återstående körsträcka och pris. Service dras automatiskt efter avslutad tävling, högst halva prissumman. Krockskador lagas separat.", "Distance remaining and cost per service. Automatic service costs at most half the prize after each completed event. Crash repairs are separate.")}</div>`,
        items: [backItem("")], cancel: "",
      });
    } else if (group === "sell") {
      const active = loadChampionship()?.car;
      const allowed = sellCar(career, car, active) !== null;
      const yes = await showMenu<boolean>({
        title: t("Sälj bil", "Sell car"),
        subtitle: car,
        body: allowed
          ? t(`Du får ${formatMoney(offer)} för bilen med alla delar du köpt till den. Du behåller bilens nivå och statistik. Saldo efter försäljning ${formatMoney(career.money + offer)}.`,
              `You receive ${formatMoney(offer)} including every part you bought for it. Level and stats stay. Balance after sale ${formatMoney(career.money + offer)}.`)
          : active === car ? t("Bilen används i ett mästerskap.", "This car is in a championship.")
            : t("Efter försäljning av sista bilen behöver du ha minst 40 000 kr.", "Selling your last car must leave you at least SEK 40,000."),
        items: [backItem(false), ...(allowed ? [{ label: t("Bekräfta försäljning", "Confirm sale"), value: true }] : [])],
        cancel: false,
      });
      if (yes) {
        const now = loadCareer().career;
        const sold = sellCar(now, car, loadChampionship()?.car);
        if (sold && salePrice(now, car) === offer) {
          commit(sold);
          coins();
          return true;
        }
      }
    } else if (group === "livery") {
      const after = dressWorks(loadCareer().career, car, !worn);
      if (after) commit(after);
      preview(model);
      last = group;
    } else if (group === "paint") await paints(model, preview);
    else if (group === "rims") await rims(model, preview);
    else await parts(model, group, preview);
  }
}

async function parts(model: CarModel, group: string, preview: (m: CarModel) => void) {
  const car = nameOf(model);
  const parts = upgradesFor(car).filter((u) => u.group === group);
  let message = "";
  let chosen: string | undefined;
  let countFrom = loadCareer().career.money;
  for (;;) {
    const career = loadCareer().career;
    const priceOf = (u: Upgrade) => quote(career, car, { part: u }, u.price);
    const menu = showMenu<string>({
      title: carTitle(car, tn(group)),
      initial: chosen,
      subtitle: cash(formatMoney(countFrom)),
      side: true,
      hero: true,
      carView: true,
      orbit: true,
      body: message,
      items: [
        ...parts.map((u) => {
          const level = levelOf(career, car, u.id);
          const owned = ownsPart(career, car, u.id);
          const off = level ? [] : (offerPart(career, car, u.id)?.replaces ?? []);
          return {
            label: tn(u.name),
            note:
              u.effect +
              (owned ? "" : byLine(career, priceOf(u))) +
              (off.length ? ` · ${t("ersätter", "replaces")} ${off.map((x) => tn(x.name)).join(", ")}` : ""),
            detail: level
              ? [t("monterad", "fitted"), u.settings?.[settingOf(u, level)]!.name, u.slot === "bov" && levelOf(career, car, "antilag") && t("tyst med antilag", "silent with anti-lag")].filter(Boolean).join(" · ")
              : owned
                ? `${t("ägd", "owned")} · ${t("montera gratis", "fit for free")}`
                : priceHtml(priceOf(u)),
            value: u.id,
            denied: () => buyUpgrade(career, car, u.id) === "poor" && poor(priceOf(u).price),
            confirm: owned ? undefined : () => buyFor(tn(u.name), priceOf(u).price),
          };
        }),
        backItem(""),
      ],
      cancel: "",
    });
    if (countFrom !== career.money)
      countUp(countFrom, career.money);
    countFrom = career.money;
    const id = await menu;
    if (!id) return;
    chosen = id;
    const u = parts.find((x) => x.id === id)!;
    if (u.settings && levelOf(career, car, id)) {
      message = await adjust(model, u, preview);
      continue;
    }
    // Read again: a sync may have brought a newer career while the menu was open.
    const now = loadCareer().career;
    const owned = ownsPart(now, car, id);
    const result = owned ? fitPart(now, car, id) : buyUpgrade(now, car, id);
    if (typeof result === "object") {
      commit(result);
      if (!owned) coins();
      // Rebuilt so the part's sponsor decal, and a light bar, show on the turntable at once.
      preview(model);
    }
    message = buyMessage(
      result,
      priceOf(u).price,
      `<div class="ahead">${tn(u.name)} ${t("monterad", "fitted")}.</div>`,
    );
  }
}

/** The settings of a fitted part: free to switch, and the car on the turntable is rebuilt with the new one. */
async function adjust(model: CarModel, u: Upgrade, preview: (m: CarModel) => void): Promise<string> {
  const name = await pickSetting(nameOf(model), u, { hero: true, carView: true });
  if (!name) return "";
  preview(model);
  return `<div class="ahead">${tn(u.name)}: ${name}.</div>`;
}

const swatch = (color: number) =>
  `<span style="display:inline-block;width:0.9em;height:0.9em;margin-right:0.5em;vertical-align:-0.1em;border-radius:2px;box-shadow:inset 0 0 0 1px rgba(0,0,0,0.25);background:#${color.toString(16).padStart(6, "0")}"></span>`;

/** The car's paint colours: cosmetic only. The highlighted choice is shown on the turntable. */
async function paints(model: CarModel, preview: (m: CarModel) => void) {
  const car = nameOf(model);
  const factory = CARS.find((m) => nameOf(m) === car)!.paint;
  let message = "";
  let chosen: number | undefined;
  for (;;) {
    const career = loadCareer().career;
    const owned = career.garage[car];
    const current = owned?.paint ?? null;
    const level = carLevel(career.cars?.[car]);
    // The level paints come last, free once the car has reached their level.
    const choices: { name: string; color: number | null; price: number; quote?: Quote; level?: number }[] = [
      { name: t("Fabrikslack", "Factory paint"), color: null, price: 0 },
      ...PAINTS.map((p) => {
        const q = paintQuote(career, car, p);
        return { ...p, price: q.price, quote: q };
      }),
      ...LEVEL_PAINTS.map((p) => ({ ...p, price: 0 })),
    ];
    const pick = await showMenu<number>({
      title: carTitle(car, t("Lack", "Paint")),
      initial: chosen ?? choices.findIndex((p) => p.color === current),
      onSelect: (v) => {
        if (v >= 0) preview({ ...model, paint: choices[v]!.color ?? factory });
        else preview(model);
      },
      subtitle: cash(formatMoney(career.money)),
      side: true,
      hero: true,
      carView: true,
      orbit: true,
      body: message,
      items: [
        ...choices.map((p, i) => ({
          label: swatch(p.color ?? factory) + tn(p.name),
          detail:
            p.color === current
              ? t("lackerad", "painted")
              : p.level && level < p.level
                ? `${LOCK_ICON} ${t("nivå", "level")} ${p.level}`
                : p.quote
                  ? ownsPaint(career, car, p.color!)
                    ? `${t("ägd", "owned")} · ${t("gratis", "free")}`
                    : priceHtml(p.quote)
                  : p.level
                    ? `${t("nivå", "level")} ${p.level} · ${t("gratis", "free")}`
                    : t("gratis", "free"),
          value: i,
          chosen: p.color === current,
          denied: () =>
            p.level && level < p.level
              ? t(`Lacken låses upp när bilen når nivå ${p.level}.`, `The paint unlocks when the car reaches level ${p.level}.`)
              : buyPaint(career, car, p.color) === "poor" && poor(p.price),
          confirm: p.color === current || !p.price ? undefined : () => t(`Lackera i ${tn(p.name)} för ${formatMoney(p.price)}?`, `Paint it ${tn(p.name)} for ${formatMoney(p.price)}?`),
        })),
        backItem(-1),
      ],
      cancel: -1,
    });
    if (pick < 0) return preview(model);
    chosen = pick;
    const p = choices[pick]!;
    // Read again: a sync may have brought a newer career while the menu was open.
    const result = buyPaint(loadCareer().career, car, p.color);
    if (typeof result === "object") {
      commit(result);
      if (p.price) coins();
    }
    message = buyMessage(
      result,
      p.price,
      `<div class="ahead">${car} ${t("har nu", "now has")} ${tn(p.name).toLowerCase()}.</div>`,
    );
  }
}

/** The car's rims: earned by its level (LEVEL_RIMS), free. The highlighted choice is shown on the turntable. */
async function rims(model: CarModel, preview: (m: CarModel) => void) {
  const car = nameOf(model);
  let message = "";
  let chosen: number | undefined;
  for (;;) {
    const career = loadCareer().career;
    const current = career.garage[car]?.rims ?? null;
    const level = carLevel(career.cars?.[car]);
    const choices: { name: string; color: number | null; level?: number }[] = [{ name: t("Fabriksfälgar", "Factory rims"), color: null }, ...LEVEL_RIMS];
    const pick = await showMenu<number>({
      title: carTitle(car, t("Fälgar", "Rims")),
      initial: chosen ?? choices.findIndex((r) => r.color === current),
      onSelect: (v) => preview(v >= 0 ? { ...model, rims: choices[v]!.color ?? undefined } : model),
      side: true,
      hero: true,
      carView: true,
      orbit: true,
      body: message,
      items: [
        ...choices.map((r, i) => ({
          label: (r.color === null ? "" : swatch(r.color)) + tn(r.name),
          detail:
            r.color === current
              ? t("monterade", "fitted")
              : r.level && level < r.level
                ? `${LOCK_ICON} ${t("nivå", "level")} ${r.level}`
                : r.level
                  ? `${t("nivå", "level")} ${r.level} · ${t("gratis", "free")}`
                  : t("gratis", "free"),
          value: i,
          chosen: r.color === current,
          denied: () => !!r.level && level < r.level && t(`Fälgarna låses upp när bilen når nivå ${r.level}.`, `The rims unlock when the car reaches level ${r.level}.`),
        })),
        backItem(-1),
      ],
      cancel: -1,
    });
    if (pick < 0) return preview(model);
    chosen = pick;
    const r = choices[pick]!;
    // Read again: a sync may have brought a newer career while the menu was open.
    const result = fitRims(loadCareer().career, car, r.color);
    if (typeof result === "object") commit(result);
    message = buyMessage(result, 0, `<div class="ahead">${car} ${t("har nu", "now has")} ${tn(r.name).toLowerCase()}.</div>`);
  }
}

/**
 * The dealer: the same turntable as the car picker, with owned cars to compare against. Opens on the first of the cars in `show`.
 * A car unlocked but not looked at yet has a Ny badge after its name; the ones seen here lose it when the dealer is left.
 */
/**
 * Where the dealer sends the player after a purchase: to the garage with the new car, or before any championship
 * straight to the first one the new car can start. Undefined if they went back instead.
 */
type AfterPurchase = { champ: ChampionshipDef; tier: Tier } | { garage: string };

async function dealer(pick: Pick, show: string[] = []): Promise<AfterPurchase | undefined> {
  const fresh = loadNew("cars");
  const seen = new Set<string>();
  let next: AfterPurchase | undefined;
  for (;;) {
    const career = loadCareer().career;
    const first = Object.keys(career.garage).length === 0;
    // The cars that can be bought first, so the arrows don't pass locked ones between them; each group in the ladder's order.
    const forSale = CARS.filter((m) => !career.garage[nameOf(m)]).sort(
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
    const priceOf = (m: CarModel) => devUnlock ? 0 : CAR_PRICES[nameOf(m)]!;
    // The first visit hands out the starting money: the wallet stands at nothing until it counts up.
    let empty = awaitsFirstCar(career) && takeStartMoney();
    if (empty)
      setTimeout(() => {
        empty = false;
        coins();
        countUp(0, loadCareer().career.money, cash, "#menu .car-cash");
      }, 500);
    const bought = await pick(forSale, {
      title: t("Bilhandlare", "Car dealer"),
      dealer: true,
      initial: forSale.find((m) => show.includes(nameOf(m))),
      badge: (m) => (fresh.includes(nameOf(m)) && carUnlocked(career, nameOf(m)) ? t("Ny", "New") : undefined),
      onShow: (m) => seen.add(nameOf(m)),
      subtitle: () => cash(formatMoney(empty ? 0 : loadCareer().career.money)),
      detail: (m) => tierLabel(tierOf(nameOf(m))),
      offer: (m) => {
        const price = priceOf(m);
        const left = loadCareer().career.money - price;
        const caption = left < 0 ? t("Saknas", "Short by") : t("Kvar efter köp", "Remaining after purchase");
        return { price: formatMoney(price), balance: `${caption} ${formatMoney(Math.abs(left))}`, short: left < 0 };
      },
      compare: ownedModels(career),
      locked: (m) => !carUnlocked(career, nameOf(m)),
      lockedLabel: (m) => tierHint(career, tierOf(nameOf(m))),
      action: {
        label: t("Köp bil", "Buy car"),
        denied: (m) => buyCar(loadCareer().career, nameOf(m)) === "poor" && poor(priceOf(m)),
        confirm: (m) =>
          t(`Köpa ${nameOf(m)} för ${formatMoney(priceOf(m))}?`, `Buy the ${nameOf(m)} for ${formatMoney(priceOf(m))}?`),
        run: async (m, _, present) => {
          const name = nameOf(m);
          const before = loadCareer().career.money;
          const owned = loadCareer().career;
          const result = buyCar(owned, name);
          if (typeof result === "object") {
            // Owning more cars counts towards achievements.
            commitEarned(owned, result);
            coins();
          }
          const now = loadCareer().career;
          const raced = !!loadChampionship() || (now.history ?? []).some((e) => e.kind === "championship");
          const champ = raced ? undefined : CHAMPIONSHIPS.find((ch) => championshipUnlocked(now, ch, tierOf(name)));
          const toGarage: AfterPurchase = { garage: name };
          const menu = showMenu<"champ" | "garage" | "back">({
            title: typeof result === "object" ? t("Bil köpt!", "Car bought!") : t("Inget köp", "No purchase"),
            subtitle: cash(formatMoney(before)),
            side: true,
            // What was bought stands over the car (present).
            body: buyMessage(result, CAR_PRICES[name], ""),
            items:
              typeof result === "object"
                ? [
                    ...(champ ? [{ label: t("Starta första mästerskapet", "Start your first championship"), detail: tn(champ.name), value: "champ" as const }] : []),
                    { label: t("Till garaget", "To the garage"), value: "garage" as const },
                    { label: first ? t("← Tillbaka", "← Back") : t("← Tillbaka till bilhandlaren", "← Back to the dealer"), value: "back" },
                  ]
                : [{ label: "OK", value: "back" }],
            cancel: "back",
          });
          // The saved career, which may also hold the prize of an achievement the purchase unlocked.
          if (typeof result === "object") {
            present();
            countUp(before, loadCareer().career.money);
          }
          const go = await menu;
          if (go === "champ" && champ) next = { champ, tier: tierOf(name) };
          else if (go === "garage") next = toGarage;
          return typeof result === "object";
        },
      },
    });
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

/** Pays out prize money for a single run, adds it to the car's experience and returns a line for the finish screen. */
export function awardPrize(
  stageName: string,
  time: number,
  car: string,
  damage: CarDamage,
): string {
  const { medal, prize } = prizeFor(stageName, time, tierOf(car));
  const career = loadCareer().career;
  const paid = logged(
    { ...career, money: career.money + prize },
    { kind: "stage", name: stageName, car, time, medal, amount: prize },
  );
  const bill = serviceBill(career, car, STAGE_LENGTHS[stageName] ?? 0, prize);
  const { career: next, awards } = afterRun(settleService(paid, car, bill), { mode: "single", stage: stageName, car, time, before: null, after: damage });
  commitAwards(next, awards);
  return `${prizeLine(prize, medal ? tn(medal) : undefined)}${serviceLine(bill)}<div class="note-line">${t("Bilen lagas gratis efter enstaka lopp.", "The car is repaired for free after a single stage.")}</div>`;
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
  const def = championshipById(p.id)!;
  const left = await beforeLeg(
    def,
    p.car,
    p.leg,
    p.damage ?? WHOLE,
    // Service only opens after a stage, and the tent stands in that one's light as it did before the player left.
    (d) => showCar(launch.model, d, p.leg > 0 ? (stageByName(def.legs[p.leg - 1]!) ?? launch.stage) : undefined),
    legWeather(p),
    true,
  );
  if (!left) return null;
  // p is from before service, which saved the repairs paid there.
  const championship = { ...p, damage: repairCost(left.damage) === 0 ? null : left.damage, repairs: loadChampionship()?.repairs };
  saveChampionship(championship);
  return left.later ? null : { ...launch, championship, weather: left.weather, tyre: left.tyre };
}

/** Browses the championship's stages with the same preview as before each stage, but without weather (it is rolled at start). */
async function browseLegs(def: ChampionshipDef) {
  const n = def.legs.length;
  let leg = 0;
  // Arrows as in the car picker; no <button> since showMenu turns every button in the menu into a menu item.
  // The heading names the stage as on the other stage screens, with the arrows on either side of its name.
  const titleHtml = () => {
    const name = def.legs[leg]!;
    const stage = stageByName(name);
    const arrowed = n > 1 ? `<span class="leg-nav">${stepArrow("data-leg", -1)}${tn(name)}${stepArrow("data-leg", 1)}</span>` : tn(name);
    return stage ? stageTitle(stage, def, leg, arrowed) : arrowed;
  };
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

/**
 * The class and difficulty to drive the championship in, step by step on one page over a picture of one of its cars:
 * the classes first; once one is picked the difficulties appear under them, and once one is picked the prize money, the results
 * and Start. Until Start, any class or difficulty can be picked again and the page follows. A class without a car of the
 * player's goes to the dealer's cars of the class first. Null = back.
 */
async function pickClass(def: ChampionshipDef, pick: Pick, showCar: ShowCar, startTier?: Tier): Promise<Launch | null> {
  // What is picked so far, and where the highlight goes next. `startTier`: the class is known already (the car just bought).
  let tier: Tier | undefined = startTier;
  let difficultyPicked = false;
  // The row that has just come into the page, for it to slide in (see .fresh in index.html).
  let fresh: "difficulty" | "go" | undefined;
  type Choice = Tier | 0 | (typeof DIFFICULTIES)[number] | "go" | "legs";
  let focus: Choice | undefined = startTier ? settings.difficulty : undefined;
  warmWhenIdle(stageByName(def.legs[0]!));
  for (;;) {
    const career = loadCareer().career;
    const owned = (k: Tier) => Object.keys(loadCareer().career.garage).filter((car) => tierOf(car) === k).length;
    const open = (k: Tier) => championshipUnlocked(career, def, k);
    const eligible = tier ? ownedModels(career).filter((m) => tierOf(nameOf(m)) === tier) : [];
    // Only the championship's card under the heading: the prize money and the results once both are picked.
    const ready = tier !== undefined && difficultyPicked;
    const card = championshipCard(career, def, ready ? tier : undefined);
    const noteOf = () => card;
    // Why a class can't be driven yet, and how near it is to opening (the wins in the class below): under the card
    // while the highlight is on the class, so the tabs stay short enough for all four to fit.
    const whyNot = (k: Tier) => {
      const why = !open(k) ? unlockHint(career, def, k) : owned(k) ? "" : t("Ingen bil i klassen: köp en först", "No car in the class: buy one first");
      const near = tierUnlocked(career, k) ? "" : `<i class="bar"><b style="width: ${Math.round(Math.min(1, tierWins(career, (k - 1) as Tier) / TIER_WINS) * 100)}%"></b></i>`;
      return why ? `<div class="stat">${why}${near}</div>` : "";
    };
    // The rows below the classes keep the picture and text of the class picked, or last driven.
    const shown = tier ?? (open(lastTier) ? lastTier : TIERS.find(open)!);
    const row = (value: Choice, label: string, detail?: string) => ({ label, detail, title: "", note: noteOf(), value });
    const k: Choice = await showMenu<Choice>({
      title: tn(def.name),
      side: true,
      hero: true,
      // The picture stays while the highlight is on a row without one (Start).
      heroImage: classImage(shown),
      items: [
        { ...row("legs", t("Se etapper", "See the stages")), up: true },
        ...TIERS.map((k, i) => ({
          heading: i === 0 ? `<span class="call">${t("Välj klass", "Choose a class")}</span>` : undefined,
          label: tierLabel(k),
          title: "",
          note: noteOf() + whyNot(k),
          value: k,
          chosen: k === tier,
          locked: !open(k),
        })),
        ...(tier
          ? DIFFICULTIES.map((d, i) => ({
              // A choice has a capital, as the classes above; the same word as a value elsewhere has none.
              ...row(d, DIFFICULTY_LABEL[d].replace(/^./, (c) => c.toUpperCase())),
              heading: i === 0 ? `<span class="call${fresh === "difficulty" ? " fresh" : ""}">${t("Välj svårighet", "Choose difficulty")}</span>` : undefined,
              chosen: difficultyPicked && d === settings.difficulty,
            }))
          : []),
        ...(ready
          ? [
              { ...row("go", eligible.length === 1 ? t("Starta", "Start") : t("Välj bil och starta", "Choose a car and start"), eligible.length === 1 ? nameOf(eligible[0]!) : undefined), heading: `<span class="call go${fresh === "go" ? " fresh" : ""}">&nbsp;</span>` },
            ]
          : []),
        backItem(0 as const),
      ],
      initial: focus ?? shown,
      cancel: 0,
    });
    fresh = undefined;
    if (!k) {
      // Back takes one step at a time: from Start to the difficulties, from them to the classes, then out.
      if (difficultyPicked) {
        difficultyPicked = false;
        focus = settings.difficulty;
      } else if (tier !== undefined) {
        focus = tier;
        tier = undefined;
      } else return null;
      continue;
    }
    if (k === "legs") {
      await browseLegs(def);
      focus = "legs";
    } else if (k === "go") {
      const launch = await launchChampionship(def, tier!, pick, showCar);
      if (launch) return launch;
      focus = "go";
    } else if (typeof k === "string") {
      settings.difficulty = k;
      fresh = difficultyPicked ? undefined : "go";
      difficultyPicked = true;
      focus = ready ? k : "go";
    } else {
      if (!owned(k)) await dealer(pick, carsOf(k));
      if (!owned(k)) continue;
      fresh = tier === undefined ? "difficulty" : undefined;
      lastTier = tier = k;
      focus = ready ? k : settings.difficulty;
    }
  }
}

/** From Start: the car (picked in the garage if there are several in the class), the tyres and the first stage. */
async function launchChampionship(def: ChampionshipDef, tier: Tier, pick: Pick, showCar: ShowCar): Promise<Launch | null> {
  const career = loadCareer().career;
  const eligible = ownedModels(career).filter((m) => tierOf(nameOf(m)) === tier);
  const stage = stageByName(def.legs[0]!);
  if (!stage || !eligible.length) return null;
  // The car is picked in the garage and stands there behind the preview and the tyres, until the stage loads.
  const garage = showCar(eligible[0]!, null);
  const model =
    eligible.length === 1
      ? eligible[0]!
      : await pick(ownedModels(career), {
          locked: (m) => tierOf(nameOf(m)) !== tier,
          lockedLabel: t(`Bara bilar i klass ${tier}`, `Only class ${tier} cars`),
          room: garage,
        });
  if (!model) {
    garage.close();
    return null;
  }
  // Only saved at start.
  const progress = newProgress(def, nameOf(model), Math.floor(Math.random() * 2 ** 31), settings.difficulty);
  const weather = legWeather(progress, 0);
  // The same preview as between stages, with an intact car; it closes the garage on every way out.
  const left = await beforeLeg(def, nameOf(model), 0, WHOLE, () => garage, weather, false, true);
  if (!left || left.later) return null;
  saveChampionship(progress);
  return { model, stage, championship: progress, weather: left.weather, tyre: left.tyre };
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
};

const pct = (x: number) => `${Math.round(x * 100)} %`;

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
    tile("body", tn("Kaross"), worstBody > 0 ? pct(worstBody) : t("hel", "intact"), sides.join(" · ")),
    tile("wheels", t("Hjul", "Wheels"), worstWheel > 0 ? pct(worstWheel) : t("hela", "intact"), worstWheel > 0 ? t("värsta hjulet", "worst wheel") : ""),
    tile("engine", tn("Motor"), pct(d.powerFactor), t("effekt", "power")),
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
/** The position of time `t` among `all` (which includes t). */
const rankOf = (t: number, all: number[]) =>
  1 + all.filter((x) => x < t).length;

/** The championship standings: position, name and total time, gap to the leader. */
function standingsHtml(table: Standing[]) {
  const lead = table[0]!.total;
  const rows = table
    .map((s, i) => {
      const name = s.player ? `<b>${tn(s.name)}</b>` : s.name;
      const gap =
        i === 0 ? formatTime(s.total) : `+${decimal(s.total - lead, 2)}`;
      return `<tr${s.player ? ' class="you"' : ""}><th>${trophy(i + 1)}${name}</th><td>${gap}</td></tr>`;
    })
    .join("");
  return `<table class="specs standings"><tr class="head"><th></th><td>${t("totalt", "total")}</td></tr>${rows}</table>`;
}

/** The result of the latest stage: position, name, time and gap to the stage winner. */
function legResultHtml(table: Standing[]) {
  const byLeg = [...table].sort((a, b) => a.last - b.last);
  const best = byLeg[0]!.last;
  const rows = byLeg
    .map((s, i) => {
      const name = s.player ? `<b>${tn(s.name)}</b>` : s.name;
      return `<tr${s.player ? ' class="you"' : ""}><th>${posBadge(i + 1)}${name}</th><td>${formatTime(s.last)}</td><td>${i === 0 ? "" : `+${decimal(s.last - best, 2)}`}</td></tr>`;
    })
    .join("");
  return `<table class="specs standings">${rows}</table>`;
}

/**
 * Beside the final result: the stage records in the car's class (and whether this run set them), then facts about
 * the run and the player's earlier runs of the championship. `before` is the history before this run was logged.
 */
function finalFactsHtml(def: ChampionshipDef, p: ChampionshipProgress, times: number[], total: number, prize: number, before: HistoryEntry[], prev: ReturnType<typeof finishedCount>, runs: ReturnType<typeof finishedCount>) {
  const tier = tierOf(p.car);
  const rivals = p.rivals!;
  const records = def.legs
    .map((leg, i) => {
      const stage = stageByName(leg);
      const rec = stage && loadRecord(stage, tier);
      // The record is saved at the finish, so a stage time equal to it is this run's.
      const isNew = rec?.time === times[i];
      const delta = rec && !isNew ? `<span class="delta behind">+${decimal(times[i]! - rec.time, 2)}</span>` : "";
      // The car under the stage's name, so the row fits beside the time and the badge.
      return `<tr><th>${tn(leg)}${rec?.car ? `<small>${currentCarName(rec.car)}</small>` : ""}</th><td>${rec ? formatTime(rec.time) : "–"}</td><td>${isNew ? `<b class="new-record">${t("NYTT REKORD", "NEW RECORD")}</b>` : delta}</td></tr>`;
    })
    .join("");
  const newRecords = def.legs.filter((leg, i) => {
    const stage = stageByName(leg);
    return stage && loadRecord(stage, tier)?.time === times[i];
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
    tile(
      t("Reparationer", "Repairs"),
      p.repairs ? `−${formatMoney(p.repairs)}` : t("inga", "none"),
      p.repairs ? `${t("netto", "net")} ${prize - p.repairs < 0 ? "−" : "+"}${formatMoney(Math.abs(prize - p.repairs))}` : t("bilen höll hela vägen", "the car held up all the way"),
    ),
    tile(t("Svårighet", "Difficulty"), DIFFICULTY_LABEL[difficultyOf(p)]),
    tile(t("Kört", "Driven"), runs.driven === 1 ? t("första gången", "the first time") : t(`${runs.driven} gånger`, `${runs.driven} times`), runs.driven === 1 ? "" : t(`vunnet ${runs.won}`, `won ${runs.won}`)),
  ];
  const facts = [
    medals.length && row(t("Medaljtider", "Medal times"), medals.map(([m, n]) => `${n} ${tn(m)}`).join(", ")),
    widest && row(t("Störst ledning", "Biggest margin"), `${tn(widest.leg)}, ${decimal(-widest.gap, 2)} s ${t("före", "ahead of")} ${widest.rival.name}`),
    worst.gap > 0 && row(t("Tuffast", "Toughest"), `${tn(worst.leg)}, ${decimal(worst.gap, 2)} s ${t("efter", "behind")} ${worst.rival.name}`),
    row(t("Snabbast", "Fastest"), `${tn(fastest.leg)}, ${Math.round(fastest.kmh)} km/h`),
    prev.best !== undefined && row(t("Personbästa", "Personal best"), total < prev.best ? `<b class="ahead">${t("nytt!", "new!")} −${decimal(prev.best - total, 2)} s</b>` : `${formatTime(prev.best)}${prev.car ? ` (${currentCarName(prev.car)})` : ""}`),
    earned > 0 && row(t("Intjänat här förut", "Earned here before"), formatMoney(earned)),
  ];
  return `<h1>${t("I siffror", "By the numbers")}</h1><div class="body"><div class="facts">${tiles.filter(Boolean).join("")}</div><div class="section"><h2>${t("Höjdpunkter", "Highlights")}</h2><table class="specs">${facts.filter(Boolean).join("")}</table></div><div class="section"><h2>${t("Etapprekord", "Stage records")} <span class="chip">${classLabel(tier)}</span></h2><table class="specs standings records">${records}</table></div></div>`;
}

export async function championshipLegDone(
  p: ChampionshipProgress,
  time: number,
  resultBody: string,
  damage: CarDamage,
  showCar: (d: CarDamage) => Showroom,
): Promise<{ tyre: TyreType } | { prize: number }> {
  const def = championshipById(p.id)!;
  const times = [...p.times, time];
  const total = times.reduce((a, b) => a + b, 0);
  const run: RunEvent = { mode: "championship", stage: def.legs[p.leg]!, car: p.car, time, before: p.damage, after: damage };
  // Kept in the progress, so the championship knows at its end whether any stage added damage.
  const scuffed = !!p.scuffed || addedDamage(p.damage, damage);
  p = { ...raceRivals(p, time), ...(scuffed && { scuffed }) };
  const legRows = times
    .map(
      (own, i) =>
        `<tr><th>${tn(def.legs[i]!)}</th><td>${formatTime(own)}${posBadge(rankOf(own, [own, ...p.rivals!.map((v) => v.times[i]!)]))}</td></tr>`,
    )
    .join("");
  const table = standings(p.rivals!, times);
  const place = table.findIndex((s) => s.player) + 1;

  if (times.length === def.legs.length) {
    const career = loadCareer().career;
    const tier = tierOf(p.car);
    const { prize } = championshipPrize(def, tier, place, difficultyOf(p), hasWon(career, def, tier, difficultyOf(p)));
    const bonus = sponsorDeals ? mainBonus(career, p.car, prize) : 0;
    const won = withFinish(place === 1 ? withWin(career, def, tier, difficultyOf(p)) : career, def, place, total, p.car);
    // For the career menu's notices, on the other side of the page reload, and the Ny badges in the championship menu.
    const unlocked = newUnlocks(career, won);
    saveUnlocks(unlocked);
    // A championship already open in another class is not new: the notice about the class is enough.
    const fresh = { cars: unlocked.cars, championships: unlocked.championships.filter((id) => !openTiers(career, championshipById(id)!).length) };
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
        place,
        of: table.length,
        time: total,
        difficulty: difficultyOf(p),
        amount: prize + bonus,
      },
    );
    const event = championshipEvent(career, def, p.car, place, difficultyOf(p), times, !scuffed, p.repairs ?? 0);
    const bill = serviceBill(career, p.car, championshipKm(def) * 1000, prize);
    const earned = afterRun(settleService(finished, p.car, bill), run, event);
    commitAwards(earned.career, earned.awards);
    saveChampionship(null);
    await showMenu({
      title: t(`Etapp ${times.length} av ${def.legs.length}`, `Stage ${times.length} of ${def.legs.length}`),
      subtitle: tn(def.legs[times.length - 1]!),
      side: true,
      hero: true,
      body: `${resultBody}${legResultHtml(table)}`,
      items: [{ label: t("Se slutresultat", "See the final result"), value: 0 }],
    });
    // A screen of its own: just the car and the final result, no other UI.
    document.body.classList.add("final-results");
    applause();
    if (place === 1) confetti();
    await showMenu({
      title: tn(def.name),
      subtitle: t("Slutresultat", "Final result"),
      side: true,
      hero: true,
      aside: finalFactsHtml(def, p, times, total, prize + bonus - bill.cost, career.history ?? [], finishedCount(career, def, tier), finishedCount(won, def, tier)),
      body: `${placingHtml(place, table.length, t("Du kom", "You finished"), t("Du vann mästerskapet!", "You won the championship!"))}<div class="section"><h2>${t("Slutställning", "Final standings")}</h2>${standingsHtml(table)}</div><div class="section"><h2>${t("Dina etapper", "Your stages")}</h2><table class="specs standings">${legRows}<tr class="total"><th>${t("Totalt", "Total")}</th><td>${formatTime(total)}</td></tr></table></div>${prizeLine(prize)}${bonus ? `<div class="note-line">${mainOn(career, p.car)!.sponsor.name} <span class="ahead">+${formatMoney(bonus)}</span></div>` : ""}${serviceLine(bill)}<div class="note-line">${t("Bilen lagas och står hel i garaget.", "The car is repaired and waits intact in the garage.")}</div>`,
      items: [{ label: t("Avsluta mästerskapet", "Finish the championship"), value: 0 }],
    });
    document.body.classList.remove("final-results");
    return { prize: prize + bonus };
  }

  // Saved right away, so the stage counts even if the tab is closed before service.
  saveChampionship(afterLeg(p, time, damage, false));
  const earned = afterRun(loadCareer().career, run);
  commitAwards(earned.career, earned.awards);
  await showMenu({
    title: t(`Etapp ${times.length} av ${def.legs.length}`, `Stage ${times.length} of ${def.legs.length}`),
    side: true,
    hero: true,
    subtitle: tn(def.legs[times.length - 1]!),
    body: `${resultBody}${legResultHtml(table)}`,
    items: [{ label: t("Fortsätt", "Continue"), value: 0 }],
  });
  // The standings on a screen of their own after the stage result, as the final result follows the last stage.
  await showMenu({
    title: t("Ställning", "Standings"),
    side: true,
    hero: true,
    subtitle: t(`${tn(def.name)} efter etapp ${times.length} av ${def.legs.length}`, `${tn(def.name)} after stage ${times.length} of ${def.legs.length}`),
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
  direct = false,
): Promise<
  | { damage: CarDamage; later: true }
  | { damage: CarDamage; later: false; weather: Weather; tyre: TyreType }
  | null
> {
  const nextName = def.legs[leg]!;
  const nextStage = stageByName(nextName);
  weather = forcedWeather() ?? weather;
  // The tent opens on the first visit to service and stays behind the preview. Before the first stage the car stands
  // in the garage from the start.
  let room: Showroom | null = leg === 0 ? showCar(damage) : null;
  let message = "";
  let atService = false;
  // The row last chosen at service, so the highlight stays after a repair.
  let chosen: RepairPart | "all" | "go" | "back" | undefined;
  let countFrom = loadCareer().career.money;
  const start = async () => {
    const tyre = await pickTyre(nextStage!, weather, ownedModels(loadCareer().career).find((m) => nameOf(m) === car)!, true, leg, def, room);
    if (!tyre) return null;
    room?.close();
    return { damage, later: false as const, weather, tyre };
  };
  // `direct`: Start on the class page goes straight to the tyres, and Back from them returns to it.
  if (direct) {
    const s = await start();
    if (!s) room?.close();
    return s;
  }
  for (;;) {
    // With the sponsors' discounts; 0 exactly when nothing is damaged.
    const quotes = repairQuotes(loadCareer().career, damage, car);
    const cost = Object.values(quotes).reduce((sum, q) => sum + q.price, 0);
    if (!atService) {
      const page = { title: nextStage ? stageTitle(nextStage, def, leg) : tn(nextName), stageName: nextName, room, weather };
      const c = await showStagePage<"service" | "go" | "later" | "abort">(nextStage, {
        ...page,
        items: [
          // Before the first stage the car is new, so no service.
          ...(leg > 0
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
          { label: t("Avbryt mästerskapet", "Retire from the championship"), value: "abort" },
        ],
        cancel: leg > 0 ? "service" : pausable ? "later" : "abort",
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
      body: `${message}${damageHtml(damage, tierOf(car))}${cost > 0 ? `<div class="prize cost"><small>${t("Att laga allt", "Repairing everything")}</small><b>${formatMoney(cost)}</b></div>` : `<div class="note-line">${t("Bilen är hel.", "The car is intact.")}</div>`}`,
      items: [
        ...(broken.length > 1
          ? [
              {
                label: t("Laga allt", "Repair everything"),
                detail: formatMoney(cost),
                value: "all" as const,
                denied: () => money < cost && poor(cost),
                confirm: () => t(`Laga allt för ${formatMoney(cost)}?`, `Repair everything for ${formatMoney(cost)}?`),
              },
            ]
          : []),
        ...broken.map((k) => ({
          label: `${t("Laga", "Repair")} ${PART_NAMES[k]}`,
          detail: priceHtml(quotes[k]),
          note: byLine(loadCareer().career, quotes[k]).slice(3) || undefined,
          value: k,
          denied: () => money < parts[k] && poor(parts[k]),
          confirm: () => t(`Laga ${PART_NAMES[k]} för ${formatMoney(parts[k])}?`, `Repair ${PART_NAMES[k]} for ${formatMoney(parts[k])}?`),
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
      commit({ ...career, money: career.money - price });
      coins();
      damage = fix.reduce(repairPart, damage);
      // Saved along with the money, so closing the page at service can't lose a paid repair.
      const progress = loadChampionship();
      if (progress) saveChampionship({ ...progress, damage: repairCost(damage) === 0 ? null : damage, repairs: (progress.repairs ?? 0) + price });
      room?.repair(fix);
      message = `<div class="ahead">${c === "all" ? t("Lagad", "Repaired") : `${t("Lagade", "Repaired")} ${PART_NAMES[c]}`} ${t("för", "for")} ${formatMoney(price)}.</div>`;
      continue;
    }
    const s = await start();
    if (s) return s;
  }
}
