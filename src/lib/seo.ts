import { useEffect, useState } from 'react';
import { BreadcrumbItem } from '../types';

export const SITE_ORIGIN = 'https://walkathawa.com';
export const SITE_NAME = 'Wal Kathawa';
export const DEFAULT_HOMEPAGE_TITLE =
  'Sinhala Wal Katha – Aluth Wela Katha Daily | Wal Kathawa';
export const DEFAULT_HOMEPAGE_DESCRIPTION =
  'දිනපතා අලුත් වන සිංහල වල් කතා, වැල කතා සහ කතා මාලා කියවන්න. Read the latest Sinhala Wal Katha & Wela Katha daily on Wal Kathawa.';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/assets/aistudio/Untitled_Design_62137426.png`;

export const MAX_SEO_KEYWORDS_COUNT = 150;
export const MAX_SEO_KEYWORD_LENGTH = 80;

export function parseSeoKeywordsInput(input: string | string[]): string[] {
  const rawTokens = Array.isArray(input)
    ? input.flatMap((entry) => String(entry || '').split(/[,，\n\r]+/))
    : String(input || '').split(/[,，\n\r]+/);

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const token of rawTokens) {
    const normalized = token
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_SEO_KEYWORD_LENGTH);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(normalized);
    if (cleaned.length >= MAX_SEO_KEYWORDS_COUNT) break;
  }

  return cleaned;
}

let globalSiteSeoKeywords: string[] = [];
const seoKeywordListeners = new Set<() => void>();

export function getGlobalSeoKeywords(): string[] {
  return globalSiteSeoKeywords;
}

export function setGlobalSeoKeywords(keywords: string[] | string): void {
  const next = parseSeoKeywordsInput(keywords);
  const unchanged =
    next.length === globalSiteSeoKeywords.length &&
    next.every((k, idx) => k === globalSiteSeoKeywords[idx]);
  if (unchanged) return;
  globalSiteSeoKeywords = next;
  seoKeywordListeners.forEach((listener) => listener());
}

export function subscribeGlobalSeoKeywords(listener: () => void): () => void {
  seoKeywordListeners.add(listener);
  return () => {
    seoKeywordListeners.delete(listener);
  };
}

export interface BreadcrumbEntry extends BreadcrumbItem {
  name?: string;
  path?: string;
}

export interface UseSeoOptions {
  title: string;
  description: string;
  canonical?: string;
  image?: string;
  imageWidth?: number;
  imageHeight?: number;
  type?: 'website' | 'article';
  publishedTime?: string;
  modifiedTime?: string;
  section?: string;
  keywords?: string[];
  noindex?: boolean;
  breadcrumbs?: BreadcrumbEntry[];
  jsonLdEntities?: Record<string, unknown>[];
}

/**
 * Splits a string into Unicode grapheme clusters using Intl.Segmenter so Sinhala
 * combining vowel signs (ා, ැ, ි, ු, ෙ, ්, ZWJ) are never split mid-character.
 */
export function splitGraphemes(text: string): string[] {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('si', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(clean), (s) => s.segment);
  }
  return Array.from(clean);
}

/**
 * Sinhala-safe truncation strictly capped at <= maxChars UTF-16 code units
 * (default 155, always under the 160-character SEO snippet limit) while
 * slicing exclusively on Unicode grapheme cluster boundaries so Sinhala
 * vowel signs and ZWJ sequences are never corrupted.
 */
export function truncateSinhalaDescription(
  rawText?: string,
  fallbackOrMax: string | number = DEFAULT_HOMEPAGE_DESCRIPTION,
  maxChars = 155
): string {
  const limit =
    typeof fallbackOrMax === 'number' ? fallbackOrMax : maxChars;
  const fallback =
    typeof fallbackOrMax === 'string'
      ? fallbackOrMax
      : DEFAULT_HOMEPAGE_DESCRIPTION;

  const source = String(rawText || '')
    .replace(/#+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const effectiveText = source.length >= 20 ? source : fallback;

  if (effectiveText.length <= limit) {
    return effectiveText;
  }

  const graphemes = splitGraphemes(effectiveText);
  const budget = Math.max(10, limit - 1); // reserve 1 char for ellipsis
  let acc = '';

  for (const g of graphemes) {
    if (acc.length + g.length > budget) {
      break;
    }
    acc += g;
  }

  const trimmed = acc.trim();
  const lastSpace = trimmed.lastIndexOf(' ');
  const boundarySafe =
    lastSpace >= Math.floor(budget * 0.65)
      ? trimmed.slice(0, lastSpace).trim()
      : trimmed;

  return `${boundarySafe.replace(/[.,;:!?—–-]+$/, '')}…`;
}

/**
 * Builds a concise, unique meta description from existing story metadata
 * (excerpt, content, category, title) strictly <= 155 characters.
 */
export function buildStoryMetaDescription(post: {
  title?: string;
  excerpt?: string;
  content?: string;
  category?: string;
}): string {
  const cleanExcerpt = String(post.excerpt || '')
    .replace(/#+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanContent = String(post.content || '')
    .replace(/#+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const candidate =
    cleanExcerpt.length >= 30
      ? cleanExcerpt
      : cleanContent.length >= 30
      ? cleanContent
      : `${post.title || 'Sinhala Story'} — ${post.category || 'Sinhala Wal Katha'} story on Wal Kathawa.`;

  return truncateSinhalaDescription(candidate, DEFAULT_HOMEPAGE_DESCRIPTION, 155);
}

/**
 * Normalizes a pathname or URL into a self-referencing canonical URL on walkathawa.com.
 * Strips query string and hash, and enforces no trailing slash except "/".
 */
export function normalizeCanonicalUrl(
  pathOrUrl?: string,
  origin: string = SITE_ORIGIN
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');

  let pathname = '/';
  let pageQuery = '';

  if (pathOrUrl) {
    let rawSearch = '';
    if (/^https?:\/\//i.test(pathOrUrl)) {
      try {
        const parsed = new URL(pathOrUrl);
        pathname = parsed.pathname;
        rawSearch = parsed.search;
      } catch {
        pathname = pathOrUrl.split('?')[0].split('#')[0];
      }
    } else {
      const noHash = pathOrUrl.split('#')[0];
      const qIdx = noHash.indexOf('?');
      if (qIdx >= 0) {
        pathname = noHash.slice(0, qIdx);
        rawSearch = noHash.slice(qIdx);
      } else {
        pathname = noHash;
      }
    }
    if (rawSearch) {
      try {
        const sp = new URLSearchParams(rawSearch);
        const pVal = Number.parseInt(sp.get('page') || '', 10);
        // Only preserve ?page=N when explicitly provided as a non-HTTP relative canonical path
        if (!/^https?:\/\//i.test(pathOrUrl) && Number.isFinite(pVal) && pVal > 1) {
          pageQuery = `?page=${pVal}`;
        }
      } catch {
        // ignore query parse error
      }
    }
  } else if (typeof window !== 'undefined') {
    pathname = window.location.pathname;
  }

  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }
  if (pathname.length > 1) {
    pathname = pathname.replace(/\/+$/, '');
  }

  return `${cleanOrigin}${pathname}${pageQuery}`;
}

/**
 * Builds the site-wide Organization and WebSite JSON-LD entities.
 * SearchAction points to /search?q={search_term_string} to avoid conflicting with Disallow: /?s= in robots.txt.
 */
export function buildSiteWideJsonLd(
  siteKeywords: string[] = []
): Record<string, unknown>[] {
  const cleanKeywords = parseSeoKeywordsInput(siteKeywords);
  const organizationSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${SITE_ORIGIN}/#organization`,
    name: SITE_NAME,
    url: `${SITE_ORIGIN}/`,
    logo: {
      '@type': 'ImageObject',
      url: DEFAULT_OG_IMAGE,
      width: 512,
      height: 512,
    },
    sameAs: [`${SITE_ORIGIN}/`],
  };

  const webSiteSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE_ORIGIN}/#website`,
    name: SITE_NAME,
    alternateName: [
      'Sinhala Wal Katha',
      'Wela Katha',
      'සිංහල වල් කතා',
      'walkathawa.com',
      'www.walkathawa.com',
    ],
    url: `${SITE_ORIGIN}/`,
    inLanguage: ['si-LK', 'en'],
    ...(cleanKeywords.length > 0 ? { keywords: cleanKeywords.join(', ') } : {}),
    publisher: {
      '@id': `${SITE_ORIGIN}/#organization`,
    },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${SITE_ORIGIN}/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };

  return [organizationSchema, webSiteSchema];
}

