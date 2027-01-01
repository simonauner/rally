// Run against the local Vite server, with Playwright and Chrome installed.
const { chromium } = require('playwright');
const { readFileSync, writeFileSync, existsSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const [root, run] = process.argv.slice(2);
if (!run || !/^[a-z0-9_-]+$/i.test(run)) throw Error('Supply an output directory and run name');

const dest = join(root, 'runs', run);
mkdirSync(dest, { recursive: true });
const snapshot = join(dest, 'plan.json');
const plan = readFileSync(existsSync(snapshot) ? snapshot : join(root, 'plan.json'), 'utf8');
if (!existsSync(snapshot)) writeFileSync(snapshot, plan, { flag: 'wx' });
const base = process.env.RALLY_URL || 'http://127.0.0.1:5173';

async function capture(browser, rows) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 610 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && /shader|validation|gpu/i.test(m.text())) errors.push(m.text());
  });
  console.log('Loading', rows[0].name);
  await page.goto(base + rows[0].game + '&perf', { timeout: 120000 });
  await page.waitForFunction(() => window.__photo && document.querySelector('pre')?.textContent.includes('WebGPU'), null, {
    timeout: 240000,
  });
  await page.addStyleTag({ content: 'pre{visibility:hidden!important}' });
  await page.waitForFunction(() => parseInt(document.querySelector('pre').textContent) > 0, null, { timeout: 180000 });
  await page.waitForTimeout(3000);
  for (const row of rows) {
    await page.evaluate((r) => window.__photo(r.cameraAt, r.cam), row);
    await page.waitForTimeout(1600);
    const perf = await page.locator('pre').first().textContent();
    if (errors.length || !perf.includes('WebGPU')) throw Error(errors.join('\n').slice(0, 600) || 'Missing WebGPU');
    const stem = join(dest, row.folder, String(row.at));
    const data = await page.screenshot({ type: 'jpeg', quality: 92 });
    if (data.length < 20000) throw Error('Suspicious frame at ' + stem);
    writeFileSync(stem + '.jpg', data);
    writeFileSync(stem + '.txt', perf);
    console.log(row.name, row.at, perf.split(' · ')[0]);
  }
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--ignore-gpu-blocklist', '--enable-unsafe-webgpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
  });
  try {
    for (const [folder, group] of Object.entries(Object.groupBy(JSON.parse(plan), (r) => r.folder))) {
      mkdirSync(join(dest, folder), { recursive: true });
      const rows = group.filter((r) => !existsSync(join(dest, folder, r.at + '.txt')));
      if (rows.length) await capture(browser, rows);
    }
  } finally {
    await browser.close();
  }
})();
