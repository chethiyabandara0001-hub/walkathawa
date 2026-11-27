import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc, Timestamp } from 'firebase/firestore';
import { buildRobotsTxt } from '../api/robots.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');
const dataFilePath = path.resolve(__dirname, '../src/data/prerenderedData.json');
const ORIGIN = 'https://walkathawa.com';

const LEGACY_SEED_POST_IDS = ['seed-1', 'seed-2', 'seed-3', 'seed-4', 'seed-5', 'seed-6'];
const LEGACY_DEFAULT_CATEGORIES = [
  'Investigative',
  'Architecture',
  'Technology',
  'Culture',
  'Environment',
  'Maritime',
];
const LEGACY_DEFAULT_COLLECTIONS = [
  'The Concrete Horizons',
  'Northern Latitudes',
  'Signal & Silence',
];

const SINHALA_INDEPENDENT_VOWELS = {
  අ: 'a',
  ආ: 'aa',
  ඇ: 'ae',
  ඈ: 'aae',
  ඉ: 'i',
  ඊ: 'ii',
  උ: 'u',
  ඌ: 'uu',
  ඍ: 'ri',
  ඎ: 'rii',
  ඏ: 'li',
  ඐ: 'lii',
  එ: 'e',
  ඒ: 'ee',
  ඓ: 'ai',
  ඔ: 'o',
  ඕ: 'oo',
  ඖ: 'au',
};

const SINHALA_CONSONANTS = {
  ක: 'k',
  ඛ: 'kh',
  ග: 'g',
  ඝ: 'gh',
  ඞ: 'ng',
  ඟ: 'nga',
  ච: 'ch',
  ඡ: 'chh',
  ජ: 'j',
  ඣ: 'jh',
  ඤ: 'ny',
  ඥ: 'gn',
  ඦ: 'nja',
  ට: 't',
  ඨ: 'th',
  ඩ: 'd',
  ඪ: 'dh',
  ණ: 'n',
  ඬ: 'nda',
  ත: 'th',
  ථ: 'thh',
  ද: 'd',
  ධ: 'dh',
  න: 'n',
  ඳ: 'nda',
  ප: 'p',
  ඵ: 'ph',
  බ: 'b',
  භ: 'bh',
  ම: 'm',
  ඹ: 'mba',
  ය: 'y',
  ර: 'r',
  ල: 'l',
  ව: 'w',
  ශ: 'sh',
  ෂ: 'sh',
  ස: 's',
  හ: 'h',
  ළ: 'l',
  ෆ: 'f',
};

const SINHALA_VOWEL_SIGNS = {
  '\u0DCA': '',
  '\u0DCF': 'a',
  '\u0DD0': 'ae',
  '\u0DD1': 'aae',
  '\u0DD2': 'i',
  '\u0DD3': 'ii',
  '\u0DD4': 'u',
  '\u0DD6': 'uu',
  '\u0DD8': 'ri',
  '\u0DD9': 'e',
  '\u0DDA': 'ee',
  '\u0DDB': 'ai',
  '\u0DDC': 'o',
  '\u0DDD': 'oo',
  '\u0DDE': 'au',
  '\u0DDF': 'li',
  '\u0DF2': 'rii',
  '\u0DF3': 'lii',
};

const SINHALA_MISC_SIGNS = {
  '\u0D82': 'n',
  '\u0D83': 'h',
};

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

const SINHALA_WORD_DICTIONARY = {
  අම්මාගේ: 'ammage',
  අම්මයි: 'ammai',
  අම්මා: 'amma',
  අම්ම: 'amma',
  පුතා: 'putha',
  පුතයි: 'puthai',
  අක්කාගේ: 'akkage',
  අක්කා: 'akka',
  අක්ක: 'akka',
  නංගිගේ: 'nangige',
  නංගි: 'nangi',
  නංගී: 'nangi',
  මල්ලි: 'malli',
  වයිෆ්ගේ: 'wifege',
  වයිෆ්: 'wife',
  බිරිඳ: 'birinda',
  තාත්තා: 'thaththa',
  තාත්ත: 'thaththa',
  දුව: 'duwa',
  පවුලේ: 'paule',
  සහෝදර: 'sahodara',
  සහෝදරී: 'sahodari',
  සමලිංගික: 'samalingika',
  වැඩිමහල්: 'wadimahal',
  බාල: 'bala',
  වෙනත්: 'wenath',
  සමග: 'samaga',
  අන්: 'an',
  අය: 'aya',
  හෝ: 'ho',
  මගේ: 'mage',
  කෙල්ල: 'kella',
  සිංහල: 'sinhala',
  වල්: 'wal',
  වැල: 'wela',
  කතා: 'katha',
  කතාව: 'kathawa',
  කොටස: 'kotasa',
  කොටස්: 'kotas',
  සියලුම: 'siyaluma',
  චිත්‍ර: 'chithra',
  අලුත්: 'aluth',
  රස: 'rasa',
  ගෙදර: 'gedara',
  එහා: 'eha',
  කැම්පස්: 'campus',
  ඇන්ටි: 'aunty',
  නැන්දා: 'nanda',
  මාමා: 'mama',
  සීයා: 'seeya',
  හොර: 'hora',
  ටීචර්: 'teacher',
  ස්පා: 'spa',
};

