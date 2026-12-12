/**
 * The rules of a party room, without I/O, so they run in the sync server's Durable Object and in the
 * tests alike. The caller passes the time in, sends the view to everyone when a method says the room
 * changed, and calls tick() at alarmAt().
 *
 * lobby → loading → racing → results → loading … → final → lobby. A dropped connection keeps the player's place
 * (and times), so a reload reconnects; leaving the lobby, or being disconnected when it starts, removes them.
 */

import {
  COUNTDOWN_MS,
  DNF_PENALTY,
  FINISH_WINDOW_MS,
  LOAD_TIMEOUT_MS,
  MAX_PLAYERS,
  RESULTS_MS,
  type ClientMessage,
  type JoinError,
  type RoomConfig,
  type RoomPhase,
  type RoomView,
  type ServerMessage,
} from './protocol';

interface Player {
  id: number;
  token: string;
  name: string;
  connected: boolean;
  /** Left on purpose: not waited for, and DNF on the stages still to come. */
  left: boolean;
  ready: boolean;
  times: (number | null)[];
}

/** Plain JSON, so the Durable Object can store it as it is. */
export interface RoomState {
  code: string;
  seed: number;
  phase: RoomPhase;
  config: RoomConfig | null;
  leg: number;
  nextId: number;
  players: Player[];
  loadingAt: number;
  startAt: number | null;
  finishBy: number | null;
  resultsAt: number | null;
}

export const newRoomState = (code: string, seed: number): RoomState => ({
  code,
  seed,
  phase: 'lobby',
  config: null,
  leg: 0,
  nextId: 1,
  players: [],
  loadingAt: 0,
  startAt: null,
  finishBy: null,
  resultsAt: null,
});

export class Room {
  constructor(readonly state: RoomState) {}

  private byToken = (token: string) => this.state.players.find((p) => p.token === token);

  /** The first player still here; the creator while they are. */
  private host() {
    const ps = this.state.players;
    return ps.find((p) => p.connected && !p.left) ?? ps[0];
  }

  /** The player's id, or why they may not join. */
  join(token: string, name: string, create: boolean, now: number): number | JoinError {
    const s = this.state;
    const known = this.byToken(token);
    if (known) {
      Object.assign(known, { connected: true, left: false, name });
      this.maybeEnd(now);
      return known.id;
    }
    if (create && s.players.length) return 'taken';
    if (!create && !s.players.length) return 'not-found';
    if (s.phase !== 'lobby') return 'started';
    // Places kept for players who closed the tab give way to new ones.
    if (s.players.length >= MAX_PLAYERS) s.players = s.players.filter((p) => p.connected);
    if (s.players.length >= MAX_PLAYERS) return 'full';
    const id = s.nextId++;
    s.players.push({ id, token, name, connected: true, left: false, ready: false, times: [] });
    return id;
  }

  /** The socket closed. True if the room changed. */
  disconnect(token: string, now: number): boolean {
    const p = this.byToken(token);
    if (!p) return false;
    p.connected = false;
    this.maybeEnd(now);
    return true;
  }

  /** Handles a message; `changed` means send the view to everyone, `relay` goes to everyone but the sender. */
  receive(token: string, m: ClientMessage, now: number): { changed: boolean; relay?: ServerMessage } {
    const s = this.state;
    const p = this.byToken(token);
    if (!p || m.t === 'hello' || ('leg' in m && m.leg !== s.leg)) return { changed: false };
    const isHost = this.host() === p;
    const leg = s.leg;
    switch (m.t) {
      case 'config':
        if (!isHost || s.phase !== 'lobby') return { changed: false };
        s.config = m.config;
        return { changed: true };
      case 'start':
        if (!isHost || s.phase !== 'lobby' || !s.config) return { changed: false };
        s.players = s.players.filter((q) => q.connected);
        this.load(0, now);
        return { changed: true };
      case 'ready':
        if ((s.phase !== 'loading' && s.phase !== 'racing') || p.ready) return { changed: false };
        p.ready = true;
        this.maybeGo(now);
        return { changed: true };
      case 'pose':
        return s.phase === 'racing' ? { changed: false, relay: { t: 'pose', id: p.id, s: m.s, p: m.p } } : { changed: false };
      case 'finish':
        if (s.phase !== 'racing' || s.startAt === null || now < s.startAt || p.times.length > leg) return { changed: false };
        p.times[leg] = m.time;
        s.finishBy ??= now + FINISH_WINDOW_MS;
        this.maybeEnd(now);
        return { changed: true };
      case 'retire':
        if (s.phase !== 'racing' || p.times.length > leg) return { changed: false };
        p.times[leg] = null;
        this.maybeEnd(now);
        return { changed: true };
      case 'next':
        if (!isHost || s.phase !== 'results' || now < s.resultsAt! + RESULTS_MS) return { changed: false };
        this.load(leg + 1, now);
        return { changed: true };
      case 'lobby':
        // Anyone may open the lobby again after the final standings; those who left are gone from it.
        if (s.phase !== 'final') return { changed: false };
        s.players = s.players.filter((q) => !q.left);
        for (const q of s.players) Object.assign(q, { ready: false, times: [] });
        // A new seed: other weather for the next round, and how the clients tell the rounds apart (see PartyClient).
        Object.assign(s, { phase: 'lobby', leg: 0, resultsAt: null, seed: (Math.imul(s.seed, 1664525) + 1013904223) >>> 1 });
        return { changed: true };
      case 'leave':
        if (s.phase === 'lobby') {
          s.players = s.players.filter((q) => q !== p);
          return { changed: true };
        }
        Object.assign(p, { connected: false, left: true });
        if (s.phase === 'racing' && p.times.length <= leg) p.times[leg] = null;
        if (s.phase === 'loading') this.maybeGo(now);
        else this.maybeEnd(now);
        return { changed: true };
    }
  }

