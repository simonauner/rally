import { calibrateLaunch, roads, type LaunchRequest } from './physics/launch';
import type { CarParams, LaunchRpm } from './physics/params';
import type { StageDef } from './physics/stage';
import type { Weather } from './physics/weather';

const cache = new Map<string, Partial<LaunchRpm>>();

// Sweep while the scenery loads. The normal stage start and restarts use the same calibration.
export async function prepareLaunch(params: CarParams, stage: Pick<StageDef, 'winter' | 'points'>, weather: Weather) {
  if (!params.factoryLaunch && !params.fitted?.includes('launch')) return;
  const surfaces = roads.filter(road => stage.points.some(p => p.surface === road));
  const request: LaunchRequest = { params, surfaces, weather, winter: !!stage.winter };
  const key = JSON.stringify(request);
  const cached = cache.get(key);
  if (cached) return cached;
  const tune = await runWorker(request).catch(() => calibrateLaunch(request));
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  cache.set(key, tune);
  return tune;
}

async function runWorker(request: LaunchRequest) {
  if (typeof Worker === 'undefined') return calibrateLaunch(request);
  const { default: LaunchWorker } = await import('./physics/launchWorker?worker&inline');
  const worker = new LaunchWorker();
  try {
    return await new Promise<Partial<LaunchRpm>>((resolve, reject) => {
      worker.onmessage = e => resolve(e.data);
      worker.onerror = worker.onmessageerror = reject;
      worker.postMessage(request);
    });
  } finally {
    worker.terminate();
  }
}
