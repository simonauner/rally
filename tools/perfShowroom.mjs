// Run with the dev server and Playwright installed. PERF_PORT selects a second checkout for A/B.
// Measure the showroom itself, without career popups, a saved player's cars or a live account.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const output = process.env.PERF_IMAGES;
if (output) await mkdir(output, { recursive: true });

async function measure(browser, dealer) {
  const name = dealer ? 'dealer' : 'garage';
  const page = await browser.newPage({ viewport: { width: 1512, height: 768 }, deviceScaleFactor: 2 });
  const errors = [];
  let legacy = false;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // Use the game's configured renderer, stopping before the main menu takes ownership.
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    const anchor = 'let perf = query.has';
    assert.ok(body.includes(anchor));
    // The pre-cache version accepts an already constructed room.
    legacy = body.includes('import { garageRoom,');
    if (legacy) body = body.replace('import { garageRoom,', 'import { dealerRoom, garageRoom,');
    const place = legacy ? 'dealer ? dealerRoom() : garageRoom(bodies)' : "dealer ? 'dealer' : { garage: bodies }";
    body = body.replace(anchor, `
      window.testRoom = { renderer, cars: CARS, open(dealer) {
        const bodies = CARS.slice(0, 6).map(m => m.body);
        return showroom(renderer, ${place});
      }};
      return;
      ${anchor}`);
    await route.fulfill({ response, body });
  });
  await page.route('**/src/carSelect.ts*', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const anchor = 'pipeline.render();';
    assert.equal(body.split(anchor).length, 2);
    await route.fulfill({ response, body: body.replace(anchor, `
      ${anchor}
      if (state === 'ready') window.testRoom.rendered?.(mesh, stillFrames);
    `) });
  });
  await page.goto('http://127.0.0.1:' + (process.env.PERF_PORT ?? 5173) + '/');
  await page.waitForFunction(() => window.testRoom);
  const gpu = await page.evaluate(() => {
    const { renderer } = window.testRoom;
    const menu = document.getElementById('menu');
    menu.className = 'hero carview orbit';
    menu.innerHTML = '<h1><span class="car-title">Car</span></h1>';
    const tasks = window.testRoom.tasks = [];
    new PerformanceObserver((batch) => tasks.push(...batch.getEntries())).observe({ entryTypes: ['longtask'] });
    return [renderer.backend.device.adapterInfo.architecture, renderer.domElement.width, renderer.domElement.height];
  });
  console.log(name, gpu);
  const rows = [];
  for (const [step, index] of [0, 1, 2, 3, 0, 1, 0].entries()) {
    const save = !!output && [0, 2, 4, 6].includes(step);
    const row = await page.evaluate(async ({ dealer, step, index, save }) => {
      const t = window.testRoom;
      if (step === 6) {
        t.room.close();
        t.room = null;
      }
      let submit, complete, same;
      const start = performance.now();
      let previous = start, gap = 0;
      const heartbeat = setInterval(() => {
        const now = performance.now();
        gap = Math.max(gap, now - previous);
        previous = now;
      }, 8);
      t.picture = null;
      t.rendered = (mesh, frames) => {
        if (!submit) {
          submit = performance.now();
          if (!step) t.first = mesh;
          same = mesh === t.first;
          t.renderer.backend.device.queue.onSubmittedWorkDone().then(() => { complete = performance.now(); });
        }
        if (save && frames === 31) t.picture = t.renderer.domElement.toDataURL();
      };
      if (!t.room) {
        t.room = t.open(dealer);
        if (dealer) t.room.lightBar('off');
      }
      const car = t.cars[index];
      t.room.show(car);
      while (!complete) {
        if (t.room.state() === 'failed' || performance.now() - start > 20000) throw Error('Car failed to load');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      clearInterval(heartbeat);
      await new Promise((resolve) => setTimeout(resolve, 60));
      const tasks = t.tasks.filter((l) => l.startTime >= start - 1 && l.startTime <= complete);
      return {
        car: car.body, submitMs: Math.round(submit - start), gpuDoneMs: Math.round(complete - start),
        maxTimerGapMs: Math.round(gap), longTasks: tasks.length, longestMs: Math.max(0, ...tasks.map((l) => l.duration)),
        reusedFirst: index === 0 && step > 0 && same,
      };
    }, { dealer, step, index, save });
    rows.push(row);
    if (save) {
      await page.waitForFunction(() => window.testRoom.picture);
      const url = await page.evaluate(() => window.testRoom.picture);
      await writeFile(join(output, name + '-' + step + '.png'), Buffer.from(url.split(',')[1], 'base64'));
    }
    await page.waitForTimeout(100);
  }
  console.table(rows);
  assert.ok(rows[4].reusedFirst);
  if (!legacy) {
    assert.ok(rows[6].reusedFirst);
    await checkChanges(page, dealer);
  }
  await page.evaluate(() => window.testRoom.room.close());
  await page.close();
  assert.deepEqual(errors, []);
}

// Changes must build new meshes. A late compile must never replace a newer choice.
async function checkChanges(page, dealer) {
  await page.evaluate(async (dealer) => {
    const t = window.testRoom;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const show = async (car, damage) => {
      let drawn;
      t.rendered = (mesh) => { drawn = mesh; };
      t.room.show(car, damage);
      const start = performance.now();
      while (!drawn) {
        if (t.room.state() === 'failed' || performance.now() - start > 10000) throw Error('Missing car');
        await wait(10);
      }
      return drawn;
    };
    const first = t.cars[0];
    const painted = { ...first, paint: 0x1265dd };
    if (await show(painted) === t.first) throw Error('Stale paint');
    t.room.show(t.cars[4]);
    await wait(260);
    t.room.show(t.cars[5]);
    if (await show(first) !== t.first) throw Error('Wrong car after browsing');
    await wait(400);
    const damage = {
      wheels: [0.2, 0, 0, 0], powerFactor: 1,
      body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 },
    };
    if (await show(first, damage) === t.first) throw Error('Damage reused cached car');
    if (await show(first) !== t.first) throw Error('Damage replaced cached car');
    t.room.show(t.cars[5]);
    await wait(270);
    t.room.close();
    t.room = t.open(dealer);
    await show(first);
  }, dealer);
}

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : [],
});
try {
  console.log('Chrome', browser.version());
  for (const dealer of [false, true]) await measure(browser, dealer);
} finally {
  await browser.close();
}
