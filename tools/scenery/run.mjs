// Keep the runner outside Vite's output and the photographs outside the repository.
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
const [output, run, before] = process.argv.slice(2);
if (!output || !run || before === run || [run, before].some((v) => v !== undefined && !/^[a-z0-9_-]+$/i.test(v)))
  throw Error('Usage: npm run scenery -- OUTPUT RUN [BASELINE]');
const root = resolve(output);
const folder = fileURLToPath(new URL('.', import.meta.url));
function step(script, ...args) {
  const cmd = script.endsWith('.ts') ? ['--import', 'tsx'] : [];
  const result = spawnSync(process.execPath, [...cmd, join(folder, script), root, ...args.filter(Boolean)], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const saved = join(root, 'runs', run, 'plan.json');
if (!existsSync(saved)) step('plan.ts', before);
if (!existsSync(saved) || !existsSync(join(root, run + '.html'))) step('capture.cjs', run);
step('report.ts', run, before);
step('check.cjs', run);
console.log(join(root, run + '.html'));