export function buildBreadcrumbJsonLd(
  breadcrumbs?: BreadcrumbEntry[],
  fallbackCanonicalUrl?: string
): Record<string, unknown> | null {
  if (!breadcrumbs || breadcrumbs.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbs.map((crumb, index) => {
      const itemLabel = crumb.label || crumb.name || 'Page';
      const itemPath = crumb.href || crumb.path || fallbackCanonicalUrl || '/';
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: itemLabel,
        item: normalizeCanonicalUrl(itemPath, SITE_ORIGIN),
      };
    }),
  };
}

export function buildBlogPostingJsonLd(params: {
  title: string;
  description: string;
  canonicalUrl?: string;
  slug?: string;
  image?: string;
  publishedTime?: string;
  modifiedTime?: string;
  authorName?: string;
  category?: string;
  wordCount?: number;
  keywords?: string[];
}): Record<string, unknown> {
  const pathOrUrl =
    params.canonicalUrl || (params.slug ? `/posts/${params.slug}` : '/');
  const postUrl = normalizeCanonicalUrl(pathOrUrl, SITE_ORIGIN);
  const resolvedImage = params.image
    ? params.image.startsWith('http')
      ? params.image.replace(/^http:\/\//i, 'https://')
      : `${SITE_ORIGIN}${params.image.startsWith('/') ? params.image : `/${params.image}`}`
    : DEFAULT_OG_IMAGE;
  const pubTime = params.publishedTime || new Date().toISOString();
  const modTime = params.modifiedTime || pubTime;
  const cleanKeywords = parseSeoKeywordsInput(params.keywords || []);

  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': `${postUrl}#article`,
    headline: params.title,
    description: truncateSinhalaDescription(params.description, 155),
    image: {
      '@type': 'ImageObject',
      url: resolvedImage,
      width: 1200,
      height: 750,
    },
    datePublished: pubTime,
    dateModified: modTime,
    author: {
      '@type': 'Person',
      name: params.authorName || 'Wal Kathawa Editorial',
      url: `${SITE_ORIGIN}/about`,
    },
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE_ORIGIN}/#organization`,
      name: SITE_NAME,
      url: `${SITE_ORIGIN}/`,
      logo: {
        '@type': 'ImageObject',
        url: DEFAULT_OG_IMAGE,
        width: 512,
        height: 512,
      },
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': postUrl,
    },
    inLanguage: 'si-LK',
    articleSection: params.category || 'Sinhala Wal Katha',
    ...(cleanKeywords.length > 0 ? { keywords: cleanKeywords.join(', ') } : {}),
    ...(params.wordCount && params.wordCount > 0
      ? { wordCount: params.wordCount }
      : {}),
  };
}

