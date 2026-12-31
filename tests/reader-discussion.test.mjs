import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discussion, highlights } from '../lib/reader/discussion.mjs';

const story = { id: 670, title: 'Show HN: Self-hosted interpreter', comments: 12 };
const child = (id, parent = 670, changes = {}) => ({
  id,
  parent_id: parent,
  story_id: 670,
  type: 'comment',
  created_at_i: id + 10000,
  author: 'reader' + id,
  text: 'Could the interpreter also work in a browser?',
  children: [],
  ...changes,
});
function source(n = 12) {
  const children = Array.from({ length: n }, (_, i) => child(i + 701));
  if (n)
    children[0].children = [
      child(811, 701, {
        author: 'maker',
        text: 'Yes! I implemented an <i>adapter</i> that doesn&#x27;t require a server.',
      }),
      child(812, 701),
      child(813, 701),
    ];
  const data = {
    index: { id: 670, type: 'story', author: 'maker', children },
    670: { id: 670, type: 'story', by: 'maker', kids: children.map((c) => c.id).reverse(), descendants: n + 3 },
  };
  for (const row of children.flatMap((c) => [c, ...c.children])) {
    data[row.id] = {
      id: row.id, type: 'comment', parent: row.parent_id, by: row.author,
      time: row.created_at_i, text: row.text, kids: row.children.map((c) => c.id),
    };
  }
  if (n) data[701].kids = [813, 811, 812];
  const urls = [];
  async function fetcher(url) {
    urls.push(url);
    const key = url.includes('algolia') ? 'index' : url.split('/').pop().split('.')[0];
    return data[key] ? Response.json(data[key]) : new Response(null, { status: 503 });
  }
  return { data, urls, fetcher };
}

test('ranked honors server order, caches both sources, paginates without duplicates', async () => {
  const { urls, fetcher } = source();
  const page = await discussion(story, { fetcher });
  assert.equal(page.total, 15);
  assert.equal(page.more, true);
  assert.equal(page.comments[0].id, 712);
  assert.equal(page.comments.length, 10);
  assert.equal(page.author, 'maker');
  const last = await discussion(story, { fetcher, offset: 10 });
  assert.equal(last.more, false);
  assert.deepEqual(
    last.comments.map((c) => c.id),
    [702, 701],
  );
  const tail = last.comments.at(-1);
  assert.equal(tail.childCount, 3);
  assert.deepEqual(
    tail.replies.map((c) => c.id),
    [811, 812],
  );
  assert.equal(tail.replies[0].text, "Yes! I implemented an adapter that doesn't require a server.");
  assert.equal(urls.length, 2);
  const more = await discussion(story, { fetcher, parentId: 701, offset: 2 });
  assert.deepEqual(
    more.comments.map((c) => c.id),
    [813],
  );
  assert.equal(more.total, 3);
  assert.equal(urls.length, 3);
});

test('ranked retries a partial continuation without skipping an unindexed comment', async () => {
  const { data, fetcher } = source();
  data.index.children = data.index.children.filter((c) => c.id !== 702);
  const first = await discussion(story, { fetcher });
  assert.equal(first.more, true);
  const more = async () => {
    const { unavailable, comments } = await discussion(story, { fetcher, offset: 10 });
    return { unavailable, ids: comments.map((c) => c.id) };
  };

  const saved = data[702];
  delete data[702]; // Firebase returns 503 for one of the two remaining comments.
  assert.deepEqual(await more(), { unavailable: true, ids: [] });
  data[702] = saved;
  assert.deepEqual(await more(), { unavailable: false, ids: [702, 701] });
});

test('newest includes nested replies and suppresses duplicate previews', async () => {
  const { fetcher } = source(1);
  const page = await discussion(story, { fetcher, sort: 'newest' });
  assert.deepEqual(
    page.comments.map((c) => c.id),
    [813, 812, 811, 701],
  );
  assert.ok(page.comments.every((c) => !c.replies.length));
});

