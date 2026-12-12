import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { cloudflareNode } from './fixtures/cloudflare-node.mjs';

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export {Newsroom} from './lib/production/newsroom';
      export {readBlob, writeBlob} from './lib/production/storage';
      export {indexPublication} from './lib/reader/archive';
    `,
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
  plugins: [cloudflareNode],
});
const { Newsroom, readBlob, writeBlob, indexPublication } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

class Store {
  data = new Map();
  reads = [];
  async get(key) {
    this.reads.push(key);
    return structuredClone(this.data.get(key));
  }
  async put(key, value) {
    this.data.set(key, structuredClone(value));
  }
  async delete(key) {
    return this.data.delete(key);
  }
  async transaction(run) {
    const before = new Map(this.data);
    try {
      return await run(this);
    } catch (err) {
      this.data = before;
      throw err;
    }
  }
}

async function start(storage) {
  let ready;
  const newsroom = new Newsroom({
    storage,
    blockConcurrencyWhile(run) {
      ready = run();
    },
  });
  await ready;
  return async (op, args = {}) => {
    const result = await newsroom.fetch(
      new Request('https://newsroom.internal/' + op, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      }),
    );
    const body = await result.json();
    assert.equal(result.status, 200, JSON.stringify(body));
    return body;
  };
}

const story = (id, extra = {}) => ({
  id,
  title: 'A project from the archive',
  headline: 'A fictional project',
  summary: 'A sample report on the project.',
  shortSummary: 'A sample report on the project.',
  publisher: 'The Gazette',
  category: 'Software',
  topics: ['Games'],
  summarySource: 'article',
  url: 'https://news.example/' + id,
  score: 14,
  comments: 5,
  time: 1751000000 + id,
  ...extra,
});

function issue(revision, day, stories) {
  return {
    version: 'e-' + revision.toString(16).padStart(24, '0'),
    edition: { generatedAt: day + 'T12:00:00.000Z', editionDate: day, stories },
    html: 'x'.repeat(100_000),
    leadEvidence: 'private evidence',
  };
}

const today = '2026-04-02',
  prior = '2026-04-01';
async function save(storage, publication, legacy = false) {
  await storage.transaction(async (tx) => {
    const root = await readBlob(tx, 'root');
    const { version, edition } = publication;
    await writeBlob(tx, 'version/' + version, publication);
    if (!legacy) await indexPublication(tx, publication);
    await writeBlob(tx, 'root', {
      ...root,
      version,
      archives: { ...root.archives, [edition.editionDate]: version },
    });
  });
}

test('only committed stories resolve, even after same-day replacement or cold restart', async () => {
  const storage = new Store();
  const call = await start(storage);
  const first = issue(1, prior, [story(1), story(2)]);
  await save(storage, first);
  await storage.put('stage/' + first.edition.generatedAt + '/3', { story: story(3) });
  const pending = issue(2, today, [story(3)]);
  await assert.rejects(
    storage.transaction(async (tx) => {
      await indexPublication(tx, pending);
      throw Error('publication rolled back');
    }),
    /rolled back/,
  );
  await writeBlob(storage, 'version/' + pending.version, pending);
  assert.equal(await call('reader-story', { id: 3 }), null);
  assert.equal(await call('reader-story', { id: '1' }), null);
  assert.deepEqual(await call('reader-search', { q: 'private evidence' }), []);
  const newer = story(2, { comments: 18 });
  await save(storage, issue(3, prior, [newer]));
  const restarted = await start(storage);
  storage.reads.length = 0;
  assert.deepEqual(await restarted('reader-story', { id: 1 }), story(1));
  assert.deepEqual(await restarted('reader-story', { id: 2 }), newer);
  assert.equal(
    storage.reads.some((key) => key.startsWith('version/')),
    false,
  );
  assert.deepEqual(await restarted('reader-stories', { ids: [2, 3, 1, 2] }), [newer, story(1)]);
  assert.deepEqual(await restarted('reader-stories', { ids: Array(13).fill(2) }), []);
  assert.deepEqual(await restarted('reader-search'), [{ ...newer, dates: [prior] }]);
});

test('old archives lazily project stories once and misses never reload all the HTML', async () => {
  const storage = new Store();
  const call = await start(storage);
  const old = issue(1, prior, [story(5)]);
  await save(storage, old, true);
  await save(storage, issue(2, today, [story(6)]), true);
  const before = await call('root');
  assert.equal(await call('reader-story', { id: 999 }), null);
  assert.deepEqual(await call('root'), before);
  assert.deepEqual(await readBlob(storage, 'version/' + old.version), old);
  const cold = await start(storage);
  storage.reads.length = 0;
  assert.equal(await cold('reader-story', { id: 998 }), null);
  assert.equal(
    storage.reads.some((k) => k.startsWith('version/') || (k.endsWith('/0') && !k.startsWith('root/'))),
    false,
  );
  assert.deepEqual(await cold('reader-story', { id: 5 }), story(5));
  assert.equal((await cold('reader-search', { q: 'project' })).length, 2);
  assert.equal(
    storage.reads.some((k) => k.startsWith('version/')),
    false,
  );
  await save(storage, issue(3, today, [story(7)]));
  assert.deepEqual(
    (await cold('reader-search')).map((s) => s.id),
    [7, 5],
  );
  await writeBlob(storage, 'root', { ...before, archives: {} });
  assert.deepEqual(await (await start(storage))('reader-story', { id: 5 }), story(5));
});

test('search groups links by canonical URL and filters dates, topic and exact community labels', async () => {
  const storage = new Store();
  const call = await start(storage);
  const first = story(10, {
    title: 'Show HN: The Café',
    url: 'http://www.cafe.example/post/?utm_source=test',
  });
  const second = { ...first, id: 20, url: 'https://cafe.example/post#fragment', comments: 41 };
  const unrelated = story(11, { headline: 'Report shows progress in technology' });
  await save(storage, issue(1, prior, [first]));
  await save(storage, issue(2, today, [second, unrelated]));
  const search = (q, options) => call('reader-search', { q, options });
  const grouped = [{ ...second, dates: [today, prior] }];
  assert.deepEqual(await search('Show HN'), grouped);
  assert.deepEqual(await search('SHOW HN: cafe'), grouped);
  assert.deepEqual(await search('cafe.example', { category: 'Games' }), grouped);
  assert.deepEqual(await search('café', { category: 'Business' }), []);
  assert.deepEqual(await search('café', { from: prior, to: prior }), [{ ...first, dates: [prior] }]);
  assert.deepEqual(await search('café', { from: '2026-02-30' }), []);
  assert.deepEqual(await search('', { from: today, to: prior }), []);
  const all = await search('gazette');
  assert.equal(all.length, 2);
  assert.deepEqual(await search('gazette', { offset: 1, limit: 1 }), all.slice(1, 2));
  assert.deepEqual(await search('', { limit: 0 }), []);
});
