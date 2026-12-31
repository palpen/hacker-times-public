// Public, read-only HN data. Algolia supplies the conversation in one request.
// Firebase supplies HN's display order and catches comments not yet indexed.
const PAGE = 10;
const MAX_COMMENTS = 1800;
const MAX_TREE_BYTES = 1_500_000;
const idOK = (n) => Number.isSafeInteger(n) && n > 0;
const nameOK = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,50}$/.test(s);
const hidden = (item) => !item || item.deleted || item.dead;
const indexURL = (id) => 'https://hn.algolia.com/api/v1/items/' + id;
const itemURL = (id) => 'https://hacker-news.firebaseio.com/v0/item/' + id + '.json';
// Keep resolved data only. Cloudflare cannot share pending I/O across requests.
const cachesByFetcher = new WeakMap();
const picksByFetcher = new WeakMap();
function memo(fetcher, storage = cachesByFetcher) {
  let cache = storage.get(fetcher);
  if (!cache) {
    cache = new Map();
    storage.set(fetcher, cache);
  }
  return cache;
}

function remember(cache, key, entry) {
  cache.delete(key);
  let bytes = entry.size;
  for (const value of cache.values()) bytes += value.size;
  while (bytes > 7_800_000 || cache.size >= 60) {
    const first = cache.keys().next().value;
    bytes -= cache.get(first).size;
    cache.delete(first);
  }
  cache.set(key, entry);
}

async function readJSON(response, limit) {
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) return { data: null, size: 1024 };
    throw Error('No usable response');
  }
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    return { data: null, size: 1024 };
  }
  const reader = response.body.getReader();
  let text = '',
    bytes = 0;
  const decoder = new TextDecoder();
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return { data: null, size: 1024 };
    }
    text += decoder.decode(part.value, { stream: true });
  }
  return { data: JSON.parse(text + decoder.decode()), size: Math.max(1024, bytes) };
}

async function read(url, fetcher, limit = 120_000, since = 0) {
  const cache = memo(fetcher);
  const cached = cache.get(url);
  const at = Date.now();
  if (cached?.until > at && cached.at >= since) return cached.data;
  let result;
  try {
    const request = since ? live(fetcher) : fetcher;
    const response = await request(url, {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      // Whole Algolia branches can take longer than single Firebase items.
      signal: AbortSignal.timeout(limit === MAX_TREE_BYTES ? 8_000 : 4_200),
    });
    result = await readJSON(response, limit);
  } catch {
    // Unlike a confirmed missing item (JSON null), a failed read can be retried immediately.
    return undefined;
  }
  // A slower read started before a refresh must not overwrite newer results.
  if ((cache.get(url)?.at ?? 0) <= at) {
    remember(cache, url, { ...result, at, until: Date.now() + (result.data ? 90_000 : 10_000) });
  }
  return result.data;
}

