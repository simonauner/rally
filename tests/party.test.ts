import { newSecret } from '../src/account/protocol';
import { CHAMPIONSHIPS } from '../src/career/championship';
import { CARS } from '../src/physics/params';
import { FULL_STAGES, STAGES } from '../src/physics/stages';
import { COUNTDOWN_MS, DNF_PENALTY, FINISH_WINDOW_MS, LOAD_TIMEOUT_MS, MAX_PLAYERS, RESULTS_MS, isRoomCode, newRoomCode, parseClientMessage, isRoomConfig, type ClientMessage } from '../src/party/protocol';
import { Room, newRoomState, standings } from '../src/party/room';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

const config = { championship: 'c1', stages: ['Etapp A', 'Etapp B'], car: 'Ljung 1600' };

/** A room with a host and `guests` more players, configured. */
function setup(guests: number) {
  const room = new Room(newRoomState('ABCDE', 7));
  const tokens = Array.from({ length: guests + 1 }, () => newSecret());
  tokens.forEach((t, i) => room.join(t, `Förare ${i}`, i === 0, 0));
  room.receive(tokens[0]!, { t: 'config', config }, 0);
  return { room, tokens, send: (i: number, m: ClientMessage, now: number) => room.receive(tokens[i]!, m, now) };
}

// 1. Codes and message parsing.
{
  const code = newRoomCode();
  check('room code', isRoomCode(code) && !isRoomCode('ABCD0') && !isRoomCode('abcde'), code);
  const token = newSecret();
  const ok =
    parseClientMessage(JSON.stringify({ t: 'hello', token, name: 'Simon', create: true }))?.t === 'hello' &&
    parseClientMessage(JSON.stringify({ t: 'pose', s: 12, p: [1, 2, 3, 0, 0, 0, 1] }))?.t === 'pose' &&
    parseClientMessage(JSON.stringify({ t: 'finish', leg: 0, time: 95.2 }))?.t === 'finish';
  const bad = [
    '{',
    '[]',
    JSON.stringify({ t: 'hello', token: 'kort', name: 'Simon', create: true }),
    JSON.stringify({ t: 'pose', s: 12, p: [1, 2, 3] }),
    JSON.stringify({ t: 'finish', leg: 0, time: 2 }),
    JSON.stringify({ t: 'config', config: { championship: null, stages: [], car: 'x' } }),
    JSON.stringify({ t: 'nuke' }),
  ].filter((m) => parseClientMessage(m) !== null);
  check('message parsing', ok && bad.length === 0, bad.join(' | ') || 'good accepted, bad rejected');
}

// 1b. The other players see the host's names as HTML: markup is refused, and every name in the game passes.
{
  const markup = '<img src=x onerror=alert(1)>';
  const refused = [{ ...config, championship: markup }, { ...config, stages: ['Etapp A', markup] }, { ...config, car: markup }, { ...config, car: 'a&b' }, { ...config, car: 'a"b' }, { ...config, car: '' }].filter(isRoomConfig);
  check('markup in config', refused.length === 0, refused.map((c) => JSON.stringify(c)).join(' | ') || 'rejected');
  const championships = CHAMPIONSHIPS.map((c) => ({ championship: c.id, stages: c.legs, car: 'x' }));
  const singles = [...STAGES, ...FULL_STAGES].map((s) => ({ championship: null, stages: [s.name], car: 'x' }));
  const cars = CARS.map((m) => ({ championship: null, stages: ['x'], car: m.make().name }));
  const blocked = [...championships, ...singles, ...cars].filter((c) => !isRoomConfig(c));
  check('every real name passes', blocked.length === 0, blocked.map((c) => JSON.stringify(c)).join(' | ') || `${championships.length + singles.length + cars.length} configs`);
}

