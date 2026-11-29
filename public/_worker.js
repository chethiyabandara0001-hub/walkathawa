// Self-contained Cloudflare Workers / Pages entry point (dist/_worker.js)
// Zero external or relative imports so dist/ is 100% standalone.

const encoder = new TextEncoder();
const SITE_ORIGIN = 'https://walkathawa.com';
const CANONICAL_HOST = 'walkathawa.com';
const REDIRECT_SOURCE_HOSTS = new Set([
  'www.walkathawa.com',
  'walkathawa.site',
  'www.walkathawa.site',
]);
const DEFAULT_IMAGE = `${SITE_ORIGIN}/assets/aistudio/Untitled_Design_62137426.png`;
const DEFAULT_STATIC_LASTMOD = '2026-11-28';
const SITEMAP_POSTS_PER_PAGE = 30;
const DEFAULT_SINHALA_CATEGORIES = [
  'අම්ම පුතා',
  'වයිෆ් හෝ GF',
  'සහෝදර/සහෝදරී',
  'තාත්ත දුව',
  'පවුලේ අන් අය සමග',
  'සම ලිංගික',
  'වැඩිමහල් බාල',
  'වෙනත්',
];
const LEGACY_SEED_POST_IDS = new Set([
  'seed-1',
  'seed-2',
  'seed-3',
  'seed-4',
  'seed-5',
  'seed-6',
]);

// Populated at build time by scripts/inject-worker-env.mjs
const LEGACY_REDIRECTS = {};
const FIREBASE_PUBLIC_CONFIG = {};
const STATIC_ARCHIVE_INDEX = { categories: [], collections: [], posts: [] };

const DEFAULT_INDEXNOW_KEY = '7c9e4b2a1f8d6035e2c4a9b18f3d5a72';
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

function isAdminPath(pathname) {
  const clean = String(pathname || '').toLowerCase();
  return clean === '/admin' || clean.startsWith('/admin/');
}

function stripSiteAdsFromHtml(html) {
  if (!html) return html;
  return html.replace(
    /\s*<!--\s*SITE_ADS_START\s*-->[\s\S]*?<!--\s*SITE_ADS_END\s*-->/gi,
    ''
  );
}

function getIndexNowKey(env = {}) {
  return String(env.INDEXNOW_KEY || DEFAULT_INDEXNOW_KEY).trim();
}

function toRfc2822Date(value) {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toUTCString();
  return d.toUTCString();
}