  /** When tick() next has something to do, if ever. */
  alarmAt(now: number): number | null {
    const s = this.state;
    // Past the load timeout with nobody ready, the first ready starts the countdown; no alarm needed.
    if (s.phase === 'loading') return s.loadingAt + LOAD_TIMEOUT_MS > now ? s.loadingAt + LOAD_TIMEOUT_MS : null;
    if (s.phase === 'racing') return s.finishBy;
    return null;
  }

  /** Runs the timeouts that are due. True if the room changed. */
  tick(now: number): boolean {
    const s = this.state;
    if (s.phase === 'loading') return this.maybeGo(now);
    if (s.phase === 'racing' && s.finishBy !== null && now >= s.finishBy) {
      this.endLeg(now);
      return true;
    }
    return false;
  }

  view(now: number): RoomView {
    const s = this.state;
    const host = this.host();
    const left = (t: number | null) => (t === null ? null : Math.max(0, t - now));
    return {
      code: s.code,
      phase: s.phase,
      config: s.config,
      leg: s.leg,
      seed: s.seed,
      players: s.players.map((p) => ({ id: p.id, name: p.name, host: p === host, connected: p.connected, ready: p.ready, times: [...p.times] })),
      startInMs: s.phase === 'racing' ? left(s.startAt) : null,
      finishInMs: s.phase === 'racing' ? left(s.finishBy) : null,
      nextInMs: s.phase === 'results' ? left(s.resultsAt! + RESULTS_MS) : null,
    };
  }

  private load(leg: number, now: number) {
    const s = this.state;
    Object.assign(s, { phase: 'loading', leg, loadingAt: now, startAt: null, finishBy: null, resultsAt: null });
    for (const p of s.players) p.ready = false;
  }

  /** Starts the countdown once everyone still here is on the start line, or at the timeout once anyone is. */
  private maybeGo(now: number): boolean {
    const s = this.state;
    if (s.phase !== 'loading') return false;
    const timedOut = now >= s.loadingAt + LOAD_TIMEOUT_MS;
    const waiting = s.players.filter((p) => !p.left);
    if (!(waiting.length && waiting.every((p) => p.ready)) && !(timedOut && waiting.some((p) => p.ready))) return false;
    Object.assign(s, { phase: 'racing', startAt: now + COUNTDOWN_MS });
    return true;
  }

  /**
   * Ends the stage once everyone is done. If nobody has finished and the only ones still driving have dropped their
   * connection, they get the finish window to come back, so those who gave up aren't left waiting for ever.
   */
  private maybeEnd(now: number) {
    const s = this.state;
    if (s.phase !== 'racing') return;
    const done = (p: Player) => p.left || p.times.length > s.leg;
    if (s.players.every(done)) return this.endLeg(now);
    if (s.players.some((p) => typeof p.times[s.leg] === 'number')) return; // the first finish opened the window
    const here = s.players.filter((p) => p.connected);
    s.finishBy = here.length && here.every(done) ? (s.finishBy ?? now + FINISH_WINDOW_MS) : null;
  }

  /** Whoever has no time is a DNF. */
  private endLeg(now: number) {
    const s = this.state;
    for (const p of s.players) if (p.times.length <= s.leg) p.times[s.leg] = null;
    const last = s.leg + 1 >= (s.config?.stages.length ?? 1);
    Object.assign(s, { phase: last ? 'final' : 'results', resultsAt: now, finishBy: null });
  }
}

export interface Standing {
  id: number;
  name: string;
  total: number;
  dnfs: number;
}

/** Total time over the first `legs` stages, best first. A DNF counts as the stage's slowest finished time plus DNF_PENALTY. */
export function standings(players: { id: number; name: string; times: (number | null)[] }[], legs: number): Standing[] {
  const penalty = Array.from({ length: legs }, (_, i) => Math.max(0, ...players.map((p) => p.times[i] ?? 0)) + DNF_PENALTY);
  return players
    .map((p) => {
      let total = 0;
      let dnfs = 0;
      for (let i = 0; i < legs; i++) {
        const t = p.times[i];
        if (t === null || t === undefined) dnfs++;
        total += t ?? penalty[i]!;
      }
      return { id: p.id, name: p.name, total, dnfs };
    })
    .sort((a, b) => a.total - b.total);
}
