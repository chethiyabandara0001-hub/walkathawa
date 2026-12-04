import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, CheckCircle2, AlertCircle, Send } from 'lucide-react';

type InquiryTopic =
  | 'General Inquiry'
  | 'Story Submission'
  | 'Copyright & Removal Request'
  | 'Technical Feedback'
  | 'Privacy Request';

interface FormValues {
  name: string;
  email: string;
  topic: InquiryTopic;
  subject: string;
  message: string;
}

interface FormErrors {
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
}

const CONTACT_CHANNELS: { label: string; email: string; detail: string; topic: InquiryTopic }[] = [
  {
    label: 'Editorial Desk',
    email: 'editorial@walkathawa.com',
    detail: 'Story pitches, series updates, and publishing questions.',
    topic: 'Story Submission',
  },
  {
    label: 'General Support',
    email: 'support@walkathawa.com',
    detail: 'Reader assistance, navigation issues, and site feedback.',
    topic: 'General Inquiry',
  },
  {
    label: 'Copyright & Legal',
    email: 'legal@walkathawa.com',
    detail: 'DMCA takedown requests, attribution, and privacy inquiries.',
    topic: 'Copyright & Removal Request',
  },
];

const INITIAL_VALUES: FormValues = {
  name: '',
  email: '',
  topic: 'General Inquiry',
  subject: '',
  message: '',
};

