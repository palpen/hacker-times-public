import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { cloudflareNode } from './fixtures/cloudflare-node.mjs';
import { edit, validApprovedEdit } from '../lib/reader/editorial.mjs';
import { approvedEdits } from '../lib/reader/approved-edits.mjs';
import * as view from '../lib/reader/views.mjs';

const story = Object.freeze({
  id: 837,
  url: 'https://example.org/files',
  title: 'How to read files (2007)',
  headline: 'A guide to reading files',
  summarySource: 'article',
  summary: 'Here are three ways to read a file.',
  shortSummary: 'Here are three ways to read a file.',
});

test('keeps HN voices and avoids repeating the label and deck', () => {
  for (const kind of ['Ask HN', 'Launch HN', 'Show HN']) {
    const e = edit({
      ...story,
      title: kind + ':I built a file reader',
      summary: 'I built a file reader.',
      shortSummary: '',
    });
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
  const copy = edit({ ...story, summary: story.summary + ' The examples use Python.' });
  assert.equal(copy.context, 'The examples use Python.');
  assert.equal(edit({ ...story, shortSummary: '', summary: 'More…' }).deck, '');
  assert.equal(edit({ ...story, summary: 'The supplied text does not give a date.' }).deck, '');
});

test('a weak description is never promoted to article evidence', () => {
  for (const summarySource of ['unavailable', 'publisher_feed', 'page_description', 'archived_summary']) {
    const e = edit({ ...story, summarySource });
    assert.equal(e.thin, true);
    if (summarySource === 'unavailable') {
      assert.equal(e.headline, story.title);
      assert.equal(e.deck, '');
    }
  }
});

test('hand edits stay tied to both URL and submission', () => {
  const sample = {
    ...story,
    title: 'Cosmopolitan',
    id: 50860580,
    url: 'https://github.com/jart/cosmopolitan/releases/tag/5.0.0',
  };
  const e = edit(sample);
  assert.equal(e.manual, true);
  assert.equal(e.sourceUrl, sample.url);
  assert.equal(e.published, '2026-12-10T23:29:11Z');
  assert.match(e.headline, /SQLite/);
  assert.equal(edit({ ...sample, url: story.url }).manual, false);
  assert.equal(edit({ ...sample, id: 1 }).manual, false);
  assert.equal(edit({ ...sample, summarySource: 'unavailable' }).manual, false);
});

const article = Object.freeze({
  ...story,
  publisher: 'Example',
  time: 1704110400,
  comments: 12,
  score: 76,
  category: 'Software',
});
const origin = 'https://hackertimes.ca';

test('legacy editions support stories without placement, short summary, source or image metadata', async () => {
  const legacy = { ...article };
  delete legacy.shortSummary;
  delete legacy.summarySource;
  const edition = {
    generatedAt: '2024-01-01T12:00:00.000Z',
    stories: [legacy],
    publicationVersion: 'original',
  };
  const page = view.page({
    url: new URL('/?date=2024-01-01', origin),
    origin,
    edition,
    body: view.home(edition, null),
  });
  const html = await page.text();
  const issue = JSON.parse(html.split('id="issue">')[1].split('</script>')[0]);
  assert.equal(page.headers.get('x-edition-version'), 'original');
  assert.equal(issue.timestamp, edition.generatedAt);
  assert.deepEqual(issue.front, [legacy.id]);
  assert.equal(issue.stories[0].comments, 12);
  assert.match(html, /id="footer"/);
  assert.match(html, /data-load-picks=""/);
  assert.match(html, /href="\/story\/837"/);
  assert.doesNotMatch(html, /undefined|Original site|\/art\/listening|<img /);
  const detail = view.storyPage(legacy, [], []);
  assert.ok(detail.includes(legacy.summary));
  assert.match(detail, /Date unavailable/);
  assert.doesNotMatch(detail, /undefined/);
  assert.doesNotMatch(view.about(), /separate archive|https:\/\/hackertimes.ca\//);
});

test('only production assets appear and only as the assigned story’s image', () => {
  const path = '/images/' + 'f'.repeat(64);
  for (const image of [path, origin + path]) {
    const html = view.item({ ...article, image, imageAlt: 'Blue & gold', imageCredit: 'A & B' }, 'lead');
    assert.ok(html.includes('src="' + path + '"'));
    assert.match(html, /alt="Blue &amp; gold"/);
    assert.match(html, /<figcaption>A &amp; B<\/figcaption>/);
    const illustrated = { ...article, image, imageKind: 'illustration' };
    assert.match(view.storyPage(illustrated, [], []), /<figcaption>AI illustration<\/figcaption>/);
    assert.doesNotMatch(view.item(illustrated, 'brief', { picture: true }), /<img /);
  }
  for (const image of [null, 'https://example.org' + path, '/images/short', path + '?img=2']) {
    const html = view.item({ ...article, image }, 'lead');
    assert.doesNotMatch(html, /<img /);
  }
});

test('headlines, source links, query strings and client data remain plain text', async () => {
  const title = '</script><strong>test</strong>';
  const value = {
    ...article,
    title,
    headline: title,
    url: 'javascript:alert(1)',
    publisher: '<strong>Paper</strong>',
  };
  const edition = { generatedAt: new Date().toISOString(), stories: [value] };
  const body = view.storyPage(value, [], []) + view.results(title, { offset: 0 }, [value]);
  const response = view.page({ url: new URL('/story/837', origin), origin, edition, body, title });
  const html = await response.text();
  assert.doesNotMatch(html, /href="javascript:|<strong>Paper|<strong>test/);
  assert.match(html, /&lt;strong&gt;Paper/);
  const issue = JSON.parse(html.split('id="issue">')[1].split('</script>')[0]);
  assert.equal(issue.stories[0].headline, title);
});

test('front page prioritizes supported stories and links a selected discussion to its replies', () => {
  const thin = { ...article, id: 5, summarySource: 'page_description', placement: 'lead' };
  const selected = { ...article, placement: 'top' };
  const other = { ...article, id: 6, placement: 'section-only' };
  const edition = { stories: [thin, selected, other] };
  const pick = {
    storyId: article.id,
    id: 901,
    text: 'A distinction worth making.',
    author: 'reader',
    replies: 22,
  };
  assert.equal(view.frontPageOrder(edition)[0], selected);
  const html = view.home(edition, [pick]);
  assert.match(html, /<h1><a class="headline" href="\/story\/837">/);
  assert.match(html, /<h2><a href="\/discussion">Trending Comments on Hacker News<\/a><\/h2>/);
  assert.match(html, /class="thread-size" href="\/story\/837\?thread=901#comments"/);
  assert.match(html, /<strong>22 replies<\/strong>/);
  assert.doesNotMatch(html, /href="\/story\/6"/);
  assert.equal(view.discussionBlock([{ ...pick, id: 'invalid' }], [article]), '');
  assert.match(view.home({ stories: [] }, []), /being prepared/);
});

test('the editorial illustration is attached to the assigned submission when a publisher photo is missing', () => {
  const lead = { ...article, id: 50857431, url: 'https://openai.com/index/introducing-gpt-6-3-astra/' };
  assert.match(view.item(lead, 'lead'), /listening\.webp[\s\S]*AI illustration/);
  assert.doesNotMatch(view.item({ ...lead, id: 123 }, 'lead'), /listening\.webp/);
  const image = '/images/' + 'a'.repeat(64);
  assert.doesNotMatch(view.item({ ...lead, image }, 'lead'), /listening\.webp/);
});

test('every shipped approval is complete, bounded and unique to its exact revision', () => {
  const keys = new Set();
  for (const row of approvedEdits) {
    assert.ok(validApprovedEdit(row), 'Review the approved edits list');
    const key = JSON.stringify([row.storyId, row.sourceUrl, row.inputSummary]);
    assert.ok(!keys.has(key), 'Keep a single approval per revision');
    keys.add(key);
  }
});

const reviewed = {
  storyId: article.id,
  sourceUrl: article.url,
  inputSummary: article.summary,
  approved: true,
  articlePublishedAt: '2007-02-03T23:59:00-05:00',
  articleUpdatedAt: '2007-03-01',
  longSummary: article.summary + ' The examples use Python.',
  correction: 'The book covers A & B. The example reads <code>.',
};

test('reject malformed approval fields instead of silently publishing a partial record', () => {
  assert.equal(validApprovedEdit(reviewed), true);
  assert.equal(
    validApprovedEdit({ ...reviewed, longSummary: 'x'.repeat(1800), correction: 'y'.repeat(600) }),
    true,
  );
  for (const invalid of [
    { storyId: 0 },
    { storyId: '837' },
    { sourceUrl: 'javascript:alert(1)' },
    { sourceUrl: 'https://user@example.org' },
    { inputSummary: null },
    { approved: 1 },
    { approved: false },
    { approved: undefined },
    { reason: 'Private report' },
    { correction: ' ' },
    { correction: 'x'.repeat(601) },
    { correction: 'Bad\u202etext' },
    { longSummary: 'Unfinished…' },
    { longSummary: 'x'.repeat(1801) },
    { longSummary: 12 },
    { articlePublishedAt: '2007-02-30' },
    { articlePublishedAt: '2007-01-11T24:00:00Z' },
    { articleUpdatedAt: '2006-12-31' },
    { articleUpdatedAt: '2007-02-03T22:00:00-05:00' },
    { articleUpdatedAt: '2999-12-31' },
  ]) {
    assert.equal(validApprovedEdit({ ...reviewed, ...invalid }), false, JSON.stringify(invalid));
  }
});

test('only reviewed copy for the exact stored revision reaches the Worker story page', async () => {
  // Substitute only the public list. No production records, database, or storage writes.
  const rows = [
    reviewed,
    { ...reviewed, storyId: 840, approved: false },
    { ...reviewed, storyId: 841, articleUpdatedAt: '2007-02-30' },
    { ...reviewed, storyId: 842 },
    { ...reviewed, storyId: 842, correction: 'Conflicting second edit.' },
  ];
  const bundle = await build({
    stdin: {
      contents:
        "export {default as worker} from './worker/production.ts'; export {edit} from './lib/reader/editorial.mjs';",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    plugins: [
      cloudflareNode,
      {
        name: 'approved-reader-copy-fixture',
        setup(b) {
          b.onLoad({ filter: /[/\\]approved-edits\.mjs$/ }, () => ({
            contents: 'export const approvedEdits = ' + JSON.stringify(rows),
            loader: 'js',
          }));
        },
      },
    ],
  });
  const { worker, edit: project } = await import(
    'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
  );
  const edition = { generatedAt: '2024-01-01T12:00:00.000Z', stories: [article] };
  const env = {
    NEWSROOM: {
      idFromName: (name) => name,
      get(name) {
        assert.equal(name, 'production-v1');
        return {
          fetch(request) {
            assert.equal(new URL(request.url).pathname, '/edition');
            return Response.json({ edition, version: 'e-' + 'a'.repeat(24) });
          },
        };
      },
    },
  };
  const get = (path) => worker.fetch(new Request(origin + path), env);
  const copy = project(article);
  assert.equal(copy.correction, reviewed.correction);
  assert.equal(copy.published, reviewed.articlePublishedAt);
  assert.equal(copy.context, 'The examples use Python.');
  const res = await get('/story/837');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Feb 3, 2007 · Updated Mar 1, 2007/);
  assert.match(html, /On Hacker News<\/dt><dd>Monday, January 1, 2024/);
  assert.match(html, /Correction<\/b> The book covers A &amp; B\. The example reads &lt;code&gt;\./);
  assert.match(html, /class="context">The examples use Python\./);
  assert.match(html, /method="post" action="\/api\/report"/);
  assert.match(html, /name="id" value="837"/);
  assert.deepEqual((await (await get('/api/edition')).json()).stories, [article]);
  for (const changed of [
    { id: 838 },
    { url: article.url + '/' },
    { summary: article.summary + ' ' },
    { summary: 'A newer summary.' },
    { id: 840 },
    { id: 841 },
    { id: 842 },
  ]) {
    const stale = { ...article, ...changed };
    const baseline = edit(stale);
    assert.deepEqual(project(stale), baseline);
    edition.stories = [stale];
    const page = await get('/story/' + stale.id);
    assert.equal(page.status, 200);
    assert.doesNotMatch(
      await page.text(),
      /The book covers|examples use Python|Conflicting second edit|Feb 3, 2007/,
    );
  }
  assert.equal(
    project({ ...article, id: 999, approved: true, correction: 'Private report' }).correction,
    '',
  );
});
