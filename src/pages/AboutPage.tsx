import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

const PUBLICATION_FACTS = [
  { label: 'Publication', value: 'walkathawa' },
  { label: 'Languages', value: 'Sinhala & English' },
  { label: 'Format', value: 'Short Fiction & Serialized Stories' },
  { label: 'Audience', value: 'Adult Readers (18+)' },
  { label: 'Reading Mode', value: 'Navy Dark & Crisp Light UI' },
  { label: 'Editorial Desk', value: 'editorial@walkathawa.com' },
];

const EDITORIAL_PRINCIPLES = [
  {
    index: '01.',
    title: 'Distraction-Free Reading',
    body: 'Every layout decision prioritizes clear typography, balanced line length, and comfortable contrast across both dark and light themes so readers can stay immersed from the first paragraph to the last.',
  },
  {
    index: '02.',
    title: 'Original Fiction & Curated Series',
    body: 'Stories published on walkathawa are works of creative fiction organized into dedicated collections and thematic categories for straightforward discovery and sequential chapter reading.',
  },
  {
    index: '03.',
    title: 'Respect for Authors & Rights',
    body: 'We value original writing and respond promptly to attribution inquiries, author requests, and copyright takedown notices submitted through our editorial contact channel.',
  },
  {
    index: '04.',
    title: 'Responsible Adult Readership',
    body: 'Content featured across the publication is intended strictly for mature readers who have reached the legal age of majority in their jurisdiction.',
  },
];

export function AboutPage() {
  return (
    <article data-page="about" className="py-6 sm:py-10">
      {/* Page Header */}
      <header className="pb-8 border-b border-slate-200 dark:border-[#1e2f52]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>About</span>
          <span aria-hidden="true">·</span>
          <span>Digital Publication</span>
          <span aria-hidden="true">·</span>
          <span>walkathawa</span>
        </div>
        <h1 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white text-balance max-w-2xl">
          An editorial home for contemporary Sinhala fiction and serialized storytelling.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
          walkathawa is built for readers who want a calm, fast, and thoughtfully structured
          reading space—bringing standalone short stories and multi-part series together without
          clutter.
        </p>
      </header>

      {/* Two-Column Editorial Split */}
      <div className="mt-10 grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-10 lg:gap-16 items-start">
        {/* Left Metadata Rail */}
        <aside aria-label="Publication Details" className="lg:sticky lg:top-24">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Publication Profile
          </h2>
          <dl className="mt-4 divide-y divide-slate-200 dark:divide-[#1e2f52] border-t border-b border-slate-200 dark:border-[#1e2f52]">
            {PUBLICATION_FACTS.map((item) => (
              <div key={item.label} className="py-3 flex flex-col gap-0.5">
                <dt className="text-xs text-slate-500 dark:text-slate-400">{item.label}</dt>
                <dd className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-6 flex flex-col gap-2 text-sm">
            <Link
              to="/contact"
              className="inline-flex items-center justify-between py-2 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <span>Contact the editorial desk</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
            <Link
              to="/privacy-policy"
              className="inline-flex items-center justify-between py-2 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <span>Read our Privacy Policy</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
            <Link
              to="/terms-and-conditions"
              className="inline-flex items-center justify-between py-2 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <span>Review Terms and Conditions</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        </aside>

        {/* Right Narrative Column */}
        <div className="max-w-2xl space-y-10">
          <section aria-labelledby="about-mission">
            <h2
              id="about-mission"
              className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white"
            >
              Our Mission
            </h2>
            <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
              <p>
                Reading long-form Sinhala stories online often means navigating crowded layouts,
                inconsistent typography, and broken chapter sequences. walkathawa was created to
                offer a cleaner alternative: a focused publication where stories are presented with
                proper Sinhala font rendering, predictable navigation, and clean categorization.
              </p>
              <p>
                Whether you are visiting for a brief standalone piece or following an ongoing
                multi-chapter series, the site is organized around simple structural pillars—Stories,
                Collections, and Categories—so every reader can move directly to the writing they
                care about.
              </p>
            </div>
          </section>

          <section
            aria-labelledby="about-principles"
            className="pt-8 border-t border-slate-200 dark:border-[#1e2f52]"
          >
            <h2
              id="about-principles"
              className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white"
            >
              Editorial Principles
            </h2>
            <div className="mt-6 divide-y divide-slate-200 dark:divide-[#1e2f52]">
              {EDITORIAL_PRINCIPLES.map((item) => (
                <div key={item.index} className="py-5 first:pt-0 last:pb-0">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    <span className="text-blue-600 dark:text-blue-400 mr-2 tabular-nums">
                      {item.index}
                    </span>
                    {item.title}
                  </h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section
            aria-labelledby="about-submissions"
            className="pt-8 border-t border-slate-200 dark:border-[#1e2f52]"
          >
            <h2
              id="about-submissions"
              className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white"
            >
              Reader Feedback &amp; Submissions
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
              We welcome original story pitches, correction requests, and general platform feedback.
              If you are a writer looking to share a new series or a reader with a question about
              published material, please reach out directly through our Contact page.
            </p>
            <div className="mt-6">
              <Link
                to="/contact"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:bg-[#1e325c] dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Get in Touch</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </article>
  );
}