test('newest drops removed branches and verifies each displayed item against HN', async () => {
  const { data, fetcher, urls } = source(3);
  data[670].kids = [701, 702];
  data[702].dead = true;
  data[813].deleted = true;
  data[812].parent = 999;
  data[811].text = 'An edited reply.';
  const page = await discussion(story, { fetcher, sort: 'newest' });
  assert.deepEqual(page.comments.map((row) => row.id), [811, 701]);
  assert.equal(page.comments[0].text, 'An edited reply.');
  assert.ok(!urls.some((url) => url.endsWith('703.json')));
  data[670].kids = [];
  data[670].descendants = 0;
  const empty = await discussion(story, { fetcher, sort: 'newest', fresh: true });
  assert.deepEqual(empty.comments, []);
  assert.equal(empty.total, 0);
  assert.equal(empty.unavailable, false);
});

test('newest retries interrupted pages immediately without skipping or repeating comments', async () => {
  const { data, fetcher } = source(27);
  const page = (offset) => discussion(story, { fetcher, sort: 'newest', offset });
  const first = await page(0);
  const saved = { ...data };
  for (let id = 711; id <= 720; id++) delete data[id]; // Firebase returns 503.
  const interrupted = await page(10);
  assert.equal(interrupted.unavailable, true);
  assert.deepEqual(interrupted.comments, []);

  Object.assign(data, saved);
  delete data[711];
  const partial = await page(10);
  assert.equal(partial.unavailable, true);
  assert.deepEqual(partial.comments, []);

  data[711] = saved[711];
  const second = await page(10);
  const last = await page(20);
  assert.deepEqual(
    [...first.comments, ...second.comments, ...last.comments].map((row) => row.id),
    [813, 812, 811, ...Array.from({ length: 27 }, (_, i) => 727 - i)],
  );
  assert.equal(last.more, false);
});

test('newest waits for unindexed candidates before committing page boundaries', async () => {
  const { data, fetcher } = source(17);
  data[670].kids.unshift(900);
  const options = { fetcher, sort: 'newest' };
  const interrupted = await discussion(story, options);
  assert.equal(interrupted.unavailable, true);
  assert.deepEqual(interrupted.comments, []);

  data[900] = { ...data[717], id: 900, time: 10900 };
  const first = await discussion(story, options);
  const second = await discussion(story, { ...options, offset: 10 });
  assert.deepEqual(
    [...first.comments, ...second.comments].map((row) => row.id),
    [900, 813, 812, 811, ...Array.from({ length: 16 }, (_, i) => 717 - i)],
  );
});

test('newest advances past permanently missing pages, including the last page', async () => {
  const { data, fetcher: upstream } = source(27);
  for (let id = 701; id <= 720; id++) data[id].deleted = true;
  const fetcher = (url) => {
    if (url.endsWith('/720.json')) return Response.json(null);
    if (url.endsWith('/719.json')) return new Response(null, { status: 404 });
    if (url.endsWith('/718.json')) return new Response('x'.repeat(120001));
    return upstream(url);
  };
  const options = { fetcher, sort: 'newest' };
  for (const offset of [10, 20]) {
    const page = await discussion(story, { ...options, offset });
    assert.deepEqual(page.comments, []);
    assert.equal(page.unavailable, false);
    assert.equal(page.more, offset === 10);
  }
});

test('newest limits verification to one page and never falls back to stale text', async () => {
  const { data, fetcher, urls } = source(30);
  delete data[813];
  const page = await discussion(story, { fetcher, sort: 'newest' });
  assert.equal(page.comments.length, 9);
  assert.equal(page.more, true);
  assert.equal(urls.length, 12);
  assert.ok(!page.comments.some((c) => c.id === 813));
});

