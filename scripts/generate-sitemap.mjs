import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRobotsTxt } from '../api/robots.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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

function renderUrlsetXml(entries) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map(
    (item) => `  <url>
    <loc>${escapeXml(item.loc)}</loc>
    <lastmod>${escapeXml(item.lastmod)}</lastmod>
    <changefreq>${item.changefreq}</changefreq>
    <priority>${item.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;
}

async function generateSeoDataAndSitemap() {
  const defaultStaticLastmod = '2026-11-28';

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

  const staticEntries = [
    { loc: `${ORIGIN}/`, lastmod: defaultStaticLastmod, changefreq: 'daily', priority: '1.0' },
    { loc: `${ORIGIN}/posts`, lastmod: defaultStaticLastmod, changefreq: 'daily', priority: '0.9' },
    { loc: `${ORIGIN}/categories`, lastmod: defaultStaticLastmod, changefreq: 'daily', priority: '0.8' },
    { loc: `${ORIGIN}/collections`, lastmod: defaultStaticLastmod, changefreq: 'daily', priority: '0.8' },
    { loc: `${ORIGIN}/about`, lastmod: defaultStaticLastmod, changefreq: 'monthly', priority: '0.5' },
    { loc: `${ORIGIN}/contact`, lastmod: defaultStaticLastmod, changefreq: 'monthly', priority: '0.5' },
    { loc: `${ORIGIN}/privacy-policy`, lastmod: defaultStaticLastmod, changefreq: 'monthly', priority: '0.4' },
    {
      loc: `${ORIGIN}/terms-and-conditions`,
      lastmod: defaultStaticLastmod,
      changefreq: 'monthly',
      priority: '0.4',
    },
  ];

  // Base static sitemap.xml (dist/_worker.js dynamically merges all published Firestore stories at runtime)
  await fs.mkdir(publicDir, { recursive: true });
  await fs.writeFile(
    path.join(publicDir, 'sitemap.xml'),
    renderUrlsetXml(staticEntries),
    'utf8'
  );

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
  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Wal Kathawa – Sinhala Wal Katha &amp; Wela Katha</title>
    <link>${ORIGIN}/</link>
    <description>දිනපතා අලුත් වන සිංහල වල් කතා සහ වැල කතා. Latest Sinhala Wal Katha stories on Wal Kathawa.</description>
    <language>si-LK</language>
    <lastBuildDate>${escapeXml(rssLastBuild)}</lastBuildDate>
    <atom:link href="${ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />
  </channel>
</rss>`;
  await fs.writeFile(path.join(publicDir, 'rss.xml'), rssXml, 'utf8');

  console.log(
    `Prepared clean static SEO files (0 baked-in stories, sitemap.xml: ${staticEntries.length} core URLs, rss.xml, robots.txt, _redirects: ${staticRedirectPairs.size} rules).`
  );
}

generateSeoDataAndSitemap()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Failed to generate SEO data and sitemap:', err);
    process.exit(0);
  });
