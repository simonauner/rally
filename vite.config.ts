import { execSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { lightAt } from './src/physics/lightAt.ts';

const commit = (() => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'unknown';
  }
})();

/** The version (commit) and build time, shown by the main menu. The build runs in the same job as the deployment. */
export const buildInfo = {
  'import.meta.env.VITE_COMMIT': JSON.stringify(commit),
  'import.meta.env.VITE_BUILT_AT': JSON.stringify(new Date().toISOString()),
};

/** index.html picks the loading photo before any module has loaded, so lightAt is copied into it. */
export const inlineLightAt: Plugin = {
  name: 'inline-light-at',
  transformIndexHtml: (html) => html.replace('%LIGHT_AT%', () => lightAt.toString()),
};

/** The dev server's end of `?log` (src/driveLog.ts): appends what the page posts to drive-logs/<file>.ndjson. */
const driveLogWriter: Plugin = {
  name: 'drive-log-writer',
  apply: 'serve',
  configureServer(server) {
    const dir = join(server.config.root, 'drive-logs');
    server.middlewares.use('/__drive-log', (req, res) => {
      const file = new URL(req.url ?? '', 'http://x').searchParams.get('file') ?? '';
      if (req.method !== 'POST' || !/^[\w-]+\.ndjson$/.test(file)) {
        res.statusCode = 400;
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        mkdirSync(dir, { recursive: true });
        appendFileSync(join(dir, file), Buffer.concat(chunks));
        res.end();
      });
    });
  },
};

export default defineConfig({
  plugins: [inlineLightAt, driveLogWriter],
  // The drive logs are written while the game runs; they are no source.
  server: { watch: { ignored: ['**/drive-logs/**'] } },
  // Relative paths, so the build works under /rally/ on GitHub Pages and anywhere else.
  base: './',
  build: {
    target: 'es2022',
    rollupOptions: {
      // three.js in its own chunk: its hash only changes when three is upgraded, so it stays cached across deploys.
      output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] } },
    },
  },
  define: buildInfo,
});