// 2. Joining: create, join, full, started, reconnect, host moves on when the host leaves the lobby.
{
  const room = new Room(newRoomState('ABCDE', 1));
  const a = newSecret();
  check('join empty room', room.join(newSecret(), 'Ana', false, 0) === 'not-found', 'not-found');
  const id = room.join(a, 'Ana', true, 0);
  check('create taken', room.join(newSecret(), 'Bo', true, 0) === 'taken', 'taken');
  const guests = Array.from({ length: MAX_PLAYERS - 1 }, () => newSecret());
  guests.forEach((t, i) => room.join(t, `G${i}`, false, 0));
  check('full', room.join(newSecret(), 'Sen', false, 0) === 'full', `${room.view(0).players.length} players`);
  check('rejoin keeps id', room.join(a, 'Ana', false, 0) === id, `id ${id}`);
  room.disconnect(a, 0);
  const r = room.view(0);
  check('reload keeps the place', r.players.length === MAX_PLAYERS && !r.players[0]!.connected && r.players[1]!.host && room.join(a, 'Ana', false, 0) === id && room.view(0).players[0]!.host, 'host again on return');
  room.receive(a, { t: 'leave' }, 0);
  const v = room.view(0);
  check('host leaves lobby', v.players.length === MAX_PLAYERS - 1 && v.players[0]!.host && v.players.filter((p) => p.host).length === 1, v.players.map((p) => `${p.name}${p.host ? '*' : ''}`).join(' '));
  check('guest cannot configure', !room.receive(guests[1]!, { t: 'config', config }, 0).changed && room.receive(guests[0]!, { t: 'config', config }, 0).changed, 'only the host');
}

// 2b. A closed tab gives its place to a new player, and is dropped at the start.
{
  const { room, tokens } = setup(MAX_PLAYERS - 1);
  room.disconnect(tokens[3]!, 0);
  check('closed tab gives way', typeof room.join(newSecret(), 'Ny', false, 0) === 'number' && room.view(0).players.length === MAX_PLAYERS, `${room.view(0).players.length} players`);
  const { room: r2, tokens: t2 } = setup(2);
  r2.disconnect(t2[1]!, 0);
  r2.receive(t2[0]!, { t: 'start' }, 0);
  check('disconnected dropped at start', r2.view(0).players.length === 2, `${r2.view(0).players.length} players`);
}

