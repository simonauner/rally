/**
 * Party: how the game and a room on the sync server (sync/) talk over a WebSocket. Shared by both,
 * so plain TypeScript without DOM only. The room's rules are in room.ts.
 *
 * A player is known to the server by a token (same shape as an account secret) that the browser keeps
 * for the session, so a reload between stages lands in the same place in the room. Other players
 * only ever see the player's id, never the token.
 */

import { isDriverName, isRunTime, isSecret } from '../account/protocol';

export const MAX_PLAYERS = 8;
/** How long the field has to finish after the first car is in. */
export const FINISH_WINDOW_MS = 60_000;
/** How long everyone sees the stage results before the host can go on. */
export const RESULTS_MS = 10_000;
/** From everyone ready on the start line to the start. */
export const COUNTDOWN_MS = 3_000;
/** How long the start waits for players who are not yet ready (still reloading, or gone). */
export const LOAD_TIMEOUT_MS = 90_000;
/** A DNF counts as the slowest finished time on the stage plus this. */
export const DNF_PENALTY = 60;
/** How often a car sends its position. */
export const POSE_HZ = 10;

/** No 0/O or 1/I, so a code read aloud is not mistyped. */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

export const newRoomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
export const isRoomCode = (v: unknown): v is string => typeof v === 'string' && v.length === ROOM_CODE_LENGTH && [...v].every((c) => CODE_CHARS.includes(c));

export interface RoomConfig {
  /** The championship's id, or null for a single stage. */
  championship: string | null;
  /** The names of the stages to drive, in order. */
  stages: string[];
  car: string;
}

export type RoomPhase = 'lobby' | 'loading' | 'racing' | 'results' | 'final';

export interface PlayerView {
  id: number;
  name: string;
  host: boolean;
  connected: boolean;
  /** On the start line of the current stage. */
  ready: boolean;
  /** Time per stage driven so far; null is a DNF. */
  times: (number | null)[];
}

/** The whole room as every player sees it; sent after every change. Times are relative to when it was sent. */
export interface RoomView {
  code: string;
  phase: RoomPhase;
  config: RoomConfig | null;
  /** Index into config.stages of the current stage. */
  leg: number;
  /** For the weather; the same for everyone. */
  seed: number;
  players: PlayerView[];
  /** Racing: ms to the start (0 once started). */
  startInMs: number | null;
  /** Racing: ms left to finish, once the first car is in. */
  finishInMs: number | null;
  /** Results: ms until the host can go on. */
  nextInMs: number | null;
}

/** x, y, z, qx, qy, qz, qw. */
export type Pose = [number, number, number, number, number, number, number];

export type ClientMessage =
  | { t: 'hello'; token: string; name: string; create: boolean }
  | { t: 'config'; config: RoomConfig }
  | { t: 'start' }
  /**
   * ready, finish, retire and next name the stage they are for, so the client can send them again after a
   * reconnect (a message sent as the socket died is lost) and the room ignores repeats and stale ones.
   */
  | { t: 'ready'; leg: number }
  /** s is the distance along the stage, for the leader line. */
  | { t: 'pose'; s: number; p: Pose }
  | { t: 'finish'; leg: number; time: number }
  | { t: 'retire'; leg: number }
  | { t: 'next'; leg: number }
  /** After the final standings: back to the lobby for another round. */
  | { t: 'lobby' }
  | { t: 'leave' };

export type JoinError = 'not-found' | 'taken' | 'full' | 'started';

export type ServerMessage =
  | { t: 'room'; room: RoomView; you: number }
  | { t: 'pose'; id: number; s: number; p: Pose }
  | { t: 'error'; error: JoinError | 'bad-message' };

/** A championship id, stage or car name. The other players' lobbies put these in HTML, so no markup characters. */
const isName = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && /^[\p{L}\p{N} .–-]+$/u.test(v);
const isLeg = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 20;
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function isRoomConfig(v: unknown): v is RoomConfig {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Record<string, unknown>;
  return (
    (c.championship === null || isName(c.championship, 40)) &&
    Array.isArray(c.stages) &&
    c.stages.length >= 1 &&
    c.stages.length <= 20 &&
    c.stages.every((s) => isName(s, 80)) &&
    isName(c.car, 40)
  );
}

/** The message if it is a well-formed one from a client, otherwise null. */
export function parseClientMessage(text: string): ClientMessage | null {
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'hello':
      return isSecret(o.token) && isDriverName(o.name) && typeof o.create === 'boolean' ? { t: 'hello', token: o.token, name: o.name, create: o.create } : null;
    case 'config':
      return isRoomConfig(o.config) ? { t: 'config', config: { championship: o.config.championship, stages: [...o.config.stages], car: o.config.car } } : null;
    case 'pose':
      return isFiniteNumber(o.s) && Array.isArray(o.p) && o.p.length === 7 && o.p.every(isFiniteNumber) ? { t: 'pose', s: o.s, p: [...o.p] as Pose } : null;
    case 'finish':
      return isRunTime(o.time) && isLeg(o.leg) ? { t: 'finish', leg: o.leg, time: o.time } : null;
    case 'ready':
    case 'retire':
    case 'next':
      return isLeg(o.leg) ? { t: o.t, leg: o.leg } : null;
    case 'start':
    case 'lobby':
    case 'leave':
      return { t: o.t };
    default:
      return null;
  }
}
