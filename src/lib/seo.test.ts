import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  SITE_ORIGIN,
  normalizeCanonicalUrl,
  truncateSinhalaDescription,
  buildStoryMetaDescription,
  parseSeoKeywordsInput,
  buildSiteWideJsonLd,
  buildBlogPostingJsonLd,
} from './seo.ts';
import {
  getTaxonomySlug,
  toRomanizedSlug,
  isOpaqueOrLegacySlug,
  LEGACY_CATEGORY_SLUG_REDIRECTS,
  LEGACY_COLLECTION_SLUG_REDIRECTS,
} from './slugs.ts';
import {
  buildSitemapXml,
  invalidateSitemapCache,
  getTaxonomySlug as sitemapGetTaxonomySlug,
} from '../../api/sitemap.js';
import { buildRobotsTxt } from '../../api/robots.js';

const rootDir = path.resolve(import.meta.dirname, '../..');

test('SITE_ORIGIN and normalizeCanonicalUrl enforce https://walkathawa.com without trailing slashes and preserve valid ?page=N', () => {
  assert.equal(SITE_ORIGIN, 'https://walkathawa.com');
  assert.equal(normalizeCanonicalUrl('/'), 'https://walkathawa.com/');
  assert.equal(normalizeCanonicalUrl(''), 'https://walkathawa.com/');
  assert.equal(
    normalizeCanonicalUrl('/posts/sample-story/'),
    'https://walkathawa.com/posts/sample-story'
  );
  assert.equal(
    normalizeCanonicalUrl('https://www.walkathawa.site/posts/sample-story/'),
    'https://walkathawa.com/posts/sample-story'
  );
  assert.equal(
    normalizeCanonicalUrl('https://www.walkathawa.com/categories/akka-malli/?page=2'),
    'https://walkathawa.com/categories/akka-malli'
  );
  assert.equal(
    normalizeCanonicalUrl('/posts?page=2'),
    'https://walkathawa.com/posts?page=2'
  );
  assert.equal(
    normalizeCanonicalUrl('/?page=3'),
    'https://walkathawa.com/?page=3'
  );
  assert.equal(
    normalizeCanonicalUrl('/posts?page=1'),
    'https://walkathawa.com/posts'
  );
});

test('isOpaqueOrLegacySlug and toRomanizedSlug normalize legacy hash-suffixed slugs to clean romanized slugs', () => {
  assert.equal(isOpaqueOrLegacySlug('story-2-6m7qr'), true);
  assert.equal(isOpaqueOrLegacySlug('story-1-7v090'), true);
  assert.equal(isOpaqueOrLegacySlug('1-817e'), true);
  assert.equal(isOpaqueOrLegacySlug('story-1773784601606-0'), true);
  assert.equal(isOpaqueOrLegacySlug('aluth-kathawa-2'), false);
  assert.equal(isOpaqueOrLegacySlug('sample-story'), false);

  assert.equal(toRomanizedSlug('අලුත් කතාව 2'), 'aluth-kathawa-2');
  assert.equal(toRomanizedSlug('අලුත් කතාව 1'), 'aluth-kathawa-1');
});

test('Project files contain zero hardcoded static stories and description builders stay <= 155 UTF-16 chars', async () => {
  const raw = await fs.readFile(
    path.join(rootDir, 'src/data/prerenderedData.json'),
    'utf8'
  );
  const data = JSON.parse(raw);
  assert.ok(Array.isArray(data.posts));
  assert.equal(data.posts.length, 0, 'Project files must not contain hardcoded static stories');
  assert.equal(data.categories.length, 0);
  assert.equal(data.collections.length, 0);

  const samplePost = {
    title: 'අම්මාගේ ආදරය',
    excerpt: 'මෙය සිංහල කතාවකි. '.repeat(20),
    content: 'දීර්ඝ විස්තරය මෙහි ඇත.',
    category: 'අම්ම පුතා',
  };
  const desc = buildStoryMetaDescription(samplePost);
  assert.ok(desc.length > 20 && desc.length <= 155);

  const longInput = 'අම්මාගේ ආදරය සහ පවුලේ රහස් කතා '.repeat(12);
  const truncated = truncateSinhalaDescription(longInput, 155);
  assert.ok(truncated.length <= 155, `Expected <=155 chars, got ${truncated.length}`);
  assert.ok(truncated.endsWith('…'));
});

