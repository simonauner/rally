/**
 * The Party menus: create or join a room, then the lobby, where the host picks a championship or a single
 * stage and the car everyone drives, and starts. The address bar holds ?party=<code> while in a room, so a
 * reload (the game reloads between stages) and the shared link both lead back here.
 */

import type { PickOptions } from '../carSelect';
import { CHAMPIONSHIPS, championshipById, championshipKm, championshipUnlocked, legWeather, newProgress, type ChampionshipDef } from '../career/championship';
import { loadCareer } from '../career/store';
import { decimal, t, tn } from '../i18n';
import { CHAMPIONSHIP_IMAGES } from '../images';
import { showMenu } from '../menu';
import { CARS, type CarModel } from '../physics/params';
import { rng } from '../physics/rng';
import { FULL_STAGES, STAGES, type StageDef } from '../physics/stage';
import { rollWeather, type Weather } from '../physics/weather';
import { pickStage } from '../stageMenu';
import { askName } from '../weeklyMenu';
import { PartyClient } from './client';
import { isRoomCode, MAX_PLAYERS, newRoomCode, type JoinError, type RoomConfig, type RoomView } from './protocol';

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
  'not-found': t('Det finns inget rum med den koden.', 'There is no room with that code.'),
  taken: t('Koden är redan tagen.', 'The code is already taken.'),
  full: t('Rummet är fullt.', 'The room is full.'),
  started: t('De har redan börjat köra.', 'They have already started driving.'),
  replaced: t('Rummet öppnades i en annan flik.', 'The room was opened in another tab.'),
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
  const what = !c ? t('Värden väljer…', 'The host is choosing…') : tn(def?.name ?? c.stages[0]!);
  const players = room.players
    .map(
      (p, i) =>
        `<tr class="${[p.id === you && 'you', !p.connected && 'gone'].filter(Boolean).join(' ')}"><th><span class="place">${i + 1}</span>${p.name}${p.id === you ? ` <span class="badge">${t('du', 'you')}</span>` : ''}${p.host ? ` <span class="badge">${t('värd', 'host')}</span>` : ''}${p.connected ? '' : ` <small>${t('frånkopplad', 'disconnected')}</small>`}</th></tr>`,
    )
    .join('');
  return `<div class="facts"><div class="room-code"><small>${t('Rumskod', 'Room code')}</small><b>${room.code}</b></div><div><small>${def ? t('Mästerskap', 'Championship') : t('Etapp', 'Stage')}</small><b>${what}</b>${def ? `<span>${c!.stages.length} ${t('etapper', 'stages')}</span>` : ''}</div><div><small>${t('Bil', 'Car')}</small><b>${c?.car ?? '–'}</b></div></div>
    <div class="note-line">${t('Dela koden eller länken med dem som ska köra.', 'Share the code or the link with those who are going to drive.')}</div>
    <div class="section"><h2>${t('Förare', 'Drivers')}<span class="chip">${room.players.length}/${MAX_PLAYERS}</span></h2><table class="specs standings">${players}</table></div>`;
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
    title: t('Mästerskap', 'Championship'),
    side: true,
    items: [
      ...CHAMPIONSHIPS.map((c) => ({
        label: tn(c.name),
        note: `<span>${t('Klass', 'Class')} ${c.tier}</span><span>${c.legs.length} ${t('etapper', 'stages')}, ${decimal(championshipKm(c))} km</span>`,
        image: CHAMPIONSHIP_IMAGES[c.id],
        value: c.id,
        // The host's career decides what can be picked, as in free driving.
        locked: !championshipUnlocked(career, c),
      })),
      { label: t('← Tillbaka', '← Back'), value: '' },
    ],
    cancel: '',
  });
  return championshipById(id);
}

