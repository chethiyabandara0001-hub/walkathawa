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
    normalizeCanonicalUrl('/posts/janu-akka/'),
    'https://walkathawa.com/posts/janu-akka'
  );
  assert.equal(
    normalizeCanonicalUrl('https://www.walkathawa.site/posts/janu-akka/'),
    'https://walkathawa.com/posts/janu-akka'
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
  assert.equal(isOpaqueOrLegacySlug('facebook-2-6m7qr'), true);
  assert.equal(isOpaqueOrLegacySlug('facebook-1-7v090'), true);
  assert.equal(isOpaqueOrLegacySlug('1-817e'), true);
  assert.equal(isOpaqueOrLegacySlug('story-1773784601606-0'), true);
  assert.equal(isOpaqueOrLegacySlug('facebook-akka-2'), false);
  assert.equal(isOpaqueOrLegacySlug('janu-akka'), false);

  assert.equal(toRomanizedSlug('Facebook අක්කා 2'), 'facebook-akka-2');
  assert.equal(toRomanizedSlug('Facebook අක්කා 1'), 'facebook-akka-1');
});

test('truncateSinhalaDescription and buildStoryMetaDescription stay <= 155 UTF-16 chars for all archived stories', async () => {
  const raw = await fs.readFile(
    path.join(rootDir, 'src/data/prerenderedData.json'),
    'utf8'
  );
  const data = JSON.parse(raw);
  assert.ok(Array.isArray(data.posts) && data.posts.length > 0);

  for (const post of data.posts) {
    const desc = buildStoryMetaDescription(post);
    assert.ok(
      desc.length > 20 && desc.length <= 155,
      `Description for "${post.slug}" has invalid length ${desc.length}: ${desc}`
    );
    assert.ok(
      !/[\u0DCA-\u0DDF\u0DF2-\u0DF3]…$/.test(desc) || desc.length <= 155,
      `Description for "${post.slug}" should stay within 155 chars`
    );
  }

  const longInput = 'අම්මාගේ ආදරය සහ පවුලේ රහස් කතා '.repeat(12);
  const truncated = truncateSinhalaDescription(longInput, 155);
  assert.ok(truncated.length <= 155, `Expected <=155 chars, got ${truncated.length}`);
  assert.ok(truncated.endsWith('…'));
});

