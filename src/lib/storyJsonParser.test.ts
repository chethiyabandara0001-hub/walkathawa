import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSampleBulkJson,
  countStoryWords,
  DEFAULT_FALLBACK_COVER_IMAGE,
  MIN_STORY_WORDS,
  parseStoriesJson,
  sanitizeFirestoreDocId,
} from './storyJsonParser.ts';
import { VALIDATION_LIMITS } from '../types.ts';

test('parseStoriesJson handles 650+ stories including nested branches with unique valid Firestore IDs and fallback images', () => {
  const rawStories: any[] = [];

  // 200 standalone stories (some missing images or categories)
  for (let i = 1; i <= 200; i++) {
    rawStories.push({
      title: `සිංහල කතාව ${i}`,
      image: i % 5 === 0 ? '' : `http://cdn.example.com/img-${i}.jpg`,
      story: `මෙය ${i} වන කතාවේ සම්පූර්ණ විස්තරයයි.\n\nදෙවන ඡේදය.`,
      category: i % 2 === 0 ? 'වයිෆ් හෝ GF' : 'අක්කා මල්ලි',
    });
  }

  // 150 parent series each with 3 nested branches = 450 branched stories (total = 650 stories)
  for (let s = 1; s <= 150; s++) {
    rawStories.push({
      title: `Series Branch ${s}`,
      image: `https://cdn.example.com/series-${s}.webp`,
      category: 'පවුලේ කතා',
      branches: [
        {
          title: `Series Branch ${s} - Part 1`,
          story: `Part 1 content for series ${s}.`,
        },
        {
          title: `Series Branch ${s} - Part 2`,
          story: `Part 2 content for series ${s}.`,
        },
        {
          title: `Series Branch ${s} - Part 3`,
          image: `https://cdn.example.com/series-${s}-p3.webp`,
          story: `Part 3 content for series ${s}.`,
        },
      ],
    });
  }

  const result = parseStoriesJson(JSON.stringify({ stories: rawStories }));

  assert.equal(result.stories.length, 650);
  assert.equal(result.totalBranchesExpanded, 450);
  assert.equal(result.skipped.length, 0);

  const uniqueSlugs = new Set<string>();
  for (const story of result.stories) {
    assert.ok(story.title.length > 0 && story.title.length <= VALIDATION_LIMITS.POST_TITLE_MAX);
    assert.ok(story.content.length > 0 && story.content.length <= VALIDATION_LIMITS.POST_CONTENT_MAX);
    assert.ok(!uniqueSlugs.has(story.slug), `Duplicate slug generated: ${story.slug}`);
    uniqueSlugs.add(story.slug);

    const docId = sanitizeFirestoreDocId(story.slug);
    assert.match(docId, VALIDATION_LIMITS.ID_REGEX, `Invalid Firestore docId: ${docId}`);

    // Verify firestore.rules isValidStoryImages() guarantees
    assert.ok(story.coverImage.length >= 1 && story.coverImage.length <= 750000);
    assert.ok(story.images.length >= 1 && story.images.length <= 20);
    assert.ok(!story.coverImage.startsWith('http://'), 'HTTP image URLs must be upgraded to HTTPS');
  }

  // Check fallback cover image applied when image was blank
  const missingImageStory = result.stories[4]; // i = 5
  assert.equal(missingImageStory.coverImage, DEFAULT_FALLBACK_COVER_IMAGE);

  // Check branch inheritance (parent image, category, and parent title as collection)
  const firstBranch = result.stories[200];
  assert.equal(firstBranch.title, 'Series Branch 1 - Part 1');
  assert.equal(firstBranch.category, 'පවුලේ කතා');
  assert.equal(firstBranch.collection, 'Series Branch 1');
  assert.equal(firstBranch.coverImage, 'https://cdn.example.com/series-1.webp');
});

