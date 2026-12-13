import type { Story } from '../contracts';
import { inStorySection } from '../games-topic';
import { normalizeArticleUrl } from '../lead-retirement';
import { readBlob, type Store } from '../production/storage';
import type { Publication, Root } from '../production/types';
import { edit } from './editorial.mjs';
import carryover from './archive-carryover.json';

const isId = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
const isDay = (day: string) =>
  /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;

type Hit = Story & { dates: string[] };

const normalize = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
const asText = (value: unknown) => (typeof value === 'string' ? value : '');
const bounded = (n: unknown, fallback: number, max: number) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? Math.min(n, max) : fallback;

type SearchRecord = { body: string; key: string; categories: string[]; title: string };
function indexStory(s: Story): SearchRecord {
  const copy = edit(s);
  const categories = [s.category, ...(s.topics ?? [])]
    .filter((topic) => inStorySection(s, topic))
    .map(normalize);
  const fields = new Set([
    s.title,
    s.headline,
    s.summary,
    s.shortSummary,
    s.publisher,
    s.url,
    copy.headline,
    copy.deck,
    copy.context,
    ...categories,
  ]);
  return {
    body: normalize([...fields].join(' ')),
    key: normalizeArticleUrl(s.url),
    title: normalize(s.title),
    categories,
  };
}

// These tables share the Newsroom's SQLite-backed storage transaction. The
// publisher's current pointer and 31-date JSON API remain separate authorities.
// Keep one copy per day and story, pinned to the last time it actually appeared.
export class ReaderArchive {
  constructor(private sql: SqlStorage) {
    sql.exec('CREATE TABLE IF NOT EXISTS reader_days (day TEXT PRIMARY KEY, version TEXT NOT NULL)');
    sql.exec(`CREATE TABLE IF NOT EXISTS reader_stories (
      day TEXT NOT NULL, id INTEGER NOT NULL, stamp TEXT NOT NULL, posted INTEGER NOT NULL,
      canonical TEXT NOT NULL, title TEXT NOT NULL, categories TEXT NOT NULL, body TEXT NOT NULL,
      story TEXT NOT NULL, PRIMARY KEY(day,id)
    )`);
    sql.exec('CREATE INDEX IF NOT EXISTS reader_permalinks ON reader_stories(id,stamp DESC)');
  }

  async dates(store: Store, root: Root) {
    await this.restore(store, root);
    const dates = this.sql.exec<{ day: string }>('SELECT day FROM reader_days').toArray();
    return [...new Set([...Object.keys(root.archives), ...dates.map((row) => row.day)])].sort().reverse();
  }

  async datedVersion(store: Store, root: Root, day: string) {
    if (!isDay(day)) return;
    await this.restore(store, root);
    return this.version(day);
  }

  private version(day: string) {
    return this.sql.exec<{ version: string }>('SELECT version FROM reader_days WHERE day=?', day).toArray()[0]
      ?.version;
  }

  private record(day: string, stamp: string, story: Story) {
    const { key, title, categories, body } = indexStory(story);
    this.sql.exec(
      `INSERT INTO reader_stories (day,id,stamp,posted,canonical,title,categories,body,story)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(day,id) DO UPDATE SET
        stamp=excluded.stamp, posted=excluded.posted, canonical=excluded.canonical,
        title=excluded.title, categories=excluded.categories, body=excluded.body, story=excluded.story
      WHERE excluded.stamp >= reader_stories.stamp`,
      day,
      story.id,
      stamp,
      story.time,
      key,
      title,
      JSON.stringify(categories),
      body,
      JSON.stringify(story),
    );
  }

  private index({ edition, version }: Publication) {
    const day = edition.editionDate!;
    for (const story of edition.stories) this.record(day, edition.generatedAt, story);
    this.sql.exec('INSERT OR REPLACE INTO reader_days(day,version) VALUES (?,?)', day, version);
  }

  // A review may outlast the public 31-day API window. Recover only the
  // exact previously published versions in the reviewed manifest, only on
  // the original installation and never over a newer dated front page.
  private async restore(store: Store, root: Root) {
    if (!root.generatedAt || root.generatedAt < carryover.generatedAt) return;
    const marker = 'reader/history/' + carryover.version;
    if (await store.get(marker)) return;
    const anchor = await readBlob<Publication>(store, 'version/' + carryover.version);
    if (!this.matchesAnchor(anchor)) return;
    for (const [day, version] of Object.entries({
      ...carryover.earlierDates,
      [carryover.day]: carryover.version,
    })) {
      if (root.archives[day] || this.version(day)) continue;
      const archived =
        day === carryover.day ? anchor : await readBlob<Publication>(store, 'version/' + version);
      if (archived?.version !== version || archived.edition.editionDate !== day) continue;
      if (day === carryover.day) this.importAppearances();
      this.index(archived);
    }
    await store.put(marker, true);
  }

  private matchesAnchor(p: Publication | null): p is Publication {
    return (
      p?.version === carryover.version &&
      p.edition.editionDate === carryover.day &&
      p.edition.generatedAt === carryover.generatedAt
    );
  }

  private importAppearances() {
    for (const { story, stamp } of carryover.entries) this.record(carryover.day, stamp, story as Story);
  }

