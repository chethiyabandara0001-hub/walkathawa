export const VAST_TAG_URL = 'https://s.magsrv.com/v1/vast.php?idz=6114984';

export type VastTrackingEventName =
  | 'creativeView'
  | 'start'
  | 'firstQuartile'
  | 'midpoint'
  | 'thirdQuartile'
  | 'complete'
  | 'mute'
  | 'unmute'
  | 'pause'
  | 'resume'
  | 'skip'
  | 'close'
  | 'closeLinear';

export interface VastMediaFile {
  url: string;
  type: string;
  width: number;
  height: number;
  bitrate: number;
  delivery: string;
}

export interface ResolvedVastAd {
  adId: string;
  mediaFile: VastMediaFile;
  durationSeconds: number | null;
  skipOffsetSeconds: number | null;
  clickThrough: string | null;
  clickTracking: string[];
  impressions: string[];
  errors: string[];
  trackingEvents: Record<string, string[]>;
}

export interface ParsedVastDocument {
  adId: string;
  wrapperUri: string | null;
  impressions: string[];
  errors: string[];
  clickThrough: string | null;
  clickTracking: string[];
  trackingEvents: Record<string, string[]>;
  mediaFiles: VastMediaFile[];
  durationSeconds: number | null;
  skipOffsetSeconds: number | null;
}

export function parseVastTimeToSeconds(
  raw: string | null | undefined,
  durationSeconds?: number | null
): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100 && durationSeconds && durationSeconds > 0) {
      return Math.round((pct / 100) * durationSeconds);
    }
    return null;
  }

  const parts = trimmed.split(':');
  if (parts.length === 3) {
    const hours = Number.parseFloat(parts[0]);
    const minutes = Number.parseFloat(parts[1]);
    const seconds = Number.parseFloat(parts[2]);
    if (Number.isFinite(hours) && Number.isFinite(minutes) && Number.isFinite(seconds)) {
      return hours * 3600 + minutes * 60 + seconds;
    }
  }

  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
}

function getCleanNodeText(node: Element | null | undefined): string {
  return (node?.textContent || '').trim();
}

function collectTexts(parent: Document | Element, selector: string): string[] {
  const nodes = Array.from(parent.getElementsByTagName(selector));
  const out: string[] = [];
  for (const node of nodes) {
    const text = getCleanNodeText(node);
    if (text && /^https?:\/\//i.test(text)) {
      out.push(text);
    }
  }
  return out;
}

function mergeTrackingMaps(
  target: Record<string, string[]>,
  source: Record<string, string[]>
): Record<string, string[]> {
  const merged: Record<string, string[]> = { ...target };
  for (const [eventName, urls] of Object.entries(source)) {
    const existing = merged[eventName] ? [...merged[eventName]] : [];
    for (const url of urls) {
      if (!existing.includes(url)) {
        existing.push(url);
      }
    }
    merged[eventName] = existing;
  }
  return merged;
}

