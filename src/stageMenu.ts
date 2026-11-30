import { CHAMPIONSHIPS, championshipKm, championshipUnlocked, hasWon, unlockHint, type ChampionshipDef } from './career/championship';
import { loadCareer } from './career/store';
import { formatTime } from './hud';
import { CHAMPIONSHIP_IMAGES, stageImage } from './images';
import { showMenu } from './menu';
import { STAGE_LENGTHS } from './physics/real/lengths';
import { FULL_STAGES, STAGES, START_S, surfaceShares, type Light, type StageDef } from './physics/stage';
import { SURFACES, type SurfaceId } from './physics/surfaces';
import { WEATHER_NAMES, type Weather } from './physics/weather';
import { loadRecord } from './records';

const LIGHT_NAMES: Record<Light, string> = { day: '', dawn: 'gryning', dusk: 'skymning', night: 'natt' };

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
  // Each stage is listed under the first championship it is run in; class 2 shows only its new stages.
  const listed = new Set<string>();
  const groups = CHAMPIONSHIPS.map((c) => {
    const legs = c.legs.filter((leg) => !listed.has(leg));
    legs.forEach((leg) => listed.add(leg));
    if (hasWon(career, c)) legs.push(...FULL_STAGES.filter((f) => f.legs!.every((leg) => c.legs.includes(leg))).map((f) => f.name));
    return { c, legs };
  }).filter((g) => g.legs.length > 0);
  for (;;) {
    const id = await showMenu<string>({
      title,
      side: true,
      items: [
        ...groups.map(({ c, legs }) =>
          championshipUnlocked(career, c)
            ? { label: c.name, note: `<span>Klass ${c.tier}</span><span>${legs.length === 1 ? '1 etapp' : `${legs.length} etapper`}, ${championshipKm(c).toFixed(1).replace('.', ',')} km</span>`, image: CHAMPIONSHIP_IMAGES[c.id], value: c.id }
            : { label: c.name, note: `<span>Klass ${c.tier}</span><span>${unlockHint(career, c).replace(/^v/, 'V')} i karriären för att låsa upp</span>`, image: CHAMPIONSHIP_IMAGES[c.id], value: c.id, locked: true },
        ),
        { label: '← Tillbaka', value: '' },
      ],
      cancel: '',
    });
    const group = groups.find((g) => g.c.id === id);
    if (!group) return null;
    const champ = group.c;
    if (!championshipUnlocked(career, champ)) continue;
    const name = await showMenu<string>({
      title: champ.name,
      side: true,
      items: [
        ...group.legs.flatMap((leg) => {
          const s = [...STAGES, ...FULL_STAGES].find((x) => x.name === leg);
          if (!s) return [];
          const best = loadRecord(s);
          // Under the name: light, best time, the extra and the source, one line each.
          const lines = [
            s.legs ? `alla ${s.legs.length} etapper i ett svep, ${((STAGE_LENGTHS[s.name] ?? 0) / 1000).toFixed(1).replace('.', ',')} km` : '',
            LIGHT_NAMES[s.light ?? 'day'],
            best ? `bästa ${formatTime(best.time)}` : '',
            extra?.(s) ?? '',
            s.credit ? 'verklig väg · kartdata © OpenStreetMap contributors' : '',
          ].filter(Boolean);
          return [{ label: s.name, note: lines.map((l) => `<span>${l}</span>`).join('') || undefined, image: stageImage(s.name), value: s.name }];
        }),
        { label: '← Tillbaka', value: '' },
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
export function stageTitle(def: StageDef, rally = rallyOf(def), leg = -1, name = def.name): string {
  const line = rally ? `${rally.name}${leg >= 0 ? ` etapp ${leg + 1} av ${rally.legs.length}` : ''}` : '';
  return `${line ? `<small class="rally">${line}</small>` : ''}${name}`;
}

/** Stage preview: the weather if given, time of day, length, surface and, unless `map` is false (the caller shows it elsewhere), the map. */
export function stagePreviewHtml(def: StageDef, map = true, weather?: Weather): string {
  const shares = (Object.entries(surfaceShares(def)) as [SurfaceId, number][]).sort((a, b) => b[1] - a[1]);
  const { length } = stageAlong(def);
  const image = stageImage(def.name);
  return `${image ? `<img class="banner" src="${image}" alt="">` : ''}<table class="specs">
    ${weather ? `<tr><th>Väder</th><td>${WEATHER_NAMES[weather]}</td></tr>` : ''}
    <tr><th>Tid på dygnet</th><td>${LIGHT_NAMES[def.light ?? 'day'] || 'dag'}</td></tr>
    <tr><th>Längd</th><td>${(length / 1000).toFixed(1).replace('.', ',')} km</td></tr>
    <tr><th>Underlag</th><td>${shares.map(([s, k]) => `${SURFACES[s].name.toLowerCase()} ${Math.round(k * 100)} %`).join(', ')}${def.winter ? ' · vinter' : def.autumn ? ' · höst' : ''}</td></tr>
    ${def.credit ? `<tr><th>Källa</th><td>${def.credit}</td></tr>` : ''}
  </table>${map ? stageMapHtml(def) : ''}`;
}
