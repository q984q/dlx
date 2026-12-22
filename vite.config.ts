import { readdirSync, readFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readDlx } from './src/core/dlx.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

/** Проекты .dlx из корня репозитория попадают на стартовый экран уже разобранными. */
function examples(): Plugin {
  const id = 'virtual:examples';
  return {
    name: 'svetopole:examples',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(resolved) {
      if (resolved !== `\0${id}`) return;
      const items = readdirSync(root)
        .filter((file) => file.toLowerCase().endsWith('.dlx'))
        .sort((a, b) => b.localeCompare(a, 'ru'))
        .map((file) => ({ file, project: readDlx(new Uint8Array(readFileSync(root + file))).project }));
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(items))});`;
    },
  };
}

/** Кладёт сборку одним файлом в корень репозитория: его можно открыть двойным щелчком. */
function standaloneFile(): Plugin {
  return {
    name: 'svetopole:standalone',
    closeBundle: () => renameSync(`${root}dist/standalone/index.html`, `${root}svetopole.html`),
  };
}

/**
 * В режиме разработки собранная страница не отдаётся как есть: Vite правит HTML на лету.
 * Этот маршрут возвращает файл байт в байт, чтобы «Скачать .html для клиента» работало и в разработке.
 */
function clientTemplate(): Plugin {
  return {
    name: 'svetopole:client-template',
    configureServer(server) {
      server.middlewares.use('/client.html', (_req, res) => {
        try {
          res.setHeader('content-type', 'text/html; charset=utf-8');
          res.end(readFileSync(`${root}svetopole.html`));
        } catch {
          res.statusCode = 404;
          res.end('Соберите svetopole.html: npm run build:file');
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    base: './',
    // Обе сборки — одним файлом: страницу можно отдать клиенту как есть и открыть с диска.
    plugins: [react(), examples(), clientTemplate(), viteSingleFile(), ...(standalone ? [standaloneFile()] : [])],
    server: { host: true, allowedHosts: true, watch: { ignored: ['**/dist/**', '**/docs/**', '**/svetopole.html'] } },
    preview: { host: true, allowedHosts: true },
    // Сайт собирается в docs: эту папку отдаёт GitHub Pages, отдельная выкладка не нужна.
    build: { outDir: standalone ? 'dist/standalone' : 'docs', chunkSizeWarningLimit: 4000 },
  };
});
