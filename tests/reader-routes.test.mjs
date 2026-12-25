import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { cloudflareNode } from './fixtures/cloudflare-node.mjs';

const bundle = await build({
  entryPoints: ['worker/production.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [cloudflareNode],
});
const { default: worker } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const edition = JSON.parse(readFileSync('data/published-seed.json'));
const origin = 'https://reader.example';
const version = 'e-' + 'a'.repeat(24);
const stories = edition.stories;
const archiveDate = '2023-12-31';
const archivedStory = { ...stories[0], id: 77000001, placement: 'lead' };
const archivedDesk = { ...stories[1], id: 77000002, placement: 'section', category: 'Technology' };
const story = stories[0].id;
const commentId = (id) => id + 10000;
const byId = (id) => stories.find((s) => s.id === id);

// Exercise the same Worker as the scheduled release. The fictional namespace
// permits only read operations and never serves the pre-redesign HTML.
const env = {
  LIVE_FETCH_ENABLED: 'true',
  NEWSROOM: {
    idFromName: (name) => name,
    get(name) {
      assert.equal(name, 'production-v1');
      return {
        async fetch(request) {
          const args = await request.json();
          switch (new URL(request.url).pathname) {
            case '/archive':
              return Response.json({ dates: [archiveDate] });
            case '/edition':
              if (args.date === archiveDate) {
                return Response.json({ version, edition: { ...edition, stories: [archivedStory, archivedDesk] } });
              }
              return Response.json({ version, edition, html: 'old template' });
            case '/reader-story':
              return Response.json(byId(args.id) ?? null);
            case '/reader-stories':
              return Response.json(args.ids.map(byId).filter(Boolean));
            default:
              throw Error('Unexpected operation');
          }
        },
      };
    },
  },
};
const get = (path, opts) => worker.fetch(new Request(origin + path, opts), env);
const indexed = (id, parent_id, story_id, children = []) => ({
  id,
  parent_id,
  story_id,
  type: 'comment',
  created_at_i: 1700000000,
  author: 'person' + id,
  text: 'Why would saving a smaller file make the browser load so much faster than before?',
  children,
});

test('desk links keep the selected edition without pinning the current front page', async () => {
  const saved = await (await get('/?date=' + archiveDate + '&extra=ignored')).text();
  const heading = /class="section-heading"><a href="([^"]+)">Technology<\/a>/;
  const href = saved.match(heading)?.[1];
  assert.equal(href, '/section/technology?date=' + archiveDate);
  const desk = await (await get(href)).text();
  assert.ok(desk.includes(`data-save="${archivedDesk.id}"`));
  for (const html of [saved, desk]) {
    for (const [, link] of html.matchAll(/href="(\/section\/[^"]+)"/g)) {
      assert.ok(link.endsWith('?date=' + archiveDate), link);
    }
  }
  const current = await (await get('/')).text();
  assert.equal(current.match(heading)?.[1], '/section/technology');
  assert.doesNotMatch(current, /href="\/section\/[^"]+\?/);
});

test('archive bookmarks have story data even for picks absent from the current edition', async () => {
  const html = await (await get('/archive')).text();
  assert.ok(html.includes(`data-save="${archivedStory.id}"`));
  const issue = JSON.parse(html.match(/id="issue">([^<]+)</)[1]);
  assert.ok(issue.stories.find((s) => s.id === archivedStory.id)?.headline);
  assert.ok(!issue.front.includes(archivedStory.id));
});

test('the front page and discussion desk link highlighted comments to their exact local branches', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    seen.push(url);
    const id = Number(url.split('/').at(-1)),
      root = commentId(id);
    const replies = Array.from({ length: 22 }, (_, i) => indexed(root + i + 1, root, id));
    return Response.json({ type: 'story', id, children: [indexed(root, id, id, replies)] });
  });
  const head = await get('/', { method: 'HEAD' });
  assert.equal(head.headers.get('x-edition-version'), version);
  assert.equal(await head.text(), '');
  const cold = await (await get('/')).text();
  assert.match(cold, /data-load-picks=""/);
  assert.equal(seen.length, 0);
  const { body } = await (await get('/api/exchanges')).json();
  assert.equal(body.match(/class="pick"/g).length, 3);
  assert.equal(seen.length, 10);
  assert.ok(seen.every((url) => url.startsWith('https://hn.algolia.com/api/v1/items/')));
  const id = Number(body.match(/href="\/story\/(\d+)"/)[1]);
  const thread = '/story/' + id + '?thread=' + commentId(id) + '#comments';
  for (const path of ['/', '/discussion', '/story/' + id]) {
    const html = await (await get(path)).text();
    assert.doesNotMatch(
      html,
      /More discussions|How we choose comments|replies to replies|participants|Read thread on HN|old template/,
    );
    if (path === '/') assert.match(html, /<a href="\/discussion">Trending Comments on Hacker News<\/a>/);
    assert.ok(html.includes('class="thread-size" href="' + thread + '"'), path);
    assert.match(html, /<strong>22 replies<\/strong>/);
    const cards = [...html.matchAll(/<article class="pick">([\s\S]*?)<\/article>/g)];
    assert.ok(cards.length);
    for (const [, card] of cards) assert.doesNotMatch(card, /target="_blank"|news\.ycombinator\.com/);
  }
  assert.equal(seen.length, 10);
});