test('parseStoriesJson supports category-map objects, NDJSON, and sample JSON template', () => {
  // 1. Sample template
  const sampleRes = parseStoriesJson(buildSampleBulkJson());
  assert.equal(sampleRes.stories.length, 3);
  assert.equal(sampleRes.totalBranchesExpanded, 2);

  // 2. Category-grouped object map
  const mapInput = {
    'අම්ම පුතා': [
      { title: 'Map Story 1', image: 'https://example.com/1.jpg', story: 'Body 1' },
      { title: 'Invalid Missing Body' },
    ],
    'නැන්දා': [
      { title: 'Map Story 2', story: 'Body 2' },
    ],
  };
  const mapRes = parseStoriesJson(mapInput);
  assert.equal(mapRes.stories.length, 2);
  assert.equal(mapRes.skipped.length, 1);
  assert.equal(mapRes.stories[0].category, 'අම්ම පුතා');
  assert.equal(mapRes.stories[1].category, 'නැන්දා');

  // 3. NDJSON (one story per line)
  const ndjson = [
    JSON.stringify({ title: 'Line 1', story: 'Line 1 body', image: 'https://example.com/a.jpg' }),
    JSON.stringify({ title: 'Line 2', story: 'Line 2 body', image: 'https://example.com/b.jpg' }),
  ].join('\n');
  const ndjsonRes = parseStoriesJson(ndjson);
  assert.equal(ndjsonRes.stories.length, 2);
});

test('parseStoriesJson seamlessly parses WordPress-style archive JSON with ISO published timestamps', () => {
  const archivePayload = {
    source: 'https://archive.example.com/',
    stories: [
      {
        id: '101',
        title: 'සිංහල ආදර කතාව 1',
        slug: 'sinhala-adara-kathawa-1',
        category: 'වයිෆ් හෝ GF',
        image: 'https://cdn.example.com/story-101.jpg',
        content: 'පළමු ඡේදය මෙහි ඇත.\n\nදෙවන ඡේදය මෙහි ඇත.',
        published: '2026-11-10T08:00:00.000Z',
      },
      {
        id: '102',
        title: 'සිංහල ආදර කතාව 2',
        slug: 'sinhala-adara-kathawa-2',
        category: 'අම්ම පුතා',
        image: 'https://cdn.example.com/story-102.webp',
        content: 'තෙවන ඡේදය මෙහි ඇත.\n\nසිව්වන ඡේදය මෙහි ඇත.',
        published: '2026-11-11T09:30:00.000Z',
      },
    ],
  };

  const result = parseStoriesJson(JSON.stringify(archivePayload));

  assert.equal(result.stories.length, 2);
  assert.equal(result.storiesWithCustomImages, 2);
  for (const s of result.stories) {
    assert.equal(s.published, true, 'ISO timestamp in "published" field must mark story as published');
    assert.ok(s.coverImage.startsWith('https://') || s.coverImage.startsWith('/'));
    assert.ok(s.category.length > 0 && s.category.toLowerCase() !== 'all');
  }
});

test('parseStoriesJson extracts images from diverse JSON keys, nested objects, relative URLs, inline HTML/Markdown, and inherits parent images into branches', () => {
  const diversePayload = {
    source: 'https://stories.example.com/',
    stories: [
      {
        title: 'Snake case image_url',
        image_url: '//cdn.example.com/snake.jpg',
        story: 'Body for snake_case image_url.',
      },
      {
        title: 'CamelCase featuredImage object',
        featuredImage: { secure_url: 'https:\\/\\/cdn.example.com\\/featured.webp' },
        story: 'Body for featuredImage object.',
      },
      {
        title: 'WordPress embedded media',
        _embedded: {
          'wp:featuredmedia': [
            { source_url: 'https://wp.example.com/wp-content/uploads/wp-hero.jpg' },
          ],
        },
        story: 'Body for WordPress embedded media.',
      },
      {
        title: 'Relative path resolved via root source',
        thumbnail_url: '/wp-content/uploads/2026/rel-thumb.jpg',
        story: 'Body for relative path.',
      },
      {
        title: 'Inline HTML image fallback',
        content: '<p>Intro</p><img data-src="https://img.example.com/inline-html.png" alt="pic" />',
      },
      {
        title: 'Inline Markdown image fallback',
        content: 'First paragraph\n\n![cover](www.example.com/md-cover.jpg)',
      },
      {
        title: 'Parent with image_url and child branches',
        image_url: 'https://cdn.example.com/parent-branch.jpg',
        parts: [
          {
            title: 'Child Part 1',
            story: 'Inherits parent image_url.',
          },
          {
            title: 'Child Part 2',
            cover: { url: 'https://cdn.example.com/child-override.jpg' },
            story: 'Overrides with nested cover.url.',
          },
        ],
      },
    ],
  };

  const res = parseStoriesJson(diversePayload);
  assert.equal(res.stories.length, 8);
  assert.equal(res.storiesWithCustomImages, 8);

  assert.equal(res.stories[0].coverImage, 'https://cdn.example.com/snake.jpg');
  assert.equal(res.stories[1].coverImage, 'https://cdn.example.com/featured.webp');
  assert.equal(res.stories[2].coverImage, 'https://wp.example.com/wp-content/uploads/wp-hero.jpg');
  assert.equal(res.stories[3].coverImage, 'https://stories.example.com/wp-content/uploads/2026/rel-thumb.jpg');
  assert.equal(res.stories[4].coverImage, 'https://img.example.com/inline-html.png');
  assert.equal(res.stories[5].coverImage, 'https://www.example.com/md-cover.jpg');
  assert.equal(res.stories[6].coverImage, 'https://cdn.example.com/parent-branch.jpg');
  assert.equal(res.stories[7].coverImage, 'https://cdn.example.com/child-override.jpg');
  for (const s of res.stories) {
    assert.equal(s.hasCustomImage, true);
  }
});

