/** What several of the career's menus share: a career's cars as models, saving it, and how money and headings are written. */

import type { CareerState } from "../account/protocol";
import { syncNow } from "../account/sync";
import { sponsorDeals } from "../dev";
import { t } from "../i18n";
import { CARS, type CarModel } from "../physics/params";
import { applyUpgrades, dealDecals, fittedLevels, formatMoney, isWorks, mainOn, sponsorsOf, type Quote } from "./career";
import { wornRim } from "./rims";
import { rateOf, type Company } from "./sponsors";
import { loadCareer, saveCareer } from "./store";

export const nameOf = (m: CarModel) => m.make().name;

/** Saves a changed career and syncs it with the account. */
export function commit(career: CareerState) {
  saveCareer(career);
  void syncNow();
}

/** A car as it is in the career that `read` gives, which is read when the car is built, so a purchase or new paint shows up immediately. */
export function modelIn(m: CarModel, read: () => CareerState): CarModel {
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
    get rim() {
      return wornRim(read(), car);
    },
    get livery() {
      const livery = main()?.livery;
      return livery ? () => livery : m.livery;
    },
  };
}

/** Owned cars. */
export const ownedModels = (career: CareerState): CarModel[] => CARS.filter((m) => career.garage[nameOf(m)]).map((m) => modelIn(m, () => loadCareer().career));

/** The denied text shown in the row when the money doesn't reach. */
export const poor = (price: number) => t(`Du har inte råd: det kostar ${formatMoney(price)}.`, `You can't afford it: it costs ${formatMoney(price)}.`);

/** A price, with the ordinary one struck through before it where a sponsor gives a discount. */
export const priceHtml = (q: Quote) => (q.by ? `<s>${formatMoney(q.list)}</s> ${q.price ? formatMoney(q.price) : t("gratis", "free")}` : formatMoney(q.price));
export const percent = (c: Company, rate = c.rate) => `${c.tier === "main" ? "+" : "−"}${Math.round(rate * 100)}${t(" %", "%")}`;
/** Who gives the discount, after a row's text. */
export const byLine = (career: CareerState, q: Quote) => (q.by ? ` · ${q.by.sponsor.name} ${percent(q.by, rateOf(career, q.by))}` : "");

/** A garage screen's heading with the car on a line above it, as a stage's rally above its name. */
export const carTitle = (car: string, title: string) => `<small class="rally">${car}</small>${title}`;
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
