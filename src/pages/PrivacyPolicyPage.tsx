import React from 'react';
import { Link } from 'react-router-dom';

interface PolicySection {
  id: string;
  number: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

const PRIVACY_SECTIONS: PolicySection[] = [
  {
    id: 'information-we-collect',
    number: '01.',
    title: 'Information We Collect',
    paragraphs: [
      'walkathawa is designed so that you can browse and read without creating an account. We minimize data collection and only process limited technical or voluntary details needed to operate the publication reliably.',
    ],
    bullets: [
      'Voluntary Communications: When you submit an inquiry or email our editorial, support, or legal desks, we receive the name, email address, and message details you choose to provide.',
      'Interface Preferences: Local browser settings such as your chosen light or dark reading theme may be stored locally on your device to keep your reading view consistent.',
      'Basic Technical Logs: Standard web server infrastructure may temporarily record technical request data (such as browser type, referring page, timestamps, and anonymized network diagnostics) to maintain security and uptime.',
    ],
  },
  {
    id: 'how-we-use-information',
    number: '02.',
    title: 'How We Use Information',
    paragraphs: [
      'Any information collected or submitted is used strictly to support reading performance, respond to reader or author correspondence, and safeguard the site against abuse or unauthorized automated traffic.',
      'We do not sell, rent, or trade your personal contact details to data brokers or unrelated marketing parties.',
    ],
  },
  {
    id: 'cookies-and-storage',
    number: '03.',
    title: 'Cookies & Local Browser Storage',
    paragraphs: [
      'walkathawa relies primarily on essential, lightweight browser storage for visual preferences and site functionality. You may clear or disable cookies and local storage at any time through your browser settings.',
      'Disabling browser storage will not prevent you from reading pages, though visual preferences such as theme selection may reset between visits.',
    ],
  },
  {
    id: 'third-party-services',
    number: '04.',
    title: 'Third-Party Infrastructure & External Links',
    paragraphs: [
      'To deliver fonts and fast static page hosting, your browser may fetch technical assets from trusted infrastructure providers (such as web font delivery networks or content delivery edges). Those providers process standard HTTP request headers under their own privacy policies.',
      'Pages may occasionally reference external websites. walkathawa is not responsible for the content or privacy practices of external sites once you leave our domain.',
    ],
  },
  {
    id: 'data-retention-and-security',
    number: '05.',
    title: 'Data Retention & Security',
    paragraphs: [
      'Direct correspondence sent to our editorial or legal addresses is retained only as long as needed to resolve your inquiry, fulfill copyright or legal obligations, or maintain editorial records.',
      'We apply standard transport encryption (HTTPS) and reasonable administrative precautions to protect communications, while noting that no internet transmission method is completely immune to risk.',
    ],
  },
  {
    id: 'audience-and-minors',
    number: '06.',
    title: 'Adult Audience Notice',
    paragraphs: [
      'walkathawa is intended exclusively for adult readers aged 18 or older (or the legal age of majority in their jurisdiction). We do not knowingly collect personal information from minors. If you believe a minor has submitted contact details to us, please notify us immediately so we can delete that record.',
    ],
  },
  {
    id: 'your-rights-and-contact',
    number: '07.',
    title: 'Your Rights & Policy Updates',
    paragraphs: [
      'You may request access to, correction of, or deletion of any personal inquiry details you have previously shared with walkathawa. We may update this Privacy Policy periodically to reflect operational or legal changes; the effective date at the top of this page indicates the most recent revision.',
    ],
  },
];

export function PrivacyPolicyPage() {
  const scrollToSection = (id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <article data-page="privacy-policy" className="py-6 sm:py-10">
      {/* Page Header */}
      <header className="pb-8 border-b border-slate-200 dark:border-[#1e2f52]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Privacy Policy</span>
          <span aria-hidden="true">·</span>
          <span>Effective December 2026</span>
          <span aria-hidden="true">·</span>
          <span>walkathawa</span>
        </div>
        <h1 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white text-balance max-w-2xl">
          Privacy Policy
        </h1>
        <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
          This Privacy Policy explains what limited information walkathawa collects, how it is
          used, and the choices available to readers and contributors.
        </p>
      </header>

      {/* Two-Column Editorial Split */}
      <div className="mt-10 grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-10 lg:gap-16 items-start">
        {/* Sticky Table of Contents */}
        <aside aria-label="Policy Contents" className="lg:sticky lg:top-24">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">On This Page</h2>
          <nav className="mt-4 flex flex-col border-t border-slate-200 dark:border-[#1e2f52]">
            {PRIVACY_SECTIONS.map((section) => (
              <button
                key={section.id}
                type="button"
                onClick={() => scrollToSection(section.id)}
                className="text-left py-2.5 border-b border-slate-200 dark:border-[#1e2f52] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
              >
                <span className="tabular-nums text-slate-400 dark:text-slate-500 mr-2">
                  {section.number}
                </span>
                {section.title}
              </button>
            ))}
          </nav>

          <p className="mt-6 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Questions about privacy? Submit a request on our{' '}
            <Link to="/contact" className="text-blue-600 dark:text-blue-400 hover:underline">
              Contact page
            </Link>
            .
          </p>
        </aside>

        {/* Policy Body */}
        <div className="max-w-2xl divide-y divide-slate-200 dark:divide-[#1e2f52]">
          {PRIVACY_SECTIONS.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="py-8 first:pt-0 scroll-mt-24"
            >
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
                <span className="text-blue-600 dark:text-blue-400 mr-2 tabular-nums">
                  {section.number}
                </span>
                {section.title}
              </h2>
              <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                {section.paragraphs.map((paragraph, idx) => (
                  <p key={idx}>{paragraph}</p>
                ))}
                {section.bullets && (
                  <ul className="space-y-3 pl-5 list-disc marker:text-slate-400 dark:marker:text-slate-500">
                    {section.bullets.map((bullet, idx) => (
                      <li key={idx}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ))}

          <section className="pt-8">
            <h2 className="text-base font-semibold text-slate-950 dark:text-white">
              Related Documentation
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              For rules governing site usage, intellectual property, and content guidelines, please
              review our{' '}
              <Link
                to="/terms-and-conditions"
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Terms and Conditions
              </Link>{' '}
              or reach out directly via{' '}
              <Link
                to="/contact"
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Contact
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </article>
  );
}
