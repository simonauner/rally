import { aerial, aerialAhead } from './aerial';
import type { CareerState } from './account/protocol';
import { leads } from './board';
import { boardKey } from './career/board';
import { TIERS } from './career/career';
import { entryTiers } from './career/carClass';
import { lengthHeading, CHAMPIONSHIPS, championshipKm, unlockHint, type ChampionshipDef } from './career/championship';
import { loadCareer } from './career/store';
import { formatTime } from './hud';
import { decimal, t, tn } from './i18n';
import { ownMapName } from './custom/land';
import { CHAMPIONSHIP_IMAGES, mapData, stageBackdrop, stageImage } from './images';
import { backItem, showMenu, stepArrow, type MenuOptions } from './menu';
import mistImg from './assets/mist.webp';
import type { Showroom } from './carSelect';
import { STAGE_LENGTHS } from './physics/real/lengths';
import { FOREST_OFFSETS, FOREST_STEP } from './physics/real/forest';
import { FOREST_ROW, FULL_STAGES, STAGES, stageByName, START_S, surfaceShares, type Light, type StageDef } from './physics/stage';
import { SURFACES, type SurfaceId } from './physics/surfaces';
import { weatherName, type Weather } from './physics/weather';
import { loadRecord } from './records';
import { STAGE_MAPS } from './stageMaps';

const LIGHT_NAMES: Record<Light, string> = { day: '', dawn: t('gryning', 'dawn'), dusk: t('skymning', 'dusk'), night: t('natt', 'night') };

/** The map data's source (StageDef.credit) is built from these Swedish phrases. */
const CREDIT_PHRASES: [RegExp, string][] = [
  [/ i (Rally Sweden|Royal Rally)/g, ' in $1'],
  [/\bdel (\d+) av (\d+)/g, 'part $1 of $2'],
  [/hela sträckan/g, 'full stage'],
  [/egen sträcka/g, 'own stage'],
  [/kartdata/g, 'map data'],
  [/\bhöjd\b/g, 'elevation'],
  [/\bskogsdata\b/g, 'forest data'],
  [/, och SLU\b/g, ' and SLU'],
];
const creditText = (credit: string) => t(credit, CREDIT_PHRASES.reduce((s, [from, to]) => s.replace(from, to), credit));
/** The stage's length in km, e.g. "4,5 km". */
const km = (kilometres: number) => `${decimal(kilometres)} km`;

/**
 * The stages per championship: each stage under the first championship it is run in (class 2 lists only its new
 * stages). A long championship is a rally of its own with its whole special stages.
 */
function stageGroups() {
  const listed = new Set<string>();
  return CHAMPIONSHIPS.map((c) => {
    const legs = c.legs.filter((leg) => !listed.has(leg));
    legs.forEach((leg) => listed.add(leg));
    return { c, legs };
  }).filter((g) => g.legs.length > 0);
}

/** A point on the wreath's circle, `deg` from the bottom on `side` (1 left, -1 right). */
const onWreath = (deg: number, side: number, r = 7.5) => {
  const a = (deg * Math.PI) / 180;
  return [12 - side * r * Math.sin(a), 12 + r * Math.cos(a)].map((v) => v.toFixed(2)).join(' ');
};
/** Each side's branch, open at the top, with green leaves in pairs along it, apart from the championships' gold trophies. */
const LAUREL = [1, -1]
  .map((side) => {
    const leaves = [28, 52, 76, 100, 124, 146].flatMap((deg) =>
      [-30, 30].map((tilt) => `<ellipse cx="0" cy="-1.5" rx="1.15" ry="2.4" transform="translate(${onWreath(deg, side)}) rotate(${side * (90 - deg + tilt)})"/>`),
    );
    return `<path d="M${onWreath(12, side)}A7.5 7.5 0 0 ${side > 0 ? 1 : 0} ${onWreath(150, side)}" fill="none" stroke="#2c5e1e" stroke-width=".8"/>${leaves.join('')}`;
  })
  .join('');