test('a refresh replaces cached order and protects pagination on a different Worker', async (t) => {
  const { data, fetcher } = source(11);
  let now = 1000000;
  t.mock.method(Date, 'now', () => now);
  const otherWorker = (url) => fetcher(url);
  for (const worker of [fetcher, otherWorker]) await discussion(story, { fetcher: worker });
  now += 1000;
  data[670].kids.unshift(712);
  data[670].descendants++;
  data.index.children.push(child(712));
  const first = await discussion(story, { fetcher, fresh: true });
  assert.equal(first.refreshedAt, now);
  for (const options of [{ fetcher }, { fetcher: otherWorker, since: first.refreshedAt }]) {
    const more = await discussion(story, { ...options, offset: 10 });
    assert.equal(more.total, first.total);
    assert.deepEqual(first.comments.concat(more.comments).map((c) => c.id), data[670].kids);
    assert.equal(more.more, false);
  }
});

test('unavailable, invalid and unrelated items cannot inject a quote', async () => {
  const { fetcher, data, urls } = source(2);
  data.index.children[0].children[0].parent_id = 703;
  data.index.children[0].children[1].deleted = true;
  data.index.children[0].children[2].story_id = 671;
  data.index.children[1].dead = true;
  data[702] = { id: 702, type: 'comment', parent: 671, text: 'Cross-post.', time: 1000, by: 'writer' };
  assert.deepEqual(await highlights([{ ...story, comments: 120 }], { fetcher }), []);
  const result = await discussion(story, { fetcher });
  assert.deepEqual(
    result.comments.map((c) => c.id),
    [701],
  );
  assert.equal(result.comments[0].childCount, 0);
  assert.equal((await discussion(story, { fetcher, parentId: 927 })).unavailable, true);
  assert.equal((await discussion(story, { fetcher, offset: -3 })).unavailable, true);
  assert.ok(!urls.some((url) => url.endsWith('927.json')));
  assert.ok(
    (
      await discussion(story, {
        fetcher: async () => {
          throw Error('network failure');
        },
      })
    ).unavailable,
  );
});

test('official fallback is bounded during an index outage', async () => {
  const { data, fetcher, urls } = source(21);
  delete data.index;
  for (const id of data[670].kids)
    data[id] = { id, type: 'comment', parent: 670, by: 'writer', time: 1000, text: 'Hello &#x1F310;!' };
  const result = await discussion(story, { fetcher });
  assert.equal(result.comments.length, 10);
  assert.equal(result.comments[0].text, 'Hello 🌐!');
  assert.ok(result.more);
  assert.equal(urls.length, 12);
  assert.ok((await discussion(story, { fetcher, sort: 'newest' })).unavailable);
});

test('official fallback follows verified nested replies and rejects broken or cyclic chains', async () => {
  const setup = () => {
    const f = source(1);
    delete f.data.index;
    f.data[811].kids = [901];
    f.data[901] = { id: 901, type: 'comment', parent: 811, by: 'writer', time: 123, text: 'Nested.' };
    return f;
  };
  const { fetcher } = setup();
  const first = await discussion(story, { fetcher });
  const replies = await discussion(story, { fetcher, parentId: first.comments[0].id });
  const parentId = replies.comments.find((row) => row.childCount).id;
  const deep = await discussion(story, { fetcher, parentId });
  assert.deepEqual(deep.comments.map((row) => row.id), [901]);
  for (const change of [
    (data) => { data[701].kids = []; },
    (data) => { data[670].kids = []; },
    (data) => { data[701].deleted = true; },
    (data) => { data[701].parent = 811; },
  ]) {
    const f = setup();
    change(f.data);
    assert.equal((await discussion(story, { fetcher: f.fetcher, parentId })).unavailable, true);
    assert.ok(!f.urls.some((url) => url.endsWith('901.json')));
  }
});

