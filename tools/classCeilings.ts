/** node --import tsx tools/classCeilings.ts [--legacy] */
import { carClass, CLASS_LIMITS } from '../src/career/carClass';
import { buyUpgrade, carWith, fittedLevels, newCareer, type CareerState, CAR_PRICES, isWorks, upgradesFor, clash, tierOf, type Levels, type Upgrade } from '../src/career/career';


// The score uses peak power, mass, driven axle load and grip. In the current
// catalogue tyres, seat-pro and lightweight strictly improve it. Guards and
// bracing add weight only. Check every panel combination (axle load changes).
const fixed = ['rallytyres','gravelslicks','seat-pro','lightweight'];
const panels = ['bonnet','roof','lid','battery','panels'];
const legacy = process.argv.includes('--legacy');
for (const car of Object.keys(CAR_PRICES).filter(c => !isWorks(c))) {
  const parts = upgradesFor(car).filter(u => legacy || !u.retired);
  const base = parts.filter(u => fixed.includes(u.id));
  const options = new Map<string, Upgrade[]>();
  for (const u of parts) {
    if (base.includes(u) || (u.group !== 'Motor' && !panels.includes(u.slot))) continue;
    // These affect sound, spool or rev inertia only.
    if (['bov','flywheel','turbohose','turbo-response'].includes(u.slot)) continue;
    const slot = options.get(u.slot) ?? [];
    slot.push(u);
    options.set(u.slot, slot);
  }
  const slots = [...options.values()];
  let best = carClass(car, {});
  let build: Levels = {};
  const levels: Levels = Object.fromEntries(base.map(u => [u.id,1]));
  const on = [...base];
  function visit(i: number) {
    if (i === slots.length) {
      // carClass already checks each engine setting.
      const current = carClass(car, levels);
      if (current.tier > best.tier || (current.tier === best.tier && current.points > best.points)) { best = current; build = {...levels}; }
      return;
    }
    visit(i+1);
    for (const u of slots[i]!) {
      if (on.some(v => clash(u,v))) continue;
      on.push(u);
      levels[u.id] = 1;
      visit(i+1);
      delete levels[u.id];
      on.pop();
    }
  }
  visit(0);
  // Reproduce the winning build with actual purchases, including automatic prerequisites.
  const retired = Object.keys(build).filter(id => parts.some(u => u.id === id && u.retired));
  let career: CareerState = { ...newCareer(), money: 1_000_000, garage: { [car]: carWith(car, retired) } };
  for (const id of Object.keys(build).filter(id => !retired.includes(id))) {
    const next = buyUpgrade(career, car, id);
    if (typeof next === 'string') throw new Error(car + ' ' + id + ' ' + next);
    career = next;
  }
  const verified = carClass(car, fittedLevels(career, car));
  if (verified.points !== best.points || verified.hp !== best.hp || verified.tier !== best.tier) throw new Error(car + ' failed purchase check');
  const tier = tierOf(car);
  const gap = CLASS_LIMITS[(tier + 1) as 2 | 3 | 4] - best.points;
  console.log(car, tier, '→', best.tier, best.points, best.hp + ' hp', tier === best.tier && gap > 0 ? gap + ' short' : '', Object.keys(build).join(','));
}
