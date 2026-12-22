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

export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    base: './',
    plugins: [react(), examples(), ...(standalone ? [viteSingleFile(), standaloneFile()] : [])],
    server: { host: true, allowedHosts: true, watch: { ignored: ['**/dist/**', '**/svetopole.html'] } },
    preview: { host: true, allowedHosts: true },
    build: { outDir: standalone ? 'dist/standalone' : 'dist/site', chunkSizeWarningLimit: 900 },
  };
});
