import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import {
  User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isQuotaExceededError,
  getQuotaExceededHelpMessage,
  OperationType,
} from '../firebase';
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

function toDateValue(val: unknown): Date {
  if (val instanceof Timestamp) return val.toDate();
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

function sanitizeSlugForRule(raw: string, fallback: string): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return clean || sanitizeFirestoreDocId(fallback).slice(0, 120) || 'sinhala-wal-katha';
}

function buildSanitizedPostFields(input: {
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
}) {
  const cleanTitle = String(input.title || 'Untitled Story')
    .trim()
    .slice(0, VALIDATION_LIMITS.POST_TITLE_MAX) || 'Untitled Story';
  const cleanSlug = sanitizeSlugForRule(input.slug, cleanTitle);
  const cleanCategory = String(input.category || '')
    .trim()
    .slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
  const cleanCollection = String(input.collection || '')
    .trim()
    .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
  const cleanContent = String(input.content || cleanTitle)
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

  const payload: Record<string, unknown> = {
    title: cleanTitle,
    slug: cleanSlug,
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
  };

  if (input.canonicalSlug) {
    const cleanCanonical = sanitizeSlugForRule(input.canonicalSlug, '');
    if (cleanCanonical) {
      payload.canonicalSlug = cleanCanonical;
    }
  }
  if (input.legacySlug) {
    const cleanLegacy = String(input.legacySlug).trim().slice(0, 200);
    if (cleanLegacy) {
      payload.legacySlug = cleanLegacy;
    }
  }

  return payload;
}