  // Bridge any intraday updates between review and release. The publisher
  // validates the predecessor of each immutable discussion snapshot during
  // commit. Never enumerate blobs or accept a reader-supplied version.
  private async predecessors(store: Store, root: Root, current: Publication, known?: string) {
    const day = current.edition.editionDate!;
    let previous = current.version === root.version ? root.previous : undefined;
    let edition = current.edition;
    const seen = new Set(edition.stories.map((story) => story.id));
    // One UTC date at the existing half-hour publication cadence.
    for (let i = 0; i < 48; i++) {
      if (day >= carryover.day && edition.generatedAt > carryover.generatedAt)
        previous ??= edition.discussionHighlights?.basePublicationVersion;
      if (!previous || previous === known || previous === carryover.version || !/^e-[a-f0-9]{24}$/.test(previous)) break;
      const prior = await readBlob<Publication>(store, 'version/' + previous);
      if (
        prior?.version !== previous ||
        prior.edition.editionDate !== day ||
        prior.edition.generatedAt >= edition.generatedAt
      )
        break;
      // Newest first. Skip copies that survived into a later update.
      for (const story of prior.edition.stories) {
        if (seen.has(story.id)) continue;
        seen.add(story.id);
        this.record(day, prior.edition.generatedAt, story);
      }
      previous = undefined;
      edition = prior.edition;
    }
  }

  private async project(store: Store, root: Root, day: string) {
    const version = root.archives[day];
    if (!version || !isDay(day)) return;
    const known = this.version(day);
    if (known === version) return;
    const current = await readBlob<Publication>(store, 'version/' + version);
    if (current?.version !== version || current.edition.editionDate !== day) return;
    if (!known && day === carryover.day && current.edition.generatedAt >= carryover.generatedAt) {
      const anchor =
        version === carryover.version
          ? current
          : await readBlob<Publication>(store, 'version/' + carryover.version);
      if (this.matchesAnchor(anchor)) {
        this.importAppearances();
        if (anchor !== current) this.index(anchor);
      }
    }
    // A reverted publisher may have issued several updates since we last indexed this day.
    await this.predecessors(store, root, current, known);
    this.index(current);
  }

  // Project any legacy issue about to be replaced or trimmed before the
  // publisher drops its pointer, even if nobody has visited that issue yet.
  async publish(store: Store, root: Root, publication: Publication, nextDates: Root['archives']) {
    for (const day of Object.keys(root.archives)) {
      if (root.archives[day] !== nextDates[day]) await this.project(store, root, day);
    }
    this.index(publication);
  }

  private async backfill(store: Store, root: Root) {
    await this.restore(store, root);
    for (const day of Object.keys(root.archives)) await this.project(store, root, day);
  }

  async lookup(store: Store, root: Root, input: unknown): Promise<Story[]> {
    if (!Array.isArray(input) || input.length > 12 || !input.every(isId)) return [];
    const ids = [...new Set(input)];
    if (!ids.length) return [];
    await this.backfill(store, root);
    const found: Story[] = [];
    for (const id of ids) {
      const row = this.sql
        .exec<{
          story: string;
        }>('SELECT story FROM reader_stories WHERE id=? ORDER BY stamp DESC LIMIT 1', id)
        .toArray()[0];
      if (row) found.push(JSON.parse(row.story));
    }
    return found;
  }

  async search(store: Store, root: Root, query: unknown, options: unknown): Promise<Hit[]> {
    const opts = (options && typeof options === 'object' ? options : {}) as Record<string, unknown>;
    const from = asText(opts.from),
      to = asText(opts.to);
    if ((from && !isDay(from)) || (to && !isDay(to)) || (from && to && from > to)) return [];
    const limit = bounded(opts.limit, 60, 500);
    const offset = bounded(opts.offset, 0, 10_000);
    const category = normalize(asText(opts.category));
    const q = normalize(asText(query).slice(0, 240));
    // Match community labels literally. Tokenizing "Show HN" alone would
    // also match "shows" and the "hn" in "technology".
    const label = q.match(/^(show hn|ask hn|launch hn|tell hn)(?::|\s|$)/)?.[1];
    const terms = q
      .slice(label?.length ?? 0)
      .replace(/^:/, '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 15);
    if (!limit) return [];
    await this.backfill(store, root);
    const filters: string[] = [],
      args: string[] = [];
    function match(predicate: string, value: string) {
      filters.push(predicate);
      args.push(value);
    }
    if (from) match('day >= ?', from);
    if (to) match('day <= ?', to);
    if (label) match('instr(title,?)=1', label + ':');
    if (category && category !== 'all')
      match('EXISTS (SELECT 1 FROM json_each(categories) WHERE value=?)', category);
    for (const word of terms) match('instr(body,?)>0', word);
    // Sort and group compact keys first. Fetch full article JSON only for
    // this page of results, even as the number of retained days increases.
    const rows = this.sql.exec<{ story: string; dates: string }>(
      `
      WITH matches AS (
        SELECT rowid AS ref, day, stamp, posted, id, canonical FROM reader_stories
        ${filters.length ? 'WHERE ' + filters.join(' AND ') : ''}
      ), ranked AS (
        SELECT ref, stamp, posted, id,
          row_number() OVER (PARTITION BY canonical ORDER BY stamp DESC,posted DESC,id DESC) AS position,
          group_concat(day) OVER (PARTITION BY canonical) AS dates
        FROM matches
      ), page AS (
        SELECT * FROM ranked WHERE position=1 ORDER BY stamp DESC,posted DESC,id DESC LIMIT ? OFFSET ?
      )
      SELECT s.story,p.dates FROM page p JOIN reader_stories s ON s.rowid=p.ref
      ORDER BY p.stamp DESC,p.posted DESC,p.id DESC`,
      ...args,
      limit,
      offset,
    );
    return rows.toArray().map((row) => ({
      ...JSON.parse(row.story),
      dates: [...new Set(row.dates.split(','))].sort().reverse(),
    }));
  }
}