/** A laurel wreath for leading a leaderboard: a stage's or the weekly challenge's. */
export const WREATH = `<svg class="trophy" viewBox="0 0 24 24" role="img" aria-label="${t('leder', 'leading')}"><g fill="#5fae3f" stroke="#234d18" stroke-width=".45">${LAUREL}</g></svg>`;

/** A championship's stages can be driven alone once it is open in a class. */
const stagesOpen = (career: CareerState, c: ChampionshipDef) => entryTiers(career, c).length > 0;

/** How many stages the career can drive as single stages. */
export const unlockedStageCount = (career: CareerState) => stageGroups().reduce((n, g) => n + (stagesOpen(career, g.c) ? g.legs.length : 0), 0);

/**
 * Picks a stage in two steps: first the championship it belongs to, then the stage, with the best time per
 * stage. `extra` adds text after the time; `about` says under the heading what kind of driving this is. Null = Tillbaka from the first step.
 * Stages in championships not yet unlocked in the career are shown locked. `browse`, if given, picks among the championship's stages instead of
 * the list (Enstaka lopp's screen with the leaderboards, stageBoardMenu); its null goes back to the championships.
 * `start`, a stage picked here before, opens on that stage's page again (given to `browse`): where Back from the car or the tyres leads.
 */
export async function pickStage(
  title: string,
  extra?: (s: StageDef) => string,
  browse?: (champ: ChampionshipDef, stages: StageDef[], start?: StageDef) => Promise<StageDef | null>,
  start?: StageDef,
  about?: string,
): Promise<StageDef | null> {
  const career = loadCareer().career;
  const groups = stageGroups();
  // The championship last opened, where the highlight is when its stages are left again.
  let last = groups.find((g) => start && g.legs.includes(start.name))?.c.id;
  for (let resume = last !== undefined; ; resume = false) {
    // With the leaderboards (Enstaka lopp): a wreath on a championship with stages whose board the account leads, in any class.
    const led = leads();
    const leads1 = (leg: string) => TIERS.some((k) => led.has(boardKey(stageByName(leg)!, k) ?? ''));
    const leading = (legs: string[]) => (browse ? legs.filter(leads1).length : 0);
    const leadNote = (n: number) => (n ? `<span>${WREATH}${n === 1 ? t('Leder 1 etapp', 'Leading 1 stage') : t(`Leder ${n} etapper`, `Leading ${n} stages`)}</span>` : '');
    const id = resume ? last! : await showMenu<string>({
      title,
      subheading: `<span class="call">${t('Välj rally', 'Choose a rally')}</span>`,
      body: about && `<div>${about}</div>`,
      side: true,
      hero: true,
      initial: last,
      onSelect: (v) => {
        const g = browse && groups.find((x) => x.c.id === v);
        warmWhenIdle(g && stagesOpen(career, g.c) ? stageByName(g.legs[0]!) : undefined);
      },
      items: [
        ...groups.map(({ c, legs }, i) => ({
          heading: lengthHeading(groups.map((g) => g.c), i),
          ...(stagesOpen(career, c)
            ? { label: tn(c.name), note: `<span>${legs.length === 1 ? t('1 etapp', '1 stage') : `${legs.length} ${t('etapper', 'stages')}`}, ${km(championshipKm(c))}</span>${leadNote(leading(legs))}`, image: CHAMPIONSHIP_IMAGES[c.id], value: c.id }
            : { label: tn(c.name), note: `<span>${unlockHint(career, c, 1)} ${t('i karriären för att låsa upp', 'in career mode to unlock')}</span>`, image: CHAMPIONSHIP_IMAGES[c.id], value: c.id, locked: true }),
        })),
        backItem(''),
      ],
      cancel: '',
    });
    const group = groups.find((g) => g.c.id === id);
    if (!group) return null;
    const champ = group.c;
    if (!stagesOpen(career, champ)) continue;
    last = id;
    if (browse) {
      const picked = await browse(champ, group.legs.flatMap((leg) => [...STAGES, ...FULL_STAGES].filter((x) => x.name === leg)), resume ? start : undefined);
      if (picked) return picked;
      continue;
    }
    const name = await showMenu<string>({
      title: tn(champ.name),
      side: true,
      hero: true,
      items: [
        ...group.legs.flatMap((leg) => {
          const s = [...STAGES, ...FULL_STAGES].find((x) => x.name === leg);
          if (!s) return [];
          // Under the name: light, the best time per car class, the extra and the source, one line each.
          const lines = [
            s.legs ? km((STAGE_LENGTHS[s.name] ?? 0) / 1000) : '',
            LIGHT_NAMES[s.light ?? 'day'],
            ...TIERS.map((tier) => {
              const best = loadRecord(s, tier);
              return best ? `${t('bästa i klass', 'best in class')} ${tier} ${formatTime(best.time)}` : '';
            }),
            extra?.(s) ?? '',
            s.credit ? `${t('verklig väg · kartdata', 'real road · map data')} © OpenStreetMap contributors` : '',
          ].filter(Boolean);
          return [{ label: tn(s.name), note: lines.map((l) => `<span>${l}</span>`).join('') || undefined, image: stageImage(s.name), value: s.name }];
        }),
        backItem(''),
      ],
      cancel: '',
    });
    const stage = [...STAGES, ...FULL_STAGES].find((s) => s.name === name);
    if (stage) return stage;
  }
}

