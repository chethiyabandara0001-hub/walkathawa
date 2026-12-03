import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { clearProjectBrowserCaches } from '../firebase';
import {
  ADMIN_EMAIL,
  StoryPost,
  VALIDATION_LIMITS,
} from '../types';
import prerenderedSnapshot from '../data/prerenderedData.json';
import {
  deleteImageFromR2,
  ensureHttpsUrl,
  fitInlineImagesToFirestoreBudget,
  generateSafeId,
  transferImageToR2,
} from '../utils/imageUtils';
import {
  deduplicateSlug,
  getTaxonomySlug,
  isOpaqueOrLegacySlug,
  LEGACY_CATEGORY_SLUG_REDIRECTS,
  LEGACY_COLLECTION_SLUG_REDIRECTS,
  toRomanizedSlug,
} from '../lib/slugs';
import {
  countStoryWords,
  DEFAULT_FALLBACK_COVER_IMAGE,
  MIN_STORY_WORDS,
  ParsedJsonStory,
  resolveEffectiveStoryTitle,
  sanitizeFirestoreDocId,
} from '../lib/storyJsonParser';
import {
  parseSeoKeywordsInput,
  setGlobalSeoKeywords,
} from '../lib/seo';
import { DEFAULT_SEO_KEYWORDS } from '../components/SEOHead';

export interface AppUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName?: string | null;
}

export interface CreatePostInput {
  title: string;
  excerpt: string;
  content: string;
  category: string;
  collection: string;
  images: string[];
  published?: boolean;
}

export interface UpdatePostInput extends CreatePostInput {
  id: string;
  slug: string;
}

export type BulkDuplicateStrategy = 'skip' | 'overwrite' | 'create_new';

export interface BulkImportProgress {
  phase: 'preparing' | 'uploading' | 'updating_taxonomy' | 'done' | 'cancelled';
  processed: number;
  total: number;
  uploaded: number;
  updated: number;
  skipped: number;
  failed: number;
  currentBatch: number;
  totalBatches: number;
  currentTitle: string;
}

export interface BulkImportFailure {
  title: string;
  sourcePath: string;
  reason: string;
}