function romanizeSinhala(input) {
  if (!input) return '';
  let str = String(input)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();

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

function toRomanizedSlug(input, maxLen = 60) {
  const romanized = romanizeSinhala(input)
    .toLowerCase()
    .replace(/['’`"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  if (!romanized) return 'sinhala-wal-katha';

  if (romanized.length <= maxLen) return romanized;

  const sliced = romanized.slice(0, maxLen).replace(/-+$/g, '');
  const lastHyphen = sliced.lastIndexOf('-');
  if (lastHyphen >= 16) {
    return sliced.slice(0, lastHyphen);
  }
  return sliced || 'sinhala-wal-katha';
}

function deduplicateSlug(baseInput, usedSlugs, maxLen = 60) {
  const base = toRomanizedSlug(baseInput, maxLen);
  if (!usedSlugs.has(base)) {
    usedSlugs.add(base);
    return base;
  }

  let counter = 2;
  while (counter < 10000) {
    const suffix = `-${counter}`;
    const trimmedBase = base
      .slice(0, Math.max(1, maxLen - suffix.length))
      .replace(/-+$/g, '');
    const candidate = `${trimmedBase}${suffix}`;
    if (!usedSlugs.has(candidate)) {
      usedSlugs.add(candidate);
      return candidate;
    }
    counter++;
  }

  const fallback = `${base.slice(0, 50)}-${Date.now().toString(36)}`;
  usedSlugs.add(fallback);
  return fallback;
}

function isOpaqueOrLegacySlug(slug, id) {
  if (!slug) return true;
  const s = String(slug).trim();
  if (!s) return true;
  if (/^(story|post)-\d{3,}(-\d+)?$/i.test(s)) return true;
  if (/^\d+-[a-z0-9]{4,8}$/i.test(s)) return true;
  if (/-(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{5,8}$/i.test(s)) return true;
  if (/^[a-z0-9]{18,}$/i.test(s) && !s.includes('-')) return true;
  if (/[^\x00-\x7F]/.test(s)) return true;
  if (id && s === id && (/^(story|post)-/i.test(s) || /^\d+-/.test(s))) {
    return true;
  }
  return false;
}

function getTaxonomySlug(name) {
  const clean = String(name || '').trim();
  if (!clean) return 'all';
  const lower = clean.toLowerCase();
  if (KNOWN_TAXONOMY_SLUGS[lower]) {
    return KNOWN_TAXONOMY_SLUGS[lower];
  }
  return toRomanizedSlug(clean, 60);
}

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

function renderSitemapIndexXml(sitemaps) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemaps
  .map(
    (sm) => `  <sitemap>
    <loc>${escapeXml(sm.loc)}</loc>
    <lastmod>${escapeXml(sm.lastmod)}</lastmod>
  </sitemap>`
  )
  .join('\n')}
</sitemapindex>`;
}

async function generateSeoDataAndSitemap() {
  const defaultStaticLastmod = '2026-10-30';
  const discoveredCategories = new Set();
  const discoveredCollections = new Set();
  const rawPosts = [];
  let legacyCleaned = true;
  let initialArchiveSeeded = false;
  const deletedPostIds = new Set();
  const unpublishedPostIds = new Set();

  let existingSnapshot = { posts: [], categories: [], collections: [] };
  try {
    const rawExisting = await fs.readFile(dataFilePath, 'utf8');
    existingSnapshot = JSON.parse(rawExisting);
  } catch {
    // ignore if file does not exist yet
  }

  try {
    const rawConfig = await fs.readFile(
      path.resolve(__dirname, '../firebase-applet-config.json'),
      'utf8'
    );
    const firebaseConfig = JSON.parse(rawConfig);
    const dbId =
      firebaseConfig.firestoreDatabaseId &&
      firebaseConfig.firestoreDatabaseId !== '(default)'
        ? firebaseConfig.firestoreDatabaseId
        : '(default)';

    const checkUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/posts?key=${encodeURIComponent(
      firebaseConfig.apiKey
    )}&pageSize=1`;
    const checkResp = await fetch(checkUrl).catch(() => null);

    let postsSnap = null;
    let taxSnap = null;

    if (checkResp && checkResp.status !== 404) {
      const app = initializeApp(firebaseConfig);
      const db =
        dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);

      const withTimeout = (promise, ms = 3500) =>
        Promise.race([
          promise,
          new Promise((resolve) => setTimeout(() => resolve(null), ms)),
        ]);

      [postsSnap, taxSnap] = await Promise.all([
        withTimeout(getDocs(collection(db, 'posts')).catch(() => null)),
        withTimeout(getDoc(doc(db, 'settings', 'taxonomy')).catch(() => null)),
      ]);
    }

    if (taxSnap && typeof taxSnap.exists === 'function' && taxSnap.exists()) {
      const data = taxSnap.data();
      legacyCleaned = data?.legacyDefaultsRemoved !== false;
      initialArchiveSeeded = Boolean(data?.initialArchiveSeeded);
      if (Array.isArray(data?.deletedPostIds)) {
        for (const id of data.deletedPostIds) {
          const cleanId = String(id || '').trim();
          if (cleanId) deletedPostIds.add(cleanId);
        }
      }
      if (Array.isArray(data?.categories)) {
        for (const c of data.categories) {
          const clean = String(c || '').trim();
          if (clean && (legacyCleaned || !LEGACY_DEFAULT_CATEGORIES.includes(clean))) {
            discoveredCategories.add(clean);
          }
        }
      }
      if (Array.isArray(data?.collections)) {
        for (const c of data.collections) {
          const clean = String(c || '').trim();
          if (clean && (legacyCleaned || !LEGACY_DEFAULT_COLLECTIONS.includes(clean))) {
            discoveredCollections.add(clean);
          }
        }
      }
    }

    if (postsSnap && typeof postsSnap.forEach === 'function') {
      postsSnap.forEach((docSnap) => {
        if (LEGACY_SEED_POST_IDS.includes(docSnap.id)) return;
        if (deletedPostIds.has(docSnap.id)) return;
        const data = docSnap.data();
        if (data.published === false) {
          unpublishedPostIds.add(docSnap.id);
          return;
        }

        const rawCat = String(data.category || '').trim();
        const cat =
          LEGACY_DEFAULT_CATEGORIES.includes(rawCat) && !legacyCleaned ? '' : rawCat;
        if (cat) discoveredCategories.add(cat);

        const rawCol = String(data.collection || '').trim();
        const col =
          LEGACY_DEFAULT_COLLECTIONS.includes(rawCol) && !legacyCleaned ? '' : rawCol;
        if (col) discoveredCollections.add(col);

        const createdDate =
          data.createdAt instanceof Timestamp
            ? data.createdAt.toDate()
            : new Date('2026-10-30T00:00:00.000Z');
        const updatedDate =
          data.updatedAt instanceof Timestamp
            ? data.updatedAt.toDate()
            : createdDate;

        const imgs =
          Array.isArray(data.images) && data.images.length > 0
            ? data.images
            : data.coverImage
            ? [data.coverImage]
            : [];

        rawPosts.push({
          id: docSnap.id,
          title: String(data.title || 'Untitled Story'),
          rawSlug: String(data.slug || docSnap.id),
          legacySlug: String(data.legacySlug || data.slug || docSnap.id),
          excerpt: String(data.excerpt || ''),
          content: String(data.content || ''),
          category: cat,
          collection: col,
          coverImage: String(data.coverImage || imgs[0] || ''),
          images: imgs,
          authorEmail: String(data.authorEmail || 'chethiyabandara0001@gmail.com'),
          published: data.published !== false,
          createdAt: createdDate.toISOString(),
          updatedAt: updatedDate.toISOString(),
          createdTimeMs: createdDate.getTime(),
          updatedTimeMs: updatedDate.getTime(),
        });
      });
    }
  } catch (err) {
    console.warn('Firestore fetch warning during build:', err);
  }

  // Merge existingSnapshot.posts with Firestore posts unless Firestore archive is authoritative
  if (Array.isArray(existingSnapshot.posts) && !(initialArchiveSeeded && rawPosts.length > 0)) {
    const existingIds = new Set(rawPosts.map((p) => p.id));
    for (const item of existingSnapshot.posts) {
      const itemId = String(item.id);
      if (
        existingIds.has(itemId) ||
        deletedPostIds.has(itemId) ||
        unpublishedPostIds.has(itemId) ||
        item.published === false
      ) {
        continue;
      }
      const createdDate = item.createdAt
        ? new Date(item.createdAt)
        : new Date('2026-10-30T00:00:00.000Z');
      const updatedDate = item.updatedAt
        ? new Date(item.updatedAt)
        : createdDate;
      const cat = String(item.category || '').trim();
      const col = String(item.collection || '').trim();
      if (cat) discoveredCategories.add(cat);
      if (col) discoveredCollections.add(col);
      const imgs =
        Array.isArray(item.images) && item.images.length > 0
          ? item.images
          : item.coverImage
          ? [item.coverImage]
          : [];
      rawPosts.push({
        id: String(item.id),
        title: String(item.title || 'Untitled Story'),
        rawSlug: String(item.slug || item.id),
        legacySlug: String(item.legacySlug || item.slug || item.id),
        excerpt: String(item.excerpt || ''),
        content: String(item.content || ''),
        category: cat,
        collection: col,
        coverImage: String(item.coverImage || imgs[0] || ''),
        images: imgs,
        authorEmail: String(item.authorEmail || 'chethiyabandara0001@gmail.com'),
        published: item.published !== false,
        createdAt: createdDate.toISOString(),
        updatedAt: updatedDate.toISOString(),
        createdTimeMs: createdDate.getTime(),
        updatedTimeMs: updatedDate.getTime(),
      });
    }
  }

  if (Array.isArray(existingSnapshot.categories)) {
    for (const c of existingSnapshot.categories) {
      const clean = String(c || '').trim();
      if (clean) discoveredCategories.add(clean);
    }
  }

  if (Array.isArray(existingSnapshot.collections)) {
    for (const c of existingSnapshot.collections) {
      const clean = String(c || '').trim();
      if (clean) discoveredCollections.add(clean);
    }
  }

  // Assign deterministic romanized slugs (oldest-first so slugs never shift)
  const usedSlugs = new Set();
  const ascPosts = [...rawPosts].sort((a, b) => a.createdTimeMs - b.createdTimeMs);
  const slugById = new Map();

  for (const post of ascPosts) {
    if (
      post.rawSlug &&
      !isOpaqueOrLegacySlug(post.rawSlug, post.id) &&
      !usedSlugs.has(post.rawSlug)
    ) {
      usedSlugs.add(post.rawSlug);
      slugById.set(post.id, post.rawSlug);
    } else {
      const computed = deduplicateSlug(post.title || post.id, usedSlugs, 60);
      slugById.set(post.id, computed);
    }
  }

  const SCRAPED_BOILERPLATE_REGEX =
    /(As the initial scenes of this story unfold|We hope you found this first part of the story entertaining|Discover the charm of Wal Katha PDF stories|Get ready to be drawn into the unique narrative of|Journey through Sinhala Wal Katha Lokaya|Dive deep into the heart of Wal Katha PDF experiences|For readers who crave true-life tales,\s*Wal Katha Zone|Discover the intriguing true story of .* from the lens of Sex Katha)/i;

  function sanitizeStoryTextAndExcerpt(rawContent, rawExcerpt) {
    const rawParas = String(rawContent || '')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    const cleanedParas = [];
    for (const para of rawParas) {
      if (SCRAPED_BOILERPLATE_REGEX.test(para)) {
        continue;
      }
      if (
        cleanedParas.length > 0 &&
        cleanedParas[cleanedParas.length - 1] === para
      ) {
        continue;
      }
      cleanedParas.push(para);
    }

    const cleanContent =
      cleanedParas.length > 0 ? cleanedParas.join('\n\n') : String(rawContent || '').trim();

    let cleanExcerpt = String(rawExcerpt || '').trim();
    if (!cleanExcerpt || SCRAPED_BOILERPLATE_REGEX.test(cleanExcerpt)) {
      const firstSinhalaPara =
        cleanedParas.find((p) => /[\u0D80-\u0DFF]/.test(p)) ||
        cleanedParas[0] ||
        '';
      cleanExcerpt = firstSinhalaPara.replace(/\s+/g, ' ').trim().slice(0, 185);
    }

    return { cleanContent, cleanExcerpt };
  }

  // Sort newest-first for archive display
  const sortedPosts = [...rawPosts]
    .sort((a, b) => b.createdTimeMs - a.createdTimeMs)
    .map((p) => {
      const slug = slugById.get(p.id) || toRomanizedSlug(p.title || p.id, 60);
      const categorySlug = p.category ? getTaxonomySlug(p.category) : '';
      const collectionSlug = p.collection ? getTaxonomySlug(p.collection) : '';
      const { cleanContent, cleanExcerpt } = sanitizeStoryTextAndExcerpt(
        p.content,
        p.excerpt
      );
      // story-1793420768438 (allapu-gedara-akka) is a verbatim duplicate of story-1793462549840 (eha-gedara-akkagee-kukku)
      const canonicalSlug =
        p.id === 'story-1793420768438' && slug !== 'eha-gedara-akkagee-kukku'
          ? 'eha-gedara-akkagee-kukku'
          : undefined;

      return {
        id: p.id,
        title: p.title,
        slug,
        ...(canonicalSlug ? { canonicalSlug } : {}),
        legacySlug: p.legacySlug,
        excerpt: cleanExcerpt,
        content: cleanContent,
        category: p.category,
        categorySlug,
        collection: p.collection,
        collectionSlug,
        coverImage: p.coverImage,
        images: p.images,
        authorEmail: p.authorEmail,
        published: p.published,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };
    });

  const sortedCategories = Array.from(discoveredCategories).sort();
  const sortedCollections = Array.from(discoveredCollections).sort();

  // Save prerenderedData.json for synchronous React hydration & SSR prerender
  const prerenderPayload = {
    generatedAt: new Date().toISOString(),
    categories: sortedCategories,
    collections: sortedCollections,
    posts: sortedPosts,
  };
  await fs.mkdir(path.dirname(dataFilePath), { recursive: true });
  await fs.writeFile(dataFilePath, JSON.stringify(prerenderPayload, null, 2), 'utf8');

  // Compute accurate per-row lastmod
  const latestPostLastmod =
    sortedPosts.length > 0
      ? sortedPosts
          .map((p) => p.updatedAt.split('T')[0])
          .sort()
          .reverse()[0]
      : defaultStaticLastmod;

  const staticEntries = [
    { loc: `${ORIGIN}/`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '1.0' },
    { loc: `${ORIGIN}/posts`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '0.9' },
    { loc: `${ORIGIN}/categories`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '0.8' },
    { loc: `${ORIGIN}/collections`, lastmod: latestPostLastmod, changefreq: 'daily', priority: '0.8' },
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

  const categoryEntries = sortedCategories.map((cat) => {
    const catSlug = getTaxonomySlug(cat);
    const catPosts = sortedPosts.filter((p) => p.category === cat);
    const catLastmod =
      catPosts.length > 0
        ? catPosts
            .map((p) => p.updatedAt.split('T')[0])
            .sort()
            .reverse()[0]
        : latestPostLastmod;
    return {
      loc: `${ORIGIN}/categories/${catSlug}`,
      lastmod: catLastmod,
      changefreq: 'daily',
      priority: '0.8',
    };
  });

  const collectionEntries = sortedCollections.map((col) => {
    const colSlug = getTaxonomySlug(col);
    const colPosts = sortedPosts.filter((p) => p.collection === col);
    const colLastmod =
      colPosts.length > 0
        ? colPosts
            .map((p) => p.updatedAt.split('T')[0])
            .sort()
            .reverse()[0]
        : latestPostLastmod;
    return {
      loc: `${ORIGIN}/collections/${colSlug}`,
      lastmod: colLastmod,
      changefreq: 'daily',
      priority: '0.8',
    };
  });

  // Exclude duplicate non-canonical URLs from sitemap.xml
  const canonicalOnlyPosts = sortedPosts.filter(
    (p) => !p.canonicalSlug || p.canonicalSlug === p.slug
  );

  const postEntries = canonicalOnlyPosts.map((p) => ({
    loc: `${ORIGIN}/posts/${p.slug}`,
    lastmod: p.updatedAt.split('T')[0] || latestPostLastmod,
    changefreq: 'weekly',
    priority: '0.9',
  }));

  const allEntries = [
    ...staticEntries,
    ...categoryEntries,
    ...collectionEntries,
    ...postEntries,
  ];

  // Emit sitemap index if total URLs > 2,000, otherwise single urlset
  await fs.mkdir(publicDir, { recursive: true });
  if (allEntries.length > 2000) {
    const sitemapsDir = path.join(publicDir, 'sitemaps');
    await fs.mkdir(sitemapsDir, { recursive: true });

    const nonPostEntries = [...staticEntries, ...categoryEntries, ...collectionEntries];
    await fs.writeFile(
      path.join(sitemapsDir, 'pages.xml'),
      renderUrlsetXml(nonPostEntries),
      'utf8'
    );

    const sitemapIndexItems = [
      { loc: `${ORIGIN}/sitemaps/pages.xml`, lastmod: latestPostLastmod },
    ];

    const chunkSize = 2000;
    for (let i = 0; i < postEntries.length; i += chunkSize) {
      const shardNum = Math.floor(i / chunkSize) + 1;
      const chunk = postEntries.slice(i, i + chunkSize);
      const shardName = `posts-${shardNum}.xml`;
      await fs.writeFile(
        path.join(sitemapsDir, shardName),
        renderUrlsetXml(chunk),
        'utf8'
      );
      const shardLastmod = chunk
        .map((c) => c.lastmod)
        .sort()
        .reverse()[0];
      sitemapIndexItems.push({
        loc: `${ORIGIN}/sitemaps/${shardName}`,
        lastmod: shardLastmod || latestPostLastmod,
      });
    }

    await fs.writeFile(
      path.join(publicDir, 'sitemap.xml'),
      renderSitemapIndexXml(sitemapIndexItems),
      'utf8'
    );
  } else {
    await fs.writeFile(
      path.join(publicDir, 'sitemap.xml'),
      renderUrlsetXml(allEntries),
      'utf8'
    );
  }

  // Generate public/robots.txt
  const robots = buildRobotsTxt();
  await fs.writeFile(path.join(publicDir, 'robots.txt'), robots, 'utf8');

  // Generate public/_redirects for 301 legacy post/category/collection slugs
  let rawScrapedStories = [];
  try {
    const rawArchiveJson = await fs.readFile(
      path.join(publicDir, 'assets/aistudio/slpornhub_stories_aa269cb0.json'),
      'utf8'
    );
    const parsedArchive = JSON.parse(rawArchiveJson);
    if (Array.isArray(parsedArchive.stories)) {
      rawScrapedStories = parsedArchive.stories;
    }
  } catch {
    // ignore if raw archive not present
  }

  const reservedRootRoutes = new Set([
    '',
    'posts',
    'categories',
    'collections',
    'about',
    'contact',
    'privacy-policy',
    'terms-and-conditions',
    'search',
    'admin',
    'robots.txt',
    'sitemap.xml',
    'rss.xml',
    '404.html',
  ]);

  const redirectPairs = new Map();
  const addRedirectPair = (fromPath, toPath) => {
    const cleanFrom = String(fromPath || '').trim().replace(/\/+$/, '');
    const cleanTo = String(toPath || '').trim().replace(/\/+$/, '');
    if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return;
    const rootSegment = cleanFrom.replace(/^\/+/, '');
    if (!cleanFrom.slice(1).includes('/') && reservedRootRoutes.has(rootSegment.toLowerCase())) {
      return;
    }
    redirectPairs.set(cleanFrom, cleanTo);
  };

  for (const p of sortedPosts) {
    const canonicalPostPath = `/posts/${p.slug}`;
    if (p.id && p.id !== p.slug) {
      addRedirectPair(`/posts/${p.id}`, canonicalPostPath);
    }
    if (p.legacySlug && p.legacySlug !== p.slug && p.legacySlug !== p.id) {
      addRedirectPair(`/posts/${p.legacySlug}`, canonicalPostPath);
    }
    // Root-level canonical slug redirect (/janu-akka -> /posts/janu-akka)
    addRedirectPair(`/${p.slug}`, canonicalPostPath);

    // Sinhala hyphenated title slug (/posts/<encoded-sinhala-title> and /<encoded-sinhala-title>)
    const sinhalaTitleSlug = String(p.title || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '');
    if (sinhalaTitleSlug && sinhalaTitleSlug !== p.slug) {
      const encodedTitleSlug = encodeURIComponent(sinhalaTitleSlug);
      addRedirectPair(`/posts/${encodedTitleSlug}`, canonicalPostPath);
      addRedirectPair(`/${encodedTitleSlug}`, canonicalPostPath);
    }

    // Raw scraped WordPress slug (/posts/<raw-slug> and /<raw-slug>)
    const rawMatch = rawScrapedStories.find(
      (s) => `story-${s.id}` === p.id || s.title === p.title
    );
    if (rawMatch && rawMatch.slug) {
      const rawSlugClean = String(rawMatch.slug).trim().replace(/^\/+|\/+$/g, '');
      if (rawSlugClean && rawSlugClean !== p.slug) {
        const encodedRaw = encodeURIComponent(rawSlugClean);
        addRedirectPair(`/posts/${encodedRaw}`, canonicalPostPath);
        addRedirectPair(`/${encodedRaw}`, canonicalPostPath);
      }
    }
  }

  for (const cat of sortedCategories) {
    const catSlug = getTaxonomySlug(cat);
    const canonicalCatPath = `/categories/${catSlug}`;
    const encoded = encodeURIComponent(cat);
    if (encoded !== catSlug) {
      addRedirectPair(`/categories/${encoded}`, canonicalCatPath);
      addRedirectPair(`/category/${encoded}`, canonicalCatPath);
    }
    addRedirectPair(`/category/${catSlug}`, canonicalCatPath);
  }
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
  for (const col of sortedCollections) {
    const colSlug = getTaxonomySlug(col);
    const canonicalColPath = `/collections/${colSlug}`;
    const encoded = encodeURIComponent(col);
    if (encoded !== colSlug) {
      addRedirectPair(`/collections/${encoded}`, canonicalColPath);
      addRedirectPair(`/collection/${encoded}`, canonicalColPath);
    }
    addRedirectPair(`/collection/${colSlug}`, canonicalColPath);
  }

  const redirectLines = [
    '# 301 Redirects for legacy post IDs, WordPress slugs, and percent-encoded Sinhala category/collection URLs',
    ...Array.from(redirectPairs.entries()).map(([from, to]) => `${from} ${to} 301`),
  ];
  await fs.writeFile(
    path.join(publicDir, '_redirects'),
    `${redirectLines.join('\n')}\n`,
    'utf8'
  );

  // Generate public/rss.xml (RSS 2.0 feed for Bing, Yandex, feed aggregators & discovery)
  const rssItems = sortedPosts.slice(0, 50).map((p) => {
    const link = `${ORIGIN}/posts/${p.slug}`;
    const desc = String(p.excerpt || p.content || p.title || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
    const pubDate = new Date(p.createdAt || p.updatedAt).toUTCString();
    const catTag = p.category ? `\n      <category>${escapeXml(p.category)}</category>` : '';
    return `    <item>
      <title>${escapeXml(p.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(desc)}</description>${catTag}
    </item>`;
  });
  const rssLastBuild =
    sortedPosts.length > 0
      ? new Date(sortedPosts[0].updatedAt || sortedPosts[0].createdAt).toUTCString()
      : new Date().toUTCString();
  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Wal Kathawa – Sinhala Wal Katha &amp; Wela Katha</title>
    <link>${ORIGIN}/</link>
    <description>දිනපතා අලුත් වන සිංහල වල් කතා සහ වැල කතා. Latest Sinhala Wal Katha stories on Wal Kathawa.</description>
    <language>si-LK</language>
    <lastBuildDate>${escapeXml(rssLastBuild)}</lastBuildDate>
    <atom:link href="${ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />
${rssItems.join('\n')}
  </channel>
</rss>`;
  await fs.writeFile(path.join(publicDir, 'rss.xml'), rssXml, 'utf8');

  console.log(
    `Prepared ${sortedPosts.length} posts, ${sortedCategories.length} categories, ${sortedCollections.length} collections, sitemap.xml (${allEntries.length} URLs), rss.xml (${rssItems.length} items), robots.txt, and _redirects.`
  );
}

generateSeoDataAndSitemap()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Failed to generate SEO data and sitemap:', err);
    process.exit(0);
  });
