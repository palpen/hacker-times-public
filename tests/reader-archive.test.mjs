import test from 'node:test';
import { memorySql } from './fixtures/reader-storage.mjs';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { cloudflareNode } from './fixtures/cloudflare-node.mjs';

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export {Newsroom} from './lib/production/newsroom';
      export {readBlob, writeBlob} from './lib/production/storage';
      export {ReaderArchive} from './lib/reader/archive';
    `,
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
  plugins: [cloudflareNode],
});
const { Newsroom, readBlob, writeBlob, ReaderArchive } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

class Store {
  data = new Map();
  sql = memorySql();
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
      return await this.sql.transaction(() => run(this));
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
    const archives = Object.fromEntries(
      Object.entries({ ...root.archives, [edition.editionDate]: version })
        .sort(([a], [b]) => b.localeCompare(a))
        .slice(0, 31),
    );
    if (!legacy) await new ReaderArchive(tx.sql).publish(tx, root, publication, archives);
    await writeBlob(tx, 'root', {
      ...root,
      version,
      generatedAt: edition.generatedAt,
      previous: root.version,
      archives,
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
      await new ReaderArchive(tx.sql).publish(tx, await readBlob(tx, 'root'), pending, {});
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
  assert.deepEqual(await restarted('reader-search'), [
    { ...newer, dates: [prior] },
    { ...story(1), dates: [prior] },
  ]);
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
    [7, 6, 5],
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

test('the first publish retains unread legacy stories, prior copies and the latest daily front page', async () => {
  const storage = new Store();
  await start(storage);
  const older = issue(1, today, [story(10)]);
  older.edition.generatedAt = today + 'T09:00:00.000Z';
  const last = issue(2, today, [story(11), story(12)]);
  await save(storage, older, true);
  await save(storage, last, true);
  const current = issue(3, today, [story(12, { comments: 90 }), story(13)]);
  current.edition.generatedAt = today + 'T13:00:00.000Z';
  await save(storage, current);
  const restart = await start(storage);
  assert.deepEqual(await restart('edition', { date: today, reader: true }), current);
  assert.deepEqual(
    (await restart('reader-search')).map((s) => [s.id, s.comments]),
    [
      [13, 5],
      [12, 90],
      [11, 5],
      [10, 5],
    ],
  );
  assert.deepEqual(await restart('reader-story', { id: 10 }), story(10));
});

test('an unread date rolling off the 31-day API still has a working edition, article and dated search', async () => {
  const storage = new Store();
  await start(storage);
  const first = issue(1, '2026-01-01', [story(101)]);
  await save(storage, first, true);
  for (let i = 2; i <= 31; i++) {
    await save(storage, issue(i, '2026-01-' + String(i).padStart(2, '0'), [story(100 + i)]), true);
  }
  await save(storage, issue(32, '2026-02-01', [story(132)]));
  const restart = await start(storage);
  const day = first.edition.editionDate;
  assert.equal((await restart('archive')).dates.length, 31);
  assert.equal((await restart('archive', { reader: true })).dates.at(-1), day);
  assert.deepEqual(await restart('edition', { date: day, reader: true }), first);
  assert.deepEqual(await restart('reader-story', { id: 101 }), story(101));
  assert.deepEqual(await restart('reader-search', { options: { from: day, to: day } }), [
    { ...story(101), dates: [day] },
  ]);
  assert.equal((await restart('reader-search')).length, 32);
});

test('the reviewed history only loads against its public version and survives replacement and expiry', async () => {
  const storage = new Store();
  const call = await start(storage);
  const day = '2026-12-12';
  const ids = [50855832, 50861575, 50861405, 50862310];
  await save(
    storage,
    issue(1, '2026-12-11', [
      story(50856923, {
        comments: 123,
        title: 'Dark Mode for HN (Request)',
        url: 'https://news.ycombinator.com/item?id=50856923',
      }),
    ]),
    true,
  );
  const anchor = issue(2, day, [story(88)]);
  anchor.version = 'e-6489ac832577499d12546456';
  anchor.edition.generatedAt = '2026-12-12T05:01:42.406Z';
  // Neither an empty archive nor an unreferenced blob allows a reader to
  // import stories from a newer day.
  await writeBlob(storage, 'version/' + anchor.version, anchor);
  assert.deepEqual(await call('reader-stories', { ids }), []);
  await save(storage, anchor, true);
  const replacement = issue(3, day, [story(90)]);
  await save(storage, replacement, true);
  const current = issue(4, day, [story(91)]);
  await save(storage, current);
  for (let i = 1; i <= 31; i++) {
    const date = new Date(Date.parse(day) + i * 86400000).toISOString().slice(0, 10);
    await save(storage, issue(4 + i, date, [story(100 + i)]));
  }
  const restart = await start(storage);
  assert.equal((await restart('archive')).dates.includes(day), false);
  assert.deepEqual(
    (await restart('reader-stories', { ids })).map((s) => s.id),
    ids,
  );
  const search = (q, options) => restart('reader-search', { q, options });
  for (const [q, id] of [
    ['NGINX Gateway', 50855832],
    ['Intentd-Java', 50861575],
  ]) {
    const [hit] = await search(q);
    assert.equal(hit.id, id);
    assert.deepEqual(hit.dates, [day]);
    assert.equal((await restart('reader-story', { id })).url, hit.url);
  }
  const [dark] = await search('Dark Mode for HN');
  assert.equal(dark.comments, 125);
  assert.deepEqual(dark.dates, [day, '2026-12-11']);
  assert.equal((await search('Dark Mode for HN', { from: day, to: day }))[0].id, 50856923);
  assert.equal((await restart('reader-story', { id: 88 })).id, 88);
  assert.equal((await restart('edition', { date: day, reader: true })).version, current.version);
});

test('a different publication on the same date does not authorize the migration', async () => {
  const storage = new Store();
  const call = await start(storage);
  await save(storage, issue(1, '2026-12-12', [story(1)]), true);
  assert.equal(await call('reader-story', { id: 50855832 }), null);
  assert.deepEqual(await call('reader-search', { q: 'Intentd-Java' }), []);
});

test('redeploy fills same-day gaps left by a rollback even when that date was indexed', async () => {
  const storage = new Store();
  await start(storage);
  const day = '2026-12-13';
  const first = issue(1, day, [story(1)]);
  const during = issue(2, day, [story(2), story(3)]);
  const last = issue(3, day, [story(3, { comments: 99 })]);
  first.edition.generatedAt = day + 'T10:00:00.000Z';
  during.edition.generatedAt = day + 'T11:00:00.000Z';
  during.edition.discussionHighlights = { basePublicationVersion: first.version };
  last.edition.discussionHighlights = { basePublicationVersion: during.version };
  await save(storage, first);
  // The previous Worker updates publication pointers without a reader index.
  await save(storage, during, true);
  await save(storage, last, true);
  const restarted = await start(storage);
  storage.reads.length = 0;
  assert.deepEqual(await restarted('reader-story', { id: 2 }), story(2));
  assert.ok(!storage.reads.includes('version/' + first.version + '/count'));
  assert.deepEqual(
    (await restarted('reader-search')).map((s) => [s.id, s.comments]),
    [[3, 99], [2, 5], [1, 5]],
  );
  assert.equal((await restarted('edition', { date: day, reader: true })).version, last.version);
});

test('archive section filters enforce Games-only scope and versioned Games evidence', async () => {
  const storage = new Store();
  const call = await start(storage);
  await save(storage, issue(1, today, [
    story(1, { gamesTopicVersion: 1, gamesOnly: true, topics: ['Games', 'Technology'] }),
    story(2, { gamesTopicVersion: 1, category: 'Games', topics: [] }),
    story(3, { gamesTopicVersion: 1 }),
    story(4, { category: 'Games', topics: [] }),
  ]));
  const ids = async (category) => (await call('reader-search', { options: { category } })).map(s => s.id);
  assert.deepEqual(await ids('Software'), [3]);
  assert.deepEqual(await ids('Technology'), []);
  assert.deepEqual(await ids('Games'), [4, 3, 1]);
  assert.deepEqual(await ids(''), [4, 3, 2, 1]);
});

test('delayed rollout restores reviewed dates already outside the API window without reviving arbitrary blobs', async () => {
  const storage = new Store();
  const call = await start(storage);
  const oldest = issue(1, '2026-11-12', [story(151)]);
  oldest.version = 'e-80f06cfa23502b50396f8344';
  const anchor = issue(2, '2026-12-12', [story(152)]);
  anchor.version = 'e-6489ac832577499d12546456';
  anchor.edition.generatedAt = '2026-12-12T05:01:42.406Z';
  const orphan = issue(3, '2026-11-22', [story(153)]);
  for (const item of [oldest, anchor, orphan]) await writeBlob(storage, 'version/' + item.version, item);
  const current = issue(4, '2027-01-22', [story(154)]);
  await save(storage, current, true);
  const before = await call('root');
  assert.deepEqual((await call('archive')).dates, ['2027-01-22']);
  assert.deepEqual((await call('archive', { reader: true })).dates, [
    '2027-01-22',
    '2026-12-12',
    '2026-11-12',
  ]);
  assert.deepEqual(await call('edition', { date: '2026-11-12', reader: true }), oldest);
  assert.deepEqual(await call('reader-story', { id: 151 }), story(151));
  assert.equal(await call('reader-story', { id: 153 }), null);
  assert.equal((await call('reader-story', { id: 50855832 })).id, 50855832);
  assert.deepEqual(await call('root'), before);
});

test('the transition follows committed same-day versions and stops at a date boundary', async () => {
  const storage = new Store();
  const call = await start(storage);
  const day = '2026-12-13';
  const boundary = issue(1, '2026-12-12', [story(41)]);
  const first = issue(2, day, [story(42), story(44, { comments: 40 })]);
  const next = issue(3, day, [story(43)]);
  const last = issue(4, day, [story(44, { comments: 60 })]);
  first.edition.generatedAt = day + 'T09:00:00.000Z';
  next.edition.generatedAt = day + 'T10:00:00.000Z';
  first.edition.discussionHighlights = { basePublicationVersion: boundary.version };
  next.edition.discussionHighlights = { basePublicationVersion: first.version };
  last.edition.discussionHighlights = { basePublicationVersion: next.version };
  await writeBlob(storage, 'version/' + boundary.version, boundary);
  for (const item of [first, next, last]) await save(storage, item, true);
  const found = await call('reader-search');
  assert.deepEqual(
    found.map((s) => s.id),
    [44, 43, 42],
  );
  assert.equal(found[0].comments, 60);
});
