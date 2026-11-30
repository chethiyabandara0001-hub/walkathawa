import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Volume2, VolumeX, X, ExternalLink } from 'lucide-react';
import {
  VAST_TAG_URL,
  ResolvedVastAd,
  fetchAndResolveVast,
  fireVastBeacons,
} from '../lib/vastParser';
import { isAdminPathname } from './SiteAdsManager';

interface VastVideoAdProps {
  /**
   * "in-article" renders a clean 16:9 outstream video ad slot inside story pages.
   * "outstream" renders a compact, dismissible bottom-right video player on listing pages.
   */
  variant?: 'in-article' | 'outstream';
  tagUrl?: string;
}

export function VastVideoAd({
  variant = 'in-article',
  tagUrl = VAST_TAG_URL,
}: VastVideoAdProps) {
  const location = useLocation();
  const isAdmin = isAdminPathname(location.pathname);

  const [ad, setAd] = useState<ResolvedVastAd | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const firedEventsRef = useRef<Set<string>>(new Set());

  // Load VAST tag whenever the non-admin route changes
  useEffect(() => {
    if (isAdmin || typeof window === 'undefined') {
      setAd(null);
      return;
    }

    const controller = new AbortController();
    firedEventsRef.current = new Set();
    setDismissed(false);
    setMuted(true);
    setElapsedSeconds(0);
    setDurationSeconds(0);
    setAd(null);

    const targetWidth = variant === 'outstream' ? 480 : 720;

    fetchAndResolveVast(tagUrl, {
      targetWidth,
      signal: controller.signal,
    })
      .then((resolved) => {
        if (!controller.signal.aborted && resolved) {
          setAd(resolved);
        }
      })
      .catch(() => {
        // Silently collapse on ad-blocker / no-fill / network error
      });

    return () => {
      controller.abort();
    };
  }, [isAdmin, location.pathname, tagUrl, variant]);

  // Play when visible in viewport (high viewability for in-article outstream)
  useEffect(() => {
    if (!ad || dismissed) return;
    const videoEl = videoRef.current;
    const wrapEl = containerRef.current;
    if (!videoEl) return;

    const tryPlay = () => {
      videoEl.muted = true;
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Autoplay blocked by browser policy; user can still click
        });
      }
    };

    if (variant === 'outstream' || typeof IntersectionObserver === 'undefined' || !wrapEl) {
      tryPlay();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          tryPlay();
        } else if (!videoEl.paused) {
          videoEl.pause();
        }
      },
      { threshold: 0.35 }
    );

    observer.observe(wrapEl);
    return () => observer.disconnect();
  }, [ad, dismissed, variant]);

  if (isAdmin || dismissed || !ad) {
    return null;
  }

  const fireOnce = (eventKey: string, urls?: string[]) => {
    if (firedEventsRef.current.has(eventKey)) return;
    firedEventsRef.current.add(eventKey);
    fireVastBeacons(urls);
  };

  const handlePlaying = () => {
    fireOnce('impression', ad.impressions);
    fireOnce('creativeView', ad.trackingEvents.creativeView);
    fireOnce('start', ad.trackingEvents.start);
  };

  const handleTimeUpdate = () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const current = videoEl.currentTime || 0;
    const total =
      Number.isFinite(videoEl.duration) && videoEl.duration > 0
        ? videoEl.duration
        : ad.durationSeconds || 0;

    setElapsedSeconds(current);
    if (total > 0) {
      setDurationSeconds(total);
      const progress = current / total;
      if (progress >= 0.25) {
        fireOnce('firstQuartile', ad.trackingEvents.firstQuartile);
      }
      if (progress >= 0.5) {
        fireOnce('midpoint', ad.trackingEvents.midpoint);
      }
      if (progress >= 0.75) {
        fireOnce('thirdQuartile', ad.trackingEvents.thirdQuartile);
      }
    }
  };

  const handleEnded = () => {
    fireOnce('complete', ad.trackingEvents.complete);
    setDismissed(true);
  };

  const handleVideoError = () => {
    fireOnce('error', ad.errors);
    setDismissed(true);
  };

  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const nextMuted = !muted;
    videoEl.muted = nextMuted;
    setMuted(nextMuted);
    fireVastBeacons(nextMuted ? ad.trackingEvents.mute : ad.trackingEvents.unmute);
  };

  const handleAdClick = () => {
    fireVastBeacons(ad.clickTracking);
  };

  const skipThreshold = ad.skipOffsetSeconds ?? 5;
  const remainingSkip = Math.max(0, Math.ceil(skipThreshold - elapsedSeconds));
  const canSkip = remainingSkip <= 0;

  const handleClose = (e: React.MouseEvent) => {
    e.stopPropagation();
    fireOnce('skip', [
      ...(ad.trackingEvents.skip || []),
      ...(ad.trackingEvents.close || []),
      ...(ad.trackingEvents.closeLinear || []),
    ]);
    setDismissed(true);
  };

  const wrapperClass =
    variant === 'outstream'
      ? 'msg-native-widget-item fixed bottom-4 right-4 z-40 w-[300px] sm:w-[340px] rounded-xl overflow-hidden bg-[#0d1730] border border-[#1e2f52] shadow-2xl'
      : 'msg-native-widget-item my-8 rounded-2xl overflow-hidden bg-[#0d1730] border border-slate-200 dark:border-[#1e2f52] shadow-lg';

  return (
    <aside
      ref={containerRef}
      aria-label="Sponsored Video"
      className={wrapperClass}
    >
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#0a1124] border-b border-[#1e2f52] text-[11px] text-slate-300">
        <span className="font-medium tracking-wide text-slate-400">
          Sponsored Video
          {durationSeconds > 0 && (
            <span className="ml-2 tabular-nums text-slate-500">
              {Math.max(0, Math.ceil(durationSeconds - elapsedSeconds))}s
            </span>
          )}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute video ad' : 'Mute video ad'}
            className="p-1 rounded hover:bg-[#162544] text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          {canSkip ? (
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close video ad"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#162544] hover:bg-[#1e325c] text-slate-200 hover:text-white transition-colors cursor-pointer"
            >
              <span>Skip</span>
              <X className="w-3 h-3" />
            </button>
          ) : (
            <span className="px-2 py-0.5 rounded bg-[#162544]/70 text-slate-400 tabular-nums">
              Skip in {remainingSkip}s
            </span>
          )}
        </div>
      </div>

      <div className="relative aspect-video bg-black">
        <video
          ref={videoRef}
          src={ad.mediaFile.url}
          muted={muted}
          playsInline
          autoPlay
          preload="metadata"
          onPlaying={handlePlaying}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onError={handleVideoError}
          className="w-full h-full object-contain"
        />

        {ad.clickThrough && (
          <a
            href={ad.clickThrough}
            target="_blank"
            rel="noopener noreferrer sponsored"
            onClick={handleAdClick}
            aria-label="Open sponsored link"
            className="absolute inset-0 flex items-end justify-end p-2.5 group"
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600/90 group-hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-colors">
              <span>Learn More</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </a>
        )}
      </div>
    </aside>
  );
}