export function buildCollectionPageJsonLd(params: {
  name: string;
  description: string;
  canonicalUrl?: string;
  path?: string;
  posts: Array<{
    title: string;
    slug: string;
    excerpt?: string;
    publishedTime?: string;
    createdAt?: Date | string;
  }>;
}): Record<string, unknown> {
  const pageUrl = normalizeCanonicalUrl(
    params.canonicalUrl || params.path || '/',
    SITE_ORIGIN
  );
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${pageUrl}#collectionpage`,
    name: params.name,
    description: truncateSinhalaDescription(params.description, 155),
    url: pageUrl,
    inLanguage: 'si-LK',
    isPartOf: {
      '@id': `${SITE_ORIGIN}/#website`,
    },
    hasPart: params.posts.slice(0, 30).map((p) => {
      const datePublished =
        p.publishedTime ||
        (p.createdAt instanceof Date
          ? p.createdAt.toISOString()
          : typeof p.createdAt === 'string'
          ? p.createdAt
          : undefined);
      return {
        '@type': 'BlogPosting',
        headline: p.title,
        url: normalizeCanonicalUrl(`/posts/${p.slug}`, SITE_ORIGIN),
        ...(datePublished ? { datePublished } : {}),
      };
    }),
  };
}

/**
 * Primary per-page SEO hook (`useSeo`).
 * Writes directly to document.head using native <meta>, <link>, and one <script type="application/ld+json"> per entity.
 * Always emits canonical URLs on https://walkathawa.com with zero duplicate canonical tags.
 */
