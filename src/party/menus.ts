/**
 * The Party menus: create or join a room, then the lobby, where the host picks a championship or a single
 * stage and the car everyone drives, and starts. The address bar holds ?party=<code> while in a room, so a
 * reload (the game reloads between stages) and the shared link both lead back here.
 */

import { CHAMPIONSHIPS, championshipById, championshipKm, championshipUnlocked, legWeather, newProgress, type ChampionshipDef } from '../career/championship';
import { loadCareer } from '../career/store';
import { CHAMPIONSHIP_IMAGES } from '../images';
import { showMenu } from '../menu';
import { CARS, type CarModel } from '../physics/params';
import { rng } from '../physics/rng';
import { FULL_STAGES, STAGES, type StageDef } from '../physics/stage';
import { rollWeather, type Weather } from '../physics/weather';
import { pickStage } from '../stageMenu';
import { askName } from '../weeklyMenu';
import { PartyClient } from './client';
import { isRoomCode, newRoomCode, type JoinError, type RoomConfig, type RoomView } from './protocol';

export interface PartyLaunch {
  client: PartyClient;
  model: CarModel;
  stage: StageDef;
  weather: Weather;
  /** The championship being driven, or null for a single stage. */
  championship: ChampionshipDef | null;
  leg: number;
}

const ERRORS: Record<JoinError | 'replaced', string> = {
  'not-found': 'Det finns inget rum med den koden.',
  taken: 'Koden är redan tagen.',
  full: 'Rummet är fullt.',
  started: 'De har redan börjat köra.',
  replaced: 'Rummet öppnades i en annan flik.',
};

const carName = (m: CarModel) => m.make().name;
const stageByName = (name: string) => [...STAGES, ...FULL_STAGES].find((s) => s.name === name);
export const partyLink = (code: string) => `${location.origin}${location.pathname}?party=${code}`;
const setAddress = (code: string | null) => {
  // ?webgl stays, as on every other page change.
  const q = new URLSearchParams(code ? { party: code } : {});
  if (new URLSearchParams(location.search).has('webgl')) q.set('webgl', '');
  history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}`.replace(/=(&|$)/g, '$1') : ''}`);
};

/** Waits for the first view of the room, or why there is none. */
function joined(client: PartyClient): Promise<JoinError | 'replaced' | null> {
  return new Promise((resolve) => {
    client.onRoom = () => resolve(null);
    client.onError = resolve;
  });
}

function configFor(def: ChampionshipDef | null, stage: StageDef | null, car: string): RoomConfig {
  return def ? { championship: def.id, stages: [...def.legs], car } : { championship: null, stages: [stage!.name], car };
}

function lobbyHtml(room: RoomView, you: number) {
  const c = room.config;
  const def = c?.championship ? championshipById(c.championship) : null;
  const what = !c ? 'Värden väljer…' : def ? `${def.name} (${c.stages.length} etapper)` : c.stages[0];
  const players = room.players
    .map((p) => `<tr><th>${p.name}${p.id === you ? ' (du)' : ''}</th><td>${[p.host && 'värd', !p.connected && 'frånkopplad'].filter(Boolean).join(', ')}</td></tr>`)
    .join('');
  return `Dela koden eller länken med dem som ska köra.<div class="recovery">${room.code}</div>
    <table class="specs"><tr><th>${def ? 'Mästerskap' : 'Etapp'}</th><td>${what}</td></tr><tr><th>Bil</th><td>${c?.car ?? '–'}</td></tr></table>
    <table class="specs">${players}</table>`;
}

/** What to drive now that the room has left the lobby. */
function launchOf(client: PartyClient): PartyLaunch | null {
  const room = client.room!;
  const c = room.config!;
  const stage = stageByName(c.stages[room.leg]!);
  const model = CARS.find((m) => carName(m) === c.car);
  // Another version of the game than the host's; nothing sensible to drive.
  if (!stage || !model) return null;
  const championship = c.championship ? championshipById(c.championship) : null;
  // Weather from the room's seed, so everyone gets the same.
  const weather = championship ? legWeather({ ...newProgress(championship, c.car, room.seed), leg: room.leg }) : rollWeather(stage, rng(room.seed)());
  return { client, model, stage, weather, championship, leg: room.leg };
}

async function pickChampionship(): Promise<ChampionshipDef | null> {
  const career = loadCareer().career;
  const id = await showMenu<string>({
    title: 'Mästerskap',
    side: true,
    items: [
      ...CHAMPIONSHIPS.map((c) => ({
        label: c.name,
        note: `<span>Klass ${c.tier}</span><span>${c.legs.length} etapper, ${championshipKm(c).toFixed(1).replace('.', ',')} km</span>`,
        image: CHAMPIONSHIP_IMAGES[c.id],
        value: c.id,
        // The host's career decides what can be picked, as in free driving.
        locked: !championshipUnlocked(career, c),
      })),
      { label: '← Tillbaka', value: '' },
    ],
    cancel: '',
  });
  return championshipById(id);
}

