import { execSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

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

/**
 * index.html picks the menus' picture before any module has loaded, so the championships' and classes' pictures are
 * written into its style as one rule each (before Vite resolves the style's urls), and their count into its script.
 */
export const menuPictures: Plugin = {
  name: 'menu-pictures',
  transformIndexHtml: {
    order: 'pre',
    handler(html) {
      const all = readdirSync(new URL('./src/assets', import.meta.url));
      // A picture's -4k version (not a picture of its own) is for 4K screens (data-picture-size, index.html).
      const files = all.filter((f) => /^(champ|class)-[a-z0-9]+\.webp$/.test(f)).sort();
      const rules = files
        .flatMap((f, i) => {
          const big = f.replace('.webp', '-4k.webp');
          return [`html[data-picture='${i}'] { --menu-picture: url('/src/assets/${f}'); }`, ...(all.includes(big) ? [`html[data-picture-size='4k'][data-picture='${i}'] { --menu-picture: url('/src/assets/${big}'); }`] : [])];
        })
        .join('\n      ');
      return html
        .replace('%MENU_PICTURES%', rules)
        .replace('%MENU_PICTURE_COUNT%', String(files.length))
        .replace('%FIRST_PICTURE%', String(Math.max(0, files.indexOf('class-4.webp'))));
    },
  },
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

/**
 * The dev server's end of the obstacle editor (`?hinder`, src/hazardEditor.ts): the page posts every part's rocks and
 * stumps, and they replace the table in src/physics/real/hazards.ts, one line per part. Vite then reloads the page.
 */
const hazardWriter: Plugin = {
  name: 'hazard-writer',
  apply: 'serve',
  configureServer(server) {
    const file = join(server.config.root, 'src/physics/real/hazards.ts');
    server.middlewares.use('/__hazards', (req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        let table: unknown;
        try {
          table = JSON.parse(Buffer.concat(chunks).toString());
        } catch {
          table = null;
        }
        const ok =
          req.method === 'POST' &&
          !!table &&
          typeof table === 'object' &&
          Object.entries(table).every(
            ([name, list]) =>
              name.length < 80 && !/['\\\n]/.test(name) && Array.isArray(list) && list.every((h) => Array.isArray(h) && h.length === 3 && h.every(Number.isFinite) && [0, 1, 2].includes(h[2])),
          );
        if (!ok) {
          res.statusCode = 400;
          res.end();
          return;
        }
        const head = readFileSync(file, 'utf8').split('export const HAZARDS')[0];
        const rows = Object.entries(table as Record<string, number[][]>)
          .filter(([, list]) => list.length)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, list]) => `  '${name}': ${JSON.stringify(list.map(([x, z, k]) => [Math.round(x! * 10) / 10, Math.round(z! * 10) / 10, k]))},\n`);
        writeFileSync(file, `${head}export const HAZARDS: Record<string, [number, number, number][]> = {\n${rows.join('')}};\n`);
        res.end();
      });
    });
  },
};

export default defineConfig({
  plugins: [menuPictures, driveLogWriter, hazardWriter],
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
