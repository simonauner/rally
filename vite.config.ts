import { execSync } from 'node:child_process';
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

export default defineConfig({
  plugins: [inlineLightAt],
  // Relative paths, so the build works under /rally/ on GitHub Pages and anywhere else.
  base: './',
  // free.html: free roaming on real map data, a separate page sharing the physics and graphics.
  build: {
    target: 'es2022',
    rollupOptions: {
      input: { main: 'index.html', free: 'free.html' },
      // three.js in its own chunk: its hash only changes when three is upgraded, so it stays cached across deploys.
      output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] } },
    },
  },
  define: buildInfo,
});
