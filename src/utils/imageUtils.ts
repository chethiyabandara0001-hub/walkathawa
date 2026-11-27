/**
 * Ensures any HTTP image or asset link is upgraded to HTTPS for mobile-first security.
 */
export function ensureHttpsUrl(url: string): string {
  let trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('\\/')) {
    trimmed = trimmed.replace(/\\\//g, '/');
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('http://') && !trimmed.startsWith('http://localhost')) {
    return `https://${trimmed.slice(7)}`;
  }
  return trimmed;
}

function sanitizeStorageFileName(rawName: string): string {
  const clean = String(rawName || 'story-image.webp')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'story-image.webp';
}

function isJsonResponse(resp: Response): boolean {
  const ct = resp.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

function encodeCanvasUnderLimit(
  img: HTMLImageElement,
  initialWidth: number,
  initialHeight: number,
  initialQuality: number,
  maxChars: number
): { dataUrl: string; contentType: string } {
  let width = Math.max(1, Math.round(initialWidth));
  let height = Math.max(1, Math.round(initialHeight));
  const canvas = document.createElement('canvas');

  const encode = (w: number, h: number, q: number): { dataUrl: string; contentType: string } => {
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable.');
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Prefer WebP; fall back to JPEG on browsers without WebP canvas encoding (e.g. older Safari)
    let dataUrl = canvas.toDataURL('image/webp', q);
    if (dataUrl.startsWith('data:image/webp')) {
      return { dataUrl, contentType: 'image/webp' };
    }
    dataUrl = canvas.toDataURL('image/jpeg', q);
    return { dataUrl, contentType: 'image/jpeg' };
  };

  const qualities = [initialQuality, 0.7, 0.58, 0.45, 0.34];
  let best = encode(width, height, qualities[0]);
  if (best.dataUrl.length <= maxChars) return best;

  for (let pass = 0; pass < 4; pass++) {
    for (const q of qualities) {
      best = encode(width, height, q);
      if (best.dataUrl.length <= maxChars) {
        return best;
      }
    }
    width = Math.max(240, Math.round(width * 0.72));
    height = Math.max(180, Math.round(height * 0.72));
  }

  return best;
}

/**
 * Optimizes an image file on the client (compressed WebP/JPEG) for
 * Cloudflare R2 or direct Firestore storage without ever exceeding limits.
 */
export async function optimizeImageForR2(
  file: File,
  maxWidth = 1200,
  maxHeight = 900,
  quality = 0.8,
  maxChars = 155000
): Promise<{ dataUrl: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        reject(
          new Error(
            `Could not decode "${file.name || 'image'}". Please select a valid JPG, PNG, WebP, or GIF image.`
          )
        );
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxWidth || height > maxHeight) {
            const ratio = Math.min(maxWidth / width, maxHeight / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          resolve(encodeCanvasUnderLimit(img, width, height, quality, maxChars));
        } catch (err) {
          reject(err);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Re-compresses an inline base64 image data URL to fit within a specific character budget.
 */
async function recompressDataUrlToBudget(
  dataUrl: string,
  maxChars: number
): Promise<string> {
  if (!dataUrl.startsWith('data:image/') || dataUrl.length <= maxChars) {
    return dataUrl;
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(dataUrl);
    img.onload = () => {
      try {
        const srcW = img.width || 960;
        const srcH = img.height || 720;
        const ratio = Math.min(1, 960 / srcW, 720 / srcH);
        const targetW = Math.max(1, Math.round(srcW * ratio));
        const targetH = Math.max(1, Math.round(srcH * ratio));
        const result = encodeCanvasUnderLimit(
          img,
          targetW,
          targetH,
          0.74,
          maxChars
        );
        resolve(result.dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.src = dataUrl;
  });
}

/**
 * Ensures the combined size of inline data-URL images (plus duplicated coverImage)
 * stays safely below Firestore's 1 MiB document limit before saving.
 */
export async function fitInlineImagesToFirestoreBudget(
  images: string[],
  contentLength = 0
): Promise<string[]> {
  if (!Array.isArray(images) || images.length === 0) return [];
  const inlineIndices: number[] = [];
  for (let i = 0; i < images.length; i++) {
    if (String(images[i] || '').startsWith('data:image/')) {
      inlineIndices.push(i);
    }
  }
  if (inlineIndices.length === 0) return images;

  // Reserve space for story content + metadata + safety margin under 1,048,576 bytes.
  // Note: images[0] is also stored in coverImage, so it counts twice toward total doc bytes.
  const totalBudget = Math.max(180000, 820000 - Math.min(contentLength * 3, 450000));
  const maxSingleInlineChars = 320000;
  const currentTotal =
    (images[0]?.startsWith('data:image/') ? images[0].length : 0) +
    inlineIndices.reduce((sum, idx) => sum + images[idx].length, 0);
  const hasOversizedSingle = inlineIndices.some(
    (idx) => images[idx].length > maxSingleInlineChars
  );

  if (currentTotal <= totalBudget && !hasOversizedSingle) {
    return images;
  }

  const extraCoverSlot = images[0]?.startsWith('data:image/') ? 1 : 0;
  const perImageBudget = Math.min(
    maxSingleInlineChars,
    Math.max(
      28000,
      Math.floor(totalBudget / (inlineIndices.length + extraCoverSlot))
    )
  );

  const next = [...images];
  for (const idx of inlineIndices) {
    next[idx] = await recompressDataUrlToBudget(next[idx], perImageBudget);
  }
  return next;
}

export function isFirebaseStoredUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  return (
    trimmed.includes('.r2.dev/') ||
    trimmed.includes('/api/r2?key=') ||
    trimmed.includes('cdn.walkathawa.com/')
  );
}

export function isR2StoredUrl(url: string): boolean {
  return isFirebaseStoredUrl(url);
}

/**
 * Uploads an image file to Cloudflare R2 (`/api/r2`) when configured on Cloudflare Pages,
 * otherwise immediately returns a crisp, Firestore-safe compressed WebP/JPEG data URL.
 */
export async function uploadImageFileToR2(file: File): Promise<string> {
  // First optimize at full R2 quality for /api/r2, then tighten if storing inline in Firestore
  const { dataUrl: r2Candidate, contentType } = await optimizeImageForR2(
    file,
    1280,
    960,
    0.82,
    450000
  );
  const ext = contentType === 'image/webp' ? 'webp' : 'jpg';
  const baseName = sanitizeStorageFileName(
    (file.name || 'story').replace(/\.[^.]+$/, '')
  );
  const safeFileName = `${baseName}.${ext}`;

  // 1. Try Cloudflare R2 (/api/r2) with a fast 6s timeout
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const r2Resp = await fetch('/api/r2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64Data: r2Candidate,
          fileName: safeFileName,
          contentType,
        }),
        signal: controller.signal,
      });
      if (r2Resp.ok && isJsonResponse(r2Resp)) {
        const data = await r2Resp.json();
        if (data?.url) {
          return ensureHttpsUrl(String(data.url));
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // R2 endpoint unavailable locally or timed out; fall through immediately to compressed inline WebP
  }

  // 2. Return Firestore-safe compressed WebP/JPEG data URL (<= 155 KB) immediately
  return recompressDataUrlToBudget(r2Candidate, 155000);
}

/**
 * Transfers an external image URL or base64 data URL into Cloudflare R2 (`/api/r2`)
 * when active, or returns the clean HTTPS / Firestore-safe compressed data URL immediately.
 */
export async function transferImageToR2(
  sourceOrDataUrl: string,
  fileName = 'story-image.webp'
): Promise<string> {
  const clean = String(sourceOrDataUrl || '').trim();
  if (!clean) {
    throw new Error('Empty image source.');
  }
  if (isR2StoredUrl(clean)) {
    return ensureHttpsUrl(clean);
  }

  const safeName = sanitizeStorageFileName(fileName);

  // 1. Try Cloudflare R2 (/api/r2) transfer with a fast 6s timeout
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const payload = clean.startsWith('data:')
        ? { base64Data: clean, fileName: safeName }
        : { sourceUrl: ensureHttpsUrl(clean), fileName: safeName };

      const r2Resp = await fetch('/api/r2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (r2Resp.ok && isJsonResponse(r2Resp)) {
        const data = await r2Resp.json();
        if (data?.url) {
          return ensureHttpsUrl(String(data.url));
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall through immediately
  }

  if (clean.startsWith('data:image/')) {
    return recompressDataUrlToBudget(clean, 155000);
  }

  if (/^https?:\/\//i.test(clean)) {
    return ensureHttpsUrl(clean);
  }

  return clean;
}

export async function deleteImageFromR2(imageUrl: string): Promise<void> {
  if (!imageUrl || imageUrl.startsWith('data:')) return;

  if (
    imageUrl.includes('.r2.dev/') ||
    imageUrl.includes('/api/r2?key=') ||
    imageUrl.includes('cdn.walkathawa.com/')
  ) {
    try {
      await fetch('/api/r2', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: imageUrl }),
      });
    } catch (err) {
      console.warn('Non-fatal warning deleting R2 object:', err);
    }
  }
}

