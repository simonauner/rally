import type { CareerState } from './account/protocol';
import { CHAMPIONSHIPS, championshipKm, championshipUnlocked, hasWon, unlockHint, type ChampionshipDef } from './career/championship';
import { loadCareer } from './career/store';
import { formatTime } from './hud';
import { decimal, t, tn } from './i18n';
import { CHAMPIONSHIP_IMAGES, stageImage } from './images';
import { showMenu } from './menu';
import { STAGE_LENGTHS } from './physics/real/lengths';
import { FULL_STAGES, STAGES, START_S, surfaceShares, type Light, type StageDef } from './physics/stage';
import { SURFACES, type SurfaceId } from './physics/surfaces';
import { WEATHER_NAMES, type Weather } from './physics/weather';
import { loadRecord } from './records';

const LIGHT_NAMES: Record<Light, string> = { day: '', dawn: t('gryning', 'dawn'), dusk: t('skymning', 'dusk'), night: t('natt', 'night') };

/** The map data's source (StageDef.credit) is built from these Swedish phrases. */
const CREDIT_PHRASES: [RegExp, string][] = [
  [/ i (Rally Sweden|Royal Rally)/g, ' in $1'],
  [/\bdel (\d+) av (\d+)/g, 'part $1 of $2'],
  [/hela sträckan/g, 'full stage'],
  [/kartdata/g, 'map data'],
  [/\bhöjd\b/g, 'elevation'],
  [/\bskogsdata\b/g, 'forest data'],
];
const creditText = (credit: string) => t(credit, CREDIT_PHRASES.reduce((s, [from, to]) => s.replace(from, to), credit));
/** The stage's length in km, e.g. "4,5 km". */
const km = (kilometres: number) => `${decimal(kilometres)} km`;

/**
 * The stages per championship: each stage under the first championship it is run in (class 2 lists only its new
 * stages), and a won championship also its whole special stages.
 */
function stageGroups(career: CareerState) {
  const listed = new Set<string>();
  // The long championships run whole stages that are already listed under the championships they come from, except
  // those opened by earlier long ones, whose stages are driven only whole: those are listed once the championship is won.
  return CHAMPIONSHIPS.filter((c) => !c.long || c.unlockedBy).map((c) => {
    const legs = c.unlockedBy && !hasWon(career, c) ? [] : c.legs.filter((leg) => !listed.has(leg));
    legs.forEach((leg) => listed.add(leg));
    if (hasWon(career, c)) legs.push(...FULL_STAGES.filter((f) => f.legs!.every((leg) => c.legs.includes(leg))).map((f) => f.name));
    return { c, legs };
  }).filter((g) => g.legs.length > 0);
}

/** How many stages the career can drive as single stages. */
export const unlockedStageCount = (career: CareerState) =>
  stageGroups(career).reduce((n, g) => n + (championshipUnlocked(career, g.c) ? g.legs.length : 0), 0);

/**
 * Picks a stage in two steps: first the championship it belongs to, then the stage, with the best time per
 * stage. `extra` adds text after the time. Null = Tillbaka from the first step.
 * Stages in championships not yet unlocked in the career are shown locked. A won championship also lists its
 * whole special stages, all its parts in one run.
 */
export async function pickStage(title: string, extra?: (s: StageDef) => string): Promise<StageDef | null> {
  const career = loadCareer().career;
  // The stage images are fetched right away, so they show immediately when you enter a championship.
  for (const s of STAGES) {
    const url = stageImage(s.name);
    if (url) new Image().src = url;
  }
  const groups = stageGroups(career);
  for (;;) {
    const id = await showMenu<string>({
      title,
      side: true,
      items: [
        ...groups.map(({ c, legs }) =>
          championshipUnlocked(career, c)
            ? { label: tn(c.name), note: `<span>${t('Klass', 'Class')} ${c.tier}</span><span>${legs.length === 1 ? t('1 etapp', '1 stage') : `${legs.length} ${t('etapper', 'stages')}`}, ${km(championshipKm(c))}</span>`, image: CHAMPIONSHIP_IMAGES[c.id], value: c.id }
            : { label: tn(c.name), note: `<span>${t('Klass', 'Class')} ${c.tier}</span><span>${unlockHint(career, c).replace(/^./, (x) => x.toUpperCase())} ${t('i karriären för att låsa upp', 'in career mode to unlock')}</span>`, image: CHAMPIONSHIP_IMAGES[c.id], value: c.id, locked: true },
        ),
        { label: t('← Tillbaka', '← Back'), value: '' },
      ],
      cancel: '',
    });
    const group = groups.find((g) => g.c.id === id);
    if (!group) return null;
    const champ = group.c;
    if (!championshipUnlocked(career, champ)) continue;
    const name = await showMenu<string>({
      title: tn(champ.name),
      side: true,
      items: [
        ...group.legs.flatMap((leg) => {
          const s = [...STAGES, ...FULL_STAGES].find((x) => x.name === leg);
          if (!s) return [];
          // Under the name: light, the best time per car class, the extra and the source, one line each.
          const lines = [
            s.legs ? `${t(`alla ${s.legs.length} etapper i ett svep`, `all ${s.legs.length} stages in one run`)}, ${km((STAGE_LENGTHS[s.name] ?? 0) / 1000)}` : '',
            LIGHT_NAMES[s.light ?? 'day'],
            // The class is named when it is not the championship's own.
            ...([1, 2] as const).map((tier) => {
              const best = loadRecord(s, tier);
              return best ? `${t('bästa', 'best')}${tier === champ.tier ? '' : ` ${t('i klass', 'in class')} ${tier}`} ${formatTime(best.time)}` : '';
            }),
            extra?.(s) ?? '',
            s.credit ? `${t('verklig väg · kartdata', 'real road · map data')} © OpenStreetMap contributors` : '',
          ].filter(Boolean);
          return [{ label: tn(s.name), note: lines.map((l) => `<span>${l}</span>`).join('') || undefined, image: stageImage(s.name), value: s.name }];
        }),
        { label: t('← Tillbaka', '← Back'), value: '' },
      ],
      cancel: '',
    });
    const stage = [...STAGES, ...FULL_STAGES].find((s) => s.name === name);
    if (stage) return stage;
  }
}

