// With Chrome, Playwright and two local dev servers, run node tools/perfBrowse.mjs 5173 5174.
// Use the actual career menus and keys. No profiling hooks are shipped in the game.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
// RAPID=1 exercises repeated five-key bursts at the dealer, including direction changes.
const rapid = process.env.RAPID === '1';
const ports = process.argv.slice(2);
if (!ports.length) ports.push(process.env.PERF_PORT ?? '5173');

async function instrument(page) {
  await page.addInitScript(() => {
    const t = window.probe = { frames: [], tasks: [], gaps: [], rows: [] };
    new PerformanceObserver(b => t.tasks.push(...b.getEntries())).observe({ entryTypes: ['longtask'] });
    let frame = performance.now();
    requestAnimationFrame(function tick() {
      const now = performance.now();
      t.frames.push([now, now - frame]);
      frame = now;
      requestAnimationFrame(tick);
    });
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      t.gaps.push([now, now - last]);
      last = now;
    }, 8);
    addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') t.key = e.timeStamp;
    }, true);
  });
  await page.route('**/src/carSelect.ts*', async route => {
    const response = await route.fetch();
    let body = await response.text();
    for (const [anchor, extra] of [
      ['const id = ++request;', `
        window.probe.rows.push({
          name: m.body, empty: 0, start: window.probe.key ?? performance.now(),
          cached: built.has(carModelKey(m))
        });
        window.probe.key = null;`],
      ['pipeline.render();', `
        const row = window.probe.rows.at(-1);
        if (row && !row.draw && away) row.empty++;
        if (state === 'ready' && row && !row.draw) {
          row.draw = performance.now();
          row.body = mesh.model.body;
          renderer.backend.device.queue.onSubmittedWorkDone().then(() => row.end = performance.now());
        }`],
    ]) {
      assert.equal(body.split(anchor).length, 2, 'Review Vite profiling hook at ' + anchor);
      body = body.replace(anchor, anchor + extra);
    }
    await route.fulfill({ response, body });
  });
}

async function browse(page, port, name) {
  const count = () => page.evaluate(() => window.probe.rows.length);
  const waitCar = n => page.waitForFunction(n => {
    const { rows } = window.probe;
    return rows.length >= n && rows.at(-1)?.end;
  }, n, { timeout: 15000 });
  const start = await count();
  await page.getByText(name, { exact: true }).first().click({ timeout: 20000 });
  await page.waitForSelector('.car-title');
  await waitCar(start + 1);
  const gpu = await page.evaluate(async () => {
    const a = await navigator.gpu.requestAdapter();
    window.probe.from = performance.now();
    return [a.info.vendor, a.info.architecture, innerWidth * devicePixelRatio, innerHeight * devicePixelRatio];
  });
  console.log(port, name, gpu);
  // Measure from the last key in a burst, including background work in the responsiveness window.
  for (const [label, keys, delay] of [
    ['forward', 'R', 1800], ['forward', 'R', 1800], ['reverse', 'L', 1800],
    ['burst', 'RRRRR', 500],
    ...(rapid ? [
      ['burst', 'RRRRR', 1400], ['burst', 'RRRRR', 1400],
      ['return', 'LLLLL', 1400], ['reverseBurst', 'RRRLL', 1400],
    ] : [['back', 'L', 1800], ['early', 'L', 600]]),
  ]) {
    await page.waitForTimeout(delay);
    const scores = await page.locator('#menu .car-card .bars .score').allTextContents();
    assert.ok(scores.length && scores.every(v => /^\d+$/.test(v)), 'Missing scores ' + scores);
    const before = await count();
    for (const key of keys) {
      if (keys.length > 1) await page.waitForTimeout(100);
      await page.keyboard.press(key === 'L' ? 'ArrowLeft' : 'ArrowRight');
    }
    await waitCar(before + keys.length);
    await page.waitForTimeout(70);
    const result = await page.evaluate(before => {
      const t = window.probe;
      const row = t.rows.at(-1);
      const presses = t.rows.slice(before);
      const frames = t.frames.filter(([at]) => at >= t.from).map(([, gap]) => gap);
      const active = t.frames.filter(([at]) => at >= presses[0].start && at <= row.end + 20).map(([, gap]) => gap);
      const gaps = t.gaps.filter(([at]) => at >= t.from).map(([, gap]) => gap);
      const tasks = t.tasks.filter(l => l.startTime >= t.from);
      t.from = performance.now();
      return {
        maxFrameMs: Math.round(Math.max(...frames)), slowFrames: frames.filter(ms => ms > 1000 / 30).length,
        activeMaxMs: Math.round(Math.max(0, ...active)), activeSlow: active.filter(ms => ms > 1000 / 30).length,
        emptyFrames: presses.reduce((sum, p) => sum + p.empty, 0),
        cachedFlashes: presses.filter(p => p.cached && p.empty).length,
        name: row.name, actual: row.body, steps: t.rows.length - before, cached: row.cached,
        submitMs: Math.round(row.draw - row.start), gpuMs: Math.round(row.end - row.start),
        maxGapMs: Math.round(Math.max(...gaps)), longTasks: tasks.map(l => l.duration),
      };
    }, before);
    console.log(label, JSON.stringify(result));
    assert.equal(result.steps, keys.length);
    assert.equal(result.name, result.actual);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
}

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : [],
});
try {
  console.log('Chrome', browser.version());
  for (const port of ports) {
    assert.match(port, /^\d+$/);
    const page = await browser.newPage({ viewport: { width: 1512, height: 768 }, deviceScaleFactor: 2, locale: 'sv-SE' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await instrument(page);
    await page.goto('http://127.0.0.1:' + port + '/?profil=8-segrar');
    await page.waitForURL(url => !url.searchParams.has('profil'));
    for (const name of rapid ? ['Bilhandlare'] : ['Garage', 'Bilhandlare']) await browse(page, port, name);
    await page.close();
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
}