test('Slug parity holds between src/lib/slugs.ts and api/sitemap.js across Sinhala categories and long collection names', () => {
  const sampleTaxonomies = [
    'අම්ම පුතා',
    'වයිෆ් හෝ GF',
    'සහෝදර/සහෝදරී',
    'තාත්ත දුව',
    'පවුලේ අන් අය සමග',
    'සම ලිංගික',
    'වැඩිමහල් බාල',
    'වෙනත්',
    'මාගේ ඉතා දීර්ඝ සිංහල කතා එකතුව නවතම කොටස් සමග සම්පූර්ණ විස්තරය',
  ];

  for (const label of sampleTaxonomies) {
    assert.equal(
      getTaxonomySlug(label),
      sitemapGetTaxonomySlug(label),
      `Taxonomy slug mismatch for "${label}"`
    );
  }

  assert.equal(LEGACY_CATEGORY_SLUG_REDIRECTS['iskole-mis'], 'iskolee-mis');
  assert.equal(LEGACY_CATEGORY_SLUG_REDIRECTS['mage-kalla'], 'mage-kaaella');
  assert.equal(LEGACY_COLLECTION_SLUG_REDIRECTS['amathithumee'], 'aemathithumii');
  assert.equal(LEGACY_COLLECTION_SLUG_REDIRECTS['nuwanige-sellam'], 'nuwanigee-sellam');
  assert.equal(
    LEGACY_COLLECTION_SLUG_REDIRECTS['wife-ge-nuwaraeliye-trip-eka'],
    'wife-ge-nuwaraeliyee-trip-eka'
  );
});

test('robots.txt references https://walkathawa.com/sitemap.xml, explicitly allows Googlebot, and does not block /?s=', () => {
  const txt = buildRobotsTxt();
  assert.match(txt, /Sitemap:\s*https:\/\/walkathawa\.com\/sitemap\.xml/);
  assert.doesNotMatch(txt, /walkathawa\.site/);
  assert.match(txt, /User-agent:\s*Googlebot/i);
  assert.match(txt, /User-agent:\s*Google-InspectionTool/i);
  assert.match(txt, /Allow:\s*\//);
  assert.match(txt, /Disallow:\s*\/admin/);
  assert.doesNotMatch(txt, /Disallow:\s*\/\?s=/);
});

test('Dynamic Firestore sitemap sync includes newly published stories and excludes unpublished/deleted stories', async () => {
  invalidateSitemapCache();

  const mockFetch = async (url: string) => {
    if (url.includes('/documents/posts')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          documents: [
            {
              name: 'projects/test/databases/(default)/documents/posts/aluth-kathawa-2026',
              fields: {
                title: { stringValue: 'අලුත් කතාව 2026' },
                slug: { stringValue: 'aluth-kathawa-2026' },
                category: { stringValue: 'අම්ම පුතා' },
                collection: { stringValue: '' },
                published: { booleanValue: true },
                createdAt: { timestampValue: '2026-11-18T10:00:00.000Z' },
                updatedAt: { timestampValue: '2026-11-19T12:00:00.000Z' },
              },
            },
            {
              name: 'projects/test/databases/(default)/documents/posts/draft-secret-story',
              fields: {
                title: { stringValue: 'Draft Story' },
                slug: { stringValue: 'draft-secret-story' },
                category: { stringValue: 'වෙනත්' },
                published: { booleanValue: false },
                createdAt: { timestampValue: '2026-11-19T12:00:00.000Z' },
                updatedAt: { timestampValue: '2026-11-19T12:00:00.000Z' },
              },
            },
          ],
        }),
      };
    }
    if (url.includes('/documents/settings/taxonomy')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          fields: {
            categories: { arrayValue: { values: [{ stringValue: 'අම්ම පුතා' }] } },
            collections: { arrayValue: { values: [] } },
            deletedPostIds: { arrayValue: { values: [{ stringValue: 'story-deleted-id' }] } },
            initialArchiveSeeded: { booleanValue: true },
          },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const xml = await buildSitemapXml({
    fetchFn: mockFetch as unknown as typeof fetch,
    bypassCache: true,
    firebaseConfig: {
      projectId: 'test-project',
      apiKey: 'test-api-key',
      firestoreDatabaseId: '(default)',
    },
  });

  assert.ok(xml.includes('<loc>https://walkathawa.com/</loc>'));
  assert.ok(xml.includes('<loc>https://walkathawa.com/posts/aluth-kathawa-2026</loc>'));
  assert.ok(xml.includes('<lastmod>2026-11-19</lastmod>'));
  assert.ok(!xml.includes('draft-secret-story'), 'Unpublished draft must not be in sitemap');
  assert.ok(!xml.includes('/admin'), 'Admin route must not be in sitemap');
  assert.ok(!xml.includes('walkathawa.site'), 'No .site URLs allowed in sitemap');
  invalidateSitemapCache();
});

