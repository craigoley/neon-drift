import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { offlineFiles } from './src/offline/files.ts';

function offlineWorker(): Plugin {
  return {
    name: 'neon-drift-offline',
    apply: 'build',
    async writeBundle(options, bundle) {
      const outDir = options.dir ?? 'dist';
      const files = JSON.stringify(offlineFiles(Object.keys(bundle)));
      const [html, worker] = await Promise.all([
        readFile(join(outDir, 'index.html'), 'utf8'),
        readFile(new URL('./src/offline/sw.js', import.meta.url), 'utf8'),
      ]);
      const version = createHash('sha256').update(JSON.stringify([files, html, worker])).digest('hex').slice(0, 16);
      await writeFile(join(outDir, 'sw.js'), [
        `self.OFFLINE_VERSION = ${JSON.stringify(version)};`,
        `self.OFFLINE_FILES = ${files};`,
        worker,
      ].join('\n'));
    },
  };
}

export default defineConfig({ plugins: [offlineWorker()] });
