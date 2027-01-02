const assert = require('node:assert/strict');
const { growth, classify } = require('./canopy.cjs');

const young = growth(5, '2020-06-19', 0, 0);
assert.ok(young > 2 && young < 2.3);
assert.ok(growth(22, '2020-06-19', 0, 0) < young);
assert.ok(growth(5, '2020-06-19', 1, 0) > young);
assert.ok(growth(5, '2020-06-19', 0, 1) > young);
assert.ok(growth(5, '2020-03-01', 0, 0) > growth(5, '2020-11-01', 0, 0));
assert.equal(growth(5, '2026-10-01', 0, 0), 0);
assert.equal(growth(5, '2027-01-01', 0, 0), 0);
assert.equal(growth(5, '2010-01-01', 1, 0), 4);

const stats = { unknown: 0, crowns: 0, gain: 0 };
const cell = (valid, hits, radius = 1, date = '2020-06-19') => classify(valid, hits, radius, date, 0, 0, stats);
assert.equal(cell(0, []), '!');
assert.equal(cell(2, [100, 150]), '!');
assert.equal(cell(8, []), '$');
assert.equal(cell(7, [180]), '$');
assert.equal(cell(16, [80, 90], 2), '$');
const saplings = [20, 20, 20, 22, 24, 200];
const grown = cell(8, saplings);
const fresh = cell(8, saplings, 1, '2026-10-01');
assert.equal((fresh.charCodeAt(0) - 40) % 21, 0);
assert.ok((grown.charCodeAt(0) - 40) % 21 > 0);
assert.equal(stats.unknown, 2);
assert.equal(stats.crowns, 2);
console.log('Canopy support, gaps, seasonal growth and isolated returns checked');
