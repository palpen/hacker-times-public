import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { build } from 'esbuild';
import { cloudflareNode } from './fixtures/cloudflare-node.mjs';

const { outputFiles } = await build({
  entryPoints: ['lib/reader/corrections.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  plugins: [cloudflareNode],
});
const { CorrectionInbox, report, inboxName } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {
    exec(query, ...params) {
      const statement = db.prepare(query);
      return query.startsWith('SELECT')
        ? { toArray: () => statement.all(...params) }
        : { rowsWritten: statement.run(...params).changes };
    },
  };
  const inbox = new CorrectionInbox(sql, true);
  const paused = new CorrectionInbox(sql, false);
  const post = (op, args = {}, target = inbox) =>
    target.submit(
      new Request('https://reader.internal/' + op, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      }),
    );
  return { db, inbox, paused, post };
}

test('the public form can only submit a report, never select an inbox operation', async (t) => {
  const { inbox, post } = fixture(t);
  const origin = 'https://reader.example';
  const reason = 'A fictional error submitted privately.';
  const result = await report(
    new Request(origin + '/api/report?op=review', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ id: '42', reason, path: '/review' }),
    }),
    {
      MUTATIONS_ENABLED: 'true',
      NEWSROOM: {
        idFromName: (name) => name,
        get: (name) => ({
          fetch: (request) => (name === inboxName ? inbox.submit(request) : Response.json({ id: 42 })),
        }),
      },
    },
  );
  assert.equal(result.status, 200);
  assert.deepEqual(Object.keys(await result.json()), ['message']);
  assert.equal((await post('report', { id: 42, reason })).status, 429);
  for (const req of [
    new Request('https://reader.internal/review'),
    new Request(origin + '/review', { method: 'POST' }),
    new Request('https://reader.internal/review', { method: 'POST', headers: { origin } }),
  ])
    assert.equal((await inbox.submit(req)).status, 404);
  const response = await post('review');
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const { reports } = await response.json();
  assert.equal(reports.length, 1);
  assert.equal(reports[0].reason, reason);
});

test('a resolution frees queue space without resetting the rolling per-story limit', async (t) => {
  const { db, post } = fixture(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const send = (i) => post('report', { id: 42, reason: 'Fictional report ' + i });
  assert.equal((await send(0)).status, 200);
  assert.equal((await send(0)).status, 429);
  now += 1000;
  for (let i = 1; i < 20; i++) assert.equal((await send(i)).status, 200);
  assert.equal((await send(20)).status, 429);
  const { reports: [{ reason, ...receipt }] } = await (await post('review')).json();
  assert.equal((await post('resolve', receipt)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reader_reports').get().n, 19);
  assert.equal((await send(20)).status, 429);
  assert.equal((await post('report', { id: 43, reason })).status, 200);
  now += 86400000 - 1001;
  assert.equal((await send(20)).status, 429);
  now++;
  assert.equal((await send(20)).status, 200);
  assert.equal((await send(21)).status, 429);
});

test('review is bounded and resolving requires precisely one current receipt', async (t) => {
  const { db, post, paused } = fixture(t);
  for (let id = 1; id <= 21; id++) {
    assert.equal((await post('report', { id, reason: 'A fictional report.' })).status, 200);
  }
  const { reports, next } = await (await post('review')).json();
  assert.equal(reports.length, 20);
  assert.equal(next, reports.at(-1).id);
  const last = await (await post('review', { after: next })).json();
  assert.deepEqual(
    last.reports.map((r) => r.storyId),
    [21],
  );
  assert.equal(last.next, null);
  assert.equal((await post('review', { after: '1' })).status, 400);
  const { id, storyId, created, receipt } = reports[0];
  const exact = { id, storyId, created, receipt };
  for (const args of [{}, { id }, { ...exact, all: true }, { ...exact, id: [id] }]) {
    assert.equal((await post('resolve', args)).status, 400);
  }
  for (const change of [
    { id: id + 1 },
    { storyId: storyId + 1 },
    { created: created + 1 },
    { receipt: reports[1].receipt },
  ]) {
    assert.equal((await post('resolve', { ...exact, ...change })).status, 409);
  }
  assert.equal((await post('resolve', exact, paused)).status, 503);
  assert.equal((await post('report', { id: 42, reason: 'Another report.' }, paused)).status, 503);
  assert.equal((await post('resolve', exact)).status, 200);
  assert.equal((await post('resolve', exact)).status, 409);
  // A reused SQLite row ID, even with the same story and timestamp, must not suffice.
  db.prepare('INSERT INTO reader_reports VALUES (?, ?, ?, ?)').run(
    id,
    storyId,
    'Replacement report',
    created,
  );
  assert.equal((await post('resolve', exact)).status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reader_reports').get().n, 21);
});