const MAP_COLORS: Record<SurfaceId, string> = { asphalt: '#9aa4b0', gravel: '#d9a55b', mud: '#8a5a2b', snow: '#7fa8d6', snowbank: '#7fa8d6', water: '#2fb8d8' };

/** Distance along the stage's points (every 20 m) to each point, and the driven length. */
function stageAlong(def: StageDef) {
  const pts = def.points;
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  return { at, length: STAGE_LENGTHS[def.name] ?? at[at.length - 1]! - START_S };
}

/** Top-down map of the stage coloured by surface, drawn straight from its points without building the whole stage. */
export function stageMapHtml(def: StageDef): string {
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
      lines.push(`<polyline points="${run.join(' ')}" stroke="${MAP_COLORS[path[i - 1]!.surface]}"/>`);
      run = [xy(path[i]!)];
    }
  }
  const sw = Math.max(maxX - minX, maxZ - minZ) / 60;
  const pad = sw * 1.5; // fits the start/finish marker (r = 1.3 sw)
  const dot = (p: { x: number; z: number }, c: string) => `<circle cx="${p.x.toFixed(0)}" cy="${p.z.toFixed(0)}" r="${(sw * 1.3).toFixed(1)}" fill="${c}"/>`;
  return `<svg viewBox="${minX - pad} ${minZ - pad} ${maxX - minX + 2 * pad} ${maxZ - minZ + 2 * pad}" class="map">
    <g fill="none" stroke-width="${sw.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round">${lines.join('')}</g>
    ${dot(path[0]!, '#4caf50')}${dot(path[path.length - 1]!, '#e53935')}
  </svg>`;
}

/** The championship a stage is run in; for a whole special stage, the one all its parts are run in. */
export function rallyOf(def: StageDef): ChampionshipDef | undefined {
  return CHAMPIONSHIPS.find((c) => c.legs.includes(def.name) || def.legs?.every((l) => c.legs.includes(l)));
}

/**
 * A stage screen's heading (HTML): the rally, and in a championship which stage of how many (`leg`, 0-based), above the stage's name.
 * `name` replaces the name's HTML, e.g. with arrows around it.
 */
export function stageTitle(def: StageDef, rally = rallyOf(def), leg = -1, name = tn(def.name)): string {
  const line = rally ? `${tn(rally.name)}${leg >= 0 ? t(` etapp ${leg + 1} av ${rally.legs.length}`, ` stage ${leg + 1} of ${rally.legs.length}`) : ''}` : '';
  return `${line ? `<small class="rally">${line}</small>` : ''}${name}`;
}

/** Stage preview: the weather if given, time of day, length, surface and, unless `map` is false (the caller shows it elsewhere), the map. */
export function stagePreviewHtml(def: StageDef, map = true, weather?: Weather): string {
  const shares = (Object.entries(surfaceShares(def)) as [SurfaceId, number][]).sort((a, b) => b[1] - a[1]);
  const { length } = stageAlong(def);
  const image = stageImage(def.name);
  return `${image ? `<img class="banner" src="${image}" alt="">` : ''}<table class="specs">
    ${weather ? `<tr><th>${t('Väder', 'Weather')}</th><td>${tn(WEATHER_NAMES[weather])}</td></tr>` : ''}
    <tr><th>${t('Tid på dygnet', 'Time of day')}</th><td>${LIGHT_NAMES[def.light ?? 'day'] || t('dag', 'day')}</td></tr>
    <tr><th>${t('Längd', 'Length')}</th><td>${km(length / 1000)}</td></tr>
    <tr><th>${t('Underlag', 'Surface')}</th><td>${shares.map(([s, k]) => `${tn(SURFACES[s].name).toLowerCase()} ${Math.round(k * 100)} %`).join(', ')}${def.winter ? t(' · vinter', ' · winter') : def.autumn ? t(' · höst', ' · autumn') : ''}</td></tr>
    ${def.credit ? `<tr><th>${t('Källa', 'Source')}</th><td>${creditText(def.credit)}</td></tr>` : ''}
  </table>${map ? stageMapHtml(def) : ''}`;
}
