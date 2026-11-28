import React, { useMemo, useRef, useState } from 'react';
import {
  FileJson,
  Upload,
  Check,
  AlertTriangle,
  Download,
  X,
  GitBranch,
  Search,
  ChevronLeft,
  ChevronRight,
  StopCircle,
  Database,
} from 'lucide-react';
import {
  BulkDuplicateStrategy,
  BulkImportProgress,
  BulkImportResult,
  useApp,
} from '../context/AppContext';
import {
  buildSampleBulkJson,
  countStoryWords,
  DEFAULT_FALLBACK_COVER_IMAGE,
  MIN_STORY_WORDS,
  ParsedJsonStory,
  parseRawJsonText,
  parseStoriesJson,
  SkippedJsonItem,
} from '../lib/storyJsonParser';

interface LoadedJsonFile {
  name: string;
  sizeBytes: number;
  rawData: unknown;
}

const PREVIEW_PAGE_SIZE = 15;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BulkJsonUploader() {
  const {
    allPostsForAdmin,
    categories,
    collections,
    bulkImportPosts,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [loadedFiles, setLoadedFiles] = useState<LoadedJsonFile[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  // Import configuration options
  const [defaultCategory, setDefaultCategory] = useState('');
  const [defaultCollection, setDefaultCollection] = useState('');
  const [defaultCoverImage, setDefaultCoverImage] = useState(
    DEFAULT_FALLBACK_COVER_IMAGE
  );
  const [duplicateStrategy, setDuplicateStrategy] =
    useState<BulkDuplicateStrategy>('skip');
  const [publishOverride, setPublishOverride] = useState<
    'keep' | 'publish' | 'draft'
  >('keep');
  const [mirrorImagesToStorage, setMirrorImagesToStorage] = useState(false);
  const [minWordCount, setMinWordCount] = useState<number>(MIN_STORY_WORDS);

  // Preview table controls
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewPage, setPreviewPage] = useState(1);
  const [showSkippedDetails, setShowSkippedDetails] = useState(false);

  // Upload execution state
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<BulkImportProgress | null>(null);
  const [importResult, setImportResult] = useState<BulkImportResult | null>(
    null
  );
  const [importError, setImportError] = useState<string | null>(null);

  const existingSlugSet = useMemo(
    () => new Set(allPostsForAdmin.map((p) => p.slug.toLowerCase())),
    [allPostsForAdmin]
  );
  const existingTitleSet = useMemo(
    () => new Set(allPostsForAdmin.map((p) => p.title.trim().toLowerCase())),
    [allPostsForAdmin]
  );

  // Parse all loaded files dynamically when files or default options change
  const parsedSummary = useMemo(() => {
    if (loadedFiles.length === 0) return null;

    const allStories: ParsedJsonStory[] = [];
    const allSkipped: SkippedJsonItem[] = [];
    const allCats = new Set<string>();
    const allCols = new Set<string>();
    const formats = new Set<string>();
    let totalBranchesExpanded = 0;

    // Track slugs across multiple uploaded files in the same session
    const seenSlugsAcrossFiles = new Set<string>();

    for (const file of loadedFiles) {
      const res = parseStoriesJson(file.rawData, {
        defaultCategory,
        defaultCollection,
        defaultCoverImage,
        defaultPublished: publishOverride !== 'draft',
        existingSlugs: seenSlugsAcrossFiles,
        minWordCount,
      });

      formats.add(res.formatDetected);
      totalBranchesExpanded += res.totalBranchesExpanded;

      for (const s of res.stories) {
        seenSlugsAcrossFiles.add(s.slug);
        allStories.push({
          ...s,
          sourcePath:
            loadedFiles.length > 1 ? `${file.name}:${s.sourcePath}` : s.sourcePath,
        });
      }
      for (const sk of res.skipped) {
        allSkipped.push({
          ...sk,
          sourcePath:
            loadedFiles.length > 1 ? `${file.name}:${sk.sourcePath}` : sk.sourcePath,
        });
      }
      for (const c of res.detectedCategories) allCats.add(c);
      for (const c of res.detectedCollections) allCols.add(c);
    }

    let duplicateCount = 0;
    for (const s of allStories) {
      if (
        existingSlugSet.has(s.slug.toLowerCase()) ||
        existingTitleSet.has(s.title.trim().toLowerCase())
      ) {
        duplicateCount++;
      }
    }

    const totalSizeBytes = loadedFiles.reduce((sum, f) => sum + f.sizeBytes, 0);
    const storiesWithCustomImages = allStories.filter(
      (s) => s.hasCustomImage
    ).length;

    return {
      stories: allStories,
      skipped: allSkipped,
      detectedCategories: Array.from(allCats).sort(),
      detectedCollections: Array.from(allCols).sort(),
      totalBranchesExpanded,
      storiesWithCustomImages,
      duplicateCount,
      formatDetected: Array.from(formats).join(' + '),
      totalSizeBytes,
    };
  }, [
    loadedFiles,
    defaultCategory,
    defaultCollection,
    defaultCoverImage,
    publishOverride,
    minWordCount,
    existingSlugSet,
    existingTitleSet,
  ]);

  const filteredPreviewStories = useMemo(() => {
    if (!parsedSummary) return [];
    const q = previewSearch.trim().toLowerCase();
    if (!q) return parsedSummary.stories;
    return parsedSummary.stories.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.collection.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q)
    );
  }, [parsedSummary, previewSearch]);

  const totalPreviewPages = Math.max(
    1,
    Math.ceil(filteredPreviewStories.length / PREVIEW_PAGE_SIZE)
  );
  const safePreviewPage = Math.min(previewPage, totalPreviewPages);
  const previewSlice = filteredPreviewStories.slice(
    (safePreviewPage - 1) * PREVIEW_PAGE_SIZE,
    safePreviewPage * PREVIEW_PAGE_SIZE
  );

  const ingestFileList = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setParseError(null);
    setImportResult(null);
    setImportError(null);
    setProgress(null);
    setPreviewPage(1);

    const parsedFiles: LoadedJsonFile[] = [];
    const errors: string[] = [];

    for (const file of fileArray) {
      try {
        const text = await file.text();
        const rawData = parseRawJsonText(text);
        // Validate structure immediately so bad JSON files show a crisp error
        parseStoriesJson(rawData);
        parsedFiles.push({
          name: file.name,
          sizeBytes: file.size,
          rawData,
        });
      } catch (err) {
        errors.push(
          `${file.name}: ${
            err instanceof Error ? err.message : 'Unable to parse JSON file.'
          }`
        );
      }
    }

    if (parsedFiles.length > 0) {
      setLoadedFiles(parsedFiles);
    }
    if (errors.length > 0) {
      setParseError(errors.join(' | '));
    }
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (e.target.files && e.target.files.length > 0) {
      await ingestFileList(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (importing) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await ingestFileList(e.dataTransfer.files);
    }
  };

  const handleClearFiles = () => {
    if (importing) return;
    setLoadedFiles([]);
    setParseError(null);
    setImportResult(null);
    setImportError(null);
    setProgress(null);
    setPreviewSearch('');
    setPreviewPage(1);
  };

  const handleStartImport = async () => {
    if (!parsedSummary || parsedSummary.stories.length === 0 || importing) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setImporting(true);
    setImportError(null);
    setImportResult(null);

    try {
      const result = await bulkImportPosts(parsedSummary.stories, {
        duplicateStrategy,
        mirrorImagesToStorage,
        publishOverride,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });
      setImportResult(result);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Bulk upload to Firestore failed.'
      );
    } finally {
      setImporting(false);
      abortControllerRef.current = null;
    }
  };

  const handleCancelImport = () => {
    abortControllerRef.current?.abort();
  };

  const handleDownloadSample = () => {
    const json = buildSampleBulkJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-stories-with-branches.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAllStoriesJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      count: allPostsForAdmin.length,
      stories: allPostsForAdmin.map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        category: p.category,
        collection: p.collection,
        excerpt: p.excerpt,
        story: p.content,
        image: p.coverImage,
        images: p.images,
        published: p.published !== false,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `walkathawa-stories-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : 0;

  return (
    <section className="mb-8 p-6 rounded-2xl border border-slate-200 dark:border-[#1e2f52] bg-white dark:bg-[#111d38] space-y-5">
      {/* Header & File System Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-[#1e2f52]">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <FileJson className="w-5 h-5 text-blue-500 shrink-0" />
            <span>Bulk JSON Story File System (600+ Stories &amp; Branches)</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Upload one or more <code className="font-mono">.json</code> files containing hundreds or thousands of stories (with <code className="font-mono">title</code>, <code className="font-mono">image</code>, <code className="font-mono">story</code>/<code className="font-mono">content</code>, and nested <code className="font-mono">branches</code>/<code className="font-mono">parts</code>/<code className="font-mono">episodes</code>). Each story and branch is automatically uploaded to Firestore in safe chunks as an individual story document.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadSample}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Sample JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportAllStoriesJson}
            disabled={allPostsForAdmin.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1e2f52] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162544] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Export All ({allPostsForAdmin.length})</span>
          </button>
        </div>
      </div>

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!importing) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => {
          if (!importing) fileInputRef.current?.click();
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !importing) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={`relative rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
          importing
            ? 'opacity-60 cursor-not-allowed border-slate-300 dark:border-[#1e2f52] bg-slate-50/50 dark:bg-[#0a1124]/50'
            : dragActive
            ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30 cursor-pointer'
            : 'border-slate-300 dark:border-[#1e2f52] bg-slate-50 dark:bg-[#0a1124] hover:border-blue-400 cursor-pointer'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.ndjson,.jsonl,application/json"
          multiple
          disabled={importing}
          onChange={handleFileInputChange}
          className="sr-only"
        />
        <div className="flex flex-col items-center gap-2">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#162544] text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            Drop your JSON story file(s) here or click to browse
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
            Supports flat arrays <code className="font-mono">[&#123;title, image, story&#125;]</code>, wrapped objects <code className="font-mono">&#123;stories: [...]&#125;</code>, category maps, NDJSON, and nested <code className="font-mono">branches</code> / <code className="font-mono">parts</code> / <code className="font-mono">episodes</code> / <code className="font-mono">chapters</code>. Tested for 600+ stories per upload.
          </p>
        </div>
      </div>

      {/* Parse Error Alert */}
      {parseError && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{parseError}</span>
        </div>
      )}

      {/* Parsed Summary, Settings & Preview */}
      {parsedSummary && (
        <div className="space-y-5">
          {/* Loaded File Badges & Metrics */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {loadedFiles.map((f) => f.name).join(', ')}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatBytes(parsedSummary.totalSizeBytes)}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-blue-600 dark:text-blue-400 font-medium">
                  {parsedSummary.formatDetected}
                </span>
              </div>
              {!importing && (
                <button
                  type="button"
                  onClick={handleClearFiles}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-500 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear File</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              <div className="p-3 rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Individual Stories
                </p>
                <p className="text-lg font-bold text-slate-950 dark:text-white tabular-nums">
                  {parsedSummary.stories.length}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  JSON Images Found
                </p>
                <p
                  className={`text-lg font-bold tabular-nums ${
                    parsedSummary.storiesWithCustomImages > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {parsedSummary.storiesWithCustomImages} /{' '}
                  {parsedSummary.stories.length}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <GitBranch className="w-3 h-3 text-blue-500" />
                  <span>Branches Expanded</span>
                </p>
                <p className="text-lg font-bold text-slate-950 dark:text-white tabular-nums">
                  {parsedSummary.totalBranchesExpanded}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Categories / Collections
                </p>
                <p className="text-lg font-bold text-slate-950 dark:text-white tabular-nums">
                  {parsedSummary.detectedCategories.length} /{' '}
                  {parsedSummary.detectedCollections.length}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Already in Firestore
                </p>
                <p className="text-lg font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {parsedSummary.duplicateCount}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Skipped (Short / Invalid)
                </p>
                <p className="text-lg font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                  {parsedSummary.skipped.length}
                </p>
              </div>
            </div>

            {parsedSummary.skipped.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowSkippedDetails((v) => !v)}
                  className="text-xs text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  {showSkippedDetails
                    ? 'Hide skipped invalid items'
                    : `View ${parsedSummary.skipped.length} skipped invalid item(s)`}
                </button>
                {showSkippedDetails && (
                  <div className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-2.5 space-y-1 text-[11px] text-amber-800 dark:text-amber-200">
                    {parsedSummary.skipped.slice(0, 50).map((sk, idx) => (
                      <div key={idx} className="font-mono">
                        {sk.sourcePath}: {sk.reason}
                      </div>
                    ))}
                    {parsedSummary.skipped.length > 50 && (
                      <div>
                        ...and {parsedSummary.skipped.length - 50} more skipped entries.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Import Settings Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="bulk-default-category"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Fallback Category (when missing in JSON)
              </label>
              <input
                id="bulk-default-category"
                type="text"
                list="bulk-category-suggestions"
                disabled={importing}
                value={defaultCategory}
                onChange={(e) => setDefaultCategory(e.target.value)}
                placeholder="e.g. වෙනත් (optional)"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <datalist id="bulk-category-suggestions">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="bulk-default-collection"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Fallback Collection / Series (optional)
              </label>
              <input
                id="bulk-default-collection"
                type="text"
                list="bulk-collection-suggestions"
                disabled={importing}
                value={defaultCollection}
                onChange={(e) => setDefaultCollection(e.target.value)}
                placeholder="Leave blank to use JSON / parent branch"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <datalist id="bulk-collection-suggestions">
                {collections.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="bulk-default-cover"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Fallback Cover Image (when missing in JSON)
              </label>
              <input
                id="bulk-default-cover"
                type="text"
                disabled={importing}
                value={defaultCoverImage}
                onChange={(e) => setDefaultCoverImage(e.target.value)}
                placeholder={DEFAULT_FALLBACK_COVER_IMAGE}
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label
                htmlFor="bulk-duplicate-strategy"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                If Story Already Exists in Firestore
              </label>
              <select
                id="bulk-duplicate-strategy"
                disabled={importing}
                value={duplicateStrategy}
                onChange={(e) =>
                  setDuplicateStrategy(e.target.value as BulkDuplicateStrategy)
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="skip">Skip existing (Safe for resume)</option>
                <option value="overwrite">Overwrite / Update existing</option>
                <option value="create_new">Always create new copy</option>
              </select>
              {parsedSummary.duplicateCount > 0 &&
                duplicateStrategy === 'skip' && (
                  <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                    Tip: Choose &ldquo;Overwrite / Update existing&rdquo; to update images on already-uploaded stories.
                  </p>
                )}
            </div>

            <div>
              <label
                htmlFor="bulk-publish-mode"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Publish Status
              </label>
              <select
                id="bulk-publish-mode"
                disabled={importing}
                value={publishOverride}
                onChange={(e) =>
                  setPublishOverride(
                    e.target.value as 'keep' | 'publish' | 'draft'
                  )
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="keep">Use JSON value (default Published)</option>
                <option value="publish">Publish all immediately</option>
                <option value="draft">Save all as Drafts</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="bulk-min-words"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Min Word Count (Skip Short Stories)
              </label>
              <input
                id="bulk-min-words"
                type="number"
                min={0}
                max={10000}
                step={10}
                disabled={importing}
                value={minWordCount}
                onChange={(e) => {
                  const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                  setMinWordCount(val);
                  setPreviewPage(1);
                }}
                placeholder="100"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 tabular-nums"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Automatically skips stories with fewer than {minWordCount} words (0 = keep all).
              </p>
            </div>

            <div className="flex items-end">
              <label className="flex items-center gap-2.5 w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={importing}
                  checked={mirrorImagesToStorage}
                  onChange={(e) => setMirrorImagesToStorage(e.target.checked)}
                  className="rounded border-slate-300 dark:border-[#1e2f52]"
                />
                <span>
                  Mirror external images to R2 CDN{' '}
                  <span className="text-slate-400">(when R2 is configured)</span>
                </span>
              </label>
            </div>
          </div>

          {/* Searchable Paginated Preview Table */}
          {parsedSummary.stories.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-[#1e2f52] overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 dark:bg-[#0a1124] border-b border-slate-200 dark:border-[#1e2f52] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Preview ({filteredPreviewStories.length} of{' '}
                  {parsedSummary.stories.length} stories)
                </span>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={previewSearch}
                    onChange={(e) => {
                      setPreviewSearch(e.target.value);
                      setPreviewPage(1);
                    }}
                    placeholder="Filter preview stories..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#111d38] border border-slate-200 dark:border-[#1e2f52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 dark:bg-[#0d1730] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1e2f52]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">#</th>
                      <th className="py-2.5 px-3 font-medium">Story</th>
                      <th className="py-2.5 px-3 font-medium">Category</th>
                      <th className="py-2.5 px-3 font-medium">Collection / Branch</th>
                      <th className="py-2.5 px-3 font-medium">Words</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#1e2f52]">
                    {previewSlice.map((story) => {
                      const exists =
                        existingSlugSet.has(story.slug.toLowerCase()) ||
                        existingTitleSet.has(story.title.trim().toLowerCase());
                      return (
                        <tr
                          key={`${story.sourceIndex}-${story.slug}`}
                          className="hover:bg-slate-50/60 dark:hover:bg-[#162544]/40"
                        >
                          <td className="py-2 px-3 text-slate-400 tabular-nums">
                            {story.sourceIndex + 1}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-2.5 min-w-[200px] max-w-md">
                              <img
                                src={story.coverImage}
                                alt=""
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  if (!target.dataset.fallbackApplied) {
                                    target.dataset.fallbackApplied = '1';
                                    target.src = DEFAULT_FALLBACK_COVER_IMAGE;
                                  }
                                }}
                                title={
                                  story.hasCustomImage
                                    ? `JSON image (${story.images.length}): ${story.coverImage.slice(0, 120)}`
                                    : 'Using fallback cover image'
                                }
                                className={`w-9 h-7 rounded object-cover bg-[#0a1124] border shrink-0 ${
                                  story.hasCustomImage
                                    ? 'border-emerald-500/60'
                                    : 'border-slate-200 dark:border-[#1e2f52]'
                                }`}
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {story.title}
                                </p>
                                <p className="text-[11px] font-mono text-slate-400 truncate">
                                  /posts/{story.slug}
                                  {story.hasCustomImage && story.images.length > 1
                                    ? ` · ${story.images.length} images`
                                    : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {story.category || '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {story.collection || '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                            {countStoryWords(story.content).toLocaleString()}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {exists ? (
                              <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                {duplicateStrategy === 'skip'
                                  ? 'Exists (Skip)'
                                  : duplicateStrategy === 'overwrite'
                                  ? 'Exists (Update)'
                                  : 'Exists (New Copy)'}
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                Ready (New)
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {totalPreviewPages > 1 && (
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0a1124] border-t border-slate-200 dark:border-[#1e2f52] flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span className="tabular-nums">
                    Page {safePreviewPage} of {totalPreviewPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safePreviewPage <= 1}
                      onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] hover:bg-slate-100 dark:hover:bg-[#162544] disabled:opacity-40 cursor-pointer"
                      aria-label="Previous preview page"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={safePreviewPage >= totalPreviewPages}
                      onClick={() =>
                        setPreviewPage((p) => Math.min(totalPreviewPages, p + 1))
                      }
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e2f52] hover:bg-slate-100 dark:hover:bg-[#162544] disabled:opacity-40 cursor-pointer"
                      aria-label="Next preview page"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Live Upload Progress Bar */}
          {progress && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0a1124] border border-slate-200 dark:border-[#1e2f52] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-white truncate max-w-lg">
                  {progress.phase === 'preparing'
                    ? progress.currentTitle
                    : progress.phase === 'uploading'
                    ? `Uploading batch ${progress.currentBatch} of ${progress.totalBatches} — ${progress.currentTitle}`
                    : progress.phase === 'updating_taxonomy'
                    ? 'Syncing categories & collections...'
                    : progress.phase === 'cancelled'
                    ? 'Upload cancelled'
                    : 'Upload complete'}
                </span>
                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                  {progress.processed} / {progress.total} ({progressPct}%)
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-[#162544] overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  Uploaded: {progress.uploaded}
                </span>
                <span>Updated: {progress.updated}</span>
                <span>Skipped: {progress.skipped}</span>
                {progress.failed > 0 && (
                  <span className="text-red-600 dark:text-red-400 font-medium">
                    Failed: {progress.failed}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Import Error Banner */}
          {importError && (
            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}

          {/* Final Result Summary */}
          {importResult && (
            <div
              className={`p-4 rounded-xl border text-xs space-y-2 ${
                importResult.quotaExceeded || importResult.failed > 0
                  ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {importResult.quotaExceeded || importResult.failed > 0 ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <Check className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {importResult.cancelled
                    ? 'Bulk upload stopped early.'
                    : importResult.quotaExceeded
                    ? 'Firestore quota limit reached — partial upload saved.'
                    : 'Bulk upload finished!'}
                </span>
              </div>
              <p>
                Uploaded <strong>{importResult.uploaded}</strong> new individual
                stories, updated <strong>{importResult.updated}</strong>, skipped{' '}
                <strong>{importResult.skipped}</strong>, failed{' '}
                <strong>{importResult.failed}</strong>. Added{' '}
                <strong>{importResult.newCategoriesCount}</strong> new categories and{' '}
                <strong>{importResult.newCollectionsCount}</strong> new collections to
                Firestore.
              </p>
              {importResult.failures.length > 0 && (
                <div className="mt-2 max-h-36 overflow-y-auto rounded-lg bg-black/10 dark:bg-black/30 p-2.5 space-y-1 font-mono text-[11px]">
                  {importResult.failures.slice(0, 30).map((f, idx) => (
                    <div key={idx}>
                      [{f.sourcePath}] {f.title}: {f.reason}
                    </div>
                  ))}
                  {importResult.failures.length > 30 && (
                    <div>
                      ...and {importResult.failures.length - 30} more errors.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Primary Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-[#1e2f52]">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Uploads in Firestore <code className="font-mono">writeBatch</code> chunks (up to 75 stories or 3 MB per batch) with automatic retry and single-doc fallback.
            </p>
            <div className="flex items-center gap-2.5">
              {importing && (
                <button
                  type="button"
                  onClick={handleCancelImport}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg border border-red-300 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <StopCircle className="w-4 h-4" />
                  <span>Stop Upload</span>
                </button>
              )}
              <button
                type="button"
                disabled={importing || parsedSummary.stories.length === 0}
                onClick={handleStartImport}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#162544] dark:bg-blue-600 text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                <span>
                  {importing
                    ? `Uploading (${progressPct}%)...`
                    : `Upload ${parsedSummary.stories.length} Stories to Firestore`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