export interface BulkImportOptions {
  duplicateStrategy: BulkDuplicateStrategy;
  mirrorImagesToStorage?: boolean;
  publishOverride?: 'keep' | 'publish' | 'draft';
  signal?: AbortSignal;
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface BulkImportResult {
  total: number;
  uploaded: number;
  updated: number;
  skipped: number;
  failed: number;
  cancelled: boolean;
  quotaExceeded: boolean;
  newCategoriesCount: number;
  newCollectionsCount: number;
  failures: BulkImportFailure[];
}

interface RawPrerenderedPost {
  id: string;
  title: string;
  slug?: string;
  canonicalSlug?: string;
  legacySlug?: string;
  excerpt?: string;
  content?: string;
  category?: string;
  categorySlug?: string;
  collection?: string;
  collectionSlug?: string;
  coverImage?: string;
  images?: string[];
  authorEmail?: string;
  published?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

function hydratePrerenderedPosts(rawPosts: RawPrerenderedPost[]): StoryPost[] {
  if (!Array.isArray(rawPosts) || rawPosts.length === 0) return [];
  const usedSlugs = new Set<string>();

  const sortedByCreatedAsc = [...rawPosts].sort((a, b) => {
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tA - tB;
  });

  const slugById = new Map<string, string>();
  for (const item of sortedByCreatedAsc) {
    const existingSlug = String(item.slug || '').trim();
    if (
      existingSlug &&
      !isOpaqueOrLegacySlug(existingSlug, item.id) &&
      !usedSlugs.has(existingSlug)
    ) {
      usedSlugs.add(existingSlug);
      slugById.set(item.id, existingSlug);
    } else {
      const romanized = deduplicateSlug(item.title || item.id, usedSlugs, 60);
      slugById.set(item.id, romanized);
    }
  }

  return rawPosts.map((item) => {
    const cat = String(item.category || '').trim();
    const col = String(item.collection || '').trim();
    const createdAt = item.createdAt ? new Date(item.createdAt) : new Date();
    const updatedAt = item.updatedAt ? new Date(item.updatedAt) : createdAt;
    const imgs =
      Array.isArray(item.images) && item.images.length > 0
        ? item.images
        : item.coverImage
        ? [item.coverImage]
        : [];
    const computedSlug =
      slugById.get(item.id) || toRomanizedSlug(item.title || item.id, 60);

    return {
      id: String(item.id),
      title: String(item.title || 'Untitled Story'),
      slug: computedSlug,
      canonicalSlug: item.canonicalSlug ? String(item.canonicalSlug) : undefined,
      legacySlug: String(item.legacySlug || item.slug || item.id),
      excerpt: String(item.excerpt || ''),
      content: String(item.content || ''),
      category: cat,
      categorySlug: item.categorySlug || (cat ? getTaxonomySlug(cat) : ''),
      collection: col,
      collectionSlug: item.collectionSlug || (col ? getTaxonomySlug(col) : ''),
      coverImage: String(item.coverImage || imgs[0] || ''),
      images: imgs,
      authorEmail: String(item.authorEmail || ADMIN_EMAIL),
      published: item.published !== false,
      createdAt,
      updatedAt,
      isSeed: true,
    };
  });
}

function sanitizeSlugForRule(raw: string, fallback: string): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return clean || sanitizeFirestoreDocId(fallback).slice(0, 120) || 'sinhala-wal-katha';
}

function buildSanitizedStoryPost(input: {
  id: string;
  title: string;
  slug: string;
  canonicalSlug?: string;
  legacySlug?: string;
  excerpt: string;
  content: string;
  category: string;
  collection: string;
  images: string[];
  authorEmail: string;
  published: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}): StoryPost {
  const cleanTitle =
    String(input.title || 'Untitled Story')
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_TITLE_MAX) || 'Untitled Story';
  const cleanSlug = sanitizeSlugForRule(input.slug, cleanTitle);
  const cleanCategory = String(input.category || '')
    .trim()
    .slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
  const cleanCollection = String(input.collection || '')
    .trim()
    .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
  const cleanContent =
    String(input.content || cleanTitle)
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_CONTENT_MAX) || cleanTitle;
  const cleanExcerpt = String(input.excerpt || '')
    .trim()
    .slice(0, VALIDATION_LIMITS.POST_EXCERPT_MAX);
  const rawImages = (Array.isArray(input.images) ? input.images : [])
    .map((u) => ensureHttpsUrl(String(u || '').trim()))
    .filter((u) => u.length > 0 && u.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS)
    .slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT);
  const cleanImages =
    rawImages.length > 0 ? rawImages : [DEFAULT_FALLBACK_COVER_IMAGE];
  const cleanAuthorEmail =
    String(input.authorEmail || ADMIN_EMAIL)
      .trim()
      .slice(0, 254) || ADMIN_EMAIL;

  const now = new Date();
  const displayTitle = resolveEffectiveStoryTitle(cleanTitle, cleanCollection);

  return {
    id: input.id,
    title: displayTitle,
    slug: cleanSlug,
    canonicalSlug: input.canonicalSlug
      ? sanitizeSlugForRule(input.canonicalSlug, '')
      : undefined,
    legacySlug: input.legacySlug
      ? String(input.legacySlug).trim().slice(0, 200)
      : undefined,
    excerpt: cleanExcerpt,
    content: cleanContent,
    category: cleanCategory,
    categorySlug: cleanCategory ? getTaxonomySlug(cleanCategory).slice(0, 120) : '',
    collection: cleanCollection,
    collectionSlug: cleanCollection
      ? getTaxonomySlug(cleanCollection).slice(0, 120)
      : '',
    coverImage: cleanImages[0],
    images: cleanImages,
    authorEmail: cleanAuthorEmail,
    published: Boolean(input.published),
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
    isSeed: false,
  };
}

