import React, { useState, useEffect } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Menu,
  X,
  Sun,
  Moon,
  FolderKanban,
  Layers,
  Home as HomeIcon,
  BookOpen,
  Search,
} from 'lucide-react';
import { buildCanonicalUrl, DEFAULT_TITLE, ROUTE_TITLES } from '../lib/siteConfig';

export function Layout({ children }: { children?: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const { pathname } = useLocation();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    setSidebarOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
    if (typeof document !== 'undefined') {
      const canonicalHref = buildCanonicalUrl(pathname);
      document.title = ROUTE_TITLES[pathname] || DEFAULT_TITLE;
      const canonicalEl = document.querySelector('link[rel="canonical"]');
      if (canonicalEl) {
        canonicalEl.setAttribute('href', canonicalHref);
      }
      const ogUrlEl = document.querySelector('meta[property="og:url"]');
      if (ogUrlEl) {
        ogUrlEl.setAttribute('content', canonicalHref);
      }
    }
  }, [pathname]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap shrink-0 transition-colors ${
      isActive
        ? 'text-slate-950 dark:text-white font-semibold'
        : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
    }`;

  const sidebarLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
      isActive
        ? 'bg-slate-100 dark:bg-[#162544] text-slate-950 dark:text-white'
        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544]'
    }`;

  const footerLinkClass = ({ isActive }: { isActive: boolean }) =>
    `transition-colors ${
      isActive
        ? 'text-slate-950 dark:text-white font-semibold'
        : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0a1124] text-slate-900 dark:text-slate-100 transition-colors duration-150">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0d1730]/95 backdrop-blur border-b border-slate-200 dark:border-[#1e2f52]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="flex items-center gap-3 whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
          >
            <img
              src="/assets/aistudio/Untitled_Design_62137426.png"
              alt="Logo"
              width={36}
              height={36}
              className="w-9 h-9 object-contain rounded bg-[#0a1124] p-0.5 border border-[#1e2f52]"
            />
            <span className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
              walkathawa
            </span>
          </Link>

          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-8 text-sm font-medium"
          >
            <NavLink to="/" end className={navLinkClass}>
              Home
            </NavLink>
            <NavLink to="/stories" className={navLinkClass}>
              Stories
            </NavLink>
            <NavLink to="/collections" className={navLinkClass}>
              Collections
            </NavLink>
            <NavLink to="/categories" className={navLinkClass}>
              Categories
            </NavLink>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light UI' : 'Switch to navy dark UI'}
              title={theme === 'dark' ? 'Switch to White Theme' : 'Switch to Navy Theme'}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation sidebar"
              aria-expanded={sidebarOpen}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:bg-[#1e325c] dark:hover:bg-blue-500 transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Slide-Over Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside
            aria-label="Sidebar"
            className="relative z-10 w-80 max-w-full bg-white dark:bg-[#0d1730] border-l border-slate-200 dark:border-[#1e2f52] h-full flex flex-col justify-between p-6 overflow-y-auto shadow-2xl"
          >
            <div>
              <div className="flex items-center justify-between pb-5 border-b border-slate-200 dark:border-[#1e2f52]">
                <Link
                  to="/"
                  onClick={() => setSidebarOpen(false)}
                  className="flex items-center gap-2.5 hover:opacity-90 transition-opacity"
                >
                  <img
                    src="/assets/aistudio/Untitled_Design_62137426.png"
                    alt="Logo"
                    width={28}
                    height={28}
                    className="w-7 h-7 object-contain rounded bg-[#0a1124] p-0.5 border border-[#1e2f52]"
                  />
                  <span className="font-bold text-base tracking-tight text-slate-950 dark:text-white">
                    walkathawa
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="pt-5 pb-2">
                <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Search
                </span>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      readOnly
                      placeholder="Search..."
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-slate-100 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white shrink-0 cursor-default"
                  >
                    Search
                  </button>
                </div>
              </div>

              <div className="py-5 space-y-1">
                <p className="text-xs font-medium text-slate-400 dark:text-slate-400 px-3 pb-2">
                  Pages
                </p>
                <NavLink
                  to="/"
                  end
                  onClick={() => setSidebarOpen(false)}
                  className={sidebarLinkClass}
                >
                  <HomeIcon className="w-4 h-4 shrink-0" />
                  <span>Home</span>
                </NavLink>
                <NavLink
                  to="/stories"
                  onClick={() => setSidebarOpen(false)}
                  className={sidebarLinkClass}
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>Stories</span>
                </NavLink>
                <NavLink
                  to="/collections"
                  onClick={() => setSidebarOpen(false)}
                  className={sidebarLinkClass}
                >
                  <FolderKanban className="w-4 h-4 shrink-0" />
                  <span>Collections</span>
                </NavLink>
                <NavLink
                  to="/categories"
                  onClick={() => setSidebarOpen(false)}
                  className={sidebarLinkClass}
                >
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>Categories</span>
                </NavLink>
              </div>
            </div>

            <div className="pt-6 border-t border-slate-200 dark:border-[#1e2f52] text-xs text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  to="/about"
                  onClick={() => setSidebarOpen(false)}
                  className="hover:text-slate-950 dark:hover:text-white transition-colors"
                >
                  About
                </Link>
                <span aria-hidden="true">·</span>
                <Link
                  to="/contact"
                  onClick={() => setSidebarOpen(false)}
                  className="hover:text-slate-950 dark:hover:text-white transition-colors"
                >
                  Contact
                </Link>
                <span aria-hidden="true">·</span>
                <Link
                  to="/privacy-policy"
                  onClick={() => setSidebarOpen(false)}
                  className="hover:text-slate-950 dark:hover:text-white transition-colors"
                >
                  Privacy Policy
                </Link>
                <span aria-hidden="true">·</span>
                <Link
                  to="/terms-and-conditions"
                  onClick={() => setSidebarOpen(false)}
                  className="hover:text-slate-950 dark:hover:text-white transition-colors"
                >
                  Terms &amp; Conditions
                </Link>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Page Canvas */}
      <div className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <main className="w-full min-h-[60vh]">{children}</main>
      </div>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#0d1730] mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-3">
              <Link
                to="/"
                className="flex items-center gap-3 hover:opacity-90 transition-opacity"
              >
                <img
                  src="/assets/aistudio/Untitled_Design_62137426.png"
                  alt="Logo"
                  width={28}
                  height={28}
                  loading="lazy"
                  className="w-7 h-7 object-contain rounded bg-[#0a1124] p-0.5 border border-[#1e2f52]"
                />
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  walkathawa
                </span>
              </Link>
              <span className="text-xs text-slate-400 dark:text-slate-500" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                © 2026 All rights reserved.
              </span>
            </div>

            <nav
              aria-label="Footer Navigation"
              className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium"
            >
              <NavLink to="/" end className={footerLinkClass}>
                Home
              </NavLink>
              <NavLink to="/stories" className={footerLinkClass}>
                Stories
              </NavLink>
              <NavLink to="/collections" className={footerLinkClass}>
                Collections
              </NavLink>
              <NavLink to="/categories" className={footerLinkClass}>
                Categories
              </NavLink>
              <NavLink to="/about" className={footerLinkClass}>
                About
              </NavLink>
              <NavLink to="/contact" className={footerLinkClass}>
                Contact
              </NavLink>
              <NavLink to="/privacy-policy" className={footerLinkClass}>
                Privacy Policy
              </NavLink>
              <NavLink to="/terms-and-conditions" className={footerLinkClass}>
                Terms and Conditions
              </NavLink>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