const question = 'Why do people still ship the whole interpreter when a small adapter does the same job?';
const busy = { ...story, comments: 900 };
function conversation({
  id = 701,
  storyId = 670,
  n = 24,
  direct = 5,
  authors = 12,
  author = 'author' + id,
  time = 10000,
  text = question,
} = {}) {
  const row = (cid, parent, other) => child(cid, parent, { created_at_i: time, story_id: storyId, ...other });
  const top = row(id, storyId, { author, text });
  for (let i = 0; i < n; i++) {
    const parent = i < direct ? top : top.children[i % direct];
    parent.children.push(row(id * 1000 + i, parent.id, { author: 'reader' + (i % authors) }));
  }
  return top;
}
function index(...roots) {
  return async (url) => {
    const id = Number(url.split('/').at(-1));
    return Response.json({ id, type: 'story', children: roots.filter((i) => i.story_id === id) });
  };
}
test('counts direct vs nested replies and unique accounts on just this comment', async () => {
  const root = conversation();
  root.children.push(
    child(1001, 701, { deleted: true }),
    child(1002, 701, { story_id: 767 }),
    child(1003, 444),
    child(1004, 701, { dead: true }),
    root.children[0],
  );
  const items = await highlights([busy, busy], { fetcher: index(root, conversation({ id: 702, n: 19 })) });
  assert.deepEqual(items, [
    {
      id: 701,
      storyId: 670,
      author: 'author701',
      text: question,
      direct: 5,
      replies: 24,
      participants: 13,
      lastReply: 10000,
    },
  ]);
});
test('a high story count, maker response or two writers trading replies cannot qualify', async () => {
  const root = conversation({ n: 3 });
  root.children[0].author = 'maker';
  const opts = {
    fetcher: index(
      root,
      conversation({ id: 702, authors: 2, n: 90 }),
      conversation({ id: 703, direct: 2, n: 46 }),
    ),
  };
  assert.deepEqual(await highlights([busy], opts), []);
  assert.deepEqual(
    await highlights([busy], { fetcher: async () => new Response('unavailable', { status: 502 }) }),
    [],
  );
  assert.equal(
    (await highlights([busy], { fetcher: index(conversation({ n: 20, direct: 3, authors: 10 })) })).length,
    1,
  );
});
test('prefers busy, recent, broad conversations and avoids repeating stories or commenters', async () => {
  const now = 1e9;
  const roots = [
    conversation({ time: now / 1000, n: 70, authors: 44 }),
    conversation({ id: 702, time: now / 1000, n: 40 }),
    conversation({ storyId: 671, id: 710, time: now / 1000 - 4 * 86400, n: 100, authors: 48 }),
    conversation({ storyId: 672, id: 720, time: now / 1000, author: 'author701' }),
    conversation({ storyId: 673, id: 730, time: now / 1000, n: 64, authors: 28 }),
  ];
  const stories = [670, 671, 672, 673].map((id) => ({ ...busy, id }));
  assert.deepEqual(
    (await highlights(stories, { fetcher: index(...roots), now })).map((p) => p.id),
    [701, 730, 710],
  );
});
test('omits fragments, quoted text, links, deleted comments and boilerplate', async () => {
  for (const text of [
    'Great work!',
    question.slice(0, -1),
    '&gt; ' + question,
    'https://example.org ' + question,
    'This is a great product and I absolutely love everything about it.',
  ]) {
    assert.deepEqual(await highlights([busy], { fetcher: index(conversation({ text })) }), []);
  }
  const root = conversation({ text: question + '<p>Here is my next paragraph.' });
  assert.equal((await highlights([busy], { fetcher: index(root) }))[0].text, question);
  root.deleted = true;
  assert.deepEqual(await highlights([busy], { fetcher: index(root) }), []);
});
test('scans a bounded set, reads cached results and refreshes only when due', async () => {
  const stories = Array.from({ length: 20 }, (_, i) => ({ ...busy, id: 670 + i, comments: 200 - i }));
  const calls = [],
    fetcher = async (url) => {
      calls.push(url);
      return index(conversation())(url);
    };
  const opts = { fetcher, now: 1e9 };
  assert.equal(await highlights(stories, { ...opts, cachedOnly: true }), null);
  assert.equal(calls.length, 0);
  const picks = await highlights(stories, opts);
  assert.equal(picks.length, 1);
  assert.equal(calls.length, 10);
  assert.deepEqual(await highlights(stories, { ...opts, cachedOnly: true }), picks);
  assert.equal(await highlights(stories, { ...opts, cachedOnly: true, now: opts.now + 601000 }), null);
  assert.equal(calls.length, 10);
  assert.deepEqual(await highlights(stories, { ...opts, now: opts.now + 601000 }), picks);
  assert.equal(calls.length, 20);
});
test('edge cache reuses compact picks across isolates and rejects wrong story IDs', async () => {
  const data = new Map();
  const cache = {
    match: async (key) => data.get(key)?.clone(),
    put: async (key, response) => data.set(key, response),
  };
  const opts = { cache, now: 1e9 };
  const picks = await highlights([busy], { ...opts, fetcher: index(conversation()) });
  assert.equal(picks.length, 1);
  assert.equal(data.size, 1);
  const [[key, response]] = data;
  assert.equal(response.headers.get('cache-control'), 'public, max-age=600');
  const entry = await response.clone().json();
  assert.deepEqual(entry.data, picks);
  const noNetwork = async () => assert.fail('Should not contact HN');
  assert.deepEqual(await highlights([busy], { ...opts, fetcher: noNetwork, cachedOnly: true }), picks);
  entry.data[0].storyId++;
  data.set(key, Response.json(entry));
  assert.equal(await highlights([busy], { ...opts, fetcher: index(), cachedOnly: true }), null);
  data.set(key, response);
  assert.equal(
    await highlights([busy], { ...opts, now: opts.now + 600001, fetcher: index(), cachedOnly: true }),
    null,
  );
});

