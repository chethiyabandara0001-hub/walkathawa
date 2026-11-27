import { VALIDATION_LIMITS } from '../types';
import { ensureHttpsUrl } from '../utils/imageUtils';
import { deduplicateSlug, toRomanizedSlug } from './slugs';

export const DEFAULT_FALLBACK_COVER_IMAGE =
  '/assets/aistudio/Untitled_Design_62137426.png';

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
}

export interface ParseStoriesJsonResult {
  stories: ParsedJsonStory[];
  skipped: SkippedJsonItem[];
  detectedCategories: string[];
  detectedCollections: string[];
  totalBranchesExpanded: number;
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

function extractImages(
  obj: Record<string, unknown>,
  inheritedImages: string[],
  fallbackCoverImage: string
): string[] {
  const rawUrls: string[] = [];

  const pushUrl = (candidate: unknown) => {
    if (typeof candidate === 'string') {
      const cleaned = ensureHttpsUrl(candidate.trim());
      if (
        cleaned &&
        cleaned.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS &&
        (cleaned.startsWith('https://') ||
          cleaned.startsWith('http://') ||
          cleaned.startsWith('/') ||
          cleaned.startsWith('data:image/'))
      ) {
        rawUrls.push(cleaned);
      }
    } else if (isPlainObject(candidate)) {
      const nested = readFirstNonEmptyString(candidate, [
        'url',
        'src',
        'href',
        'image',
        'path',
      ]);
      if (nested) pushUrl(nested);
    }
  };

  for (const key of [
    'coverImage',
    'cover_image',
    'image',
    'thumbnail',
    'thumb',
    'img',
    'photo',
    'picture',
    'poster',
    'banner',
  ]) {
    if (key in obj) {
      if (Array.isArray(obj[key])) {
        for (const entry of obj[key] as unknown[]) pushUrl(entry);
      } else {
        pushUrl(obj[key]);
      }
    }
  }

  for (const listKey of ['images', 'gallery', 'photos', 'media']) {
    const val = obj[listKey];
    if (Array.isArray(val)) {
      for (const entry of val) pushUrl(entry);
    } else if (typeof val === 'string') {
      pushUrl(val);
    }
  }

  const deduped = Array.from(new Set(rawUrls)).slice(
    0,
    VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT
  );
  if (deduped.length > 0) return deduped;

  if (inheritedImages.length > 0) {
    return inheritedImages.slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT);
  }

  const safeFallback = ensureHttpsUrl(
    (fallbackCoverImage || DEFAULT_FALLBACK_COVER_IMAGE).trim()
  );
  return [safeFallback || DEFAULT_FALLBACK_COVER_IMAGE];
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

  const stories: ParsedJsonStory[] = [];
  const skipped: SkippedJsonItem[] = [];
  const detectedCategoriesSet = new Set<string>();
  const detectedCollectionsSet = new Set<string>();
  const usedBatchSlugs = new Set<string>(
    options.existingSlugs ? Array.from(options.existingSlugs) : []
  );

  let totalBranchesExpanded = 0;
  let sequenceCounter = 0;
  const baseTimeMs = Date.now();

  interface WalkContext {
    category: string;
    collection: string;
    images: string[];
    parentTitle?: string;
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

    const nodeImages = extractImages(node, ctx.images, defaultCoverImage);
    const hasOwnImage =
      Boolean(
        readFirstNonEmptyString(node, [
          'coverImage',
          'cover_image',
          'image',
          'thumbnail',
          'thumb',
          'img',
          'photo',
          'picture',
          'poster',
        ])
      ) ||
      (Array.isArray(node.images) && node.images.length > 0) ||
      (Array.isArray(node.gallery) && node.gallery.length > 0);

    const isContainerOnlyNode =
      childBranches.length > 0 && !nodeContent;

    // Emit this node itself if it has story content (even if it also has child branches)
    if (nodeContent) {
      const effectiveTitle = (
        nodeTitle ||
        (ctx.parentTitle
          ? `${ctx.parentTitle} - Part ${sequenceCounter + 1}`
          : `Story ${sequenceCounter + 1}`)
      )
        .trim()
        .slice(0, VALIDATION_LIMITS.POST_TITLE_MAX);

      const cleanContent = nodeContent
        .trim()
        .slice(0, VALIDATION_LIMITS.POST_CONTENT_MAX);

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
        published,
        createdAt,
        updatedAt,
        branchParent: ctx.parentTitle,
      });

      if (ctx.depth > 0) {
        totalBranchesExpanded++;
      }
      sequenceCounter++;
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

      const nextImages = hasOwnImage ? nodeImages : ctx.images;

      for (const branchGroup of childBranches) {
        branchGroup.items.forEach((child, idx) => {
          visitNode(child, `${sourcePath}.${branchGroup.key}[${idx}]`, {
            category: nextCategory,
            collection: nextCollection,
            images: nextImages,
            parentTitle: nodeTitle || ctx.parentTitle,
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
      depth: 0,
    });
  } else if (isPlainObject(parsed)) {
    const rootCollectionKey = ROOT_COLLECTION_KEYS.find((k) =>
      Array.isArray(parsed[k])
    );

    if (rootCollectionKey && !extractStoryContent(parsed)) {
      formatDetected = `Wrapped JSON Object ("${rootCollectionKey}")`;
      const rootCat = extractCategory(parsed, '', defaultCategory);
      const rootCol = extractCollection(parsed, '', defaultCollection);
      const rootImgs =
        readFirstNonEmptyString(parsed, ['image', 'cover_image', 'coverImage'])
          ? extractImages(parsed, [], defaultCoverImage)
          : [];
      visitNode(parsed[rootCollectionKey], `$.${rootCollectionKey}`, {
        category: rootCat,
        collection: rootCol,
        images: rootImgs,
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
        depth: 0,
      });
    } else {
      // Check for category/branch-keyed object map: { "Category A": [...], "Category B": [...] }
      const mapEntries = Object.entries(parsed).filter(
        ([, val]) => Array.isArray(val) || isPlainObject(val)
      );
      if (mapEntries.length > 0) {
        formatDetected = 'Branch / Category Map Object';
        for (const [groupKey, groupVal] of mapEntries) {
          const cleanGroup = IGNORED_GENERIC_CATEGORIES.has(groupKey.toLowerCase())
            ? defaultCategory
            : groupKey.trim().slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
          visitNode(groupVal, `$.${groupKey}`, {
            category: cleanGroup,
            collection: defaultCollection,
            images: [],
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
