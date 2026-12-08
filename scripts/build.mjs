import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await build({
  entryPoints: { app: 'src/app.jsx' },
  outdir: 'dist', bundle: true, minify: true,
  platform: 'browser', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }
});
await copyFile('src/index.html', 'dist/index.html');
await copyFile('assets/icon.png', 'dist/icon.png');
