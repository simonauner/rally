/**
 * The garage's pages about one car: Performance, Appearance and Saved builds, the places under them and the choices for
 * each. The highlighted choice is on the car and in the card beside it, but the career is only saved when it is taken.
 * What there is to choose, and what it does, comes from garageChoices.ts. docs/garage/06.md tells the whole.
 */

import { isText, MAX_BUILDS, type CareerState } from '../account/protocol';
import type { Showroom } from '../carSelect';
import { decimal, locale, t, tn } from '../i18n';
import { backItem, coins, LOCK_ICON, showMenu, type MenuOptions } from '../menu';
import { CARS, type CarModel } from '../physics/params';
import { classOf, goalOf, leavesGoal, settled } from './classChoice';
import { classChangeHtml, classHtml, classItem, classPage, filterItem, inClassOnly, LEAVE, leaveText, tellMoved } from './classMenu';
import { carClass } from './carClass';
import { dressWorks, fittedLevels, formatMoney, isWorks, levelOf, mainOn, quote, restoreStock, salePrice, sellCar, SERVICE, settingOf, tierOf, upgradesFor, WORKSHOP_RATE, type Levels } from './career';
import { championshipById } from './championship';
import { hasHeritage, heritageLivery, toggleHeritage } from './heritage';
import { removeBuild, restoreLook, saveBuild } from './garage';
import { buildChange, carText, change, hasChoice, isDriven, LOOKS, moved, partPlaces, preview, priceOf, settingsOf, values, type Choice, type Place, type Stat } from './garageChoices';
import { BUILD_NAMES, buildAbout, BUY_AND_FIT, CANCEL, FIT_FREE, FITTED, inChampionship, RACING, LOCKED, ORIGINAL, OWNED, RESTORE, STAT_NAMES, TABS } from './garageTexts';
import { writeText } from './identityMenu';
import { buildDiffHtml, card, cardOrNone, cash, commit, countUp, line, list, modelIn, nameOf, nextReward, PAGE, percent, poor, priceHtml } from './menuParts';
import { mainSponsor, rateOf } from './sponsors';
import { isRacing, loadCareer, loadChampionship } from './store';

type Tab = keyof typeof TABS;

