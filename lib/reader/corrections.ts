import { boundedBody, jsonBody, RequestError, sameOriginOperation } from '../security';
import { call } from '../production/runner';
import type { ProductionEnv } from '../production/types';

// A different named instance has a separate SQLite database. No reader input
// is forwarded to the publisher or used to choose the internal operation.
export const inboxName = 'reader-corrections-v1';
const maxBytes = 8192;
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
  constructor(private sql: SqlStorage) {
    sql.exec(`CREATE TABLE IF NOT EXISTS reader_reports (
      id INTEGER PRIMARY KEY, story_id INTEGER NOT NULL, reason TEXT NOT NULL,
      created INTEGER NOT NULL, UNIQUE (story_id, reason)
    )`);
  }

  async submit(request: Request) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/report') {
      return new Response('Not found', { status: 404 });
    }
    const { id, reason } = await jsonBody(request, maxBytes);
    if (typeof id !== 'number' || typeof reason !== 'string' || !valid(id, reason)) {
      return Response.json({ error: invalid }, { status: 400 });
    }
    const now = Date.now();
    // One atomic statement. The bounded queue never evicts unreviewed reports.
    const inserted = this.sql.exec(
      `INSERT OR IGNORE INTO reader_reports (story_id, reason, created)
      SELECT ?, ?, ?
      WHERE (SELECT COUNT(*) FROM reader_reports) < 1000
        AND (SELECT COUNT(*) FROM reader_reports WHERE story_id = ? AND created > ?) < 20`,
      id,
      reason,
      now,
      id,
      now - 86400000,
    );
    return inserted.rowsWritten
      ? Response.json({ message: 'Thank you. Your report is in the review queue.' })
      : Response.json({ error: 'Already reported or the review queue is full.' }, { status: 429 });
  }
}