const MAP_COLORS: Record<SurfaceId, string> = { asphalt: '#9aa4b0', gravel: '#d9a55b', mud: '#8a5a2b', snow: '#7fa8d6', snowbank: '#7fa8d6', water: '#2fb8d8' };

/** The band beside the road on the map: what lies closest to it on each side. */
const BAND_COLORS = { lake: '#3d8fd1', bog: '#9a8f5c', field: '#d6cc6e', clearcut: '#b3b86f', dense: '#24572d', forest: '#2f6e3a', open: '#88a85a' };
type Band = keyof typeof BAND_COLORS;
/** A winter stage's map: snow-white open ground, frosted green forest that darkens with density, and ice on the lakes. */
const WINTER_BAND_COLORS: Record<Band, string> = { lake: '#9fc3df', bog: '#d8d4c4', field: '#f2f3ef', clearcut: '#dfe5d8', dense: '#7f9f85', forest: '#a9c2ac', open: '#e8edf0' };

/** What lies beside the road at s on `side` (1 left, -1 right): a lake, bog, field or clear-cut from the map data, else dense forest, forest or open ground from the crown cover. */
function bandAt(def: StageDef, s: number, side: 1 | -1): Band | null {
  let hit: Band | null = null;
  for (const lm of def.landmarks ?? []) {
    if (lm.side !== side || s < lm.from || s > lm.to) continue;
    const kind = lm.kind === 'farm' ? 'field' : lm.kind;
    if (kind in BAND_COLORS && hit !== 'lake') hit = kind as Band;
  }
  if (hit) return hit;
  const f = def.forest;
  if (!f) return null;
  const row = Math.min(f.length / FOREST_ROW - 1, Math.max(0, Math.round(s / FOREST_STEP))) * FOREST_ROW + (side > 0 ? 0 : FOREST_OFFSETS.length);
  // The cover 10-50 m out: what a driver sees beside the road.
  const cover = [0, 1, 2].reduce((sum, i) => sum + (f.charCodeAt(row + i) - 97) / 25, 0) / 3;
  return cover > 0.7 ? 'dense' : cover > 0.35 ? 'forest' : 'open';
}

/** Distance along the stage's points (every 20 m) to each point, and the driven length (an own stage may be called what one of the game's is). */
function stageAlong(def: StageDef) {
  const pts = def.points;
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  return { at, length: (def.id ? undefined : STAGE_LENGTHS[def.name]) ?? at[at.length - 1]! - (def.runout ?? 0) - START_S };
}

/** The name a stage's map from the air goes by, if it has one: a reversed stage has the same one. */
function mapOf(def: StageDef): string | undefined {
  const name = def.id ? ownMapName(def.id) : def.name.replace(/ baklänges$/, '');
  return STAGE_MAPS[name] && (def.id || mapData(name)) ? name : undefined;
}
const seasonOf = (def: StageDef) => (def.winter ? 'winter' : def.autumn ? 'autumn' : 'summer');

