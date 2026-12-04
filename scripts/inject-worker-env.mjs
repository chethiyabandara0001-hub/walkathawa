import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcWorkerPath = path.resolve(__dirname, '../public/_worker.js');
const distWorkerPath = path.resolve(__dirname, '../dist/_worker.js');

async function run() {
  try {
    const workerCode = await fs.readFile(srcWorkerPath, 'utf8');
    await fs.writeFile(distWorkerPath, workerCode, 'utf8');
    console.log('Copied standalone static worker to dist/_worker.js.');
  } catch (err) {
    console.warn('Skipping dist/_worker.js copy:', err.message);
  }
}

run();
