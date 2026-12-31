/** A fixed example for the developer preview. Neither weekly submissions nor career saves feed this table. */
import { stageTargets, tierOf } from './career';
import { monthCalendar, monthStandings } from './monthly';
import { weeklyChallenge } from './weekly';

export const SCENARIOS = ['pending', 'win', 'second', 'third', 'fourth', 'miss'] as const;
type Scenario = typeof SCENARIOS[number];

export function exampleMonth(past: boolean, scenario: Scenario) {
  const calendar = monthCalendar(Date.UTC(2027, past ? 10 : 11, 1));
  const rounds = calendar.rounds.map(round => {
    const { stage, model } = weeklyChallenge(round.week);
    return { ...round, stage: stage.name, car: model.make().name };
  });
  const order = past
    ? [['Du', 'Alva', 'Ivar', 'Signe'], ['Du', 'Ivar', 'Signe', 'Alva'], ['Ivar', 'Alva', 'Signe'], ['Du', 'Alva', 'Ivar', 'Signe']]
    : [['Alva', 'Du', 'Ivar', 'Signe'], ['Du', 'Alva', 'Signe', 'Ivar'], ['Ivar', 'Alva', 'Du', 'Signe']];
  if (!past && scenario !== 'pending') {
    const final = ['Ivar', 'Alva', 'Signe'];
    if (scenario !== 'miss') final.splice(SCENARIOS.indexOf(scenario) - 1, 0, 'Du');
    order.push(final);
  }
  const scores = monthStandings(order.map((drivers, i) => {
    const round = rounds[i]!;
    const target = stageTargets(round.stage, tierOf(round.car))![0];
    return new Map(drivers.map((id, rank) => [id, target + 2.37 * rank + 0.41 * i]));
  }));
  return { ...calendar, rounds, scores, you: scores.find(s => s.id === 'Du')!, pending: order.length < 4 };
}