test('Compiled Cloudflare Worker (dist/_worker.js) handles redirects, flat HTML 200s, dynamic sitemap, dynamic SSR, and 404s', async () => {
  const distDir = path.join(rootDir, 'dist');
  const workerPath = path.join(distDir, '_worker.js');

  let workerExists = true;
  try {
    await fs.access(workerPath);
  } catch {
    workerExists = false;
  }
  if (!workerExists) {
    return; // Skip if dist/ has not been built yet
  }

  const workerMod = await import(pathToFileURL(workerPath).href);
  const worker = workerMod.default;

  const mockAssets = {
    async fetch(req: Request) {
      const u = new URL(req.url);
      const rel = u.pathname.replace(/^\/+/, '');
      const fullPath = path.join(distDir, rel);
      try {
        const body = await fs.readFile(fullPath);
        const ct = fullPath.endsWith('.xml')
          ? 'application/xml; charset=utf-8'
          : fullPath.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : 'application/octet-stream';
        return new Response(body, { status: 200, headers: { 'Content-Type': ct } });
      } catch {
        return new Response('Not Found', { status: 404 });
      }
    },
  };

  const mockFirestoreFetch = async (url: string, init?: RequestInit) => {
    if (url.includes(':runQuery')) {
      const bodyObj = init?.body ? JSON.parse(String(init.body)) : {};
      assert.equal(
        bodyObj?.structuredQuery?.select,
        undefined,
        'Firestore runQuery must NOT send select projection with where filter (requires composite index)'
      );
      const bodyStr = JSON.stringify(bodyObj);
      if (bodyStr.includes('nonexistent-story-does-not-exist')) {
        return new Response(JSON.stringify([{ readTime: '2026-11-28T00:00:00Z' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify([
          {
            document: {
              name: 'projects/test/databases/(default)/documents/posts/live-new-story',
              fields: {
                title: { stringValue: 'නව සිංහල කතාව' },
                slug: { stringValue: 'live-new-story' },
                category: { stringValue: 'අම්ම පුතා' },
                collection: { stringValue: 'රහස් කතා' },
                published: { booleanValue: true },
                createdAt: { timestampValue: '2026-11-19T08:00:00.000Z' },
                updatedAt: { timestampValue: '2026-11-19T08:00:00.000Z' },
              },
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/documents/posts/live-new-story')) {
      return new Response(
        JSON.stringify({
          name: 'projects/test/databases/(default)/documents/posts/live-new-story',
          fields: {
            title: { stringValue: 'නව සිංහල කතාව' },
            slug: { stringValue: 'live-new-story' },
            excerpt: { stringValue: 'මෙය අලුතින් පළ කළ සිංහල කතාවකි.' },
            content: { stringValue: 'පළමු ඡේදය මෙහි ඇත.\n\nදෙවන ඡේදය මෙහි ඇත.' },
            category: { stringValue: 'අම්ම පුතා' },
            published: { booleanValue: true },
            createdAt: { timestampValue: '2026-11-19T08:00:00.000Z' },
            updatedAt: { timestampValue: '2026-11-19T08:00:00.000Z' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/documents/posts?')) {
      return new Response(
        JSON.stringify({
          documents: [
            {
              name: 'projects/test/databases/(default)/documents/posts/live-new-story',
              fields: {
                title: { stringValue: 'නව සිංහල කතාව' },
                slug: { stringValue: 'live-new-story' },
                category: { stringValue: 'අම්ම පුතා' },
                published: { booleanValue: true },
                createdAt: { timestampValue: '2026-11-19T08:00:00.000Z' },
                updatedAt: { timestampValue: '2026-11-19T08:00:00.000Z' },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/documents/settings/seo')) {
      return new Response(
        JSON.stringify({
          name: 'projects/test/databases/(default)/documents/settings/seo',
          fields: {
            seoKeywords: {
              arrayValue: {
                values: [
                  { stringValue: 'wal katha' },
                  { stringValue: 'sinhala wal katha' },
                  { stringValue: 'සිංහල වල් කතා' },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
  };

  const env = {
    ASSETS: mockAssets,
    FETCH_FN: mockFirestoreFetch,
    FIREBASE_PROJECT_ID: 'test-project',
    FIREBASE_API_KEY: 'test-api-key',
    FIREBASE_DATABASE_ID: '(default)',
  };

  // 1. Old .site domain 1-to-1 single-hop 301 redirects
  const rSiteRoot = await worker.fetch(new Request('https://www.walkathawa.site/'), env);
  assert.equal(rSiteRoot.status, 301);
  assert.equal(rSiteRoot.headers.get('location'), 'https://walkathawa.com/');

  const rSiteStory = await worker.fetch(
    new Request('https://www.walkathawa.site/posts/live-new-story/'),
    env
  );
  assert.equal(rSiteStory.status, 301);
  assert.equal(
    rSiteStory.headers.get('location'),
    'https://walkathawa.com/posts/live-new-story'
  );

  const rSiteLegacyCat = await worker.fetch(
    new Request('https://walkathawa.site/categories/iskole-mis/'),
    env
  );
  assert.equal(rSiteLegacyCat.status, 301);
  assert.equal(
    rSiteLegacyCat.headers.get('location'),
    'https://walkathawa.com/categories/iskolee-mis'
  );

  // 2. Trailing slash, .html, legacy ?s=, singular routes, and ?page=1 301 redirects
  const redirectCases: Array<[string, string]> = [
    ['https://walkathawa.com/posts/live-new-story/', 'https://walkathawa.com/posts/live-new-story'],
    ['https://walkathawa.com/index.html', 'https://walkathawa.com/'],
    ['https://walkathawa.com/posts/live-new-story.html', 'https://walkathawa.com/posts/live-new-story'],
    ['https://walkathawa.com/?s=katha', 'https://walkathawa.com/search?q=katha'],
    ['https://walkathawa.com/category/iskole-mis', 'https://walkathawa.com/categories/iskolee-mis'],
    ['https://walkathawa.com/collection/amathithumee', 'https://walkathawa.com/collections/aemathithumii'],
    ['https://walkathawa.com/posts?page=1', 'https://walkathawa.com/posts'],
    ['https://walkathawa.com/?page=1', 'https://walkathawa.com/'],
    ['https://walkathawa.com/posts/live-new-story?fbclid=123', 'https://walkathawa.com/posts/live-new-story'],
    ['http://walkathawa.com/posts/live-new-story', 'https://walkathawa.com/posts/live-new-story'],
    ['https://walkathawa.com/Posts/Live-New-Story', 'https://walkathawa.com/posts/live-new-story'],
  ];

  for (const [srcUrl, expectedDest] of redirectCases) {
    const r = await worker.fetch(new Request(srcUrl), env);
    assert.equal(r.status, 301, `Expected 301 for ${srcUrl}, got ${r.status}`);
    assert.equal(r.headers.get('location'), expectedDest, `Mismatch redirect for ${srcUrl}`);
  }

  // 3. Direct 200 OK on core canonical flat-HTML pages
  const googlebotHeaders = {
    'User-Agent':
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  };
  const humanChromeHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  };

  for (const route of [
    '/',
    '/posts',
    '/categories',
    '/collections',
    '/about',
    '/contact',
    '/privacy-policy',
    '/terms-and-conditions',
    '/search',
  ]) {
    const botResp = await worker.fetch(
      new Request(`https://walkathawa.com${route}`, { headers: googlebotHeaders }),
      env
    );
    assert.equal(botResp.status, 200, `Expected 200 for ${route}, got ${botResp.status}`);
    const botHtml = await botResp.text();
    const expectedCanonical = `https://walkathawa.com${route}`;
    assert.ok(
      botHtml.includes(`<link rel="canonical" href="${expectedCanonical}"`),
      `Missing exact canonical ${expectedCanonical} on ${route}`
    );
    if (route === '/') {
      assert.ok(
        botHtml.includes(
          '<meta name="6a97888e-site-verification" content="089fadaa5d83b12536442cc36fe86f96"'
        ),
        'Missing 6a97888e-site-verification meta tag on homepage'
      );
    }
    assert.match(botHtml, /<h1[\s>]/i, `Missing <h1> on ${route}`);
    assert.ok(!botHtml.includes('6113000'), `Ad zone 6113000 must be removed on ${route}`);
    assert.ok(!botHtml.includes('6113002'), `Ad zone 6113002 must be removed on ${route}`);
    assert.ok(!botHtml.includes('6114984'), `VAST ad zone 6114984 must be removed on ${route}`);
    assert.ok(!botHtml.includes('a.pemsrv.com'), `Ad host a.pemsrv.com must be removed on ${route}`);
    assert.ok(!botHtml.includes('a.magsrv.com'), `Ad host a.magsrv.com must be removed on ${route}`);
    assert.doesNotMatch(botHtml, /popunder-swap\.js/i);
    assert.doesNotMatch(botHtml, /Page Not Found — පිටුව හමු නොවීය/);
  }

  // 4. Newly published Firestore story dynamically SSR'd with HTTP 200
  const rDynamicBot = await worker.fetch(
    new Request('https://walkathawa.com/posts/live-new-story', {
      headers: googlebotHeaders,
    }),
    env
  );
  assert.equal(rDynamicBot.status, 200);
  const dynamicHtml = await rDynamicBot.text();
  assert.ok(dynamicHtml.includes('<h1>නව සිංහල කතාව</h1>'));
  assert.ok(
    dynamicHtml.includes('<link rel="canonical" href="https://walkathawa.com/posts/live-new-story"')
  );
  assert.ok(dynamicHtml.includes('පළමු ඡේදය මෙහි ඇත.'));
  assert.ok(
    dynamicHtml.includes(
      '<meta name="keywords" content="wal katha, sinhala wal katha, සිංහල වල් කතා" />'
    ),
    'Dynamic SSR story HTML must include live Firestore /settings/seo meta keywords'
  );
  assert.ok(
    dynamicHtml.includes('"keywords":"wal katha, sinhala wal katha, සිංහල වල් කතා"'),
    'Dynamic SSR story JSON-LD must include live Firestore /settings/seo keywords'
  );
  assert.ok(
    !dynamicHtml.includes('6113000') && !dynamicHtml.includes('6113002'),
    'Dynamic SSR story page must not contain any ad scripts'
  );

  // 5. Nonexistent story returns genuine HTTP 404
  const r404 = await worker.fetch(
    new Request('https://walkathawa.com/posts/nonexistent-story-does-not-exist', {
      headers: humanChromeHeaders,
    }),
    env
  );
  assert.equal(r404.status, 404);
  assert.equal(r404.headers.get('x-robots-tag'), 'noindex, follow');

  // 6. robots.txt, rss.xml, IndexNow key & dynamic sitemap.xml
  const rRobots = await worker.fetch(new Request('https://walkathawa.com/robots.txt'), env);
  assert.equal(rRobots.status, 200);
  assert.ok((await rRobots.text()).includes('Sitemap: https://walkathawa.com/sitemap.xml'));

  const rRss = await worker.fetch(new Request('https://walkathawa.com/rss.xml'), env);
  assert.equal(rRss.status, 200);
  assert.match(rRss.headers.get('content-type') || '', /application\/rss\+xml/);
  const rssXml = await rRss.text();
  assert.ok(rssXml.includes('<rss version="2.0"'));

  const rKey = await worker.fetch(
    new Request('https://walkathawa.com/7c9e4b2a1f8d6035e2c4a9b18f3d5a72.txt'),
    env
  );
  assert.equal(rKey.status, 200);
  assert.equal((await rKey.text()).trim(), '7c9e4b2a1f8d6035e2c4a9b18f3d5a72');

  const rSitemap = await worker.fetch(new Request('https://walkathawa.com/sitemap.xml'), env);
  assert.equal(rSitemap.status, 200);
  assert.match(rSitemap.headers.get('content-type') || '', /application\/xml/);
  const sitemapXml = await rSitemap.text();
  for (const expectedLoc of [
    'https://walkathawa.com/',
    'https://walkathawa.com/posts',
    'https://walkathawa.com/categories',
    'https://walkathawa.com/collections',
    'https://walkathawa.com/about',
    'https://walkathawa.com/contact',
    'https://walkathawa.com/privacy-policy',
    'https://walkathawa.com/terms-and-conditions',
    'https://walkathawa.com/categories/amma-putha',
    'https://walkathawa.com/categories/wife-ho-gf',
    'https://walkathawa.com/categories/sahodara-sahodari',
    'https://walkathawa.com/categories/thaththa-duwa',
    'https://walkathawa.com/categories/pawule-an-aya-samaga',
    'https://walkathawa.com/categories/sama-lingika',
    'https://walkathawa.com/categories/wadimahal-bala',
    'https://walkathawa.com/categories/wenath',
    'https://walkathawa.com/posts/live-new-story',
  ]) {
    assert.ok(
      sitemapXml.includes(`<loc>${expectedLoc}</loc>`),
      `Missing expected sitemap URL: ${expectedLoc}`
    );
  }
  assert.ok(!sitemapXml.includes('walkathawa.site'));
  assert.ok(!sitemapXml.includes('/admin'));
  assert.ok(!sitemapXml.includes('/search'));

  const rSitemapIndex = await worker.fetch(
    new Request('https://walkathawa.com/sitemap_index.xml'),
    env
  );
  assert.equal(rSitemapIndex.status, 301);
  assert.equal(rSitemapIndex.headers.get('location'), 'https://walkathawa.com/sitemap.xml');

  // 7. Sitemap revalidation webhook, IndexNow push & /admin noindex
  const rReval = await worker.fetch(
    new Request('https://walkathawa.com/api/sitemap-revalidate', { method: 'POST' }),
    env
  );
  assert.equal(rReval.status, 200);

  let indexNowPayload: any = null;
  const rIndexNow = await worker.fetch(
    new Request('https://walkathawa.com/api/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        urls: ['https://walkathawa.com/posts/live-new-story', 'https://walkathawa.com/admin'],
      }),
    }),
    {
      ...env,
      FETCH_FN: async (_u: string, opts?: any) => {
        indexNowPayload = JSON.parse(opts?.body || '{}');
        return new Response('', { status: 200 });
      },
    }
  );
  assert.equal(rIndexNow.status, 200);
  assert.equal(indexNowPayload.host, 'walkathawa.com');
  assert.deepEqual(indexNowPayload.urlList, ['https://walkathawa.com/posts/live-new-story']);

  for (const adminRoute of ['/admin', '/admin/settings']) {
    const rAdmin = await worker.fetch(
      new Request(`https://walkathawa.com${adminRoute}`, { headers: humanChromeHeaders }),
      env
    );
    assert.equal(rAdmin.status, 200);
    assert.equal(rAdmin.headers.get('x-robots-tag'), 'noindex, nofollow');
    const adminHtml = await rAdmin.text();
    assert.ok(!adminHtml.includes('6113000'), `${adminRoute} must not include popunder zone 6113000`);
    assert.ok(!adminHtml.includes('6113002'), `${adminRoute} must not include ad-provider zone 6113002`);
    assert.ok(!adminHtml.includes('a.pemsrv.com'), `${adminRoute} must not include pemsrv popunder host`);
    assert.ok(!adminHtml.includes('a.magsrv.com'), `${adminRoute} must not include magsrv ad-provider host`);
  }
});

test('parseSeoKeywordsInput parses comma-separated Sinhala/English keywords cleanly and applies them to JSON-LD builders', () => {
  const parsed = parseSeoKeywordsInput(
    ' wal katha, Sinhala Wal Katha, WAL KATHA,  සිංහල වල් කතා , , wela katha\n new story '
  );
  assert.deepEqual(parsed, [
    'wal katha',
    'Sinhala Wal Katha',
    'සිංහල වල් කතා',
    'wela katha',
    'new story',
  ]);

  const siteJsonLd = buildSiteWideJsonLd(parsed);
  const websiteEntity = siteJsonLd.find((e) => e['@type'] === 'WebSite');
  assert.ok(websiteEntity, 'WebSite JSON-LD entity should exist');
  assert.equal(
    websiteEntity.keywords,
    'wal katha, Sinhala Wal Katha, සිංහල වල් කතා, wela katha, new story'
  );

  const articleEntity = buildBlogPostingJsonLd({
    canonicalUrl: 'https://walkathawa.com/posts/test-story',
    title: 'Test Story',
    description: 'Sample story description',
    image: 'https://walkathawa.com/cover.webp',
    publishedTime: '2026-11-27T00:00:00.000Z',
    category: 'අම්ම පුතා',
    keywords: parsed,
  });
  assert.equal(
    articleEntity.keywords,
    'wal katha, Sinhala Wal Katha, සිංහල වල් කතා, wela katha, new story'
  );
  assert.equal(articleEntity.articleSection, 'අම්ම පුතා');
});

test('Cloudflare Pages _redirects stays well under the 2,000 static rules limit', async () => {
  for (const relPath of ['public/_redirects', 'dist/_redirects']) {
    const fullPath = path.join(rootDir, relPath);
    try {
      const content = await fs.readFile(fullPath, 'utf8');
      const ruleLines = content
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#'));
      assert.ok(
        ruleLines.length <= 1000,
        `${relPath} has ${ruleLines.length} static rules (must be <= 1000 for Cloudflare Pages 2000-rule limit)`
      );
    } catch (err: any) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
});