/** The lobby until the room starts (the launch) or the player leaves (null). */
async function lobby(client: PartyClient, pick: (models: CarModel[], opts?: PickOptions) => Promise<CarModel | null>): Promise<PartyLaunch | null | string> {
  setAddress(client.code);
  for (;;) {
    const room = client.room!;
    // Back from the final standings: the room opens its lobby again, for another round with those still here.
    if (room.phase === 'final') {
      client.send({ t: 'lobby' });
      await new Promise((resolve) => (client.onRoom = resolve));
      continue;
    }
    if (room.phase !== 'lobby') return launchOf(client) ?? t('Värden kör en annan version av spelet. Ladda om sidan.', 'The host is running another version of the game. Reload the page.');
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
              { label: t('Läge', 'Mode'), detail: def ? t('Mästerskap', 'Championship') : t('Enskild etapp', 'Single stage'), value: 'mode' as const },
              { label: def ? t('Välj mästerskap', 'Choose championship') : t('Välj etapp', 'Choose stage'), detail: tn(def?.name ?? c.stages[0]!), value: 'what' as const },
              { label: t('Välj bil', 'Choose car'), detail: c.car, value: 'car' as const },
            ]
          : []),
        { label: t('Kopiera länken', 'Copy the link'), value: 'copy' },
        ...(host ? [{ label: t('Starta', 'Start'), detail: `${room.players.length} ${t('förare', room.players.length === 1 ? 'driver' : 'drivers')}`, value: 'start' as const, denied: () => !c }] : []),
        { label: t('Lämna rummet', 'Leave the room'), value: 'leave' },
      ],
      cancel: 'leave',
      until: left,
    });
    if (choice === 'error') return t('Anslutningen till rummet bröts.', 'The connection to the room was lost.');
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
      const picked = await pickStage(t('Välj etapp', 'Choose stage'));
      if (picked) client.send({ t: 'config', config: configFor(null, picked, c.car) });
    }
    if (choice === 'car') {
      const picked = await pick(CARS, { pickLabel: t('Spara', 'Save') });
      if (picked) client.send({ t: 'config', config: { ...c, car: carName(picked) } });
    }
  }
}

/**
 * Party from the main menu, or straight into a room with `code` (from ?party=). Returns what to drive once
 * the room starts, or null for Tillbaka.
 */
export async function partyMenu(pick: (models: CarModel[], opts?: PickOptions) => Promise<CarModel | null>, code: string | null): Promise<PartyLaunch | null> {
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
        body: `<div class="facts party-start"><div><small>${t('Förare', 'Drivers')}</small><b>${t(`upp till ${MAX_PLAYERS}`, `up to ${MAX_PLAYERS}`)}</b><span>${t('i samma rum', 'in one room')}</span></div><div><small>${t('Etapp och bil', 'Stage and car')}</small><b>${t('samma', 'the same')}</b><span>${t('värden väljer', 'the host picks')}</span></div><div><small>${t('De andra', 'The others')}</small><b>${t('spökbilar', 'ghost cars')}</b><span>${t('på vägen bredvid dig', 'on the road beside you')}</span></div></div><div class="note-line">${t('Kör samma etapp eller mästerskap samtidigt som dina kompisar.', 'Drive the same stage or championship at the same time as your friends.')}</div>${problem ? `<div class="behind">${problem}</div>` : ''}`,
        input: { placeholder: t('Kod att gå med i', 'Code to join'), onDone: (v) => (typed = v.trim().toUpperCase()) },
        items: [
          { label: t('Gå med', 'Join'), note: t('skriv koden ovan', 'type the code above'), value: 'join' },
          { label: t('Skapa rum', 'Create a room'), value: 'create' },
          { label: t('← Tillbaka', '← Back'), value: 'back' },
        ],
        cancel: 'back',
      });
      if (c === 'back') return null;
      create = c === 'create';
      wanted = create ? newRoomCode() : typed;
      if (!isRoomCode(wanted)) {
        problem = t('Koden är fem bokstäver och siffror.', 'The code is five letters and digits.');
        continue;
      }
    }
    const client = new PartyClient(wanted, name, create);
    // An unreachable server never answers and the client keeps retrying, so the wait needs a way out.
    const answer = await showMenu<JoinError | 'replaced' | 'joined' | 'cancel'>({
      title: 'Party',
      side: true,
      body: `<div class="loading"><span class="spinner"></span><span>${t('Ansluter till rummet…', 'Connecting to the room…')}</span></div>`,
      items: [{ label: t('Avbryt', 'Cancel'), value: 'cancel' }],
      cancel: 'cancel',
      until: joined(client).then((error) => error ?? 'joined'),
    });
    if (answer === 'taken') continue;
    if (answer === 'cancel') {
      client.stop();
      problem = '';
      setAddress(null);
      continue;
    }
    if (answer !== 'joined') {
      problem = ERRORS[answer];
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
