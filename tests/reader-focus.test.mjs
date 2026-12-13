import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discussion, focusedThread } from '../lib/reader/discussion.mjs';

import { threadPath } from '../lib/reader/thread-path.mjs';

test('a featured discussion points at the internal, focused story reader', () => {
  assert.equal(threadPath(50852005, 50852823), '/story/50852005?thread=50852823#comments');
});

const story = { id: 10, comments: 11 };
const node = (id, parent_id, children = []) => ({
  id,
  parent_id,
  story_id: 10,
  type: 'comment',
  text: 'Indexed ' + id,
  created_at_i: 1000,
  author: 'user' + id,
  children,
});
function fixture() {
  const items = {
    10: { type: 'story', id: 10, kids: [11], descendants: 34 },
    11: {
      id: 11,
      type: 'comment',
      parent: 10,
      text: 'Live &amp; valid.',
      by: 'user11',
      time: 1000,
      kids: [15, 12],
    },
    15: { id: 15, type: 'comment', parent: 11, text: 'New reply.', by: 'user15', time: 1200 },
  };
  const indexed = node(11, 10, [node(12, 11, [node(13, 12, [node(14, 13)])]), node(99, 11)]);
  const calls = [];
  async function fetcher(url, init) {
    calls.push({ url, init });
    const id = parseInt(url.split('/').pop(), 10);
    const data = url.includes('algolia')
      ? id === 10
        ? { id, type: 'story', children: [indexed] }
        : indexed
      : items[id];
    return data ? Response.json(data) : new Response(null, { status: 503 });
  }
  return { items, indexed, fetcher, calls };
}
test('opening revalidates the quote and thread, keeps descendants, reconciles new and removed replies', async () => {
  const f = fixture();
  const first = await focusedThread(story, 11, f);
  assert.equal(first.comment.text, 'Live & valid.');
  assert.equal(first.total, 34);
  assert.equal(first.replyCount, 4);
  assert.equal(first.comment.childCount, 2);
  assert.deepEqual(
    first.comment.replies.map((c) => c.id),
    [15, 12],
  );
  assert.equal(first.comment.replies[1].replies[0].replies[0].id, 14);
  f.items[11].text = 'Edited.';
  f.items[11].kids = [12];
  f.items[10].descendants = 35;
  const next = await focusedThread(story, 11, f);
  assert.equal(next.comment.text, 'Edited.');
  assert.equal(next.replyCount, 3);
  assert.equal(next.total, 35);
  assert.equal(f.calls.length, 7);
  assert.ok(f.calls.every((c) => c.init.cache === 'no-store'));
  f.items[11].deleted = true;
  assert.equal(await focusedThread(story, 11, f), null);
});
test('rejects invalid or unrelated roots and never promotes nested replies', async () => {
  for (const edit of [
    (f) => (f.items[10].kids = []),
    (f) => (f.items[11].parent = 9),
    (f) => (f.items[11].deleted = true),
    (f) => (f.items[11].dead = true),
    (f) => (f.items[11].text = ''),
    (f) => (f.indexed.story_id = 9),
    (f) => (f.indexed.parent_id = 12),
    (f) => (f.indexed.author = 'unrelated'),
    (f) => (f.indexed.dead = true),
    (f) => delete f.items[11],
    (f) => delete f.items[10],
  ]) {
    const f = fixture();
    edit(f);
    assert.equal(await focusedThread(story, 11, f), null);
  }
  const f = fixture();
  assert.equal(await focusedThread(story, '11', f), null);
  assert.equal(f.calls.length, 0);
});
test('discard hidden, duplicate and unrelated descendants, cap missing lookups', async () => {
  const f = fixture();
  f.indexed.children[0].children.push(
    node(13, 12),
    node(20, 10),
    { ...node(21, 12), story_id: 17 },
    { ...node(22, 12), dead: true },
  );
  f.items[11].kids.push(23, 24, 25, 26, 27, 28);
  const result = await focusedThread(story, 11, f);
  assert.equal(result.replyCount, 3);
  assert.equal(f.calls.length, 7);
});
test('manual refresh bypasses memoized ranked and newest reads', async () => {
  const f = fixture();
  assert.equal((await discussion(story, f)).total, 34);
  f.items[10].descendants = 82;
  assert.equal((await discussion(story, f)).total, 34);
  assert.equal((await discussion(story, { ...f, fresh: true })).total, 82);
  f.items[10].descendants = 83;
  const newest = await discussion(story, { ...f, fresh: true, sort: 'newest' });
  assert.equal(newest.total, 83);
  // Each read loads both story sources. Newest also checks five candidate comments.
  const storyReads = f.calls.filter(({ url }) => /\/10(?:\.json)?$/.test(url));
  assert.equal(storyReads.length, 6);
  assert.equal(f.calls.length - storyReads.length, 5);
  assert.ok(f.calls.slice(2).every(({ init }) => init.cache === 'no-store'));
  assert.deepEqual(newest.comments.map((row) => row.id), [11]);
});
test('current HN branch membership and recursive totals', { skip: !process.env.LIVE_HN }, async () => {
  for (const [id, k, author] of [
    [50852005, 50852823, 'brunooliv'],
    [50826766, 50831800, 'drnick1'],
    [50810882, 50811643, 'Hnrobert42'],
  ]) {
    const result = await focusedThread({ id }, k);
    assert.equal(result.comment.author, author);
    const count = (row) => row.replies.reduce((n, c) => n + 1 + count(c), 0);
    assert.equal(count(result.comment), result.replyCount);
    assert.ok(result.replyCount > 20 && result.total > result.replyCount);
  }
});
