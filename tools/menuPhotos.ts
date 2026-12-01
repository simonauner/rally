/** A dev server for tools/menuPhotos.html that saves the photos it renders to src/assets. */
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({
  plugins: [
    {
      name: 'save-menu-photos',
      configureServer({ middlewares }) {
        middlewares.use('/menu-photo', (req, res) => {
          const light = new URL(req.url!, 'http://localhost').searchParams.get('light') ?? '';
          if (req.method !== 'POST' || !['day', 'dawn', 'dusk', 'night'].includes(light)) return void res.writeHead(400).end();
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            writeFileSync(new URL(`../src/assets/menu-${light}.webp`, import.meta.url), Buffer.concat(chunks));
            res.end();
          });
        });
      },
    },
  ],
});
await server.listen();
console.log(`Open ${server.resolvedUrls!.local[0]}tools/menuPhotos.html`);