// 3. A two-stage championship: ready, countdown, finish window, DNF, results gate, final.
{
  const { room, tokens, send } = setup(2);
  send(0, { t: 'start' }, 1000);
  check('start → loading', room.view(1000).phase === 'loading', room.view(1000).phase);
  check('late join refused', room.join(newSecret(), 'Sen', false, 0) === 'started', 'started');
  // A reload: the socket drops and comes back with the same token, keeping the place.
  room.disconnect(tokens[2]!, 0);
  check('reconnect after start', room.join(tokens[2]!, 'Förare 2', false, 0) === room.view(0).players[2]!.id, 'same id');
  send(0, { t: 'ready', leg: 0 }, 2000);
  send(1, { t: 'ready', leg: 0 }, 2000);
  check('waits for everyone', room.view(2000).phase === 'loading', room.view(2000).phase);
  send(2, { t: 'ready', leg: 0 }, 3000);
  const v = room.view(3000);
  check('countdown', v.phase === 'racing' && v.startInMs === COUNTDOWN_MS, `${v.phase}, start in ${v.startInMs} ms`);
  check('pose relayed', send(1, { t: 'pose', s: 30, p: [0, 0, 0, 0, 0, 0, 1] }, 3500).relay?.t === 'pose', 'to the others');
  check('no finish before start', !send(0, { t: 'finish', leg: 0, time: 90 }, 4000).changed, 'ignored');
  const go = 3000 + COUNTDOWN_MS;
  send(0, { t: 'finish', leg: 0, time: 90 }, go + 90_000);
  send(0, { t: 'finish', leg: 0, time: 80 }, go + 91_000);
  send(1, { t: 'retire', leg: 0 }, go + 95_000);
  const w = room.view(go + 100_000);
  check('finish window', w.finishInMs === FINISH_WINDOW_MS - 10_000 && w.players[0]!.times[0] === 90, `${w.finishInMs} ms left, time ${w.players[0]!.times[0]}`);
  check('no alarm early', room.alarmAt(go + 100_000) === go + 90_000 + FINISH_WINDOW_MS && !room.tick(go + 100_000), 'alarm at the window');
  check('window closes', room.tick(go + 90_000 + FINISH_WINDOW_MS) && room.view(0).phase === 'results', room.view(0).phase);
  const times = room.view(0).players.map((p) => p.times[0]);
  check('DNFs', times[1] === null && times[2] === null, JSON.stringify(times));
  const resultsAt = go + 90_000 + FINISH_WINDOW_MS;
  check('results shown 10 s', !send(0, { t: 'next', leg: 0 }, resultsAt + RESULTS_MS - 1).changed && !send(1, { t: 'next', leg: 0 }, resultsAt + RESULTS_MS).changed, 'not early, not a guest');
  send(0, { t: 'next', leg: 0 }, resultsAt + RESULTS_MS);
  const n = room.view(0);
  check('next stage', n.phase === 'loading' && n.leg === 1 && n.players.every((p) => !p.ready), `${n.phase} leg ${n.leg}`);
  // Stage 2: one player leaves for good; the rest are not kept waiting for them.
  send(2, { t: 'leave' }, resultsAt + RESULTS_MS + 1);
  check('stale message ignored', !send(0, { t: 'ready', leg: 0 }, resultsAt + 20_000).changed, 'ready for stage 1 during stage 2');
  check('repeat ignored', !send(0, { t: 'next', leg: 0 }, resultsAt + 20_000).changed, 'next for a stage already left');
  send(0, { t: 'ready', leg: 1 }, resultsAt + 20_000);
  send(1, { t: 'ready', leg: 1 }, resultsAt + 20_000);
  const go2 = resultsAt + 20_000 + COUNTDOWN_MS;
  check('a leaver is not waited for', room.view(0).phase === 'racing', room.view(0).phase);
  send(1, { t: 'finish', leg: 1, time: 100 }, go2 + 100_000);
  send(0, { t: 'finish', leg: 1, time: 101 }, go2 + 101_000);
  const f = room.view(0);
  check('final after the last stage', f.phase === 'final' && f.players[2]!.times[1] === null, `${f.phase}, ${JSON.stringify(f.players.map((p) => p.times))}`);
  const table = standings(f.players, 2);
  check(
    'standings',
    table.map((s) => s.name).join() === 'Förare 0,Förare 1,Förare 2' && table[1]!.total === 90 + DNF_PENALTY + 100 && table[2]!.dnfs === 2,
    table.map((s) => `${s.name} ${s.total} (${s.dnfs} DNF)`).join(', '),
  );
  // Back to the lobby for another round: the leaver is gone, the times are cleared, the weather is new.
  check('no lobby before the final', !setup(1).send(1, { t: 'lobby' }, 0).changed, 'ignored');
  send(1, { t: 'lobby' }, 0);
  const l = room.view(0);
  check('back to the lobby', l.phase === 'lobby' && l.leg === 0 && l.players.length === 2 && l.players.every((p) => !p.times.length) && l.seed !== f.seed, `${l.phase}, ${l.players.length} players, seed ${f.seed} → ${l.seed}`);
  check('a new player can join again', typeof room.join(newSecret(), 'Ny', false, 0) === 'number', 'joined');
  send(0, { t: 'start' }, 0);
  check('another round', room.view(0).phase === 'loading', room.view(0).phase);
}

