import assert from 'node:assert/strict';
let saved = '{"master":200,"engine":"invalid"}';
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: () => saved,
  setItem: (key: string, value: string) => {
    assert.equal(key, 'rally.volumes');
    saved = value;
  },
} });
const { channels, changeVolume, onVolumeChange, volume } = await import('../src/volume');

assert.ok(channels.every(c => volume(c) === 1));
assert.deepEqual(channels, ['master', 'voice', 'effects', 'menu']);
let updates = 0;
const off = onVolumeChange(() => updates++);
changeVolume('master', -1);
changeVolume('voice', -1);
assert.equal(volume('master') * volume('voice'), 0.9025);
assert.equal(volume('effects'), 1);
assert.equal(updates, 2);
assert.equal(JSON.parse(saved).master, 95);
off();
changeVolume('effects');
changeVolume('effects');
assert.equal(volume('effects'), 0.9);
for (let i = 0; i < 22; i++) changeVolume('effects', -1);
assert.equal(volume('effects'), 0);
assert.equal(volume('voice'), 0.95);
assert.equal(volume('master'), 0.95);
assert.equal(volume('menu'), 1);
assert.deepEqual(JSON.parse(saved), { master: 95, voice: 95, effects: 0, menu: 100 });
changeVolume('voice', 1);
changeVolume('voice', 1);
assert.equal(volume('voice'), 1);
changeVolume();
assert.ok(channels.every(c => volume(c) === 1));
assert.equal(updates, 2);
assert.equal(JSON.parse(saved).master, 100);
Reflect.deleteProperty(globalThis, 'localStorage');