export function ContactPage() {
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submittedRecord, setSubmittedRecord] = useState<FormValues | null>(null);

  const validate = (draft: FormValues): FormErrors => {
    const next: FormErrors = {};
    if (!draft.name.trim()) {
      next.name = 'Please enter your name.';
    }
    if (!draft.email.trim()) {
      next.email = 'Please enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
      next.email = 'Please enter a valid email address.';
    }
    if (!draft.subject.trim()) {
      next.subject = 'Please add a short subject line.';
    }
    if (draft.message.trim().length < 15) {
      next.message = 'Please include at least 15 characters so we can review your request.';
    }
    return next;
  };

  const handleChange = <K extends keyof FormValues>(field: K, value: FormValues[K]) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSelectChannel = (topic: InquiryTopic) => {
    setSubmittedRecord(null);
    setValues((prev) => ({ ...prev, topic }));
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const validationErrors = validate(values);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    setErrors({});
    setSubmittedRecord({
      ...values,
      name: values.name.trim(),
      email: values.email.trim(),
      subject: values.subject.trim(),
      message: values.message.trim(),
    });
  };

  const handleReset = () => {
    setValues(INITIAL_VALUES);
    setErrors({});
    setSubmittedRecord(null);
  };

  const mailtoHref = `mailto:support@walkathawa.com?subject=${encodeURIComponent(
    values.subject || `[${values.topic}] Inquiry`
  )}`;

  return (
    <article data-page="contact" className="py-6 sm:py-10">
      {/* Page Header */}
      <header className="pb-8 border-b border-slate-200 dark:border-[#1e2f52]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Contact</span>
          <span aria-hidden="true">·</span>
          <span>Response Time: 24–48 Hours</span>
          <span aria-hidden="true">·</span>
          <span>walkathawa</span>
        </div>
        <h1 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white text-balance max-w-2xl">
          Contact the walkathawa desk.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
          Reach out for story submissions, copyright or removal notices, privacy requests, or
          general reader feedback.
        </p>
      </header>

      {/* Two-Column Split: Channels + Interactive Form */}
      <div className="mt-10 grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-10 lg:gap-16 items-start">
        {/* Left Directory */}
        <aside aria-label="Direct Contact Channels" className="space-y-8">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Direct Departments
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Select a department to pre-fill the inquiry topic, or email directly.
            </p>
            <div className="mt-4 divide-y divide-slate-200 dark:divide-[#1e2f52] border-t border-b border-slate-200 dark:border-[#1e2f52]">
              {CONTACT_CHANNELS.map((channel) => {
                const isSelected = values.topic === channel.topic;
                return (
                  <div key={channel.email} className="py-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {channel.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSelectChannel(channel.topic)}
                        className={`text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {isSelected ? 'Selected' : 'Select topic'}
                      </button>
                    </div>
                    <a
                      href={`mailto:${channel.email}`}
                      className="mt-1 inline-flex items-center gap-1.5 text-sm text-blue-600 dark:text-blue-400 hover:underline break-all"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>{channel.email}</span>
                    </a>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {channel.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 space-y-2">
            <p className="font-semibold text-slate-900 dark:text-slate-200">
              Copyright &amp; Removal Notices
            </p>
            <p>
              For copyright or removal requests, please include the exact page URL, a description of
              the material in question, and proof of ownership or authorization.
            </p>
            <p className="pt-1">
              Review our{' '}
              <Link
                to="/privacy-policy"
                className="text-blue-600 dark:text-blue-400 hover:underline"
              >
                Privacy Policy
              </Link>{' '}
              and{' '}
              <Link
                to="/terms-and-conditions"
                className="text-blue-600 dark:text-blue-400 hover:underline"
              >
                Terms and Conditions
              </Link>{' '}
              for full details on how inquiries are handled.
            </p>
          </div>
        </aside>

        {/* Right Interactive Form */}
        <section aria-labelledby="contact-form-heading" className="max-w-2xl">
          <h2
            id="contact-form-heading"
            className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white"
          >
            Send a Message
          </h2>

          {submittedRecord ? (
            <div
              role="status"
              className="mt-6 p-6 rounded-xl bg-white dark:bg-[#0d1730] border border-slate-200 dark:border-[#1e2f52]"
            >
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                    Message prepared for review
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Thank you, {submittedRecord.name}. Your inquiry under{' '}
                    <span className="font-medium text-slate-900 dark:text-white">
                      {submittedRecord.topic}
                    </span>{' '}
                    has been recorded for this session. You can also send a direct copy using your
                    email app below.
                  </p>

                  <dl className="mt-5 divide-y divide-slate-200 dark:divide-[#1e2f52] border-t border-b border-slate-200 dark:border-[#1e2f52] text-sm">
                    <div className="py-2.5 flex justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Reply Email</dt>
                      <dd className="text-slate-900 dark:text-slate-100 font-medium text-right">
                        {submittedRecord.email}
                      </dd>
                    </div>
                    <div className="py-2.5 flex justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Subject</dt>
                      <dd className="text-slate-900 dark:text-slate-100 font-medium text-right">
                        {submittedRecord.subject}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <a
                      href={`mailto:support@walkathawa.com?subject=${encodeURIComponent(
                        `[${submittedRecord.topic}] ${submittedRecord.subject}`
                      )}&body=${encodeURIComponent(
                        `Name: ${submittedRecord.name}\nEmail: ${submittedRecord.email}\n\n${submittedRecord.message}`
                      )}`}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:bg-[#1e325c] dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Mail className="w-4 h-4" />
                      <span>Open in Email Client</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Send Another Message
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="contact-name"
                    className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5"
                  >
                    Your Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    value={values.name}
                    onChange={(e) => handleChange('name', e.target.value)}
                    placeholder="Enter your name"
                    autoComplete="name"
                    aria-invalid={Boolean(errors.name)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0d1730] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-colors"
                  />
                  {errors.name && (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{errors.name}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="contact-email"
                    className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5"
                  >
                    Email Address
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    value={values.email}
                    onChange={(e) => handleChange('email', e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0d1730] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-colors"
                  />
                  {errors.email && (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{errors.email}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="contact-topic"
                    className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5"
                  >
                    Inquiry Topic
                  </label>
                  <select
                    id="contact-topic"
                    value={values.topic}
                    onChange={(e) => handleChange('topic', e.target.value as InquiryTopic)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0d1730] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-colors"
                  >
                    <option value="General Inquiry">General Inquiry</option>
                    <option value="Story Submission">Story Submission</option>
                    <option value="Copyright & Removal Request">Copyright &amp; Removal Request</option>
                    <option value="Technical Feedback">Technical Feedback</option>
                    <option value="Privacy Request">Privacy Request</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="contact-subject"
                    className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5"
                  >
                    Subject
                  </label>
                  <input
                    id="contact-subject"
                    type="text"
                    value={values.subject}
                    onChange={(e) => handleChange('subject', e.target.value)}
                    placeholder="Brief summary of your message"
                    aria-invalid={Boolean(errors.subject)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0d1730] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-colors"
                  />
                  {errors.subject && (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{errors.subject}</span>
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="contact-message"
                  className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5"
                >
                  Message
                </label>
                <textarea
                  id="contact-message"
                  rows={6}
                  value={values.message}
                  onChange={(e) => handleChange('message', e.target.value)}
                  placeholder="Write your message, feedback, or request details..."
                  aria-invalid={Boolean(errors.message)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0d1730] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-colors resize-y"
                />
                {errors.message && (
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errors.message}</span>
                  </p>
                )}
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:bg-[#1e325c] dark:hover:bg-blue-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>Submit Inquiry</span>
                </button>

                <a
                  href={mailtoHref}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  Prefer email? Open mail client
                </a>
              </div>
            </form>
          )}
        </section>
      </div>
    </article>
  );
}
