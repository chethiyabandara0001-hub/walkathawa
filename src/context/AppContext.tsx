import React, { createContext, useContext, useEffect, useState, useRef, useMemo } from 'react';
import {
  User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  checkFirestoreDatabaseExists,
  db,
  firebaseConfig,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  ADMIN_EMAIL,
  StoryPost,
  VALIDATION_LIMITS,
} from '../types';
import {
  LEGACY_SEED_POST_IDS,
  LEGACY_DEFAULT_CATEGORIES,
  LEGACY_DEFAULT_COLLECTIONS,
} from '../data/initialStories';
import prerenderedSnapshot from '../data/prerenderedData.json';
import {
  deleteImageFromR2,
  generateSafeId,
  isR2StoredUrl,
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
  DEFAULT_FALLBACK_COVER_IMAGE,
  ParsedJsonStory,
  sanitizeFirestoreDocId,
} from '../lib/storyJsonParser';
import {
  parseSeoKeywordsInput,
  setGlobalSeoKeywords,
} from '../lib/seo';
import { DEFAULT_SEO_KEYWORDS } from '../components/SEOHead';

function triggerSitemapRevalidate(changedPaths: string[] = []) {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  const normalizedUrls = Array.from(
    new Set(
      ['/', '/posts', ...changedPaths]
        .filter(Boolean)
        .map((p) =>
          p.startsWith('http://') || p.startsWith('https://')
            ? p
            : `https://walkathawa.com${p.startsWith('/') ? p : `/${p}`}`
        )
    )
  );
  const body = JSON.stringify({ urls: normalizedUrls });
  fetch('/api/sitemap-revalidate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  }).catch(() => {
    // Non-blocking best-effort edge cache invalidation
  });
  fetch('/api/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  }).catch(() => {
    // Non-blocking best-effort IndexNow push (Bing, Yandex, DuckDuckGo, Naver, Seznam, Yep)
  });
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

  // Sort oldest-first when assigning deduplicated slugs so earlier stories always keep the base slug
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
    const computedSlug = slugById.get(item.id) || toRomanizedSlug(item.title || item.id, 60);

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
      isSeed: false,
    };
  });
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
  const [isAdminDocVerified, setIsAdminDocVerified] = useState(false);
  const [firestorePosts, setFirestorePosts] = useState<StoryPost[]>(
    INITIAL_PRERENDERED_POSTS
  );
  const [customCategories, setCustomCategories] = useState<string[]>(
    INITIAL_PRERENDERED_CATEGORIES
  );
  const [customCollections, setCustomCollections] = useState<string[]>(
    INITIAL_PRERENDERED_COLLECTIONS
  );
  const [adminEmails, setAdminEmails] = useState<string[]>([
    ADMIN_EMAIL.toLowerCase(),
  ]);
  const [seoKeywords, setSeoKeywords] = useState<string[]>(() => {
    setGlobalSeoKeywords(DEFAULT_SEO_KEYWORDS);
    return DEFAULT_SEO_KEYWORDS;
  });
  const [legacyCleaned, setLegacyCleaned] = useState<boolean>(true);
  const [archiveSeeded, setArchiveSeeded] = useState<boolean>(false);
  const [deletedPostIds, setDeletedPostIds] = useState<string[]>([]);
  const [loadingPosts, setLoadingPosts] = useState<boolean>(
    INITIAL_PRERENDERED_POSTS.length === 0
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const autoSeedTriggered = useRef(false);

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

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const formatFirebaseAuthError = (err: unknown): { code: string; message: string } => {
    const rawCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    const currentHost =
      typeof window !== 'undefined' ? window.location.hostname : 'walkathawa.com';

    if (rawCode === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
      return {
        code: 'auth/unauthorized-domain',
        message: `Google Sign-In blocked: "${currentHost}" is not in Firebase Authorized Domains for project "${firebaseConfig.projectId}". Add "${currentHost}" under Firebase Console → Authentication → Settings → Authorized domains.`,
      };
    }
    if (rawCode === 'auth/popup-blocked' || rawMsg.includes('popup-blocked')) {
      return {
        code: 'auth/popup-blocked',
        message:
          'Your browser blocked the Google sign-in popup window. Allow popups for this site and try again, or use "Sign in via Redirect" below.',
      };
    }
    if (
      rawCode === 'auth/popup-closed-by-user' ||
      rawCode === 'auth/cancelled-popup-request'
    ) {
      return {
        code: rawCode,
        message:
          'Google sign-in popup was closed before completing sign-in. Click "Continue with Google" to try again.',
      };
    }
    if (rawCode === 'auth/operation-not-allowed') {
      return {
        code: 'auth/operation-not-allowed',
        message: `Google Sign-In provider is not enabled in Firebase project "${firebaseConfig.projectId}". Enable Google under Authentication → Sign-in method.`,
      };
    }
    if (rawCode === 'auth/network-request-failed') {
      return {
        code: 'auth/network-request-failed',
        message: 'Network error while contacting Google Authentication. Check your connection and try again.',
      };
    }
    return {
      code: rawCode || 'auth/unknown',
      message: rawMsg || 'Google sign-in failed. Please try again.',
    };
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let mounted = true;

    getRedirectResult(auth)
      .then((result) => {
        if (!mounted) return;
        if (result?.user) {
          setUser(result.user);
          setAuthError(null);
          setAuthErrorCode(null);
        }
      })
      .catch((err) => {
        if (!mounted) return;
        const formatted = formatFirebaseAuthError(err);
        setAuthError(formatted.message);
        setAuthErrorCode(formatted.code);
      });

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (!mounted) return;
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        setAuthError(null);
        setAuthErrorCode(null);
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  // Also verify /admins/{uid} document when a user signs in (mirrors firestore.rules isAdmin())
  useEffect(() => {
    if (typeof window === 'undefined' || !user?.uid) {
      setIsAdminDocVerified(false);
      return;
    }
    let cancelled = false;
    checkFirestoreDatabaseExists().then((exists) => {
      if (cancelled || !exists) return;
      getDoc(doc(db, 'admins', user.uid))
        .then((snap) => {
          if (!cancelled) {
            setIsAdminDocVerified(snap.exists());
          }
        })
        .catch(() => {
          if (!cancelled) setIsAdminDocVerified(false);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  // Listen to /settings/admin for Firestore-stored Admin Configuration
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let isCancelled = false;
    let unsubscribe: (() => void) | undefined;

    checkFirestoreDatabaseExists().then((exists) => {
      if (isCancelled || !exists) return;
      const adminConfigRef = doc(db, 'settings', 'admin');
      unsubscribe = onSnapshot(
        adminConfigRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            const rawEmails = Array.isArray(data?.adminEmails)
              ? data.adminEmails
                  .map((e: unknown) => String(e).trim().toLowerCase())
                  .filter(Boolean)
              : [];
            const merged = Array.from(
              new Set([ADMIN_EMAIL.toLowerCase(), ...rawEmails])
            );
            setAdminEmails(merged);
          }
        },
        () => {
          // Keep default ADMIN_EMAIL if offline or uninitialized
        }
      );
    });

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Keep global SEO keyword registry in sync for every page's <meta name="keywords"> & JSON-LD
  useEffect(() => {
    setGlobalSeoKeywords(seoKeywords);
  }, [seoKeywords]);

  // Listen to /settings/seo for admin-managed site-wide SEO keywords
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let isCancelled = false;
    let unsubscribe: (() => void) | undefined;

    checkFirestoreDatabaseExists().then((exists) => {
      if (isCancelled || !exists) return;
      const seoConfigRef = doc(db, 'settings', 'seo');
      unsubscribe = onSnapshot(
        seoConfigRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (Array.isArray(data?.seoKeywords)) {
              const parsed = parseSeoKeywordsInput(data.seoKeywords);
              setSeoKeywords(parsed);
            } else if (typeof data?.rawKeywordsText === 'string') {
              const parsed = parseSeoKeywordsInput(data.rawKeywordsText);
              setSeoKeywords(parsed);
            }
          }
        },
        () => {
          // Keep default keywords if offline or not yet initialized
        }
      );
    });

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Listen to /settings/taxonomy for admin-created categories and collections
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let isCancelled = false;
    let unsubscribe: (() => void) | undefined;

    checkFirestoreDatabaseExists().then((exists) => {
      if (isCancelled || !exists) return;
      const taxonomyRef = doc(db, 'settings', 'taxonomy');
      unsubscribe = onSnapshot(
        taxonomyRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            const cleanedFlag = data?.legacyDefaultsRemoved !== false;
            setLegacyCleaned(cleanedFlag);
            setArchiveSeeded(Boolean(data?.initialArchiveSeeded));
            if (Array.isArray(data?.deletedPostIds)) {
              setDeletedPostIds(
                data.deletedPostIds
                  .map((id: unknown) => String(id || '').trim())
                  .filter(Boolean)
              );
            }

            if (Array.isArray(data?.categories) && data.categories.length > 0) {
              const rawCats = data.categories
                .map((c: unknown) => String(c).trim())
                .filter(Boolean);
              setCustomCategories(
                cleanedFlag
                  ? rawCats
                  : rawCats.filter((c) => !LEGACY_DEFAULT_CATEGORIES.includes(c))
              );
            }

            if (Array.isArray(data?.collections) && data.collections.length > 0) {
              const rawCols = data.collections
                .map((c: unknown) => String(c).trim())
                .filter(Boolean);
              setCustomCollections(
                cleanedFlag
                  ? rawCols
                  : rawCols.filter((c) => !LEGACY_DEFAULT_COLLECTIONS.includes(c))
              );
            }
          }
        },
        () => {
          // Keep prerendered fallback categories/collections on error
        }
      );
    });

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let isCancelled = false;
    let unsubscribe: (() => void) | undefined;

    checkFirestoreDatabaseExists().then((exists) => {
      if (isCancelled) return;
      if (!exists) {
        setLoadingPosts(false);
        return;
      }

      const postsPath = 'posts';
      const q = query(collection(db, postsPath), orderBy('createdAt', 'desc'));
      unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const rawDocs = snapshot.docs
            .filter((docSnap) => !LEGACY_SEED_POST_IDS.includes(docSnap.id))
            .map((docSnap) => {
              const data = docSnap.data();
              const createdAt =
                data.createdAt instanceof Timestamp
                  ? data.createdAt.toDate()
                  : new Date();
              const updatedAt =
                data.updatedAt instanceof Timestamp
                  ? data.updatedAt.toDate()
                  : createdAt;
              const imgs: string[] =
                Array.isArray(data.images) && data.images.length > 0
                  ? data.images
                  : data.coverImage
                  ? [data.coverImage]
                  : [];

              const rawCat = String(data.category || '').trim();
              const rawCol = String(data.collection || '').trim();
              const category =
                LEGACY_DEFAULT_CATEGORIES.includes(rawCat) && !legacyCleaned
                  ? ''
                  : rawCat;
              const col =
                LEGACY_DEFAULT_COLLECTIONS.includes(rawCol) && !legacyCleaned
                  ? ''
                  : rawCol;

              return {
                id: docSnap.id,
                title: String(data.title || 'Untitled Story'),
                rawSlug: String(data.slug || docSnap.id),
                legacySlug: String(data.legacySlug || data.slug || docSnap.id),
                excerpt: String(data.excerpt || ''),
                content: String(data.content || ''),
                category,
                collection: col,
                coverImage: String(data.coverImage || imgs[0] || ''),
                images: imgs,
                authorEmail: String(data.authorEmail || ADMIN_EMAIL),
                published: data.published !== false,
                createdAt,
                updatedAt,
              };
            });

          // Deterministic romanized slug assignment (oldest first so slugs never shift)
          const usedSlugs = new Set<string>();
          const ascDocs = [...rawDocs].sort(
            (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
          );
          const slugById = new Map<string, string>();
          for (const d of ascDocs) {
            if (
              d.rawSlug &&
              !isOpaqueOrLegacySlug(d.rawSlug, d.id) &&
              !usedSlugs.has(d.rawSlug)
            ) {
              usedSlugs.add(d.rawSlug);
              slugById.set(d.id, d.rawSlug);
            } else {
              const computed = deduplicateSlug(d.title || d.id, usedSlugs, 60);
              slugById.set(d.id, computed);
            }
          }

          const loaded: StoryPost[] = rawDocs.map((d) => ({
            id: d.id,
            title: d.title,
            slug: slugById.get(d.id) || toRomanizedSlug(d.title, 60),
            legacySlug: d.legacySlug,
            excerpt: d.excerpt,
            content: d.content,
            category: d.category,
            categorySlug: d.category ? getTaxonomySlug(d.category) : '',
            collection: d.collection,
            collectionSlug: d.collection ? getTaxonomySlug(d.collection) : '',
            coverImage: d.coverImage,
            images: d.images,
            authorEmail: d.authorEmail,
            published: d.published,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
            isSeed: false,
          }));

          const deletedSet = new Set(deletedPostIds);
          if (loaded.length > 0) {
            if (archiveSeeded) {
              setFirestorePosts(loaded.filter((p) => !deletedSet.has(p.id)));
            } else {
              const loadedIds = new Set(loaded.map((p) => p.id));
              const loadedSlugs = new Set(loaded.map((p) => p.slug));
              const fallbackStatic = INITIAL_PRERENDERED_POSTS.filter(
                (p) =>
                  !deletedSet.has(p.id) &&
                  !loadedIds.has(p.id) &&
                  !loadedSlugs.has(p.slug)
              );
              const combined = [
                ...loaded.filter((p) => !deletedSet.has(p.id)),
                ...fallbackStatic,
              ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
              setFirestorePosts(combined);
            }
          } else if (archiveSeeded) {
            setFirestorePosts(loaded);
          } else if (INITIAL_PRERENDERED_POSTS.length > 0) {
            setFirestorePosts(
              INITIAL_PRERENDERED_POSTS.filter((p) => !deletedSet.has(p.id))
            );
          }
          setLoadingPosts(false);
        },
        () => {
          // Keep initial archive posts loaded if Firestore database is not yet initialized
          setLoadingPosts(false);
        }
      );
    });

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [legacyCleaned, archiveSeeded, deletedPostIds]);

  const isAdmin = Boolean(
    user &&
      (isAdminDocVerified ||
        (user.email &&
          adminEmails.some(
            (email) => email.toLowerCase() === user.email!.toLowerCase()
          )))
  );

  const syncArchiveToFirestore = async (): Promise<number> => {
    const dbExists = await checkFirestoreDatabaseExists(true);
    if (!dbExists) {
      throw new Error(
        `Cloud Firestore (default) database has not been created yet in Firebase Console for project "${firebaseConfig.projectId}". Create the Firestore database in the Firebase Console and click Sync All again.`
      );
    }
    const existingIds = new Set(firestorePosts.map((p) => p.id));
    const sourcePosts = [
      ...firestorePosts,
      ...INITIAL_PRERENDERED_POSTS.filter((p) => !existingIds.has(p.id)),
    ];
    let syncedCount = 0;

    for (const post of sourcePosts) {
      const imgs =
        post.images && post.images.length > 0
          ? post.images
          : post.coverImage
          ? [post.coverImage]
          : [];
      await setDoc(
        doc(db, 'posts', post.id),
        {
          title: post.title,
          slug: post.slug,
          legacySlug: post.legacySlug || post.id,
          excerpt: post.excerpt,
          content: post.content,
          category: post.category,
          collection: post.collection,
          coverImage: post.coverImage || imgs[0] || '',
          images: imgs,
          authorEmail: post.authorEmail || ADMIN_EMAIL,
          published: post.published !== false,
          createdAt: Timestamp.fromDate(post.createdAt),
          updatedAt: Timestamp.fromDate(post.updatedAt),
        },
        { merge: true }
      );
      syncedCount++;
    }

    const mergedCategories = Array.from(
      new Set([
        ...INITIAL_PRERENDERED_CATEGORIES,
        ...customCategories,
        ...sourcePosts.map((p) => p.category.trim()).filter(Boolean),
      ])
    ).sort();

    const mergedCollections = Array.from(
      new Set([
        ...INITIAL_PRERENDERED_COLLECTIONS,
        ...customCollections,
        ...sourcePosts.map((p) => p.collection.trim()).filter(Boolean),
      ])
    ).sort();

    await setDoc(
      doc(db, 'settings', 'taxonomy'),
      {
        categories: mergedCategories,
        collections: mergedCollections,
        legacyDefaultsRemoved: true,
        initialArchiveSeeded: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await setDoc(
      doc(db, 'settings', 'admin'),
      {
        primaryAdminEmail: ADMIN_EMAIL,
        adminEmails: Array.from(
          new Set([
            ADMIN_EMAIL.toLowerCase(),
            ...adminEmails.map((e) => e.toLowerCase()),
            ...(user?.email ? [user.email.toLowerCase()] : []),
          ])
        ),
        projectId: firebaseConfig.projectId,
        storageBucket: firebaseConfig.storageBucket,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    if (user?.uid && user?.email) {
      await setDoc(
        doc(db, 'admins', user.uid),
        {
          email: user.email.toLowerCase(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    setArchiveSeeded(true);
    triggerSitemapRevalidate();
    return syncedCount;
  };

  // Automatically sync initial stories, categories, collections, and admin configuration into advance-sandbox-gmzf6 Firestore when admin is signed in and database has not been seeded yet
  useEffect(() => {
    if (isAdmin && !archiveSeeded && !autoSeedTriggered.current) {
      autoSeedTriggered.current = true;
      syncArchiveToFirestore().catch((err) => {
        console.warn('Auto-sync archive to Firestore notice:', err);
      });
    }
  }, [isAdmin, archiveSeeded]);

  const posts: StoryPost[] = useMemo(
    () => firestorePosts.filter((p) => p.published !== false),
    [firestorePosts]
  );
  const allPostsForAdmin: StoryPost[] = firestorePosts;

  // Categories and collections come strictly from admin-managed taxonomy and active user posts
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
      const result = await signInWithPopup(auth, googleProvider);
      if (result?.user) {
        setUser(result.user);
      }
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
      console.error('Google Sign-In error:', formatted.code, err);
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
      const formatted = formatFirebaseAuthError(err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
      console.error('Google Redirect Sign-In error:', formatted.code, err);
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      await firebaseSignOut(auth);
      setIsAdminDocVerified(false);
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
    }
  };

  const addCategory = async (categoryName: string): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can add categories.`);
    }
    const clean = categoryName
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
    if (!clean) return;

    const nextCategories = Array.from(new Set([...categories, clean])).sort();
    const path = 'settings/taxonomy';
    try {
      await setDoc(
        doc(db, 'settings', 'taxonomy'),
        {
          categories: nextCategories,
          collections,
          legacyDefaultsRemoved: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      triggerSitemapRevalidate();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const removeCategory = async (categoryName: string): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can remove categories.`);
    }
    const nextCategories = categories.filter(
      (c) => c.toLowerCase() !== categoryName.toLowerCase()
    );
    const path = 'settings/taxonomy';
    try {
      await setDoc(
        doc(db, 'settings', 'taxonomy'),
        {
          categories: nextCategories,
          legacyDefaultsRemoved: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      const matchingPosts = allPostsForAdmin.filter(
        (p) => p.category.toLowerCase() === categoryName.toLowerCase()
      );
      for (const post of matchingPosts) {
        await setDoc(
          doc(db, 'posts', post.id),
          { category: '', updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
      triggerSitemapRevalidate();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const addCollection = async (collectionName: string): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can add collections.`);
    }
    const clean = collectionName
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
    if (!clean) return;

    const nextCollections = Array.from(new Set([...collections, clean])).sort();
    const path = 'settings/taxonomy';
    try {
      await setDoc(
        doc(db, 'settings', 'taxonomy'),
        {
          categories,
          collections: nextCollections,
          legacyDefaultsRemoved: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      triggerSitemapRevalidate();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const removeCollection = async (collectionName: string): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can remove collections.`);
    }
    const nextCollections = collections.filter(
      (c) => c.toLowerCase() !== collectionName.toLowerCase()
    );
    const path = 'settings/taxonomy';
    try {
      await setDoc(
        doc(db, 'settings', 'taxonomy'),
        {
          collections: nextCollections,
          legacyDefaultsRemoved: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      const matchingPosts = allPostsForAdmin.filter(
        (p) => p.collection.toLowerCase() === collectionName.toLowerCase()
      );
      for (const post of matchingPosts) {
        await setDoc(
          doc(db, 'posts', post.id),
          { collection: '', updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
      triggerSitemapRevalidate();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const addAdminEmail = async (email: string): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin can update admin configuration.`);
    }
    const clean = email.trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    const nextEmails = Array.from(new Set([...adminEmails, clean]));
    const path = 'settings/admin';
    try {
      await setDoc(
        doc(db, 'settings', 'admin'),
        {
          primaryAdminEmail: ADMIN_EMAIL,
          adminEmails: nextEmails,
          projectId: firebaseConfig.projectId,
          storageBucket: firebaseConfig.storageBucket,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const removeAdminEmail = async (email: string): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin can update admin configuration.`);
    }
    const clean = email.trim().toLowerCase();
    if (clean === ADMIN_EMAIL.toLowerCase()) {
      throw new Error('Primary admin email cannot be removed.');
    }
    const nextEmails = adminEmails.filter((e) => e.toLowerCase() !== clean);
    const path = 'settings/admin';
    try {
      await setDoc(
        doc(db, 'settings', 'admin'),
        {
          primaryAdminEmail: ADMIN_EMAIL,
          adminEmails: nextEmails,
          projectId: firebaseConfig.projectId,
          storageBucket: firebaseConfig.storageBucket,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const ensureAllImagesStoredInR2 = async (rawImages: string[]): Promise<string[]> => {
    const sliced = rawImages
      .map((img) => img.trim())
      .filter((img) => img.length > 0)
      .slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT);

    const storedLinks: string[] = [];
    for (let i = 0; i < sliced.length; i++) {
      const candidate = sliced[i];
      const storedUrl = isR2StoredUrl(candidate)
        ? candidate
        : await transferImageToR2(candidate, `story-image-${i + 1}.webp`);
      if (storedUrl.length > VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS) {
        throw new Error(
          'Image exceeds maximum allowed size for Firebase Storage / Firestore.'
        );
      }
      storedLinks.push(storedUrl);
    }
    return storedLinks;
  };

  const createPost = async (input: CreatePostInput): Promise<string> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can create posts.`);
    }

    const cleanTitle = input.title.trim().slice(0, VALIDATION_LIMITS.POST_TITLE_MAX);
    const cleanCategory = input.category
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
    const cleanCollection = input.collection
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
    const cleanContent = input.content.trim().slice(0, VALIDATION_LIMITS.POST_CONTENT_MAX);
    const cleanExcerpt = (
      input.excerpt.trim() || cleanContent.slice(0, 180)
    ).slice(0, VALIDATION_LIMITS.POST_EXCERPT_MAX);

    if (!cleanTitle) throw new Error('Title is required.');
    if (!cleanContent) throw new Error('Story content is required.');

    const validImages = await ensureAllImagesStoredInR2(input.images);
    if (validImages.length === 0) throw new Error('At least one image is required.');

    const usedSlugs = new Set(allPostsForAdmin.map((p) => p.slug));
    const slug = deduplicateSlug(cleanTitle, usedSlugs, 60);
    const postId = slug || generateSafeId('post');
    const path = `posts/${postId}`;

    try {
      await setDoc(doc(db, 'posts', postId), {
        title: cleanTitle,
        slug,
        excerpt: cleanExcerpt,
        content: cleanContent,
        category: cleanCategory,
        collection: cleanCollection,
        coverImage: validImages[0],
        images: validImages,
        authorEmail: user.email,
        published: input.published !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const nextCategories = cleanCategory
        ? Array.from(new Set([...categories, cleanCategory])).sort()
        : categories;
      const nextCollections = cleanCollection
        ? Array.from(new Set([...collections, cleanCollection])).sort()
        : collections;

      await setDoc(
        doc(db, 'settings', 'taxonomy'),
        {
          categories: nextCategories,
          collections: nextCollections,
          legacyDefaultsRemoved: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      triggerSitemapRevalidate([
        `/posts/${slug}`,
        ...(cleanCategory ? [`/categories/${getTaxonomySlug(cleanCategory)}`] : []),
        ...(cleanCollection ? [`/collections/${getTaxonomySlug(cleanCollection)}`] : []),
      ]);
      return slug;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const updatePost = async (input: UpdatePostInput): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can update posts.`);
    }

    const cleanTitle = input.title.trim().slice(0, VALIDATION_LIMITS.POST_TITLE_MAX);
    const cleanCategory = input.category
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
    const cleanCollection = input.collection
      .trim()
      .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
    const cleanContent = input.content.trim().slice(0, VALIDATION_LIMITS.POST_CONTENT_MAX);
    const cleanExcerpt = (
      input.excerpt.trim() || cleanContent.slice(0, 180)
    ).slice(0, VALIDATION_LIMITS.POST_EXCERPT_MAX);

    if (!cleanTitle) throw new Error('Title is required.');
    if (!cleanContent) throw new Error('Story content is required.');

    const validImages = await ensureAllImagesStoredInR2(input.images);
    if (validImages.length === 0) throw new Error('At least one image is required.');

    const existingPost = allPostsForAdmin.find((p) => p.id === input.id);
    const usedSlugs = new Set(
      allPostsForAdmin.filter((p) => p.id !== input.id).map((p) => p.slug)
    );
    const cleanSlug =
      input.slug &&
      !isOpaqueOrLegacySlug(input.slug, input.id) &&
      !usedSlugs.has(input.slug)
        ? toRomanizedSlug(input.slug, 60)
        : deduplicateSlug(cleanTitle, usedSlugs, 60);

    const path = `posts/${input.id}`;

    try {
      await setDoc(
        doc(db, 'posts', input.id),
        {
          title: cleanTitle,
          slug: cleanSlug,
          excerpt: cleanExcerpt,
          content: cleanContent,
          category: cleanCategory,
          collection: cleanCollection,
          coverImage: validImages[0],
          images: validImages,
          authorEmail: existingPost?.authorEmail || user.email,
          published: input.published !== false,
          createdAt: existingPost?.createdAt
            ? Timestamp.fromDate(existingPost.createdAt)
            : serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      const nextCategories = cleanCategory
        ? Array.from(new Set([...categories, cleanCategory])).sort()
        : categories;
      const nextCollections = cleanCollection
        ? Array.from(new Set([...collections, cleanCollection])).sort()
        : collections;

      await setDoc(
        doc(db, 'settings', 'taxonomy'),
        {
          categories: nextCategories,
          collections: nextCollections,
          legacyDefaultsRemoved: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      if (existingPost?.images) {
        const removedImages = existingPost.images.filter(
          (oldUrl) => !validImages.includes(oldUrl)
        );
        await Promise.all(removedImages.map((url) => deleteImageFromR2(url)));
      }
      triggerSitemapRevalidate([
        `/posts/${cleanSlug}`,
        ...(cleanCategory ? [`/categories/${getTaxonomySlug(cleanCategory)}`] : []),
        ...(cleanCollection ? [`/collections/${getTaxonomySlug(cleanCollection)}`] : []),
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const togglePublishPost = async (post: StoryPost): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can publish/unpublish posts.`);
    }
    await updatePost({
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt,
      content: post.content,
      category: post.category,
      collection: post.collection,
      images: post.images.length > 0 ? post.images : [post.coverImage],
      published: !post.published,
    });
  };

  const deletePost = async (postId: string): Promise<void> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can delete posts.`);
    }

    const targetPost = allPostsForAdmin.find((p) => p.id === postId);
    const path = `posts/${postId}`;
    try {
      await deleteDoc(doc(db, 'posts', postId));
      await setDoc(
        doc(db, 'settings', 'taxonomy'),
        {
          deletedPostIds: arrayUnion(postId),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
      if (targetPost) {
        const urlsToDelete = Array.from(
          new Set([
            ...(targetPost.images || []),
            ...(targetPost.coverImage ? [targetPost.coverImage] : []),
          ])
        );
        await Promise.all(urlsToDelete.map((url) => deleteImageFromR2(url)));
      }
      triggerSitemapRevalidate(
        targetPost?.slug ? [`/posts/${targetPost.slug}`] : []
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const bulkImportPosts = async (
    items: ParsedJsonStory[],
    options: BulkImportOptions
  ): Promise<BulkImportResult> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can bulk import stories.`);
    }

    const dbExists = await checkFirestoreDatabaseExists(true);
    if (!dbExists) {
      throw new Error(
        `Cloud Firestore (default) database has not been created yet in Firebase Console for project "${firebaseConfig.projectId}".`
      );
    }

    const total = items.length;
    const failures: BulkImportFailure[] = [];
    let uploaded = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    let cancelled = false;
    let quotaExceeded = false;

    const emitProgress = (
      phase: BulkImportProgress['phase'],
      processed: number,
      currentBatch: number,
      totalBatches: number,
      currentTitle: string
    ) => {
      options.onProgress?.({
        phase,
        processed,
        total,
        uploaded,
        updated,
        skipped,
        failed,
        currentBatch,
        totalBatches,
        currentTitle,
      });
    };

    emitProgress('preparing', 0, 0, 0, 'Preparing stories for Firestore...');

    // Index existing posts for fast duplicate lookup
    const existingBySlug = new Map<string, StoryPost>();
    const existingByTitle = new Map<string, StoryPost>();
    const usedSlugs = new Set<string>();
    const usedIds = new Set<string>();

    for (const p of allPostsForAdmin) {
      if (p.slug) {
        existingBySlug.set(p.slug.toLowerCase(), p);
        usedSlugs.add(p.slug.toLowerCase());
      }
      if (p.id) {
        usedIds.add(p.id.toLowerCase());
      }
      if (p.title) {
        existingByTitle.set(p.title.trim().toLowerCase(), p);
      }
    }

    interface PreparedWrite {
      docId: string;
      slug: string;
      isUpdate: boolean;
      source: ParsedJsonStory;
      payload: Record<string, unknown>;
      estimatedBytes: number;
    }

    const preparedWrites: PreparedWrite[] = [];
    const addedCategories = new Set<string>();
    const addedCollections = new Set<string>();
    const changedPaths: string[] = [];

    const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
    const measureBytes = (obj: Record<string, unknown>): number => {
      try {
        const json = JSON.stringify(obj);
        return textEncoder ? textEncoder.encode(json).length : json.length * 2;
      } catch {
        return 4096;
      }
    };

    for (let i = 0; i < items.length; i++) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }

      const item = items[i];
      const cleanTitle = item.title.trim().slice(0, VALIDATION_LIMITS.POST_TITLE_MAX);
      const cleanContent = item.content.trim().slice(0, VALIDATION_LIMITS.POST_CONTENT_MAX);
      const cleanCategory = item.category
        .trim()
        .slice(0, VALIDATION_LIMITS.POST_CATEGORY_MAX);
      const cleanCollection = item.collection
        .trim()
        .slice(0, VALIDATION_LIMITS.POST_COLLECTION_MAX);
      const cleanExcerpt = (
        item.excerpt.trim() || cleanContent.replace(/\s+/g, ' ').slice(0, 180)
      ).slice(0, VALIDATION_LIMITS.POST_EXCERPT_MAX);

      if (!cleanTitle || !cleanContent) {
        failed++;
        failures.push({
          title: cleanTitle || '(Untitled)',
          sourcePath: item.sourcePath,
          reason: 'Missing required title or story content.',
        });
        continue;
      }

      const baseSlug = toRomanizedSlug(
        item.slug || cleanTitle,
        VALIDATION_LIMITS.POST_SLUG_MAX
      );
      const matchedExisting =
        existingBySlug.get(baseSlug.toLowerCase()) ||
        existingByTitle.get(cleanTitle.toLowerCase());

      if (matchedExisting && options.duplicateStrategy === 'skip') {
        skipped++;
        continue;
      }

      let targetSlug: string;
      let targetDocId: string;
      let isUpdate = false;

      if (matchedExisting && options.duplicateStrategy === 'overwrite') {
        targetSlug = matchedExisting.slug;
        targetDocId = matchedExisting.id;
        isUpdate = true;
      } else {
        targetSlug = deduplicateSlug(
          baseSlug,
          usedSlugs,
          VALIDATION_LIMITS.POST_SLUG_MAX
        );
        usedSlugs.add(targetSlug.toLowerCase());

        let candidateId = sanitizeFirestoreDocId(targetSlug);
        if (usedIds.has(candidateId.toLowerCase())) {
          candidateId = generateSafeId('post');
        }
        usedIds.add(candidateId.toLowerCase());
        targetDocId = candidateId;
      }

      // Ensure Firestore security rule isValidId(postId) passes strictly
      if (!VALIDATION_LIMITS.ID_REGEX.test(targetDocId)) {
        targetDocId = generateSafeId('post');
      }

      let validImages = (item.images || [])
        .map((img) => img.trim())
        .filter(
          (img) =>
            img.length > 0 && img.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS
        )
        .slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT);

      if (validImages.length === 0) {
        validImages = [DEFAULT_FALLBACK_COVER_IMAGE];
      }

      if (options.mirrorImagesToStorage) {
        emitProgress(
          'preparing',
          i + 1,
          0,
          0,
          `Mirroring images (${i + 1}/${total}): ${cleanTitle}`
        );
        const mirrored: string[] = [];
        for (let imgIdx = 0; imgIdx < validImages.length; imgIdx++) {
          const candidate = validImages[imgIdx];
          if (isR2StoredUrl(candidate) || candidate.startsWith('/')) {
            mirrored.push(candidate);
          } else {
            try {
              const stored = await transferImageToR2(
                candidate,
                `${targetSlug}-${imgIdx + 1}.webp`
              );
              mirrored.push(
                stored.length <= VALIDATION_LIMITS.POST_IMAGE_MAX_CHARS
                  ? stored
                  : candidate
              );
            } catch {
              mirrored.push(candidate);
            }
          }
        }
        validImages = mirrored;
      }

      const finalPublished =
        options.publishOverride === 'publish'
          ? true
          : options.publishOverride === 'draft'
          ? false
          : item.published !== false;

      const createdAtTs = isUpdate && matchedExisting?.createdAt
        ? Timestamp.fromDate(matchedExisting.createdAt)
        : Timestamp.fromDate(
            item.createdAt instanceof Date && !Number.isNaN(item.createdAt.getTime())
              ? item.createdAt
              : new Date()
          );

      const updatedAtTs = Timestamp.fromDate(
        item.updatedAt instanceof Date && !Number.isNaN(item.updatedAt.getTime())
          ? item.updatedAt
          : new Date()
      );

      const payload: Record<string, unknown> = {
        title: cleanTitle,
        slug: targetSlug,
        legacySlug: item.externalId || targetDocId,
        excerpt: cleanExcerpt,
        content: cleanContent,
        category: cleanCategory,
        collection: cleanCollection,
        coverImage: validImages[0],
        images: validImages,
        authorEmail: user.email || ADMIN_EMAIL,
        published: finalPublished,
        createdAt: createdAtTs,
        updatedAt: updatedAtTs,
      };

      const estimatedBytes = measureBytes({
        title: cleanTitle,
        slug: targetSlug,
        excerpt: cleanExcerpt,
        content: cleanContent,
        category: cleanCategory,
        collection: cleanCollection,
        coverImage: validImages[0],
        images: validImages,
      });

      // Firestore single-document hard ceiling is 1 MiB (1,048,576 bytes); keep safe margin
      if (estimatedBytes > 900 * 1024) {
        const trimmedContent = cleanContent.slice(0, 80000);
        payload.content = trimmedContent;
      }

      preparedWrites.push({
        docId: targetDocId,
        slug: targetSlug,
        isUpdate,
        source: item,
        payload,
        estimatedBytes: Math.min(estimatedBytes, 900 * 1024),
      });
    }

    // Group prepared writes into dual-limit batches (max 75 docs AND max 3 MiB per writeBatch)
    const MAX_DOCS_PER_BATCH = 75;
    const MAX_BYTES_PER_BATCH = 3 * 1024 * 1024;
    const batches: PreparedWrite[][] = [];
    let currentChunk: PreparedWrite[] = [];
    let currentChunkBytes = 0;

    for (const pw of preparedWrites) {
      if (
        currentChunk.length >= MAX_DOCS_PER_BATCH ||
        (currentChunk.length > 0 &&
          currentChunkBytes + pw.estimatedBytes > MAX_BYTES_PER_BATCH)
      ) {
        batches.push(currentChunk);
        currentChunk = [];
        currentChunkBytes = 0;
      }
      currentChunk.push(pw);
      currentChunkBytes += pw.estimatedBytes;
    }
    if (currentChunk.length > 0) {
      batches.push(currentChunk);
    }

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const isQuotaError = (err: unknown): boolean => {
      const msg = String(err instanceof Error ? err.message : err).toLowerCase();
      return msg.includes('quota exceeded') || msg.includes('free daily');
    };
    const isTransientError = (err: unknown): boolean => {
      const msg = String(err instanceof Error ? err.message : err).toLowerCase();
      return (
        msg.includes('resource-exhausted') ||
        msg.includes('unavailable') ||
        msg.includes('deadline-exceeded') ||
        msg.includes('aborted') ||
        msg.includes('internal') ||
        msg.includes('network')
      );
    };

    const totalBatches = batches.length;
    let processedSoFar = skipped + failed;

    for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }

      const chunk = batches[batchIdx];
      const batchLabel = chunk[0]?.source.title || `Batch ${batchIdx + 1}`;
      emitProgress(
        'uploading',
        processedSoFar,
        batchIdx + 1,
        totalBatches,
        batchLabel
      );

      let batchCommitted = false;
      let lastErr: unknown = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const batch = writeBatch(db);
          for (const pw of chunk) {
            batch.set(doc(db, 'posts', pw.docId), pw.payload, { merge: true });
          }
          await batch.commit();
          batchCommitted = true;
          break;
        } catch (err) {
          lastErr = err;
          if (isQuotaError(err)) {
            quotaExceeded = true;
            break;
          }
          if (attempt < 2 && isTransientError(err)) {
            await sleep(attempt === 0 ? 1000 : 2500);
            continue;
          }
          break;
        }
      }

      if (batchCommitted) {
        for (const pw of chunk) {
          if (pw.isUpdate) updated++;
          else uploaded++;
          const cat = String(pw.payload.category || '').trim();
          const col = String(pw.payload.collection || '').trim();
          if (cat) addedCategories.add(cat);
          if (col) addedCollections.add(col);
          if (changedPaths.length < 50) {
            changedPaths.push(`/posts/${pw.slug}`);
          }
        }
        processedSoFar += chunk.length;
      } else if (quotaExceeded) {
        for (const pw of chunk) {
          failed++;
          failures.push({
            title: pw.source.title,
            sourcePath: pw.source.sourcePath,
            reason:
              'Firestore daily quota exceeded. Remaining stories were not uploaded — you can resume with "Skip existing" once quota resets.',
          });
        }
        processedSoFar += chunk.length;
        break;
      } else {
        // Fallback: write documents individually so 1 invalid story never blocks the rest of the batch
        for (const pw of chunk) {
          if (options.signal?.aborted) {
            cancelled = true;
            break;
          }
          try {
            await setDoc(doc(db, 'posts', pw.docId), pw.payload, { merge: true });
            if (pw.isUpdate) updated++;
            else uploaded++;
            const cat = String(pw.payload.category || '').trim();
            const col = String(pw.payload.collection || '').trim();
            if (cat) addedCategories.add(cat);
            if (col) addedCollections.add(col);
            if (changedPaths.length < 50) {
              changedPaths.push(`/posts/${pw.slug}`);
            }
          } catch (singleErr) {
            if (isQuotaError(singleErr)) {
              quotaExceeded = true;
            }
            failed++;
            failures.push({
              title: pw.source.title,
              sourcePath: pw.source.sourcePath,
              reason:
                singleErr instanceof Error
                  ? singleErr.message
                  : lastErr instanceof Error
                  ? lastErr.message
                  : 'Failed to write document to Firestore.',
            });
            if (quotaExceeded) break;
          }
          processedSoFar++;
        }
        if (quotaExceeded) break;
      }

      emitProgress(
        'uploading',
        processedSoFar,
        batchIdx + 1,
        totalBatches,
        batchLabel
      );

      // Brief yield between large batches to keep UI smooth and respect Firestore write rate limits
      if (batchIdx < totalBatches - 1) {
        await sleep(120);
      }
    }

    // Update settings/taxonomy ONCE with all newly discovered categories & collections
    const existingCatsLower = new Set(categories.map((c) => c.toLowerCase()));
    const existingColsLower = new Set(collections.map((c) => c.toLowerCase()));
    const newCats = Array.from(addedCategories).filter(
      (c) => !existingCatsLower.has(c.toLowerCase())
    );
    const newCols = Array.from(addedCollections).filter(
      (c) => !existingColsLower.has(c.toLowerCase())
    );

    if ((uploaded > 0 || updated > 0) && (newCats.length > 0 || newCols.length > 0)) {
      emitProgress(
        'updating_taxonomy',
        processedSoFar,
        totalBatches,
        totalBatches,
        'Updating categories & collections...'
      );
      try {
        const mergedCategories = Array.from(
          new Set([...categories, ...addedCategories])
        ).sort();
        const mergedCollections = Array.from(
          new Set([...collections, ...addedCollections])
        ).sort();
        await setDoc(
          doc(db, 'settings', 'taxonomy'),
          {
            categories: mergedCategories,
            collections: mergedCollections,
            legacyDefaultsRemoved: true,
            initialArchiveSeeded: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch (taxErr) {
        console.warn('Taxonomy update notice after bulk import:', taxErr);
      }
    }

    if (uploaded > 0 || updated > 0) {
      triggerSitemapRevalidate(changedPaths);
    }

    emitProgress(
      cancelled ? 'cancelled' : 'done',
      processedSoFar,
      totalBatches,
      totalBatches,
      cancelled ? 'Import cancelled' : 'Import complete'
    );

    return {
      total,
      uploaded,
      updated,
      skipped,
      failed,
      cancelled,
      quotaExceeded,
      newCategoriesCount: newCats.length,
      newCollectionsCount: newCols.length,
      failures,
    };
  };

  const saveSeoKeywords = async (
    rawOrList: string | string[]
  ): Promise<string[]> => {
    if (!user || !isAdmin) {
      throw new Error(`Only verified admin (${ADMIN_EMAIL}) can update SEO keywords.`);
    }
    const parsed = parseSeoKeywordsInput(rawOrList);
    const path = 'settings/seo';
    try {
      await setDoc(
        doc(db, 'settings', 'seo'),
        {
          seoKeywords: parsed,
          rawKeywordsText: parsed.join(', '),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setSeoKeywords(parsed);
      setGlobalSeoKeywords(parsed);
      triggerSitemapRevalidate(['/']);
      return parsed;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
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