test('countStoryWords and parseStoriesJson minWordCount accurately skip stories under 100 words', () => {
  assert.equal(MIN_STORY_WORDS, 100);
  assert.equal(countStoryWords(''), 0);
  assert.equal(countStoryWords('<p>සිංහල වල් කතාව</p>   <br/>  දෙවන ඡේදය'), 5);

  const longSinhalaBody = Array.from({ length: 105 }, (_, i) => `වචනය${i + 1}`).join(' ');
  const shortSinhalaBody = Array.from({ length: 42 }, (_, i) => `කෙටි${i + 1}`).join(' ');
  const borderlineBody = Array.from({ length: 99 }, (_, i) => `වචන${i + 1}`).join(' ');
  const exact100Body = Array.from({ length: 100 }, (_, i) => `සිංහල${i + 1}`).join(' ');

  const res = parseStoriesJson(
    {
      stories: [
        { title: 'Short Story', story: shortSinhalaBody, category: 'වෙනත්' },
        { title: 'Borderline 99 Words', story: borderlineBody, category: 'වෙනත්' },
        { title: 'Exact 100 Words', story: exact100Body, category: 'වෙනත්' },
        { title: 'Long Story 105 Words', story: longSinhalaBody, category: 'වෙනත්' },
      ],
    },
    { minWordCount: MIN_STORY_WORDS }
  );

  assert.equal(res.stories.length, 2);
  assert.equal(res.skipped.length, 2);
  assert.equal(res.stories[0].title, 'Exact 100 Words');
  assert.equal(res.stories[1].title, 'Long Story 105 Words');
  assert.match(res.skipped[0].reason, /42 words < 100 words min/);
  assert.match(res.skipped[1].reason, /99 words < 100 words min/);
});

test('parseStoriesJson and resolveEffectiveStoryTitle replace generic "Part 1" titles with the actual story name', () => {
  const payload = {
    stories: [
      {
        title: 'අම්මාගේ ආදරය',
        category: 'අම්ම පුතා',
        parts: [
          {
            title: 'Part 1',
            story: 'Single-part story body inside a parts array.',
          },
        ],
      },
      {
        title: 'ගෙදර රහස',
        category: 'පවුලේ අන් අය සමග',
        parts: [
          {
            title: 'Part 1',
            story: 'First episode body.',
          },
          {
            title: 'Part 2',
            story: 'Second episode body.',
          },
        ],
      },
      {
        title: 'Part 1',
        story_name: 'නැන්දාගේ ගෙදර',
        story: 'Flat story with story_name and generic Part 1 title.',
      },
    ],
  };

  const res = parseStoriesJson(payload);
  assert.equal(res.stories.length, 4);
  // Single-part nested story uses the story name directly instead of "Part 1"
  assert.equal(res.stories[0].title, 'අම්මාගේ ආදරය');
  assert.ok(!res.stories[0].slug.startsWith('part-1'), `Expected story-name slug, got ${res.stories[0].slug}`);
  // Multi-part nested story prepends the story name to each part
  assert.equal(res.stories[1].title, 'ගෙදර රහස — Part 1');
  assert.equal(res.stories[2].title, 'ගෙදර රහස — Part 2');
  // Flat story with story_name + Part 1 combines them
  assert.equal(res.stories[3].title, 'නැන්දාගේ ගෙදර — Part 1');
});



