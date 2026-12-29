/**
 * A stage driven in a party room: tells the room when this car is on the start line, holds it there until
 * the room's countdown is over, sends its position and draws the other drivers as ghosts, and reports the
 * time. main.ts calls it from the game loop.
 */

import * as THREE from 'three/webgpu';
import type { Car, Input } from '../physics/car';
import type { CarParams } from '../physics/params';
import { trophy } from '../career/menus';
import { formatTime, progressLine } from '../hud';
import { decimal, t } from '../i18n';
import { START_S } from '../physics/stage';
import { buildGhostMesh } from '../render/ghostMesh';
import type { PartyClient } from './client';
import { POSE_HZ, type Pose, type RoomView } from './protocol';
import { standings } from './room';

/** Ghosts are drawn this far behind the newest position, so there is always a later one to move towards. */
const DELAY_MS = 200;
/** A ghost not heard from for this long (closed tab, lost connection) is hidden. */
const STALE_MS = 2_000;
const SAMPLES = 20;
/** On the start line: brakes on. Brake at 0.2, not more: above it the automatic gearbox puts a standing car in reverse. */
/** How long GO is shown; the count-go animation in index.html lasts as long. */
export const GO_MS = 1000;
/** The last part of the finish window is counted down as big as the start. */
const CLOSING_COUNT_MS = 5_000;
export const HOLD: Input = { throttle: 0, brake: 0.2, steer: 0, handbrake: 1 };

interface Ghost {
  mesh: THREE.Group;
  /** Positions in order of arrival, with when they arrived (performance.now()) and the distance along the stage. */
  samples: { at: number; s: number; p: Pose }[];
}

const round = (v: number, d: number) => Math.round(v * d) / d;
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

export class PartyRace {
  /** When the start is, by performance.now(); null until everyone is on the start line. */
  private goAt: number | null = null;
  /** When the finish window closes, by performance.now(). */
  private finishBy: number | null = null;
  /** When the host may go on to the next stage, by performance.now(). */
  private nextAt: number | null = null;
  private lastPoseAt = 0;
  private ghosts = new Map<number, Ghost>();
  private el = document.getElementById('party')!;
  private leaders = document.getElementById('leaders')!;
  private placeEl = document.getElementById('place')!;
  private closingEl = document.getElementById('closing')!;
  private done = false;
  /** The fastest other driver's time at each split, counted from the start; a gap until someone has passed it. */
  readonly leaderSplits: number[] = [];
  /** Called when the room changes, e.g. to redraw the results. */
  onRoom: (room: RoomView) => void = () => {};
  /** Called when the first driver is in and the finish window opens. */
  onClosing: () => void = () => {};

  constructor(
    readonly client: PartyClient,
    readonly leg: number,
    private readonly scene: THREE.Scene,
    private readonly params: CarParams,
    /** The finish line's distance along the stage, for the leader line. */
    private readonly finishS: number,
    /** The split points' distances along the stage, as in StageTimer. */
    private readonly splitAt: readonly number[],
  ) {
    client.onRoom = (r) => this.receive(r);
    client.onPose = (id, s, p) => {
      const samples = this.ghost(id).samples;
      const prev = samples.at(-1);
      const at = performance.now();
      samples.push({ at, s, p });
      if (prev && this.goAt !== null) this.passSplits(prev.at, prev.s, at, s);
    };
    if (client.room) this.receive(client.room);
  }

  get room(): RoomView {
    return this.client.room!;
  }

  /** The stage is over for everyone: all in, or the finish window closed. */
  get over() {
    return this.room.leg !== this.leg || this.room.phase === 'results' || this.room.phase === 'final';
  }

  /** The room has gone on to the next stage. */
  get moved() {
    return this.room.leg !== this.leg;
  }

  get isHost() {
    return this.room.players.some((p) => p.id === this.client.you && p.host);
  }

  /** Until the host may go on to the next stage. */
  get nextInMs() {
    return Math.max(0, (this.nextAt ?? Infinity) - performance.now());
  }

  /** This player's place in the standings after this stage. */
  get place() {
    return standings(this.room.players, this.leg + 1).findIndex((s) => s.id === this.client.you) + 1;
  }

  /** The host goes on to the next stage. */
  next() {
    this.client.send({ t: 'next', leg: this.leg });
  }

  /** The car waits on the start line until the countdown is over. */
  get holding() {
    return this.goAt === null || performance.now() < this.goAt;
  }

  /** The car is on the start line, after loading. */
  ready() {
    this.client.send({ t: 'ready', leg: this.leg });
  }