export function useSeo({
  title,
  description,
  canonical,
  image,
  imageWidth,
  imageHeight,
  type = 'website',
  publishedTime,
  modifiedTime,
  section,
  keywords = [],
  noindex = false,
  breadcrumbs = [],
  jsonLdEntities = [],
}: UseSeoOptions): void {
  const [globalKeywordsVersion, setGlobalKeywordsVersion] = useState(0);

  useEffect(() => {
    return subscribeGlobalSeoKeywords(() => {
      setGlobalKeywordsVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const cleanTitle = String(title || DEFAULT_HOMEPAGE_TITLE)
      .replace(/\s+/g, ' ')
      .trim();
    const cleanDescription = truncateSinhalaDescription(
      description,
      DEFAULT_HOMEPAGE_DESCRIPTION,
      155
    );

    const canonicalPathOrUrl =
      canonical ||
      (typeof window !== 'undefined' ? window.location.pathname : '/');
    const resolvedCanonical = normalizeCanonicalUrl(
      canonicalPathOrUrl,
      SITE_ORIGIN
    );

    const resolvedImage = image
      ? image.startsWith('http')
        ? image.replace(/^http:\/\//i, 'https://')
        : `${SITE_ORIGIN}${image.startsWith('/') ? image : `/${image}`}`
      : DEFAULT_OG_IMAGE;

    const resolvedWidth = String(imageWidth || 1200);
    const resolvedHeight = String(imageHeight || 750);

    const effectiveKeywords = parseSeoKeywordsInput([
      ...getGlobalSeoKeywords(),
      ...(keywords || []),
      ...(section ? [section] : []),
    ]);

    document.title = cleanTitle;

    const upsertMeta = (
      attr: 'name' | 'property',
      key: string,
      content: string
    ) => {
      const matches = document.head.querySelectorAll<HTMLMetaElement>(
        `meta[${attr}="${key}"]`
      );
      let el = matches[0];
      for (let i = 1; i < matches.length; i++) {
        matches[i].remove();
      }
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    const removeMeta = (attr: 'name' | 'property', key: string) => {
      document.head
        .querySelectorAll(`meta[${attr}="${key}"]`)
        .forEach((el) => el.remove());
    };

    const upsertLink = (rel: string, href: string, hreflang?: string) => {
      const selector = hreflang
        ? `link[rel="${rel}"][hreflang="${hreflang}"]`
        : `link[rel="${rel}"]:not([hreflang])`;
      const matches = document.head.querySelectorAll<HTMLLinkElement>(selector);
      let el = matches[0];
      for (let i = 1; i < matches.length; i++) {
        matches[i].remove();
      }
      if (!el) {
        el = document.createElement('link');
        el.setAttribute('rel', rel);
        if (hreflang) {
          el.setAttribute('hreflang', hreflang);
        }
        document.head.appendChild(el);
      }
      el.setAttribute('href', href);
    };

    // Remove stale hreflang="en" on Sinhala-primary pages if present
    document.head
      .querySelectorAll('link[rel="alternate"][hreflang="en"]')
      .forEach((el) => el.remove());

    upsertMeta('name', 'description', cleanDescription);
    if (effectiveKeywords.length > 0) {
      upsertMeta('name', 'keywords', effectiveKeywords.join(', '));
    } else {
      removeMeta('name', 'keywords');
    }
    upsertMeta(
      'name',
      'robots',
      noindex
        ? 'noindex, follow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    );

    // Exactly one Canonical & clean Hreflang alternates (si-LK, x-default)
    upsertLink('canonical', resolvedCanonical);
    upsertLink('alternate', resolvedCanonical, 'si-LK');
    upsertLink('alternate', resolvedCanonical, 'x-default');

    // OpenGraph
    upsertMeta('property', 'og:type', type);
    upsertMeta('property', 'og:site_name', SITE_NAME);
    upsertMeta('property', 'og:locale', 'si_LK');
    upsertMeta('property', 'og:title', cleanTitle);
    upsertMeta('property', 'og:description', cleanDescription);
    upsertMeta('property', 'og:url', resolvedCanonical);
    upsertMeta('property', 'og:image', resolvedImage);
    upsertMeta('property', 'og:image:width', resolvedWidth);
    upsertMeta('property', 'og:image:height', resolvedHeight);

    // Clean old article:tag entries before syncing
    removeMeta('property', 'article:tag');

    if (type === 'article') {
      if (publishedTime) {
        upsertMeta('property', 'article:published_time', publishedTime);
      }
      if (modifiedTime || publishedTime) {
        upsertMeta(
          'property',
          'article:modified_time',
          modifiedTime || publishedTime || ''
        );
      }
      if (section) {
        upsertMeta('property', 'article:section', section);
      }
      effectiveKeywords.slice(0, 10).forEach((kw) => {
        const tagMeta = document.createElement('meta');
        tagMeta.setAttribute('property', 'article:tag');
        tagMeta.setAttribute('content', kw);
        document.head.appendChild(tagMeta);
      });
    } else {
      removeMeta('property', 'article:published_time');
      removeMeta('property', 'article:modified_time');
      removeMeta('property', 'article:section');
    }

    // Twitter Cards
    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:site', '@walkathawa');
    upsertMeta('name', 'twitter:creator', '@walkathawa');
    upsertMeta('name', 'twitter:title', cleanTitle);
    upsertMeta('name', 'twitter:description', cleanDescription);
    upsertMeta('name', 'twitter:image', resolvedImage);

    // Structured Data: One <script type="application/ld+json"> per entity type, no duplicates
    document.head
      .querySelectorAll('script[type="application/ld+json"]')
      .forEach((node) => node.remove());

    const allEntities: Record<string, unknown>[] = [
      ...buildSiteWideJsonLd(effectiveKeywords),
    ];

    // Every non-home page gets BreadcrumbList
    const isHomePage = resolvedCanonical === `${SITE_ORIGIN}/`;
    if (!isHomePage) {
      const breadcrumbEntity = buildBreadcrumbJsonLd(
        breadcrumbs,
        resolvedCanonical
      );
      if (breadcrumbEntity) {
        allEntities.push(breadcrumbEntity);
      }
    }

    for (const entity of jsonLdEntities) {
      if (entity && typeof entity === 'object') {
        const enrichedEntity =
          effectiveKeywords.length > 0 &&
          (entity['@type'] === 'BlogPosting' || entity['@type'] === 'Article') &&
          !entity.keywords
            ? { ...entity, keywords: effectiveKeywords.join(', ') }
            : entity;
        allEntities.push(enrichedEntity);
      }
    }

    allEntities.forEach((entity, idx) => {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-seo-jsonld', 'true');
      script.setAttribute(
        'data-entity-type',
        String(entity['@type'] || `entity-${idx}`)
      );
      script.textContent = JSON.stringify(entity);
      document.head.appendChild(script);
    });
  }, [
    title,
    description,
    canonical,
    image,
    imageWidth,
    imageHeight,
    type,
    publishedTime,
    modifiedTime,
    section,
    noindex,
    globalKeywordsVersion,
    JSON.stringify(keywords),
    JSON.stringify(breadcrumbs),
    JSON.stringify(jsonLdEntities),
  ]);
}
