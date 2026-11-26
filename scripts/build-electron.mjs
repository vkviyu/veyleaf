import { build } from 'esbuild';

export async function buildElectron() {
  await build({
    entryPoints: { main: 'apps/desktop/main/main.ts', preload: 'apps/desktop/preload/preload.ts' },
    outdir: 'dist/electron',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    sourcemap: true,
  });
}
await buildElectron();