  finish(time: number) {
    this.done = true;
    this.client.send({ t: 'finish', leg: this.leg, time });
  }

  retire() {
    this.done = true;
    this.client.send({ t: 'retire', leg: this.leg });
  }

  leave() {
    this.client.leave();
  }

  /** Each frame: sends this car's position (and how far along the stage it is), moves the ghosts and shows the countdown. */
  update(car: Car, along: number, freezeGhosts: boolean) {
    const now = performance.now();
    if (!this.done && this.room.phase === 'racing' && now - this.lastPoseAt >= 1000 / POSE_HZ) {
      this.lastPoseAt = now;
      const { pos: x, quat: q } = car;
      this.client.send({
        t: 'pose',
        s: round(along, 10),
        p: [round(x.x, 1e3), round(x.y, 1e3), round(x.z, 1e3), round(q.x, 1e4), round(q.y, 1e4), round(q.z, 1e4), round(q.w, 1e4)],
      });
    }
    const at = now - DELAY_MS;
    for (const [id, g] of this.ghosts) {
      const s = g.samples;
      if (s.length > SAMPLES) s.splice(0, s.length - SAMPLES);
      // Hold the finish picture while the room's countdown and results stay live.
      if (freezeGhosts) continue;
      const player = this.room.players.find((p) => p.id === id);
      g.mesh.visible = !!player && player.times.length <= this.leg && s.length > 0 && now - s.at(-1)!.at < STALE_MS;
      if (!g.mesh.visible) continue;
      // The two positions around `at`; before the first or after the last, the nearest one.
      let i = s.findIndex((x) => x.at > at);
      if (i === -1) i = s.length;
      const a = s[Math.max(0, i - 1)]!;
      const b = s[Math.min(s.length - 1, i)]!;
      const u = b.at > a.at ? Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at))) : 0;
      g.mesh.position.set(a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u);
      g.mesh.quaternion.slerpQuaternions(qa.set(a.p[3], a.p[4], a.p[5], a.p[6]), qb.set(b.p[3], b.p[4], b.p[5], b.p[6]), u);
    }
    const banner = this.banner(now);
    if (this.el.innerHTML !== banner) this.el.innerHTML = banner;
    const line = this.done || this.over ? '' : this.leaderLine(along);
    if (this.leaders.innerHTML !== line) this.leaders.innerHTML = line;
    const closing = this.finishBy === null || this.over || banner !== '' ? '' : `${t('Målet stänger om', 'The finish closes in')} ${Math.max(0, Math.ceil((this.finishBy - now) / 1000))} s`;
    if (this.closingEl.textContent !== closing) this.closingEl.textContent = closing;
    if (this.over) this.placeEl.innerHTML = '';
    else if (!this.done && this.room.phase === 'racing') this.showPlace(along);
  }

  /**
   * Another driver moved from s0 to s1 between two positions: the time at each split passed in between,
   * interpolated, is a candidate for the leader's split.
   * shortcut: timed by when the position arrived, so network lag adds a few hundredths; send split times in the protocol if that matters.
   */
  private passSplits(at0: number, s0: number, at1: number, s1: number) {
    this.splitAt.forEach((x, k) => {
      if (!(s0 < x && s1 >= x)) return;
      const time = (at0 + ((at1 - at0) * (x - s0)) / (s1 - s0) - this.goAt!) / 1000;
      this.leaderSplits[k] = Math.min(this.leaderSplits[k] ?? Infinity, time);
    });
  }

  /** "Plats 3/7" under the clock, by finish or by how far along the stage; it bounces when the place changes. */
  private showPlace(along: number) {
    const ahead = this.room.players.filter((p) => {
      if (p.id === this.client.you) return false;
      const t = p.times[this.leg];
      return t !== undefined ? t !== null : (this.ghosts.get(p.id)?.samples.at(-1)?.s ?? START_S) > along;
    }).length;
    const html = `${t('plats', 'place')} <b>${ahead + 1}/${this.room.players.length}</b>`;
    if (this.placeEl.innerHTML === html) return;
    const bounce = this.placeEl.innerHTML !== '';
    this.placeEl.innerHTML = html;
    if (bounce) this.placeEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.5)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 450, easing: 'ease-out' });
  }

  /** The stage line with every driver's name where they are. */
  private leaderLine(along: number) {
    const markers = this.room.players.flatMap((p) => {
      const t = p.times[this.leg];
      if (t === null) return [];
      const me = p.id === this.client.you;
      const s = t !== undefined ? this.finishS : me ? along : (this.ghosts.get(p.id)?.samples.at(-1)?.s ?? START_S);
      const cls = [me && 'me', !p.connected && 'gone'].filter(Boolean).join(' ');
      return [{ s: Math.min(s, this.finishS), me, name: p.name, cls }];
    });
    // shortcut: names at the same place overlap (mostly on the start line); spread them out if it bothers.
    // The leader last, so it is drawn on top; on a tie, this player.
    return progressLine(markers.sort((a, b) => a.s - b.s || Number(a.me) - Number(b.me)), this.finishS, this.splitAt);
  }

  /** The big text in the middle: waiting, the countdown, and the last seconds before the finish closes for those still driving. */
  private banner(now: number) {
    if (this.over) return '';
    if (this.goAt === null) {
      const waiting = this.room.players.filter((p) => !p.ready && p.connected).length;
      return `<div class="small">${t(`Väntar på ${waiting} förare…`, `Waiting for ${waiting} ${waiting === 1 ? 'driver' : 'drivers'}…`)}</div>`;
    }
    const left = this.goAt - now;
    if (left > 0) return `<div class="count">${Math.ceil(left / 1000)}</div>`;
    if (left > -GO_MS) return `<div class="count go">${t('KÖR!', 'GO!')}</div>`;
    const closing = this.done || this.finishBy === null ? Infinity : this.finishBy - now;
    if (closing > 0 && closing <= CLOSING_COUNT_MS) return `<div class="count">${Math.ceil(closing / 1000)}</div>`;
    return '';
  }

  private ghost(id: number): Ghost {
    let g = this.ghosts.get(id);
    if (!g) {
      g = { mesh: buildGhostMesh(this.params), samples: [] };
      this.scene.add(g.mesh);
      this.ghosts.set(id, g);
    }
    return g;
  }

  private receive(r: RoomView) {
    const now = performance.now();
    if (r.phase === 'racing' && r.leg === this.leg) {
      // Taken again on every view until the start, so it follows the server's clock rather than drifting with this one.
      // Not after it: the view then says 0, which would move the start to now (GO again, and the leader's splits off).
      if (this.goAt === null || r.startInMs! > 0) this.goAt = now + r.startInMs!;
      if (this.finishBy === null && r.finishInMs !== null) this.onClosing();
      this.finishBy = r.finishInMs === null ? null : now + r.finishInMs;
    }
    if (r.nextInMs !== null) this.nextAt = now + r.nextInMs;
    this.onRoom(r);
  }

  /** The stage's times so far: finished first, by time, then those still driving, then DNFs. */
  resultsHtml() {
    const rows = this.room.players
      .map((p) => ({ p, t: p.times[this.leg] }))
      .sort((a, b) => (a.t ?? (a.t === null ? Infinity : 1e9)) - (b.t ?? (b.t === null ? Infinity : 1e9)));
    const fastest = rows[0]?.t;
    return `<table class="specs standings">${rows
      .map(({ p, t: own }, i) => {
        const time = own === undefined ? t('kör…', 'driving…') : own === null ? t('bröt', 'retired') : `${formatTime(own)}${i > 0 && fastest ? ` <span class="behind">+${decimal(own - fastest, 2)}</span>` : ''}`;
        const you = p.id === this.client.you;
        return `<tr${you ? ' class="you"' : ''}><th><span class="place">${own ? i + 1 : ''}</span>${p.name}${you ? ` <span class="badge">${t('du', 'you')}</span>` : ''}</th><td>${time}</td></tr>`;
      })
      .join('')}</table>`;
  }

  /** The championship standings after this stage. */
  standingsHtml() {
    return partyStandingsHtml(this.client, this.leg + 1);
  }
}

/** The party championship's standings after `legs` stages: total time and gap to the leader, a DNF counted as in standings(). */
export function partyStandingsHtml(client: PartyClient, legs: number) {
  const table = standings(client.room!.players, legs);
  const lead = table[0]!.total;
  const rows = table
    .map((s, i) => {
      const name = s.id === client.you ? `<b>${s.name}</b>` : s.name;
      const gap = i === 0 ? formatTime(s.total) : `+${decimal(s.total - lead, 2)}`;
      const dnfs = s.dnfs ? ` <span class="behind">${t(s.dnfs === 1 ? '1 bruten' : `${s.dnfs} brutna`, `${s.dnfs} retired`)}</span>` : '';
      return `<tr${s.id === client.you ? ' class="you"' : ''}><th>${trophy(i + 1)}${name}${dnfs}</th><td>${gap}</td></tr>`;
    })
    .join('');
  return `<table class="specs standings"><tr class="head"><th></th><td>${t('totalt', 'total')}</td></tr>${rows}</table>`;
}