function mapFriendlyAuthError(err: unknown): { message: string; code: string } {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code || 'auth/unknown')
      : 'auth/unknown';

  switch (code) {
    case 'auth/popup-blocked':
      return {
        code,
        message:
          'Google Sign-In popup was blocked by your browser. Allow popups for this site and try again.',
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: 'Sign-In window was closed before completing login.',
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Another sign-in popup was already open. Please try again.',
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        message:
          'This domain is not yet allowlisted in Firebase Auth → Settings → Authorized domains. Add your domain in Firebase Console and retry.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Google Sign-In provider is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.',
      };
    default:
      return {
        code,
        message:
          err instanceof Error
            ? err.message
            : 'Unable to complete Google Sign-In. Please try again.',
      };
  }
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
  user: User | null;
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
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);

  const [firestorePosts, setFirestorePosts] = useState<StoryPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState<boolean>(true);
  const [customCategories, setCustomCategories] = useState<string[]>(
    INITIAL_PRERENDERED_CATEGORIES
  );
  const [customCollections, setCustomCollections] = useState<string[]>(
    INITIAL_PRERENDERED_COLLECTIONS
  );
  const [deletedPostIds, setDeletedPostIds] = useState<string[]>([]);
  const [initialArchiveSeeded, setInitialArchiveSeeded] = useState<boolean>(false);
  const [adminEmails, setAdminEmails] = useState<string[]>([
    ADMIN_EMAIL.toLowerCase(),
  ]);
  const [adminCheckReady, setAdminCheckReady] = useState<boolean>(false);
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

  // 1. Firebase Auth listener + redirect result handling
  useEffect(() => {
    let active = true;

    getRedirectResult(auth).catch((err) => {
      if (!active) return;
      const mapped = mapFriendlyAuthError(err);
      setAuthError(mapped.message);
      setAuthErrorCode(mapped.code);
    });

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (!active) return;
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setAuthError(null);
        setAuthErrorCode(null);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // 2. Load PII-isolated /settings/admin ONLY when signed in & verified
  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified || !user.email) {
      setAdminEmails([ADMIN_EMAIL.toLowerCase()]);
      setAdminCheckReady(true);
      return;
    }

    const userEmailLower = user.email.toLowerCase();
    const isPrimary = userEmailLower === ADMIN_EMAIL.toLowerCase();
    const adminRef = doc(db, 'settings', 'admin');

    if (isPrimary) {
      setAdminCheckReady(true);
    }

    let unsub: (() => void) | undefined;
    let cancelled = false;

    const attachAdminListener = () => {
      unsub = onSnapshot(
        adminRef,
        (snap) => {
          if (cancelled) return;
          if (snap.exists()) {
            const data = snap.data();
            const rawList = Array.isArray(data.emails) ? data.emails : [];
            const normalized = Array.from(
              new Set([
                ADMIN_EMAIL.toLowerCase(),
                ...rawList
                  .map((e: unknown) => String(e || '').trim().toLowerCase())
                  .filter((e: string) => e.includes('@')),
              ])
            );
            setAdminEmails(normalized);
          } else {
            setAdminEmails([ADMIN_EMAIL.toLowerCase()]);
          }
          setAdminCheckReady(true);
        },
        (error) => {
          if (cancelled) return;
          setAdminCheckReady(true);
          // Non-admins receive permission-denied by Pillar 6 PII Isolation; keep primary admin default cleanly
          if (isPrimary) {
            console.warn('Unable to watch settings/admin:', error.message);
          }
        }
      );
    };

    if (isPrimary) {
      attachAdminListener();
    } else {
      // Probe once for secondary admins; non-admins get permission-denied cleanly without unhandled errors
      getDoc(adminRef)
        .then((snap) => {
          if (cancelled) return;
          if (snap.exists()) {
            const data = snap.data();
            const rawList = Array.isArray(data.emails) ? data.emails : [];
            const normalized = Array.from(
              new Set([
                ADMIN_EMAIL.toLowerCase(),
                ...rawList
                  .map((e: unknown) => String(e || '').trim().toLowerCase())
                  .filter((e: string) => e.includes('@')),
              ])
            );
            setAdminEmails(normalized);
            if (normalized.includes(userEmailLower)) {
              attachAdminListener();
            }
          }
          setAdminCheckReady(true);
        })
        .catch(() => {
          // Non-admin user: denied by security rules as intended
          if (!cancelled) {
            setAdminEmails([ADMIN_EMAIL.toLowerCase()]);
            setAdminCheckReady(true);
          }
        });
    }

    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [authReady, user]);

  const isAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      adminEmails.some(
        (email) => email.toLowerCase() === user.email!.toLowerCase()
      )
  );

  // 3. Real-time Firestore listener for /settings/taxonomy
  useEffect(() => {
    const taxonomyPath = 'settings/taxonomy';
    const unsub = onSnapshot(
      doc(db, 'settings', 'taxonomy'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const cats = Array.isArray(data.categories)
          ? data.categories.map((c: unknown) => String(c || '').trim()).filter(Boolean)
          : [];
        const cols = Array.isArray(data.collections)
          ? data.collections.map((c: unknown) => String(c || '').trim()).filter(Boolean)
          : [];
        const deleted = Array.isArray(data.deletedPostIds)
          ? data.deletedPostIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
          : [];
        const seeded = Boolean(data.initialArchiveSeeded);

        setInitialArchiveSeeded(seeded);
        setDeletedPostIds(deleted);
        setCustomCategories(
          seeded
            ? cats
            : Array.from(new Set([...INITIAL_PRERENDERED_CATEGORIES, ...cats])).sort()
        );
        setCustomCollections(
          seeded
            ? cols
            : Array.from(new Set([...INITIAL_PRERENDERED_COLLECTIONS, ...cols])).sort()
        );
      },
      (error) => {
        console.warn(`Firestore listener (${taxonomyPath}):`, error.message);
      }
    );
    return () => unsub();
  }, []);

  // 4. Real-time Firestore listener for /settings/seo (site-wide SEO keywords)
  useEffect(() => {
    const seoPath = 'settings/seo';
    const unsub = onSnapshot(
      doc(db, 'settings', 'seo'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (Array.isArray(data.keywords)) {
          const parsed = parseSeoKeywordsInput(
            data.keywords.map((k: unknown) => String(k || ''))
          );
          setSeoKeywords(parsed);
          setGlobalSeoKeywords(parsed);
        }
      },
      (error) => {
        console.warn(`Firestore listener (${seoPath}):`, error.message);
      }
    );
    return () => unsub();
  }, []);

  // 5. Real-time Firestore listener for /posts
  // Public readers MUST filter where('published', '==', true) to satisfy Pillar 8 Secure List Queries.
  // Wait for adminCheckReady so admins don't trigger two consecutive full-collection reads.
  useEffect(() => {
    if (!authReady || !adminCheckReady) return;
    setLoadingPosts(true);
    const postsPath = 'posts';
    const postsRef = collection(db, postsPath);
    const postsQuery = isAdmin
      ? postsRef
      : query(postsRef, where('published', '==', true));

    const unsub = onSnapshot(
      postsQuery,
      (snapshot) => {
        const collectionCounts = new Map<string, number>();
        for (const docSnap of snapshot.docs) {
          const colKey = String(docSnap.data().collection || '')
            .trim()
            .toLowerCase();
          if (colKey) {
            collectionCounts.set(colKey, (collectionCounts.get(colKey) || 0) + 1);
          }
        }

        const mapped: StoryPost[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const cat = String(data.category || '').trim();
          const col = String(data.collection || '').trim();
          const imgs = Array.isArray(data.images)
            ? data.images
                .map((u: unknown) => ensureHttpsUrl(String(u || '').trim()))
                .filter(Boolean)
            : data.coverImage
            ? [ensureHttpsUrl(String(data.coverImage))]
            : [DEFAULT_FALLBACK_COVER_IMAGE];
          const slug = String(data.slug || docSnap.id).trim();
          const rawTitle = String(data.title || 'Untitled Story').trim();
          const colCount = col ? collectionCounts.get(col.toLowerCase()) : undefined;
          const displayTitle = resolveEffectiveStoryTitle(rawTitle, col, colCount);

          return {
            id: docSnap.id,
            title: displayTitle,
            slug,
            canonicalSlug: data.canonicalSlug
              ? String(data.canonicalSlug)
              : undefined,
            legacySlug: data.legacySlug ? String(data.legacySlug) : undefined,
            excerpt: String(data.excerpt || ''),
            content: String(data.content || ''),
            category: cat,
            categorySlug: data.categorySlug
              ? String(data.categorySlug)
              : cat
              ? getTaxonomySlug(cat)
              : '',
            collection: col,
            collectionSlug: data.collectionSlug
              ? String(data.collectionSlug)
              : col
              ? getTaxonomySlug(col)
              : '',
            coverImage: ensureHttpsUrl(
              String(data.coverImage || imgs[0] || DEFAULT_FALLBACK_COVER_IMAGE)
            ),
            images: imgs,
            authorEmail: String(data.authorEmail || ADMIN_EMAIL),
            published: data.published !== false,
            createdAt: toDateValue(data.createdAt),
            updatedAt: toDateValue(data.updatedAt || data.createdAt),
            isSeed: false,
          };
        });

        mapped.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        setFirestorePosts(mapped);
        setLoadingPosts(false);
      },
      (error) => {
        setLoadingPosts(false);
        const quotaMsg = getQuotaExceededHelpMessage(error);
        if (quotaMsg) {
          console.warn(quotaMsg);
          return;
        }
        try {
          handleFirestoreError(error, OperationType.LIST, postsPath);
        } catch {
          // Keep prerendered fallback posts visible if network/listener fails
        }
      }
    );

    return () => unsub();
  }, [authReady, adminCheckReady, isAdmin]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Merge live Firestore posts with static prerendered snapshot until initialArchiveSeeded is true
  const allPostsForAdmin: StoryPost[] = useMemo(() => {
    const deletedSet = new Set(deletedPostIds);
    const livePosts = firestorePosts.filter((p) => !deletedSet.has(p.id));

    if (initialArchiveSeeded && livePosts.length > 0) {
      return livePosts;
    }

    const liveIds = new Set(livePosts.map((p) => p.id));
    const liveSlugs = new Set(livePosts.map((p) => p.slug));
    const fallbackStatic = INITIAL_PRERENDERED_POSTS.filter(
      (p) => !deletedSet.has(p.id) && !liveIds.has(p.id) && !liveSlugs.has(p.slug)
    );

    return [...livePosts, ...fallbackStatic].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );
  }, [firestorePosts, deletedPostIds, initialArchiveSeeded]);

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
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const mapped = mapFriendlyAuthError(err);
      setAuthError(mapped.message);
      setAuthErrorCode(mapped.code);
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithGoogleRedirect = async () => {
    setSigningIn(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const mapped = mapFriendlyAuthError(err);
      setAuthError(mapped.message);
      setAuthErrorCode(mapped.code);
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
    setAuthError(null);
    setAuthErrorCode(null);
  };

  const persistTaxonomy = async (next: {
    categories?: string[];
    collections?: string[];
    deletedPostIds?: string[];
    initialArchiveSeeded?: boolean;
  }) => {
    const taxonomyPath = 'settings/taxonomy';
    const payload = {
      categories: Array.from(
        new Set(
          (next.categories ?? customCategories)
            .map((c) => c.trim().slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX))
            .filter(Boolean)
        )
      )
        .sort()
        .slice(0, 200),
      collections: Array.from(
        new Set(
          (next.collections ?? customCollections)
            .map((c) => c.trim().slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX))
            .filter(Boolean)
        )
      )
        .sort()
        .slice(0, 200),
      deletedPostIds: Array.from(
        new Set(
          (next.deletedPostIds ?? deletedPostIds)
            .map((id) => sanitizeFirestoreDocId(id))
            .filter(Boolean)
        )
      ).slice(0, 1000),
      initialArchiveSeeded: Boolean(
        next.initialArchiveSeeded ?? initialArchiveSeeded
      ),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'settings', 'taxonomy'), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, taxonomyPath);
    }
  };

  const addCategory = async (categoryName: string): Promise<void> => {
    const clean = categoryName.trim().slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
    if (!clean) return;
    const nextCats = Array.from(new Set([...customCategories, clean])).sort();
    await persistTaxonomy({ categories: nextCats });
    setCustomCategories(nextCats);
  };

  const removeCategory = async (categoryName: string): Promise<void> => {
    const nextCats = customCategories.filter(
      (c) => c.toLowerCase() !== categoryName.toLowerCase()
    );
    await persistTaxonomy({ categories: nextCats });
    setCustomCategories(nextCats);
  };

  const addCollection = async (collectionName: string): Promise<void> => {
    const clean = collectionName
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
    if (!clean) return;
    const nextCols = Array.from(new Set([...customCollections, clean])).sort();
    await persistTaxonomy({ collections: nextCols });
    setCustomCollections(nextCols);
  };

  const removeCollection = async (collectionName: string): Promise<void> => {
    const nextCols = customCollections.filter(
      (c) => c.toLowerCase() !== collectionName.toLowerCase()
    );
    await persistTaxonomy({ collections: nextCols });
    setCustomCollections(nextCols);
  };

  const addAdminEmail = async (email: string): Promise<void> => {
    const clean = email.trim().toLowerCase().slice(0, 254);
    if (!clean || !clean.includes('@')) return;
    const nextEmails = Array.from(
      new Set([ADMIN_EMAIL.toLowerCase(), ...adminEmails, clean])
    ).slice(0, 20);
    const adminPath = 'settings/admin';
    try {
      await setDoc(doc(db, 'settings', 'admin'), {
        emails: nextEmails,
        updatedAt: serverTimestamp(),
      });
      setAdminEmails(nextEmails);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, adminPath);
    }
  };

  const removeAdminEmail = async (email: string): Promise<void> => {
    const clean = email.trim().toLowerCase();
    if (clean === ADMIN_EMAIL.toLowerCase()) return;
    const nextEmails = Array.from(
      new Set([
        ADMIN_EMAIL.toLowerCase(),
        ...adminEmails.filter((e) => e.toLowerCase() !== clean),
      ])
    ).slice(0, 20);
    const adminPath = 'settings/admin';
    try {
      await setDoc(doc(db, 'settings', 'admin'), {
        emails: nextEmails,
        updatedAt: serverTimestamp(),
      });
      setAdminEmails(nextEmails);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, adminPath);
    }
  };

  const createPost = async (input: CreatePostInput): Promise<string> => {
    const existingSlugs = new Set(allPostsForAdmin.map((p) => p.slug));
    const slug = deduplicateSlug(
      input.title,
      existingSlugs,
      VALIDATION_LIMITS.POST_SLUG_MAX
    );
    const id = sanitizeFirestoreDocId(slug) || generateSafeId('post');
    const postPath = `posts/${id}`;

    const safeImages = await fitInlineImagesToFirestoreBudget(
      input.images,
      input.content.length
    );

    const fields = buildSanitizedPostFields({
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

    try {
      await setDoc(doc(db, 'posts', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, postPath);
    }

    const cleanCat = String(fields.category || '');
    const cleanCol = String(fields.collection || '');
    const needsCat =
      cleanCat &&
      !customCategories.some((c) => c.toLowerCase() === cleanCat.toLowerCase());
    const needsCol =
      cleanCol &&
      !customCollections.some((c) => c.toLowerCase() === cleanCol.toLowerCase());

    if (needsCat || needsCol) {
      await persistTaxonomy({
        categories: needsCat ? [...customCategories, cleanCat] : customCategories,
        collections: needsCol
          ? [...customCollections, cleanCol]
          : customCollections,
      });
    }

    return id;
  };

  const updatePost = async (input: UpdatePostInput): Promise<void> => {
    const cleanId = sanitizeFirestoreDocId(input.id);
    const postPath = `posts/${cleanId}`;
    const postRef = doc(db, 'posts', cleanId);
    const existsInFirestore = firestorePosts.some((p) => p.id === cleanId);

    const safeImages = await fitInlineImagesToFirestoreBudget(
      input.images,
      input.content.length
    );

    const fields = buildSanitizedPostFields({
      title: input.title,
      slug: input.slug || cleanId,
      excerpt: input.excerpt,
      content: input.content,
      category: input.category,
      collection: input.collection,
      images: safeImages,
      authorEmail: user?.email || ADMIN_EMAIL,
      published: input.published !== false,
    });

    try {
      if (existsInFirestore) {
        await updateDoc(postRef, {
          ...fields,
          updatedAt: serverTimestamp(),
        });
      } else {
        // Promoting a static prerendered story into Firestore for the first time
        await setDoc(postRef, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
        postPath
      );
    }

    const cleanCat = String(fields.category || '');
    const cleanCol = String(fields.collection || '');
    const needsCat =
      cleanCat &&
      !customCategories.some((c) => c.toLowerCase() === cleanCat.toLowerCase());
    const needsCol =
      cleanCol &&
      !customCollections.some((c) => c.toLowerCase() === cleanCol.toLowerCase());

    if (needsCat || needsCol) {
      await persistTaxonomy({
        categories: needsCat ? [...customCategories, cleanCat] : customCategories,
        collections: needsCol
          ? [...customCollections, cleanCol]
          : customCollections,
      });
    }
  };

  const togglePublishPost = async (post: StoryPost): Promise<void> => {
    const cleanId = sanitizeFirestoreDocId(post.id);
    const postPath = `posts/${cleanId}`;
    const postRef = doc(db, 'posts', cleanId);
    const existsInFirestore = firestorePosts.some((p) => p.id === cleanId);
    const nextPublished = post.published === false;

    try {
      if (existsInFirestore) {
        await updateDoc(postRef, {
          published: nextPublished,
          updatedAt: serverTimestamp(),
        });
      } else {
        const fields = buildSanitizedPostFields({
          title: post.title,
          slug: post.slug,
          canonicalSlug: post.canonicalSlug,
          legacySlug: post.legacySlug,
          excerpt: post.excerpt,
          content: post.content,
          category: post.category,
          collection: post.collection,
          images: post.images.length > 0 ? post.images : [post.coverImage],
          authorEmail: post.authorEmail || user?.email || ADMIN_EMAIL,
          published: nextPublished,
        });
        await setDoc(postRef, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
        postPath
      );
    }
  };

  const deletePost = async (postId: string): Promise<void> => {
    const cleanId = sanitizeFirestoreDocId(postId);
    const postPath = `posts/${cleanId}`;
    const target = allPostsForAdmin.find((p) => p.id === postId || p.id === cleanId);

    try {
      await deleteDoc(doc(db, 'posts', cleanId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, postPath);
    }

    const nextDeleted = Array.from(new Set([...deletedPostIds, cleanId]));
    await persistTaxonomy({ deletedPostIds: nextDeleted });
    setDeletedPostIds(nextDeleted);

    if (target && Array.isArray(target.images)) {
      for (const imgUrl of target.images) {
        await deleteImageFromR2(imgUrl);
      }
    }
  };

  const deleteAllPostsFromFirestore = async (
    onProgress?: (deleted: number, total: number) => void
  ): Promise<{ deletedPosts: number; failed: number }> => {
    const idSet = new Set<string>(firestorePosts.map((p) => p.id));
    const imagesToDelete = new Set<string>();

    for (const p of firestorePosts) {
      if (Array.isArray(p.images)) {
        for (const u of p.images) {
          if (u) imagesToDelete.add(u);
        }
      }
    }

    try {
      const snap = await getDocs(collection(db, 'posts'));
      snap.forEach((docSnap) => {
        idSet.add(docSnap.id);
        const data = docSnap.data();
        if (Array.isArray(data.images)) {
          for (const u of data.images) {
            if (typeof u === 'string' && u) imagesToDelete.add(u);
          }
        }
      });
    } catch (error) {
      const quotaMsg = getQuotaExceededHelpMessage(error);
      if (quotaMsg) throw new Error(quotaMsg);
      handleFirestoreError(error, OperationType.LIST, 'posts');
    }

    const allIds = Array.from(idSet);
    const total = allIds.length;
    let deletedPosts = 0;
    let failed = 0;
    const BATCH_SIZE = 150;

    onProgress?.(0, total);

    for (let i = 0; i < allIds.length; i += BATCH_SIZE) {
      const chunk = allIds.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'posts', id));
      }

      try {
        await batch.commit();
        deletedPosts += chunk.length;
      } catch (batchErr) {
        const quotaMsg = getQuotaExceededHelpMessage(batchErr);
        if (quotaMsg) throw new Error(quotaMsg);

        for (const id of chunk) {
          try {
            await deleteDoc(doc(db, 'posts', id));
            deletedPosts++;
          } catch (singleErr) {
            const singleQuotaMsg = getQuotaExceededHelpMessage(singleErr);
            if (singleQuotaMsg) throw new Error(singleQuotaMsg);
            failed++;
          }
        }
      }

      onProgress?.(deletedPosts, total);
    }

    // Reset categories, collections, and deletedPostIds in /settings/taxonomy
    try {
      await setDoc(doc(db, 'settings', 'taxonomy'), {
        categories: [],
        collections: [],
        deletedPostIds: [],
        initialArchiveSeeded: true,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      const quotaMsg = getQuotaExceededHelpMessage(error);
      if (quotaMsg) throw new Error(quotaMsg);
      handleFirestoreError(error, OperationType.WRITE, 'settings/taxonomy');
    }

    setFirestorePosts([]);
    setCustomCategories([]);
    setCustomCollections([]);
    setDeletedPostIds([]);
    setInitialArchiveSeeded(true);

    // Best-effort cleanup of R2 images
    for (const imgUrl of imagesToDelete) {
      try {
        await deleteImageFromR2(imgUrl);
      } catch {
        // non-fatal cleanup error
      }
    }

    return { deletedPosts, failed };
  };

  const deleteShortPostsFromFirestore = async (
    minWords: number,
    onProgress?: (deleted: number, total: number) => void
  ): Promise<{ deletedPosts: number; failed: number }> => {
    const threshold = Math.max(1, Math.floor(Number(minWords) || MIN_STORY_WORDS));
    const targetIds = new Set<string>();
    const imagesToDelete = new Set<string>();

    for (const p of firestorePosts) {
      if (countStoryWords(p.content) < threshold) {
        targetIds.add(p.id);
        if (Array.isArray(p.images)) {
          for (const u of p.images) {
            if (u) imagesToDelete.add(u);
          }
        }
      }
    }

    try {
      const snap = await getDocs(collection(db, 'posts'));
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        const content = typeof data.content === 'string' ? data.content : '';
        if (countStoryWords(content) < threshold) {
          targetIds.add(docSnap.id);
          if (Array.isArray(data.images)) {
            for (const u of data.images) {
              if (typeof u === 'string' && u) imagesToDelete.add(u);
            }
          }
        }
      });
    } catch (error) {
      const quotaMsg = getQuotaExceededHelpMessage(error);
      if (quotaMsg) throw new Error(quotaMsg);
      handleFirestoreError(error, OperationType.LIST, 'posts');
    }

    const idsToDelete = Array.from(targetIds);
    const total = idsToDelete.length;
    let deletedPosts = 0;
    let failed = 0;
    const BATCH_SIZE = 150;
    const deletedIdSet = new Set<string>();

    onProgress?.(0, total);

    for (let i = 0; i < idsToDelete.length; i += BATCH_SIZE) {
      const chunk = idsToDelete.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'posts', id));
      }

      try {
        await batch.commit();
        deletedPosts += chunk.length;
        for (const id of chunk) deletedIdSet.add(id);
      } catch (batchErr) {
        const quotaMsg = getQuotaExceededHelpMessage(batchErr);
        if (quotaMsg) throw new Error(quotaMsg);

        for (const id of chunk) {
          try {
            await deleteDoc(doc(db, 'posts', id));
            deletedPosts++;
            deletedIdSet.add(id);
          } catch (singleErr) {
            const singleQuotaMsg = getQuotaExceededHelpMessage(singleErr);
            if (singleQuotaMsg) throw new Error(singleQuotaMsg);
            failed++;
          }
        }
      }

      onProgress?.(deletedPosts, total);
    }

    if (deletedIdSet.size > 0) {
      setFirestorePosts((prev) => prev.filter((p) => !deletedIdSet.has(p.id)));
    }

    // Best-effort cleanup of R2 images belonging to removed short stories
    for (const imgUrl of imagesToDelete) {
      try {
        await deleteImageFromR2(imgUrl);
      } catch {
        // non-fatal cleanup error
      }
    }

    return { deletedPosts, failed };
  };

  const syncArchiveToFirestore = async (): Promise<number> => {
    const existingIds = new Set(firestorePosts.map((p) => p.id));
    const deletedSet = new Set(deletedPostIds);
    const toSync = INITIAL_PRERENDERED_POSTS.filter(
      (p) => !deletedSet.has(p.id)
    );

    const BATCH_SIZE = 200;
    let syncedCount = 0;

    for (let i = 0; i < toSync.length; i += BATCH_SIZE) {
      const chunk = toSync.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const story of chunk) {
        const cleanId = sanitizeFirestoreDocId(story.id);
        const docRef = doc(db, 'posts', cleanId);
        const fields = buildSanitizedPostFields({
          title: story.title,
          slug: story.slug,
          canonicalSlug: story.canonicalSlug,
          legacySlug: story.legacySlug,
          excerpt: story.excerpt,
          content: story.content,
          category: story.category,
          collection: story.collection,
          images: story.images.length > 0 ? story.images : [story.coverImage],
          authorEmail: story.authorEmail || user?.email || ADMIN_EMAIL,
          published: story.published !== false,
        });

        if (existingIds.has(cleanId)) {
          batch.update(docRef, {
            ...fields,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(docRef, {
            ...fields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        syncedCount++;
      }

      try {
        await batch.commit();
      } catch (error) {
        const quotaMsg = getQuotaExceededHelpMessage(error);
        if (quotaMsg) throw new Error(quotaMsg);
        handleFirestoreError(error, OperationType.WRITE, 'posts');
      }
    }

    await persistTaxonomy({
      categories,
      collections,
      initialArchiveSeeded: true,
    });
    setInitialArchiveSeeded(true);
    return syncedCount;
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
    let failed = 0;
    let cancelled = false;
    let quotaExceeded = false;

    const existingFirestoreIds = new Set(firestorePosts.map((p) => p.id));
    const existingById = new Map(allPostsForAdmin.map((p) => [p.id, p]));
    const existingBySlug = new Map(allPostsForAdmin.map((p) => [p.slug, p]));
    const existingByTitleLower = new Map(
      allPostsForAdmin.map((p) => [p.title.trim().toLowerCase(), p])
    );
    const usedSlugs = new Set(allPostsForAdmin.map((p) => p.slug));
    const discoveredCats = new Set<string>();
    const discoveredCols = new Set<string>();

    const BATCH_SIZE = 150;
    const preparedOps: Array<{
      id: string;
      mode: 'create' | 'update';
      fields: Record<string, unknown>;
      title: string;
      sourcePath: string;
    }> = [];

    options.onProgress?.({
      phase: 'preparing',
      processed: 0,
      total,
      uploaded: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      currentBatch: 0,
      totalBatches: Math.max(1, Math.ceil(total / BATCH_SIZE)),
      currentTitle: 'Preparing stories for Firestore...',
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

      let targetId = itemDocKey || sanitizeFirestoreDocId(item.slug) || generateSafeId('story');
      let targetSlug = item.slug;
      let mode: 'create' | 'update' = 'create';

      if (matchedExisting && options.duplicateStrategy === 'overwrite') {
        targetId = sanitizeFirestoreDocId(matchedExisting.id);
        targetSlug = matchedExisting.slug;
        mode = existingFirestoreIds.has(targetId) ? 'update' : 'create';
      } else if (matchedExisting && options.duplicateStrategy === 'create_new') {
        targetSlug = deduplicateSlug(
          item.title,
          usedSlugs,
          VALIDATION_LIMITS.POST_SLUG_MAX
        );
        targetId = sanitizeFirestoreDocId(targetSlug) || generateSafeId('story');
        while (existingFirestoreIds.has(targetId) || existingById.has(targetId)) {
          targetId = generateSafeId('story');
        }
        mode = 'create';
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
        if (existingFirestoreIds.has(targetId)) {
          mode = 'update';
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

      const fields = buildSanitizedPostFields({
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

      if (fields.category) discoveredCats.add(String(fields.category));
      if (fields.collection) discoveredCols.add(String(fields.collection));

      preparedOps.push({
        id: targetId,
        mode,
        fields,
        title: item.title,
        sourcePath: item.sourcePath,
      });
    }

    const totalBatches = Math.max(1, Math.ceil(preparedOps.length / BATCH_SIZE));
    let processedSoFar = skipped;

    for (let b = 0; b < preparedOps.length; b += BATCH_SIZE) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }

      const batchNum = Math.floor(b / BATCH_SIZE) + 1;
      const chunk = preparedOps.slice(b, b + BATCH_SIZE);

      options.onProgress?.({
        phase: 'uploading',
        processed: processedSoFar,
        total,
        uploaded,
        updated,
        skipped,
        failed,
        currentBatch: batchNum,
        totalBatches,
        currentTitle: chunk[0]?.title || `Batch ${batchNum}/${totalBatches}`,
      });

      const batch = writeBatch(db);
      for (const op of chunk) {
        const docRef = doc(db, 'posts', op.id);
        if (op.mode === 'update') {
          batch.update(docRef, {
            ...op.fields,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(docRef, {
            ...op.fields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
        for (const op of chunk) {
          if (op.mode === 'update') {
            updated++;
          } else {
            uploaded++;
            existingFirestoreIds.add(op.id);
          }
          processedSoFar++;
        }
      } catch (batchErr) {
        if (isQuotaExceededError(batchErr)) {
          quotaExceeded = true;
          const quotaHelp =
            getQuotaExceededHelpMessage(batchErr) || 'Firestore quota exceeded.';
          for (const op of chunk) {
            failed++;
            processedSoFar++;
            failures.push({
              title: op.title,
              sourcePath: op.sourcePath,
              reason: quotaHelp,
            });
          }
          break;
        }

        // Retry item-by-item to isolate any single malformed record without failing the entire batch
        for (const op of chunk) {
          if (options.signal?.aborted) {
            cancelled = true;
            break;
          }
          try {
            const docRef = doc(db, 'posts', op.id);
            if (op.mode === 'update') {
              await updateDoc(docRef, {
                ...op.fields,
                updatedAt: serverTimestamp(),
              });
              updated++;
            } else {
              await setDoc(docRef, {
                ...op.fields,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              uploaded++;
              existingFirestoreIds.add(op.id);
            }
          } catch (singleErr) {
            if (isQuotaExceededError(singleErr)) {
              quotaExceeded = true;
            }
            failed++;
            failures.push({
              title: op.title,
              sourcePath: op.sourcePath,
              reason:
                getQuotaExceededHelpMessage(singleErr) ||
                (singleErr instanceof Error
                  ? singleErr.message
                  : String(singleErr)),
            });
            if (quotaExceeded) break;
          }
          processedSoFar++;
        }
        if (quotaExceeded) break;
      }

      options.onProgress?.({
        phase: 'uploading',
        processed: processedSoFar,
        total,
        uploaded,
        updated,
        skipped,
        failed,
        currentBatch: batchNum,
        totalBatches,
        currentTitle: chunk[chunk.length - 1]?.title || '',
      });
    }

    const existingCatLower = new Set(customCategories.map((c) => c.toLowerCase()));
    const existingColLower = new Set(customCollections.map((c) => c.toLowerCase()));
    const addedCats = Array.from(discoveredCats).filter(
      (c) => !existingCatLower.has(c.toLowerCase())
    );
    const addedCols = Array.from(discoveredCols).filter(
      (c) => !existingColLower.has(c.toLowerCase())
    );

    if (!quotaExceeded && (addedCats.length > 0 || addedCols.length > 0)) {
      options.onProgress?.({
        phase: 'updating_taxonomy',
        processed: processedSoFar,
        total,
        uploaded,
        updated,
        skipped,
        failed,
        currentBatch: totalBatches,
        totalBatches,
        currentTitle: 'Syncing new categories & collections to Firestore...',
      });
      try {
        await persistTaxonomy({
          categories: [...customCategories, ...addedCats],
          collections: [...customCollections, ...addedCols],
        });
      } catch {
        // Non-fatal taxonomy sync error
      }
    }

    options.onProgress?.({
      phase: cancelled ? 'cancelled' : 'done',
      processed: processedSoFar,
      total,
      uploaded,
      updated,
      skipped,
      failed,
      currentBatch: totalBatches,
      totalBatches,
      currentTitle: cancelled ? 'Cancelled' : 'Complete',
    });

    return {
      total,
      uploaded,
      updated,
      skipped,
      failed,
      cancelled,
      quotaExceeded,
      newCategoriesCount: addedCats.length,
      newCollectionsCount: addedCols.length,
      failures,
    };
  };

  const saveSeoKeywords = async (
    rawOrList: string | string[]
  ): Promise<string[]> => {
    const parsed = parseSeoKeywordsInput(rawOrList);
    const seoPath = 'settings/seo';
    try {
      await setDoc(doc(db, 'settings', 'seo'), {
        keywords: parsed,
        updatedAt: serverTimestamp(),
        updatedBy: (user?.email || ADMIN_EMAIL).slice(0, 254),
      });
      setSeoKeywords(parsed);
      setGlobalSeoKeywords(parsed);
      return parsed;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, seoPath);
    }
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
        firestorePostsCount: firestorePosts.length,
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
