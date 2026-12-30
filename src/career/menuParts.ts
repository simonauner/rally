/** What several of the career's menus share: a career's cars as models, saving it, and how money and headings are written. */

import type { CareerState } from "../account/protocol";
import { syncNow } from "../account/sync";
import { decimal, t, tn } from "../i18n";
import { CARS, type CarModel } from "../physics/params";
import { applyUpgrades, dealDecals, fittedLevels, formatMoney, isWorks, mainOn, type Quote } from "./career";
import { wornDecor } from "./decor";
import type { RaceSpec } from "./garage";
import type { BuildChange } from "./garageChoices";
import { isMetallic } from "./paints";
import { carLevel, levelProgress, levelRewards, levelSales, statsOf } from "./levels";
import { visibleCarbon } from "./panels";
import { wornRim } from "./rims";
import { rateOf, type Company } from "./sponsors";
import { rememberBuilds } from "./logbook";
import { heritageLivery } from "./heritage";
import { loadCareer, saveCareer } from "./store";

export const nameOf = (m: CarModel) => m.make().name;

/** Saves a changed career and syncs it with the account. */
export function commit(career: CareerState) {
  saveCareer(rememberBuilds(career));
  void syncNow();
}

/**
 * A car as it is in the career that `read` gives, which is read when the car is built, so a purchase or new paint shows up
 * immediately. `parts`: what is on it, for a car frozen for a competition, which still wears the look it has now.
 */
export function modelIn(m: CarModel, read: () => CareerState, parts = () => fittedLevels(read(), nameOf(m))): CarModel {
  const car = nameOf(m);
  const main = () => mainOn(read(), car);
  const design = () => main()?.livery ?? heritageLivery(read(), car);
  return {
    ...m,
    make: () => applyUpgrades(m.make(), parts()),
    // Only names that are paid for: a part does not bring its maker's.
    sponsors: () => dealDecals(read(), car),
    // The main sponsor's colours go over the driver's own, which are kept for when the deal ends.
    get paint() {
      return design()?.paint ?? read().garage[car]?.paint ?? m.paint;
    },
    // So is whether it is a metallic. A main sponsor's is not.
    get metallic() {
      return !design() && !isWorks(car) && isMetallic(car, read().garage[car]?.paint);
    },
    get rims() {
      return main()?.rims ?? read().garage[car]?.rims;
    },
    get rim() {
      return wornRim(read(), car);
    },
    carbon: () => visibleCarbon(read(), car),
    decor: () => wornDecor(read(), car, !!design()),
    get livery() {
      const livery = design();
      return livery ? () => livery : m.livery;
    },
  };
}

/** Owned cars. */
export const ownedModels = (career: CareerState): CarModel[] => CARS.filter((m) => career.garage[nameOf(m)]).map((m) => modelIn(m, () => loadCareer().career));

/** The car as it was entered in a competition: its parts and settings then, in the look it has now. Null if it is no longer owned. */
export function raceModel(spec: RaceSpec): CarModel | null {
  const m = CARS.find((x) => nameOf(x) === spec.car);
  return m && loadCareer().career.garage[spec.car] ? modelIn(m, () => loadCareer().career, () => spec.parts) : null;
}

/** The denied text shown in the row when the money doesn't reach. */
export const poor = (price: number) => t(`Du har inte råd: det kostar ${formatMoney(price)}.`, `You can't afford it: it costs ${formatMoney(price)}.`);

/** A price, with the ordinary one struck through before it where a sponsor gives a discount. */
export const priceHtml = (q: Quote) => (q.by ? `<s>${formatMoney(q.list)}</s> ${q.price ? formatMoney(q.price) : t("gratis", "free")}` : formatMoney(q.price));
export const percent = (c: Company, rate = c.rate) => `${c.tier === "main" ? "+" : "−"}${Math.round(rate * 100)}${t(" %", "%")}`;
/** Who gives the discount, after a row's text. */
export const byLine = (career: CareerState, q: Quote) => (q.by ? ` · ${q.by.sponsor.name} ${percent(q.by, rateOf(career, q.by))}` : "");

/** The wallet under a heading: a slanted plate with a yellow label and the amount (countUp animates it). */
export const cash = (money: string) => `<span class="cash"><small>${t("Kassa", "Cash")}</small><b>${money}</b></span>`;

/** Counts the cash in the menu subtitle up or down over 1.5 s, fast at first and slowing towards the end. */
export function countUp(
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

// --- The pages about one car (garageMenu.ts, classMenu.ts) ---

/** Every page about the car looks the same: the car, and a column with the choices over a card (index.html, .garage-card). */
export const PAGE = { side: true, hero: true, carView: true, orbit: true } as const;
export const card = (html: string) => `<div class="body garage-card">${html}</div>`;
export const line = (html: string, cls = '') => `<p${cls && ` class="${cls}"`}>${html}</p>`;
export const list = (names: string[]) => names.map((n) => tn(n)).join(', ');
/** What a road car earns at its next level and how far it is there; nothing at the top, or for a works car. */
export function nextReward(career: CareerState, car: string): string {
  const s = statsOf(career, car);
  const next = !isWorks(car) && levelProgress(s);
  if (!next) return "";
  // Rounded up, so it never says 0 before the level is there.
  const km = decimal(Math.ceil((next.to * 1000 - s.m) / 100) / 10);
  const level = carLevel(s) + 1;
  const sales = levelSales(level);
  return `<span>${t("Nästa belöning", "Next reward")}: ${list(levelRewards(car, level))}${sales.length ? ` · ${t("att köpa", "to buy")}: ${list(sales)}` : ""} · ${t(`${km} km kvar`, `${km} km to go`)}</span>`;
}
/** A card with what there is to say, or none. */
export const cardOrNone = (html: string[]) => (html.some(Boolean) ? card(html.join('')) : undefined);

/** What a build changes on the car, a line for each kind. */
export function buildDiffHtml({ on, off, set, missing }: BuildChange, same: boolean): string {
  return [
    same && line(t('Bilen är byggd så här nu.', 'The car is built like this now.')),
    on.length && line(`<span class="ahead">+ ${t('På', 'On')}:</span> ${list(on.map((u) => u.name))}`),
    off.length && line(`<span class="behind">− ${t('Av', 'Off')}:</span> ${list(off.map((u) => u.name))}`),
    ...set.map(({ part, from, to }) => line(`${tn(part.name)}: ${part.settings![from]!.name} → ${part.settings![to]!.name}`)),
    missing.length && line(t(`Saknas och köps inte: ${missing.length} ${missing.length === 1 ? 'del' : 'delar'} som den här bilen inte har. Där sitter originalet.`, `Missing and not bought: ${missing.length} ${missing.length === 1 ? 'part' : 'parts'} this car does not have. The original stays there.`), 'behind'),
  ].filter(Boolean).join('');
}