test('negative results expire early when upstream fails and Cache API is unavailable', async () => {
  let calls = 0;
  const cache = {
    match: async () => {
      throw Error('no cache');
    },
    put: async () => {
      throw Error('over quota');
    },
  };
  const fetcher = async (url) =>
    ++calls === 1 ? new Response(null, { status: 503 }) : index(conversation())(url);
  const options = { fetcher, cache, now: 1e9 };
  assert.deepEqual(await highlights([busy], options), []);
  assert.deepEqual(await highlights([busy], { ...options, now: options.now + 59000 }), []);
  assert.equal(calls, 1);
  const picks = await highlights([busy], { ...options, now: options.now + 61000 });
  assert.equal(calls, 2);
  assert.equal(picks.length, 1);
});

test('oversized responses and mismatched stories cannot become highlights', async () => {
  const fetcher = async () => new Response('x'.repeat(1_500_001));
  assert.deepEqual(await highlights([busy], { fetcher }), []);
  const root = conversation();
  delete root.story_id;
  const wrong = async () => Response.json({ id: busy.id, type: 'story', children: [root] });
  assert.deepEqual(await highlights([busy], { fetcher: wrong }), []);
});

test(
  'live HN confirms that featured quotes belong to their story and original author',
  { skip: !process.env.LIVE_HN },
  async () => {
    const picks = await highlights([
      { id: 50852005, comments: 893 },
      { id: 50826766, comments: 678 },
      { id: 50810882, comments: 476 },
    ]);
    assert.ok(picks.length >= 2);
    for (const p of picks) {
      const raw = await (await fetch('https://hacker-news.firebaseio.com/v0/item/' + p.id + '.json')).json();
      assert.equal(raw.parent, p.storyId);
      assert.equal(raw.by, p.author);
      assert.ok(!raw.deleted && !raw.dead);
      const plain = raw.text
        .replaceAll('&#x27;', "'")
        .replaceAll('&quot;', '"')
        .replaceAll('&amp;', '&')
        .replaceAll('&#x2F;', '/')
        .replace(/<[^>]*>/g, '');
      assert.ok(plain.startsWith(p.text));
    }
  },
);
