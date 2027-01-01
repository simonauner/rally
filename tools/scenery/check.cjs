// Verify the local report, then rank changes between game builds only.
// Downsample to dampen moving leaves, anti-aliasing and JPEG noise.
const { chromium } = require('playwright');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { readFileSync, writeFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const [root, run] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(pathToFileURL(resolve(root, run + '.html')).href);
    const { rows, before } = await page.evaluate(() => JSON.parse(document.querySelector('#data').textContent));
    const results = [];
    for (const name of new Set(rows.map((r) => r.name))) {
      await page.selectOption('#stage', name);
      for (const r of rows.filter((r) => r.name === name)) {
        assert.equal(await page.locator('#street').getAttribute('href'), r.street);
        assert.ok((await page.locator('#game').getAttribute('href')).endsWith(r.game));
        const count = 1 + Number(!!before) + Number(!!r.ref);
        assert.equal(await page.locator('img').count(), count);
        const pair = before
          ? [r.photo, r.before].map((path) => 'data:image/jpeg;base64,' + readFileSync(join(root, path)).toString('base64'))
          : null;
        const diff = await page.evaluate(async (pair) => {
          const imgs = Array.from(document.images);
          for (const img of imgs) await img.decode();
          if (!pair) return null;
          const raster = async (src) => {
            const img = new Image();
            img.src = src;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = 240;
            canvas.height = 122;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, 240, 122);
            return ctx.getImageData(0, 0, 240, 122).data;
          };
          const a = await raster(pair[0]),
            b = await raster(pair[1]);
          if (a.length !== b.length) throw Error('Different image sizes');
          let total = 0;
          for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) total += Math.abs(a[i + k] - b[i + k]);
          return +((100 * total) / (a.length * 0.75 * 255)).toFixed(3);
        }, pair);
        results.push({ stage: name, metres: r.at, ref: !!r.ref, stillFps: r.fps, scale: r.scale, diff });
        await page.click('#next');
      }
      await page.selectOption('#filter', 'ref');
      assert.equal(await page.locator('#strip button').count(), rows.filter((r) => r.name === name && r.ref).length);
      await page.selectOption('#filter', 'all');
    }
    assert.deepEqual(errors, []);
    results.sort((a, b) => b.diff - a.diff);
    writeFileSync(join(root, run + '-checks.json'), JSON.stringify(results, null, 2));
    console.log(results.length, 'views checked');
  } finally {
    await browser.close();
  }
})();