/** Gets the picture of a stage one step away from the one shown, so that the step shows it at once: its map from the air, or its photo. */
export function warmStage(def: StageDef) {
  const name = mapOf(def);
  const photo = stageImage(def.name);
  if (name) aerialAhead(name, seasonOf(def));
  else if (photo) new Image().src = photo;
}

let resting = 0;
/** The same for the first stage of the championship highlighted or opened, once the player rests on it and the browser has nothing else to do. */
export function warmWhenIdle(def: StageDef | undefined) {
  clearTimeout(resting);
  if (!def) return;
  resting = window.setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(() => warmStage(def)) : warmStage(def)), 300);
}

/**
 * Top-down map of the stage coloured by surface, drawn straight from its points without building the whole stage, with the source under it.
 * A game stage lies on a picture from the air of the land around it (aerial.ts), in the weather and light it is driven in, which fills the card (index.html, .stagemap.real), and so does a player's own (custom/land.ts); a stage without a map has only what lies beside its road.
 */
export function stageMapHtml(def: StageDef, weather: Weather = 'clear'): string {
  const name = mapOf(def);
  const box = name ? STAGE_MAPS[name] : undefined;
  const real = !!box;
  const picture = name ? aerial(name, seasonOf(def)) : null;
  const pts = def.points;
  const { at, length } = stageAlong(def);
  const end = START_S + length;
  // Top-down with z up; local x is left, so x is mirrored. The point at distance s between two points.
  const point = (s: number) => {
    let i = 0;
    while (i < pts.length - 2 && at[i + 1]! < s) i++;
    const u = Math.min(1, Math.max(0, (s - at[i]!) / (at[i + 1]! - at[i]! || 1)));
    return { x: -(pts[i]!.x + (pts[i + 1]!.x - pts[i]!.x) * u), z: -(pts[i]!.z + (pts[i + 1]!.z - pts[i]!.z) * u), surface: pts[i]!.surface };
  };
  const path = [point(START_S), ...pts.flatMap((p, i) => (at[i]! > START_S && at[i]! < end ? [{ x: -p.x, z: -p.z, surface: p.surface }] : [])), point(end)];
  const xs = path.map((p) => p.x);
  const zs = path.map((p) => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const xy = (p: { x: number; z: number }) => `${p.x.toFixed(0)},${p.z.toFixed(0)}`;
  // One line per stretch with the same surface; each point's surface applies up to the next point.
  const lines: string[] = [];
  let run = [xy(path[0]!)];
  for (let i = 1; i < path.length; i++) {
    run.push(xy(path[i]!));
    if (i === path.length - 1 || path[i]!.surface !== path[i - 1]!.surface) {
      lines.push(`<polyline points="${run.join(' ')}" stroke="${real && path[i - 1]!.surface === 'gravel' ? '#fff6e0' : MAP_COLORS[path[i - 1]!.surface]}"/>`);
      run = [xy(path[i]!)];
    }
  }
  const sw = Math.max(maxX - minX, maxZ - minZ) / (real ? 120 : 60);
  const bw = sw * 1.4;
  const pad = real ? sw * 4 : sw * 0.5 + bw; // fits the band and the start/finish marker (r = 1.3 sw)
  // The point `off` to the left of the road at s; mirrored, left of the direction (dx, dz) is (dz, -dx).
  const beside = (s: number, off: number) => {
    const [p, q, c] = [point(Math.max(START_S, s - 2)), point(Math.min(end, s + 2)), point(s)];
    const d = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    return xy({ x: c.x + (off * (q.z - p.z)) / d, z: c.z - (off * (q.x - p.x)) / d });
  };
  // The bands, one line per stretch of the same kind; each sample's kind applies up to the next sample.
  const samples: number[] = [];
  for (let s = START_S; s < end; s += 15) samples.push(s);
  samples.push(end);
  const bands: string[] = [];
  const bandColors = def.winter ? WINTER_BAND_COLORS : BAND_COLORS;
  for (const side of real ? [] : ([1, -1] as const)) {
    const kinds = samples.slice(0, -1).map((s) => bandAt(def, s, side));
    for (let i = 0, j = 0; i < kinds.length; i = j + 1) {
      for (j = i; j + 1 < kinds.length && kinds[j + 1] === kinds[i]; ) j++;
      const off = side * (sw * 0.5 + bw * 0.5);
      if (kinds[i]) bands.push(`<polyline points="${samples.slice(i, j + 2).map((s) => beside(s, off)).join(' ')}" stroke="${bandColors[kinds[i]!]}"/>`);
    }
  }
  const houses = (real ? [] : (def.houses ?? [])).map((h) => `<rect x="${(-h.x - sw * 0.35).toFixed(0)}" y="${(-h.z - sw * 0.35).toFixed(0)}" width="${(sw * 0.7).toFixed(0)}" height="${(sw * 0.7).toFixed(0)}"/>`);
  const dot = (p: { x: number; z: number }, c: string) => `<circle cx="${p.x.toFixed(0)}" cy="${p.z.toFixed(0)}" r="${(sw * (real ? 2 : 1.3)).toFixed(1)}" fill="${c}"${real ? ` stroke="#fff" stroke-width="${(sw * 0.4).toFixed(1)}"` : ''}/>`;
  return `<div class="mapside stagemap${real ? ` real${picture ? '' : ' misty'}${def.winter ? ' winter' : ''}" data-weather="${weather}" data-light="${def.light ?? 'day'}` : ''}"${picture ? ` style="--aerial: url('${picture}')"` : ''}><svg viewBox="${minX - pad} ${minZ - pad} ${maxX - minX + 2 * pad} ${maxZ - minZ + 2 * pad}" class="map"${name ? ` data-map="${name}"` : ''}>
    ${box ? `${landHtml(box, picture, name!, weather === 'fog')}<polyline points="${path.map(xy).join(' ')}" fill="none" stroke="#0009" stroke-width="${(sw * 2.2).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
    <g fill="none" stroke-width="${bw.toFixed(1)}" stroke-linejoin="round" opacity="0.8">${bands.join('')}</g>
    <g fill="#c4553e">${houses.join('')}</g>
    <g fill="none" stroke-width="${sw.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round">${lines.join('')}</g>
    ${dot(path[0]!, '#4caf50')}${dot(path[path.length - 1]!, '#e53935')}
  </svg>${real && (def.light === 'dawn' || def.light === 'dusk') ? '<i class="low-sun"></i>' : ''}${def.credit ? `<div class="credit">${t('Källa', 'Source')}: ${creditText(def.credit)}</div>` : ''}</div>`;
}

/** The picture's edges go over into the mist behind it, on a screen wider than it and in a flight; the same for every map. */
const EDGES = `<linearGradient id="land-side"><stop stop-color="#000"/><stop offset="0.07" stop-color="#fff"/><stop offset="0.93" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
    <linearGradient id="land-top" x2="0" y2="1"><stop/><stop offset="0.1" stop-opacity="0"/><stop offset="0.9" stop-opacity="0"/><stop offset="1"/></linearGradient>
    <mask id="land-edges" x="0" y="0" width="1" height="1" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#land-side)"/><rect width="1" height="1" fill="url(#land-top)"/></mask>`;

/** The picture from the air (none while it is painted), and in fog a thin bank over all of it. */
function landHtml([x, y, w, h]: (typeof STAGE_MAPS)[string], picture: string | null, stage: string, fog: boolean): string {
  const at = `x="${x}" y="${y}" width="${w}" height="${h}"`;
  return `${EDGES}<g mask="url(#land-edges)"><image class="land" data-aerial="${stage}" ${picture ? `href="${picture}"` : ''} ${at}/></g>${fog ? `<image href="${mistImg}" ${at} preserveAspectRatio="none" opacity="0.55"/>` : ''}`;
}

/** The championship a stage is run in; for a whole special stage, the one all its parts are run in. */
function rallyOf(def: StageDef): ChampionshipDef | undefined {
  if (def.id) return undefined;
  return CHAMPIONSHIPS.find((c) => c.legs.includes(def.name) || def.legs?.every((l) => c.legs.includes(l)));
}

/**
 * A stage screen's heading (HTML): the rally, and in a championship which stage of how many (`leg`, 0-based), above the stage's name.
 */
export function stageTitle(def: StageDef, rally = rallyOf(def), leg = -1): string {
  const line = rally ? `${tn(rally.name)}${leg >= 0 ? `<span class="chip">${t('Etapp', 'Stage')} ${leg + 1}/${rally.legs.length}</span>` : ''}` : '';
  return `${line ? `<small class="rally">${line}</small>` : ''}${tn(def.name)}`;
}

/** The heading (HTML) where a championship's stages are browsed: the stage between arrows if there are several, and which of how many (`leg`, 0-based, -1 for none). The championship is in the page's path. */
export const browsedTitle = (name: string, several: boolean, leg: number, of: number) =>
  `${several ? `<span class="leg-nav">${stepArrow('data-leg', -1)}${tn(name)}${stepArrow('data-leg', 1)}</span>` : tn(name)}${leg >= 0 ? `<span class="chip">${t('Etapp', 'Stage')} ${leg + 1}/${of}</span>` : ''}`;

/** Shared heading for the championship stage browser and pre-stage setup. */
export function championshipStageTitle(rally: ChampionshipDef, leg: number, browse = false) {
  const stage = browsedTitle(rally.legs[leg]!, browse && rally.legs.length > 1, leg, rally.legs.length);
  return `<span class="rally-name">${tn(rally.name)}</span><span class="rally-leg">${stage}</span>`;
}

/** A fact as a tile of `.facts`: a small label over a large value. */
export const factTile = (label: string, value: string) => `<div><small>${label}</small><b>${value}</b></div>`;

/** The look of a page about a stage in the garage's car view: over the room behind (the car at the start), else over the stage's picture. */
export const stageLook = (stage: StageDef | string, room?: Showroom | null) => ({
  hero: true,
  carView: true,
  heroImage: room ? undefined : stageBackdrop(typeof stage === 'string' ? stage : stage.name),
});

/**
 * A page about a stage: its card always in the panel at the left (as on the loading screen), and the menu, if it has items,
 * at the right. `card` replaces the stage's own card (the tyres' page adds the conditions' meaning to it).
 */
export function showStagePage<T>(
  stage: StageDef | undefined,
  opts: Omit<MenuOptions<T>, 'side' | 'hero' | 'carView' | 'heroImage' | 'body'> & { room?: Showroom | null; weather?: Weather; card?: string; stageName?: string },
): Promise<T> {
  const { room, weather, card, stageName, ...menu } = opts;
  return showMenu<T>({
    side: true,
    // Its map from the air fills the page, so the room behind shows only for a stage without one.
    ...stageLook(stage ?? stageName ?? '', stage && mapOf(stage) ? null : room),
    // Over the game's own picture (the pause menu): no picture of its own.
    ...(menu.over ? { heroImage: undefined } : {}),
    body: card ?? (stage ? stagePreviewHtml(stage, true, weather) : ''),
    ...menu,
  });
}

/** Stage preview: the weather if given, time of day, length, surface and, unless `map` is false (the caller shows it elsewhere), the map with the source. */
export function stagePreviewHtml(def: StageDef, map = true, weather?: Weather): string {
  const shares = (Object.entries(surfaceShares(def)) as [SurfaceId, number][]).sort((a, b) => b[1] - a[1]);
  const { length } = stageAlong(def);
  const image = stageImage(def.name);
  return `${image ? `<img class="banner" src="${image}" alt="">` : ''}<div class="facts">
    ${factTile(t('Längd', 'Length'), km(length / 1000))}
    ${factTile(t('Underlag', 'Surface'), `${shares.map(([s, k]) => `${tn(SURFACES[s].name).toLowerCase()} ${Math.round(k * 100)} %`).join('<br>')}${def.winter ? `<br>${t('vinter', 'winter')}` : def.autumn ? `<br>${t('höst', 'autumn')}` : ''}`)}
    ${factTile(t('Tid på dygnet', 'Time of day'), LIGHT_NAMES[def.light ?? 'day'] || t('dag', 'day'))}
    ${weather ? factTile(t('Väder', 'Weather'), tn(weatherName(weather, def.light))) : ''}
  </div>${map ? stageMapHtml(def, weather) : ''}`;
}
