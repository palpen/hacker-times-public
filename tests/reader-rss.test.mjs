import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDocument, DomUtils } from 'htmlparser2';
import { rss } from '../lib/reader/rss.mjs';

const origin = 'https://paper.example.org';
const fixture = (name) =>
  JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
const published = fixture('published-seed');
const original = fixture('edition');
const elements = (node, name) => DomUtils.getElementsByTagName(name, node);
const text = (node, name) => DomUtils.textContent(elements(node, name)[0]);
const parse = (edition) => parseDocument(rss(origin, edition), { xmlMode: true });

test('RSS keeps permanent story URLs, source order and submission dates across layout versions', () => {
  for (const edition of [original, published]) {
    const doc = parse(edition);
    const channel = elements(doc, 'channel')[0];
    assert.equal(elements(doc, 'rss')[0].attribs.version, '2.0');
    assert.equal(text(channel, 'title'), 'Hacker Times');
    assert.equal(text(channel, 'link'), origin + '/');
    assert.equal(text(channel, 'lastBuildDate'), new Date(edition.generatedAt).toUTCString());
    const stories = edition.stories.filter((s) => s.placement !== 'discussion');
    const items = elements(doc, 'item');
    assert.equal(items.length, stories.length);
    for (const [index, s] of stories.entries()) {
      const item = items[index];
      const id = origin + '/story/' + s.id;
      assert.equal(text(item, 'link'), id);
      assert.equal(text(item, 'guid'), id);
      assert.equal(elements(item, 'guid')[0].attribs.isPermaLink, 'true');
      assert.equal(text(item, 'pubDate'), new Date(s.time * 1000).toUTCString());
    }
  }
});

test('RSS escapes XML labels and preserves plain text in HTML descriptions', () => {
  const [lead, top] = published.stories;
  const stories = [
    {
      ...lead,
      headline: 'An <unknown> & "escaped" headline',
      category: 'Arts & Culture',
      summarySource: 'article',
      shortSummary: 'The example uses <em>markup</em> & punctuation.',
    },
    {
      ...top,
      summarySource: 'unavailable',
      summary: '',
      shortSummary: '',
      publisher: 'News & Views',
      category: '',
    },
  ];
  const doc = parse({ ...published, stories });
  const [first, second] = elements(doc, 'item');
  assert.equal(text(first, 'title'), stories[0].headline);
  assert.equal(text(first, 'category'), stories[0].category);
  assert.equal(text(first, 'description'), 'The example uses &lt;em&gt;markup&lt;/em&gt; &amp; punctuation.');
  assert.equal(text(second, 'description'), 'News &amp; Views');
  assert.equal(text(second, 'category'), 'News');
});

test('RSS skips invalid IDs and non-front-page placements before the 40-item cap', () => {
  const story = published.stories[0];
  const stories = [
    { ...story, id: 0 },
    { ...story, id: '1' },
    { ...story, placement: 'section-only' },
    { ...story, placement: 'discussion' },
    ...Array.from({ length: 42 }, (_, i) => ({ ...story, id: i + 4, placement: 'section' })),
  ];
  const items = elements(parse({ ...published, stories }), 'item');
  assert.deepEqual(
    items.map((item) => text(item, 'link')),
    Array.from({ length: 40 }, (_, i) => origin + '/story/' + (i + 4)),
  );
  assert.equal(elements(parse({ ...published, stories: [] }), 'item').length, 0);
});