// 4. Load timeout: a player who never comes back does not block the start forever.
{
  const { room, send } = setup(1);
  send(0, { t: 'start' }, 0);
  send(0, { t: 'ready', leg: 0 }, 1000);
  check('waits before the timeout', room.alarmAt(1000) === LOAD_TIMEOUT_MS && !room.tick(LOAD_TIMEOUT_MS - 1), 'still loading');
  check('starts at the timeout', room.tick(LOAD_TIMEOUT_MS) && room.view(LOAD_TIMEOUT_MS).phase === 'racing', room.view(LOAD_TIMEOUT_MS).phase);
  check('late ready still drives', send(1, { t: 'ready', leg: 0 }, LOAD_TIMEOUT_MS + 5000).changed && room.view(LOAD_TIMEOUT_MS + 5000).startInMs === 0, 'started already');
  const { room: r2, send: s2 } = setup(1);
  s2(0, { t: 'start' }, 0);
  check('no alarm loop when nobody is ready', r2.alarmAt(LOAD_TIMEOUT_MS) === null && !r2.tick(LOAD_TIMEOUT_MS), 'waits for the first ready');
  s2(1, { t: 'ready', leg: 0 }, LOAD_TIMEOUT_MS + 1);
  check('first ready after the timeout starts', r2.view(0).phase === 'racing', r2.view(0).phase);
  check('unknown token ignored', !setup(0).room.receive(newSecret(), { t: 'start' }, 0).changed, 'ignored');
}

// 4b. Everyone still here gave up, and the rest closed the tab: they get the finish window to come back, then a DNF.
{
  const { room, tokens, send } = setup(1);
  send(0, { t: 'start' }, 0);
  send(0, { t: 'ready', leg: 0 }, 0);
  send(1, { t: 'ready', leg: 0 }, 0);
  const at = COUNTDOWN_MS + 10_000;
  room.disconnect(tokens[1]!, at);
  check('a dropped connection closes nothing for the others', room.alarmAt(at) === null, 'one still driving');
  send(0, { t: 'retire', leg: 0 }, at + 5000);
  check('only the dropped are left', room.alarmAt(at + 5000) === at + 5000 + FINISH_WINDOW_MS, 'the window opens');
  room.join(tokens[1]!, 'Förare 1', false, at + 10_000);
  check('back in time', room.alarmAt(at + 10_000) === null && room.view(0).phase === 'racing', 'drives on without a limit');
  room.disconnect(tokens[1]!, at + 20_000);
  check('gone for good', room.tick(at + 20_000 + FINISH_WINDOW_MS) && room.view(0).phase === 'results', room.view(0).phase);
  // Everyone's connection drops at once, as when the server is updated: nobody is waiting, so nobody is hurried.
  const { room: r2, tokens: t2, send: s2 } = setup(1);
  s2(0, { t: 'start' }, 0);
  s2(0, { t: 'ready', leg: 0 }, 0);
  s2(1, { t: 'ready', leg: 0 }, 0);
  t2.forEach((t) => r2.disconnect(t, at));
  check('all dropped at once', r2.alarmAt(at) === null, 'no window');
  // The finish window stays as the first finish set it, whoever drops and returns.
  r2.join(t2[0]!, 'Förare 0', false, at);
  s2(0, { t: 'finish', leg: 0, time: 90 }, at + 90_000);
  r2.join(t2[1]!, 'Förare 1', false, at + 95_000);
  check('a return keeps the finish window', r2.alarmAt(at + 95_000) === at + 90_000 + FINISH_WINDOW_MS, 'as the first finish set it');
}

// 5. A single stage goes straight to the final standings.
{
  const { room, send } = setup(0);
  send(0, { t: 'config', config: { championship: null, stages: ['Etapp A'], car: 'Ljung 1600' } }, 0);
  send(0, { t: 'start' }, 0);
  send(0, { t: 'ready', leg: 0 }, 0);
  send(0, { t: 'finish', leg: 0, time: 60 }, COUNTDOWN_MS + 60_000);
  check('single stage', room.view(0).phase === 'final', room.view(0).phase);
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll party tests passed');