/** The lobby until the room starts (the launch) or the player leaves (null). */
async function lobby(client: PartyClient, pick: (models: CarModel[]) => Promise<CarModel | null>): Promise<PartyLaunch | null | string> {
  setAddress(client.code);
  for (;;) {
    const room = client.room!;
    if (room.phase !== 'lobby') return launchOf(client) ?? 'Värden kör en annan version av spelet. Ladda om sidan.';
    const host = room.players.find((p) => p.id === client.you)?.host ?? false;
    if (host && !room.config) client.send({ t: 'config', config: configFor(CHAMPIONSHIPS[0]!, null, carName(CARS[0]!)) });
    // The menu is redrawn in place as players come and go, and closes by itself when the host starts.
    const left = new Promise<'redraw' | 'error'>((resolve) => {
      client.onRoom = (r) => {
        // Only while the lobby itself is shown, not the car or stage picker on top of it.
        const body = document.getElementById('party-lobby');
        if (body) body.innerHTML = lobbyHtml(r, client.you);
        // Started, a new setup, a new player (the count by Starta) or this player became the host: redraw (or leave) with the right rows.
        if (r.phase !== 'lobby' || JSON.stringify(r.config) !== JSON.stringify(room.config) || r.players.length !== room.players.length || r.players.find((p) => p.id === client.you)?.host !== host) resolve('redraw');
      };
      client.onError = () => resolve('error');
    });
    const c = room.config;
    const def = c?.championship ? championshipById(c.championship) : null;
    const choice = await showMenu<'mode' | 'what' | 'car' | 'copy' | 'start' | 'leave' | 'redraw' | 'error'>({
      title: 'Party',
      side: true,
      body: `<div id="party-lobby">${lobbyHtml(room, client.you)}</div>`,
      items: [
        ...(host && c
          ? [
              { label: 'Läge', detail: def ? 'Mästerskap' : 'Enskild etapp', value: 'mode' as const },
              { label: def ? 'Välj mästerskap' : 'Välj etapp', detail: def?.name ?? c.stages[0], value: 'what' as const },
              { label: 'Välj bil', detail: c.car, value: 'car' as const },
            ]
          : []),
        { label: 'Kopiera länken', value: 'copy' },
        ...(host ? [{ label: 'Starta', detail: `${room.players.length} förare`, value: 'start' as const, denied: () => !c }] : []),
        { label: 'Lämna rummet', value: 'leave' },
      ],
      cancel: 'leave',
      until: left,
    });
    if (choice === 'error') return 'Anslutningen till rummet bröts.';
    if (choice === 'leave') {
      client.leave();
      setAddress(null);
      return null;
    }
    if (choice === 'copy') await navigator.clipboard?.writeText(partyLink(client.code)).catch(() => {});
    if (choice === 'start') client.send({ t: 'start' });
    if (!c) continue;
    if (choice === 'mode') client.send({ t: 'config', config: def ? configFor(null, stageByName(c.stages[0]!) ?? STAGES[0]!, c.car) : configFor(CHAMPIONSHIPS[0]!, null, c.car) });
    if (choice === 'what' && def) {
      const picked = await pickChampionship();
      if (picked) client.send({ t: 'config', config: configFor(picked, null, c.car) });
    }
    if (choice === 'what' && !def) {
      const picked = await pickStage('Välj etapp');
      if (picked) client.send({ t: 'config', config: configFor(null, picked, c.car) });
    }
    if (choice === 'car') {
      const picked = await pick(CARS);
      if (picked) client.send({ t: 'config', config: { ...c, car: carName(picked) } });
    }
  }
}

/**
 * Party from the main menu, or straight into a room with `code` (from ?party=). Returns what to drive once
 * the room starts, or null for Tillbaka.
 */
export async function partyMenu(pick: (models: CarModel[]) => Promise<CarModel | null>, code: string | null): Promise<PartyLaunch | null> {
  const name = loadCareer().career.driver ?? (await askName());
  if (!name) return null;
  let problem = '';
  for (;;) {
    let wanted = code && isRoomCode(code.toUpperCase()) ? code.toUpperCase() : null;
    code = null;
    let create = false;
    if (!wanted) {
      let typed = '';
      const c = await showMenu<'create' | 'join' | 'back'>({
        title: 'Party',
        side: true,
        body: `Kör samma etapp eller mästerskap samtidigt som dina kompisar, och se dem som spökbilar.${problem ? `<div class="behind">${problem}</div>` : ''}`,
        input: { placeholder: 'Kod att gå med i', onDone: (v) => (typed = v.trim().toUpperCase()) },
        items: [
          { label: 'Gå med', note: 'skriv koden ovan', value: 'join' },
          { label: 'Skapa rum', value: 'create' },
          { label: '← Tillbaka', value: 'back' },
        ],
        cancel: 'back',
      });
      if (c === 'back') return null;
      create = c === 'create';
      wanted = create ? newRoomCode() : typed;
      if (!isRoomCode(wanted)) {
        problem = 'Koden är fem bokstäver och siffror.';
        continue;
      }
    }
    const client = new PartyClient(wanted, name, create);
    const error = await joined(client);
    if (error === 'taken') continue;
    if (error) {
      problem = ERRORS[error];
      setAddress(null);
      continue;
    }
    const result = await lobby(client, pick);
    if (result === null) {
      problem = '';
      continue;
    }
    if (typeof result === 'string') {
      problem = result;
      setAddress(null);
      continue;
    }
    return result;
  }
}