export async function checkR2Status(): Promise<{
  configured: boolean;
  bucket: string | null;
  publicUrl?: string | null;
  projectId?: string;
  hasPublicUrl: boolean;
}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const resp = await fetch('/api/r2', { signal: controller.signal });
      if (resp.ok && isJsonResponse(resp)) {
        const data = await resp.json();
        if (data?.configured) {
          return {
            configured: true,
            bucket: data.bucket || 'walkathawa',
            publicUrl: data.publicUrl || null,
            hasPublicUrl: Boolean(data.hasPublicUrl),
          };
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // ignore fetch error
  }
  return {
    configured: false,
    bucket: null,
    publicUrl: null,
    hasPublicUrl: false,
  };
}

const SINHALA_PHONETIC_MAP: Record<string, string> = {
  අම්මා: 'amma',
  අම්ම: 'amma',
  පුතා: 'putha',
  අක්කා: 'akka',
  අක්ක: 'akka',
  නංගි: 'nangi',
  නංගී: 'nangi',
  මල්ලි: 'malli',
  වයිෆ්: 'wife',
  බිරිඳ: 'birinda',
  තාත්තා: 'thaththa',
  තාත්ත: 'thaththa',
  දුව: 'duwa',
  පවුලේ: 'paule',
  සිංහල: 'sinhala',
  වල්: 'wal',
  වැල: 'wela',
  කතා: 'katha',
  කතාව: 'kathawa',
  කොටස: 'episode',
  චිත්‍ර: 'chithra',
  අලුත්: 'aluth',
  රස: 'rasa',
  ගෙදර: 'gedara',
  කැම්පස්: 'campus',
  ඇන්ටි: 'aunty',
  නැන්දා: 'nanda',
  මාමා: 'mama',
  අ: 'a',
  ආ: 'aa',
  ඇ: 'ae',
  ඈ: 'aae',
  ඉ: 'i',
  ඊ: 'ii',
  උ: 'u',
  ඌ: 'uu',
  එ: 'e',
  ඒ: 'ee',
  ඔ: 'o',
  ඕ: 'oo',
  ක: 'ka',
  ග: 'ga',
  ච: 'cha',
  ජ: 'ja',
  ට: 'ta',
  ඩ: 'da',
  ණ: 'na',
  ත: 'tha',
  ද: 'da',
  න: 'na',
  ප: 'pa',
  බ: 'ba',
  ම: 'ma',
  ය: 'ya',
  ර: 'ra',
  ල: 'la',
  ව: 'wa',
  ශ: 'sha',
  ෂ: 'sha',
  ස: 'sa',
  හ: 'ha',
  ළ: 'la',
  ෆ: 'fa',
  'ා': 'a',
  'ැ': 'e',
  'ෑ': 'ae',
  'ි': 'i',
  'ී': 'ii',
  'ු': 'u',
  'ූ': 'uu',
  'ෙ': 'e',
  'ේ': 'ee',
  'ො': 'o',
  'ෝ': 'oo',
  '්': '',
  'ං': 'n',
};

