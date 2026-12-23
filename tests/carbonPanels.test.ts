// The carbon fibre prototype's panels (docs/garage/09a.md): what each model can have, and that only paint is covered.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { CARBON_PANELS, carbonMask, carbonPart } from '../src/render/carbonPanels';
import { partGeometry, type ModelData } from '../src/render/models/model';

const dir = new URL('../src/render/models/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !['model.ts', 'bale.ts', 'cabin.ts'].includes(f))) {
  const body = file.slice(0, -3);
  const data = ((await import(new URL(file, dir).href)) as Record<string, ModelData>)[body]!;
  const row = CARBON_PANELS.map((panel) => {
    const part = carbonPart(data, panel);
    // Only the Kaze's roof is a panel of its own; every other one runs on down a pillar.
    if (panel === 'roof' && body !== 'kaze18r') return assert.equal(part, undefined, `${body}: its roof runs down a pillar`), 'no roof';
    assert.ok(part, `${body}: no ${panel}`);
    const { name } = part;
    const g = partGeometry(part);
    const mat = g.getAttribute('mat').array;
    const mask = carbonMask(data, mat);
    const covered = new Set([...mat].filter((_, i) => mask[i]).map((m) => data.materials[m]));
    assert.deepEqual([...covered], ['paint'], `${body} ${name}`);
    // The edge between paint and glass is sharp only while no triangle spans two materials.
    const index = g.getIndex()!.array;
    for (let i = 0; i < index.length; i += 3) assert.ok(mask[index[i]!] === mask[index[i + 1]!] && mask[index[i]!] === mask[index[i + 2]!], `${body} ${name}: a triangle half in carbon`);
    const spared = [...new Set([...mat].map((m) => data.materials[m]))].filter((m) => m !== 'paint');
    return `${name} (spares ${spared.join(', ') || 'nothing'})`;
  });
  console.log(`✓ ${body}: ${row.join(' · ')}`);
}
