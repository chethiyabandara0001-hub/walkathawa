import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

declare global {
  interface Window {
    __walkathawaInitPopunder?: () => void;
    __walkathawaPopunderReady?: boolean;
    AdProvider?: Array<{ serve: Record<string, never> }>;
  }
}

const AD_PROVIDER_SRC = 'https://a.magsrv.com/ad-provider.js';
const AD_PROVIDER_ZONE_ID = '6113002';
const AD_PROVIDER_CLASS = 'eas6a97888e31';

const POPUNDER_HOSTED_SRC = 'https://a.pemsrv.com/popunder1000.js';
const POPUNDER_ATTRS: Record<string, string> = {
  'data-msg-idzone': '6113000',
  'data-msg-popup_fallback': 'true',
  'data-msg-popup_force': 'false',
  'data-msg-chrome_enabled': 'true',
  'data-msg-new_tab': 'false',
  'data-msg-frequency_period': '60',
  'data-msg-frequency_count': '1',
  'data-msg-trigger_method': '3',
  'data-msg-trigger_class': '',
  'data-msg-trigger_delay': '0',
  'data-msg-capping_enabled': 'true',
  'data-msg-tcf_enabled': 'true',
  'data-msg-agego_cross_site_enabled': 'true',
  'data-msg-only_inline': 'false',
};

export function isAdminPathname(pathname: string): boolean {
  const clean = (pathname || '').toLowerCase();
  return clean === '/admin' || clean.startsWith('/admin/');
}

/**
 * Ensures the popunder (zone 6113000) and ad-provider (zone 6113002) setup runs
 * across every story page (/posts/:slug) and all public routes, while staying
 * completely disabled on /admin (even across SPA route transitions).
 */
export function SiteAdsManager() {
  const location = useLocation();
  const isAdmin = isAdminPathname(location.pathname);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    if (isAdmin) {
      // Remove/hide any ad-provider zone element while on /admin
      const zoneNodes = document.querySelectorAll(
        `ins.${AD_PROVIDER_CLASS}[data-zoneid="${AD_PROVIDER_ZONE_ID}"]`
      );
      zoneNodes.forEach((node) => node.remove());
      return;
    }

    // 1. Activate or refresh Popunder (zone 6113000) for current story/public route
    if (typeof window.__walkathawaInitPopunder === 'function') {
      window.__walkathawaInitPopunder();
    } else if (!document.getElementById('popmagicldr')) {
      // Fallback when user landed directly on /admin (where Worker stripped inline ads)
      // and then navigated via SPA to a story or public page
      const script = document.createElement('script');
      script.type = 'application/javascript';
      script.async = true;
      script.id = 'popmagicldr';
      script.src = POPUNDER_HOSTED_SRC;
      for (const [attr, val] of Object.entries(POPUNDER_ATTRS)) {
        script.setAttribute(attr, val);
      }
      document.body.appendChild(script);
    }

    // 2. Ensure AdProvider script & zone (6113002) are active on non-admin routes
    const existingScript = document.querySelector(
      `script[src="${AD_PROVIDER_SRC}"]`
    );
    if (!existingScript) {
      const adScript = document.createElement('script');
      adScript.type = 'application/javascript';
      adScript.async = true;
      adScript.src = AD_PROVIDER_SRC;
      document.body.appendChild(adScript);
    }

    const existingZone = document.querySelector(
      `ins.${AD_PROVIDER_CLASS}[data-zoneid="${AD_PROVIDER_ZONE_ID}"]`
    );
    if (!existingZone) {
      const ins = document.createElement('ins');
      ins.className = AD_PROVIDER_CLASS;
      ins.setAttribute('data-zoneid', AD_PROVIDER_ZONE_ID);
      document.body.appendChild(ins);
      (window.AdProvider = window.AdProvider || []).push({ serve: {} });
    }
  }, [isAdmin, location.pathname]);

  return null;
}
