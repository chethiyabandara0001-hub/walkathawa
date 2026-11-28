import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcWorkerPath = path.resolve(__dirname, '../public/_worker.js');
const distWorkerPath = path.resolve(__dirname, '../dist/_worker.js');
const redirectsFilePath = path.resolve(__dirname, '../public/_redirects');
const legacyRedirectsJsonPath = path.resolve(__dirname, '../src/data/legacyRedirects.json');
const prerenderedDataPath = path.resolve(__dirname, '../src/data/prerenderedData.json');

async function run() {
  try {
    let workerCode = await fs.readFile(srcWorkerPath, 'utf8');

    // 1. Parse 301 redirect rules from src/data/legacyRedirects.json (full map) or public/_redirects fallback and inject into dist/_worker.js
    try {
      const redirects = {};
      let loadedFromJson = false;

      try {
        const rawJson = await fs.readFile(legacyRedirectsJsonPath, 'utf8');
        const parsedMap = JSON.parse(rawJson);
        if (parsedMap && typeof parsedMap === 'object') {
          for (const [fromPath, toPath] of Object.entries(parsedMap)) {
            if (typeof fromPath === 'string' && typeof toPath === 'string') {
              redirects[fromPath] = toPath;
              try {
                redirects[decodeURIComponent(fromPath)] = toPath;
              } catch {
                // ignore decode error
              }
            }
          }
          loadedFromJson = true;
        }
      } catch {
        // fallback to public/_redirects below
      }

      if (!loadedFromJson) {
        const rawRedirects = await fs.readFile(redirectsFilePath, 'utf8');
        for (const line of rawRedirects.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const parts = trimmed.split(/\s+/);
          if (parts.length >= 2) {
            const fromPath = parts[0];
            const toPath = parts[1];
            redirects[fromPath] = toPath;
            try {
              redirects[decodeURIComponent(fromPath)] = toPath;
            } catch {
              // ignore decode error
            }
          }
        }
      }

      workerCode = workerCode.replace(
        'const LEGACY_REDIRECTS = {};',
        `const LEGACY_REDIRECTS = ${JSON.stringify(redirects)};`
      );
    } catch (e) {
      console.warn('Could not inject legacy redirects into worker:', e.message);
    }

    // 2. Inject public Firebase config from firebase-applet-config.json for live Firestore edge sitemap, SSR & SEO keywords
    try {
      const fbConfigPath = path.resolve(__dirname, '../firebase-applet-config.json');
      const rawFb = await fs.readFile(fbConfigPath, 'utf8');
      const fbJson = JSON.parse(rawFb);
      const publicFbConfig = {
        projectId: String(fbJson.projectId || '').trim(),
        apiKey: String(fbJson.apiKey || '').trim(),
        firestoreDatabaseId: String(fbJson.firestoreDatabaseId || '(default)').trim(),
      };
      if (publicFbConfig.projectId && publicFbConfig.apiKey) {
        workerCode = workerCode.replace(
          'const FIREBASE_PUBLIC_CONFIG = {};',
          `const FIREBASE_PUBLIC_CONFIG = ${JSON.stringify(publicFbConfig)};`
        );
      }
    } catch (e) {
      console.warn('Could not inject Firebase config into worker:', e.message);
    }

    // 3. Inject lightweight static archive index (metadata only, no story body) for dynamic sitemap merging
    try {
      const rawData = await fs.readFile(prerenderedDataPath, 'utf8');
      const parsed = JSON.parse(rawData);
      const lightweightIndex = {
        categories: Array.isArray(parsed.categories) ? parsed.categories : [],
        collections: Array.isArray(parsed.collections) ? parsed.collections : [],
        posts: Array.isArray(parsed.posts)
          ? parsed.posts
              .filter((p) => p && p.published !== false && p.slug)
              .map((p) => ({
                id: String(p.id || ''),
                slug: String(p.slug || ''),
                ...(p.canonicalSlug ? { canonicalSlug: String(p.canonicalSlug) } : {}),
                category: String(p.category || ''),
                collection: String(p.collection || ''),
                published: true,
                createdAt: p.createdAt || '',
                updatedAt: p.updatedAt || p.createdAt || '',
              }))
          : [],
      };
      workerCode = workerCode.replace(
        'const STATIC_ARCHIVE_INDEX = { categories: [], collections: [], posts: [] };',
        `const STATIC_ARCHIVE_INDEX = ${JSON.stringify(lightweightIndex)};`
      );
    } catch (e) {
      console.warn('Could not inject static archive index into worker:', e.message);
    }

    // 4. Inject Cloudflare Pages R2 environment variables if present
    if (process.env.CF_PAGES || process.env.CLOUDFLARE_ACCOUNT_ID || process.env.CI) {
      const fallbackEnv = {
        R2_ACCOUNT_ID: (process.env.R2_ACCOUNT_ID || '').trim(),
        R2_ACCESS_KEY_ID: (process.env.R2_ACCESS_KEY_ID || '').trim(),
        R2_SECRET_ACCESS_KEY: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
        R2_BUCKET_NAME: (process.env.R2_BUCKET_NAME || '').trim(),
        R2_PUBLIC_URL: (process.env.R2_PUBLIC_URL || '').trim(),
      };

      workerCode = workerCode.replace(
        'function getR2Config(env = {}) {',
        `const BUILD_ENV = ${JSON.stringify(fallbackEnv)};\nfunction getR2Config(rawEnv = {}) {\n  const env = { ...BUILD_ENV, ...rawEnv };`
      );
    }

    await fs.writeFile(distWorkerPath, workerCode, 'utf8');
    console.log(
      'Configured dist/_worker.js with 301 redirects and archive index.'
    );
  } catch (err) {
    console.warn('Skipping dist/_worker.js post-build step:', err.message);
  }
}

run();
