/**
 * The sync server's side of own stages, in the browser: the day's quota, a build ticket, the map data through the
 * server's proxy, and saving and fetching stages.
 */
import { account, SYNC_URL } from '../account/sync';
import type { RangeGet } from './geo';
import { isStageId, parseCustomStage, toStageDef, type CustomStage, type OwnStageSummary } from './protocol';
import type { StageDef } from '../physics/stage';

/** The server said no: `error` is its reason, e.g. 'limit' when the day's stage is built. */
export class ServerError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
  ) {
    super(`${status} ${error}`);
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${SYNC_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${account().secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ServerError(res.status, json.error ?? String(res.status));
  return json;
}

/** What is left today: the account's builds and stage, and the stages left for all players together of `total`. */
export const quota = () => post<{ tickets: number; saves: number; left: number; total: number }>('/v1/stages/quota', {});

/** The stages this account has built, newest first. */
export const myStages = async () => (await post<{ stages: OwnStageSummary[] }>('/v1/stages/mine', {})).stages;

/** Deletes one of this account's stages: its link stops working for everyone. */
export const deleteStage = (id: string) => post<{ deleted: string }>('/v1/stages/delete', { id });

/**
 * A ticket to read the map data inside the box [S, W, N, E] for an hour, which reserves one of the day's stages;
 * lidar says whether the laser heights can be read. Refused with 'limit' (the account's are used) or 'busy' (the day's are taken).
 */
export const ticket = (box: [number, number, number, number]) => post<{ ticket: string; lidar: boolean }>('/v1/stages/ticket', { box });

/** Saves a built stage with the ticket it was built with; its id. */
export const saveStage = async (stage: CustomStage, buildTicket: string) => (await post<{ id: string }>('/v1/stages', { stage, ticket: buildTicket })).id;

/** A shared stage, ready to drive. */
export async function loadStage(id: string): Promise<StageDef> {
  if (!isStageId(id)) throw new ServerError(400, 'bad-id');
  const res = await fetch(`${SYNC_URL}/v1/stages/${id}`);
  if (!res.ok) throw new ServerError(res.status, res.status === 404 ? 'missing' : String(res.status));
  const stage = parseCustomStage(await res.json());
  if (!stage) throw new ServerError(500, 'bad-stage');
  return toStageDef(stage, id);
}

/** Proxy URLs for the map data a ticket allows. */
export const dataUrls = (t: string) => ({
  slu: (path: string) => `${SYNC_URL}/v1/data/${t}/slu/${path}`,
  lm: `${SYNC_URL}/v1/data/${t}/lm/`,
});

/** Range requests through the proxy, tried again a few times when the server or the source is busy. */
export const rangeGet: RangeGet = async (url, start, length) => {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` } });
    if (res.status === 404) return null;
    if (res.status === 206) return new Uint8Array(await res.arrayBuffer());
    if (attempt >= 4 || ![429, 500, 502, 503, 504].includes(res.status)) throw new ServerError(res.status, `data ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
};