const entities = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
// Text only. Consumers must escape it as text, including decoded < and >.
function plain(html) {
  if (typeof html !== 'string' || html.length > 64000) return '';
  return html
    .replace(/<\/?(?:p|br|pre)\b[^>]{0,2048}>/gi, '\n\n')
    .replace(/<[^>]{1,2048}>/g, '')
    .replace(/&(lt|gt|amp|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (raw, entity) => {
      const key = entity.toLowerCase();
      if (entities[key]) return entities[key];
      const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : raw;
    })
    .replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function comment(item, parent, storyId) {
  if (
    hidden(item) ||
    item.type !== 'comment' ||
    !idOK(item.id) ||
    (item.parent_id ?? item.parent) !== parent ||
    (item.story_id != null && item.story_id !== storyId)
  )
    return null;
  const author = item.author ?? item.by,
    time = item.created_at_i ?? item.time;
  if (!nameOK(author) || !idOK(time) || time > 8_640_000_000_000) return null;
  const text = plain(item.text);
  if (!text) return null;
  const childCount = Array.isArray(item.kids) ? item.kids.filter(idOK).length : 0;
  return { id: item.id, author, time, text, replies: [], childCount };
}

async function indexed(id, fetcher, since) {
  const item = await read(indexURL(id), fetcher, MAX_TREE_BYTES, since);
  if (hidden(item) || item.id !== id || item.type !== 'story' || !Array.isArray(item.children)) return null;
  return buildTree(item, id);
}

function buildTree(item, id, start = id) {
  const all = new Map(),
    roots = [];
  function add(children, parent, into, depth) {
    if (!Array.isArray(children) || depth > 48) return;
    for (const item of children) {
      if (all.size >= MAX_COMMENTS) return;
      if (item?.story_id !== id || item.parent_id !== parent) continue;
      const row = comment(item, parent, id);
      if (!row || all.has(row.id) || row.id === id || row.id === start) continue;
      all.set(row.id, row);
      into.push(row);
      add(item.children, row.id, row.replies, depth + 1);
      row.childCount = row.replies.length;
    }
  }
  add(item.children, start, roots, 0);
  return { roots, all, author: nameOK(item.author) ? item.author : null };
}

async function official(id, fetcher, since) {
  const item = await read(itemURL(id), fetcher, 120_000, since);
  if (item === undefined) return undefined;
  return item?.id === id ? item : null;
}
const ids = (item) => (Array.isArray(item?.kids) ? [...new Set(item.kids.filter(idOK))] : []);
const recent = (a, b) => b.time - a.time || b.id - a.id;
const compact = (c) => ({ ...c, replies: [] });
const preview = (c) => ({ ...c, replies: c.replies.slice(0, 2).map(compact) });

// A new fetcher identity isolates the WeakMap memo to this request and keeps
// the normal reader and highlight caches intact. Revalidate upstream as well.
const live = (base) => (url, init) =>
  base(url, { ...init, cache: 'no-store', headers: { ...init.headers, 'Cache-Control': 'no-cache' } });

export async function focusedThread(story, commentId, options = {}) {
  const id = story?.id;
  if (!idOK(id) || !idOK(commentId) || id === commentId) return null;
  const fetcher = live(options.fetcher ?? fetch);
  const [root, source, item] = await Promise.all([
    official(id, fetcher),
    official(commentId, fetcher),
    read(indexURL(commentId), fetcher, MAX_TREE_BYTES),
  ]);
  const row = comment(source, id, id);
  if (
    hidden(root) ||
    root.type !== 'story' ||
    !ids(root).includes(commentId) ||
    !row ||
    source.parent !== id ||
    hidden(item) ||
    item.id !== commentId ||
    item.story_id !== id ||
    item.parent_id !== id ||
    item.author !== row.author ||
    item.type !== 'comment' ||
    !Array.isArray(item.children)
  )
    return null;

  // Fetch just the quoted branch. HN controls the opening text and direct
  // reply order, including removals since the search index last caught up.
  const order = ids(source).filter((k) => k !== id && k !== commentId);
  const listed = new Set(order);
  const tree = buildTree({ children: item.children.filter((k) => listed.has(k?.id)) }, id, commentId);
  const direct = new Map(tree.roots.map((c) => [c.id, c]));
  const lagging = order
    .filter((k) => !tree.all.has(k))
    .sort((a, b) => b - a)
    .slice(0, 4);
  await Promise.all(
    lagging.map(async (k) => {
      const child = comment(await official(k, fetcher), commentId, id);
      if (child) direct.set(k, { ...child, childCount: 0 });
    }),
  );
  row.replies = order.map((k) => direct.get(k)).filter(Boolean);
  row.childCount = row.replies.length;
  const total =
    Number.isSafeInteger(root.descendants) && root.descendants >= 0 ? root.descendants : (story.comments ?? 0);
  const added = direct.size - tree.roots.length;
  return { comment: row, replyCount: tree.all.size + added, total };
}

// Without the index, check both sides of each parent link up to the story.
// The browser offers expansion through six levels. Never walk unbounded input.
async function verifiedParent(parent, root, load) {
  const seen = new Set([root.id]);
  let owner, child;
  for (let depth = 0; depth < 6; depth++) {
    if (!idOK(parent) || seen.has(parent)) return null;
    seen.add(parent);
    const item = await load(parent);
    if (hidden(item) || item.type !== 'comment' || (child && !ids(item).includes(child))) return null;
    owner ??= item;
    if (item.parent === root.id) return ids(root).includes(item.id) ? owner : null;
    child = item.id;
    parent = item.parent;
  }
  return null;
}

// Algolia supplies candidate IDs and ordering. Only display the current HN
// text for this page, and exclude entire branches removed from the story.
async function newestPage(tree, root, offset, load) {
  const candidates = [];
  function add(row, parent) {
    candidates.push({ id: row.id, time: row.time, parent });
    for (const reply of row.replies) add(reply, row.id);
  }
  const top = ids(root);
  const listed = new Set(top);
  for (const row of tree.roots) if (listed.has(row.id)) add(row, root.id);
  const lagging = top.filter((id) => !tree.all.has(id)).sort((a, b) => b - a).slice(0, 3);
  let interrupted = false;
  async function verify(id, parent) {
    const item = await load(id);
    if (item === undefined) interrupted = true;
    return comment(item, parent, root.id);
  }
  const fresh = await Promise.all(lagging.map((id) => verify(id, root.id)));
  // A recovering unindexed comment could shift every later page by one.
  if (interrupted) return null;
  for (const row of fresh) if (row) add(row, root.id);
  const page = candidates.sort(recent).slice(offset, offset + PAGE);
  const rows = [];
  for (let i = 0; i < page.length; i += 4) {
    const batch = await Promise.all(
      page.slice(i, i + 4).map(({ id, parent }) => verify(id, parent)),
    );
    rows.push(...batch.filter(Boolean));
  }
  // More replaces its button and advances ten slots. Never commit a partial
  // continuation; the initial view can still show verified rows during an outage.
  if (interrupted && (offset || !rows.length)) return null;
  return { rows, count: candidates.length };
}

export async function discussion(story, options = {}) {
  const id = story?.id,
    parent = options.parentId ?? id;
  const offset = options.offset ?? 0,
    newest = options.sort === 'newest';
  const fetcher = options.fetcher ?? fetch;
  const fallback = { comments: [], total: 0, more: false, unavailable: true, author: null };
  if (!idOK(id) || !idOK(parent) || !Number.isSafeInteger(offset) || offset < 0 || offset > 5000)
    return fallback;

  // Refresh the normal cache. A continuation may land on a different Worker
  // with an older cache, so pass the earliest acceptable read time back to it.
  const refreshedAt = options.fresh ? Date.now() : idOK(options.since) ? options.since : 0;
  const since = options.fresh ? Infinity : refreshedAt;
  const reads = new Map();
  function load(key) {
    if (!reads.has(key)) reads.set(key, official(key, fetcher, since));
    return reads.get(key);
  }
  const [tree, root] = await Promise.all([indexed(id, fetcher, since), load(id)]);
  if ((!tree && !root) || (root && (hidden(root) || root.type !== 'story'))) return fallback;
  const author = nameOK(root?.by) ? root.by : (tree?.author ?? null);
  const total =
    Number.isSafeInteger(root?.descendants) && root.descendants >= 0
      ? root.descendants
      : (tree?.all.size ?? ids(root).length);
  const flat = newest && parent === id;
  if (flat) {
    if (!tree || !root) return { ...fallback, author, total };
    const page = await newestPage(tree, root, offset, load);
    if (!page) return { ...fallback, author, total };
    const { rows, count } = page;
    const more = offset + PAGE < count;
    return {
      comments: rows, total, more, author, refreshedAt,
      unavailable: false,
    };
  }
  const parentRow = tree?.all.get(parent);
  let owner = root;
  if (parent !== id) {
    if (parentRow) {
      owner = await load(parent);
      if (owner && (hidden(owner) || owner.type !== 'comment')) return fallback;
    } else {
      if (!root || (tree && !ids(root).includes(parent))) return fallback;
      owner = await verifiedParent(parent, root, load);
      if (!owner) return fallback;
    }
  }
  const available = parent === id ? tree?.roots : parentRow?.replies;
  const direct = new Map((available ?? []).map((row) => [row.id, row]));
  // Preserve preview order on expansion so offset=2 never repeats a preview.
  const officialIds = ids(owner),
    listed = new Set(officialIds);
  const order = !owner
    ? [...direct.keys()]
    : parent === id
      ? officialIds
      : [...[...direct.keys()].filter((k) => listed.has(k)), ...officialIds.filter((k) => !direct.has(k))];
  // Cap misses during index lag. In a full index outage read at most ten
  // children in batches of four, after verifying the requested parent.
  const requested = order.slice(offset, offset + PAGE);
  const missing = requested.filter((k) => !direct.has(k)).slice(0, direct.size ? 3 : PAGE);
  let interrupted = false;
  for (let i = 0; i < missing.length; i += 4) {
    await Promise.all(
      missing.slice(i, i + 4).map(async (k) => {
        const item = await load(k);
        if (item === undefined) interrupted = true;
        const row = comment(item, parent, id);
        if (row) direct.set(k, row);
      }),
    );
  }
  const count = order.length;
  // Keep the retry button at this offset instead of skipping a failed read.
  if (offset && interrupted) return { ...fallback, author, total: parent === id ? total : count };
  const rows = requested.map((k) => direct.get(k)).filter(Boolean).map(preview);
  return {
    comments: rows,
    refreshedAt,
    total: parent === id ? total : count,
    more: offset + PAGE < count,
    unavailable: !rows.length && offset < count,
    author,
  };
}

// HN does not publish comment votes. Count validated replies under a specific
// top-level comment. A popular submission alone cannot qualify a comment.
export const criteria = Object.freeze({ stories: 10, replies: 20, otherAuthors: 10, direct: 3 });

// Keep the opening intact. Never turn quoted material, a list fragment,
// a link or the middle of someone's argument into an attributed lead.
function opening(text) {
  const paragraph = text.split(/\n\s*\n/, 1)[0].trim();
  if (
    !/^[\p{L}\d]/u.test(paragraph) ||
    /(?:https?:|www\.|[<>]|\[\d+\]|\x60|\.{3}|…|\b(?:idiot|moron|fuck|bullshit|shit|suicide)\b)/iu.test(
      paragraph,
    )
  )
    return;
  const ends = paragraph.matchAll(/[.!?]["'”’)]?(?=\s|$)/gu);
  let quote = '';
  for (const end of ends) {
    const part = paragraph.slice(0, end.index + end[0].length);
    if (part.length > 265) break;
    if (/\b(?:e\.g|i\.e|etc|Dr|Mr|Ms|Mrs|vs|[A-Z])\.$/.test(part)) continue;
    quote = part;
    if (quote.endsWith('?') || quote.length >= 125) break;
  }
  if (
    quote.length < 56 ||
    quote.split(/\s+/).length < 10 ||
    quote.split('"').length % 2 === 0 ||
    /^(?:this|that|it|they|he|she) (?:is|was|are|were|would be) (?:a |an )?(?:great|good|bad|nice|terrible|awesome|amazing)\b/i.test(
      quote,
    )
  )
    return;
  return quote;
}

function candidates(tree, storyId) {
  const out = [];
  for (const root of tree.roots) {
    const direct = root.replies.length;
    if (direct < criteria.direct) continue;
    const text = opening(root.text);
    if (!text) continue;
    const people = new Set([root.author]);
    let replies = 0,
      lastReply = 0;
    const visit = (row) => {
      for (const child of row.replies) {
        replies++;
        people.add(child.author);
        lastReply = Math.max(lastReply, child.time);
        visit(child);
      }
    };
    visit(root);
    if (replies < criteria.replies || people.size - 1 < criteria.otherAuthors) continue;
    out.push({
      storyId,
      id: root.id,
      author: root.author,
      text,
      direct,
      replies,
      participants: people.size,
      lastReply,
    });
  }
  return out;
}

function rank(items, now, limit) {
  const weight = (pick) => {
    const ageHours = Math.max(0, now / 1000 - pick.lastReply) / 3600;
    // A long back-and-forth between two accounts adds little. Prefer breadth,
    // then depth and direct replies, halving the weight after one day of silence.
    // Prefer a specific question, explanation or measurement over bare praise.
    const insight =
      /\?|\b(?:because|reason|instead|whereas|how|why|which|depends on|compared|in practice|for example|if|measured|tested|than|despite|unless|without|costs?|results?|tried|trade-?off)\b|\d+\s*(?:%|(?:ms|seconds|hours|days|weeks|months|years|times|x)\b)/i.test(
        pick.text,
      );
    const usefulness = insight ? 1 : pick.text.length >= 100 ? 0.82 : 0.28;
    return (
      (usefulness *
        (pick.participants -
          1 +
          0.4 * Math.min(pick.replies, pick.participants * 2) +
          Math.min(40, pick.direct))) /
      (1 + ageHours / 24)
    );
  };
  const seen = new Set(),
    writers = new Set(),
    result = [];
  for (const pick of [...items].sort((a, b) => weight(b) - weight(a) || b.replies - a.replies || b.id - a.id)) {
    if (seen.has(pick.storyId) || writers.has(pick.author)) continue;
    seen.add(pick.storyId);
    writers.add(pick.author);
    result.push(pick);
    if (result.length >= limit) break;
  }
  return result;
}

// Cache compact statistics, not full conversations, at the edge. One key per
// story lets adjacent editions reuse work even if the article order changes.
const pickPrefix = 'https://hackertimes.ca/__private_discussion_cache/v1/';
const pickTTL = 600_000;
const retryTTL = 60_000;
const maxPickBytes = 128_000;

function validPicks(items, id) {
  return (
    Array.isArray(items) &&
    items.length <= MAX_COMMENTS / criteria.replies &&
    items.every(
      (p) =>
        p?.storyId === id &&
        idOK(p.id) &&
        nameOK(p.author) &&
        typeof p.text === 'string' &&
        p.text.length <= 265 &&
        opening(p.text) === p.text &&
        idOK(p.lastReply) &&
        idOK(p.direct) &&
        idOK(p.replies) &&
        idOK(p.participants) &&
        p.direct >= criteria.direct &&
        p.direct <= p.replies &&
        p.replies >= criteria.replies &&
        p.replies <= MAX_COMMENTS &&
        p.participants > criteria.otherAuthors &&
        p.participants <= p.replies + 1,
    )
  );
}

async function cachedPicks(id, now, memory, edge) {
  const key = pickPrefix + id;
  const cached = memory.get(key);
  if (cached?.until > now) return cached.data;
  if (!edge) return null;
  try {
    const hit = await edge.match(key);
    if (!hit) return null;
    const { data: entry, size } = await readJSON(hit, maxPickBytes);
    if (
      Number.isSafeInteger(entry?.until) &&
      entry.until > now &&
      entry.until <= now + pickTTL &&
      validPicks(entry.data, id)
    ) {
      remember(memory, key, { data: entry.data, size, until: entry.until });
      return entry.data;
    }
  } catch {
    /* Treat unavailable or malformed edge data as a cold cache. */
  }
  return null;
}

async function savePicks(id, data, now, ttl, memory, edge) {
  const key = pickPrefix + id;
  const until = now + ttl;
  const body = JSON.stringify({ data, until });
  const size = new TextEncoder().encode(body).byteLength;
  if (size > maxPickBytes) return;
  remember(memory, key, { data, size, until });
  if (!edge) return;
  try {
    await edge.put(
      key,
      new Response(body, {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=' + ttl / 1000,
        },
      }),
    );
  } catch {
    /* Isolate memory still serves this result. */
  }
}

// The caller gates live reads on LIVE_FETCH_ENABLED. A cached-only request
// returns null if a story needs fetching, and [] for a known empty selection.
// A full cold read uses at most 10 upstream reads and 20 Cache API operations.
export async function highlights(stories, options = {}) {
  const { fetcher = fetch, now = Date.now(), limit = 3, cachedOnly = false } = options;
  if (!idOK(limit)) return [];
  const eligible = stories
    .filter((s) => idOK(s.id) && s.comments > criteria.replies)
    .sort((a, b) => b.comments - a.comments || b.id - a.id);
  const ids = [...new Set(eligible.map((s) => s.id))].slice(0, criteria.stories);
  const memory = memo(fetcher, picksByFetcher);
  const edge = options.cache ?? (options.fetcher ? null : globalThis.caches?.default);
  const picks = [];
  for (let start = 0; start < ids.length; start += 4) {
    const batch = await Promise.all(
      ids.slice(start, start + 4).map(async (id) => {
        const saved = await cachedPicks(id, now, memory, edge);
        if (saved || cachedOnly) return saved;
        // Do not retain ten full raw trees for these compact picks.
        const tree = await indexed(id, live(fetcher));
        const items = tree ? candidates(tree, id) : [];
        await savePicks(id, items, now, tree ? pickTTL : retryTTL, memory, edge);
        return items;
      }),
    );
    if (batch.includes(null)) return null;
    picks.push(...batch.flat());
  }
  return rank(picks, now, limit).map((item) => ({ ...item }));
}
