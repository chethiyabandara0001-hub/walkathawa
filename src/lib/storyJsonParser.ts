import { VALIDATION_LIMITS } from '../types';
import { ensureHttpsUrl } from '../utils/imageUtils';
import { deduplicateSlug, toRomanizedSlug } from './slugs';

export const DEFAULT_FALLBACK_COVER_IMAGE =
  '/assets/aistudio/Untitled_Design_62137426.png';

export const MIN_STORY_WORDS = 100;

export function countStoryWords(content: string): number {
  const clean = String(content || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

const GENERIC_PART_TITLE_RE =
  /^(?:(?:part|pt\.?|episode|ep\.?|chapter|ch\.?|section|sec\.?|branch|vol\.?|volume|book|story|kotasa|kotas|කොටස)\s*[-–—:#.]?\s*\d+(?:\s*[-–—(\[]?\s*(?:end|final|last|complete|අවසාන|අවසන්)[)\]]?)?|\d+\s*(?:වන\s*)?(?:කොටස|kotasa|part|episode|chapter)(?:\s*[-–—(\[]?\s*(?:end|final|last|complete|අවසාන|අවසන්)[)\]]?)?|#?\d{1,4}|(?:final|last|first)\s+(?:part|episode|chapter)|(?:පළමු|දෙවන|තෙවන|අවසන්|අවසාන)\s+කොටස)$/i;

const FIRST_PART_ONLY_RE =
  /^(?:(?:part|pt\.?|episode|ep\.?|chapter|ch\.?|section|sec\.?|branch|vol\.?|volume|book|kotasa|kotas|කොටස)\s*[-–—:#.]?\s*0*1(?:\s*[-–—(\[]?\s*(?:end|final|last|complete|අවසාන|අවසන්)[)\]]?)?|0*1\s*(?:වන\s*)?(?:කොටස|kotasa|part|episode|chapter)(?:\s*[-–—(\[]?\s*(?:end|final|last|complete|අවසාන|අවසන්)[)\]]?)?|#?0*1|first\s+(?:part|episode|chapter)|පළමු\s+කොටස)$/i;

export function isGenericPartTitle(title: string): boolean {
  const clean = String(title || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return true;
  return GENERIC_PART_TITLE_RE.test(clean);
}

export function isFirstPartOnlyTitle(title: string): boolean {
  const clean = String(title || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return true;
  return FIRST_PART_ONLY_RE.test(clean);
}

export function resolveEffectiveStoryTitle(
  rawTitle: string,
  parentOrCollection?: string,
  totalPartsInSeries?: number
): string {
  const title = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  const parent = String(parentOrCollection || '').replace(/\s+/g, ' ').trim();

  if (!title) {
    return parent || 'Untitled Story';
  }

  if (parent && isGenericPartTitle(title)) {
    const lowerTitle = title.toLowerCase();
    const lowerParent = parent.toLowerCase();
    if (lowerTitle.includes(lowerParent)) {
      return title;
    }
    if (totalPartsInSeries === 1 && isFirstPartOnlyTitle(title)) {
      return parent;
    }
    return `${parent} — ${title}`;
  }

  return title;
}

export interface ParsedJsonStory {
  sourceIndex: number;
  sourcePath: string;
  externalId: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  collection: string;
  coverImage: string;
  images: string[];
  hasCustomImage: boolean;
  published: boolean;
  createdAt: Date;
  updatedAt: Date;
  branchParent?: string;
}

export interface SkippedJsonItem {
  sourcePath: string;
  reason: string;
  preview?: string;
}

export interface ParseStoriesJsonOptions {
  defaultCategory?: string;
  defaultCollection?: string;
  defaultCoverImage?: string;
  defaultPublished?: boolean;
  existingSlugs?: Iterable<string>;
  minWordCount?: number;
}

export interface ParseStoriesJsonResult {
  stories: ParsedJsonStory[];
  skipped: SkippedJsonItem[];
  detectedCategories: string[];
  detectedCollections: string[];
  totalBranchesExpanded: number;
  storiesWithCustomImages: number;
  formatDetected: string;
}

const BRANCH_ARRAY_KEYS = [
  'branches',
  'story_branches',
  'storyBranches',
  'parts',
  'episodes',
  'chapters',
  'children',
  'subStories',
  'sub_stories',
  'sections',
  'stories',
  'items',
] as const;

const ROOT_COLLECTION_KEYS = [
  'stories',
  'posts',
  'items',
  'data',
  'articles',
  'records',
  'entries',
  'branches',
  'categories',
  'collections',
] as const;

const IGNORED_GENERIC_CATEGORIES = new Set([
  'all',
  'uncategorized',
  'none',
  'null',
  'undefined',
  'default',
]);

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function readFirstNonEmptyString(
  obj: Record<string, unknown>,
  keys: string[]
): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return '';
}

function extractStoryContent(obj: Record<string, unknown>): string {
  const direct = readFirstNonEmptyString(obj, [
    'story',
    'content',
    'body',
    'text',
    'full_story',
    'fullStory',
    'story_text',
    'storyText',
    'article',
    'narrative',
  ]);
  if (direct) return direct;

  if (Array.isArray(obj.paragraphs)) {
    const joined = obj.paragraphs
      .map((p) => (typeof p === 'string' ? p.trim() : ''))
      .filter(Boolean)
      .join('\n\n');
    if (joined) return joined;
  }

  // Fallback to description only if no dedicated body field exists
  const desc = readFirstNonEmptyString(obj, ['description', 'summary', 'excerpt']);
  return desc;
}

const PRIORITY_SINGLE_IMAGE_KEYS = [
  'coverimage',
  'cover_image',
  'cover',
  'coverurl',
  'cover_url',
  'coverphoto',
  'cover_photo',
  'featuredimage',
  'featured_image',
  'featuredimageurl',
  'featured_image_url',
  'featuredmedia',
  'featured_media',
  'image',
  'imageurl',
  'image_url',
  'imagesrc',
  'image_src',
  'img',
  'imgurl',
  'img_url',
  'imgsrc',
  'img_src',
  'thumbnail',
  'thumbnailurl',
  'thumbnail_url',
  'thumb',
  'thumburl',
  'thumb_url',
  'mainimage',
  'main_image',
  'heroimage',
  'hero_image',
  'ogimage',
  'og_image',
  'photo',
  'photourl',
  'photo_url',
  'picture',
  'pictureurl',
  'picture_url',
  'pic',
  'picurl',
  'pic_url',
  'poster',
  'posterurl',
  'poster_url',
  'banner',
  'bannerurl',
  'banner_url',
  'artwork',
  'illustration',
  'avatar',
];

const PRIORITY_LIST_IMAGE_KEYS = [
  'images',
  'imageurls',
  'image_urls',
  'imgurls',
  'img_urls',
  'gallery',
  'galleryimages',
  'gallery_images',
  'photos',
  'pictures',
  'pics',
  'thumbnails',
  'thumbs',
  'media',
  'attachments',
  'slides',
];

const NESTED_IMAGE_PROP_KEYS = [
  'url',
  'src',
  'href',
  'source_url',
  'sourceUrl',
  'secure_url',
  'secureUrl',
  'downloadURL',
  'downloadUrl',
  'cdnUrl',
  'cdn_url',
  'image',
  'image_url',
  'imageUrl',
  'img',
  'img_url',
  'imgUrl',
  'cover',
  'coverImage',
  'cover_image',
  'thumbnail',
  'thumbnail_url',
  'thumbnailUrl',
  'original',
  'full',
  'large',
  'medium_large',
  'medium',
  'path',
  'link',
  'file',
  'data',
  'value',
];

const NON_IMAGE_META_KEY_RE =
  /(?:alt|caption|title|credit|credits|copyright|width|height|size|bytes|mime|type|count|index|position|aspect|ratio|blurhash|placeholder|color|format|extension|ext|name|label|description|desc)$/i;

const DYNAMIC_IMAGE_KEY_RE =
  /(?:image|img|thumb|thumbnail|cover|photo|picture|pic|poster|banner|featured_?media|artwork|gallery)/i;

const INVALID_IMAGE_LITERAL_SET = new Set([
  'null',
  'undefined',
  'none',
  'n/a',
  'na',
  'false',
  'true',
  '-',
  '#',
]);

// Allow up to 12 MB raw data URLs in the parser so fitInlineImagesToFirestoreBudget()
// can compress embedded base64 images cleanly down to Firestore-safe WebP/JPEG.
const MAX_PARSED_DATA_URL_CHARS = 12_000_000;

function extractOriginFromCandidate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\\\//g, '/');
  if (!cleaned) return '';
  try {
    const withProto = cleaned.startsWith('//')
      ? `https:${cleaned}`
      : /^https?:\/\//i.test(cleaned)
      ? cleaned
      : /^[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(cleaned)
      ? `https://${cleaned}`
      : '';
    if (!withProto) return '';
    return new URL(withProto).origin;
  } catch {
    return '';
  }
}

function extractNodeBaseOrigin(
  obj: Record<string, unknown>,
  inheritedOrigin: string
): string {
  for (const key of [
    'source',
    'baseUrl',
    'base_url',
    'siteUrl',
    'site_url',
    'origin',
    'domain',
    'url',
    'link',
    'permalink',
    'canonical',
    'source_url',
    'sourceUrl',
  ]) {
    const origin = extractOriginFromCandidate(obj[key]);
    if (origin) return origin;
  }
  return inheritedOrigin;
}

function normalizeImageCandidate(raw: string, baseOrigin = ''): string {
  let s = raw.trim();
  if (!s) return '';

  // Strip accidental surrounding quotes
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  if (!s || INVALID_IMAGE_LITERAL_SET.has(s.toLowerCase())) return '';

  // Unescape JSON-escaped forward slashes (e.g. https:\/\/cdn.site.com\/a.jpg)
  if (s.includes('\\/')) {
    s = s.replace(/\\\//g, '/');
  }

  // Detect raw base64 image payloads missing the data:image/... prefix
  if (!s.includes(' ') && s.length > 80 && /^[A-Za-z0-9+/=]+$/.test(s.slice(0, 64))) {
    if (s.startsWith('/9j/')) {
      s = `data:image/jpeg;base64,${s}`;
    } else if (s.startsWith('iVBORw0KGgo')) {
      s = `data:image/png;base64,${s}`;
    } else if (s.startsWith('UklGR')) {
      s = `data:image/webp;base64,${s}`;
    } else if (s.startsWith('R0lGOD')) {
      s = `data:image/gif;base64,${s}`;
    }
  }

  if (s.startsWith('data:image/')) {
    return s.length <= MAX_PARSED_DATA_URL_CHARS ? s : '';
  }

  // Protocol-relative URL (//cdn.example.com/a.jpg)
  if (s.startsWith('//') && s.length > 4) {
    s = `https:${s}`;
  } else if (/^www\.[a-z0-9.-]+\.[a-z]{2,}\//i.test(s)) {
    s = `https://${s}`;
  } else if (
    !/^https?:\/\//i.test(s) &&
    /^[a-z0-9.-]+\.[a-z]{2,}\/.+\.(?:jpe?g|png|webp|gif|avif|svg|bmp)(?:\?.*)?$/i.test(s)
  ) {
    s = `https://${s}`;
  }

  if (/^https?:\/\//i.test(s)) {
    const upgraded = ensureHttpsUrl(s);
    return upgraded.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS
      ? upgraded
      : '';
  }

  // Local app asset paths stay relative
  if (
    s.startsWith('/assets/') ||
    s.startsWith('/images/') ||
    s.startsWith('/icons/')
  ) {
    return s.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS ? s : '';
  }

  // Resolve scraped relative paths against the JSON's source/url origin when available
  if (s.startsWith('/') || /\.(?:jpe?g|png|webp|gif|avif|svg|bmp)(?:\?.*)?$/i.test(s)) {
    if (baseOrigin) {
      try {
        const resolved = ensureHttpsUrl(new URL(s, baseOrigin).toString());
        return resolved.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS
          ? resolved
          : '';
      } catch {
        // fall through
      }
    }
    if (s.startsWith('/')) {
      return s.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS ? s : '';
    }
  }

  return '';
}

function extractInlineImagesFromText(text: string, baseOrigin = ''): string[] {
  if (!text || text.length < 10) return [];
  const found: string[] = [];

  // HTML <img src="..."> or <img data-src="...">
  const imgTagRe =
    /<img\b[^>]*?(?:data-src|data-lazy-src|data-original|src)\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = imgTagRe.exec(text)) !== null) {
    const normalized = normalizeImageCandidate(match[1], baseOrigin);
    if (normalized) found.push(normalized);
    if (found.length >= VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT) break;
  }

  // Markdown ![alt](url)
  if (found.length < VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT) {
    const mdImgRe = /!\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
    while ((match = mdImgRe.exec(text)) !== null) {
      const normalized = normalizeImageCandidate(match[1], baseOrigin);
      if (normalized) found.push(normalized);
      if (found.length >= VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT) break;
    }
  }

  return found;
}

function extractOwnImages(
  obj: Record<string, unknown>,
  baseOrigin = '',
  contentHint = ''
): string[] {
  const rawUrls: string[] = [];
  const seenObjects = new WeakSet<object>();

  const collectValue = (candidate: unknown, depth = 0): void => {
    if (candidate == null || depth > 4) return;

    if (typeof candidate === 'string') {
      const normalized = normalizeImageCandidate(candidate, baseOrigin);
      if (normalized) {
        rawUrls.push(normalized);
      }
      return;
    }

    if (Array.isArray(candidate)) {
      for (const entry of candidate) {
        collectValue(entry, depth + 1);
      }
      return;
    }

    if (isPlainObject(candidate)) {
      if (seenObjects.has(candidate)) return;
      seenObjects.add(candidate);

      for (const propKey of NESTED_IMAGE_PROP_KEYS) {
        if (propKey in candidate) {
          collectValue(candidate[propKey], depth + 1);
        }
      }

      if (isPlainObject(candidate.sizes)) {
        for (const sizeKey of [
          'large',
          'medium_large',
          'full',
          'medium',
          'thumbnail',
        ]) {
          if (sizeKey in candidate.sizes) {
            collectValue(candidate.sizes[sizeKey], depth + 1);
          }
        }
      }

      if (isPlainObject(candidate.media_details)) {
        collectValue(candidate.media_details, depth + 1);
      }
    }
  };

  // Build case-insensitive lookup of keys on obj
  const lowerKeyMap = new Map<string, string[]>();
  for (const key of Object.keys(obj)) {
    const lower = key.toLowerCase();
    const list = lowerKeyMap.get(lower);
    if (list) list.push(key);
    else lowerKeyMap.set(lower, [key]);
  }

  const visitedKeys = new Set<string>();
  const inspectKey = (lowerKey: string) => {
    const actualKeys = lowerKeyMap.get(lowerKey);
    if (!actualKeys) return;
    for (const actualKey of actualKeys) {
      if (visitedKeys.has(actualKey)) continue;
      visitedKeys.add(actualKey);
      collectValue(obj[actualKey], 0);
    }
  };

  // 1. Prioritized single cover image keys first (preserves primary cover order)
  for (const key of PRIORITY_SINGLE_IMAGE_KEYS) {
    inspectKey(key);
  }

  // 2. Prioritized gallery / image list keys
  for (const key of PRIORITY_LIST_IMAGE_KEYS) {
    inspectKey(key);
  }

  // 3. WordPress REST API _embedded['wp:featuredmedia']
  if (isPlainObject(obj._embedded)) {
    const embedded = obj._embedded;
    if ('wp:featuredmedia' in embedded) {
      collectValue(embedded['wp:featuredmedia'], 0);
    }
  }

  // 4. Nested metadata wrappers (meta, metadata, seo, openGraph, og)
  for (const metaKey of ['meta', 'metadata', 'seo', 'openGraph', 'opengraph', 'og']) {
    const actualKeys = lowerKeyMap.get(metaKey.toLowerCase());
    if (!actualKeys) continue;
    for (const actualKey of actualKeys) {
      const metaVal = obj[actualKey];
      if (isPlainObject(metaVal)) {
        for (const [k, v] of Object.entries(metaVal)) {
          if (
            DYNAMIC_IMAGE_KEY_RE.test(k) &&
            !NON_IMAGE_META_KEY_RE.test(k)
          ) {
            collectValue(v, 1);
          }
        }
      }
    }
  }

  // 5. Dynamic fallback scan for any other image-named key on the node
  for (const key of Object.keys(obj)) {
    if (visitedKeys.has(key)) continue;
    if (
      DYNAMIC_IMAGE_KEY_RE.test(key) &&
      !NON_IMAGE_META_KEY_RE.test(key)
    ) {
      visitedKeys.add(key);
      collectValue(obj[key], 0);
    }
  }

  // 6. Fallback: extract inline <img src="..."> or Markdown ![](...) from HTML/story content
  if (rawUrls.length === 0) {
    const htmlSources = [
      contentHint,
      typeof obj.html === 'string' ? obj.html : '',
      typeof obj.content_html === 'string' ? obj.content_html : '',
      typeof obj.contentHtml === 'string' ? obj.contentHtml : '',
      typeof obj.body_html === 'string' ? obj.body_html : '',
      typeof obj.bodyHtml === 'string' ? obj.bodyHtml : '',
    ];
    for (const src of htmlSources) {
      if (!src) continue;
      for (const inlineUrl of extractInlineImagesFromText(src, baseOrigin)) {
        rawUrls.push(inlineUrl);
      }
    }
  }

  return Array.from(new Set(rawUrls)).slice(
    0,
    VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT
  );
}

function resolveStoryImages(
  ownImages: string[],
  inheritedImages: string[],
  fallbackCoverImage: string
): { images: string[]; hasCustomImage: boolean } {
  if (ownImages.length > 0) {
    return {
      images: ownImages.slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT),
      hasCustomImage: true,
    };
  }

  if (inheritedImages.length > 0) {
    return {
      images: inheritedImages.slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT),
      hasCustomImage: true,
    };
  }

  const safeFallback = ensureHttpsUrl(
    (fallbackCoverImage || DEFAULT_FALLBACK_COVER_IMAGE).trim()
  );
  return {
    images: [safeFallback || DEFAULT_FALLBACK_COVER_IMAGE],
    hasCustomImage: false,
  };
}

function extractCategory(
  obj: Record<string, unknown>,
  inheritedCategory: string,
  defaultCategory: string
): string {
  const direct = readFirstNonEmptyString(obj, [
    'category',
    'genre',
    'branch',
    'categoryName',
    'category_name',
    'folder',
  ]);
  if (direct && !IGNORED_GENERIC_CATEGORIES.has(direct.toLowerCase())) {
    return direct.slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
  }

  if (Array.isArray(obj.categories)) {
    const candidates = obj.categories
      .map((c) => {
        if (typeof c === 'string') return c.trim();
        if (isPlainObject(c)) return readFirstNonEmptyString(c, ['name', 'title', 'label']);
        return '';
      })
      .filter((c) => c && !IGNORED_GENERIC_CATEGORIES.has(c.toLowerCase()));
    if (candidates.length > 0) {
      // Pick the most specific (last) category in WordPress-style hierarchies like ["All", "Family", "Husband / Wife"]
      return candidates[candidates.length - 1].slice(
        0,
        VALIDATION_LIMITS.POST_CATEGORY_MAX
      );
    }
  }

  if (inheritedCategory) {
    return inheritedCategory.slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
  }
  return defaultCategory.trim().slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
}

function extractCollection(
  obj: Record<string, unknown>,
  inheritedCollection: string,
  defaultCollection: string
): string {
  const direct = readFirstNonEmptyString(obj, [
    'collection',
    'series',
    'seriesTitle',
    'series_title',
    'seriesName',
    'series_name',
    'storyName',
    'story_name',
    'story_branch',
    'storyBranch',
    'book',
    'saga',
    'parentTitle',
    'parent_title',
  ]);
  if (direct && !IGNORED_GENERIC_CATEGORIES.has(direct.toLowerCase())) {
    return direct.slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
  }
  if (inheritedCollection) {
    return inheritedCollection.slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
  }
  return defaultCollection.trim().slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
}

function parseDateCandidate(val: unknown): Date | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val > 1e12 ? val : val * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string' && val.trim().length >= 4) {
    const d = new Date(val.trim());
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function extractPublishAndDates(
  obj: Record<string, unknown>,
  defaultPublished: boolean,
  fallbackTimestampMs: number
): { published: boolean; createdAt: Date; updatedAt: Date } {
  let published = defaultPublished;
  let publishedDateFromFlag: Date | null = null;

  if (typeof obj.published === 'boolean') {
    published = obj.published;
  } else if (typeof obj.published === 'string') {
    const trimmed = obj.published.trim().toLowerCase();
    if (trimmed === 'false' || trimmed === '0' || trimmed === 'draft') {
      published = false;
    } else if (trimmed === 'true' || trimmed === '1' || trimmed === 'published') {
      published = true;
    } else {
      // Scraper JSON format often puts an ISO timestamp in "published": "2026-11-04T02:42:18"
      const parsed = parseDateCandidate(obj.published);
      if (parsed) {
        published = true;
        publishedDateFromFlag = parsed;
      }
    }
  }

  if (obj.isDraft === true || String(obj.status || '').toLowerCase() === 'draft') {
    published = false;
  }

  const createdAt =
    parseDateCandidate(obj.createdAt) ||
    parseDateCandidate(obj.created_at) ||
    parseDateCandidate(obj.publishedAt) ||
    parseDateCandidate(obj.published_at) ||
    parseDateCandidate(obj.date) ||
    parseDateCandidate(obj.timestamp) ||
    publishedDateFromFlag ||
    new Date(fallbackTimestampMs);

  const updatedAt =
    parseDateCandidate(obj.updatedAt) ||
    parseDateCandidate(obj.updated_at) ||
    parseDateCandidate(obj.modified) ||
    createdAt;

  return { published, createdAt, updatedAt };
}

function getChildBranchEntries(
  obj: Record<string, unknown>
): Array<{ key: string; items: unknown[] }> {
  const result: Array<{ key: string; items: unknown[] }> = [];
  for (const key of BRANCH_ARRAY_KEYS) {
    const candidate = obj[key];
    if (Array.isArray(candidate) && candidate.length > 0) {
      // Skip string arrays like ["p1", "p2"] unless they contain objects
      const hasObjects = candidate.some((item) => isPlainObject(item));
      if (hasObjects) {
        result.push({ key, items: candidate });
      }
    }
  }
  return result;
}

function looksLikeStoryNode(obj: Record<string, unknown>): boolean {
  const hasTitle = Boolean(
    readFirstNonEmptyString(obj, [
      'title',
      'name',
      'headline',
      'story_title',
      'storyTitle',
      'partTitle',
      'chapterTitle',
    ])
  );
  const hasContent = Boolean(extractStoryContent(obj));
  return hasTitle || hasContent;
}

export function sanitizeFirestoreDocId(raw: string): string {
  const ascii = toRomanizedSlug(raw, 100).replace(/[^a-zA-Z0-9_-]/g, '-');
  const trimmed = ascii.replace(/^-+|-+$/g, '').slice(0, 120);
  return trimmed || `story-${Date.now()}`;
}

export function parseRawJsonText(rawText: string): unknown {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new Error('The uploaded JSON file is empty.');
  }
  try {
    return JSON.parse(trimmed);
  } catch (primaryErr) {
    // Support NDJSON / JSON Lines (one JSON story object per line)
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length > 1) {
      const parsedLines: unknown[] = [];
      let allValid = true;
      for (const line of lines) {
        try {
          parsedLines.push(JSON.parse(line));
        } catch {
          allValid = false;
          break;
        }
      }
      if (allValid && parsedLines.length > 0) {
        return parsedLines;
      }
    }
    throw new Error(
      `Invalid JSON syntax: ${
        primaryErr instanceof Error ? primaryErr.message : 'Unable to parse file.'
      }`
    );
  }
}

/**
 * Parses a JSON file containing flat stories, wrapped story arrays,
 * category-grouped maps, or nested story branches/parts/episodes into
 * individual normalized Firestore-ready story records.
 */
export function parseStoriesJson(
  input: string | unknown,
  options: ParseStoriesJsonOptions = {}
): ParseStoriesJsonResult {
  const parsed = typeof input === 'string' ? parseRawJsonText(input) : input;

  const defaultCategory = (options.defaultCategory || '').trim();
  const defaultCollection = (options.defaultCollection || '').trim();
  const defaultCoverImage =
    (options.defaultCoverImage || DEFAULT_FALLBACK_COVER_IMAGE).trim();
  const defaultPublished = options.defaultPublished !== false;
  const minWordCount = Math.max(0, Math.floor(Number(options.minWordCount) || 0));

  const stories: ParsedJsonStory[] = [];
  const skipped: SkippedJsonItem[] = [];
  const detectedCategoriesSet = new Set<string>();
  const detectedCollectionsSet = new Set<string>();
  const usedBatchSlugs = new Set<string>(
    options.existingSlugs ? Array.from(options.existingSlugs) : []
  );

  let totalBranchesExpanded = 0;
  let storiesWithCustomImages = 0;
  let sequenceCounter = 0;
  const baseTimeMs = Date.now();

  interface WalkContext {
    category: string;
    collection: string;
    images: string[];
    baseOrigin: string;
    parentTitle?: string;
    siblingCount?: number;
    siblingIndex?: number;
    depth: number;
  }

  const visitNode = (
    node: unknown,
    sourcePath: string,
    ctx: WalkContext
  ): void => {
    if (Array.isArray(node)) {
      node.forEach((item, idx) => {
        visitNode(item, `${sourcePath}[${idx}]`, ctx);
      });
      return;
    }

    if (!isPlainObject(node)) {
      skipped.push({
        sourcePath,
        reason: 'Entry is not a JSON object.',
        preview: String(node ?? '').slice(0, 60),
      });
      return;
    }

    const nodeTitle = readFirstNonEmptyString(node, [
      'title',
      'name',
      'headline',
      'story_title',
      'storyTitle',
      'partTitle',
      'chapterTitle',
    ]);
    const nodeContent = extractStoryContent(node);
    const childBranches = getChildBranchEntries(node);

    const nodeCategory = extractCategory(node, ctx.category, defaultCategory);
    const explicitCollection = extractCollection(
      node,
      ctx.collection,
      defaultCollection
    );

    const nodeOrigin = extractNodeBaseOrigin(node, ctx.baseOrigin);
    const ownImages = extractOwnImages(node, nodeOrigin, nodeContent);
    const { images: nodeImages, hasCustomImage } = resolveStoryImages(
      ownImages,
      ctx.images,
      defaultCoverImage
    );

    const isContainerOnlyNode =
      childBranches.length > 0 && !nodeContent;

    // Emit this node itself if it has story content (even if it also has child branches)
    if (nodeContent) {
      const parentName = (ctx.parentTitle || explicitCollection || '').trim();
      const rawEffectiveTitle = nodeTitle
        ? resolveEffectiveStoryTitle(nodeTitle, parentName, ctx.siblingCount)
        : parentName
        ? ctx.siblingCount === 1
          ? parentName
          : `${parentName} — Part ${(ctx.siblingIndex ?? sequenceCounter) + 1}`
        : `Story ${sequenceCounter + 1}`;
      const effectiveTitle = rawEffectiveTitle
        .trim()
        .slice(0, VALIDATION_LIMITS.POST_TITLE_MAX);

      const cleanContent = nodeContent
        .trim()
        .slice(0, VALIDATION_LIMITS.POST_CONTENT_MAX);

      const wordCount = countStoryWords(cleanContent);
      if (minWordCount > 0 && wordCount < minWordCount) {
        skipped.push({
          sourcePath,
          reason: `Too short (${wordCount} word${wordCount === 1 ? '' : 's'} < ${minWordCount} words min) for "${effectiveTitle.slice(0, 50)}".`,
          preview: effectiveTitle.slice(0, 60),
        });
      } else {
        const rawExcerpt = readFirstNonEmptyString(node, [
          'excerpt',
          'summary',
          'short_description',
          'shortDescription',
          'subtitle',
        ]);
        const cleanExcerpt = (
          rawExcerpt || cleanContent.replace(/\s+/g, ' ').slice(0, 180)
        ).slice(0, VALIDATION_LIMITS.POST_EXCERPT_MAX);

        const rawSlug = readFirstNonEmptyString(node, ['slug']);
        const slugSeed =
          rawSlug && /^[a-z0-9-]+$/i.test(rawSlug) ? rawSlug : effectiveTitle;
        const slug = deduplicateSlug(slugSeed, usedBatchSlugs, VALIDATION_LIMITS.POST_SLUG_MAX);

        const externalId = readFirstNonEmptyString(node, ['id', '_id', 'storyId']);

        // Preserve input order with 1-second descending offsets if no explicit date is given
        const { published, createdAt, updatedAt } = extractPublishAndDates(
          node,
          defaultPublished,
          baseTimeMs - sequenceCounter * 1000
        );

        if (nodeCategory) detectedCategoriesSet.add(nodeCategory);
        if (explicitCollection) detectedCollectionsSet.add(explicitCollection);
        if (hasCustomImage) storiesWithCustomImages++;

        stories.push({
          sourceIndex: sequenceCounter,
          sourcePath,
          externalId,
          title: effectiveTitle,
          slug,
          excerpt: cleanExcerpt,
          content: cleanContent,
          category: nodeCategory,
          collection: explicitCollection,
          coverImage: nodeImages[0],
          images: nodeImages,
          hasCustomImage,
          published,
          createdAt,
          updatedAt,
          branchParent: ctx.parentTitle,
        });

        if (ctx.depth > 0) {
          totalBranchesExpanded++;
        }
        sequenceCounter++;
      }
    } else if (!isContainerOnlyNode) {
      skipped.push({
        sourcePath,
        reason: nodeTitle
          ? `Missing story text/content for "${nodeTitle.slice(0, 50)}".`
          : 'Missing both title and story text/content.',
        preview: nodeTitle.slice(0, 60),
      });
    }

    // Recursively expand nested story branches / parts / chapters / episodes
    if (childBranches.length > 0) {
      const nextCollection =
        explicitCollection ||
        (nodeTitle &&
        !IGNORED_GENERIC_CATEGORIES.has(nodeTitle.toLowerCase()) &&
        nodeTitle.toLowerCase() !== nodeCategory.toLowerCase()
          ? nodeTitle.slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX)
          : ctx.collection);

      const nextCategory =
        nodeCategory ||
        (isContainerOnlyNode && nodeTitle && !explicitCollection
          ? nodeTitle.slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX)
          : ctx.category);

      const nextImages = ownImages.length > 0 ? ownImages : ctx.images;

      for (const branchGroup of childBranches) {
        const groupSize = branchGroup.items.length;
        branchGroup.items.forEach((child, idx) => {
          visitNode(child, `${sourcePath}.${branchGroup.key}[${idx}]`, {
            category: nextCategory,
            collection: nextCollection,
            images: nextImages,
            baseOrigin: nodeOrigin,
            parentTitle: nodeTitle || ctx.parentTitle,
            siblingCount: groupSize,
            siblingIndex: idx,
            depth: ctx.depth + 1,
          });
        });
      }
    }
  };

  let formatDetected = 'JSON Story Array';

  if (Array.isArray(parsed)) {
    formatDetected = 'JSON Story Array';
    visitNode(parsed, '$', {
      category: defaultCategory,
      collection: defaultCollection,
      images: [],
      baseOrigin: '',
      depth: 0,
    });
  } else if (isPlainObject(parsed)) {
    const rootOrigin = extractNodeBaseOrigin(parsed, '');
    const rootCollectionKey = ROOT_COLLECTION_KEYS.find((k) =>
      Array.isArray(parsed[k])
    );

    if (rootCollectionKey && !extractStoryContent(parsed)) {
      formatDetected = `Wrapped JSON Object ("${rootCollectionKey}")`;
      const rootCat = extractCategory(parsed, '', defaultCategory);
      const rootCol = extractCollection(parsed, '', defaultCollection);
      const rootImgs = extractOwnImages(parsed, rootOrigin);
      visitNode(parsed[rootCollectionKey], `$.${rootCollectionKey}`, {
        category: rootCat,
        collection: rootCol,
        images: rootImgs,
        baseOrigin: rootOrigin,
        depth: 0,
      });
    } else if (looksLikeStoryNode(parsed) || getChildBranchEntries(parsed).length > 0) {
      formatDetected =
        getChildBranchEntries(parsed).length > 0
          ? 'Single Story with Nested Branches'
          : 'Single Story Object';
      visitNode(parsed, '$', {
        category: defaultCategory,
        collection: defaultCollection,
        images: [],
        baseOrigin: rootOrigin,
        depth: 0,
      });
    } else {
      // Check for category/branch-keyed object map: { "Category A": [...], "Category B": [...] }
      const mapEntries = Object.entries(parsed).filter(
        ([, val]) => Array.isArray(val) || isPlainObject(val)
      );
      if (mapEntries.length > 0) {
        formatDetected = 'Branch / Category Map Object';
        const rootImgs = extractOwnImages(parsed, rootOrigin);
        for (const [groupKey, groupVal] of mapEntries) {
          const cleanGroup = IGNORED_GENERIC_CATEGORIES.has(groupKey.toLowerCase())
            ? defaultCategory
            : groupKey.trim().slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
          visitNode(groupVal, `$.${groupKey}`, {
            category: cleanGroup,
            collection: defaultCollection,
            images: rootImgs,
            baseOrigin: rootOrigin,
            depth: 1,
          });
        }
      } else {
        throw new Error(
          'Unrecognized JSON structure. Expected an array of stories, an object with a "stories" / "branches" array, or a category-grouped map.'
        );
      }
    }
  } else {
    throw new Error('Top-level JSON must be an array or an object.');
  }

  return {
    stories,
    skipped,
    detectedCategories: Array.from(detectedCategoriesSet).sort(),
    detectedCollections: Array.from(detectedCollectionsSet).sort(),
    totalBranchesExpanded,
    storiesWithCustomImages,
    formatDetected,
  };
}

export function buildSampleBulkJson(): string {
  const sample = {
    stories: [
      {
        title: 'Standalone Story Example',
        image: 'https://walkathawa.com/assets/aistudio/Untitled_Design_62137426.png',
        category: 'වෙනත්',
        collection: '',
        excerpt: 'Short summary shown on story cards and search previews.',
        story:
          'First paragraph of the standalone story.\n\nSecond paragraph separated by a blank line.',
        published: true,
      },
      {
        title: 'Multi-Branch Story Series',
        image: 'https://walkathawa.com/assets/aistudio/Untitled_Design_62137426.png',
        category: 'පවුලේ කතා',
        collection: 'Multi-Branch Story Series',
        branches: [
          {
            title: 'Multi-Branch Story Series — Part 1',
            story:
              'Part 1 narrative text. Inherits parent image, category, and collection automatically if omitted.',
          },
          {
            title: 'Multi-Branch Story Series — Part 2',
            image: 'https://walkathawa.com/assets/aistudio/Untitled_Design_62137426.png',
            story:
              'Part 2 narrative text. Each branch is uploaded to Firestore as its own individual story document.',
          },
        ],
      },
    ],
  };
  return JSON.stringify(sample, null, 2);
}