function dedupeUrls(urls: string[]): string[] {
  return Array.from(new Set(urls.filter((u) => /^https?:\/\//i.test(u))));
}

/**
 * Parses a VAST 2.0/3.0/4.0 XML string into a normalized structure.
 * Uses DOMParser in the browser, with a lightweight regex fallback for Node unit tests.
 */
export function parseVastXml(xmlText: string): ParsedVastDocument | null {
  if (!xmlText || !xmlText.trim()) return null;

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      return null;
    }

    const adEl = doc.getElementsByTagName('Ad')[0];
    if (!adEl) return null;

    const adId = adEl.getAttribute('id') || '';
    const wrapperEl = adEl.getElementsByTagName('Wrapper')[0] || null;
    const inlineEl = adEl.getElementsByTagName('InLine')[0] || null;
    const containerEl = wrapperEl || inlineEl || adEl;

    const wrapperUriNode = wrapperEl
      ? wrapperEl.getElementsByTagName('VASTAdTagURI')[0]
      : null;
    const wrapperUri = wrapperUriNode ? getCleanNodeText(wrapperUriNode) || null : null;

    const impressions = dedupeUrls(collectTexts(containerEl, 'Impression'));
    const errors = dedupeUrls(collectTexts(doc, 'Error'));

    const clickThroughNodes = Array.from(containerEl.getElementsByTagName('ClickThrough'));
    const clickThroughRaw = clickThroughNodes
      .map((n) => getCleanNodeText(n))
      .find((u) => /^https?:\/\//i.test(u));
    const clickThrough = clickThroughRaw || null;

    const clickTracking = dedupeUrls(collectTexts(containerEl, 'ClickTracking'));

    const trackingEvents: Record<string, string[]> = {};
    const trackingNodes = Array.from(containerEl.getElementsByTagName('Tracking'));
    for (const node of trackingNodes) {
      const eventName = (node.getAttribute('event') || '').trim();
      const url = getCleanNodeText(node);
      if (!eventName || !/^https?:\/\//i.test(url)) continue;
      if (!trackingEvents[eventName]) {
        trackingEvents[eventName] = [];
      }
      if (!trackingEvents[eventName].includes(url)) {
        trackingEvents[eventName].push(url);
      }
    }

    const linearEl = containerEl.getElementsByTagName('Linear')[0] || null;
    const durationEl = linearEl ? linearEl.getElementsByTagName('Duration')[0] : null;
    const durationSeconds = parseVastTimeToSeconds(getCleanNodeText(durationEl));
    const skipOffsetSeconds = parseVastTimeToSeconds(
      linearEl?.getAttribute('skipoffset') || null,
      durationSeconds
    );

    const mediaFiles: VastMediaFile[] = [];
    const mediaNodes = Array.from(containerEl.getElementsByTagName('MediaFile'));
    for (const node of mediaNodes) {
      const url = getCleanNodeText(node);
      if (!url || !/^https?:\/\//i.test(url)) continue;
      const type = (node.getAttribute('type') || '').trim().toLowerCase();
      const delivery = (node.getAttribute('delivery') || 'progressive').trim().toLowerCase();
      const width = Number.parseInt(node.getAttribute('width') || '0', 10) || 0;
      const height = Number.parseInt(node.getAttribute('height') || '0', 10) || 0;
      const bitrate = Number.parseInt(node.getAttribute('bitrate') || '0', 10) || 0;
      mediaFiles.push({ url, type, width, height, bitrate, delivery });
    }

    return {
      adId,
      wrapperUri,
      impressions,
      errors,
      clickThrough,
      clickTracking,
      trackingEvents,
      mediaFiles,
      durationSeconds,
      skipOffsetSeconds,
    };
  }

  // Lightweight fallback XML parser for Node test environments without DOMParser
  const unwrapCdata = (val: string) =>
    val.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1').trim();

  const adMatch = xmlText.match(/<Ad(?:\s+[^>]*id="([^"]*)")?[^>]*>/i);
  if (!adMatch) return null;

  const extractAllTagValues = (tagName: string): string[] => {
    const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
    const out: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(xmlText)) !== null) {
      const val = unwrapCdata(m[1].trim());
      if (val && /^https?:\/\//i.test(val)) out.push(val);
    }
    return dedupeUrls(out);
  };

  const wrapperMatch = xmlText.match(/<VASTAdTagURI[^>]*>([\s\S]*?)<\/VASTAdTagURI>/i);
  const wrapperUri = wrapperMatch ? unwrapCdata(wrapperMatch[1].trim()) || null : null;

  const durationMatch = xmlText.match(/<Duration[^>]*>([\s\S]*?)<\/Duration>/i);
  const durationSeconds = parseVastTimeToSeconds(
    durationMatch ? unwrapCdata(durationMatch[1].trim()) : null
  );

  const linearMatch = xmlText.match(/<Linear[^>]*skipoffset="([^"]+)"[^>]*>/i);
  const skipOffsetSeconds = parseVastTimeToSeconds(
    linearMatch ? linearMatch[1] : null,
    durationSeconds
  );

  const trackingEvents: Record<string, string[]> = {};
  const trackingRegex = /<Tracking[^>]*event="([^"]+)"[^>]*>([\s\S]*?)<\/Tracking>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = trackingRegex.exec(xmlText)) !== null) {
    const ev = tm[1].trim();
    const url = unwrapCdata(tm[2].trim());
    if (!ev || !/^https?:\/\//i.test(url)) continue;
    if (!trackingEvents[ev]) trackingEvents[ev] = [];
    if (!trackingEvents[ev].includes(url)) trackingEvents[ev].push(url);
  }

  const mediaFiles: VastMediaFile[] = [];
  const mediaRegex = /<MediaFile([^>]*)>([\s\S]*?)<\/MediaFile>/gi;
  let mm: RegExpExecArray | null;
  while ((mm = mediaRegex.exec(xmlText)) !== null) {
    const attrs = mm[1];
    const url = unwrapCdata(mm[2].trim());
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const type = (attrs.match(/type="([^"]*)"/i)?.[1] || '').toLowerCase();
    const delivery = (attrs.match(/delivery="([^"]*)"/i)?.[1] || 'progressive').toLowerCase();
    const width = Number.parseInt(attrs.match(/width="([^"]*)"/i)?.[1] || '0', 10) || 0;
    const height = Number.parseInt(attrs.match(/height="([^"]*)"/i)?.[1] || '0', 10) || 0;
    const bitrate = Number.parseInt(attrs.match(/bitrate="([^"]*)"/i)?.[1] || '0', 10) || 0;
    mediaFiles.push({ url, type, width, height, bitrate, delivery });
  }

  return {
    adId: adMatch[1] || '',
    wrapperUri,
    impressions: extractAllTagValues('Impression'),
    errors: extractAllTagValues('Error'),
    clickThrough: extractAllTagValues('ClickThrough')[0] || null,
    clickTracking: extractAllTagValues('ClickTracking'),
    trackingEvents,
    mediaFiles,
    durationSeconds,
    skipOffsetSeconds,
  };
}

