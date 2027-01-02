/** Offline MRF reader and roadside canopy compiler. See tools/stages/README.md. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Lerc = require('lerc');

const year = 2026;
const levels = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32];
const cache = new Map();

// One growth estimate for the whole release, independent of the player's clock.
// The rates are modelling choices, not a local yield table. Young crowns gain
// height faster. Keep a small increment on old trees and never grow bare ground.
function growth(height, date, birch, pine) {
  const [scanYear, month, day] = date.split('-').map(Number);
  const fraction = Math.min(1, Math.max(0, (month - 5 + (day - 1) / 31) / 4));
  const seasons = Math.max(0, year - scanYear + 1 - fraction);
  const rate = 0.32 + 0.13 * birch + 0.04 * pine;
  const vigour = Math.min(1, height / 2.5, Math.max(0, (26 - height) / 16));
  return Math.min(4, seasons * (0.055 + (rate - 0.055) * vigour));
}

function openTile({ file, date }, east, north) {
  const xml = fs.readFileSync(file, 'utf8');
  const box = xml.match(/BoundingBox minx="([^"]+)" miny="([^"]+)" maxx="([^"]+)" maxy="([^"]+)"/);
  if (!box || +box[1] !== east || +box[2] !== north || +box[3] !== east + 2500 || +box[4] !== north + 2500 ||
      !xml.includes('<Size x="2500" y="2500"') || !xml.includes('<PageSize x="128" y="128"') ||
      !xml.includes('<Compression>LERC</Compression>') || !xml.includes('<DataType>Int16</DataType>')) {
    throw Error('Unexpected raster layout: ' + file);
  }
  const base = file.slice(0, -4);
  const index = fs.readFileSync(base + '.idx');
  const data = fs.readFileSync(base + '.lrc');
  const pages = [];
  return { date, at(x, y) {
    const k = (y >> 7) * 20 + (x >> 7);
    if (!pages[k]) {
      const start = Number(index.readBigUInt64BE(16 * k));
      const size = Number(index.readBigUInt64BE(16 * k + 8));
      if (!size) return -1;
      if (start + size > data.length) throw Error('Truncated raster: ' + file);
      const page = Lerc.decode(data.buffer.slice(data.byteOffset + start, data.byteOffset + start + size));
      if (page.width !== 128 || page.height !== 128) throw Error('Unexpected page size');
      pages[k] = page;
    }
    const p = (y & 127) * 128 + (x & 127);
    const page = pages[k];
    return page.mask && !page.mask[p] ? -1 : page.pixels[0][p];
  }};
}

function tileAt(tiles, x, y) {
  const east = x - x % 2500, north = y - y % 2500;
  const id = north * 1000000 + east;
  if (!cache.has(id)) {
    const meta = tiles[east + ',' + north];
    if (!meta) return null;
    if (cache.size >= 8) cache.delete(cache.keys().next().value);
    cache.set(id, openTile(meta, east, north));
  }
  return cache.get(id);
}

function maskRoofs(houses) {
  const mask = new Set();
  for (const [x0, y0, x1, y1] of houses) {
    for (let y = Math.floor(y0) - 1; y <= y1 + 1; y++)
      for (let x = Math.floor(x0) - 1; x <= x1 + 1; x++) mask.add(y * 1000000 + x);
  }
  return mask;
}

// Nearest 3 x 3 returns for each 2 m roadside sample. Farther away, pool
// 5 x 5 m. Isolated returns cannot seed a tree. Keep gaps distinct from
// holes in the scan, and reject roofs before measuring crown support.
function patch(tiles, roofs, east, north, radius, birch, pine, stats) {
  const x = Math.floor(east), y = Math.floor(north);
  const centre = tileAt(tiles, x, y);
  if (!centre) { stats.missing++; return '!'; }
  const border = x % 2500 < radius || x % 2500 >= 2500 - radius || y % 2500 < radius || y % 2500 >= 2500 - radius;
  const hits = [];
  let valid = 0;
  for (let j = y - radius; j <= y + radius; j++) {
    for (let i = x - radius; i <= x + radius; i++) {
      if (roofs.has(j * 1000000 + i)) continue;
      const tile = border ? tileAt(tiles, i, j) : centre;
      const dm = tile?.at(i % 2500, 2499 - j % 2500);
      if (!(dm > 0)) continue;
      valid++;
      if (dm >= 12) hits.push(dm);
    }
  }
  return classify(valid, hits, radius, centre.date, birch, pine, stats);
}

function classify(valid, hits, radius, date, birch, pine, stats) {
  if (valid < (radius === 1 ? 3 : 7)) { stats.unknown++; return '!'; }
  if (hits.length < (radius === 1 ? 2 : 3)) return '$';
  hits.sort((a, b) => a - b);
  const h = hits[Math.floor(0.8 * (hits.length - 1))] / 10;
  const gain = growth(h, date, birch, pine);
  stats.crowns++;
  stats.gain += gain;
  // Four supported cover classes and 21 heights fit in printable ASCII.
  const cover = Math.min(1, hits.length / valid * (1 + gain * 0.07));
  let level = 0;
  while (level + 1 < levels.length && 2 * (h + gain) >= levels[level] + levels[level + 1]) level++;
  return String.fromCharCode(40 + Math.max(0, Math.round(cover * 4) - 1) * levels.length + level);
}

function strip(tiles, points, roofs, start, end, stands, step, stats) {
  let index = 0, result = '';
  for (let s = 0; s <= Math.ceil((end - start) / step) * step; s += step) {
    const d = start + s;
    while (index < points.length - 2 && points[index + 1][0] < d) index++;
    const [a, x, y] = points[index], [b, u, v] = points[index + 1];
    const f = (d - a) / (b - a || 1), dx = u - x, dy = v - y;
    const length = Math.hypot(dx, dy) || 1;
    for (const side of [1, -1]) {
      for (let col = 0; col < 5; col++) {
        const offset = step === 2 ? 6 + 2 * col : 17.5 + 5 * col;
        const row = Math.min(stands.length / 32 - 1, Math.round(s / 20));
        const p = 32 * row + (side === 1 ? 0 : 16) + 4 * Math.round((offset - 10) / 20);
        const birch = stands[p] === '-' ? 0 : (stands.charCodeAt(p + 2) - 97) / 25;
        const pine = stands[p] === '-' ? 0 : (stands.charCodeAt(p + 3) - 97) / 25;
        result += patch(tiles, roofs, x + f * dx - side * offset * dy / length,
          y + f * dy + side * offset * dx / length, step === 2 ? 1 : 2, birch, pine, stats);
      }
    }
  }
  return result;
}

async function main() {
  await Lerc.load();
  const { tiles, routes } = JSON.parse(execFileSync('python3', ['-I', path.join(__dirname, 'canopy.py'), ...process.argv.slice(2)],
    { maxBuffer: 64 * 1024 * 1024 }));
  const { stands } = require('../../src/physics/real/standData.ts');
  const stats = { missing: 0, unknown: 0, crowns: 0, gain: 0 };
  const output = {};
  for (const { parts, points, houses } of routes) {
    const roofs = maskRoofs(houses);
    for (const [name, start, end] of parts) {
      output[name] = [2, 5].map(step => strip(tiles, points, roofs, start, end, stands[name], step, stats));
    }
  }
  console.error(JSON.stringify(stats));
  if (stats.missing) throw Error('Missing raster coverage. Check the tile cache.');
  console.log('// Generated by tools/stages/canopy.cjs from Skogsstyrelsen Laserdata skog, projected through ' + year + '.');
  console.log('export const canopy: Readonly<Record<string, readonly [string, string]>> = {');
  for (const [name, strips] of Object.entries(output)) console.log('  ' + JSON.stringify(name) + ': ' + JSON.stringify(strips) + ',');
  console.log('};');
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { growth, classify };
