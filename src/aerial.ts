/** The picture from the air behind a stage's map, painted when a page first shows it (aerialWorker.ts), under mist until it is ready. */

import type { AerialJob, AerialSeason } from './aerialWorker';
import AerialWorker from './aerialWorker?worker&inline';
import { ownLandUrl } from './custom/land';
import { mapData } from './images';
import { STAGE_MAPS } from './stageMaps';

/** The finished pictures by stage, loaded so that a page shows them at once, the latest shown last; the oldest go when there are more than KEEP. */
const done = new Map<string, HTMLImageElement>();
const KEEP = 8;
let worker: Worker | null = null;
let painting = '';
/** The stages a step away from the one shown, painted when it is done. */
let ahead: [string, AerialSeason][] = [];

/** The picture's width in pixels: about what the screen shows of it, and never more than a 4K screen needs. */
const width = () => Math.round(Math.min(4400, Math.max(1600, innerHeight * devicePixelRatio * 2.9)));

/** The stage's picture if it is painted; else null, and the pages' `<image data-aerial>` for the stage get it when it is. */
export function aerial(stage: string, season: AerialSeason): string | null {
  ahead = [];
  const ready = done.get(stage);
  if (ready) {
    done.delete(stage);
    done.set(stage, ready);
    return ready.src;
  }
  // A stage stepped past is not finished: the one shown now goes first.
  if (painting !== stage) paint(stage, season, false);
  return null;
}

/** Paints a stage's picture too, once the one shown is done. */
export function aerialAhead(stage: string, season: AerialSeason) {
  ahead.push([stage, season]);
  if (!worker) paintNext();
}

function paintNext() {
  const next = ahead.shift();
  if (next && done.has(next[0])) paintNext();
  else if (next) paint(...next, true);
}

function paint(stage: string, season: AerialSeason, isAhead: boolean) {
  worker?.terminate();
  painting = stage;
  const mine = (worker = new AerialWorker());
  worker.onmessage = ({ data }: MessageEvent<{ blob: Blob; ms: number }>) => {
    const url = URL.createObjectURL(data.blob);
    const picture = new Image();
    picture.src = url;
    void picture.decode();
    done.set(stage, picture);
    for (const [old, { src }] of [...done].slice(0, -KEEP)) {
      done.delete(old);
      URL.revokeObjectURL(src);
    }
    worker?.terminate();
    worker = null;
    painting = '';
    if (import.meta.env.DEV) console.info(`${stage} from the air: ${Math.round(data.ms)} ms`);
    for (const image of document.querySelectorAll<SVGImageElement>('image[data-aerial]')) {
      if (image.dataset.aerial !== stage) continue;
      const card = image.closest<HTMLElement>('.stagemap');
      card?.style.setProperty('--aerial', `url('${url}')`);
      image.onload = () => card?.classList.remove('misty');
      image.setAttribute('href', url);
    }
    paintNext();
  };
  const start = (url: string) => mine.postMessage({ url: new URL(url, document.baseURI).href, season, width: width(), place: STAGE_MAPS[stage]!, ahead: isAhead } satisfies AerialJob);
  const file = mapData(stage);
  if (file) return start(file);
  // A player's own stage: its land comes from the map server. Without it the page keeps the road over the mist, and the next page tries again.
  void ownLandUrl(stage).then(start, (e: unknown) => {
    console.warn('Own stage: map from the air', e);
    if (worker !== mine) return;
    mine.terminate();
    worker = null;
    painting = '';
    paintNext();
  });
}
