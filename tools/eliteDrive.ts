/** Synthetic stage inputs for tools/elite.ts. No saved career or human driving logs. */
import { readFileSync } from 'node:fs';
import { trial, replay, eliteResult } from './eliteTrial';
import { recordRivalMeetings } from '../src/career/rivals';
import { raceSpec } from '../src/career/carClass';
import { applyUpgrades, carWith, levelsOf, newCareer } from '../src/career/career';
import { CHAMPIONSHIPS, eventWeather } from '../src/career/championship';
import type { RaceSpec } from '../src/career/garage';
import { ProfileDriver, SORA_PROFILES } from '../src/physics/autopilot';
import { Car } from '../src/physics/car';
import { loadGround } from '../src/physics/loadGround';
import { CARS } from '../src/physics/params';
import { mix } from '../src/physics/rng';
import { bestTyre, Stage, stageByName, START_S } from '../src/physics/stage';
import { WEATHER_SLOWDOWN } from '../src/physics/weather';

const car = 'Sora 2.0 Turbo';
export const builds = [[], ['stripped', 'intake', 'exhaust2', 'racecat2', 'gravelslicks']]
  .map(parts => raceSpec(car, levelsOf(car, carWith(car, parts))));

/** Fresh repairs before each leg. Five seconds stranded or a stage average below 36 km/h ends a run. */
function drive(stage: Stage, spec: RaceSpec) {
  const factory = CARS.find(m => m.make().name === spec.car)!.make();
  const params = applyUpgrades(factory, spec.parts);
  const car = new Car({ ...params, tyre: bestTyre(stage.def) }, stage);
  const from = stage.poseAt(START_S - 8);
  car.reset(from.x, from.z, from.heading, 0);
  const profile = SORA_PROFILES.Grinsbol!;
  const pace = 0.88 * params.gripScale * (params.mass / factory.mass) ** -0.12 / WEATHER_SLOWDOWN[stage.weather] ** 2;
  const driver = new ProfileDriver(stage, car, { ...profile, mu: profile.mu * pace, brake: profile.brake * pace });
  let start = 0, stuck = 0, offs = 0, off = false;
  const hz = 240;
  for (let tick = 0; tick < hz * stage.length / 10; tick++) {
    const hit = stage.project(car.pos.x, car.pos.z);
    if (!start && hit.s >= START_S) start = tick;
    if (hit.s >= stage.finish) return { time: (tick - start) / hz, offs };
    const over = hit.d - hit.width / 2;
    if (over > 1 && !off) offs++;
    off = over > (off ? 0 : 1);
    stuck = tick > 5 * hz && car.speed < 1 ? stuck + 1 : 0;
    if (stuck > 5 * hz) break;
    car.step(1 / hz, driver.input(car));
  }
  return { time: null, offs };
}

export async function driveSeason() {
  const season = [];
  for (const [i, def] of CHAMPIONSHIPS.slice(0, 5).entries()) {
    const seed = mix(i + 1);
    const weather = eventWeather(def, seed);
    const legs = [];
    for (const [leg, name] of def.legs.entries()) {
      const road = stageByName(name)!;
      await loadGround(road.ground);
      const stage = new Stage(road);
      stage.weather = weather[leg]!;
      legs.push({ name, version: road.version, weather: stage.weather, light: road.light ?? 'day',
        tyre: bestTyre(road), runs: builds.map(spec => drive(stage, spec)) });
    }
    season.push({ id: def.id, seed, legs });
  }
  return season;
}

type Season = Awaited<ReturnType<typeof driveSeason>>;

export function measuredSeason(): Season {
  const [header, ...events] = readFileSync(new URL('./eliteSeason.ndjson', import.meta.url), 'utf8').trim().split('\n');
  const season: Season = events.map(line => JSON.parse(line));
  if (header !== JSON.stringify(builds) || season.length !== 5) throw new Error('Refresh the frozen class 3 season');
  season.forEach(({ id, seed, legs }, i) => {
    const def = CHAMPIONSHIPS[i]!;
    const weather = eventWeather(def, seed);
    if (def.id !== id || legs.length !== def.legs.length || legs.some((leg, index) => {
      const road = stageByName(def.legs[index]!)!;
      return leg.name !== road.name || leg.version !== road.version || leg.weather !== weather[index] ||
        leg.light !== (road.light ?? 'day') || leg.tyre !== bestTyre(road);
    })) throw new Error('Conditions changed. Rerun --drive before comparing ' + id);
  });
  return season;
}

/** One continuous stock season. Reuse its exact start lists to compare the upgraded car. */
export function reportSeason(season: Season) {
  let career = newCareer();
  let saved = 0, retained = 0, pairs = 0;
  console.log('Frozen builds', JSON.stringify(builds));
  for (const { id, seed, legs } of season) {
    const def = CHAMPIONSHIPS.find(d => d.id === id)!;
    const history = career.rivalHistory;
    const t = trial(def, builds[0]!, seed, history);
    console.log(id, seed, t.field.map(r => [r.id, r.style ?? '-', r.pace.toFixed(5)].join(':')).join(' '));
    const results = builds.map((spec, i) => {
      if (spec.tier !== t.spec.tier) throw new Error('Cannot reuse a field from another class');
      const times: number[] = [];
      let offs = 0;
      for (const l of legs) {
        const run = l.runs[i]!;
        offs += run.offs;
        if (run.time === null) break;
        times.push(run.time);
      }
      const result = times.length ? replay(t, times) : null;
      const fixed = times.length ? replay(t, times, false) : null;
      const complete = times.length === legs.length;
      const elite = complete ? eliteResult(t, times, history) : null;
      const total = times.reduce((a, b) => a + b, 0);
      if (i === 0 && result && complete)
        career = recordRivalMeetings(career, { id, tier: spec.tier, rivals: result.rivals, times });
      console.log(i ? 'Improved' : 'Stock', complete ? [result!.place, total.toFixed(2), result!.gap.toFixed(2), fixed!.gap.toFixed(2)] : 'DNF',
        'Elite margin', elite?.gap.toFixed(2) ?? 'DNF', 'offs', offs, 'lead changes', result?.legs.filter(l => l.change).length ?? 0);
      return { result, total, complete };
    });
    const [stock, upgraded] = results;
    if (stock!.complete && upgraded!.complete) {
      pairs++;
      saved += stock!.total - upgraded!.total;
      retained += stock!.result!.gap - upgraded!.result!.gap;
    }
    console.log('Stage version weather light tyre | seconds offs pace stage-gap overall-gap position leader (stock, improved)');
    legs.forEach((l, index) => {
      console.log(l.name, l.version, l.weather, l.light, l.tyre, ...results.map(({ result }, i) => {
        const row = result?.legs[index];
        const run = l.runs[i]!;
        if (!row) return index === (result?.legs.length ?? 0) ? 'DNF off=' + run.offs : 'DNS';
        return [run.time!.toFixed(2), run.offs, row.pace.toFixed(4), row.stageGap.toFixed(2), row.gap.toFixed(2), row.place, row.leader].join(' ');
      }));
    });
  }
  console.log('Paired finishes', pairs, 'seconds saved', saved.toFixed(2), 'margin gained', retained.toFixed(2));
}
