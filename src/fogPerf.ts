import type * as THREE from 'three/webgpu';
import type { FogSettings } from './render/fogBanks';
import { t } from './i18n';

// Dev-only. Time adjacent frames on the same drive, keeping the resolution
// and fog fixed. ABBA balances a gradual change in scene complexity.
export function fogPerf(renderer: THREE.WebGPURenderer, settings: FogSettings, stage: string, car: string, weather: string) {
  const started = new Date().toISOString();
  const url = '/__drive-log?file=fog-' + started.replace(/[:.]/g, '-') + '.ndjson';
  const columns = ['elapsedMs', 'frameMs', 'shadows', 'settling', 'metres', 'kmh', 'camera', 'width', 'height', 'passes', 'draws', 'triangles'];
  const label = document.createElement('span');
  label.style.cssText = 'position:fixed;bottom:6px;left:8px;z-index:2001;background:#000b;color:white;padding:4px 8px;font:12px monospace;pointer-events:none';
  document.body.append(label);
  let failed = false;
  function post(data: unknown, leaving = false) {
    const body = JSON.stringify(data) + '\n';
    if (leaving && navigator.sendBeacon(url, body)) return;
    void fetch(url, { method: 'POST', body, keepalive: true }).then(r => {
      if (!r.ok) throw new Error(String(r.status));
    }).catch(() => {
      failed = true;
      label.textContent = t('Kunde inte spara loggen', 'Could not save log');
    });
  }
  post({ started, stage, car, weather, commit: import.meta.env.VITE_COMMIT, settings, columns });
  let rows: (string | number)[][] = [];
  function flush(leaving = false) {
    if (rows.length) post(rows, leaving);
    rows = [];
  }
  let prev = 0, elapsed = 0, block = -1;
  let previous: (string | number)[] | undefined;
  const { beamShade, tailShade } = settings;
  function stop() {
    previous = undefined;
    flush(true);
  }
  addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', stop);
  return {
    begin(now: number, driving: boolean) {
      if (!driving || document.hidden) {
        stop();
        return;
      }
      // This interval belongs to the previous render, including at a switch.
      if (previous && now > prev) {
        previous[1] = now - prev;
        rows.push(previous);
        elapsed += now - prev;
        if (rows.length >= 100) flush();
      }
      prev = now;
      const next = Math.floor(elapsed / 4000);
      if (next !== block) {
        block = next;
        const on = block % 4 === 0 || block % 4 === 3;
        settings.beamShade = on ? beamShade : 0;
        settings.tailShade = on ? tailShade : 0;
        if (!failed) label.textContent = 'REC · ' + (on ? t('Dimskuggor på', 'Fog shadows on') : t('Dimskuggor av', 'Fog shadows off'));
      }
    },
    end(driving: boolean, metres: number, speed: number, camera: string) {
      if (!driving || document.hidden) return;
      const { width, height } = renderer.domElement;
      const { frameCalls, drawCalls, triangles } = renderer.info.render;
      previous = [elapsed, 0, Number(settings.beamShade > 0), Number(elapsed < 4000 || elapsed % 4000 < 300),
        Math.round(metres), Math.round(speed * 3.6), camera, width, height, frameCalls, drawCalls, triangles];
    },
    stop,
  };
}
