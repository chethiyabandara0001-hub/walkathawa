import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRobotsTxt } from '../api/robots.js';
import {
  buildSitemapXmlFromDataset,
  fetchLiveFirestoreSitemapData,
} from '../api/sitemap.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.resolve(__dirname, '../public');
const dataFilePath = path.resolve(__dirname, '../src/data/prerenderedData.json');
const dataDir = path.dirname(dataFilePath);
const ORIGIN = 'https://walkathawa.com';

function escapeXml(unsafe) {
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function loadFirebaseConfig() {
  try {
    const raw = await fs.readFile(path.join(rootDir, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.projectId && parsed?.apiKey) return parsed;
  } catch {
    // ignore missing config
  }
  return null;
}

async function generateSeoDataAndSitemap() {
  // Keep project files free of hardcoded/baked-in stories.
  // All stories live exclusively in Firestore and are served dynamically by React & dist/_worker.js.
  const prerenderPayload = {
    generatedAt: new Date().toISOString(),
    categories: [],
    collections: [],
    posts: [],
  };
  await fs.mkdir(path.dirname(dataFilePath), { recursive: true });
  await fs.writeFile(dataFilePath, JSON.stringify(prerenderPayload, null, 2), 'utf8');

  // Attempt live Firestore fetch at build time to populate public/sitemap.xml with all live
  // story, category, collection, and paginated archive URLs (gracefully falls back to core pages + category hubs)
  let livePosts = [];
  let liveCategories = [];
  let liveCollections = [];

  try {
    const fbConfig = await loadFirebaseConfig();
    if (fbConfig) {
      const liveData = await fetchLiveFirestoreSitemapData(fbConfig);
      if (liveData) {
        const deletedSet = new Set(liveData.deletedPostIds || []);
        livePosts = (liveData.posts || []).filter(
          (p) => p && p.published !== false && !deletedSet.has(p.id)
        );
        liveCategories = liveData.categories || [];
        liveCollections = liveData.collections || [];
      }
    }
  } catch {
    // Graceful fallback when offline or rate-limited
  }

  const sitemapXml = buildSitemapXmlFromDataset({
    posts: livePosts,
    categories: liveCategories,
    collections: liveCollections,
    origin: ORIGIN,
    includeDefaultCategories: true,
  });

  const urlCount = (sitemapXml.match(/<url>/g) || []).length;

  await fs.mkdir(publicDir, { recursive: true });
  await fs.writeFile(path.join(publicDir, 'sitemap.xml'), sitemapXml, 'utf8');

  // Generate public/robots.txt
  const robots = buildRobotsTxt();
  await fs.writeFile(path.join(publicDir, 'robots.txt'), robots, 'utf8');

  // Legacy taxonomy slug redirects only (no hardcoded story redirects; stays well under Cloudflare's 2,000-rule limit)
  const staticRedirectPairs = new Map();
  const workerRedirectPairs = new Map();

  const addRedirectPair = (fromPath, toPath) => {
    const cleanFrom = String(fromPath || '').trim().replace(/\/+$/, '');
    const cleanTo = String(toPath || '').trim().replace(/\/+$/, '');
    if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return;
    workerRedirectPairs.set(cleanFrom, cleanTo);
    staticRedirectPairs.set(cleanFrom, cleanTo);
  };

  const LEGACY_CATEGORY_VARIANTS = {
    'iskole-mis': 'iskolee-mis',
    'mage-kalla': 'mage-kaaella',
  };
  for (const [oldSlug, newSlug] of Object.entries(LEGACY_CATEGORY_VARIANTS)) {
    addRedirectPair(`/categories/${oldSlug}`, `/categories/${newSlug}`);
    addRedirectPair(`/category/${oldSlug}`, `/categories/${newSlug}`);
  }
  const LEGACY_COLLECTION_VARIANTS = {
    amathithumee: 'aemathithumii',
    'nuwanige-sellam': 'nuwanigee-sellam',
    'mage-kalla': 'mage-kaaella',
    'wife-ge-nuwaraeliye-trip-eka': 'wife-ge-nuwaraeliyee-trip-eka',
  };
  for (const [oldSlug, newSlug] of Object.entries(LEGACY_COLLECTION_VARIANTS)) {
    addRedirectPair(`/collections/${oldSlug}`, `/collections/${newSlug}`);
    addRedirectPair(`/collection/${oldSlug}`, `/collections/${newSlug}`);
  }

  const workerRedirectsObj = {};
  for (const [from, to] of workerRedirectPairs.entries()) {
    workerRedirectsObj[from] = to;
  }
  await fs.writeFile(
    path.join(dataDir, 'legacyRedirects.json'),
    JSON.stringify(workerRedirectsObj, null, 2),
    'utf8'
  );

  const redirectLines = [
    '# 301 Redirects for legacy taxonomy URLs (dynamic story redirects handled by _worker.js)',
    ...Array.from(staticRedirectPairs.entries()).map(([from, to]) => `${from} ${to} 301`),
  ];
  await fs.writeFile(
    path.join(publicDir, '_redirects'),
    `${redirectLines.join('\n')}\n`,
    'utf8'
  );

  // Clean base public/rss.xml (dist/_worker.js serves live Firestore stories at runtime)
  const rssLastBuild = new Date().toUTCString();
  const rssItemsXml = livePosts
    .slice(0, 50)
    .map((p) => {
      const link = `${ORIGIN}/posts/${p.slug}`;
      const pubDate = p.createdAt ? new Date(p.createdAt).toUTCString() : rssLastBuild;
      const catTag = p.category ? `\n      <category>${escapeXml(p.category)}</category>` : '';
      return `    <item>
      <title>${escapeXml(p.title || p.slug)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(p.title || p.slug)}</description>${catTag}
    </item>`;
    })
    .join('\n');

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Wal Kathawa – Sinhala Wal Katha &amp; Wela Katha</title>
    <link>${ORIGIN}/</link>
    <description>දිනපතා අලුත් වන සිංහල වල් කතා සහ වැල කතා. Latest Sinhala Wal Katha stories on Wal Kathawa.</description>
    <language>si-LK</language>
    <lastBuildDate>${escapeXml(rssLastBuild)}</lastBuildDate>
    <atom:link href="${ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />${
      rssItemsXml ? `\n${rssItemsXml}` : ''
    }
  </channel>
</rss>`;
  await fs.writeFile(path.join(publicDir, 'rss.xml'), rssXml, 'utf8');

  console.log(
    `Prepared SEO files (sitemap.xml: ${urlCount} URLs including ${livePosts.length} live stories, rss.xml, robots.txt, _redirects: ${staticRedirectPairs.size} rules).`
  );
}

generateSeoDataAndSitemap()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Failed to generate SEO data and sitemap:', err);
    process.exit(0);
  });
