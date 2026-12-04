export const SITE_NAME = 'walkathawa';
export const SITE_DOMAIN = 'walkathawa.com';
export const SITE_URL = 'https://walkathawa.com';
export const DEFAULT_TITLE = 'walkathawa – Sinhala Fiction & Serialized Stories';
export const DEFAULT_DESCRIPTION =
  'Read contemporary Sinhala fiction, short stories, and serialized collections on walkathawa with clean, distraction-free typography.';

export function buildCanonicalUrl(pathname = '/'): string {
  const normalized = pathname === '/' ? '/' : `/${pathname.replace(/^\/+|\/+$/g, '')}`;
  return normalized === '/' ? `${SITE_URL}/` : `${SITE_URL}${normalized}`;
}

export const ROUTE_TITLES: Record<string, string> = {
  '/': DEFAULT_TITLE,
  '/stories': `Stories – ${SITE_NAME}`,
  '/collections': `Collections – ${SITE_NAME}`,
  '/categories': `Categories – ${SITE_NAME}`,
  '/about': `About – ${SITE_NAME}`,
  '/contact': `Contact – ${SITE_NAME}`,
  '/privacy-policy': `Privacy Policy – ${SITE_NAME}`,
  '/terms-and-conditions': `Terms and Conditions – ${SITE_NAME}`,
};
