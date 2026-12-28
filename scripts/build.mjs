import { rm } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('public/build', { recursive: true, force: true });
await build({
  entryPoints: ['src/web/app.ts'],
  outdir: 'public/build',
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: false,
  legalComments: 'linked',
});
