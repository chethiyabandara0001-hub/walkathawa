import React from 'react';
import { Link } from 'react-router-dom';

interface TermsSection {
  id: string;
  number: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

const TERMS_SECTIONS: TermsSection[] = [
  {
    id: 'acceptance-of-terms',
    number: '01.',
    title: 'Acceptance of Terms',
    paragraphs: [
      'By accessing or browsing walkathawa, you agree to be bound by these Terms and Conditions and our Privacy Policy. If you do not agree with any part of these terms, please discontinue use of the site.',
    ],
  },
  {
    id: 'eligibility-and-audience',
    number: '02.',
    title: 'Eligibility & Adult Audience Requirement',
    paragraphs: [
      'walkathawa publishes mature creative fiction intended strictly for adult readers. By entering and reading this website, you affirm that you are at least 18 years old or have reached the legal age of majority in your country or region, and that viewing adult literary content is lawful where you reside.',
    ],
  },
  {
    id: 'fictional-content-and-ip',
    number: '03.',
    title: 'Fictional Content & Intellectual Property',
    paragraphs: [
      'All stories, characters, names, and events presented on walkathawa are works of fiction. Any resemblance to real persons, living or deceased, or actual events is purely coincidental.',
      'Unless otherwise stated, the site layout, branding, editorial presentation, and original written works are protected under applicable copyright laws. You may read pages for personal, non-commercial use only and may not republish, scrape, mirror, or redistribute content without prior written permission.',
    ],
  },
  {
    id: 'acceptable-use',
    number: '04.',
    title: 'Acceptable Use',
    paragraphs: [
      'When accessing walkathawa, you agree to interact with the site lawfully and respectfully. The following activities are strictly prohibited:',
    ],
    bullets: [
      'Automated scraping, mass downloading, or unauthorized mirroring of pages or written works.',
      'Attempting to disrupt server availability, bypass technical safeguards, or probe site infrastructure.',
      'Submitting defamatory, unlawful, non-consensual, or infringing material through any contact or submission channel.',
      'Misrepresenting affiliation with walkathawa or impersonating authors, editors, or other individuals.',
    ],
  },
  {
    id: 'submissions-and-copyright',
    number: '05.',
    title: 'Submissions & Copyright Removal Procedure',
    paragraphs: [
      'Writers who submit original stories or editorial pitches warrant that their work is original and does not infringe any third-party copyright or legal rights.',
      'If you believe any material published on walkathawa infringes your copyright or requires urgent review, please send a detailed notice through our Contact page including the exact URL, a description of the copyrighted work, and valid contact details so we can review and act promptly.',
    ],
  },
  {
    id: 'disclaimers-and-liability',
    number: '06.',
    title: 'Disclaimers & Limitation of Liability',
    paragraphs: [
      'walkathawa is provided on an "as is" and "as available" basis without warranties of any kind, whether express or implied. While we strive to keep the publication fast and continuously accessible, we cannot guarantee uninterrupted service or error-free operation.',
      'To the fullest extent permitted by applicable law, walkathawa and its operators shall not be liable for any indirect, incidental, or consequential damages resulting from your access to or inability to access the site.',
    ],
  },
  {
    id: 'changes-to-terms',
    number: '07.',
    title: 'Updates to These Terms',
    paragraphs: [
      'We may revise these Terms and Conditions from time to time as the publication evolves. Changes take effect once posted on this page with an updated effective date. Continued use of walkathawa following updates signifies acceptance of the revised terms.',
    ],
  },
  {
    id: 'contact-information',
    number: '08.',
    title: 'Contact & Inquiries',
    paragraphs: [
      'If you have questions regarding these Terms and Conditions, copyright notices, or editorial guidelines, please reach out through our Contact page or email legal@walkathawa.com.',
    ],
  },
];

export function TermsAndConditionsPage() {
  const scrollToSection = (id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <article data-page="terms-and-conditions" className="py-6 sm:py-10">
      {/* Page Header */}
      <header className="pb-8 border-b border-slate-200 dark:border-[#1e2f52]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Terms and Conditions</span>
          <span aria-hidden="true">·</span>
          <span>Effective December 2026</span>
          <span aria-hidden="true">·</span>
          <span>walkathawa</span>
        </div>
        <h1 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white text-balance max-w-2xl">
          Terms and Conditions
        </h1>
        <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
          Please read these terms carefully before using walkathawa. They govern reader eligibility,
          intellectual property, acceptable use, and editorial submissions.
        </p>
      </header>

      {/* Two-Column Editorial Split */}
      <div className="mt-10 grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-10 lg:gap-16 items-start">
        {/* Sticky Table of Contents */}
        <aside aria-label="Terms Contents" className="lg:sticky lg:top-24">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Sections</h2>
          <nav className="mt-4 flex flex-col border-t border-slate-200 dark:border-[#1e2f52]">
            {TERMS_SECTIONS.map((section) => (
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
            Need clarification or a copyright review? Visit our{' '}
            <Link to="/contact" className="text-blue-600 dark:text-blue-400 hover:underline">
              Contact page
            </Link>
            .
          </p>
        </aside>

        {/* Terms Body */}
        <div className="max-w-2xl divide-y divide-slate-200 dark:divide-[#1e2f52]">
          {TERMS_SECTIONS.map((section) => (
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
              Related Policies
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Learn how walkathawa handles browsing preferences and inquiries in our{' '}
              <Link
                to="/privacy-policy"
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Privacy Policy
              </Link>{' '}
              or learn more about the publication on our{' '}
              <Link
                to="/about"
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                About page
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </article>
  );
}
