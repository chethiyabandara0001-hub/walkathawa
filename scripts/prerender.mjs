import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.resolve(rootDir, 'dist');
const tempDir = path.resolve(rootDir, '.ssr-temp');

async function prerenderRootShell() {
  const indexHtmlPath = path.join(distDir, 'index.html');
  const templateHtml = await fs.readFile(indexHtmlPath, 'utf8');

  await fs.rm(tempDir, { recursive: true, force: true });
  await fs.mkdir(tempDir, { recursive: true });

  const ssrEntryOut = path.join(tempDir, 'entry-server.mjs');

  try {
    await esbuild({
      entryPoints: [path.resolve(rootDir, 'src/entry-server.tsx')],
      outfile: ssrEntryOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      packages: 'external',
      jsx: 'automatic',
      target: 'node20',
      logLevel: 'silent',
    });

    const serverModule = await import(`${pathToFileURL(ssrEntryOut).href}?t=${Date.now()}`);
    const appHtml = serverModule.renderRouteHtml('/');

    const finalHtml = templateHtml.replace(
      '<div id="root"></div>',
      `<div id="root">${appHtml}</div>`
    );

    await fs.writeFile(indexHtmlPath, finalHtml, 'utf8');
    console.log('Prerendered standalone UI shell to dist/index.html.');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

prerenderRootShell().catch((err) => {
  console.error('Prerender failed:', err);
  process.exit(1);
});
