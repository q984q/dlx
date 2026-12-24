import { createReadStream, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';

/**
 * Offers the .dlx files lying next to this folder as ready-made examples while the app runs
 * locally. They are served on request and never copied into the production build.
 */
function localExamples(): Plugin {
  const folder = fileURLToPath(new URL('..', import.meta.url));
  const list = () => readdirSync(folder).filter((f) => f.toLowerCase().endsWith('.dlx'));
  const serve: Connect.NextHandleFunction = (req, res) => {
    const name = decodeURIComponent((req.url ?? '').split('?')[0]).slice(1);
    if (name === 'index.json') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(list()));
    } else if (list().includes(name)) {
      res.setHeader('content-type', 'application/octet-stream');
      createReadStream(join(folder, name)).pipe(res);
    } else {
      res.statusCode = 404;
      res.end();
    }
  };
  return {
    name: 'local-dlx-examples',
    configureServer: (server) => void server.middlewares.use('/examples', serve),
    configurePreviewServer: (server) => void server.middlewares.use('/examples', serve),
  };
}

/**
 * The published build has no .dlx files, so the start screen used to ask for `examples/index.json`
 * and get a 404 in the console — a red line in the network tab of a finished product. The build now
 * writes an empty list itself: the request is answered, the block simply stays hidden.
 */
function emptyExamples(): Plugin {
  return {
    name: 'examples-index',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'examples/index.json', source: '[]' });
    },
  };
}

const network = { host: true, allowedHosts: ['.e2b.app'] };

/**
 * The build stamp goes into the app as «which build is on the screen» — the first question when a
 * customer reports something odd. The version itself is read from package.json in src/version.ts.
 */
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');

export default defineConfig({
  base: './',
  plugins: [react(), localExamples(), emptyExamples()],
  server: network,
  preview: network,
  define: {
    __APP_BUILD__: JSON.stringify(stamp),
  },
  build: { chunkSizeWarningLimit: 800 },
});