function buildRssXmlFromPosts(posts = []) {
  const published = (Array.isArray(posts) ? posts : [])
    .filter((p) => p && p.published !== false && p.slug)
    .sort((a, b) => {
      const tA = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
      const tB = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
      return tB - tA;
    })
    .slice(0, 50);

  const lastBuildDate =
    published.length > 0
      ? toRfc2822Date(published[0].updatedAt || published[0].createdAt)
      : new Date().toUTCString();

  const itemsXml = published
    .map((p) => {
      const link = `${SITE_ORIGIN}/posts/${p.slug}`;
      const desc = String(p.excerpt || p.title || p.slug)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 240);
      const catTag = p.category
        ? `\n      <category>${escapeXml(p.category)}</category>`
        : '';
      return `    <item>
      <title>${escapeXml(p.title || p.slug)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(toRfc2822Date(p.createdAt || p.updatedAt))}</pubDate>
      <description>${escapeXml(desc)}</description>${catTag}
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Wal Kathawa – Sinhala Wal Katha &amp; Wela Katha</title>
    <link>${SITE_ORIGIN}/</link>
    <description>දිනපතා අලුත් වන සිංහල වල් කතා සහ වැල කතා. Latest Sinhala Wal Katha stories on Wal Kathawa.</description>
    <language>si-LK</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${SITE_ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>`;
}

const ROBOTS_TXT = `User-agent: *
Allow: /
Disallow: /admin

# Explicitly allow all Google search & inspection user-agents
User-agent: Googlebot
Allow: /
Disallow: /admin

User-agent: Googlebot-Image
Allow: /

User-agent: Googlebot-News
Allow: /

User-agent: Google-InspectionTool
Allow: /

# Allow user-triggered AI search & browsing agents
User-agent: ChatGPT-User
Allow: /

User-agent: Claude-User
Allow: /

User-agent: Perplexity-User
Allow: /

User-agent: Google-Agent
Allow: /

User-agent: MistralAI-User
Allow: /

User-agent: Kimi-User
Allow: /

User-agent: meta-externalfetcher
Allow: /

User-agent: FirecrawlAgent
Allow: /

# Disallow autonomous AI training crawlers & PerplexityBot
User-agent: PerplexityBot
Disallow: /

User-agent: GPTBot
Disallow: /

User-agent: ClaudeBot
Disallow: /

User-agent: Google-Extended
Disallow: /

User-agent: CCBot
Disallow: /

Sitemap: https://walkathawa.com/sitemap.xml
`;

const KNOWN_TAXONOMY_SLUGS = {
  'අම්ම පුතා': 'amma-putha',
  'වයිෆ් හෝ gf': 'wife-ho-gf',
  'සහෝදර/සහෝදරී': 'sahodara-sahodari',
  'තාත්ත දුව': 'thaththa-duwa',
  'පවුලේ අන් අය සමග': 'pawule-an-aya-samaga',
  'සම ලිංගික': 'sama-lingika',
  'වැඩිමහල් බාල': 'wadimahal-bala',
  'වෙනත්': 'wenath',
};

const SINHALA_INDEPENDENT_VOWELS = {
  අ: 'a', ආ: 'aa', ඇ: 'ae', ඈ: 'aae', ඉ: 'i', ඊ: 'ii', උ: 'u', ඌ: 'uu',
  ඍ: 'ri', ඎ: 'rii', ඏ: 'li', ඐ: 'lii', එ: 'e', ඒ: 'ee', ඓ: 'ai', ඔ: 'o', ඕ: 'oo', ඖ: 'au',
};

const SINHALA_CONSONANTS = {
  ක: 'k', ඛ: 'kh', ග: 'g', ඝ: 'gh', ඞ: 'ng', ඟ: 'nga', ච: 'ch', ඡ: 'chh',
  ජ: 'j', ඣ: 'jh', ඤ: 'ny', ඥ: 'gn', ඦ: 'nja', ට: 't', ඨ: 'th', ඩ: 'd', ඪ: 'dh',
  ණ: 'n', ඬ: 'nda', ත: 'th', ථ: 'thh', ද: 'd', ධ: 'dh', න: 'n', ඳ: 'nda',
  ප: 'p', ඵ: 'ph', බ: 'b', භ: 'bh', ම: 'm', ඹ: 'mba', ය: 'y', ර: 'r', ල: 'l',
  ව: 'w', ශ: 'sh', ෂ: 'sh', ස: 's', හ: 'h', ළ: 'l', ෆ: 'f',
};

const SINHALA_VOWEL_SIGNS = {
  '\u0DCA': '', '\u0DCF': 'a', '\u0DD0': 'ae', '\u0DD1': 'aae', '\u0DD2': 'i',
  '\u0DD3': 'ii', '\u0DD4': 'u', '\u0DD6': 'uu', '\u0DD8': 'ri', '\u0DD9': 'e',
  '\u0DDA': 'ee', '\u0DDB': 'ai', '\u0DDC': 'o', '\u0DDD': 'oo', '\u0DDE': 'au',
  '\u0DDF': 'li', '\u0DF2': 'rii', '\u0DF3': 'lii',
};

const SINHALA_MISC_SIGNS = { '\u0D82': 'n', '\u0D83': 'h' };

const SINHALA_WORD_DICTIONARY = {
  අම්මාගේ: 'ammage', අම්මයි: 'ammai', අම්මා: 'amma', අම්ම: 'amma', පුතා: 'putha',
  පුතයි: 'puthai', අක්කාගේ: 'akkage', අක්කා: 'akka', අක්ක: 'akka', නංගිගේ: 'nangige',
  නංගි: 'nangi', නංගී: 'nangi', මල්ලි: 'malli', වයිෆ්ගේ: 'wifege', වයිෆ්: 'wife',
  බිරිඳ: 'birinda', තාත්තා: 'thaththa', තාත්ත: 'thaththa', දුව: 'duwa', පවුලේ: 'paule',
  සහෝදර: 'sahodara', සහෝදරී: 'sahodari', සමලිංගික: 'samalingika', වැඩිමහල්: 'wadimahal',
  බාල: 'bala', වෙනත්: 'wenath', සමග: 'samaga', අන්: 'an', අය: 'aya', හෝ: 'ho',
  මගේ: 'mage', කෙල්ල: 'kella', සිංහල: 'sinhala', වල්: 'wal', වැල: 'wela', කතා: 'katha',
  කතාව: 'kathawa', කොටස: 'kotasa', කොටස්: 'kotas', සියලුම: 'siyaluma', චිත්‍ර: 'chithra',
  අලුත්: 'aluth', රස: 'rasa', ගෙදර: 'gedara', එහා: 'eha', කැම්පස්: 'campus',
  ඇන්ටි: 'aunty', නැන්දා: 'nanda', මාමා: 'mama', සීයා: 'seeya', හොර: 'hora',
  ටීචර්: 'teacher', ස්පා: 'spa',
};

function romanizeSinhala(input) {
  if (!input) return '';
  let str = String(input).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const sortedWords = Object.keys(SINHALA_WORD_DICTIONARY).sort(
    (a, b) => b.length - a.length
  );
  for (const siWord of sortedWords) {
    if (str.includes(siWord)) {
      str = str.split(siWord).join(` ${SINHALA_WORD_DICTIONARY[siWord]} `);
    }
  }
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const next = i + 1 < str.length ? str[i + 1] : '';
    if (SINHALA_INDEPENDENT_VOWELS[ch] !== undefined) {
      out += SINHALA_INDEPENDENT_VOWELS[ch];
      continue;
    }
    if (SINHALA_CONSONANTS[ch] !== undefined) {
      const base = SINHALA_CONSONANTS[ch];
      if (next && SINHALA_VOWEL_SIGNS[next] !== undefined) {
        out += base + SINHALA_VOWEL_SIGNS[next];
        i++;
      } else {
        out += base.endsWith('a') ? base : `${base}a`;
      }
      continue;
    }
    if (SINHALA_VOWEL_SIGNS[ch] !== undefined) {
      out += SINHALA_VOWEL_SIGNS[ch];
      continue;
    }
    if (SINHALA_MISC_SIGNS[ch] !== undefined) {
      out += SINHALA_MISC_SIGNS[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

function getTaxonomySlug(name) {
  const clean = String(name || '').trim();
  if (!clean) return 'all';
  const lower = clean.toLowerCase();
  if (KNOWN_TAXONOMY_SLUGS[lower]) return KNOWN_TAXONOMY_SLUGS[lower];
  const romanized = romanizeSinhala(clean)
    .toLowerCase()
    .replace(/['’`"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return romanized.slice(0, 60).replace(/-+$/g, '') || 'sinhala-wal-katha';
}

function escapeXml(unsafe) {
  return String(unsafe || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function truncateSinhalaDescription(raw, maxChars = 155) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) {
    return 'දිනපතා අලුත් සිංහල වල් කතා සහ වැල කතා කියවන්න. Read daily updated Sinhala Wal Katha and episodic stories on Wal Kathawa.';
  }
  if (clean.length <= maxChars) return clean;
  const budget = Math.max(10, maxChars - 1);
  let graphemes;
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('si', { granularity: 'grapheme' });
    graphemes = Array.from(segmenter.segment(clean), (s) => s.segment);
  } else {
    graphemes = Array.from(clean);
  }
  let acc = '';
  for (const g of graphemes) {
    if (acc.length + g.length > budget) break;
    acc += g;
  }
  const trimmed = acc.trim();
  const lastSpace = trimmed.lastIndexOf(' ');
  const boundarySafe =
    lastSpace > budget * 0.65 ? trimmed.slice(0, lastSpace).trim() : trimmed;
  return `${boundarySafe.replace(/[.,;!?—–-]+$/g, '')}…`;
}

function toIsoDate(value, fallback = DEFAULT_STATIC_LASTMOD) {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toISOString().split('T')[0];
}

function parseFirestoreField(field) {
  if (!field || typeof field !== 'object') return undefined;
  if ('stringValue' in field) return field.stringValue;
  if ('booleanValue' in field) return field.booleanValue;
  if ('timestampValue' in field) return field.timestampValue;
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  if ('arrayValue' in field) {
    const vals = field.arrayValue?.values;
    return Array.isArray(vals) ? vals.map(parseFirestoreField) : [];
  }
  return undefined;
}

function getFirestoreRestBase(env = {}) {
  const projectId = String(
    env.FIREBASE_PROJECT_ID || FIREBASE_PUBLIC_CONFIG.projectId || ''
  ).trim();
  const apiKey = String(
    env.FIREBASE_API_KEY || FIREBASE_PUBLIC_CONFIG.apiKey || ''
  ).trim();
  const dbIdRaw = String(
    env.FIREBASE_DATABASE_ID || FIREBASE_PUBLIC_CONFIG.firestoreDatabaseId || '(default)'
  ).trim();
  const dbId = dbIdRaw || '(default)';
  if (!projectId || !apiKey) return null;
  return {
    base: `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(dbId)}/documents`,
    keyParam: `key=${encodeURIComponent(apiKey)}`,
  };
}

function buildSitemapXmlFromDataset({ posts = [], categories = [], collections = [] }) {
  const publishedPosts = posts.filter((p) => p && p.published !== false && p.slug);
  const canonicalPosts = publishedPosts.filter(
    (p) => !p.canonicalSlug || p.canonicalSlug === p.slug
  );
  const latestPostLastmod =
    publishedPosts.length > 0
      ? publishedPosts
          .map((p) => toIsoDate(p.updatedAt || p.createdAt, DEFAULT_STATIC_LASTMOD))
          .sort()
          .reverse()[0]
      : DEFAULT_STATIC_LASTMOD;

  const entries = [
    { loc: `${SITE_ORIGIN}/`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '1.0' },
    { loc: `${SITE_ORIGIN}/posts`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '0.9' },
    { loc: `${SITE_ORIGIN}/categories`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '0.8' },
    { loc: `${SITE_ORIGIN}/collections`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '0.8' },
    { loc: `${SITE_ORIGIN}/about`, lastmod: DEFAULT_STATIC_LASTMOD, changefreq: 'monthly', priority: '0.5' },
    { loc: `${SITE_ORIGIN}/contact`, lastmod: DEFAULT_STATIC_LASTMOD, changefreq: 'monthly', priority: '0.5' },
    { loc: `${SITE_ORIGIN}/privacy-policy`, lastmod: DEFAULT_STATIC_LASTMOD, changefreq: 'monthly', priority: '0.4' },
    { loc: `${SITE_ORIGIN}/terms-and-conditions`, lastmod: DEFAULT_STATIC_LASTMOD, changefreq: 'monthly', priority: '0.4' },
  ];

  const seenLocs = new Set(entries.map((e) => e.loc));

  const totalArchivePages = Math.max(
    1,
    Math.ceil(canonicalPosts.length / SITEMAP_POSTS_PER_PAGE)
  );
  for (let pageNum = 2; pageNum <= totalArchivePages; pageNum++) {
    for (const basePath of ['/', '/posts']) {
      const loc = `${SITE_ORIGIN}${basePath}?page=${pageNum}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      entries.push({
        loc,
        lastmod: latestPostLastmod,
        changefreq: 'daily',
        priority: '0.7',
      });
    }
  }

  const mergedCategories = Array.from(
    new Set([
      ...DEFAULT_SINHALA_CATEGORIES,
      ...categories.map((c) => String(c || '').trim()).filter(Boolean),
      ...publishedPosts.map((p) => String(p.category || '').trim()).filter(Boolean),
    ])
  ).sort();

  for (const cat of mergedCategories) {
    const loc = `${SITE_ORIGIN}/categories/${getTaxonomySlug(cat)}`;
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);
    const catPosts = publishedPosts.filter(
      (p) => String(p.category || '').trim().toLowerCase() === cat.toLowerCase()
    );
    const catLastmod =
      catPosts.length > 0
        ? catPosts
            .map((p) => toIsoDate(p.updatedAt || p.createdAt, DEFAULT_STATIC_LASTMOD))
            .sort()
            .reverse()[0]
        : latestPostLastmod;
    entries.push({ loc, lastmod: catLastmod, changefreq: 'daily', priority: '0.8' });
  }

  const mergedCollections = Array.from(
    new Set([
      ...collections.map((c) => String(c || '').trim()).filter(Boolean),
      ...publishedPosts.map((p) => String(p.collection || '').trim()).filter(Boolean),
    ])
  ).sort();

  for (const col of mergedCollections) {
    const loc = `${SITE_ORIGIN}/collections/${getTaxonomySlug(col)}`;
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);
    const colPosts = publishedPosts.filter(
      (p) => String(p.collection || '').trim().toLowerCase() === col.toLowerCase()
    );
    const colLastmod =
      colPosts.length > 0
        ? colPosts
            .map((p) => toIsoDate(p.updatedAt || p.createdAt, DEFAULT_STATIC_LASTMOD))
            .sort()
            .reverse()[0]
        : latestPostLastmod;
    entries.push({ loc, lastmod: colLastmod, changefreq: 'daily', priority: '0.8' });
  }

  for (const post of canonicalPosts) {
    const loc = `${SITE_ORIGIN}/posts/${post.slug}`;
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);
    entries.push({
      loc,
      lastmod: toIsoDate(post.updatedAt || post.createdAt, latestPostLastmod),
      changefreq: 'weekly',
      priority: '0.9',
    });
  }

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

async function fetchLiveFirestoreSitemap(env, fetchFn) {
  const fb = getFirestoreRestBase(env);
  if (!fb) return null;

  const maskParams = [
    'slug',
    'title',
    'category',
    'collection',
    'published',
    'createdAt',
    'updatedAt',
  ]
    .map((f) => `mask.fieldPaths=${encodeURIComponent(f)}`)
    .join('&');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    // Do NOT include `select` (field projection) with `where` in Firestore REST runQuery:
    // combining `select` + `where` requires a custom multi-field composite index and fails
    // with 400 FAILED_PRECONDITION. Querying with only `where: published == true` uses
    // Firestore's automatic single-field index and satisfies firestore.rules `allow list`.
    const queryBody = JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'posts' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'published' },
            op: 'EQUAL',
            value: { booleanValue: true },
          },
        },
        limit: 5000,
      },
    });

    const [runQueryResp, taxResp] = await Promise.all([
      fetchFn(`${fb.base}:runQuery?${fb.keyParam}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: queryBody,
        signal: controller.signal,
      }).catch(() => null),
      fetchFn(`${fb.base}/settings/taxonomy?${fb.keyParam}`, {
        signal: controller.signal,
      }).catch(() => null),
    ]);

    const allDocs = [];
    if (runQueryResp && runQueryResp.ok) {
      const rows = await runQueryResp.json();
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row?.document) allDocs.push(row.document);
        }
      }
    } else {
      const postsResp = await fetchFn(
        `${fb.base}/posts?pageSize=300&${maskParams}&${fb.keyParam}`,
        { signal: controller.signal }
      );
      if (!postsResp || !postsResp.ok) return null;

      let pageJson = await postsResp.json();
      if (Array.isArray(pageJson.documents)) {
        allDocs.push(...pageJson.documents);
      }

      let pageLoops = 0;
      while (pageJson.nextPageToken && pageLoops < 40) {
        pageLoops++;
        const nextResp = await fetchFn(
          `${fb.base}/posts?pageSize=300&pageToken=${encodeURIComponent(
            pageJson.nextPageToken
          )}&${maskParams}&${fb.keyParam}`,
          { signal: controller.signal }
        );
        if (!nextResp.ok) break;
        pageJson = await nextResp.json();
        if (Array.isArray(pageJson.documents)) {
          allDocs.push(...pageJson.documents);
        }
      }
    }

    let categories = [];
    let collections = [];
    let deletedPostIds = [];
    let initialArchiveSeeded = false;

    if (taxResp && taxResp.ok) {
      const taxJson = await taxResp.json();
      const fields = taxJson?.fields || {};
      const parsedCats = parseFirestoreField(fields.categories);
      const parsedCols = parseFirestoreField(fields.collections);
      const parsedDeleted = parseFirestoreField(fields.deletedPostIds);
      if (Array.isArray(parsedCats)) categories = parsedCats.filter(Boolean);
      if (Array.isArray(parsedCols)) collections = parsedCols.filter(Boolean);
      if (Array.isArray(parsedDeleted)) deletedPostIds = parsedDeleted.filter(Boolean);
      initialArchiveSeeded = Boolean(parseFirestoreField(fields.initialArchiveSeeded));
    }

    const livePosts = allDocs
      .map((docItem) => {
        const id = String(docItem.name || '').split('/').pop() || '';
        if (!id || LEGACY_SEED_POST_IDS.has(id)) return null;
        const fields = docItem.fields || {};
        const title = String(parseFirestoreField(fields.title) || '');
        const rawSlug = String(parseFirestoreField(fields.slug) || '').trim();
        const isOpaque =
          !rawSlug ||
          /^(story|post)-\d{3,}$/i.test(rawSlug) ||
          /^\d+-[a-z0-9]{4,8}$/i.test(rawSlug) ||
          /-(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{5,8}$/i.test(rawSlug) ||
          /[^\x00-\x7F]/.test(rawSlug);
        const slug = !isOpaque ? rawSlug : getTaxonomySlug(title || id);
        const publishedRaw = parseFirestoreField(fields.published);
        return {
          id,
          slug,
          category: String(parseFirestoreField(fields.category) || '').trim(),
          collection: String(parseFirestoreField(fields.collection) || '').trim(),
          published: publishedRaw !== false,
          createdAt: parseFirestoreField(fields.createdAt) || docItem.createTime,
          updatedAt:
            parseFirestoreField(fields.updatedAt) ||
            docItem.updateTime ||
            parseFirestoreField(fields.createdAt),
        };
      })
      .filter(Boolean);

    const deletedSet = new Set(deletedPostIds);
    const liveIds = new Set(livePosts.map((p) => p.id));
    const liveSlugs = new Set(livePosts.map((p) => p.slug));
    const livePublished = livePosts.filter(
      (p) => p.published !== false && !deletedSet.has(p.id)
    );

    const mergedPosts = initialArchiveSeeded
      ? livePublished
      : [
          ...livePublished,
          ...(STATIC_ARCHIVE_INDEX.posts || []).filter(
            (p) =>
              p.published !== false &&
              !deletedSet.has(p.id) &&
              !liveIds.has(p.id) &&
              !liveSlugs.has(p.slug)
          ),
        ];

    return buildSitemapXmlFromDataset({
      posts: mergedPosts,
      categories: initialArchiveSeeded
        ? categories
        : [...(STATIC_ARCHIVE_INDEX.categories || []), ...categories],
      collections: initialArchiveSeeded
        ? collections
        : [...(STATIC_ARCHIVE_INDEX.collections || []), ...collections],
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDynamicFirestorePostBySlug(slug, env, fetchFn) {
  const fb = getFirestoreRestBase(env);
  if (!fb || !slug) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    // 1. Try direct document lookup by ID (new posts use postId = slug)
    const directResp = await fetchFn(
      `${fb.base}/posts/${encodeURIComponent(slug)}?${fb.keyParam}`,
      { signal: controller.signal }
    );
    let docObj = null;
    if (directResp && directResp.ok) {
      docObj = await directResp.json();
    } else {
      // 2. Fallback to structured query where slug == :slug AND published == true
      const queryResp = await fetchFn(`${fb.base}:runQuery?${fb.keyParam}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'posts' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'slug' },
                      op: 'EQUAL',
                      value: { stringValue: slug },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'published' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                ],
              },
            },
            limit: 1,
          },
        }),
      });
      if (queryResp && queryResp.ok) {
        const rows = await queryResp.json();
        if (Array.isArray(rows) && rows[0]?.document) {
          docObj = rows[0].document;
        }
      }
    }

    if (!docObj || !docObj.fields) return null;
    const fields = docObj.fields;
    if (parseFirestoreField(fields.published) === false) return null;

    const id = String(docObj.name || '').split('/').pop() || slug;
    const rawTitle = String(parseFirestoreField(fields.title) || '').trim();
    if (!rawTitle) return null;
    const postSlug = String(parseFirestoreField(fields.slug) || slug).trim();
    const content = String(parseFirestoreField(fields.content) || '').trim();
    const excerpt = String(parseFirestoreField(fields.excerpt) || '').trim();
    const category = String(parseFirestoreField(fields.category) || '').trim();
    const collectionName = String(parseFirestoreField(fields.collection) || '').trim();
    const isGenericPart =
      /^(?:(?:part|pt\.?|episode|ep\.?|chapter|ch\.?|section|sec\.?|branch|vol\.?|volume|book|story|kotasa|kotas|කොටස)\s*[-–—:#.]?\s*\d+(?:\s*[-–—(\[]?\s*(?:end|final|last|complete|අවසාන|අවසන්)[)\]]?)?|\d+\s*(?:වන\s*)?(?:කොටස|kotasa|part|episode|chapter)|#?\d{1,4}|(?:final|last|first)\s+(?:part|episode|chapter)|(?:පළමු|දෙවන|තෙවන|අවසන්|අවසාන)\s+කොටස)$/i.test(
        rawTitle
      );
    const title =
      collectionName &&
      isGenericPart &&
      !rawTitle.toLowerCase().includes(collectionName.toLowerCase())
        ? `${collectionName} — ${rawTitle}`
        : rawTitle;
    const images = parseFirestoreField(fields.images);
    const coverImage =
      String(parseFirestoreField(fields.coverImage) || '').trim() ||
      (Array.isArray(images) && images[0] ? String(images[0]) : DEFAULT_IMAGE);
    const createdAt =
      parseFirestoreField(fields.createdAt) ||
      docObj.createTime ||
      new Date().toISOString();
    const updatedAt =
      parseFirestoreField(fields.updatedAt) || docObj.updateTime || createdAt;

    return {
      id,
      slug: postSlug,
      title,
      excerpt,
      content,
      category,
      collection: collectionName,
      coverImage,
      createdAt,
      updatedAt,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let cachedSeoKeywords = null;
let cachedSeoKeywordsAt = 0;
const SEO_KEYWORDS_CACHE_TTL_MS = 5 * 60 * 1000;

function parseWorkerSeoKeywords(input) {
  const rawItems = Array.isArray(input)
    ? input
    : typeof input === 'string'
    ? input.split(/[,\n\r，]+/)
    : [];
  const seen = new Set();
  const result = [];
  for (const item of rawItems) {
    const cleaned = String(item || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 150) break;
  }
  return result;
}

async function fetchLiveSiteSeoKeywords(env, fetchFn) {
  const now = Date.now();
  if (
    Array.isArray(cachedSeoKeywords) &&
    now - cachedSeoKeywordsAt < SEO_KEYWORDS_CACHE_TTL_MS
  ) {
    return cachedSeoKeywords;
  }

  const fb = getFirestoreRestBase(env);
  if (!fb) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const resp = await fetchFn(
      `${fb.base}/settings/seo?${fb.keyParam}`,
      { signal: controller.signal }
    );
    if (!resp || !resp.ok) {
      cachedSeoKeywords = [];
      cachedSeoKeywordsAt = now;
      return [];
    }
    const doc = await resp.json();
    const fields = doc && doc.fields ? doc.fields : null;
    if (!fields) {
      cachedSeoKeywords = [];
      cachedSeoKeywordsAt = now;
      return [];
    }
    const listVal =
      parseFirestoreField(fields.keywords) ||
      parseFirestoreField(fields.seoKeywords);
    const textVal = parseFirestoreField(fields.rawKeywordsText);
    const parsed = parseWorkerSeoKeywords(
      Array.isArray(listVal) && listVal.length > 0 ? listVal : textVal
    );
    cachedSeoKeywords = parsed;
    cachedSeoKeywordsAt = now;
    return parsed;
  } catch {
    return Array.isArray(cachedSeoKeywords) ? cachedSeoKeywords : [];
  } finally {
    clearTimeout(timer);
  }
}

function injectSeoKeywordsIntoHtml(html, keywords) {
  if (!html || !Array.isArray(keywords) || keywords.length === 0) {
    return html;
  }
  const keywordsStr = keywords.join(', ');
  const metaTag = `<meta name="keywords" content="${escapeHtmlAttr(keywordsStr)}" />`;

  let out = html;
  if (/<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/i.test(out)) {
    out = out.replace(
      /<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/i,
      metaTag
    );
  } else if (/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i.test(out)) {
    out = out.replace(
      /(<meta\s+name="description"\s+content="[^"]*"\s*\/?>)/i,
      `$1\n    ${metaTag}`
    );
  } else if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `    ${metaTag}\n  </head>`);
  }

  // Also enrich WebSite and BlogPosting JSON-LD blocks with live keywords
  out = out.replace(
    /(<script\s+type="application\/ld\+json"[^>]*data-entity-type="(WebSite|BlogPosting)"[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (match, openTag, entityType, jsonBody, closeTag) => {
      try {
        const parsed = JSON.parse(jsonBody);
        if (entityType === 'WebSite') {
          parsed.keywords = keywordsStr;
        } else if (entityType === 'BlogPosting') {
          const existing = typeof parsed.keywords === 'string'
            ? parseWorkerSeoKeywords(parsed.keywords)
            : [];
          const merged = parseWorkerSeoKeywords([...existing, ...keywords]);
          if (merged.length > 0) {
            parsed.keywords = merged.join(', ');
          }
        }
        return `${openTag}${JSON.stringify(parsed)}${closeTag}`;
      } catch {
        return match;
      }
    }
  );

  return out;
}

function renderDynamicStoryHtml(shellHtml, post) {
  const canonicalUrl = `${SITE_ORIGIN}/posts/${post.slug}`;
  const title = `${post.title} | Wal Kathawa`;
  const primaryDesc = (post.excerpt || '').replace(/\s+/g, ' ').trim();
  const bodyDesc = (post.content || '').replace(/\s+/g, ' ').trim();
  const description = truncateSinhalaDescription(
    primaryDesc.length >= 40 ? primaryDesc : bodyDesc || primaryDesc || post.title,
    155
  );
  const ogImage = /^https?:\/\//i.test(post.coverImage)
    ? post.coverImage.replace(/^http:\/\//i, 'https://')
    : DEFAULT_IMAGE;
  const catLabel = post.category || 'වෙනත්';
  const catSlug = getTaxonomySlug(catLabel);
  const words = bodyDesc ? bodyDesc.split(/\s+/).filter(Boolean).length : 0;

  const jsonLdScripts = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${SITE_ORIGIN}/#organization`,
      name: 'Wal Kathawa',
      url: `${SITE_ORIGIN}/`,
      logo: { '@type': 'ImageObject', url: DEFAULT_IMAGE, width: 512, height: 512 },
      sameAs: [`${SITE_ORIGIN}/`],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${SITE_ORIGIN}/#website`,
      name: 'Wal Kathawa',
      alternateName: ['Sinhala Wal Katha', 'Wela Katha', 'සිංහල වල් කතා', 'walkathawa.com'],
      url: `${SITE_ORIGIN}/`,
      inLanguage: ['si-LK', 'en'],
      publisher: { '@id': `${SITE_ORIGIN}/#organization` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Stories', item: `${SITE_ORIGIN}/posts` },
        { '@type': 'ListItem', position: 3, name: catLabel, item: `${SITE_ORIGIN}/categories/${catSlug}` },
        { '@type': 'ListItem', position: 4, name: post.title, item: canonicalUrl },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      '@id': `${canonicalUrl}#article`,
      headline: post.title,
      description,
      image: { '@type': 'ImageObject', url: ogImage, width: 1200, height: 750 },
      datePublished: post.createdAt,
      dateModified: post.updatedAt || post.createdAt,
      author: { '@type': 'Person', name: 'Wal Kathawa Editorial', url: `${SITE_ORIGIN}/about` },
      publisher: {
        '@type': 'Organization',
        '@id': `${SITE_ORIGIN}/#organization`,
        name: 'Wal Kathawa',
        url: `${SITE_ORIGIN}/`,
        logo: { '@type': 'ImageObject', url: DEFAULT_IMAGE, width: 512, height: 512 },
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
      inLanguage: 'si-LK',
      articleSection: catLabel,
      ...(words > 0 ? { wordCount: words } : {}),
    },
  ]
    .map(
      (entity) =>
        `    <script type="application/ld+json" data-seo-jsonld="true" data-entity-type="${escapeHtmlAttr(
          entity['@type']
        )}">${JSON.stringify(entity)}</script>`
    )
    .join('\n');

  const paragraphsHtml = (post.content || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtmlText(p)}</p>`)
    .join('\n');

  const rootContent = `<main><article><h1>${escapeHtmlText(post.title)}</h1><p>${escapeHtmlText(
    description
  )}</p><div>${paragraphsHtml}</div></article></main>`;

  let html = shellHtml;
  if (/<div id="root">[\s\S]*?<\/div>(\s*<!--\s*SITE_ADS_START\s*-->)/i.test(html)) {
    html = html.replace(
      /<div id="root">[\s\S]*?<\/div>(\s*<!--\s*SITE_ADS_START\s*-->)/i,
      `<div id="root">${rootContent}</div>$1`
    );
  } else if (/<div id="root">[\s\S]*<\/div>\s*<\/body>/i.test(html)) {
    html = html.replace(
      /<div id="root">[\s\S]*<\/div>(\s*<\/body>)/i,
      `<div id="root">${rootContent}</div>$1`
    );
  } else {
    html = html.replace(
      /<div id="root">[\s\S]*?<\/div>(\s*<script)/i,
      `<div id="root">${rootContent}</div>$1`
    );
  }
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`
  );
  html = html.replace(
    /<link\s+rel="alternate"\s+hreflang="si-LK"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="alternate" hreflang="si-LK" href="${escapeHtmlAttr(canonicalUrl)}" />`
  );
  html = html.replace(
    /<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="alternate" hreflang="x-default" href="${escapeHtmlAttr(canonicalUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="article" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`
  );
  html = html.replace(
    /\s*<!-- (?:Site-wide )?JSON-LD[\s\S]*?<!-- END Site-wide JSON-LD -->/i,
    `\n    <!-- JSON-LD Structured Data (One script per entity type) -->\n${jsonLdScripts}\n    <!-- END Site-wide JSON-LD -->`
  );

  return html;
}

async function sha256Hex(bytes) {
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256(keyBytes, message) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    typeof message === 'string' ? encoder.encode(message) : message
  );
  return new Uint8Array(sig);
}

async function getSigningKey(secretAccessKey, dateStamp, region, service) {
  const kSecret = encoder.encode(`AWS4${secretAccessKey}`);
  const kDate = await hmacSha256(kSecret, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function base64ToUint8Array(base64) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function getR2Config(env = {}) {
  const accountId = String(env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(env.R2_BUCKET_NAME || '').trim();
  let publicUrl = String(env.R2_PUBLIC_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (publicUrl && !/^https?:\/\//i.test(publicUrl)) {
    publicUrl = `https://${publicUrl}`;
  }

  const nativeBucketBinding =
    env.R2_BUCKET || env.BUCKET || env.WALKATHAWA || null;

  const isConfigured = Boolean(
    nativeBucketBinding ||
      (accountId &&
        accessKeyId &&
        secretAccessKey &&
        bucketName &&
        !accountId.startsWith('YOUR_') &&
        !accessKeyId.startsWith('YOUR_') &&
        !secretAccessKey.startsWith('YOUR_'))
  );

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicUrl,
    nativeBucketBinding,
    isConfigured,
  };
}

async function signedR2Request({
  method,
  objectKey,
  bodyBytes = new Uint8Array(0),
  contentType = '',
  cacheControl = '',
  config,
}) {
  const { accountId, accessKeyId, secretAccessKey, bucketName } = config;
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const encodedKey = objectKey
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
  const canonicalUri = `/${encodeRfc3986(bucketName)}/${encodedKey}`;
  const canonicalQueryString = '';

  const payloadHash = await sha256Hex(bodyBytes);

  const headersToSign = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  if (contentType) headersToSign['content-type'] = contentType;
  if (cacheControl) headersToSign['cache-control'] = cacheControl;

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${String(headersToSign[k]).trim()}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalRequestHash = await sha256Hex(encoder.encode(canonicalRequest));
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    canonicalRequestHash,
  ].join('\n');

  const signingKey = await getSigningKey(secretAccessKey, dateStamp, region, service);
  const sigBytes = await hmacSha256(signingKey, stringToSign);
  const signature = Array.from(sigBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const authorizationHeader = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const fetchHeaders = {
    Authorization: authorizationHeader,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) fetchHeaders['Content-Type'] = contentType;
  if (cacheControl) fetchHeaders['Cache-Control'] = cacheControl;

  const endpointUrl = `https://${host}${canonicalUri}`;

  return fetch(endpointUrl, {
    method,
    headers: fetchHeaders,
    body:
      method === 'GET' || method === 'HEAD' || method === 'DELETE'
        ? undefined
        : bodyBytes,
  });
}

function extractKeyFromUrlOrKey(input, publicUrl) {
  if (!input) return '';
  const trimmed = String(input).trim();
  if (trimmed.startsWith('posts/')) return trimmed;

  try {
    if (trimmed.includes('/api/r2?key=')) {
      const qs = trimmed.split('/api/r2?key=')[1];
      return decodeURIComponent(qs.split('&')[0]);
    }
    if (publicUrl && trimmed.startsWith(publicUrl)) {
      return trimmed.slice(publicUrl.length).replace(/^\/+/, '');
    }
    const parsed = new URL(trimmed);
    const pathClean = parsed.pathname.replace(/^\/+/, '');
    if (pathClean.startsWith('posts/')) {
      return decodeURIComponent(pathClean);
    }
  } catch {
    // ignore URL parse error
  }
  return '';
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

async function handleR2Request(request, env) {
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const config = getR2Config(env);

  if (method === 'GET') {
    const urlObj = new URL(request.url);
    const key = urlObj.searchParams.get('key') || '';

    if (!key) {
      return new Response(
        JSON.stringify({
          configured: config.isConfigured,
          bucket:
            config.bucketName ||
            (config.nativeBucketBinding ? 'bound-r2-bucket' : null),
          publicUrl: config.publicUrl || null,
          hasPublicUrl: Boolean(config.publicUrl),
        }),
        {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }

    if (!config.isConfigured) {
      return new Response(
        JSON.stringify({
          error:
            'Cloudflare R2 credentials are not configured in Cloudflare Workers environment variables.',
        }),
        {
          status: 503,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }

    try {
      if (
        config.nativeBucketBinding &&
        typeof config.nativeBucketBinding.get === 'function'
      ) {
        const obj = await config.nativeBucketBinding.get(key);
        if (!obj) {
          return new Response('Image not found in R2', {
            status: 404,
            headers: corsHeaders,
          });
        }
        const headers = new Headers(corsHeaders);
        obj.writeHttpMetadata(headers);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return new Response(obj.body, { status: 200, headers });
      }

      const r2Resp = await signedR2Request({
        method: 'GET',
        objectKey: key,
        config,
      });

      if (!r2Resp.ok) {
        return new Response('Image not found in R2', {
          status: r2Resp.status,
          headers: corsHeaders,
        });
      }

      const contentType = r2Resp.headers.get('content-type') || 'image/webp';
      return new Response(r2Resp.body, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    } catch (err) {
      return new Response(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Failed to fetch from R2',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  if (method === 'POST') {
    if (!config.isConfigured) {
      return new Response(
        JSON.stringify({
          error:
            'Cloudflare R2 environment variables (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME) are not set.',
        }),
        {
          status: 503,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }

    try {
      const body = await request.json();
      let {
        fileName = 'story.webp',
        contentType = 'image/webp',
        base64Data = '',
        sourceUrl = '',
        customKey = '',
      } = body;

      let bodyBytes;

      if (sourceUrl && /^https?:\/\//i.test(String(sourceUrl).trim())) {
        const cleanSourceUrl = String(sourceUrl).trim();
        if (config.publicUrl && cleanSourceUrl.startsWith(config.publicUrl)) {
          return new Response(
            JSON.stringify({
              url: cleanSourceUrl,
              key: extractKeyFromUrlOrKey(cleanSourceUrl, config.publicUrl),
            }),
            {
              status: 200,
              headers: {
                ...corsHeaders,
                'Content-Type': 'application/json; charset=utf-8',
              },
            }
          );
        }

        const remoteResp = await fetch(cleanSourceUrl);
        if (!remoteResp.ok) {
          throw new Error(
            `Failed to fetch remote image from URL (HTTP ${remoteResp.status}).`
          );
        }
        contentType =
          remoteResp.headers.get('content-type')?.split(';')[0].trim() ||
          'image/jpeg';
        const arrBuf = await remoteResp.arrayBuffer();
        bodyBytes = new Uint8Array(arrBuf);
      } else {
        const rawStr = String(base64Data || '');
        if (rawStr.startsWith('data:')) {
          const match = rawStr.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            contentType = match[1];
            bodyBytes = base64ToUint8Array(match[2]);
          }
        }
        if (!bodyBytes) {
          const cleanBase64 = rawStr.includes(',')
            ? rawStr.split(',')[1]
            : rawStr;
          if (!cleanBase64) {
            return new Response(
              JSON.stringify({ error: 'Missing image data.' }),
              {
                status: 400,
                headers: {
                  ...corsHeaders,
                  'Content-Type': 'application/json; charset=utf-8',
                },
              }
            );
          }
          bodyBytes = base64ToUint8Array(cleanBase64);
        }
      }

      const ext =
        contentType === 'image/jpeg'
          ? 'jpg'
          : contentType === 'image/png'
          ? 'png'
          : contentType === 'image/gif'
          ? 'gif'
          : 'webp';

      const safeBaseName =
        String(fileName)
          .replace(/\.[^/.]+$/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || 'image';

      const randBytes = new Uint8Array(4);
      crypto.getRandomValues(randBytes);
      const uniqueSuffix = Array.from(randBytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const objectKey = customKey
        ? String(customKey).replace(/^\/+/, '')
        : `posts/${Date.now()}-${uniqueSuffix}-${safeBaseName}.${ext}`;
      const cacheControl = 'public, max-age=31536000, immutable';

      if (
        config.nativeBucketBinding &&
        typeof config.nativeBucketBinding.put === 'function'
      ) {
        await config.nativeBucketBinding.put(objectKey, bodyBytes, {
          httpMetadata: {
            contentType,
            cacheControl,
          },
        });
      } else {
        const r2Resp = await signedR2Request({
          method: 'PUT',
          objectKey,
          bodyBytes,
          contentType,
          cacheControl,
          config,
        });

        if (!r2Resp.ok) {
          const errText = await r2Resp.text().catch(() => '');
          return new Response(
            JSON.stringify({
              error: `Cloudflare R2 upload failed (HTTP ${r2Resp.status}). ${errText.slice(
                0,
                200
              )}`,
            }),
            {
              status: 502,
              headers: {
                ...corsHeaders,
                'Content-Type': 'application/json; charset=utf-8',
              },
            }
          );
        }
      }

      const imageUrl = config.publicUrl
        ? `${config.publicUrl}/${objectKey}`
        : `${SITE_ORIGIN}/api/r2?key=${encodeURIComponent(objectKey)}`;

      return new Response(
        JSON.stringify({
          url: imageUrl,
          key: objectKey,
        }),
        {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({
          error:
            err instanceof Error
              ? err.message
              : 'Failed to upload image to R2.',
        }),
        {
          status: 500,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }
  }

  if (method === 'DELETE') {
    if (!config.isConfigured) {
      return new Response(
        JSON.stringify({ deleted: false, reason: 'R2 not configured' }),
        {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }

    try {
      const body = await request.json();
      const targetKey = extractKeyFromUrlOrKey(
        body.key || body.url || '',
        config.publicUrl
      );

      if (!targetKey) {
        return new Response(
          JSON.stringify({ deleted: false, reason: 'Not an R2 object key' }),
          {
            status: 200,
            headers: {
              ...corsHeaders,
              'Content-Type': 'application/json; charset=utf-8',
            },
          }
        );
      }

      if (
        config.nativeBucketBinding &&
        typeof config.nativeBucketBinding.delete === 'function'
      ) {
        await config.nativeBucketBinding.delete(targetKey);
        return new Response(
          JSON.stringify({ deleted: true, key: targetKey }),
          {
            status: 200,
            headers: {
              ...corsHeaders,
              'Content-Type': 'application/json; charset=utf-8',
            },
          }
        );
      }

      const r2Resp = await signedR2Request({
        method: 'DELETE',
        objectKey: targetKey,
        config,
      });

      return new Response(
        JSON.stringify({
          deleted: r2Resp.ok || r2Resp.status === 204,
          key: targetKey,
        }),
        {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({
          error:
            err instanceof Error
              ? err.message
              : 'Failed to delete image from R2.',
        }),
        {
          status: 500,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }
  }

  return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
}

function resolveCanonicalPath(rawPathname) {
  let cleanPathname =
    rawPathname === '/' ? '/' : rawPathname.replace(/\/+$/, '') || '/';

  // 1. Strip /index.html or .html extension on page routes (except /404.html and site verification files)
  if (cleanPathname.toLowerCase() === '/index.html' || cleanPathname.toLowerCase() === '/index.htm') {
    cleanPathname = '/';
  } else if (
    cleanPathname.toLowerCase().endsWith('.html') &&
    cleanPathname.toLowerCase() !== '/404.html' &&
    cleanPathname.toLowerCase() !== '/089fadaa5d83b12536442cc36fe86f96.html'
  ) {
    cleanPathname = cleanPathname.slice(0, -5) || '/';
  }

  // 2. Normalize singular or alternate route prefixes (/post/ -> /posts/, /story/ -> /posts/, /category/ -> /categories/, /collection/ -> /collections/)
  if (cleanPathname.startsWith('/post/')) {
    cleanPathname = `/posts/${cleanPathname.slice('/post/'.length)}`;
  } else if (cleanPathname.startsWith('/story/')) {
    cleanPathname = `/posts/${cleanPathname.slice('/story/'.length)}`;
  } else if (cleanPathname.startsWith('/stories/')) {
    cleanPathname = `/posts/${cleanPathname.slice('/stories/'.length)}`;
  } else if (cleanPathname === '/stories') {
    cleanPathname = '/posts';
  } else if (cleanPathname.startsWith('/category/')) {
    cleanPathname = `/categories/${cleanPathname.slice('/category/'.length)}`;
  } else if (cleanPathname.startsWith('/collection/')) {
    cleanPathname = `/collections/${cleanPathname.slice('/collection/'.length)}`;
  }

  let decodedPathname = cleanPathname;
  try {
    decodedPathname = decodeURIComponent(cleanPathname);
  } catch {
    // keep raw path if malformed encoding
  }

  const directTarget =
    LEGACY_REDIRECTS[cleanPathname] ||
    LEGACY_REDIRECTS[decodedPathname] ||
    LEGACY_REDIRECTS[cleanPathname.toLowerCase()] ||
    LEGACY_REDIRECTS[decodedPathname.toLowerCase()];
  if (directTarget) {
    return directTarget;
  }

  // 3. Romanize percent-encoded Sinhala slugs under /categories/:slug, /collections/:slug, or /posts/:slug
  if (decodedPathname.startsWith('/categories/')) {
    const rawSeg = decodedPathname.slice('/categories/'.length);
    if (/[^\x00-\x7F]/.test(rawSeg)) {
      return `/categories/${getTaxonomySlug(rawSeg)}`;
    }
  } else if (decodedPathname.startsWith('/collections/')) {
    const rawSeg = decodedPathname.slice('/collections/'.length);
    if (/[^\x00-\x7F]/.test(rawSeg)) {
      return `/collections/${getTaxonomySlug(rawSeg)}`;
    }
  } else if (decodedPathname.startsWith('/posts/')) {
    const rawSeg = decodedPathname.slice('/posts/'.length);
    if (/[^\x00-\x7F]/.test(rawSeg)) {
      const roman = getTaxonomySlug(rawSeg);
      const match = (STATIC_ARCHIVE_INDEX.posts || []).find(
        (p) => p.slug === roman || roman.startsWith(p.slug) || p.slug.startsWith(roman)
      );
      return `/posts/${match ? match.slug : roman}`;
    }
  } else if (
    decodedPathname.length > 1 &&
    !decodedPathname.slice(1).includes('/') &&
    /[^\x00-\x7F]/.test(decodedPathname)
  ) {
    // Root-level Sinhala story URL (e.g. /%E0%B6%A2%E0%B7%8F%E0%B6%B1%E0%B7%94...)
    const roman = getTaxonomySlug(decodedPathname.slice(1));
    const match = (STATIC_ARCHIVE_INDEX.posts || []).find(
      (p) => p.slug === roman || roman.startsWith(p.slug) || p.slug.startsWith(roman)
    );
    if (match) {
      return `/posts/${match.slug}`;
    }
  } else if (
    cleanPathname.length > 1 &&
    !cleanPathname.slice(1).includes('/') &&
    !/\.[a-z0-9]{2,8}$/i.test(cleanPathname)
  ) {
    // Root-level ASCII story slug redirect (e.g. /janu-akka -> /posts/janu-akka)
    const lowerSeg = cleanPathname.slice(1).toLowerCase();
    const match = (STATIC_ARCHIVE_INDEX.posts || []).find(
      (p) => p.slug === lowerSeg || p.id === lowerSeg
    );
    if (match) {
      return `/posts/${match.slug}`;
    }
  }

  // 4. Lowercase ASCII page routes (e.g. /Posts/Janu-Akka -> /posts/janu-akka) while preserving static assets
  if (
    !cleanPathname.startsWith('/assets/') &&
    !cleanPathname.startsWith('/api/') &&
    !cleanPathname.startsWith('/fonts/') &&
    !/\.[a-z0-9]{2,8}$/i.test(cleanPathname) &&
    /[A-Z]/.test(cleanPathname)
  ) {
    const lowerPath = cleanPathname.toLowerCase();
    return LEGACY_REDIRECTS[lowerPath] || lowerPath;
  }

  return cleanPathname;
}

function getMaxPagesForArchivePath(cleanPathname) {
  const allPosts = (STATIC_ARCHIVE_INDEX.posts || []).filter(
    (p) => p.published !== false && (!p.canonicalSlug || p.canonicalSlug === p.slug)
  );
  const perPage = 30;
  if (cleanPathname === '/' || cleanPathname === '/posts') {
    return Math.max(1, Math.ceil(allPosts.length / perPage));
  }
  if (cleanPathname.startsWith('/categories/')) {
    const slug = cleanPathname.slice('/categories/'.length);
    const count = allPosts.filter(
      (p) => (p.categorySlug || getTaxonomySlug(p.category)) === slug
    ).length;
    return Math.max(1, Math.ceil(count / perPage));
  }
  if (cleanPathname.startsWith('/collections/')) {
    const slug = cleanPathname.slice('/collections/'.length);
    const count = allPosts.filter(
      (p) => (p.collectionSlug || getTaxonomySlug(p.collection)) === slug
    ).length;
    return Math.max(1, Math.ceil(count / perPage));
  }
  return 1;
}

function buildCanonicalSearchParams(url, cleanPathname) {
  if (!url.search || url.search === '?') return '';
  const sp = new URLSearchParams(url.search);
  let changed = false;

  // Strip common tracking parameters (utm_*, fbclid, gclid, _ga, etc.)
  for (const key of Array.from(sp.keys())) {
    if (
      /^utm_/i.test(key) ||
      /^(fbclid|gclid|msclkid|_ga|_gl|mc_cid|mc_eid|ref)$/i.test(key)
    ) {
      sp.delete(key);
      changed = true;
    }
  }

  const isArchiveListingRoute =
    cleanPathname === '/' ||
    cleanPathname === '/posts' ||
    cleanPathname.startsWith('/categories/') ||
    cleanPathname.startsWith('/collections/');

  // Strip ?page=1, non-numeric, or out-of-range page params so they 301-redirect to canonical page 1
  if (sp.has('page')) {
    const rawPage = (sp.get('page') || '').trim();
    const parsedPage = Number.parseInt(rawPage, 10);
    const maxPages = isArchiveListingRoute
      ? getMaxPagesForArchivePath(cleanPathname)
      : 1;
    if (
      !isArchiveListingRoute ||
      !/^\d+$/.test(rawPage) ||
      !Number.isFinite(parsedPage) ||
      parsedPage <= 1 ||
      parsedPage > maxPages
    ) {
      sp.delete('page');
      changed = true;
    }
  }

  // Strip all query params on story detail, directory index, or static legal pages
  if (
    cleanPathname.startsWith('/posts/') ||
    cleanPathname === '/categories' ||
    cleanPathname === '/collections' ||
    cleanPathname === '/about' ||
    cleanPathname === '/contact' ||
    cleanPathname === '/privacy-policy' ||
    cleanPathname === '/terms-and-conditions'
  ) {
    if (Array.from(sp.keys()).length > 0) {
      return '';
    }
  }

  if (!changed) return url.search;
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export default {
  async fetch(request, env = {}, ctx) {
    try {
      const fetchFn = typeof env.FETCH_FN === 'function' ? env.FETCH_FN : fetch;
      const edgeCache =
        typeof caches !== 'undefined' && caches && caches.default
          ? caches.default
          : null;
      const url = new URL(request.url);
      const hostname = url.hostname.toLowerCase();
      const pathname = url.pathname;
      const method = request.method.toUpperCase();

      // 1. Permanent 1-to-1 301 Redirects from old domains (walkathawa.site, www.walkathawa.site)
      //    and www.walkathawa.com -> https://walkathawa.com (single-hop, preserving exact canonical path + clean query)
      if (REDIRECT_SOURCE_HOSTS.has(hostname)) {
        const finalPath = resolveCanonicalPath(pathname);
        if (url.searchParams.has('s')) {
          const sQuery = (url.searchParams.get('s') || '').trim();
          const searchTarget = sQuery
            ? `${SITE_ORIGIN}/search?q=${encodeURIComponent(sQuery)}`
            : `${SITE_ORIGIN}/search`;
          return Response.redirect(searchTarget, 301);
        }
        const cleanSearch = buildCanonicalSearchParams(url, finalPath);
        const target = `${SITE_ORIGIN}${finalPath}${cleanSearch}`;
        return Response.redirect(target, 301);
      }

      // 2. Cloudflare R2 API endpoint (/api/r2)
      if (pathname === '/api/r2' || pathname.startsWith('/api/r2/')) {
        return await handleR2Request(request, env);
      }

      // 3. Sitemap & RSS cache revalidation webhook (/api/sitemap-revalidate)
      if (pathname === '/api/sitemap-revalidate') {
        if (method === 'OPTIONS') {
          return new Response(null, { status: 200, headers: corsHeaders });
        }
        if (method !== 'POST') {
          return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
            status: 405,
            headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
          });
        }
        cachedSeoKeywords = null;
        cachedSeoKeywordsAt = 0;
        if (edgeCache) {
          const sitemapCacheKey = new Request(`${SITE_ORIGIN}/sitemap.xml`, { method: 'GET' });
          const rssCacheKey = new Request(`${SITE_ORIGIN}/rss.xml`, { method: 'GET' });
          await Promise.all([
            edgeCache.delete(sitemapCacheKey).catch(() => {}),
            edgeCache.delete(rssCacheKey).catch(() => {}),
          ]);
        }
        if (env.CLOUDFLARE_DEPLOY_HOOK_URL) {
          const hookCall = fetchFn(env.CLOUDFLARE_DEPLOY_HOOK_URL, {
            method: 'POST',
          }).catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(hookCall);
          }
        }
        return new Response(JSON.stringify({ ok: true, revalidated: true }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }

      // 3b. IndexNow push endpoint (/api/indexnow) for Bing, Yandex, DuckDuckGo, Naver, Seznam, Yep
      if (pathname === '/api/indexnow') {
        if (method === 'OPTIONS') {
          return new Response(null, { status: 200, headers: corsHeaders });
        }
        if (method !== 'POST') {
          return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
            status: 405,
            headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
          });
        }
        const indexNowKey = getIndexNowKey(env);
        let body = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }
        const rawUrls = Array.isArray(body.urls)
          ? body.urls
          : body.url
          ? [body.url]
          : [`${SITE_ORIGIN}/`, `${SITE_ORIGIN}/posts`];
        const urlList = Array.from(
          new Set(
            rawUrls
              .filter((u) => typeof u === 'string' && u.trim())
              .map((u) => {
                try {
                  const parsed = new URL(u, SITE_ORIGIN);
                  const clean =
                    parsed.pathname === '/'
                      ? '/'
                      : parsed.pathname.replace(/\/+$/, '') || '/';
                  if (isAdminPath(clean)) return '';
                  return `${SITE_ORIGIN}${clean}`;
                } catch {
                  return '';
                }
              })
              .filter(Boolean)
          )
        ).slice(0, 100);

        if (!indexNowKey || urlList.length === 0) {
          return new Response(
            JSON.stringify({ ok: false, skipped: true, urlCount: 0 }),
            {
              status: 400,
              headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
            }
          );
        }

        let pingStatus = 202;
        let pingOk = false;
        try {
          const pingResp = await fetchFn(INDEXNOW_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({
              host: CANONICAL_HOST,
              key: indexNowKey,
              keyLocation: `${SITE_ORIGIN}/${indexNowKey}.txt`,
              urlList,
            }),
          });
          pingStatus = pingResp.status;
          pingOk = pingResp.ok || pingResp.status === 200 || pingResp.status === 202;
        } catch {
          pingStatus = 502;
          pingOk = false;
        }

        return new Response(
          JSON.stringify({ ok: pingOk, status: pingStatus, urlCount: urlList.length, urlList }),
          {
            status: pingOk ? 200 : 202,
            headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
          }
        );
      }

      // 4. Legacy WordPress search query parameter (?s=...) -> 301 redirect to /search?q=...
      if (url.searchParams.has('s')) {
        const sVal = (url.searchParams.get('s') || '').trim();
        const searchDest = sVal
          ? new URL(`/search?q=${encodeURIComponent(sVal)}`, url.origin).toString()
          : new URL('/search', url.origin).toString();
        return Response.redirect(searchDest, 301);
      }

      // 4a. Single-hop 301 canonicalization for HTTP->HTTPS, trailing slashes, .html suffixes, capitalization & legacy redirects
      const isPlainHttpOnPrimary =
        hostname === CANONICAL_HOST && url.protocol === 'http:';
      const hasTrailingSlash = pathname.length > 1 && pathname.endsWith('/');
      const cleanPathname =
        pathname === '/' ? '/' : pathname.replace(/\/+$/, '') || '/';
      const resolvedPath = resolveCanonicalPath(pathname);
      const cleanSearch = buildCanonicalSearchParams(url, resolvedPath);

      if (
        isPlainHttpOnPrimary ||
        hasTrailingSlash ||
        resolvedPath !== cleanPathname ||
        cleanSearch !== url.search
      ) {
        const baseOrigin =
          hostname === CANONICAL_HOST ? SITE_ORIGIN : url.origin;
        const destUrl = new URL(
          `${resolvedPath}${cleanSearch}`,
          baseOrigin
        ).toString();
        return Response.redirect(destUrl, 301);
      }

      // 4b. IndexNow verification key text file (/<key>.txt)
      const activeIndexNowKey = getIndexNowKey(env);
      if (activeIndexNowKey && cleanPathname === `/${activeIndexNowKey}.txt`) {
        const keyHeaders = {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'Access-Control-Allow-Origin': '*',
        };
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: keyHeaders });
        }
        return new Response(activeIndexNowKey, { status: 200, headers: keyHeaders });
      }

      // 5. robots.txt
      if (cleanPathname === '/robots.txt') {
        const headers = {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=3600, s-maxage=3600',
          'Access-Control-Allow-Origin': '*',
        };
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers });
        }
        return new Response(ROBOTS_TXT, { status: 200, headers });
      }

      // 5b. RSS 2.0 feed (/rss.xml) for alternative search engines & feed crawlers
      if (cleanPathname === '/rss.xml') {
        const rssCacheKey = new Request(`${SITE_ORIGIN}/rss.xml`, { method: 'GET' });
        if (edgeCache) {
          const cached = await edgeCache.match(rssCacheKey);
          if (cached) {
            if (method === 'HEAD') {
              return new Response(null, { status: 200, headers: cached.headers });
            }
            return cached;
          }
        }
        const rssHeaders = {
          'Content-Type': 'application/rss+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=300, s-maxage=300',
          'Access-Control-Allow-Origin': '*',
        };
        let rssBody = null;
        if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
          const staticRss = await env.ASSETS.fetch(
            new Request(new URL('/rss.xml', url.origin).toString())
          );
          if (staticRss && staticRss.ok) {
            rssBody = await staticRss.text();
          }
        }
        if (!rssBody) {
          rssBody = buildRssXmlFromPosts(STATIC_ARCHIVE_INDEX.posts || []);
        }
        const rssResp = new Response(rssBody, { status: 200, headers: rssHeaders });
        if (edgeCache) {
          const putPromise = edgeCache.put(rssCacheKey, rssResp.clone()).catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(putPromise);
          } else {
            await putPromise;
          }
        }
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: rssHeaders });
        }
        return rssResp;
      }

      // 6. Dynamic edge-cached /sitemap.xml synchronized with Firestore (also redirect legacy /sitemap_index.xml -> /sitemap.xml)
      if (cleanPathname === '/sitemap_index.xml' || cleanPathname === '/sitemap-index.xml') {
        return Response.redirect(`${SITE_ORIGIN}/sitemap.xml`, 301);
      }

      if (cleanPathname === '/sitemap.xml') {
        const cacheKey = new Request(`${SITE_ORIGIN}/sitemap.xml`, { method: 'GET' });
        if (edgeCache) {
          const cached = await edgeCache.match(cacheKey);
          if (cached) {
            if (method === 'HEAD') {
              return new Response(null, { status: 200, headers: cached.headers });
            }
            return cached;
          }
        }

        const liveXmlBody = await fetchLiveFirestoreSitemap(env, fetchFn);
        let xmlBody = liveXmlBody;
        if (!xmlBody && env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
          const staticResp = await env.ASSETS.fetch(
            new Request(new URL('/sitemap.xml', url.origin).toString())
          );
          if (staticResp && staticResp.ok) {
            xmlBody = await staticResp.text();
          }
        }
        if (!xmlBody) {
          xmlBody = buildSitemapXmlFromDataset(STATIC_ARCHIVE_INDEX);
        }

        const isLiveSitemap = Boolean(liveXmlBody);
        const xmlHeaders = {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': isLiveSitemap
            ? 'public, max-age=21600, s-maxage=21600'
            : 'public, max-age=60, s-maxage=60',
          'Access-Control-Allow-Origin': '*',
        };

        const response = new Response(xmlBody, { status: 200, headers: xmlHeaders });
        if (edgeCache && isLiveSitemap) {
          const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(putPromise);
          } else {
            await putPromise;
          }
        }
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: xmlHeaders });
        }
        return response;
      }

      // 7. Static assets & flat prerendered HTML via Cloudflare ASSETS binding
      if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        const hasFileExtension = /\.[a-z0-9]{2,8}$/i.test(cleanPathname);

        // Allow client-side /admin route to load SPA shell with 200 OK & noindex header (without popunder/ad scripts)
        if (isAdminPath(cleanPathname)) {
          const indexResp = await env.ASSETS.fetch(
            new Request(new URL('/index.html', url.origin).toString())
          );
          if (indexResp && indexResp.ok) {
            const adminHeaders = {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-cache',
              'X-Robots-Tag': 'noindex, nofollow',
            };
            if (method === 'HEAD') {
              return new Response(null, {
                status: 200,
                headers: adminHeaders,
              });
            }
            const adminHtml = stripSiteAdsFromHtml(await indexResp.text());
            return new Response(adminHtml, {
              status: 200,
              headers: adminHeaders,
            });
          }
        }

        // Direct flat-file lookup for extensionless routes (/posts -> /posts.html, /posts/janu-akka -> /posts/janu-akka.html)
        if (!hasFileExtension) {
          const pageNum = Number.parseInt(url.searchParams.get('page') || '', 10);
          const isPaginatedArchive =
            Number.isFinite(pageNum) &&
            pageNum > 1 &&
            (cleanPathname === '/' ||
              cleanPathname === '/posts' ||
              cleanPathname.startsWith('/categories/') ||
              cleanPathname.startsWith('/collections/'));

          // Serve dedicated prerendered paginated HTML file (dist/__page/index-2.html, dist/__page/posts-2.html)
          // so Googlebot receives complete server-rendered HTML with stories 31-60 (Page 2) and 61-76 (Page 3)
          if (isPaginatedArchive) {
            const paginatedAssetPath =
              cleanPathname === '/'
                ? `/__page/index-${pageNum}.html`
                : cleanPathname === '/posts'
                ? `/__page/posts-${pageNum}.html`
                : cleanPathname.startsWith('/categories/')
                ? `/__page/categories-${cleanPathname.slice('/categories/'.length)}-${pageNum}.html`
                : `/__page/collections-${cleanPathname.slice('/collections/'.length)}-${pageNum}.html`;

            const paginatedResp = await env.ASSETS.fetch(
              new Request(new URL(paginatedAssetPath, url.origin).toString())
            );
            if (paginatedResp && paginatedResp.status === 200) {
              const pageHeaders = new Headers(paginatedResp.headers);
              pageHeaders.set('Content-Type', 'text/html; charset=utf-8');
              if (method === 'HEAD') {
                return new Response(null, { status: 200, headers: pageHeaders });
              }
              const liveKeywords = await fetchLiveSiteSeoKeywords(env, fetchFn);
              if (liveKeywords.length > 0) {
                const pageHtml = injectSeoKeywordsIntoHtml(
                  await paginatedResp.text(),
                  liveKeywords
                );
                return new Response(pageHtml, {
                  status: 200,
                  headers: pageHeaders,
                });
              }
              return new Response(paginatedResp.body, {
                status: 200,
                headers: pageHeaders,
              });
            }
          }

          const targetAssetPath =
            cleanPathname === '/' ? '/index.html' : `${cleanPathname}.html`;
          const htmlResp = await env.ASSETS.fetch(
            new Request(new URL(targetAssetPath, url.origin).toString())
          );
          if (htmlResp && htmlResp.status === 200) {
            const headers = new Headers(htmlResp.headers);
            headers.set('Content-Type', 'text/html; charset=utf-8');
            if (cleanPathname === '/search') {
              headers.set('X-Robots-Tag', 'noindex, follow');
            }

            if (method === 'HEAD') {
              return new Response(null, { status: 200, headers });
            }

            const liveKeywords = await fetchLiveSiteSeoKeywords(env, fetchFn);

            if (isPaginatedArchive) {
              const baseCanonical = `${SITE_ORIGIN}${cleanPathname}`;
              const paginatedCanonical = `${baseCanonical}?page=${pageNum}`;
              let htmlText = await htmlResp.text();
              htmlText = htmlText
                .replace(
                  /<link rel="canonical" href="[^"]*"\s*\/?>/i,
                  `<link rel="canonical" href="${paginatedCanonical}" />`
                )
                .replace(
                  /<meta property="og:url" content="[^"]*"\s*\/?>/i,
                  `<meta property="og:url" content="${paginatedCanonical}" />`
                )
                .replace(
                  /<title>([^<]*)<\/title>/i,
                  (_, t) =>
                    t.includes(`(Page ${pageNum})`)
                      ? `<title>${t}</title>`
                      : `<title>${t.replace(/\s*\|\s*Wal\s*Kathawa/i, ` (Page ${pageNum}) | Wal Kathawa`)}</title>`
                );
              if (liveKeywords.length > 0) {
                htmlText = injectSeoKeywordsIntoHtml(htmlText, liveKeywords);
              }
              return new Response(htmlText, {
                status: 200,
                headers,
              });
            }

            if (liveKeywords.length > 0) {
              const htmlText = injectSeoKeywordsIntoHtml(
                await htmlResp.text(),
                liveKeywords
              );
              return new Response(htmlText, {
                status: 200,
                headers,
              });
            }

            return new Response(htmlResp.body, {
              status: 200,
              headers,
            });
          }
        } else {
          // Static files with extensions (/assets/*, /fonts/*, /sitemaps/*, etc.)
          const assetResponse = await env.ASSETS.fetch(request);
          if (assetResponse && assetResponse.status !== 404) {
            if (cleanPathname.startsWith('/sitemaps/')) {
              const xmlHeaders = new Headers(assetResponse.headers);
              xmlHeaders.set('Content-Type', 'application/xml; charset=utf-8');
              xmlHeaders.set('Cache-Control', 'public, max-age=300, s-maxage=300');
              return new Response(method === 'HEAD' ? null : assetResponse.body, {
                status: assetResponse.status,
                headers: xmlHeaders,
              });
            }
            return assetResponse;
          }
        }

        // 8. Dynamic SSR fallback for newly published Firestore stories not yet in static build
        if (cleanPathname.startsWith('/posts/')) {
          const slug = cleanPathname.slice('/posts/'.length);
          if (slug && !slug.includes('/')) {
            const dynamicPost = await fetchDynamicFirestorePostBySlug(slug, env, fetchFn);
            if (dynamicPost) {
              const shellResp = await env.ASSETS.fetch(
                new Request(new URL('/index.html', url.origin).toString())
              );
              if (shellResp && shellResp.ok) {
                const shellHtml = await shellResp.text();
                const liveKeywords = await fetchLiveSiteSeoKeywords(env, fetchFn);
                const rendered = injectSeoKeywordsIntoHtml(
                  renderDynamicStoryHtml(shellHtml, dynamicPost),
                  liveKeywords
                );
                const headers = {
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'public, max-age=60, s-maxage=300',
                };
                return new Response(method === 'HEAD' ? null : rendered, {
                  status: 200,
                  headers,
                });
              }
            }
          }
        }

        // 9. Genuine HTTP 404 with static 404.html for all unknown/deleted paths
        const notFoundResp = await env.ASSETS.fetch(
          new Request(new URL('/404.html', url.origin).toString())
        );
        if (notFoundResp && notFoundResp.ok) {
          const headers = {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-Robots-Tag': 'noindex, follow',
          };
          if (method === 'HEAD') {
            return new Response(null, { status: 404, headers });
          }
          return new Response(notFoundResp.body, {
            status: 404,
            headers,
          });
        }
      }

      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex, follow' },
      });
    } catch (err) {
      return new Response(
        `Internal Server Error: ${err instanceof Error ? err.message : 'Unknown error'}`,
        {
          status: 500,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }
      );
    }
  },
};
