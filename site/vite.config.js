import { defineConfig } from 'vite';
import fs from 'node:fs';
const pages = Object.fromEntries(['', 'he/'].flatMap((l) => ['index', 'stand', 'setup'].map((n) => [`${l}${n}`, `${l}${n}.html`])).filter(([, f]) => fs.existsSync(f)));
export default defineConfig({ base: './', build: { target: 'es2022', rollupOptions: { input: Object.keys(pages).length ? pages : undefined } }, worker: { format: 'es' }, server: { port: 5188, strictPort: true, host: '127.0.0.1' } });
