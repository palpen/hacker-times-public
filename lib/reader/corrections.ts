import { boundedBody, jsonBody, RequestError, sameOriginOperation } from '../security';
import { call } from '../production/runner';
import { digest } from '../production/storage';
import type { ProductionEnv } from '../production/types';

// A different named instance has a separate SQLite database. No reader input
// is forwarded to the publisher or used to choose the internal operation.
export const inboxName = 'reader-corrections-v1';
const maxBytes = 8192;
const pageSize = 20;
type Report = { id: number; storyId: number; created: number; reason: string };
const fields = 'id, story_id AS storyId, created, reason';
const receipt = (row: Report) => digest([row.id, row.storyId, row.created, row.reason]);
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const invalid = 'Please submit a published story ID and a description of 8–900 characters.';
function valid(id: number, reason: string) {
  return Number.isSafeInteger(id) && id > 0 && reason.length >= 8 && reason.length <= 900;
}

export async function report(request: Request, env: ProductionEnv) {
  const origin = new URL(request.url).origin;
  sameOriginOperation(request);
  if (
    request.headers.get('Origin') !== origin ||
    !/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')
  ) {
    throw new RequestError('Submit this form on the story page.', 403);
  }
  if (env.MUTATIONS_ENABLED !== 'true') throw new RequestError('Reports are temporarily paused.', 503);
  const form = new URLSearchParams(await boundedBody(request, maxBytes));
  const raw = form.get('id') || '';
  const id = Number(raw);
  const reason = (form.get('reason') || '').trim();
  if (!/^[1-9]\d{0,14}$/.test(raw) || !valid(id, reason)) throw new RequestError(invalid);
  if (!(await call(env, 'reader-story', { id }))) throw new RequestError('Story not found.', 404);

  const inbox = env.NEWSROOM.get(env.NEWSROOM.idFromName(inboxName));
  return inbox.fetch(
    new Request('https://reader.internal/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, reason }),
    }),
  );
}

export class CorrectionInbox {
  constructor(
    private sql: SqlStorage,
    private mutationsEnabled: boolean,
  ) {
    sql.exec(`CREATE TABLE IF NOT EXISTS reader_reports (
      id INTEGER PRIMARY KEY, story_id INTEGER NOT NULL, reason TEXT NOT NULL,
      created INTEGER NOT NULL, UNIQUE (story_id, reason)
    )`);
    // Transfer only the rate-limit metadata in the same statement that removes
    // a reviewed report. Pending rows already count toward the rolling limit.
    sql.exec('CREATE TABLE IF NOT EXISTS reader_resolved (story_id INTEGER NOT NULL, created INTEGER NOT NULL)');
    sql.exec('CREATE INDEX IF NOT EXISTS reader_resolved_expiry ON reader_resolved(created)');
    sql.exec('CREATE INDEX IF NOT EXISTS reader_resolved_story ON reader_resolved(story_id, created)');
    sql.exec(`CREATE TRIGGER IF NOT EXISTS reader_count_resolution AFTER DELETE ON reader_reports
      BEGIN INSERT INTO reader_resolved (story_id, created) VALUES (OLD.story_id, OLD.created); END`);
  }

  private async review(args: Record<string, unknown>) {
    const { after = 0 } = args;
    if (Object.keys(args).some((key) => key !== 'after') || (after !== 0 && !positive(after))) {
      return Response.json({ error: 'Invalid cursor.' }, { status: 400 });
    }
    const rows = this.sql
      .exec<Report>(
        `SELECT ${fields} FROM reader_reports WHERE id > ? ORDER BY id LIMIT ?`,
        after,
        pageSize + 1,
      )
      .toArray();
    const next = rows.length > pageSize ? rows[pageSize - 1].id : null;
    const reports = await Promise.all(
      rows.slice(0, pageSize).map(async (row) => ({
        ...row,
        receipt: await receipt(row),
      })),
    );
    return Response.json({ reports, next }, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  private async resolve(args: Record<string, unknown>) {
    const { id, storyId, created, receipt: expected } = args;
    if (
      Object.keys(args).length !== 4 ||
      !positive(id) ||
      !positive(storyId) ||
      !positive(created) ||
      typeof expected !== 'string' ||
      !/^[a-f0-9]{64}$/.test(expected)
    ) {
      return Response.json({ error: 'One exact report receipt is required.' }, { status: 400 });
    }
    const [row] = this.sql
      .exec<Report>(
        `SELECT ${fields} FROM reader_reports WHERE id = ? AND story_id = ? AND created = ?`,
        id,
        storyId,
        created,
      )
      .toArray();
    // SQLite may reuse IDs. Match the reviewed content again after the async digest.
    if (
      row &&
      expected === (await receipt(row)) &&
      this.sql.exec(
        'DELETE FROM reader_reports WHERE id = ? AND story_id = ? AND created = ? AND reason = ?',
        id,
        storyId,
        created,
        row.reason,
      ).rowsWritten
    )
      return Response.json({ resolved: true });
    return Response.json({ error: 'Report changed or already handled.' }, { status: 409 });
  }

  async submit(request: Request) {
    // Only the private binding can reach this instance. The public form constructs
    // a new request with a fixed /report URL and never forwards a reader's URL.
    const { pathname } = new URL(request.url);
    if (
      request.method !== 'POST' ||
      request.headers.has('Origin') ||
      request.url !== 'https://reader.internal' + pathname ||
      !['/report', '/review', '/resolve'].includes(pathname)
    ) {
      return new Response('Not found', { status: 404 });
    }
    const args = await jsonBody(request, maxBytes);
    if (pathname === '/review') return this.review(args);
    if (!this.mutationsEnabled) return Response.json({ error: 'Reports are paused.' }, { status: 503 });
    if (pathname === '/resolve') return this.resolve(args);
    const { id, reason } = args;
    if (typeof id !== 'number' || typeof reason !== 'string' || !valid(id, reason)) {
      return Response.json({ error: invalid }, { status: 400 });
    }
    const now = Date.now();
    const cutoff = now - 86400000;
    this.sql.exec('DELETE FROM reader_resolved WHERE created <= ?', cutoff);
    // One atomic statement. The bounded queue never evicts unreviewed reports.
    const inserted = this.sql.exec(
      `INSERT OR IGNORE INTO reader_reports (story_id, reason, created)
      SELECT ?, ?, ?
      WHERE (SELECT COUNT(*) FROM reader_reports) < 1000
        AND (SELECT COUNT(*) FROM reader_reports WHERE story_id = ? AND created > ?)
          + (SELECT COUNT(*) FROM reader_resolved WHERE story_id = ? AND created > ?) < 20`,
      id,
      reason,
      now,
      id,
      cutoff,
      id,
      cutoff,
    );
    return inserted.rowsWritten
      ? Response.json({ message: 'Thank you. Your report is in the review queue.' })
      : Response.json({ error: 'Already reported or the review queue is full.' }, { status: 429 });
  }
}
