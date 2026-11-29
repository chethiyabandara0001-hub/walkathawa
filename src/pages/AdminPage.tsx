import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  LogIn,
  LogOut,
  Plus,
  Trash2,
  Upload,
  X,
  Edit3,
  Check,
  Globe,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Star,
  Layers,
  FolderKanban,
  Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { firebaseConfig } from '../firebase';
import { BulkJsonUploader } from '../components/BulkJsonUploader';
import {
  SEOHead,
  SEO_LIMITS,
  LONG_TAIL_2026_KEYWORDS,
  DEFAULT_SEO_KEYWORDS,
  formatNaturalSeoTitle,
  formatNaturalSeoDescription,
} from '../components/SEOHead';
import { ADMIN_EMAIL, StoryPost, VALIDATION_LIMITS } from '../types';
import {
  checkR2Status,
  deleteImageFromR2,
  transferImageToR2,
  uploadImageFileToR2,
} from '../utils/imageUtils';

import {
  SITE_ORIGIN,
  MAX_SEO_KEYWORDS_COUNT,
  parseSeoKeywordsInput,
} from '../lib/seo';
import { getTaxonomySlug } from '../lib/slugs';
import { countStoryWords, MIN_STORY_WORDS } from '../lib/storyJsonParser';

export function AdminPage() {
  const {
    user,
    isAdmin,
    authReady,
    signingIn,
    authError,
    authErrorCode,
    allPostsForAdmin,
    firestorePostsCount,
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
    addCategory,
    removeCategory,
    addCollection,
    removeCollection,
    adminEmails,
    addAdminEmail,
    removeAdminEmail,
    seoKeywords,
    saveSeoKeywords,
  } = useApp();

  const [searchParams, setSearchParams] = useSearchParams();
  const editIdParam = searchParams.get('edit');

  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingSlug, setEditingSlug] = useState<string>('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [collectionName, setCollectionName] = useState('');
  const [newCollectionInput, setNewCollectionInput] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [published, setPublished] = useState<boolean>(true);
  const [imageUrlInput, setImageUrlInput] = useState('');

  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingPost, setSavingPost] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showSitemapModal, setShowSitemapModal] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteAllProgress, setDeleteAllProgress] = useState<{
    deleted: number;
    total: number;
  } | null>(null);
  const [newAdminEmailInput, setNewAdminEmailInput] = useState('');
  const [adminStoryFilter, setAdminStoryFilter] = useState('');
  const [adminStorySort, setAdminStorySort] = useState<'newest' | 'shortest'>('newest');
  const [adminStoriesVisibleCount, setAdminStoriesVisibleCount] = useState(50);
  const [shortStoryMaxWords, setShortStoryMaxWords] = useState<number>(MIN_STORY_WORDS);
  const [showShortPreview, setShowShortPreview] = useState(false);
  const [confirmDeleteShort, setConfirmDeleteShort] = useState(false);
  const [deletingShort, setDeletingShort] = useState(false);
  const [deleteShortProgress, setDeleteShortProgress] = useState<{
    deleted: number;
    total: number;
  } | null>(null);
  const [seoKeywordsInput, setSeoKeywordsInput] = useState(() =>
    seoKeywords.join(', ')
  );
  const [savingSeoKeywords, setSavingSeoKeywords] = useState(false);
  const [seoKeywordsNotice, setSeoKeywordsNotice] = useState<string | null>(
    null
  );
  const [r2Status, setR2Status] = useState<{
    configured: boolean;
    bucket: string | null;
    projectId?: string;
    hasPublicUrl: boolean;
  } | null>(null);

  const breadcrumbs = [
    { label: 'Home', href: '/' },
    { label: 'Admin Panel' },
  ];

  useEffect(() => {
    setSeoKeywordsInput(seoKeywords.join(', '));
  }, [seoKeywords]);

  useEffect(() => {
    checkR2Status().then(setR2Status);
  }, []);

  useEffect(() => {
    if (editIdParam) {
      const target = allPostsForAdmin.find((p) => p.id === editIdParam);
      if (target) {
        loadPostIntoForm(target);
      }
    }
  }, [editIdParam, allPostsForAdmin.length]);

  const loadPostIntoForm = (post: StoryPost) => {
    setEditingPostId(post.id);
    setEditingSlug(post.slug);
    setTitle(post.title);
    setCategory(post.category);
    setCollectionName(post.collection);
    setExcerpt(post.excerpt);
    setContent(post.content);
    setImages(post.images.length > 0 ? [...post.images] : [post.coverImage]);
    setPublished(post.published !== false);
    setStatusMessage(`Editing "${post.title}" — make changes below and click Update & Publish.`);
    setErrorMessage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetForm = () => {
    setEditingPostId(null);
    setEditingSlug('');
    setTitle('');
    setCategory(categories[0] || '');
    setCollectionName('');
    setExcerpt('');
    setContent('');
    setImages([]);
    setPublished(true);
    setImageUrlInput('');
    if (searchParams.has('edit')) {
      setSearchParams({});
    }
  };

  const handleCreateCategory = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = newCategoryInput.trim();
    if (!clean) return;
    setErrorMessage(null);
    try {
      await addCategory(clean);
      setCategory(clean);
      setNewCategoryInput('');
      setStatusMessage(`Created category "${clean}" and selected it.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to create category.'
      );
    }
  };

  const handleCreateCollection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = newCollectionInput.trim();
    if (!clean) return;
    setErrorMessage(null);
    try {
      await addCollection(clean);
      setCollectionName(clean);
      setNewCollectionInput('');
      setStatusMessage(`Created collection "${clean}" and selected it.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to create collection.'
      );
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingImage(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        if (images.length + uploadedUrls.length >= VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT) {
          break;
        }
        const r2Url = await uploadImageFileToR2(files[i]);
        uploadedUrls.push(r2Url);
      }
      setImages((prev) =>
        [...prev, ...uploadedUrls].slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT)
      );
      setStatusMessage(
        `Uploaded ${uploadedUrls.length} image(s). Ready to publish.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to upload image.'
      );
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = async () => {
    const clean = imageUrlInput.trim();
    if (!clean) return;
    if (images.length >= VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT) {
      setErrorMessage(`Maximum ${VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT} images per post.`);
      return;
    }
    setUploadingImage(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const r2Url = await transferImageToR2(clean);
      setImages((prev) => [...prev, r2Url]);
      setImageUrlInput('');
      setStatusMessage('Added image link.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to add image URL.'
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleDeleteAllFromFirestore = async () => {
    setDeletingAll(true);
    setDeleteAllProgress({ deleted: 0, total: firestorePostsCount });
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await deleteAllPostsFromFirestore((deleted, total) => {
        setDeleteAllProgress({ deleted, total });
      });
      resetForm();
      setConfirmDeleteAll(false);
      if (result.deletedPosts === 0 && result.failed === 0) {
        setStatusMessage(
          'Firestore is already clean (0 stories found) and categories/collections were reset.'
        );
      } else {
        setStatusMessage(
          `Deleted ${result.deletedPosts} stor${
            result.deletedPosts === 1 ? 'y' : 'ies'
          } from Firestore and cleared all categories & collections.${
            result.failed > 0 ? ` (${result.failed} failed)` : ''
          }`
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to delete all stories from Firestore.'
      );
    } finally {
      setDeletingAll(false);
      setDeleteAllProgress(null);
    }
  };

  const handleDeleteShortFromFirestore = async () => {
    const threshold = Math.max(1, Math.floor(Number(shortStoryMaxWords) || MIN_STORY_WORDS));
    setDeletingShort(true);
    setDeleteShortProgress({ deleted: 0, total: 0 });
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await deleteShortPostsFromFirestore(threshold, (deleted, total) => {
        setDeleteShortProgress({ deleted, total });
      });
      setConfirmDeleteShort(false);
      setShowShortPreview(false);
      if (result.deletedPosts === 0 && result.failed === 0) {
        setStatusMessage(
          `No stories found in Firestore with fewer than ${threshold} words.`
        );
      } else {
        setStatusMessage(
          `Removed ${result.deletedPosts} short stor${
            result.deletedPosts === 1 ? 'y' : 'ies'
          } (under ${threshold} words) from Firestore.${
            result.failed > 0 ? ` (${result.failed} failed)` : ''
          }`
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to remove short stories from Firestore.'
      );
    } finally {
      setDeletingShort(false);
      setDeleteShortProgress(null);
    }
  };

  const handleAddAdminEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newAdminEmailInput.trim().toLowerCase();
    if (!clean) return;
    setErrorMessage(null);
    try {
      await addAdminEmail(clean);
      setNewAdminEmailInput('');
      setStatusMessage(`Added "${clean}" to Firestore admin configuration.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to update admin configuration.'
      );
    }
  };

  const handleSaveSeoKeywords = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingSeoKeywords(true);
    setSeoKeywordsNotice(null);
    setErrorMessage(null);
    try {
      const saved = await saveSeoKeywords(seoKeywordsInput);
      setSeoKeywordsInput(saved.join(', '));
      setSeoKeywordsNotice(
        saved.length > 0
          ? `Saved & applied ${saved.length} SEO keyword(s) site-wide (<meta name="keywords">, JSON-LD & footer).`
          : 'Cleared site-wide SEO keywords.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to save SEO keywords to Firestore.'
      );
    } finally {
      setSavingSeoKeywords(false);
    }
  };

  const handleRemoveSingleSeoKeyword = (keywordToRemove: string) => {
    const remaining = parseSeoKeywordsInput(seoKeywordsInput).filter(
      (kw) => kw.toLowerCase() !== keywordToRemove.toLowerCase()
    );
    setSeoKeywordsInput(remaining.join(', '));
    setSeoKeywordsNotice(null);
  };

  const handleResetDefaultSeoKeywords = () => {
    setSeoKeywordsInput(DEFAULT_SEO_KEYWORDS.join(', '));
    setSeoKeywordsNotice(null);
  };

  const handleRemoveImage = async (indexToRemove: number) => {
    const targetUrl = images[indexToRemove];
    setImages((prev) => prev.filter((_, idx) => idx !== indexToRemove));
    if (!editingPostId && targetUrl) {
      await deleteImageFromR2(targetUrl);
    }
  };

  const handleSetAsCoverImage = (index: number) => {
    if (index === 0) return;
    setImages((prev) => {
      const next = [...prev];
      const [selected] = next.splice(index, 1);
      next.unshift(selected);
      return next;
    });
    setStatusMessage('Updated primary cover image.');
  };

  const savePostWithStatus = async (shouldPublish: boolean) => {
    setErrorMessage(null);
    setStatusMessage(null);

    if (!title.trim()) {
      setErrorMessage('Please enter a story title.');
      return;
    }
    if (!content.trim()) {
      setErrorMessage('Please enter the story text.');
      return;
    }
    const pendingUrl = imageUrlInput.trim();
    const combinedImages = pendingUrl
      ? [...images, pendingUrl].slice(0, VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT)
      : [...images];

    if (combinedImages.length === 0) {
      setErrorMessage('Please upload an image or paste an image URL for the story.');
      return;
    }

    const finalCategory = category.trim() || newCategoryInput.trim();
    const finalCollection = collectionName.trim() || newCollectionInput.trim();

    setSavingPost(true);
    try {
      if (editingPostId) {
        await updatePost({
          id: editingPostId,
          slug: editingSlug,
          title,
          excerpt,
          content,
          category: finalCategory,
          collection: finalCollection,
          images: combinedImages,
          published: shouldPublish,
        });
        setStatusMessage(
          shouldPublish
            ? 'Story updated, image saved in R2, and link published to Firestore!'
            : 'Story saved as draft with R2 link in Firestore.'
        );
      } else {
        await createPost({
          title,
          excerpt,
          content,
          category: finalCategory,
          collection: finalCollection,
          images: combinedImages,
          published: shouldPublish,
        });
        setStatusMessage(
          shouldPublish
            ? 'New story published to Firestore!'
            : 'New story saved as draft in Firestore.'
        );
      }
      setNewCategoryInput('');
      setNewCollectionInput('');
      resetForm();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to save story to Firestore.'
      );
    } finally {
      setSavingPost(false);
    }
  };

  const handleSubmitPost = async (e: React.FormEvent) => {
    e.preventDefault();
    await savePostWithStatus(published);
  };

  const handleDeletePost = async (postId: string, postTitle: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setDeletingId(postId);
    try {
      await deletePost(postId);
      if (editingPostId === postId) {
        resetForm();
      }
      setStatusMessage(`Deleted "${postTitle}" from Firestore.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to delete story.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleTogglePublish = async (post: StoryPost) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setTogglingId(post.id);
    try {
      await togglePublishPost(post);
      setStatusMessage(
        post.published
          ? `Moved "${post.title}" to drafts.`
          : `Published "${post.title}" to live gallery.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to change publish status.'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const generateDynamicSitemapXml = () => {
    const origin = SITE_ORIGIN;
    const defaultStaticLastmod = new Date().toISOString().split('T')[0];
    const escapeXml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

    const publishedPosts = allPostsForAdmin.filter((p) => p.published !== false);
    const canonicalPosts = publishedPosts.filter(
      (p) => !p.canonicalSlug || p.canonicalSlug === p.slug
    );
    const latestPostLastmod =
      publishedPosts.length > 0
        ? publishedPosts
            .map((p) => p.updatedAt.toISOString().split('T')[0])
            .sort()
            .reverse()[0]
        : defaultStaticLastmod;

    const entries: Array<{
      loc: string;
      lastmod: string;
      priority: string;
      changefreq: string;
    }> = [
      { loc: `${origin}/`, lastmod: latestPostLastmod, priority: '1.0', changefreq: 'daily' },
      { loc: `${origin}/posts`, lastmod: latestPostLastmod, priority: '0.9', changefreq: 'daily' },
      { loc: `${origin}/categories`, lastmod: latestPostLastmod, priority: '0.8', changefreq: 'daily' },
      { loc: `${origin}/collections`, lastmod: latestPostLastmod, priority: '0.8', changefreq: 'daily' },
      { loc: `${origin}/about`, lastmod: defaultStaticLastmod, priority: '0.5', changefreq: 'monthly' },
      { loc: `${origin}/contact`, lastmod: defaultStaticLastmod, priority: '0.5', changefreq: 'monthly' },
      { loc: `${origin}/privacy-policy`, lastmod: defaultStaticLastmod, priority: '0.4', changefreq: 'monthly' },
      { loc: `${origin}/terms-and-conditions`, lastmod: defaultStaticLastmod, priority: '0.4', changefreq: 'monthly' },
    ];

    const seenLocs = new Set(entries.map((e) => e.loc));

    const totalArchivePages = Math.max(1, Math.ceil(canonicalPosts.length / 30));
    for (let pageNum = 2; pageNum <= totalArchivePages; pageNum++) {
      for (const basePath of ['/', '/posts']) {
        const loc = `${origin}${basePath}?page=${pageNum}`;
        if (seenLocs.has(loc)) continue;
        seenLocs.add(loc);
        entries.push({
          loc,
          lastmod: latestPostLastmod,
          priority: '0.7',
          changefreq: 'daily',
        });
      }
    }

    const defaultSinhalaCategories = [
      'අම්ම පුතා',
      'වයිෆ් හෝ GF',
      'සහෝදර/සහෝදරී',
      'තාත්ත දුව',
      'පවුලේ අන් අය සමග',
      'සම ලිංගික',
      'වැඩිමහල් බාල',
      'වෙනත්',
    ];
    const mergedCategories = Array.from(
      new Set([
        ...defaultSinhalaCategories,
        ...categories.map((c) => c.trim()).filter(Boolean),
        ...publishedPosts.map((p) => (p.category || '').trim()).filter(Boolean),
      ])
    ).sort();

    for (const c of mergedCategories) {
      const loc = `${origin}/categories/${getTaxonomySlug(c)}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      const catPosts = publishedPosts.filter(
        (p) => p.category.toLowerCase() === c.toLowerCase()
      );
      const catLastmod =
        catPosts.length > 0
          ? catPosts
              .map((p) => p.updatedAt.toISOString().split('T')[0])
              .sort()
              .reverse()[0]
          : latestPostLastmod;
      entries.push({
        loc,
        lastmod: catLastmod,
        priority: '0.8',
        changefreq: 'daily',
      });
    }

    const mergedCollections = Array.from(
      new Set([
        ...collections.map((c) => c.trim()).filter(Boolean),
        ...publishedPosts.map((p) => (p.collection || '').trim()).filter(Boolean),
      ])
    ).sort();

    for (const c of mergedCollections) {
      const loc = `${origin}/collections/${getTaxonomySlug(c)}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      const colPosts = publishedPosts.filter(
        (p) => p.collection.toLowerCase() === c.toLowerCase()
      );
      const colLastmod =
        colPosts.length > 0
          ? colPosts
              .map((p) => p.updatedAt.toISOString().split('T')[0])
              .sort()
              .reverse()[0]
          : latestPostLastmod;
      entries.push({
        loc,
        lastmod: colLastmod,
        priority: '0.8',
        changefreq: 'daily',
      });
    }

    for (const p of canonicalPosts) {
      const loc = `${origin}/posts/${p.slug || encodeURIComponent(p.id)}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      entries.push({
        loc,
        lastmod: p.updatedAt.toISOString().split('T')[0],
        priority: '0.9',
        changefreq: 'weekly',
      });
    }

    const xmlRows = entries
      .map(
        (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
    <lastmod>${escapeXml(entry.lastmod)}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
      )
      .join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${xmlRows}\n</urlset>`;
  };

  const handleDownloadSitemap = () => {
    const xml = generateDynamicSitemapXml();
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sitemap.xml';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <SEOHead
        title="Admin Panel"
        description="Administrator dashboard for adding categories, creating, editing, publishing, and deleting stories in Firestore."
        canonicalPath="/admin"
        breadcrumbs={breadcrumbs}
        noindex
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-8 border-b border-slate-200 dark:border-[#1e2f52]">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
            walkathawa Admin · Manage Categories, Collections, Posts & Images
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            Admin Panel
          </h1>
        </div>

        {user && (
          <div className="flex flex-wrap items-center gap-3">
            {editingPostId && (
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setStatusMessage('Ready to create a new story.');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ New Post</span>
              </button>
            )}
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {user.email}
            </span>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </div>

      {/* Authentication Gate */}
      {!authReady ? (
        <div className="py-16 text-center text-sm text-slate-500">
          Checking authentication status...
        </div>
      ) : !user ? (
        <div className="max-w-lg mx-auto my-12 p-8 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] text-center space-y-5">
          <h2 className="text-xl font-bold text-slate-950 dark:text-white">
            Administrator Sign In
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Sign in with Google using the authorized administrator account (
            <span className="font-mono text-xs text-slate-900 dark:text-slate-100">
              {ADMIN_EMAIL}
            </span>
            ) to manage stories, categories, collections, bulk JSON uploads, and
            site-wide SEO keywords in Firestore.
          </p>

          {authError && (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-left space-y-2">
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                Sign-In Notice
              </p>
              <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                {authError}
              </p>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={signingIn}
              onClick={signInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-xl bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              <span>{signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}</span>
            </button>

            {(authErrorCode === 'auth/popup-blocked' ||
              authErrorCode === 'auth/popup-closed-by-user' ||
              authErrorCode === 'auth/cancelled-popup-request') &&
              typeof window !== 'undefined' &&
              window.self === window.top && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={signInWithGoogleRedirect}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer disabled:opacity-60"
                >
                  <span>Popup blocked? Sign in via Redirect instead</span>
                </button>
              )}
          </div>
        </div>
      ) : !isAdmin ? (
        <div className="max-w-lg mx-auto my-12 p-8 rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50/40 dark:bg-red-950/20 text-center space-y-4">
          <h2 className="text-xl font-bold text-red-700 dark:text-red-300">
            Access Restricted
          </h2>
          <p className="text-sm text-slate-700 dark:text-slate-300">
            Signed in as <strong>{user.email}</strong>. Only authorized administrator accounts (
            <code className="font-mono">{ADMIN_EMAIL}</code>) have permissions to open the Admin Panel.
          </p>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Switch Google Account</span>
          </button>
        </div>
      ) : (
        /* Verified Admin Workspace */
        <>
          <BulkJsonUploader />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 7 Columns: Add / Edit / Publish Story Form */}
          <div className="lg:col-span-7 p-6 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38]">
            <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-200 dark:border-[#1e2f52]">
              <div>
                <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                  {editingPostId ? 'Edit Existing Story' : 'Create & Publish New Story'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {editingPostId
                    ? 'Update text, change category, add/remove images, or republish.'
                    : 'Create or select a category, attach images, and publish to Firestore.'}
                </p>
              </div>
              {editingPostId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Switch to New Story</span>
                </button>
              )}
            </div>

            {statusMessage && (
              <div className="mb-5 p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div className="mb-5 p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-200">
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleSubmitPost} className="space-y-5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="post-title"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Story Title (H1 &amp; SEO Title) *
                  </label>
                  <span
                    className={`text-[11px] tabular-nums ${
                      title.length > SEO_LIMITS.TITLE_MAX
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {title.length}/{SEO_LIMITS.TITLE_MAX} chars (Auto-capped at 60 in SERP)
                  </span>
                </div>
                <input
                  id="post-title"
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.POST_TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. අම්මා වල් කතා 2026 — අලුත් ගෙදර රහස"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Category Selection & Creation */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] space-y-3">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="post-category-select"
                    className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Assign Story to Category
                  </label>
                  {category && (
                    <Link
                      to={`/categories/${getTaxonomySlug(category)}`}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                    >
                      <span>View &ldquo;{category}&rdquo; Page</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                </div>

                {categories.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                          category === cat
                            ? 'bg-blue-600 text-white'
                            : 'bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-300 hover:border-blue-400'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No categories yet. Type a category name below and click Add Category.
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    id="post-category-select"
                    type="text"
                    maxLength={VALIDATION_LIMITS.POST_CATEGORY_MAX}
                    value={newCategoryInput}
                    onChange={(e) => setNewCategoryInput(e.target.value)}
                    placeholder="Type a new category name..."
                    className="flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateCategory()}
                    className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Category</span>
                  </button>
                </div>
              </div>

              {/* Collection Selection & Creation */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] space-y-3">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="post-collection-input"
                    className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Assign Story to Collection (Optional)
                  </label>
                  {collectionName ? (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setCollectionName('')}
                        className="text-xs text-slate-500 hover:text-red-500 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                      >
                        Clear Selection
                      </button>
                      <Link
                        to={`/collections/${getTaxonomySlug(collectionName)}`}
                        className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                      >
                        <span>View &ldquo;{collectionName}&rdquo; Page</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Not in any collection
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCollectionName('')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      collectionName === ''
                        ? 'bg-blue-600 text-white'
                        : 'bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-300 hover:border-blue-400'
                    }`}
                  >
                    None (No Collection)
                  </button>
                  {collections.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() =>
                        setCollectionName((prev) => (prev === col ? '' : col))
                      }
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                        collectionName === col
                          ? 'bg-blue-600 text-white'
                          : 'bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-300 hover:border-blue-400'
                      }`}
                    >
                      {col}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    id="post-collection-input"
                    type="text"
                    maxLength={VALIDATION_LIMITS.POST_COLLECTION_MAX}
                    value={newCollectionInput}
                    onChange={(e) => setNewCollectionInput(e.target.value)}
                    placeholder="Type a new collection name..."
                    className="flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateCollection()}
                    className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Collection</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="post-excerpt"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Natural Meta Description / Excerpt (Under 160 chars)
                  </label>
                  <span
                    className={`text-[11px] tabular-nums ${
                      excerpt.length > SEO_LIMITS.DESCRIPTION_MAX
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {excerpt.length}/{SEO_LIMITS.DESCRIPTION_MAX} chars
                  </span>
                </div>
                <input
                  id="post-excerpt"
                  type="text"
                  maxLength={VALIDATION_LIMITS.POST_EXCERPT_MAX}
                  value={excerpt}
                  onChange={(e) => setExcerpt(e.target.value)}
                  placeholder="Natural 120–155 char summary (avoid keyword stuffing)..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
                {/* Quick 2026 Long-Tail Keyword Insert Pills */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    2026 Long-tail tags:
                  </span>
                  {LONG_TAIL_2026_KEYWORDS.slice(0, 5).map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() =>
                        setExcerpt((prev) =>
                          prev ? `${prev.trim()} ${kw}` : `${kw} — `
                        )
                      }
                      className="px-2 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-600 dark:text-slate-300 hover:border-blue-400 cursor-pointer"
                    >
                      + {kw}
                    </button>
                  ))}
                </div>
                {(title || excerpt) && (
                  <div className="mt-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] space-y-1">
                    <p className="text-[11px] text-slate-400">
                      Google Search Preview (walkathawa.com)
                    </p>
                    <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 truncate">
                      {formatNaturalSeoTitle(title || 'Story Title')}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                      {formatNaturalSeoDescription(
                        excerpt || content.slice(0, 150)
                      )}
                    </p>
                  </div>
                )}
              </div>

              {/* Image Management Section */}
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Story Images ({images.length}/{VALIDATION_LIMITS.POST_IMAGES_MAX_COUNT}) *
                  </label>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {r2Status?.configured
                      ? `Cloudflare R2 Active (${r2Status.bucket})`
                      : 'Firestore Direct WebP Compression Active'}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <label className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#1e2f52] bg-slate-50 dark:bg-[#0a1124] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {uploadingImage ? 'Uploading...' : 'Upload Image(s)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingImage}
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>

                  <div className="flex-1 flex gap-2">
                    <input
                      type="text"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddImageUrl();
                        }
                      }}
                      placeholder="Or paste image URL (https://...)..."
                      className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={handleAddImageUrl}
                      className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] bg-slate-100 dark:bg-[#162544] text-slate-800 dark:text-slate-200 hover:opacity-90 transition-opacity cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {uploadingImage ? 'Saving...' : 'Add Link'}
                    </button>
                  </div>
                </div>

                {images.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                    {images.map((imgSrc, index) => (
                      <div
                        key={index}
                        className="relative group aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 dark:border-[#1e2f52] bg-[#0a1124]"
                      >
                        <img
                          src={imgSrc}
                          alt={`Story image ${index + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-black/80 px-2.5 py-1.5 flex items-center justify-between text-[11px] text-white">
                          <button
                            type="button"
                            onClick={() => handleSetAsCoverImage(index)}
                            title="Set as main cover image"
                            className={`inline-flex items-center gap-1 cursor-pointer ${
                              index === 0
                                ? 'text-amber-300 font-semibold'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            <Star className="w-3 h-3" />
                            <span>{index === 0 ? 'Cover Image' : 'Make Cover'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(index)}
                            aria-label={`Remove image ${index + 1}`}
                            title="Remove this image"
                            className="text-red-300 hover:text-red-100 p-0.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="post-content"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Full Story Text *
                </label>
                <textarea
                  id="post-content"
                  required
                  rows={10}
                  maxLength={VALIDATION_LIMITS.POST_CONTENT_MAX}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write the full story here. Separate paragraphs with a blank line..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 font-editorial leading-relaxed"
                />
              </div>

              {/* Publish Action Bar */}
              <div className="pt-3 border-t border-slate-200 dark:border-[#1e2f52] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {editingPostId && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = allPostsForAdmin.find((p) => p.id === editingPostId);
                        if (target) {
                          handleDeletePost(target.id, target.title);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete This Story</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={savingPost || uploadingImage}
                    onClick={() => savePostWithStatus(false)}
                    className="px-4 py-2.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Save as Draft
                  </button>

                  <button
                    type="button"
                    disabled={savingPost || uploadingImage}
                    onClick={() => savePostWithStatus(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {savingPost
                        ? 'Publishing...'
                        : editingPostId
                        ? 'Update & Publish Story'
                        : 'Publish Story'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Right 5 Columns: Database Config, Category Manager, Collection Manager & Stories Manager */}
          <div className="lg:col-span-5 space-y-6">
            {/* Database & Admin Configuration Card */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                    Firestore Database &amp; Admin Configuration
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Project: <code className="font-mono">{firebaseConfig.projectId}</code> · Live docs:{' '}
                    <strong className="text-slate-800 dark:text-slate-200">{firestorePostsCount}</strong>
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate max-w-[260px]">
                    DB: {firebaseConfig.firestoreDatabaseId}
                  </p>
                </div>
                {confirmDeleteAll ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={deletingAll}
                      onClick={handleDeleteAllFromFirestore}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {deletingAll
                          ? deleteAllProgress && deleteAllProgress.total > 0
                            ? `Deleting ${deleteAllProgress.deleted}/${deleteAllProgress.total}...`
                            : 'Deleting...'
                          : 'Confirm Delete All'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingAll}
                      onClick={() => setConfirmDeleteAll(false)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#162544] cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={deletingAll}
                    onClick={() => setConfirmDeleteAll(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-red-300 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete All Stories</span>
                  </button>
                )}
              </div>

              <form onSubmit={handleAddAdminEmail} className="flex items-center gap-2">
                <input
                  type="email"
                  value={newAdminEmailInput}
                  onChange={(e) => setNewAdminEmailInput(e.target.value)}
                  placeholder="Add admin email to Firestore..."
                  className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Admin</span>
                </button>
              </form>

              <div className="divide-y divide-slate-200 dark:divide-[#1e2f52]">
                {adminEmails.map((email) => (
                  <div
                    key={email}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-mono text-slate-700 dark:text-slate-200 truncate">
                      {email}
                    </span>
                    {email.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? (
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                        Primary Admin
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => removeAdminEmail(email)}
                        className="text-red-500 hover:text-red-400 p-1 cursor-pointer shrink-0"
                        title={`Remove ${email}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Categories Manager */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-blue-500" />
                  <span>Categories ({categories.length})</span>
                </h3>
                <Link
                  to="/categories"
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Categories Page →
                </Link>
              </div>

              <form onSubmit={handleCreateCategory} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.POST_CATEGORY_MAX}
                  value={newCategoryInput}
                  onChange={(e) => setNewCategoryInput(e.target.value)}
                  placeholder="Create new category..."
                  className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create</span>
                </button>
              </form>

              {categories.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No categories created yet. Add your custom categories above.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-[#1e2f52] max-h-56 overflow-y-auto pr-1">
                  {categories.map((cat) => {
                    const count = allPostsForAdmin.filter(
                      (p) => p.category.toLowerCase() === cat.toLowerCase()
                    ).length;

                    return (
                      <div
                        key={cat}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Link
                            to={`/categories/${getTaxonomySlug(cat)}`}
                            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline truncate"
                          >
                            {cat}
                          </Link>
                          <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                            ({count})
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setCategory(cat)}
                            className="text-slate-600 dark:text-slate-300 hover:text-blue-500 cursor-pointer"
                          >
                            Select
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCategory(cat)}
                            title={`Delete category ${cat}`}
                            className="text-red-500 hover:text-red-400 p-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collections Manager */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                  <FolderKanban className="w-4 h-4 text-blue-500" />
                  <span>Collections ({collections.length})</span>
                </h3>
                <Link
                  to="/collections"
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Collections Page →
                </Link>
              </div>

              <form onSubmit={handleCreateCollection} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.POST_COLLECTION_MAX}
                  value={newCollectionInput}
                  onChange={(e) => setNewCollectionInput(e.target.value)}
                  placeholder="Create new collection..."
                  className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create</span>
                </button>
              </form>

              {collections.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No collections created yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-[#1e2f52] max-h-48 overflow-y-auto pr-1">
                  {collections.map((col) => {
                    const count = allPostsForAdmin.filter(
                      (p) => p.collection.toLowerCase() === col.toLowerCase()
                    ).length;

                    return (
                      <div
                        key={col}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Link
                            to={`/collections/${getTaxonomySlug(col)}`}
                            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline truncate"
                          >
                            {col}
                          </Link>
                          <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                            ({count})
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setCollectionName(col)}
                            className="text-slate-600 dark:text-slate-300 hover:text-blue-500 cursor-pointer"
                          >
                            Select
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCollection(col)}
                            title={`Delete collection ${col}`}
                            className="text-red-500 hover:text-red-400 p-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* All Stories List */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] space-y-4">
              {(() => {
                const safeThreshold = Math.max(
                  1,
                  Math.floor(Number(shortStoryMaxWords) || MIN_STORY_WORDS)
                );
                const shortStories = allPostsForAdmin
                  .map((p) => ({ post: p, words: countStoryWords(p.content) }))
                  .filter((item) => item.words < safeThreshold)
                  .sort((a, b) => a.words - b.words);

                return (
                  <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">
                          Remove Short Stories (&lt; {safeThreshold} Words)
                        </h4>
                        <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                          {shortStories.length > 0
                            ? `${shortStories.length} stor${
                                shortStories.length === 1 ? 'y' : 'ies'
                              } under ${safeThreshold} words found in Firestore.`
                            : `No stories under ${safeThreshold} words currently loaded.`}{' '}
                          Stories under {MIN_STORY_WORDS} words are automatically hidden on the public site.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <label
                          htmlFor="short-story-min-words"
                          className="text-[11px] font-medium text-amber-900 dark:text-amber-200"
                        >
                          Min words:
                        </label>
                        <input
                          id="short-story-min-words"
                          type="number"
                          min={1}
                          max={5000}
                          step={10}
                          disabled={deletingShort}
                          value={shortStoryMaxWords}
                          onChange={(e) => {
                            setShortStoryMaxWords(
                              Math.max(1, Math.floor(Number(e.target.value) || 1))
                            );
                            setConfirmDeleteShort(false);
                          }}
                          className="w-20 px-2 py-1 text-xs rounded-lg bg-white dark:bg-[#0a1124] border border-amber-300 dark:border-amber-800/70 text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[50, 100, 150, 200, 300].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={deletingShort}
                            onClick={() => {
                              setShortStoryMaxWords(preset);
                              setConfirmDeleteShort(false);
                            }}
                            className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                              safeThreshold === preset
                                ? 'bg-amber-600 text-white'
                                : 'bg-white dark:bg-[#111d38] border border-amber-200 dark:border-amber-900/50 text-amber-900 dark:text-amber-200 hover:border-amber-400'
                            }`}
                          >
                            &lt; {preset}w
                          </button>
                        ))}
                        {shortStories.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowShortPreview((v) => !v)}
                            className="text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:underline ml-1 cursor-pointer"
                          >
                            {showShortPreview
                              ? 'Hide list'
                              : `Preview (${shortStories.length})`}
                          </button>
                        )}
                      </div>

                      {confirmDeleteShort ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingShort}
                            onClick={handleDeleteShortFromFirestore}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {deletingShort
                                ? deleteShortProgress && deleteShortProgress.total > 0
                                  ? `Deleting ${deleteShortProgress.deleted}/${deleteShortProgress.total}...`
                                  : 'Deleting...'
                                : `Confirm Delete (${shortStories.length})`}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={deletingShort}
                            onClick={() => setConfirmDeleteShort(false)}
                            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#162544] cursor-pointer disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={deletingShort}
                          onClick={() => setConfirmDeleteShort(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            Delete Short Stories ({shortStories.length})
                          </span>
                        </button>
                      )}
                    </div>

                    {showShortPreview && shortStories.length > 0 && (
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-amber-200 dark:border-amber-900/50 bg-white dark:bg-[#0a1124] divide-y divide-slate-200 dark:divide-[#1e2f52]">
                        {shortStories.slice(0, 50).map(({ post, words }) => (
                          <div
                            key={post.id}
                            className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="truncate text-slate-800 dark:text-slate-200 font-medium">
                              {post.title}
                            </span>
                            <span className="text-red-600 dark:text-red-400 font-mono tabular-nums shrink-0">
                              {words} words
                            </span>
                          </div>
                        ))}
                        {shortStories.length > 50 && (
                          <div className="px-2.5 py-1.5 text-[11px] text-slate-500">
                            ...and {shortStories.length - 50} more short stories.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                      Manage Stories ({allPostsForAdmin.length} Total)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Click Edit to modify or add images, or Delete to remove.
                    </p>
                  </div>
                  {allPostsForAdmin.length > 1 && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAdminStorySort('newest')}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                          adminStorySort === 'newest'
                            ? 'bg-[#162544] dark:bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-[#0a1124] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Newest
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdminStorySort('shortest')}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                          adminStorySort === 'shortest'
                            ? 'bg-[#162544] dark:bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-[#0a1124] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Shortest
                      </button>
                    </div>
                  )}
                </div>
                {allPostsForAdmin.length > 0 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={adminStoryFilter}
                      onChange={(e) => {
                        setAdminStoryFilter(e.target.value);
                        setAdminStoriesVisibleCount(50);
                      }}
                      placeholder="Filter stories by title, category, or collection..."
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}
              </div>

              {allPostsForAdmin.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No stories published yet. Use the form on the left to publish your first story.
                </div>
              ) : (() => {
                const q = adminStoryFilter.trim().toLowerCase();
                const filteredBase = q
                  ? allPostsForAdmin.filter(
                      (p) =>
                        p.title.toLowerCase().includes(q) ||
                        p.category.toLowerCase().includes(q) ||
                        p.collection.toLowerCase().includes(q) ||
                        p.slug.toLowerCase().includes(q)
                    )
                  : allPostsForAdmin;
                const filteredAdminStories =
                  adminStorySort === 'shortest'
                    ? [...filteredBase].sort(
                        (a, b) =>
                          countStoryWords(a.content) - countStoryWords(b.content)
                      )
                    : filteredBase;
                const visibleAdminStories = filteredAdminStories.slice(
                  0,
                  adminStoriesVisibleCount
                );

                return (
                  <div className="space-y-3">
                    <div className="divide-y divide-slate-200 dark:divide-[#1e2f52] max-h-[520px] overflow-y-auto pr-1">
                      {visibleAdminStories.map((post) => {
                        const isCurrentlyEditing = editingPostId === post.id;
                        const wordCount = countStoryWords(post.content);
                        const isTooShort = wordCount < MIN_STORY_WORDS;
                        return (
                          <div
                            key={post.id}
                            className={`py-3.5 flex items-center justify-between gap-3 rounded-lg px-2 transition-colors ${
                              isCurrentlyEditing
                                ? 'bg-slate-100 dark:bg-[#162544]'
                                : ''
                            }`}
                          >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={post.coverImage}
                            alt={post.title}
                            referrerPolicy="no-referrer"
                            className="w-12 h-10 rounded object-cover bg-[#0a1124] shrink-0 border border-slate-200 dark:border-[#1e2f52]"
                          />
                          <div className="min-w-0">
                            <Link
                              to={`/posts/${post.slug || encodeURIComponent(post.id)}`}
                              className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:underline truncate block"
                            >
                              {post.title}
                            </Link>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              {post.category && (
                                <>
                                  <Link
                                    to={`/categories/${getTaxonomySlug(post.category)}`}
                                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                                  >
                                    {post.category}
                                  </Link>
                                  <span>·</span>
                                </>
                              )}
                              <span
                                className={
                                  isTooShort
                                    ? 'text-red-600 dark:text-red-400 font-medium tabular-nums'
                                    : 'tabular-nums'
                                }
                              >
                                {wordCount.toLocaleString()} words
                              </span>
                              <span>·</span>
                              <span>{post.images.length} img</span>
                              <span>·</span>
                              <span
                                className={
                                  isTooShort
                                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                                    : post.published !== false
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-amber-600 dark:text-amber-400 font-medium'
                                }
                              >
                                {isTooShort
                                  ? 'Hidden (<100w)'
                                  : post.published !== false
                                  ? 'Published'
                                  : 'Draft'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => loadPostIntoForm(post)}
                            title="Edit story & images"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            disabled={togglingId === post.id}
                            onClick={() => handleTogglePublish(post)}
                            title={
                              post.published !== false
                                ? 'Unpublish (move to Drafts)'
                                : 'Publish to live site'
                            }
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {post.published !== false ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={deletingId === post.id}
                            onClick={() => handleDeletePost(post.id, post.title)}
                            title="Delete story from Firestore"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {deletingId === post.id ? '...' : 'Delete'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                    </div>
                    {filteredAdminStories.length > adminStoriesVisibleCount && (
                      <button
                        type="button"
                        onClick={() =>
                          setAdminStoriesVisibleCount((prev) => prev + 50)
                        }
                        className="w-full py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
                      >
                        Load More Stories (showing {visibleAdminStories.length} of{' '}
                        {filteredAdminStories.length})
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Site-Wide SEO Keywords Manager (Comma-Separated) */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] space-y-4">
              {(() => {
                const parsedPreviewKeywords =
                  parseSeoKeywordsInput(seoKeywordsInput);
                const hasUnsavedChanges =
                  parsedPreviewKeywords.join(', ') !== seoKeywords.join(', ');
                return (
                  <form onSubmit={handleSaveSeoKeywords} className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                          <Globe className="w-4 h-4 text-blue-500" />
                          <span>Site-Wide SEO Keywords</span>
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Enter keywords separated by commas. Applied live to every page&apos;s <code className="font-mono">&lt;meta name=&quot;keywords&quot;&gt;</code>, <code className="font-mono">WebSite</code> &amp; <code className="font-mono">BlogPosting</code> JSON-LD, and footer.
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {parsedPreviewKeywords.length}/{MAX_SEO_KEYWORDS_COUNT}
                      </span>
                    </div>

                    <div>
                      <label
                        htmlFor="site-seo-keywords-input"
                        className="sr-only"
                      >
                        SEO Keywords separated by commas
                      </label>
                      <textarea
                        id="site-seo-keywords-input"
                        rows={3}
                        value={seoKeywordsInput}
                        onChange={(e) => {
                          setSeoKeywordsInput(e.target.value);
                          setSeoKeywordsNotice(null);
                        }}
                        placeholder="e.g. Sinhala Wal Katha, සිංහල වල් කතා, Aluth Wal Katha 2026, Wela Katha, Wife Katha"
                        className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 leading-relaxed"
                      />
                    </div>

                    {parsedPreviewKeywords.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2.5 rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52]">
                        {parsedPreviewKeywords.map((kw) => (
                          <span
                            key={kw}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-[11px] text-slate-700 dark:text-slate-200"
                          >
                            <span>{kw}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveSingleSeoKeyword(kw)}
                              aria-label={`Remove keyword ${kw}`}
                              className="text-slate-400 hover:text-red-500 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    {seoKeywordsNotice && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{seoKeywordsNotice}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingSeoKeywords}
                        onClick={handleResetDefaultSeoKeywords}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Load Defaults
                      </button>

                      <button
                        type="submit"
                        disabled={savingSeoKeywords}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {savingSeoKeywords
                            ? 'Saving Keywords...'
                            : hasUnsavedChanges
                            ? 'Save & Apply Keywords'
                            : 'Save SEO Keywords'}
                        </span>
                      </button>
                    </div>
                  </form>
                );
              })()}
            </div>

            {/* Search Console, Sitemap & Backlink SEO Utility */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-blue-500" />
                  <span>Google Search Console, Sitemap &amp; SEO</span>
                </h3>
                <div className="flex items-center gap-2 text-xs">
                  <a
                    href={`${SITE_ORIGIN}/sitemap.xml`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    <span>sitemap.xml</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <span>·</span>
                  <a
                    href={`${SITE_ORIGIN}/robots.txt`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    <span>robots.txt</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Submit <code>{SITE_ORIGIN}/sitemap.xml</code> in{' '}
                <a
                  href="https://search.google.com/search-console/sitemaps"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 dark:text-blue-400 underline"
                >
                  Google Search Console → Sitemaps
                </a>
                . All {firestorePostsCount || allPostsForAdmin.length} published stories include{' '}
                <code>Article</code> + <code>BlogPosting</code> JSON-LD schema, H1/H2 hierarchy, internal related links, and Cloudflare R2 WebP CDN caching.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href="https://search.google.com/search-console/sitemaps"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Google Search Console</span>
                </a>
                <button
                  type="button"
                  onClick={handleDownloadSitemap}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download sitemap.xml</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSitemapModal((v) => !v)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
                >
                  {showSitemapModal ? 'Hide XML' : 'Preview XML'}
                </button>
              </div>
              {showSitemapModal && (
                <pre className="mt-3 p-3 rounded-lg bg-[#0a1124] text-slate-200 text-[11px] font-mono overflow-x-auto max-h-48 border border-[#1e2f52]">
                  {generateDynamicSitemapXml()}
                </pre>
              )}
            </div>
          </div>
        </div>
        </>
      )}
    </div>
  );
}
