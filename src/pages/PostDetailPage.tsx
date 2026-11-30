import React, { useEffect, useState, useMemo } from 'react';
import { Link, Navigate, useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Trash2,
  MessageSquare,
  Send,
  Edit3,
  Share2,
  Copy,
  Check,
  BookOpen,
  Layers,
} from 'lucide-react';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useApp } from '../context/AppContext';
import { StoryCard } from '../components/StoryCard';
import { VastVideoAd } from '../components/VastVideoAd';
import { NotFoundPage } from './NotFoundPage';
import { StoryComment, VALIDATION_LIMITS } from '../types';
import {
  ensureHttpsUrl,
  generateSafeId,
  formatRelativeTime,
} from '../utils/imageUtils';
import {
  useSeo,
  SITE_ORIGIN,
  buildStoryMetaDescription,
  buildBlogPostingJsonLd,
} from '../lib/seo';
import { getTaxonomySlug } from '../lib/slugs';
import { DEFAULT_FALLBACK_COVER_IMAGE } from '../lib/storyJsonParser';

export function PostDetailPage() {
  const { postId } = useParams<{ postId: string }>();
  const navigate = useNavigate();
  const {
    posts,
    categories,
    collections,
    allPostsForAdmin,
    isAdmin,
    loadingPosts,
    deletePost,
  } = useApp();

  const decodedId = postId ? decodeURIComponent(postId).trim() : '';
  const sourceList = isAdmin ? allPostsForAdmin : posts;
  const postIndex = sourceList.findIndex(
    (p) =>
      p.slug === decodedId ||
      p.id === decodedId ||
      (p.legacySlug && p.legacySlug === decodedId)
  );
  const post = postIndex >= 0 ? sourceList[postIndex] : undefined;

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [failedHeroUrl, setFailedHeroUrl] = useState<string | null>(null);
  const [comments, setComments] = useState<StoryComment[]>([]);
  const [authorName, setAuthorName] = useState('');
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentFeedback, setCommentFeedback] = useState<string | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [copiedType, setCopiedType] = useState<'url' | 'forum' | 'html' | null>(
    null
  );

  useEffect(() => {
    setActiveImageIndex(0);
    setFailedHeroUrl(null);
    setCopiedType(null);
  }, [decodedId, post?.coverImage]);

  useEffect(() => {
    if (!post) {
      setComments([]);
      return;
    }

    const commentsPath = `posts/${post.id}/comments`;
    const commentsQuery = query(
      collection(db, 'posts', post.id, 'comments'),
      where('postId', '==', post.id)
    );

    const unsub = onSnapshot(
      commentsQuery,
      (snapshot) => {
        const list: StoryComment[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const rawTs = data.createdAt;
          const createdAt =
            rawTs instanceof Timestamp
              ? rawTs.toDate()
              : rawTs && typeof rawTs === 'object' && 'toDate' in rawTs
              ? (rawTs as { toDate: () => Date }).toDate()
              : new Date();
          return {
            id: docSnap.id,
            postId: String(data.postId || post.id),
            authorName: String(data.authorName || 'Reader'),
            content: String(data.content || ''),
            createdAt,
          };
        });
        list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        setComments(list);
      },
      (error) => {
        console.warn(`Firestore comments listener (${commentsPath}):`, error.message);
      }
    );

    return () => unsub();
  }, [post?.id]);

  // Compute Related Stories using circular ring rotation around the current story
  // so every published story in the archive receives incoming contextual links
  const relatedStories = useMemo(() => {
    if (!post) return [];
    const canonicalPool = posts.filter(
      (p) => !p.canonicalSlug || p.canonicalSlug === p.slug
    );

    const rotateFromPost = (list: typeof posts) => {
      if (list.length === 0) return [];
      const currentKey = post.canonicalSlug || post.slug;
      const idx = list.findIndex(
        (p) => p.id === post.id || p.slug === currentKey
      );
      const start = idx >= 0 ? (idx + 1) % list.length : 0;
      const rotated = [...list.slice(start), ...list.slice(0, start)];
      return rotated.filter(
        (p) => p.id !== post.id && p.slug !== currentKey
      );
    };

    const colMatches = post.collection
      ? canonicalPool.filter(
          (p) =>
            p.collection &&
            p.collection.toLowerCase() === post.collection.toLowerCase()
        )
      : [];
    const catMatches = post.category
      ? canonicalPool.filter(
          (p) =>
            p.category &&
            p.category.toLowerCase() === post.category.toLowerCase()
        )
      : [];

    const colRotated = rotateFromPost(colMatches);
    const catRotated = rotateFromPost(catMatches);
    const globalRotated = rotateFromPost(canonicalPool);

    const picked: typeof posts = [];
    const seen = new Set<string>();
    const addUnique = (items: typeof posts, limit = 6) => {
      let added = 0;
      for (const item of items) {
        if (picked.length >= 6 || added >= limit) break;
        if (!seen.has(item.id)) {
          seen.add(item.id);
          picked.push(item);
          added++;
        }
      }
    };

    // Include up to 2 adjacent episodes from the same collection, then next stories in the same category ring, then global ring
    addUnique(colRotated, 2);
    addUnique(catRotated, 6);
    addUnique(colRotated, 6);
    addUnique(globalRotated, 6);

    return picked.slice(0, 6);
  }, [post, posts]);

  // Compute Previous / Next within the post's collection (or fallback to category/archive if 1-part collection)
  const { prevInSeries, nextInSeries } = useMemo(() => {
    if (!post) return { prevInSeries: undefined, nextInSeries: undefined };
    const canonicalSource = sourceList.filter(
      (p) => !p.canonicalSlug || p.canonicalSlug === p.slug || p.id === post.id
    );
    const colPool = post.collection
      ? canonicalSource.filter(
          (p) => p.collection.toLowerCase() === post.collection.toLowerCase()
        )
      : [];
    const useColPool = colPool.length > 1;
    const pool = useColPool ? colPool : canonicalSource;
    const ordered = useColPool
      ? [...pool].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      : pool;
    const idx = ordered.findIndex((p) => p.id === post.id);
    if (idx < 0) return { prevInSeries: undefined, nextInSeries: undefined };
    return {
      prevInSeries: idx > 0 ? ordered[idx - 1] : undefined,
      nextInSeries: idx < ordered.length - 1 ? ordered[idx + 1] : undefined,
    };
  }, [post, sourceList]);

  // Compute wordCount BEFORE any early returns so hook order is always identical across renders
  const wordCount = useMemo(() => {
    if (!post?.content) return 0;
    const words = post.content.trim().split(/\s+/).filter(Boolean);
    return words.length;
  }, [post?.content]);

  const readingMinutes = Math.max(1, Math.ceil(wordCount / 180));

  const categoryLabel = post?.category || 'වෙනත්';
  const categorySlug = post
    ? post.categorySlug || getTaxonomySlug(categoryLabel)
    : 'wenath';
  const collectionSlug =
    post && post.collection
      ? post.collectionSlug || getTaxonomySlug(post.collection)
      : '';

  const canonicalPath = post
    ? `/posts/${post.canonicalSlug || post.slug}`
    : `/posts/${decodedId}`;
  const seoTitle = post
    ? `${post.title} | Wal Kathawa`
    : 'Page Not Found (404) | Wal Kathawa';
  const seoDescription = post
    ? buildStoryMetaDescription(post)
    : 'සොයන ලද කතාව හමු නොවීය (404 Not Found).';

  const breadcrumbs = useMemo(() => {
    if (!post) {
      return [
        { label: 'Home', href: '/' },
        { label: '404 Not Found' },
      ];
    }
    return [
      { label: 'Home', href: '/' },
      { label: 'Stories', href: '/posts' },
      {
        label: categoryLabel,
        href: `/categories/${categorySlug}`,
      },
      {
        label: post.title,
        href: canonicalPath,
      },
    ];
  }, [post, categoryLabel, categorySlug, canonicalPath]);

  const blogPostingEntity = useMemo(() => {
    if (!post) return [];
    return [
      buildBlogPostingJsonLd({
        title: post.title,
        description: seoDescription,
        canonicalUrl: canonicalPath,
        image: post.coverImage,
        publishedTime: post.createdAt.toISOString(),
        modifiedTime: post.updatedAt.toISOString(),
        authorName: 'Wal Kathawa Editorial',
        category: categoryLabel,
        wordCount,
      }),
    ];
  }, [post, seoDescription, canonicalPath, categoryLabel, wordCount]);

  useSeo({
    title: seoTitle,
    description: seoDescription,
    canonical: canonicalPath,
    image: post?.coverImage,
    imageWidth: 1200,
    imageHeight: 750,
    type: post ? 'article' : 'website',
    publishedTime: post?.createdAt.toISOString(),
    modifiedTime: post?.updatedAt.toISOString(),
    section: categoryLabel,
    noindex: !post && !loadingPosts,
    breadcrumbs,
    jsonLdEntities: blogPostingEntity,
  });

  // Redirect legacy opaque ID URLs (/posts/story-1793... or /posts/1-0yt4x) to canonical romanized slug
  if (post && decodedId && decodedId !== post.slug) {
    return <Navigate to={`/posts/${post.slug}`} replace />;
  }

  if (!post && loadingPosts) {
    return (
      <div className="max-w-4xl mx-auto py-12 text-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Loading story...
        </p>
      </div>
    );
  }

  if (!post) {
    return <NotFoundPage />;
  }

  const allImages =
    post.images && post.images.length > 0 ? post.images : [post.coverImage];
  const currentImage = ensureHttpsUrl(
    allImages[activeImageIndex] || post.coverImage
  );

  const canonicalStoryUrl = `${SITE_ORIGIN}/posts/${post.slug}`;
  const relativeTime = formatRelativeTime(post.createdAt);

  const handleCopyShareSnippet = async (type: 'url' | 'forum' | 'html') => {
    let textToCopy = canonicalStoryUrl;
    if (type === 'forum') {
      textToCopy = `[url=${canonicalStoryUrl}]${post.title} — සිංහල කතා (walkathawa)[/url]`;
    } else if (type === 'html') {
      textToCopy = `<a href="${canonicalStoryUrl}" rel="dofollow">${post.title} — walkathawa සිංහල කතා</a>`;
    }
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2500);
    } catch {
      // ignore clipboard error
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCommentFeedback(null);

    const cleanName = authorName
      .trim()
      .slice(0, VALIDATION_LIMITS.COMMENT_AUTHOR_MAX);
    const cleanContent = commentText
      .trim()
      .slice(0, VALIDATION_LIMITS.COMMENT_CONTENT_MAX);

    if (!cleanName || !cleanContent) {
      setCommentFeedback('Please enter both your name and comment.');
      return;
    }

    setSubmittingComment(true);
    const commentId = generateSafeId('cmt');
    const commentPath = `posts/${post.id}/comments/${commentId}`;
    try {
      await setDoc(doc(db, 'posts', post.id, 'comments', commentId), {
        postId: post.id,
        authorName: cleanName,
        content: cleanContent,
        createdAt: serverTimestamp(),
      });
      setCommentText('');
      setCommentFeedback('Comment published to Firestore.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
        setCommentFeedback(
          'Comments require this story to be synced in Firestore first (sync via Admin Panel).'
        );
      } else {
        setCommentFeedback('Unable to post comment right now.');
      }
      console.error('Comment write error:', commentPath, msg);
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!isAdmin) return;
    const commentPath = `posts/${post.id}/comments/${commentId}`;
    try {
      await deleteDoc(doc(db, 'posts', post.id, 'comments', commentId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, commentPath);
    }
  };

  const handleDeletePost = async () => {
    if (!isAdmin) return;
    setDeletingPost(true);
    try {
      await deletePost(post.id);
      navigate('/');
    } catch (error) {
      setDeletingPost(false);
      console.error(error);
    }
  };

  const formattedDate = post.createdAt.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const paragraphs = post.content
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <article className="max-w-4xl mx-auto">
      {/* Visible Breadcrumb Links & Admin Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
        >
          <Link
            to="/"
            className="hover:text-blue-600 dark:hover:text-white transition-colors"
          >
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <Link
            to="/posts"
            className="hover:text-blue-600 dark:hover:text-white transition-colors"
          >
            Stories
          </Link>
          <span aria-hidden="true">/</span>
          <Link
            to={`/categories/${categorySlug}`}
            className="hover:text-blue-600 dark:hover:text-white transition-colors"
          >
            {categoryLabel}
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-slate-900 dark:text-slate-200 font-medium truncate max-w-[220px] sm:max-w-xs">
            {post.title}
          </span>
        </nav>

        {isAdmin && (
          <div className="flex items-center gap-2">
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#1e2f52] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors"
            >
              <span>+ Add New Post</span>
            </Link>
            <Link
              to={`/admin?edit=${encodeURIComponent(post.id)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#1e2f52] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Post</span>
            </Link>
            <button
              type="button"
              disabled={deletingPost}
              onClick={handleDeletePost}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deletingPost ? 'Deleting...' : 'Delete Post'}</span>
            </button>
          </div>
        )}
      </div>

      {/* 1. Image on Top (with LCP priority & multi-image switcher if story has multiple images) */}
      <div className="mb-8">
        <div className="w-full aspect-[16/10] bg-[#0a1124] rounded-2xl overflow-hidden border border-slate-200 dark:border-[#1e2f52]">
          <img
            src={
              failedHeroUrl === currentImage
                ? DEFAULT_FALLBACK_COVER_IMAGE
                : currentImage
            }
            alt={post.title}
            width={1200}
            height={750}
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              if (failedHeroUrl !== currentImage) {
                setFailedHeroUrl(currentImage);
              }
            }}
            className="w-full h-full object-cover"
          />
        </div>

        {allImages.length > 1 && (
          <div className="flex items-center gap-3 mt-3 overflow-x-auto pb-1">
            {allImages.map((imgUrl, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setFailedHeroUrl(null);
                  setActiveImageIndex(idx);
                }}
                className={`relative w-20 h-14 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                  idx === activeImageIndex
                    ? 'border-blue-500 opacity-100'
                    : 'border-transparent opacity-60 hover:opacity-90'
                }`}
              >
                <img
                  src={ensureHttpsUrl(imgUrl)}
                  alt={`${post.title} - පිටුව ${idx + 1}`}
                  width={160}
                  height={112}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (!target.dataset.fallbackApplied) {
                      target.dataset.fallbackApplied = '1';
                      target.src = DEFAULT_FALLBACK_COVER_IMAGE;
                    }
                  }}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. Story Header (Sole H1) & Metadata */}
      <header className="mb-8 pb-6 border-b border-slate-200 dark:border-[#1e2f52]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-3">
          <Link
            to={`/categories/${categorySlug}`}
            className="inline-flex items-center px-2.5 py-0.5 rounded-md font-semibold bg-blue-50 dark:bg-[#162544] text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-500/30 hover:underline underline-offset-4"
          >
            {categoryLabel}
          </Link>
          <span aria-hidden="true">·</span>
          {post.collection && collectionSlug && (
            <>
              <Link
                to={`/collections/${collectionSlug}`}
                className="hover:text-blue-600 dark:hover:text-white underline-offset-4 hover:underline"
              >
                {post.collection}
              </Link>
              <span aria-hidden="true">·</span>
            </>
          )}
          <time
            dateTime={post.createdAt.toISOString()}
            className="tabular-nums"
            title={formattedDate}
          >
            {relativeTime}
          </time>
          {wordCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5" />
                <span>{readingMinutes} min read</span>
              </span>
            </>
          )}
        </div>

        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white text-balance mb-4">
          {post.title}
        </h1>

        {post.excerpt && (
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
            {post.excerpt}
          </p>
        )}

        {/* Series Hub Internal Link Hook */}
        <div className="pt-2 flex flex-wrap items-center gap-3">
          <Link
            to={
              collectionSlug
                ? `/collections/${collectionSlug}`
                : `/categories/${categorySlug}`
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-50/80 dark:bg-[#162544]/80 border border-blue-200/70 dark:border-blue-500/30 text-xs sm:text-sm font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-[#1e325c] transition-colors"
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>
              {post.collection || categoryLabel} (සියලුම කොටස් කියවන්න)
            </span>
          </Link>
        </div>
      </header>

      {/* Story Narrative Body with H2 Support */}
      <section aria-labelledby="story-body-heading" className="mb-12">
        <h2
          id="story-body-heading"
          className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 mb-4"
        >
          {post.title} — සම්පූර්ණ කතාව
        </h2>

        <div className="font-editorial text-base sm:text-lg leading-relaxed text-slate-800 dark:text-slate-200 space-y-6 max-w-[70ch]">
          {paragraphs.map((para, index) => {
            if (para.startsWith('## ')) {
              return (
                <h2
                  key={index}
                  className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white pt-4"
                >
                  {para.replace(/^##\s+/, '')}
                </h2>
              );
            }
            if (para.startsWith('### ')) {
              return (
                <h3
                  key={index}
                  className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100 pt-2"
                >
                  {para.replace(/^###\s+/, '')}
                </h3>
              );
            }
            return (
              <p key={index} className="whitespace-pre-line">
                {para}
              </p>
            );
          })}
        </div>

        {allImages.length > 1 && (
          <div className="mt-8 space-y-6">
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              කතාවේ සියලුම පිටු ({allImages.length} Pages)
            </h2>
            <div className="space-y-6">
              {allImages.map((imgUrl, idx) => (
                <figure
                  key={idx}
                  className="rounded-xl overflow-hidden border border-slate-200 dark:border-[#1e2f52] bg-[#0a1124]"
                >
                  <img
                    src={ensureHttpsUrl(imgUrl)}
                    alt={`${post.title} — පිටුව ${idx + 1}`}
                    width={1200}
                    height={900}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (!target.dataset.fallbackApplied) {
                        target.dataset.fallbackApplied = '1';
                        target.src = DEFAULT_FALLBACK_COVER_IMAGE;
                      }
                    }}
                    className="w-full h-auto object-contain"
                  />
                  <figcaption className="px-4 py-2 text-xs text-slate-400 border-t border-[#1e2f52]">
                    {post.title} — පිටුව {idx + 1} / {allImages.length}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* VAST In-Article Video Ad (ExoClick zone 6114984) */}
      <VastVideoAd variant="in-article" />

      {/* Previous / Next Internal Story Navigation (within collection or archive) */}
      {(prevInSeries || nextInSeries) && (
        <nav
          aria-label="Collection and Adjacent Stories"
          className="mb-10 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-slate-200 dark:border-[#1e2f52]"
        >
          {prevInSeries ? (
            <Link
              to={`/posts/${prevInSeries.slug}`}
              className="p-4 rounded-xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] hover:border-blue-400 transition-colors flex flex-col gap-1"
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>පෙර කොටස (Previous Story)</span>
              </span>
              <span className="text-sm font-semibold text-slate-950 dark:text-white line-clamp-1">
                {prevInSeries.title}
              </span>
            </Link>
          ) : (
            <div />
          )}

          {nextInSeries && (
            <Link
              to={`/posts/${nextInSeries.slug}`}
              className="p-4 rounded-xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] hover:border-blue-400 transition-colors flex flex-col items-end text-right gap-1"
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                <span>මීළඟ කොටස (Next Story)</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
              <span className="text-sm font-semibold text-slate-950 dark:text-white line-clamp-1">
                {nextInSeries.title}
              </span>
            </Link>
          )}
        </nav>
      )}

      {/* Social, Forum & Guest Post Backlink Share Bar */}
      <section
        aria-labelledby="share-story-heading"
        className="mb-12 p-5 rounded-xl bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2
            id="share-story-heading"
            className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2"
          >
            <Share2 className="w-4 h-4 text-blue-500" />
            <span>මෙම කතාව බෙදාගන්න (Share &amp; Forum Backlinks)</span>
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Share on Telegram, WhatsApp, Facebook, X, Reddit, or copy forum/blog embed code
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href={`https://t.me/share/url?url=${encodeURIComponent(
              canonicalStoryUrl
            )}&text=${encodeURIComponent(post.title)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-[#162544] dark:bg-blue-600 text-white font-medium hover:opacity-90 transition-opacity"
          >
            Telegram
          </a>
          <a
            href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
              `${post.title} — ${canonicalStoryUrl}`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors"
          >
            WhatsApp
          </a>
          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
              canonicalStoryUrl
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors"
          >
            Facebook
          </a>
          <a
            href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(
              canonicalStoryUrl
            )}&text=${encodeURIComponent(post.title)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors"
          >
            X / Twitter
          </a>
          <a
            href={`https://www.reddit.com/submit?url=${encodeURIComponent(
              canonicalStoryUrl
            )}&title=${encodeURIComponent(post.title)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors"
          >
            Reddit
          </a>

          <button
            type="button"
            onClick={() => handleCopyShareSnippet('url')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
          >
            {copiedType === 'url' ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedType === 'url' ? 'Copied URL!' : 'Copy Link'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopyShareSnippet('forum')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
          >
            {copiedType === 'forum' ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedType === 'forum' ? 'Copied BBCode!' : 'Forum BBCode'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopyShareSnippet('html')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
          >
            {copiedType === 'html' ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedType === 'html' ? 'Copied HTML!' : 'Blog HTML Backlink'}</span>
          </button>
        </div>
      </section>

      {/* Related Stories Internal Linking Section (H2) — 6 items */}
      {relatedStories.length > 0 && (
        <section
          aria-labelledby="related-stories-heading"
          className="mb-12 pt-8 border-t border-slate-200 dark:border-[#1e2f52]"
        >
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h2
                id="related-stories-heading"
                className="text-xl font-bold tracking-tight text-slate-950 dark:text-white"
              >
                තවත් සිංහල කතා — Related Stories
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {post.category
                  ? `${post.category} සහ සම්බන්ධිත ජනප්‍රිය සිංහල කතා එකතුව`
                  : 'ඔබ කියවීමට කැමති විය හැකි තවත් ජනප්‍රිය සිංහල කතා'}
              </p>
            </div>
            <Link
              to={`/categories/${categorySlug}`}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
            >
              {categoryLabel} සියල්ල →
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {relatedStories.map((related) => (
              <StoryCard key={related.id} post={related} />
            ))}
          </div>

          {/* Internal Category & Collection Topic Links */}
          {(categories.length > 0 || collections.length > 0) && (
            <div className="mt-6 pt-4 border-t border-slate-200/60 dark:border-[#1e2f52]/60 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                තවත් මාතෘකා:
              </span>
              {categories.map((cat) => (
                <Link
                  key={cat}
                  to={`/categories/${getTaxonomySlug(cat)}`}
                  className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-300 hover:border-blue-400"
                >
                  {cat}
                </Link>
              ))}
              {collections.map((col) => (
                <Link
                  key={col}
                  to={`/collections/${getTaxonomySlug(col)}`}
                  className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-300 hover:border-blue-400"
                >
                  {col}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 3. Comment Section Underneath Story (H2) */}
      <section
        aria-labelledby="comments-heading"
        className="pt-10 border-t border-slate-200 dark:border-[#1e2f52]"
      >
        <div className="flex items-center justify-between mb-6">
          <h2
            id="comments-heading"
            className="text-xl font-bold tracking-tight text-slate-950 dark:text-white flex items-center gap-2"
          >
            <MessageSquare className="w-5 h-5" />
            <span>Comments ({comments.length})</span>
          </h2>
        </div>

        {/* Add Comment Form */}
        <form
          onSubmit={handleCommentSubmit}
          className="p-6 rounded-xl bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] mb-8 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="comment-author"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Your Name
              </label>
              <input
                id="comment-author"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.COMMENT_AUTHOR_MAX}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Enter your name"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="comment-content"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Comment
            </label>
            <textarea
              id="comment-content"
              required
              rows={3}
              maxLength={VALIDATION_LIMITS.COMMENT_CONTENT_MAX}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Share your thoughts on this story..."
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {commentFeedback || 'Comments are saved directly to Firestore.'}
            </span>
            <button
              type="submit"
              disabled={submittingComment}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submittingComment ? 'Posting...' : 'Post Comment'}</span>
            </button>
          </div>
        </form>

        {/* Comments List */}
        {comments.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-6">
            No comments yet. Be the first to share a response below this story.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#1e2f52]">
            {comments.map((comment) => (
              <div
                key={comment.id}
                className="py-5 flex items-start justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                      {comment.authorName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <time
                      dateTime={comment.createdAt.toISOString()}
                      className="tabular-nums"
                    >
                      {comment.createdAt.toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </time>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {comment.content}
                  </p>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDeleteComment(comment.id)}
                    aria-label="Delete comment"
                    className="text-xs text-slate-400 hover:text-red-500 transition-colors p-1 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </article>
  );
}