test('Slug parity holds between src/lib/slugs.ts, api/sitemap.js, and prerenderedData.json', async () => {
  const raw = await fs.readFile(
    path.join(rootDir, 'src/data/prerenderedData.json'),
    'utf8'
  );
  const data = JSON.parse(raw);

  for (const cat of data.categories) {
    assert.equal(
      getTaxonomySlug(cat),
      sitemapGetTaxonomySlug(cat),
      `Category slug mismatch for "${cat}"`
    );
  }
  for (const col of data.collections) {
    assert.equal(
      getTaxonomySlug(col),
      sitemapGetTaxonomySlug(col),
      `Collection slug mismatch for "${col}"`
    );
  }
  for (const post of data.posts) {
    if (post.category && post.categorySlug) {
      assert.equal(getTaxonomySlug(post.category), post.categorySlug);
    }
    if (post.collection && post.collectionSlug) {
      assert.equal(getTaxonomySlug(post.collection), post.collectionSlug);
    }
  }

  // Verify the 5 previously mismatched legacy taxonomy slugs map to current canonical slugs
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
            initialArchiveSeeded: { booleanValue: false },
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
  assert.ok(!xml.includes('facebook-2-6m7qr'), 'Legacy hash-suffixed slug must not appear in sitemap');
  assert.ok(!xml.includes('facebook-1-7v090'), 'Legacy hash-suffixed slug must not appear in sitemap');
  assert.ok(xml.includes('<loc>https://walkathawa.com/posts/facebook-akka-2</loc>'));
  assert.ok(xml.includes('<loc>https://walkathawa.com/posts/facebook-akka-1</loc>'));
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

  const mockFirestoreFetch = async (url: string) => {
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
    new Request('https://www.walkathawa.site/posts/janu-akka/'),
    env
  );
  assert.equal(rSiteStory.status, 301);
  assert.equal(
    rSiteStory.headers.get('location'),
    'https://walkathawa.com/posts/janu-akka'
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

  // 2. Trailing slash, .html, legacy ?s=, legacy hash slugs, singular routes, and ?page=1 301 redirects
  const redirectCases: Array<[string, string]> = [
    ['https://walkathawa.com/posts/janu-akka/', 'https://walkathawa.com/posts/janu-akka'],
    ['https://walkathawa.com/index.html', 'https://walkathawa.com/'],
    ['https://walkathawa.com/posts/janu-akka.html', 'https://walkathawa.com/posts/janu-akka'],
    ['https://walkathawa.com/?s=janu', 'https://walkathawa.com/search?q=janu'],
    ['https://walkathawa.com/posts/facebook-2-6m7qr', 'https://walkathawa.com/posts/facebook-akka-2'],
    ['https://walkathawa.com/posts/facebook-1-7v090', 'https://walkathawa.com/posts/facebook-akka-1'],
    ['https://walkathawa.com/category/iskolee-mis', 'https://walkathawa.com/categories/iskolee-mis'],
    ['https://walkathawa.com/collection/aemathithumii', 'https://walkathawa.com/collections/aemathithumii'],
    ['https://walkathawa.com/janu-akka', 'https://walkathawa.com/posts/janu-akka'],
    ['https://walkathawa.com/posts?page=1', 'https://walkathawa.com/posts'],
    ['https://walkathawa.com/?page=1', 'https://walkathawa.com/'],
    ['https://walkathawa.com/posts/janu-akka?fbclid=123', 'https://walkathawa.com/posts/janu-akka'],
    ['http://walkathawa.com/posts/janu-akka', 'https://walkathawa.com/posts/janu-akka'],
    ['https://walkathawa.com/Posts/Janu-Akka', 'https://walkathawa.com/posts/janu-akka'],
    ['https://walkathawa.com/posts?page=99', 'https://walkathawa.com/posts'],
    ['https://walkathawa.com/?page=99', 'https://walkathawa.com/'],
    ['https://walkathawa.com/categories/4sam?page=2', 'https://walkathawa.com/categories/4sam'],
  ];

  for (const [srcUrl, expectedDest] of redirectCases) {
    const r = await worker.fetch(new Request(srcUrl), env);
    assert.equal(r.status, 301, `Expected 301 for ${srcUrl}, got ${r.status}`);
    assert.equal(r.headers.get('location'), expectedDest, `Mismatch redirect for ${srcUrl}`);
  }

  // 2b. Paginated archive URLs (?page=2, ?page=3) return 200 OK with self-referencing canonical, unique title, and actual Page 2/3 story links in raw SSR HTML
  const rawData = JSON.parse(
    await fs.readFile(path.join(rootDir, 'src/data/prerenderedData.json'), 'utf8')
  );
  const canonicalPosts = rawData.posts.filter(
    (p: any) => !p.canonicalSlug || p.canonicalSlug === p.slug
  );
  const page1FirstSlug = canonicalPosts[0].slug;
  const page2FirstSlug = canonicalPosts[30].slug;
  const page3FirstSlug = canonicalPosts[60].slug;

  const rPage2 = await worker.fetch(
    new Request('https://walkathawa.com/posts?page=2'),
    env
  );
  assert.equal(rPage2.status, 200);
  const page2Html = await rPage2.text();
  assert.ok(
    page2Html.includes('<link rel="canonical" href="https://walkathawa.com/posts?page=2" />'),
    'Paginated /posts?page=2 must have self-referencing canonical'
  );
  assert.ok(page2Html.includes('(Page 2)'), 'Paginated /posts?page=2 must include (Page 2) in title');
  assert.doesNotMatch(page2Html, /content="noindex/i, 'Paginated /posts?page=2 must be indexable');
  assert.ok(
    page2Html.includes(`/posts/${page2FirstSlug}`),
    `Paginated /posts?page=2 must contain Page 2 story /posts/${page2FirstSlug} in raw SSR HTML`
  );
  assert.ok(
    !page2Html.includes(`href="/posts/${page1FirstSlug}"`),
    `Paginated /posts?page=2 must not render Page 1 story /posts/${page1FirstSlug}`
  );

  const rPage3 = await worker.fetch(
    new Request('https://walkathawa.com/posts?page=3'),
    env
  );
  assert.equal(rPage3.status, 200);
  const page3Html = await rPage3.text();
  assert.ok(
    page3Html.includes('<link rel="canonical" href="https://walkathawa.com/posts?page=3" />'),
    'Paginated /posts?page=3 must have self-referencing canonical'
  );
  assert.ok(
    page3Html.includes(`/posts/${page3FirstSlug}`),
    `Paginated /posts?page=3 must contain Page 3 story /posts/${page3FirstSlug} in raw SSR HTML`
  );

  // 2c. Duplicate article /posts/allapu-gedara-akka returns 200 with canonical pointing to /posts/eha-gedara-akkagee-kukku
  const rDupStory = await worker.fetch(
    new Request('https://walkathawa.com/posts/allapu-gedara-akka'),
    env
  );
  assert.equal(rDupStory.status, 200);
  const dupStoryHtml = await rDupStory.text();
  assert.ok(
    dupStoryHtml.includes(
      '<link rel="canonical" href="https://walkathawa.com/posts/eha-gedara-akkagee-kukku" />'
    ),
    'Duplicate story allapu-gedara-akka must canonicalize to eha-gedara-akkagee-kukku'
  );

  // 3. Direct 200 OK on canonical flat-HTML pages (zero redirects, zero ads)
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
    '/categories/iskolee-mis',
    '/collections/aemathithumii',
    '/posts/janu-akka',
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
    assert.doesNotMatch(botHtml, /popunder-swap\.js/i);
    assert.doesNotMatch(botHtml, /ahuramazda\.org/i);
    assert.doesNotMatch(botHtml, /brijmohan\.org/i);
    assert.doesNotMatch(botHtml, /data-ad-/i);
    assert.doesNotMatch(botHtml, /Page Not Found — පිටුව හමු නොවීය/);

    const humanResp = await worker.fetch(
      new Request(`https://walkathawa.com${route}`, { headers: humanChromeHeaders }),
      env
    );
    assert.equal(humanResp.status, 200);
    const humanHtml = await humanResp.text();
    // All ads completely removed
    assert.doesNotMatch(humanHtml, /ahuramazda\.org/i, `Ads must be removed on ${route}`);
    assert.doesNotMatch(humanHtml, /brijmohan\.org/i, `Banner ads must be removed on ${route}`);
    assert.doesNotMatch(humanHtml, /popunder-swap\.js/i);
    assert.doesNotMatch(humanHtml, /data-ad-/i, `Ad slots must be removed on ${route}`);
  }

  // Ensure removed /popunder-swap.js returns 404
  const rRemovedAdScript = await worker.fetch(
    new Request('https://walkathawa.com/popunder-swap.js', { headers: humanChromeHeaders }),
    env
  );
  assert.equal(rRemovedAdScript.status, 404);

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
  assert.doesNotMatch(dynamicHtml, /ahuramazda\.org/i);

  // Also verify prerendered static story HTML receives live Firestore /settings/seo meta keywords
  const rPrerenderedKw = await worker.fetch(
    new Request('https://walkathawa.com/posts/janu-akka', { headers: googlebotHeaders }),
    env
  );
  assert.equal(rPrerenderedKw.status, 200);
  const prerenderedKwHtml = await rPrerenderedKw.text();
  assert.ok(
    prerenderedKwHtml.includes(
      '<meta name="keywords" content="wal katha, sinhala wal katha, සිංහල වල් කතා" />'
    ),
    'Prerendered story HTML must include live Firestore /settings/seo meta keywords'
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
  assert.ok(rssXml.includes('https://walkathawa.com/posts/'));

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
  assert.ok(sitemapXml.includes('<loc>https://walkathawa.com/posts/live-new-story</loc>'));
  assert.ok(sitemapXml.includes('<loc>https://walkathawa.com/posts/janu-akka</loc>'));
  assert.ok(!sitemapXml.includes('walkathawa.site'));
  assert.ok(
    !sitemapXml.includes('<loc>https://walkathawa.com/posts/allapu-gedara-akka</loc>'),
    'Non-canonical duplicate story allapu-gedara-akka must be excluded from sitemap.xml'
  );

  // 7. Sitemap revalidation webhook, IndexNow push & /admin noindex (no ad script even for human Chrome)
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

  const rAdmin = await worker.fetch(
    new Request('https://walkathawa.com/admin', { headers: humanChromeHeaders }),
    env
  );
  assert.equal(rAdmin.status, 200);
  assert.equal(rAdmin.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.doesNotMatch(await rAdmin.text(), /popunder-swap\.js/i);
});

test('All 76 canonical posts are free of scraped competitor spam and receive >= 6 incoming internal links across prerendered HTML', async () => {
  const raw = await fs.readFile(
    path.join(rootDir, 'src/data/prerenderedData.json'),
    'utf8'
  );
  const data = JSON.parse(raw);

  // 1. Zero scraped competitor English SEO spam boilerplate in content or excerpts
  const forbiddenSpamPattern =
    /Wal Katha PDF|Wal Katha Zone|from the lens of Sex Katha|SL Wal Katha section|Sinhala Wal Katha Lokaya/i;
  for (const post of data.posts) {
    assert.doesNotMatch(
      post.content || '',
      forbiddenSpamPattern,
      `Post ${post.slug} still contains scraped competitor English spam in content`
    );
    assert.doesNotMatch(
      post.excerpt || '',
      forbiddenSpamPattern,
      `Post ${post.slug} still contains scraped competitor English spam in excerpt`
    );
  }

  // 2. Check internal link graph across all prerendered HTML files in dist/
  const distDir = path.join(rootDir, 'dist');
  let distExists = true;
  try {
    await fs.access(path.join(distDir, 'index.html'));
  } catch {
    distExists = false;
  }
  if (!distExists) return;

  const htmlFiles: string[] = [];
  async function walk(dir: string) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.name.endsWith('.html')) {
        htmlFiles.push(full);
      }
    }
  }
  await walk(distDir);

  const incomingLinks = new Map<string, number>();
  const canonicalPosts = data.posts.filter(
    (p: any) => !p.canonicalSlug || p.canonicalSlug === p.slug
  );
  assert.equal(canonicalPosts.length, 76, 'Expected 76 canonical stories');

  for (const p of canonicalPosts) {
    incomingLinks.set(p.slug, 0);
  }

  const linkRegex = /href="\/posts\/([^"?#/]+)"/g;
  for (const file of htmlFiles) {
    const html = await fs.readFile(file, 'utf8');
    let m: RegExpExecArray | null;
    while ((m = linkRegex.exec(html)) !== null) {
      const slug = m[1];
      if (incomingLinks.has(slug)) {
        incomingLinks.set(slug, (incomingLinks.get(slug) || 0) + 1);
      }
    }
  }

  for (const [slug, count] of incomingLinks.entries()) {
    assert.ok(
      count >= 6,
      `Canonical story /posts/${slug} has only ${count} incoming internal links across prerendered HTML (expected >= 6)`
    );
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