export function selectBestMediaFile(
  mediaFiles: VastMediaFile[],
  targetWidth = 640
): VastMediaFile | null {
  const playable = mediaFiles.filter((file) => {
    const t = file.type.toLowerCase();
    if (t.includes('javascript') || t.includes('flash') || t.includes('vpaid')) {
      return false;
    }
    return (
      t.includes('video/mp4') ||
      t.includes('video/webm') ||
      t.includes('video/ogg') ||
      /\.(mp4|webm|m4v)(\?|$)/i.test(file.url)
    );
  });

  if (playable.length === 0) return null;

  return [...playable].sort((a, b) => {
    const aMp4 = a.type.includes('mp4') || /\.mp4(\?|$)/i.test(a.url) ? 1 : 0;
    const bMp4 = b.type.includes('mp4') || /\.mp4(\?|$)/i.test(b.url) ? 1 : 0;
    if (aMp4 !== bMp4) return bMp4 - aMp4;

    const aProg = a.delivery === 'progressive' ? 1 : 0;
    const bProg = b.delivery === 'progressive' ? 1 : 0;
    if (aProg !== bProg) return bProg - aProg;

    const aDist = a.width > 0 ? Math.abs(a.width - targetWidth) : 9999;
    const bDist = b.width > 0 ? Math.abs(b.width - targetWidth) : 9999;
    return aDist - bDist;
  })[0];
}

async function fetchVastText(
  url: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal
): Promise<string | null> {
  // First attempt with credentials (ExoClick magsrv.com returns ACAC: true for user capping/targeting)
  try {
    const resp = await fetchFn(url, {
      method: 'GET',
      credentials: 'include',
      mode: 'cors',
      signal,
    });
    if (resp.ok) {
      return await resp.text();
    }
  } catch {
    // Retry without credentials if a downstream VAST wrapper returns Access-Control-Allow-Origin: *
  }

  try {
    const resp = await fetchFn(url, {
      method: 'GET',
      credentials: 'omit',
      mode: 'cors',
      signal,
    });
    if (resp.ok) {
      return await resp.text();
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Fetches a VAST tag URL, follows up to maxDepth <Wrapper> hops, and merges
 * all Impressions, ClickTracking, Error, and TrackingEvents across every hop.
 */
export async function fetchAndResolveVast(
  tagUrl: string = VAST_TAG_URL,
  options?: {
    maxDepth?: number;
    targetWidth?: number;
    fetchFn?: typeof fetch;
    signal?: AbortSignal;
  }
): Promise<ResolvedVastAd | null> {
  const maxDepth = options?.maxDepth ?? 4;
  const targetWidth = options?.targetWidth ?? 640;
  const fetchFn = options?.fetchFn ?? fetch;

  let currentUrl: string | null = tagUrl;
  let impressions: string[] = [];
  let errors: string[] = [];
  let clickTracking: string[] = [];
  let clickThrough: string | null = null;
  let trackingEvents: Record<string, string[]> = {};
  let adId = '';
  let skipOffsetSeconds: number | null = null;
  let durationSeconds: number | null = null;

  for (let depth = 0; depth < maxDepth && currentUrl; depth++) {
    const xmlText = await fetchVastText(currentUrl, fetchFn, options?.signal);
    if (!xmlText) return null;

    const parsed = parseVastXml(xmlText);
    if (!parsed) return null;

    if (!adId && parsed.adId) adId = parsed.adId;
    impressions = dedupeUrls([...impressions, ...parsed.impressions]);
    errors = dedupeUrls([...errors, ...parsed.errors]);
    clickTracking = dedupeUrls([...clickTracking, ...parsed.clickTracking]);
    trackingEvents = mergeTrackingMaps(trackingEvents, parsed.trackingEvents);

    if (parsed.clickThrough) {
      clickThrough = parsed.clickThrough;
    }
    if (parsed.durationSeconds !== null) {
      durationSeconds = parsed.durationSeconds;
    }
    if (parsed.skipOffsetSeconds !== null) {
      skipOffsetSeconds = parsed.skipOffsetSeconds;
    }

    if (parsed.wrapperUri) {
      currentUrl = parsed.wrapperUri;
      continue;
    }

    const bestMedia = selectBestMediaFile(parsed.mediaFiles, targetWidth);
    if (!bestMedia) {
      fireVastBeacons(errors);
      return null;
    }

    return {
      adId,
      mediaFile: bestMedia,
      durationSeconds,
      skipOffsetSeconds,
      clickThrough,
      clickTracking,
      impressions,
      errors,
      trackingEvents,
    };
  }

  return null;
}

export function fireVastBeacons(urls: string[] | undefined): void {
  if (!urls || urls.length === 0 || typeof window === 'undefined') return;
  for (const url of urls) {
    if (!/^https?:\/\//i.test(url)) continue;
    try {
      const img = new Image(1, 1);
      img.referrerPolicy = 'no-referrer-when-downgrade';
      img.src = url;
    } catch {
      // ignore beacon errors
    }
  }
}
