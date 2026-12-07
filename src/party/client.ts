/**
 * The game's end of a party room (src/party/room.ts on the sync server): one WebSocket that reconnects
 * by itself. The player's token is kept in sessionStorage per room, so a reload between stages
 * (the game reloads the page) comes back to the same place in the room.
 */

import { newSecret } from '../account/protocol';
import { SYNC_URL } from '../account/sync';
import type { ClientMessage, JoinError, Pose, RoomView, ServerMessage } from './protocol';

const tokenKey = (code: string) => `rally.party.${code}`;
const MAX_RETRY_MS = 5_000;

function tokenFor(code: string) {
  try {
    const known = sessionStorage.getItem(tokenKey(code));
    if (known) return known;
    const token = newSecret();
    sessionStorage.setItem(tokenKey(code), token);
    return token;
  } catch {
    // Private mode: a reload loses the place in the room.
    return newSecret();
  }
}

export class PartyClient {
  /** The latest view of the room; null until joined. */
  room: RoomView | null = null;
  /** This player's id in the room. */
  you = 0;
  connected = false;
  onRoom: (room: RoomView) => void = () => {};
  onPose: (id: number, s: number, p: Pose) => void = () => {};
  /** The room refused this player, or another tab took over; the client has stopped. */
  onError: (error: JoinError | 'replaced') => void = () => {};
  /** The connection dropped (false) or came back (true); it keeps retrying meanwhile. */
  onConnection: (connected: boolean) => void = () => {};

  private readonly token: string;
  private ws!: WebSocket;
  /**
   * Everything but poses sent so far, sent again on every reconnect: a message sent just as the socket died is
   * lost without notice. The room ignores repeats and stale ones (see ClientMessage).
   */
  private sent: ClientMessage[] = [];
  private retries = 0;
  private stopped = false;

  constructor(
    readonly code: string,
    private readonly name: string,
    private create: boolean,
  ) {
    this.token = tokenFor(code);
    this.open();
  }

  send(m: ClientMessage) {
    if (m.t !== 'pose') this.sent.push(m);
    if (this.connected && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Leaves the room for good. */
  leave() {
    this.send({ t: 'leave' });
    this.stop();
    try {
      sessionStorage.removeItem(tokenKey(this.code));
    } catch {
      // Nothing stored.
    }
  }

  /** Closes the connection and stops retrying. The place in the room is kept, so this browser can come back. */
  stop() {
    this.stopped = true;
    this.ws.close();
  }

  private open() {
    const ws = new WebSocket(`${SYNC_URL.replace(/^http/, 'ws')}/v1/party/${this.code}`);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: this.token, name: this.name, create: this.create } satisfies ClientMessage));
    ws.onmessage = (e) => this.receive(JSON.parse(e.data as string) as ServerMessage);
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      if (this.connected) {
        this.connected = false;
        this.onConnection(false);
      }
      // Replaced: the same player connected from elsewhere (a duplicated tab); fighting over it helps nobody.
      if (e.code === 4001 && !this.stopped) {
        this.stopped = true;
        this.onError('replaced');
      }
      if (this.stopped) return;
      setTimeout(() => {
        // stop() may have come while waiting.
        if (!this.stopped) this.open();
      }, Math.min(MAX_RETRY_MS, 500 * 2 ** this.retries++));
    };
  }

  private receive(m: ServerMessage) {
    if (m.t === 'room') {
      // A new seed is a new round (the room went back to its lobby): nothing sent for the old one applies to it.
      if (this.room && m.room.seed !== this.room.seed) this.sent = [];
      const first = !this.connected;
      Object.assign(this, { room: m.room, you: m.you, connected: true, retries: 0, create: false });
      if (first) {
        for (const q of this.sent) this.ws.send(JSON.stringify(q));
        this.onConnection(true);
      }
      this.onRoom(m.room);
    } else if (m.t === 'pose') this.onPose(m.id, m.s, m.p);
    else if (m.error === 'bad-message') console.warn('Party: the server did not understand a message');
    else {
      this.stopped = true;
      this.onError(m.error);
    }
  }
}
