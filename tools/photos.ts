/** A dev server for tools/stagePhotos.html that saves the photos it renders to src/assets. */
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({
  plugins: [
    {
      name: 'save-photos',
      configureServer({ middlewares }) {
        middlewares.use('/save-photo', (req, res) => {
          const file = new URL(req.url!, 'http://localhost').searchParams.get('file') ?? '';
          if (req.method !== 'POST' || !/^(stage|champ|class|car|cup)-[a-z0-9-]+$/.test(file)) return void res.writeHead(400).end();
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            writeFileSync(new URL(`../src/assets/${file}.webp`, import.meta.url), Buffer.concat(chunks));
            res.end();
          });
        });
      },
    },
  ],
  // A saved photo is also imported by the page that takes them, which must not reload for it.
  server: { hmr: false },
});
await server.listen();
const url = server.resolvedUrls!.local[0];
console.log(`The stages, championships, classes, cars and cups: ${url}tools/stagePhotos.html`);
