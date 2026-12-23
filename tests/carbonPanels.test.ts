/** Carbon fibre panels (docs/garage/09b.md): what each car's model can show, and that only paint is covered. */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import type { CarbonPanel } from '../src/physics/params';
import { carbonPart, weave } from '../src/render/carbonPanels';
import { partGeometry, type ModelData } from '../src/render/models/model';

const CARBON_PANELS: CarbonPanel[] = ['bonnet', 'roof', 'lid'];

// 1. The models: which panels can be carbon fibre, and that only paint is covered.
const dir = new URL('../src/render/models/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !['model.ts', 'bale.ts', 'cabin.ts'].includes(f))) {
  const body = file.slice(0, -3);
  const data = ((await import(new URL(file, dir).href)) as Record<string, ModelData>)[body]!;
  const row = CARBON_PANELS.map((panel) => {
    const part = carbonPart(data, panel);
    assert.equal(!!part, panel !== 'roof' || body === 'kaze18r', `${body}: ${panel}`);
    if (!part) return `no ${panel}`;
    const { name } = part;
    const g = partGeometry(part);
    const before = [...g.getAttribute('mat').array];
    weave(data, g);
    const after = g.getAttribute('mat').array;
    const covered = new Set(before.filter((m, i) => after[i] !== m).map((m) => data.materials[m]));
    assert.deepEqual([...covered], ['paint'], `${body} ${name}`);
    // Still paint to the material (is() in carMesh.ts), which is what gives it its clear coat and dirt.
    assert.ok(before.every((m, i) => Math.abs(after[i]! - m) < 0.5), `${body} ${name}: another material`);
    // The edge between paint and glass is sharp only while no triangle spans two materials.
    const index = g.getIndex()!.array;
    for (let i = 0; i < index.length; i += 3) assert.ok(new Set([0, 1, 2].map((k) => after[index[i + k]!]! % 1)).size === 1, `${body} ${name}: a triangle half in carbon`);
    const spared = [...new Set(before.map((m) => data.materials[m]))].filter((m) => m !== 'paint');
    return `${name} (spares ${spared.join(', ') || 'nothing'})`;
  });
  console.log(`OK   ${body}: ${row.join(' · ')}`);
}