const INITIAL_PRERENDERED_POSTS = hydratePrerenderedPosts(
  (prerenderedSnapshot?.posts as RawPrerenderedPost[]) || []
);
const INITIAL_PRERENDERED_CATEGORIES: string[] = Array.isArray(
  prerenderedSnapshot?.categories
)
  ? prerenderedSnapshot.categories.map((c) => String(c).trim()).filter(Boolean)
  : [];
const INITIAL_PRERENDERED_COLLECTIONS: string[] = Array.isArray(
  prerenderedSnapshot?.collections
)
  ? prerenderedSnapshot.collections.map((c) => String(c).trim()).filter(Boolean)
  : [];

interface AppContextType {
  user: AppUser | null;
  isAdmin: boolean;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  authErrorCode: string | null;
  clearAuthError: () => void;
  posts: StoryPost[];
  allPostsForAdmin: StoryPost[];
  firestorePostsCount: number;
  loadingPosts: boolean;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  signOut: () => Promise<void>;
  createPost: (input: CreatePostInput) => Promise<string>;
  updatePost: (input: UpdatePostInput) => Promise<void>;
  togglePublishPost: (post: StoryPost) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  deleteAllPostsFromFirestore: (
    onProgress?: (deleted: number, total: number) => void
  ) => Promise<{ deletedPosts: number; failed: number }>;
  deleteShortPostsFromFirestore: (
    minWords: number,
    onProgress?: (deleted: number, total: number) => void
  ) => Promise<{ deletedPosts: number; failed: number }>;
  categories: string[];
  collections: string[];
  resolveCategoryFromParam: (param?: string) => {
    matched: string | undefined;
    canonicalSlug: string | undefined;
    needsRedirect: boolean;
  };
  resolveCollectionFromParam: (param?: string) => {
    matched: string | undefined;
    canonicalSlug: string | undefined;
    needsRedirect: boolean;
  };
  addCategory: (categoryName: string) => Promise<void>;
  removeCategory: (categoryName: string) => Promise<void>;
  addCollection: (collectionName: string) => Promise<void>;
  removeCollection: (collectionName: string) => Promise<void>;
  adminEmails: string[];
  addAdminEmail: (email: string) => Promise<void>;
  removeAdminEmail: (email: string) => Promise<void>;
  syncArchiveToFirestore: () => Promise<number>;
  bulkImportPosts: (
    items: ParsedJsonStory[],
    options: BulkImportOptions
  ) => Promise<BulkImportResult>;
  seoKeywords: string[];
  saveSeoKeywords: (rawOrList: string | string[]) => Promise<string[]>;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [authReady] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);

  const [localPosts, setLocalPosts] = useState<StoryPost[]>(INITIAL_PRERENDERED_POSTS);
  const [loadingPosts] = useState<boolean>(false);
  const [customCategories, setCustomCategories] = useState<string[]>(
    INITIAL_PRERENDERED_CATEGORIES
  );
  const [customCollections, setCustomCollections] = useState<string[]>(
    INITIAL_PRERENDERED_COLLECTIONS
  );
  const [deletedPostIds, setDeletedPostIds] = useState<string[]>([]);
  const [adminEmails, setAdminEmails] = useState<string[]>([
    ADMIN_EMAIL.toLowerCase(),
  ]);
  const [seoKeywords, setSeoKeywords] = useState<string[]>(() => {
    setGlobalSeoKeywords(DEFAULT_SEO_KEYWORDS);
    return DEFAULT_SEO_KEYWORDS;
  });
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('monolith_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  useEffect(() => {
    void clearProjectBrowserCaches();
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('monolith_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    setGlobalSeoKeywords(seoKeywords);
  }, [seoKeywords]);

  const isAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      adminEmails.some(
        (email) => email.toLowerCase() === user.email!.toLowerCase()
      )
  );

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const allPostsForAdmin: StoryPost[] = useMemo(() => {
    const deletedSet = new Set(deletedPostIds);
    return localPosts
      .filter((p) => !deletedSet.has(p.id))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }, [localPosts, deletedPostIds]);

  const posts: StoryPost[] = useMemo(
    () =>
      allPostsForAdmin.filter(
        (p) => p.published !== false && countStoryWords(p.content) >= MIN_STORY_WORDS
      ),
    [allPostsForAdmin]
  );

  const categories = useMemo(
    () =>
      Array.from(
        new Set([
          ...customCategories,
          ...allPostsForAdmin.map((p) => p.category.trim()).filter(Boolean),
        ])
      ).sort(),
    [customCategories, allPostsForAdmin]
  );

  const collections = useMemo(
    () =>
      Array.from(
        new Set([
          ...customCollections,
          ...allPostsForAdmin.map((p) => p.collection.trim()).filter(Boolean),
        ])
      ).sort(),
    [customCollections, allPostsForAdmin]
  );

  const resolveCategoryFromParam = (param?: string) => {
    if (!param) {
      return { matched: undefined, canonicalSlug: undefined, needsRedirect: false };
    }
    const decoded = decodeURIComponent(param).trim();
    const lowerDecoded = decoded.toLowerCase();
    const legacyTargetSlug = LEGACY_CATEGORY_SLUG_REDIRECTS[lowerDecoded];
    const lookupSlug = legacyTargetSlug || lowerDecoded;
    const matched = categories.find(
      (cat) =>
        getTaxonomySlug(cat) === lookupSlug ||
        cat.toLowerCase() === lowerDecoded
    );
    if (!matched) {
      return { matched: undefined, canonicalSlug: undefined, needsRedirect: false };
    }
    const canonicalSlug = getTaxonomySlug(matched);
    return {
      matched,
      canonicalSlug,
      needsRedirect: decoded !== canonicalSlug,
    };
  };

  const resolveCollectionFromParam = (param?: string) => {
    if (!param) {
      return { matched: undefined, canonicalSlug: undefined, needsRedirect: false };
    }
    const decoded = decodeURIComponent(param).trim();
    const lowerDecoded = decoded.toLowerCase();
    const legacyTargetSlug = LEGACY_COLLECTION_SLUG_REDIRECTS[lowerDecoded];
    const lookupSlug = legacyTargetSlug || lowerDecoded;
    const matched = collections.find(
      (col) =>
        getTaxonomySlug(col) === lookupSlug ||
        col.toLowerCase() === lowerDecoded
    );
    if (!matched) {
      return { matched: undefined, canonicalSlug: undefined, needsRedirect: false };
    }
    const canonicalSlug = getTaxonomySlug(matched);
    return {
      matched,
      canonicalSlug,
      needsRedirect: decoded !== canonicalSlug,
    };
  };

  const clearAuthError = () => {
    setAuthError(null);
    setAuthErrorCode(null);
  };

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      setUser({
        uid: 'local-admin',
        email: ADMIN_EMAIL,
        emailVerified: true,
        displayName: 'Wal Kathawa Admin',
      });
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithGoogleRedirect = async () => {
    await signInWithGoogle();
  };

  const signOut = async () => {
    setUser(null);
    setAuthError(null);
    setAuthErrorCode(null);
  };

  const addCategory = async (categoryName: string): Promise<void> => {
    const clean = categoryName.trim().slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
    if (!clean) return;
    setCustomCategories((prev) => Array.from(new Set([...prev, clean])).sort());
  };

  const removeCategory = async (categoryName: string): Promise<void> => {
    setCustomCategories((prev) =>
      prev.filter((c) => c.toLowerCase() !== categoryName.toLowerCase())
    );
  };

  const addCollection = async (collectionName: string): Promise<void> => {
    const clean = collectionName
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
    if (!clean) return;
    setCustomCollections((prev) => Array.from(new Set([...prev, clean])).sort());
  };

  const removeCollection = async (collectionName: string): Promise<void> => {
    setCustomCollections((prev) =>
      prev.filter((c) => c.toLowerCase() !== collectionName.toLowerCase())
    );
  };

  const addAdminEmail = async (email: string): Promise<void> => {
    const clean = email.trim().toLowerCase().slice(0, 254);
    if (!clean || !clean.includes('@')) return;
    setAdminEmails((prev) =>
      Array.from(new Set([ADMIN_EMAIL.toLowerCase(), ...prev, clean])).slice(0, 20)
    );
  };

  const removeAdminEmail = async (email: string): Promise<void> => {
    const clean = email.trim().toLowerCase();
    if (clean === ADMIN_EMAIL.toLowerCase()) return;
    setAdminEmails((prev) =>
      Array.from(
        new Set([
          ADMIN_EMAIL.toLowerCase(),
          ...prev.filter((e) => e.toLowerCase() !== clean),
        ])
      ).slice(0, 20)
    );
  };

  const createPost = async (input: CreatePostInput): Promise<string> => {
    const existingSlugs = new Set(allPostsForAdmin.map((p) => p.slug));
    const slug = deduplicateSlug(
      input.title,
      existingSlugs,
      VALIDATION_LIMITS.POST_SLUG_MAX
    );
    const id = sanitizeFirestoreDocId(slug) || generateSafeId('post');
    const safeImages = await fitInlineImagesToFirestoreBudget(
      input.images,
      input.content.length
    );

    const newPost = buildSanitizedStoryPost({
      id,
      title: input.title,
      slug,
      excerpt: input.excerpt,
      content: input.content,
      category: input.category,
      collection: input.collection,
      images: safeImages,
      authorEmail: user?.email || ADMIN_EMAIL,
      published: input.published !== false,
    });

    setLocalPosts((prev) => [newPost, ...prev.filter((p) => p.id !== id)]);
    if (newPost.category) {
      await addCategory(newPost.category);
    }
    if (newPost.collection) {
      await addCollection(newPost.collection);
    }
    return id;
  };

  const updatePost = async (input: UpdatePostInput): Promise<void> => {
    const cleanId = sanitizeFirestoreDocId(input.id);
    const existing = localPosts.find((p) => p.id === cleanId || p.id === input.id);
    const safeImages = await fitInlineImagesToFirestoreBudget(
      input.images,
      input.content.length
    );

    const updatedPost = buildSanitizedStoryPost({
      id: cleanId,
      title: input.title,
      slug: input.slug || cleanId,
      excerpt: input.excerpt,
      content: input.content,
      category: input.category,
      collection: input.collection,
      images: safeImages,
      authorEmail: user?.email || ADMIN_EMAIL,
      published: input.published !== false,
      createdAt: existing?.createdAt || new Date(),
      updatedAt: new Date(),
    });

    setLocalPosts((prev) => [
      updatedPost,
      ...prev.filter((p) => p.id !== cleanId && p.id !== input.id),
    ]);
    if (updatedPost.category) {
      await addCategory(updatedPost.category);
    }
    if (updatedPost.collection) {
      await addCollection(updatedPost.collection);
    }
  };

  const togglePublishPost = async (post: StoryPost): Promise<void> => {
    const nextPublished = post.published === false;
    setLocalPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? { ...p, published: nextPublished, updatedAt: new Date() }
          : p
      )
    );
  };

  const deletePost = async (postId: string): Promise<void> => {
    const cleanId = sanitizeFirestoreDocId(postId);
    const target = allPostsForAdmin.find((p) => p.id === postId || p.id === cleanId);

    setLocalPosts((prev) =>
      prev.filter((p) => p.id !== postId && p.id !== cleanId)
    );
    setDeletedPostIds((prev) => Array.from(new Set([...prev, cleanId])));

    if (target && Array.isArray(target.images)) {
      for (const imgUrl of target.images) {
        await deleteImageFromR2(imgUrl);
      }
    }
  };

  const deleteAllPostsFromFirestore = async (
    onProgress?: (deleted: number, total: number) => void
  ): Promise<{ deletedPosts: number; failed: number }> => {
    const total = localPosts.length;
    onProgress?.(0, total);
    setLocalPosts([]);
    setCustomCategories([]);
    setCustomCollections([]);
    setDeletedPostIds([]);
    await clearProjectBrowserCaches();
    onProgress?.(total, total);
    return { deletedPosts: total, failed: 0 };
  };

  const deleteShortPostsFromFirestore = async (
    minWords: number,
    onProgress?: (deleted: number, total: number) => void
  ): Promise<{ deletedPosts: number; failed: number }> => {
    const threshold = Math.max(1, Math.floor(Number(minWords) || MIN_STORY_WORDS));
    const toRemove = localPosts.filter(
      (p) => countStoryWords(p.content) < threshold
    );
    const total = toRemove.length;
    onProgress?.(0, total);
    const removeIds = new Set(toRemove.map((p) => p.id));
    setLocalPosts((prev) => prev.filter((p) => !removeIds.has(p.id)));
    onProgress?.(total, total);
    return { deletedPosts: total, failed: 0 };
  };

  const syncArchiveToFirestore = async (): Promise<number> => {
    return localPosts.length;
  };

  const bulkImportPosts = async (
    items: ParsedJsonStory[],
    options: BulkImportOptions
  ): Promise<BulkImportResult> => {
    const total = items.length;
    const failures: BulkImportFailure[] = [];
    let uploaded = 0;
    let updated = 0;
    let skipped = 0;
    let cancelled = false;

    const existingById = new Map(allPostsForAdmin.map((p) => [p.id, p]));
    const existingBySlug = new Map(allPostsForAdmin.map((p) => [p.slug, p]));
    const existingByTitleLower = new Map(
      allPostsForAdmin.map((p) => [p.title.trim().toLowerCase(), p])
    );
    const usedSlugs = new Set(allPostsForAdmin.map((p) => p.slug));
    const discoveredCats = new Set<string>();
    const discoveredCols = new Set<string>();
    const nextPostsMap = new Map(localPosts.map((p) => [p.id, p]));

    options.onProgress?.({
      phase: 'preparing',
      processed: 0,
      total,
      uploaded: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      currentBatch: 1,
      totalBatches: 1,
      currentTitle: 'Importing stories into memory...',
    });

    for (let idx = 0; idx < items.length; idx++) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }

      const item = items[idx];
      const itemDocKey = sanitizeFirestoreDocId(item.externalId || item.slug);
      const titleLower = item.title.trim().toLowerCase();
      const matchedExisting =
        existingById.get(itemDocKey) ||
        existingById.get(item.externalId) ||
        existingBySlug.get(item.slug) ||
        existingByTitleLower.get(titleLower);

      if (matchedExisting && options.duplicateStrategy === 'skip') {
        skipped++;
        continue;
      }

      let targetId =
        itemDocKey || sanitizeFirestoreDocId(item.slug) || generateSafeId('story');
      let targetSlug = item.slug;
      let isUpdate = false;

      if (matchedExisting && options.duplicateStrategy === 'overwrite') {
        targetId = sanitizeFirestoreDocId(matchedExisting.id);
        targetSlug = matchedExisting.slug;
        isUpdate = true;
      } else if (matchedExisting && options.duplicateStrategy === 'create_new') {
        targetSlug = deduplicateSlug(
          item.title,
          usedSlugs,
          VALIDATION_LIMITS.POST_SLUG_MAX
        );
        targetId = sanitizeFirestoreDocId(targetSlug) || generateSafeId('story');
      } else {
        if (usedSlugs.has(targetSlug)) {
          targetSlug = deduplicateSlug(
            item.title,
            usedSlugs,
            VALIDATION_LIMITS.POST_SLUG_MAX
          );
        } else {
          usedSlugs.add(targetSlug);
        }
        if (nextPostsMap.has(targetId)) {
          isUpdate = true;
        }
      }

      let finalImages =
        item.images && item.images.length > 0
          ? [...item.images]
          : [item.coverImage || DEFAULT_FALLBACK_COVER_IMAGE];

      if (options.mirrorImagesToStorage) {
        const mirrored: string[] = [];
        for (let imgIdx = 0; imgIdx < finalImages.length; imgIdx++) {
          try {
            const url = await transferImageToR2(
              finalImages[imgIdx],
              `${targetSlug}-${imgIdx + 1}.webp`
            );
            mirrored.push(url);
          } catch {
            mirrored.push(finalImages[imgIdx]);
          }
        }
        finalImages = mirrored;
      }

      finalImages = await fitInlineImagesToFirestoreBudget(
        finalImages,
        item.content.length
      );

      const finalPublished =
        options.publishOverride === 'publish'
          ? true
          : options.publishOverride === 'draft'
          ? false
          : item.published !== false;

      const built = buildSanitizedStoryPost({
        id: targetId,
        title: item.title,
        slug: targetSlug,
        excerpt: item.excerpt,
        content: item.content,
        category: item.category,
        collection: item.collection,
        images: finalImages,
        authorEmail: user?.email || ADMIN_EMAIL,
        published: finalPublished,
      });

      if (built.category) discoveredCats.add(built.category);
      if (built.collection) discoveredCols.add(built.collection);
      nextPostsMap.set(targetId, built);

      if (isUpdate) {
        updated++;
      } else {
        uploaded++;
      }

      options.onProgress?.({
        phase: 'uploading',
        processed: idx + 1,
        total,
        uploaded,
        updated,
        skipped,
        failed: 0,
        currentBatch: 1,
        totalBatches: 1,
        currentTitle: item.title,
      });
    }

    setLocalPosts(Array.from(nextPostsMap.values()));

    const existingCatLower = new Set(customCategories.map((c) => c.toLowerCase()));
    const existingColLower = new Set(customCollections.map((c) => c.toLowerCase()));
    const addedCats = Array.from(discoveredCats).filter(
      (c) => !existingCatLower.has(c.toLowerCase())
    );
    const addedCols = Array.from(discoveredCols).filter(
      (c) => !existingColLower.has(c.toLowerCase())
    );

    if (addedCats.length > 0) {
      setCustomCategories((prev) =>
        Array.from(new Set([...prev, ...addedCats])).sort()
      );
    }
    if (addedCols.length > 0) {
      setCustomCollections((prev) =>
        Array.from(new Set([...prev, ...addedCols])).sort()
      );
    }

    options.onProgress?.({
      phase: cancelled ? 'cancelled' : 'done',
      processed: uploaded + updated + skipped,
      total,
      uploaded,
      updated,
      skipped,
      failed: 0,
      currentBatch: 1,
      totalBatches: 1,
      currentTitle: cancelled ? 'Cancelled' : 'Complete',
    });

    return {
      total,
      uploaded,
      updated,
      skipped,
      failed: 0,
      cancelled,
      quotaExceeded: false,
      newCategoriesCount: addedCats.length,
      newCollectionsCount: addedCols.length,
      failures,
    };
  };

  const saveSeoKeywords = async (
    rawOrList: string | string[]
  ): Promise<string[]> => {
    const parsed = parseSeoKeywordsInput(rawOrList);
    setSeoKeywords(parsed);
    setGlobalSeoKeywords(parsed);
    return parsed;
  };

  return (
    <AppContext.Provider
      value={{
        user,
        isAdmin,
        authReady,
        signingIn,
        authError,
        authErrorCode,
        clearAuthError,
        posts,
        allPostsForAdmin,
        firestorePostsCount: localPosts.length,
        loadingPosts,
        theme,
        toggleTheme,
        signInWithGoogle,
        signInWithGoogleRedirect,
        signOut,
        createPost,
        updatePost,
        togglePublishPost,
        deletePost,
        deleteAllPostsFromFirestore,
        deleteShortPostsFromFirestore,
        categories,
        collections,
        resolveCategoryFromParam,
        resolveCollectionFromParam,
        addCategory,
        removeCategory,
        addCollection,
        removeCollection,
        adminEmails,
        addAdminEmail,
        removeAdminEmail,
        syncArchiveToFirestore,
        bulkImportPosts,
        seoKeywords,
        saveSeoKeywords,
        searchQuery,
        setSearchQuery,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return ctx;
}