test('each selected thread refreshes before the response, with fresh counts and a local return link', async (t) => {
  const root = commentId(story);
  let revision = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.cache, 'no-store');
    const id = parseInt(url.split('/').at(-1), 10);
    if (url.includes('algolia'))
      return Response.json(indexed(root, story, story, [indexed(31, root, story, [indexed(32, 31, story)])]));
    if (id === story) return Response.json({ id, type: 'story', kids: [root], descendants: 600 });
    if (id === root)
      return Response.json({
        id,
        type: 'comment',
        parent: story,
        by: 'person' + root,
        time: 1000,
        kids: [31],
        text: 'Opening ' + ++revision + ' &lt;script&gt;',
      });
    return Response.json(null);
  });
  const visit = (id) => get('/story/' + story + '?thread=' + id + '#comments');
  for (const n of [1, 2]) {
    const response = await visit(root);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const html = await response.text();
    const comments = html.split('<section id="comments"')[1].split('</section>')[0];
    assert.ok(comments.includes('Opening ' + n + ' &lt;script&gt;'));
    assert.ok(comments.includes('2 replies to person' + root));
    assert.match(comments, /id="comment-31"[\s\S]+<details>[\s\S]+id="comment-32"/);
    assert.ok(comments.includes('href="/story/' + story + '#comments">All 600 comments'));
    assert.doesNotMatch(comments, /news.ycombinator.com|Loading discussion/);
  }
  assert.match(await (await visit(31)).text(), /thread is unavailable/);
  assert.equal((await visit('bad')).status, 404);
});

test('only published stories can trigger comment requests and the live switch is respected', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    seen.push(url);
    return Response.json({ id: story, type: 'story', descendants: 42, kids: [] });
  });
  const url = '/api/counts?details=1&ids=' + story + ',0,' + story + ',abc,1111';
  const counts = await (await get(url)).json();
  assert.deepEqual(Object.keys(counts), [String(story)]);
  assert.equal(counts[story].comments, 42);
  assert.equal((await get('/api/discussion/1111')).status, 404);
  assert.equal((await get('/story/1111?thread=12')).status, 404);
  for (const path of [url, '/api/discussion/' + story, '/api/exchanges']) {
    const response = await worker.fetch(new Request(origin + path), { ...env, LIVE_FETCH_ENABLED: 'false' });
    assert.equal(response.status, 503);
  }
  assert.deepEqual(seen, ['https://hacker-news.firebaseio.com/v0/item/' + story + '.json']);
});

test('retired shortcuts redirect once and reader-only requests cannot write to the publisher', async () => {
  for (const path of [
    '/developing-news',
    '/developing-news/s-abcdef',
    '/catch-up',
    '/briefing/evening',
    '/feed/sunday.xml',
  ]) {
    const response = await get(path);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), path.startsWith('/feed/') ? '/feed.xml' : '/');
  }
  const post = {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams({ id: story, reason: 'Test report' }),
  };
  assert.equal((await get('/api/report', post)).status, 503);
  assert.equal((await get('/api/edition', post)).status, 405);
  assert.equal((await get('/admin', post)).status, 404);
});

test('old shared query and section links keep their filters on the new site', async () => {
  for (const [link, destination] of [
    ['/?section=Software', '/section/software'],
    ['/?section=ai&date=2026-12-10', '/section/ai?date=2026-12-10'],
    [
      '/?section=Technology&q=Cloud+%26+AI&date=2026-12-12',
      '/search?q=Cloud+%26+AI&category=Technology&from=2026-12-12&to=2026-12-12',
    ],
    ['/?section=//outside.example&q=a%23b', '/search?q=a%23b'],
  ]) {
    const response = await get(link);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), destination);
  }
  assert.equal((await get('/?section=//outside.example')).status, 200);
});

test('missing articles offer a route home and keep HTTP 404', async () => {
  const result = await get('/story/1111');
  assert.equal(result.status, 404);
  assert.match(await result.text(), /<h1>Page not found<\/h1>.*href="\/">Return to the front page/);
  assert.equal(await (await get('/story/1111', { method: 'HEAD' })).text(), '');
  assert.equal((await get('/api/discussion/1111')).status, 404);
});

test('topic pages honor Games-only scope, explicit evidence and the ranked Games limit', async () => {
  const game = (id, changes = {}) => ({
    ...stories[0], id, category: 'Software', gamesTopicVersion: 1,
    topics: ['Games'], editorialScore: id, placement: 'section-only', ...changes,
  });
  const sample = {
    ...edition,
    stories: [
      game(1, { gamesOnly: true, editorialScore: 100 }),
      game(2, { category: 'Games', topics: [], editorialScore: 200 }),
      ...Array.from({ length: 16 }, (_, i) => game(i + 3)),
    ],
  };
  const sections = async (topic) => {
    const response = await worker.fetch(new Request(origin + '/section/' + topic), {
      NEWSROOM: {
        idFromName: (name) => name,
        get: () => ({ fetch: () => Response.json({ edition: sample, version }) }),
      },
    });
    assert.equal(response.status, 200);
    return [...(await response.text()).matchAll(/data-story="(\d+)"/g)].map(m => Number(m[1]));
  };
  const software = await sections('software');
  assert.equal(software.length, 16);
  assert.ok(!software.includes(1));
  const games = await sections('games');
  assert.equal(games.length, 16);
  assert.ok(games.includes(1));
  assert.ok(!games.includes(2));
  assert.ok(!games.includes(3));
});
