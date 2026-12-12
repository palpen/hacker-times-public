import test from 'node:test';
import assert from 'node:assert/strict';
import {edit, enrich} from '../src/editorial.mjs';

const story = Object.freeze({
  id: 837, url: 'https://example.org/files', title: 'How to read files (2007)',
  headline: 'A guide to reading files', summarySource: 'article',
  summary: 'Here are three ways to read a file.', shortSummary: 'Here are three ways to read a file.',
});

test('keeps HN voices and avoids repeating the label and deck', () => {
  for (const kind of ['Ask HN', 'Launch HN', 'Show HN']) {
    const e = edit({...story, title: kind + ':I built a file reader', summary: 'I built a file reader.', shortSummary: ''});
    assert.equal(e.kind, kind);
    assert.equal(e.headline, 'I built a file reader');
    assert.equal(e.deck, '');
    assert.equal(e.context, '');
  }
  const e = edit(story);
  assert.equal(e.headline, 'A guide to reading files (2007)');
  assert.equal(e.published, null);
  assert.equal(e.deck, story.summary);
  assert.equal(e.context, '');
  assert.equal(e.thin, false);
});

test('longer context adds only the new part', () => {
  const copy = edit({...story, longSummary: story.summary + ' The examples use Python.'});
  assert.equal(copy.context, 'The examples use Python.');
  assert.equal(edit({...story, shortSummary: '', summary: 'More…'}).deck, '');
  assert.equal(edit({...story, summary: 'The supplied text does not give a date.'}).deck, '');
});

test('a weak description is never promoted to article evidence', () => {
  for (const summarySource of ['unavailable','publisher_feed','page_description','archived_summary']) {
    const e = edit({...story, summarySource});
    assert.equal(e.thin, true);
    if (summarySource === 'unavailable') {
      assert.equal(e.headline, story.title);
      assert.equal(e.deck, '');
    }
  }
});

test('hand edits stay tied to both URL and submission', () => {
  const sample = {...story, title: 'Cosmopolitan', id: 50860580, url: 'https://github.com/jart/cosmopolitan/releases/tag/5.0.0'};
  const e = edit(sample);
  assert.equal(e.manual, true);
  assert.equal(e.sourceUrl, sample.url);
  assert.equal(e.published, '2026-12-10T23:29:11Z');
  assert.match(e.headline, /SQLite/);
  assert.equal(edit({...sample, url: story.url}).manual, false);
  assert.equal(edit({...sample, id: 1}).manual, false);
  assert.equal(edit({...sample, summarySource: 'unavailable'}).manual, false);
});

test('only an approved, matching offline row can enrich a story', async () => {
  const DB = {
    prepare(sql) {
      assert.match(sql, /approved = 1/);
      return {bind(...args) {
        assert.deepEqual(args, [story.id, story.url, story.summary]);
        return {first: async () => ({
          article_published_at: '2007-02-03', article_updated_at: '2007-02-30',
          long_summary: 'This is additional detail.', correction: 'The examples use Python 2.',
        })};
      }};
    },
  };
  const result = await enrich(story, {DB});
  const edited = edit(result);
  assert.equal(edited.published, '2007-02-03');
  assert.equal(edited.updated, null);
  assert.equal(edited.context, 'This is additional detail.');
  assert.equal(edited.correction, 'The examples use Python 2.');
  assert.equal(await enrich(story, {}), story);
  assert.equal(await enrich(story, {DB: {prepare: () => {throw Error('no table');}}}), story);
});