const SAVE_AS = t('Spara bilen som den är', 'Save the car as it is');
/** Fills the open page's card, which glides to its new height. */
function fillCard(html: string) {
  const el = document.querySelector('#menu .garage-card');
  const box = el?.parentElement;
  if (!el || !box) return;
  // Hidden while it is empty, and then 0.
  const from = box.offsetHeight;
  for (const a of box.getAnimations()) if (a.id === 'height') a.cancel();
  el.innerHTML = html;
  const to = box.offsetHeight;
  // A taller card leaves the list less room, and the chosen row must stay in sight.
  const keepRow = () => box.parentElement?.querySelector('.items > .selected')?.scrollIntoView({ block: 'nearest' });
  keepRow();
  if (!from || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const fits = box.scrollHeight <= box.clientHeight;
  const glide = box.animate([from, to].map((h) => ({ height: `${h}px`, flexShrink: 0, ...(fits && { overflowY: 'hidden' }) })), { id: 'height', duration: 200, easing: 'ease-out' });
  glide.onfinish = keepRow;
}
const swatch = (color: number) => `<i class="swatch" style="background:#${color.toString(16).padStart(6, '0')}"></i>`;
const num = (x: number, digits = 0) => x.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** The car's page and everything under it, or just the page with its paints, for a car just bought. True when the car was sold. */
export async function workshop(owned: CarModel, room: Showroom, start: Tab | 'paint' = 'performance'): Promise<boolean | void> {
  const car = nameOf(owned);
  const factory = CARS.find((m) => nameOf(m) === car)!;
  const works = isWorks(car);
  /** Puts the car on the turntable as it is saved, or as it would be in `career`. */
  const show = (career?: CareerState, look?: Partial<CarModel>) => {
    const m = modelIn(factory, career ? () => career : () => loadCareer().career);
    // Spreading reads modelIn's getters, so only when there is something to lay over them.
    room.show(look ? { ...m, ...look } : m);
  };

  let tab: Tab = start === 'paint' ? 'looks' : start;
  /** Where each page was left, by its name. */
  const left = new Map<string, { row?: string; scroll: { top: number } }>();
  const placeIn = (page: string) => left.get(page) ?? left.set(page, { scroll: { top: 0 } }).get(page)!;
  let message = '';
  /** Pages still to leave after a crumb further up was clicked. */
  let climb = 0;
  const onCrumb = (further: number) => void (climb = further);
  const climbing = () => climb > 0 && climb-- > 0;
  /** Entered in a championship: it drives as it was entered until the end, so nothing that changes how it drives can be put on. */
  const racing = () => isRacing(car);
  /** Saves the car with other parts on, or says why not. The class it is in has been seen by then, and leaving a chosen one confirmed. */
  const fit = (after: CareerState): boolean => {
    if (racing()) return false;
    commit(settled(after, car));
    return true;
  };

  if (start === 'paint') {
    await choose(LOOKS[0]!.place(car), []);
    return;
  }
  message = await tellMoved(car, room, show);

  for (;;) {
    const career = loadCareer().career;
    const at = placeIn(tab);
    const pick = await showMenu<string>({
      ...PAGE,
      title: car,
      crumbs: [],
      subtitle: cash(formatMoney(career.money)),
      tabs: (Object.keys(TABS) as Tab[]).map((k) => ({ label: TABS[k], value: `tab ${k}`, on: k === tab })),
      aside: cardOrNone([message, ...hubNotes(career)]),
      items: [...(tab === 'performance' ? performanceItems(career) : tab === 'looks' ? looksItems(career) : buildItems(career)), backItem('')],
      initial: at.row,
      scroll: at.scroll,
      cancel: '',
    });
    message = '';
    if (!pick) return;
    if (pick.startsWith('tab ')) {
      tab = pick.slice(4) as Tab;
      continue;
    }
    at.row = pick;
    const [kind, ...rest] = pick.split(' ');
    const what = rest.join(' ');
    if (kind === 'group') await places(what);
    else if (kind === 'look') await choose(LOOKS[Number(what)]!.place(car), []);
    else if (kind === 'dressing') await dressing(what);
    else if (kind === 'build') await build(what);
    else if (kind === 'save') await saveAs();
    else if (kind === 'service') await service();
    else if (kind === 'copy') {
      // Without https there is no clipboard, and the browser may refuse.
      const copied = await Promise.resolve(navigator.clipboard?.writeText(carText(career, car)).then(() => true)).catch(() => false);
      message = copied ? line(t('Bilens data är kopierad. Klistra in den var du vill.', "The car's data is copied. Paste it anywhere."), 'ahead') : line(t('Webbläsaren lät inte spelet kopiera.', 'The browser did not let the game copy.'), 'behind');
    } else if (kind === 'class') message = await classPage(car, room, show);
    else if (kind === 'sell') {
      if (await sell()) return true;
    } else {
      const now = loadCareer().career;
      const after = kind === 'heritage' ? toggleHeritage(now, car) : kind === 'stock' ? restoreStock(now, car) : kind === 'looks' ? restoreLook(now, car) : dressWorks(now, car, !mainOn(now, car));
      if (after && typeof after === 'object' && (kind !== 'stock' || fit(after))) {
        if (kind !== 'stock') commit(after);
        message = line(kind === 'livery' || kind === 'heritage' ? t('Livrén är bytt.', 'The livery is changed.') : t('Bilen är i original. Allt du köpt finns kvar.', 'The car is original. Everything you bought is still yours.'), 'ahead');
      }
      show();
    }
  }

  // --- The tabs ---

  function hubNotes(career: CareerState): string[] {
    const p = loadChampionship();
    const def = p?.car === car && championshipById(p.id);
    return [
      def ? line(inChampionship(`${tn(def.name)}, ${t(`etapp ${p.leg + 1} av ${def.legs.length}`, `stage ${p.leg + 1} of ${def.legs.length}`)}`)) : '',
      works && tab !== 'builds' ? line(t('Fabriksbyggd tävlingsbil: delarna är monterade från start, och de ställbara ställer du fritt. Ingen omlackering.', 'Works-built rally car: its parts come fitted, and you set the adjustable ones freely. No repaint.')) : '',
      tab === 'performance' ? classHtml(career, car, career) : '',
      tab === 'looks' && nextReward(career, car) ? line(nextReward(career, car)) : '',
      tab === 'builds' ? line(buildAbout) : '',
    ];
  }

  function performanceItems(career: CareerState): MenuOptions<string>['items'] {
    const parts = upgradesFor(car);
    const metres = career.garage[car]?.metres ?? 0;
    const offer = salePrice(career, car);
    return [
      ...(works ? [] : [classItem(career, car)]),
      ...[...new Set(parts.map((u) => u.group))].map((group) => {
        const of = partPlaces(car, group).filter((p) => hasChoice(career, p));
        return { label: tn(group), detail: `${of.filter((p) => p.parts.some((u) => levelOf(career, car, u.id))).length}/${of.length} ${t('uppgraderade', 'upgraded')}`, value: `group ${group}` };
      }),
      ...(works || !Object.keys(career.garage[car]!.fitted).length
        ? []
        : [{ label: RESTORE, detail: t('alla delar · gratis', 'every part · free'), value: 'stock', denied: () => racing() && RACING, confirm: () => t('Ta av alla delar? Du äger dem fortfarande.', 'Take every part off? You still own them.'), answers: [RESTORE, CANCEL] as [string, string] }]),
      { label: t('Service', 'Service'), detail: `${decimal(metres / 1000)} km`, value: 'service' },
      { label: t('Kopiera bildata', 'Copy car data'), detail: t('som text', 'as text'), value: 'copy' },
      ...(offer ? [{ label: t('Sälj bil', 'Sell car'), detail: formatMoney(offer), value: 'sell' }] : []),
    ];
  }

  /** The places in the Appearance tab, or on one of the pages under it. */
  function lookRows(career: CareerState, group?: string): MenuOptions<string>['items'] {
    const worn = mainOn(career, car);
    return LOOKS.flatMap(({ place, sponsored, works: forWorks, group: page, text }, i) => {
      const p = place(car);
      const on = p.choices(career).find((c) => c.worn);
      if (page !== group || (works && !forWorks)) return [];
      if (!p.choices(career).length) return [];
      if (sponsored && !worn && heritageLivery(career, car)) return [{
        label: tn(p.name), detail: t('Historisk livré', 'Historic livery'), value: `look ${i}`, locked: true,
        denied: () => t('Ta av den historiska livrén först.', 'Take off the historic livery first.'),
      }];
      const decided = sponsored && worn;
      return [{
        label: tn(p.name),
        detail: decided ? `${LOCK_ICON} ${worn.sponsor.name}` : on ? `${on.color === undefined ? '' : swatch(on.color)}${text ? on.name || t('tomt', 'empty') : tn(on.name)}` : '',
        value: `look ${i}`,
        denied: decided ? () => t(`${worn.sponsor.name} bestämmer färgen så länge avtalet gäller.`, `${worn.sponsor.name} decides the colour while the deal lasts.`) : undefined,
      }];
    });
  }

  function looksItems(career: CareerState): MenuOptions<string>['items'] {
    const main = mainSponsor(career);
    const worn = mainOn(career, car);
    const owned = career.garage[car]!;
    const pages = [...new Set(LOOKS.flatMap((l) => l.group ?? []))].filter((g) => lookRows(career, g).length);
    return [
      ...(hasHeritage(career, car) ? [{
        label: t('Historisk Ljunglivré', 'Historic Ljung livery'), value: 'heritage',
        detail: worn ? worn.sponsor.name : heritageLivery(career, car) ? t('Ta av', 'Remove') : t('Sätt på', 'Fit'),
        locked: !!worn, denied: worn ? () => t('Huvudsponsorns livré gäller under avtalet.', 'The main sponsor sets the livery during the deal.') : undefined,
      }] : []),
      ...lookRows(career),
      ...pages.map((g) => ({ label: tn(g), detail: '›', value: `dressing ${g}` })),
      ...(works && main ? [{ label: t('Livré', 'Livery'), detail: worn ? worn.sponsor.name : t('fabrikslivré', 'works livery'), value: 'livery' }] : []),
      ...(works || (owned.paint === undefined && owned.rims === undefined && !owned.look)
        ? []
        : [{ label: RESTORE, detail: t('hela utseendet · gratis', 'all of the looks · free'), value: 'looks', confirm: () => t('Tillbaka till fabrikens utseende? Du äger det du köpt.', 'Back to the factory looks? What you bought is still yours.'), answers: [RESTORE, CANCEL] as [string, string] }]),
    ];
  }

  function buildItems(career: CareerState): MenuOptions<string>['items'] {
    const builds = career.garage[car]!.builds ?? [];
    return [
      ...builds.map((b) => {
        const diff = buildChange(career, car, b.name)!;
        const n = diff.on.length + diff.off.length + diff.set.length;
        return { label: tn(b.name), detail: n ? t(`${n} ${n === 1 ? 'skillnad' : 'skillnader'}`, `${n} ${n === 1 ? 'difference' : 'differences'}`) : t('på bilen nu', 'on the car now'), value: `build ${b.name}` };
      }),
      {
        label: SAVE_AS,
        detail: `${builds.length}/${MAX_BUILDS}`,
        value: 'save',
      },
    ];
  }

  // --- A category and a place ---

  async function places(group: string) {
    const at = placeIn(group);
    for (;;) {
      const career = loadCareer().career;
      const all = partPlaces(car, group).filter((p) => hasChoice(career, p));
      const pick = await showMenu<number>({
        ...PAGE,
        title: car,
        crumbs: [tn(group)],
        onCrumb,
        subtitle: cash(formatMoney(career.money)),
        items: [
          ...all.map((p, i) => {
            const on = p.parts.find((u) => levelOf(career, car, u.id));
            const setting = on?.settings?.[settingOf(on, levelOf(career, car, on.id))]?.name;
            const owned = !on && p.choices(career).some((c) => c.id !== null && c.owned);
            const why = p.locked?.(career);
            return {
              label: p.name,
              detail: on ? [`${why ? LOCK_ICON : ''}${tn(on.name)}`, setting].filter(Boolean).join(' · ') : `${ORIGINAL}${owned ? ` · ${t('du äger en del', 'you own a part')}` : ''}`,
              value: i,
              denied: why ? () => why : undefined,
            };
          }),
          backItem(-1),
        ],
        // -1 is the way back.
        initial: Math.max(0, all.findIndex((p) => p.slot === at.row)),
        scroll: at.scroll,
        cancel: -1,
      });
      if (pick < 0) return;
      const place = all[pick]!;
      at.row = place.slot;
      // A works car's part stays on, so its place holds only the settings.
      const fixed = works && place.parts.find((u) => u.settings);
      await choose(fixed ? settingsOf(car, fixed) : place, [tn(group)]);
      if (climbing()) return;
    }
  }

  /** One of the pages under the Appearance tab. */
  async function dressing(group: string) {
    const at = placeIn(group);
    for (;;) {
      const career = loadCareer().career;
      const pick = await showMenu<string>({ ...PAGE, title: car, crumbs: [tn(group)], onCrumb, subtitle: cash(formatMoney(career.money)), items: [...lookRows(career, group), backItem('')], initial: at.row, scroll: at.scroll, cancel: '' });
      if (!pick) return;
      at.row = pick;
      const { place, text } = LOOKS[Number(pick.split(' ')[1])]!;
      const p = place(car);
      if (text) {
        const restoreView = room.keepView();
        if (p.view) room.turnTo(p.view);
        await writeText(text, p.name, car, { ...PAGE, title: car, crumbs: [tn(group), tn(p.name)] });
        show();
        restoreView();
      } else await choose(p, [tn(group)]);
      if (climbing()) return;
    }
  }

  /** The choices for a place, tried on the car as they are highlighted. */
  async function choose(place: Place, over: string[]) {
    const crumbs = [...over, tn(place.name)];
    const restoreView = room.keepView();
    if (place.view) room.turnTo(place.view);
    const partView = room.keepView();
    const scroll = { top: 0 };
    let row: string | null | undefined;
    let note = '';
    let countFrom = loadCareer().career.money;
    for (;;) {
      const career = loadCareer().career;
      const every = place.choices(career);
      const goal = goalOf(career, car);
      const outside = (c: Choice) => {
        const after = !c.worn && c.id !== null && preview(career, c);
        return !!after && classOf(after, car).tier > goal;
      };
      const beyond = place.drives ? every.filter(outside) : [];
      const choices = inClassOnly() ? every.filter((c) => !beyond.includes(c)) : every;
      const afters = choices.map((c) => preview(career, c));
      let at = Math.max(0, choices.findIndex((c) => (row === undefined ? c.worn : c.id === row)));
      let comparing = false;
      const leaving = (after: CareerState | null | undefined) => (place.drives && after ? leaveText(career, car, after) : '');
      let open = true;
      const levels = afters.map((a) => fittedLevels(a ?? career, car));
      const drawCard = () => {
        if (open) fillCard(choiceCard(career, place, choices[at], levels, levels[at] ?? fittedLevels(career, car), afters[at] ?? career, note));
      };
      const showChoice = () => {
        const c = choices[at];
        if (comparing || !c || c.worn) show();
        else show(afters[at] ?? undefined, afters[at] ? undefined : c.look);
      };
      /** Changes the car between the choice and the one it has now. */
      const compare = () => {
        if (!choices[at] || choices[at].worn) return;
        comparing = !comparing;
        showChoice();
      };
      const menu = showMenu<number>({
        ...PAGE,
        title: car,
        crumbs,
        onCrumb,
        subtitle: cash(formatMoney(countFrom)),
        aside: card(''),
        items: [
          ...choices.map((c, i) => ({
            label: (c.color === undefined ? '' : swatch(c.color)) + tn(c.name),
            detail: status(career, c),
            value: i,
            chosen: c.worn,
            denied: () =>
              c.worn ? !c.settings && t('Den sitter redan på bilen.', 'It is on the car already.') : place.drives && racing() ? RACING : c.locked ? c.locked.why : career.money < priceOf(c) && poor(priceOf(c)),
            confirm: c.worn ? undefined : () => [c.buy.length ? t(`${tn(c.name)} för ${formatMoney(priceOf(c))}`, `${tn(c.name)} for ${formatMoney(priceOf(c))}`) : tn(c.name), leaving(afters[i])].filter(Boolean).join('. '),
            answers: [leaving(afters[i]) ? (c.buy.length ? t('Köp och lämna klassen', 'Buy and leave the class') : LEAVE) : c.buy.length ? BUY_AND_FIT : c.id === null ? RESTORE : FIT_FREE, CANCEL] as [string, string],
          })),
          ...(beyond.length ? [filterItem(-2)] : []),
          backItem(-1),
        ],
        compare: { label: () => (comparing ? t('visa valet', 'show the choice') : t('visa bilen som nu', 'show the car as now')), toggle: compare },
        initial: at,
        scroll,
        onSelect: (i) => {
          if (i !== at) note = '';
          at = i;
          comparing = false;
          showChoice();
          drawCard();
        },
        onUnflip: () => {
          comparing = !choices[at]!.worn;
          showChoice();
          partView();
        },
        cancel: -1,
      });
      // At the bottom of the card, which may be out of sight on a low screen.
      if (note) document.querySelector('#menu .garage-card .note')?.scrollIntoView({ block: 'nearest' });
      // The test-driven numbers take some 100 ms a build: worked out one at a time once the page is up.
      if (place.drives) void driveAll([fittedLevels(career, car), ...levels], () => open, drawCard);
      if (countFrom !== career.money) countUp(countFrom, career.money);
      countFrom = career.money;
      const pick = await menu;
      open = false;
      note = '';
      if (pick === -2) {
        inClassOnly(!inClassOnly());
        row = undefined;
        continue;
      }
      if (pick < 0) {
        show();
        restoreView();
        return;
      }
      const c = choices[pick]!;
      row = c.id;
      if (c.worn && c.settings) {
        await choose(settingsOf(car, c.settings), crumbs);
        if (climbing()) {
          show();
          restoreView();
          return;
        }
        continue;
      }
      // Read again: a sync may have brought a newer career while the page was open, but never pay another price than the one shown.
      const now = loadCareer().career;
      const fresh = place.choices(now).find((x) => x.id === c.id);
      if (!fresh || priceOf(fresh) !== priceOf(c)) {
        note = line(t('Något har ändrats sedan du öppnade sidan. Titta på priset igen.', 'Something has changed since you opened the page. Look at the price again.'), 'behind');
        continue;
      }
      const result = fresh.take(now);
      // What was confirmed is this class: another one now, or a chosen class it would leave without a word, is asked about again.
      const known = afters[pick];
      if (place.drives && typeof result === 'object' && (!known || carClass(car, fittedLevels(result, car)).tier !== classOf(known, car).tier || leavesGoal(now, car, result) !== leavesGoal(career, car, known))) {
        note = line(t('Bilens klass har ändrats sedan du öppnade sidan. Titta igen.', 'The class of the car has changed since you opened the page. Look again.'), 'behind');
        continue;
      }
      if (place.drives && typeof result === 'object' && racing()) {
        note = line(RACING, 'behind');
        continue;
      }
      if (typeof result === 'object') {
        if (place.drives) fit(result);
        else commit(result);
        if (priceOf(fresh)) coins();
        note = line(c.id === null ? t('Originalet är tillbaka.', 'The original is back.') : place.drives ? t(`${tn(c.name)} sitter på bilen.`, `${tn(c.name)} is on the car.`) : t('Klart. Så ser den ut nu.', 'Done. This is how it looks now.'), 'ahead');
      } else if (result === 'poor') note = line(poor(priceOf(fresh)), 'behind');
      show();
    }
  }

  function status(career: CareerState, c: Choice): string {
    if (c.worn) return [FITTED, c.settings && `${c.settings.settings![settingOf(c.settings, levelOf(career, car, c.settings.id))]!.name} · ${t('ställ in', 'adjust')} ›`].filter(Boolean).join(' · ');
    if (c.locked) return `${LOCK_ICON} ${LOCKED} · ${c.locked.short}`;
    if (c.id === null) return t('gratis', 'free');
    if (!c.buy.length) return c.owned ? `${OWNED} · ${t('gratis', 'free')}` : t('gratis', 'free');
    const html = c.buy.length === 1 ? priceHtml(c.buy[0]!.quote) : formatMoney(priceOf(c));
    return career.money < priceOf(c) ? `<span class="behind">${html}</span>` : html;
  }

  // --- The card ---

  /** `after` is the car with the choice; on the way back there is none, and the car is as it is. */
  function choiceCard(career: CareerState, place: Place, c: Choice | undefined, all: Levels[], after: Levels, then: CareerState, note: string): string {
    const now = fittedLevels(career, car);
    const silent = place.drives && c?.id?.startsWith('bov') && levelOf(career, car, 'antilag');
    return [
      // What every choice has comes first and what differs under it, so nothing moves as they are browsed.
      place.drives && classHtml(career, car, then),
      place.drives && numbersHtml(now, after, all),
      note && `<div class="note">${note}</div>`,
      place.drives && classChangeHtml(career, car, then),
      c?.effect && line(c.effect),
      c?.locked && line(`${LOCK_ICON} ${c.locked.why}`),
      silent && line(t('Tyst så länge antilag är monterat.', 'Silent while anti-lag is fitted.')),
      c?.replaces?.length && line(`${t('Ersätter', 'Replaces')} ${list(c.replaces.map((u) => u.name))}, ${t('som du behåller', 'which you keep')}.`),
      c && costHtml(career, c),
    ].filter(Boolean).join('');
  }

  /** Bars for the numbers that differ between the choices. */
  function numbersHtml(now: Levels, after: Levels, all: Levels[]): string {
    const a = values(car, now, false);
    const b = values(car, after, false);
    const bars = moved(car, now, all, false);
    const waiting = [now, ...all].some((l) => !isDriven(car, l));
    const text = (s: Stat, v: number) => (s.id === 'stops' && v >= s.scale[1] ? `${v}+` : `${num(v, s.digits)} ${s.unit}`.trim());
    const delta = (s: Stat) => {
      const d = change(s, a[s.id], b[s.id]);
      return d ? ` <span class="delta${s.more === undefined ? '' : d > 0 === s.more ? ' ahead' : ' behind'}">${d > 0 ? '+' : '−'}${num(Math.abs(d), s.digits)}</span>` : '';
    };
    const share = (s: Stat, v: number) => Math.max(1, Math.min(100, (100 * (v - s.scale[0])) / (s.scale[1] - s.scale[0])));
    const row = (s: Stat) => {
      if (a[s.id] === undefined || b[s.id] === undefined) return '';
      const [was, is] = [share(s, a[s.id]!), share(s, b[s.id]!)];
      const differs = change(s, a[s.id], b[s.id]) !== 0;
      const bar = (cls: string, from: number, to: number) => `<b class="${cls}" style="left:${from.toFixed(1)}%;width:${(to - from).toFixed(1)}%"></b>`;
      const both = bar('was', 0, was) + (!differs ? '' : is > was ? bar('gain', was, is) : bar('loss', is, was));
      return `<tr><th>${STAT_NAMES[s.id]}</th><td>${text(s, b[s.id]!)}${delta(s)}</td></tr><tr><td colspan="2"><i>${both}</i></td></tr>`;
    };
    return [
      bars.length && `<table class="stat-bars">${bars.map(row).join('')}</table>`,
      // Where their bars will come.
      waiting && `<p class="legend">${t('Provkör…', 'Test driving…')}</p>`,
      bars.length && `<p class="legend"><span><i class="was"></i>${t('nu', 'now')}</span> <span><i class="gain"></i>${t('vinner', 'gains')}</span> <span><i class="was loss"></i>${t('tappar', 'loses')}</span> ${t('längre är bättre eller mer', 'longer is better or more')}</p>`,
    ].filter(Boolean).join('');
  }

  /** What the row's price doesn't say: what it is made up of, and what is left. */
  function costHtml(career: CareerState, c: Choice): string {
    if (c.worn || c.locked) return '';
    if (!c.buy.length) return c.id === null ? line(t('Det du äger finns kvar.', 'What you own is still yours.')) : '';
    const price = priceOf(c);
    const left = career.money - price;
    const row = (k: string, v: string, cls = '') => `<tr${cls && ` class="${cls}"`}><th>${k}</th><td>${v}</td></tr>`;
    return `<table class="cost">${[
      ...(c.buy.length > 1 ? [row(t('Delen kräver fler delar', 'The part needs others'), ''), ...c.buy.map((b) => row(tn(b.name), formatMoney(b.quote.list)))] : []),
      ...c.buy.flatMap(({ quote: q }) => (q.by ? [row(`${q.by.sponsor.name} ${percent(q.by, rateOf(career, q.by))}`, `−${formatMoney(q.list - q.price)}`, 'ahead')] : [])),
      left < 0 ? row(t('Saknas', 'Short by'), formatMoney(-left), 'behind') : row(t('Kvar efter köp', 'Left after purchase'), formatMoney(left)),
    ].join('')}</table>`;
  }

  // --- Saved builds ---

  async function build(name: string) {
    const restoreView = room.keepView();
    const career = loadCareer().career;
    const diff = buildChange(career, car, name);
    if (!diff) return;
    const { on, off, set, after } = diff;
    const same = !on.length && !off.length && !set.length;
    const [now, then] = [fittedLevels(career, car), fittedLevels(after ?? career, car)];
    let open = true;
    const html = () => [buildDiffHtml(diff, same), classHtml(career, car, after ?? career), classChangeHtml(career, car, after ?? career), numbersHtml(now, then, [then])].join('');
    show(after ?? undefined);
    const menu = showMenu<'fit' | 'replace' | 'remove' | ''>({
      ...PAGE,
      title: car,
      crumbs: [tn(name)],
      subtitle: cash(formatMoney(career.money)),
      aside: card(html()),
      items: [
        {
          label: t('Montera bygget', 'Fit the build'),
          detail: same ? t('på bilen nu', 'on the car now') : t('gratis', 'free'),
          value: 'fit',
          denied: () => (racing() ? RACING : same ? t('Bilen är redan byggd så.', 'The car is built like that already.') : !after && t('Bygget har delar du inte äger. Köp dem först.', 'The build has parts you do not own. Buy them first.')),
          confirm: () => (after && leaveText(career, car, after)) || t('Byta till bygget?', 'Change to the build?'),
          answers: [after && leavesGoal(career, car, after) ? LEAVE : FIT_FREE, CANCEL],
        },
        ...(same ? [] : [{ label: t('Ersätt med bilen som den är', 'Replace with the car as it is'), value: 'replace' as const, confirm: () => t(`Spara över ${tn(name)}?`, `Overwrite ${tn(name)}?`), answers: [t('Spara över', 'Overwrite'), CANCEL] as [string, string] }]),
        { label: t('Ta bort bygget', 'Remove the build'), detail: t('delarna finns kvar', 'the parts stay'), value: 'remove', confirm: () => t(`Ta bort ${tn(name)}?`, `Remove ${tn(name)}?`), answers: [t('Ta bort', 'Remove'), CANCEL] },
        backItem(''),
      ],
      onUnflip: restoreView,
      cancel: '',
    });
    void driveAll([now, then], () => open, () => {
      fillCard(html());
    });
    const pick = await menu;
    open = false;
    // Read again: a sync may have brought a newer career while the page was open.
    const fresh = loadCareer().career;
    const result = pick === 'fit' ? (buildChange(fresh, car, name)?.after ?? 'unknown') : pick === 'replace' ? saveBuild(fresh, car, name) : pick === 'remove' ? removeBuild(fresh, car, name) : null;
    if (pick === 'fit' && result && typeof result === 'object' && (racing() || !after || leavesGoal(fresh, car, result) !== leavesGoal(career, car, after))) {
      message = line(racing() ? RACING : t('Bilens klass har ändrats sedan du öppnade sidan. Titta igen.', 'The class of the car has changed since you opened the page. Look again.'), 'behind');
    } else if (result && typeof result === 'object') {
      if (pick === 'fit') fit(result);
      else commit(result);
      message = line({ fit: t(`${tn(name)} sitter på bilen.`, `${tn(name)} is on the car.`), replace: t(`${tn(name)} är sparat.`, `${tn(name)} is saved.`), remove: t(`${tn(name)} är borttaget.`, `${tn(name)} is removed.`), '': '' }[pick], 'ahead');
    }
    show();
    restoreView();
  }

  async function saveAs() {
    const builds = loadCareer().career.garage[car]!.builds ?? [];
    if (builds.length >= MAX_BUILDS) {
      message = line(t('Det får inte plats fler byggen. Ta bort eller ersätt ett.', 'There is no room for more builds. Remove or replace one.'), 'behind');
      return;
    }
    const free = BUILD_NAMES.filter((n) => !builds.some((b) => b.name === n));
    const page = { ...PAGE, title: car, crumbs: [SAVE_AS] };
    const picked = await showMenu<string>({
      ...page,
      items: [...free.map((n) => ({ label: tn(n), value: n })), { label: t('Eget namn…', 'A name of your own…'), value: ' ' }, backItem('')],
      cancel: '',
    });
    if (!picked) return;
    let name = picked;
    let problem = '';
    while (picked === ' ') {
      let typed = '';
      const ok = await showMenu<boolean>({
        ...page,
        subtitle: t('Högst 24 tecken', 'At most 24 characters'),
        aside: cardOrNone([problem]),
        input: { placeholder: t('Namn', 'Name'), value: name.trim(), onDone: (v) => (typed = v.trim()) },
        items: [{ label: t('Spara', 'Save'), value: true }, backItem(false)],
        cancel: false,
      });
      if (!ok) return;
      name = typed;
      problem = !isText(name)
        ? line(t('Skriv ett namn med bokstäver, siffror och mellanslag.', 'Write a name with letters, digits and spaces.'), 'behind')
        : (loadCareer().career.garage[car]?.builds ?? []).some((b) => tn(b.name) === name || b.name === name)
          ? line(t('Du har redan ett bygge med det namnet.', 'You already have a build with that name.'), 'behind')
          : '';
      if (!problem) break;
    }
    const result = saveBuild(loadCareer().career, car, name);
    if (typeof result !== 'object') return;
    commit(result);
    placeIn('builds').row = `build ${name}`;
    message = line(t(`${tn(name)} är sparat.`, `${tn(name)} is saved.`), 'ahead');
  }

  // --- Service and sale ---

  async function service() {
    const career = loadCareer().career;
    const metres = career.garage[car]?.metres ?? 0;
    const rows = SERVICE.map(({ name, interval, price }, i) => `<tr><th>${name}</th><td>${decimal((interval - (metres % interval)) / 1000)} km</td><td>${priceHtml(quote(career, car, { service: i }, price * WORKSHOP_RATE[tierOf(car)]))}</td></tr>`).join('');
    await showMenu({
      title: t('Nästa service', 'Next service'),
      subtitle: car,
      body: `<table class="specs">${rows}</table><div class="note-line">${t('Tabellen visar återstående körsträcka och pris. Service dras automatiskt efter avslutad tävling, högst halva prissumman. Krockskador lagas separat.', 'Distance remaining and cost per service. Automatic service costs at most half the prize after each completed event. Crash repairs are separate.')}</div>`,
      items: [backItem('')],
      cancel: '',
    });
  }

  async function sell(): Promise<boolean> {
    const career = loadCareer().career;
    const offer = salePrice(career, car);
    const active = loadChampionship()?.car;
    const allowed = sellCar(career, car, active) !== null;
    const yes = await showMenu<boolean>({
      title: t('Sälj bil', 'Sell car'),
      subtitle: car,
      body: allowed
        ? t(
            `Du får ${formatMoney(offer)} för bilen med alla delar du köpt till den. Du behåller bilens nivå och statistik. Saldo efter försäljning ${formatMoney(career.money + offer)}.`,
            `You receive ${formatMoney(offer)} including every part you bought for it. Level and stats stay. Balance after sale ${formatMoney(career.money + offer)}.`,
          )
        : active === car
          ? t('Bilen används i ett mästerskap.', 'This car is in a championship.')
          : t('Efter försäljning av sista bilen behöver du ha minst 40 000 kr.', 'Selling your last car must leave you at least SEK 40,000.'),
      items: [backItem(false), ...(allowed ? [{ label: t('Bekräfta försäljning', 'Confirm sale'), value: true }] : [])],
      cancel: false,
    });
    if (!yes) return false;
    const now = loadCareer().career;
    const sold = sellCar(now, car, loadChampionship()?.car);
    if (!sold || salePrice(now, car) !== offer) return false;
    commit(sold);
    coins();
    return true;
  }

  /** Test-drives the builds not driven yet, one at a time between frames, and calls `done` when all are there. */
  async function driveAll(builds: Levels[], open: () => boolean, done: () => void) {
    if (builds.every((l) => isDriven(car, l))) return;
    // Each holds up the page, so not while it moves in.
    await new Promise((r) => setTimeout(r, 450));
    for (const l of builds) {
      if (isDriven(car, l)) continue;
      await new Promise((r) => setTimeout(r, 60));
      if (!open()) return;
      values(car, l);
    }
    done();
  }
}
