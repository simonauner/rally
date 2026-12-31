// With the dev server running and Playwright installed, run e.g. node tools/perfDrives.mjs day large rain
import { createRequire } from 'node:module';
import { tracePasses, printPasses } from './perfPasses.mjs';
import { analyse } from './perfLogs.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const cases = {
  day: ['Grinsbol', 'day', 'clear'],
  large: ['Grinsbol', 'day', 'clear'],
  rain: ['Grinsbol', 'night', 'rain'],
  fog: ['Grinsbol', 'night', 'fog'],
  snow: ['Åsjön', 'day', 'snowfall'],
  lake: ['Stor-Jangen', 'day', 'clear'],
};
const distance = 1700;
const materials = process.argv.includes('--materials');
const profile = materials || process.argv.includes('--passes');
// Match the laptop test window at a fixed CSS-pixel scene resolution.
const retina = process.argv.includes('--retina');
const tracePipelines = process.argv.includes('--pipelines');

async function drive(browser, name) {
  const [stage, light, weather] = cases[name];
  const large = name === 'large';
  const page = await browser.newPage({
    viewport: retina ? { width: 1512, height: 768 } : large ? { width: 2304, height: 1145 } : { width: 1920, height: 1080 },
    deviceScaleFactor: retina || large ? 2 : 1,
  });
  if (profile) await tracePasses(page, materials);
  // The driver cache can hide first-use stalls. Count requests even when compilation is fast.
  if (tracePipelines) await page.addInitScript(() => {
    const requests = [];
    window.pipelineRequests = requests;
    if (!window.GPUDevice) return;
    for (const key of ['createRenderPipeline', 'createRenderPipelineAsync']) {
      const create = GPUDevice.prototype[key];
      GPUDevice.prototype[key] = function (descriptor) {
        requests.push({ at: performance.now(), label: descriptor.label });
        return create.call(this, descriptor);
      };
    }
  });
  const batches = [];
  let file, error, columns, high = 0, stale = 0;
  page.on('pageerror', (e) => { error = e; });
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.pathname !== '/__drive-log') return;
    file = url.searchParams.get('file');
    const batch = req.postDataJSON();
    batches.push(batch);
    if (batch.columns) columns = Object.fromEntries(batch.columns.map((key, i) => [key, i]));
    if (!batch.frames || !columns) return;
    for (const f of batch.frames) {
      if (!f[columns.running]) continue;
      if (f[columns.metres] > high + 1) {
        high = f[columns.metres];
        stale = 0;
      } else if (++stale > 300) error = new Error('Autopilot stopped near ' + Math.round(high) + ' m');
    }
  });
  const query = new URLSearchParams({ autopilot: 'steady', perflogs: '', etapp: stage, car: 'Sora', ljus: light, vader: weather });
  if (retina) query.set('dpr', '1');
  await page.goto('http://127.0.0.1:5173/?' + query);
  const gpu = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    return adapter && [adapter.info.vendor, adapter.info.architecture, document.visibilityState];
  });
  if (!gpu || gpu[2] !== 'visible') throw new Error('Needs a visible WebGPU page');
  await page.getByText(/Starta etappen|Start the stage/i).first().waitFor();
  await page.keyboard.press('Enter');
  const deadline = Date.now() + 240000;
  while (!error && high < distance && Date.now() < deadline) await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
  const pipelines = tracePipelines ? await page.evaluate(() => window.pipelineRequests) : null;
  const passes = profile ? await page.evaluate(() => window.renderPassFrames) : null;
  await page.close();
  if (error) throw error;
  if (high < distance) throw new Error('Incomplete drive');
  const { header, total } = analyse(batches, distance);
  if (header.lightOverride !== light || header.resolution !== 'auto' || header.stage !== stage || header.weather !== weather || header.backend !== 'WebGPUBackend' ||
      header.car !== 'Sora 2.0 Turbo' || total.seconds < 60) throw new Error('Unexpected drive: ' + file);
  if (retina && (header.dprOverride !== '1' || total.scale !== 50 || total.reduced)) throw new Error('Unexpected Retina settings');
  if (profile) {
    console.log(name, 'instrumented WebGPU passes');
    printPasses(passes, distance);
  }
  if (pipelines) {
    if (!pipelines.length) throw new Error('No render pipeline requests observed');
    const frames = batches.flatMap((b) => b.frames ?? []).filter((f) => f[columns.running] && f[columns.metres] < distance);
    const start = frames[0][columns.rafMs], end = frames.at(-1)[columns.rafMs];
    const during = pipelines.filter((p) => p.at >= start && p.at <= end);
    console.log(name, pipelines.filter((p) => p.at < start).length, 'pipelines before timing,', during.length, 'during');
    for (const p of during) {
      const frame = frames.findLast((f) => f[columns.rafMs] <= p.at);
      console.log(Math.round(frame[columns.metres]), 'm', p.label);
    }
  }
  console.log(name, gpu, file, total.fps, 'fps, p99', total.p99, 'ms, ≥25 ms', total.latePct, '%');
}

const names = process.argv.slice(2).filter((arg) => !['--pipelines', '--passes', '--materials', '--retina'].includes(arg));
for (const name of names) if (!Object.hasOwn(cases, name)) throw new Error('Unknown scenario ' + name);
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : [],
});
try {
  console.log('Chrome', browser.version());
  for (const name of names.length ? names : Object.keys(cases)) await drive(browser, name);
} finally {
  await browser.close();
}