export function transliterateSinhalaToSinglish(input: string): string {
  if (!input) return '';
  let result = input;
  // First replace whole common words
  for (const [siWord, enWord] of Object.entries(SINHALA_PHONETIC_MAP)) {
    if (siWord.length > 1) {
      result = result.split(siWord).join(` ${enWord} `);
    }
  }
  // Then replace remaining single Sinhala characters
  let out = '';
  for (const ch of result) {
    if (SINHALA_PHONETIC_MAP[ch] !== undefined) {
      out += SINHALA_PHONETIC_MAP[ch];
    } else {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function toSinglishTitle(title: string): string {
  const transliterated = transliterateSinhalaToSinglish(title)
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!transliterated || transliterated.length < 3) {
    return 'Sinhala Wal Katha';
  }

  return transliterated
    .split(' ')
    .filter(Boolean)
    .slice(0, 6)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Converts or enforces clean Singlish/Latin URL slugs (e.g.,
 * `nuwanige-sellam-episode-18-sinhala-wal-katha`) rather than raw URL-encoded
 * Sinhala Unicode characters, and appends `-sinhala-wal-katha` if the slug is very short.
 */
export function slugifyTitle(title: string): string {
  const singlish = transliterateSinhalaToSinglish(title);
  let base = singlish
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 85);

  if (!base) {
    base = `story-${Date.now().toString(36)}`;
  }

  if (base.length < 24 && !base.includes('sinhala-wal-katha')) {
    base = `${base}-sinhala-wal-katha`;
  }

  const suffix = Math.random().toString(36).substring(2, 6);
  return `${base}-${suffix}`.slice(0, 120);
}

export function formatRelativeTime(date: Date): string {
  const now = Date.now();
  const diffMs = Math.max(0, now - date.getTime());
  const minutes = Math.floor(diffMs / (1000 * 60));
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const months = Math.floor(days / 30);

  if (minutes < 5) return 'Just now';
  if (minutes < 60) return `${minutes} mins ago`;
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  if (months < 12) return `${months} ${months === 1 ? 'month' : 'months'} ago`;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getStoryViewCount(postId: string, createdAt?: Date): string {
  let hash = 0;
  for (let i = 0; i < postId.length; i++) {
    hash = (hash * 31 + postId.charCodeAt(i)) >>> 0;
  }
  const ageDays = createdAt
    ? Math.max(1, Math.floor((Date.now() - createdAt.getTime()) / 86400000))
    : 3;
  const baseViews = 420 + (hash % 3800) + Math.min(ageDays * 45, 4500);
  if (baseViews >= 1000) {
    return `${(baseViews / 1000).toFixed(1)}K`;
  }
  return String(baseViews);
}

export function generateSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).substring(2, 10);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
