import type { Story } from '../contracts';
import { normalizeArticleUrl } from '../lead-retirement';
import { readBlob, writeBlob, type Store } from '../production/storage';
import type { Publication, Root } from '../production/types';
import { edit } from './editorial.mjs';

// The publication root is the only authority for daily search. An HN permalink,
// in contrast, must still work when its edition falls out of that 31-day list.
const prefix = 'reader/v1/';
const storyKey = (id: number) => prefix + 'story/' + id;
const dayKey = (day: string) => prefix + 'day/' + day;
const isId = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
const isDay = (day: string) =>
  /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;

type Manifest = { version: string; ids: number[] };
type Day = { day: string; version: string };
type Hit = Story & { dates: string[] };

function days(root: Root): Day[] {
  return Object.keys(root.archives)
    .filter(isDay)
    .sort()
    .reverse()
    .slice(0, 31)
    .map((day) => ({ day, version: root.archives[day] }));
}

async function project(store: Store, { day, version }: Day, stories: Story[]) {
  // Use the existing chunked format. Replacing a date bounds the size of this
  // cache, and the version check invalidates it without mutating saved issues.
  const key = dayKey(day);
  await writeBlob(store, key, stories);
  await store.put(key, { version, ids: stories.map((s) => s.id) } satisfies Manifest);
}

/** Called only inside the atomic publication transaction after validation. */
export async function indexPublication(store: Store, { edition, version }: Publication) {
  await project(store, { day: edition.editionDate!, version }, edition.stories);
  // Each published Story has already passed the staging and edition limits.
  await Promise.all(edition.stories.map((s) => store.put(storyKey(s.id), s)));
}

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
  const categories = [s.category, ...(s.topics ?? [])].map(normalize);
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

export class ReaderArchive {
  // This object lives on one Newsroom instance. Only cache projections of
  // immutable, already committed versions, never draft or staged records.
  private loaded = new Map<string, Story[]>();
  private records = new WeakMap<Story, SearchRecord>();

  private async load(store: Store, entry: Day, wanted?: Set<number>): Promise<Story[]> {
    const cached = this.loaded.get(entry.version);
    if (cached) return cached;

    const key = dayKey(entry.day);
    const manifest = await store.get<Manifest>(key);
    let stories: Story[] | null = null;
    if (manifest?.version === entry.version) {
      // A missing permalink or counts batch requires only small ID lists.
      if (wanted && !manifest.ids.some((id) => wanted.has(id))) return [];
      stories = await readBlob<Story[]>(store, key);
    }
    if (!stories) {
      // Legacy editions predate the projections. Extract only their public
      // stories once. Never retain the HTML or other publication metadata.
      const publication = await readBlob<Publication>(store, 'version/' + entry.version);
      if (publication?.version !== entry.version || publication.edition.editionDate !== entry.day) return [];
      stories = publication.edition.stories;
      await project(store, entry, stories);
    }
    if (this.loaded.size >= 31) this.loaded.delete(this.loaded.keys().next().value!);
    this.loaded.set(entry.version, stories);
    return stories;
  }

  async lookup(store: Store, root: Root, input: unknown): Promise<Story[]> {
    if (!Array.isArray(input) || input.length > 12 || !input.every(isId)) return [];
    const ids = [...new Set(input)];
    const found = new Map<number, Story>();
    const missing = new Set(ids);
    for (const id of ids) {
      const story = await store.get<Story>(storyKey(id));
      if (story?.id === id) {
        found.set(id, story);
        missing.delete(id);
      }
    }
    for (const entry of days(root)) {
      if (!missing.size) break;
      for (const story of await this.load(store, entry, missing)) {
        if (!missing.delete(story.id)) continue;
        found.set(story.id, story);
        // Retain old permalinks after their root date eventually rotates out.
        await store.put(storyKey(story.id), story);
      }
    }
    return ids.flatMap((id) => found.get(id) ?? []);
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
    const hits = new Map<string, Hit>();
    for (const entry of days(root)) {
      if ((from && entry.day < from) || (to && entry.day > to)) continue;
      for (const story of await this.load(store, entry)) {
        let record = this.records.get(story);
        if (!record) {
          record = indexStory(story);
          this.records.set(story, record);
        }
        if (label && !record.title.startsWith(label + ':')) continue;
        if (category && category !== 'all' && !record.categories.includes(category)) continue;
        if (!terms.every((word) => record.body.includes(word))) continue;
        // Days are newest first. Preserve the latest matching publication's
        // exact copy, with one date per edition even for a repeated URL.
        const prior = hits.get(record.key);
        if (!prior) hits.set(record.key, { ...story, dates: [entry.day] });
        else if (prior.dates.at(-1) !== entry.day) prior.dates.push(entry.day);
      }
    }
    return [...hits.values()]
      .sort((a, b) => b.dates[0].localeCompare(a.dates[0]) || b.time - a.time || b.id - a.id)
      .slice(offset, offset + limit);
  }
}
