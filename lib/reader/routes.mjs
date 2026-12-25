import { inStorySection } from '../games-topic';
import { call, enabled } from '../production/runner';
import { boundedBody, RequestError } from '../security';
import { readerAsset } from './assets.mjs';
import { socialCard } from './card.mjs';
import { discussion, focusedThread, highlights } from './discussion.mjs';
import { edit } from './editorial.mjs';
import { rss } from './rss.mjs';
import * as view from './views.mjs';

// Keep canonical, share and feed URLs stable across the www and workers.dev hosts.
const origin = 'https://hackertimes.ca';
const formats = new Map([
  ['/show', 'Show HN'],
  ['/ask', 'Ask HN'],
  ['/launch', 'Launch HN'],
]);
const pages = new Set([
  '/',
  '/about',
  '/subscribe',
  '/saved',
  '/archive',
  '/search',
  '/weekend',
  '/discussion',
  '/feed.xml',
  ...formats.keys(),
]);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const idPattern = /^[1-9]\d{0,14}$/;
const redirect = (location) => new Response(null, { status: 301, headers: { location } });
const missing = () => new Response('Not found', { status: 404 });
const json = (data) => Response.json(data, { headers: { 'Cache-Control': 'no-store' } });

function resource(body, type, seconds) {
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=' + seconds,
    },
  });
}

async function edition(env, date) {
  if (date && !datePattern.test(date)) throw new RequestError('Invalid date');
  const { edition, version } = await call(env, 'edition', date ? { date, reader: true } : {});
  return { ...edition, publicationVersion: version };
}

async function commentCount(story) {
  try {
    const response = await fetch('https://hacker-news.firebaseio.com/v0/item/' + story.id + '.json', {
      redirect: 'manual',
      signal: AbortSignal.timeout(3500),
    });
    if (response.ok) {
      const item = JSON.parse(await boundedBody(response, 120000, 3500));
      if (
        item?.type === 'story' &&
        item.id === story.id &&
        !item.dead &&
        !item.deleted &&
        Number.isSafeInteger(item.descendants) &&
        item.descendants >= 0
      )
        return item.descendants;
    } else await response.body?.cancel();
  } catch {
    /* Keep the count from the published edition. */
  }
  return story.comments;
}

async function counts(env, params) {
  const ids = [
    ...new Set(
      (params.get('ids') || '')
        .split(',', 12)
        .filter((id) => idPattern.test(id))
        .map(Number),
    ),
  ];
  if (!ids.length) return json({});
  const stories = await call(env, 'reader-stories', { ids });
  const details = params.get('details') === '1';
  const entries = await Promise.all(
    stories.map(async (story) => {
      const comments = await commentCount(story);
      return [story.id, details ? { ...view.mini(story), comments } : comments];
    }),
  );
  return json(Object.fromEntries(entries));
}

// Resolve the story against published data before contacting either comments API.
async function conversation(env, match, params) {
  enabled(env.LIVE_FETCH_ENABLED, 'Live comments');
  const [, action, id] = match;
  if (action === 'discussion' && !id) return missing();
  const story = id && (await call(env, 'reader-story', { id: Number(id) }));
  if (id && !story) return missing();
  if (action === 'discussion') {
    return json(
      await discussion(story, {
        fresh: params.get('refresh') === '1',
        since: Number(params.get('since')),
        sort: params.get('sort'),
        offset: Number(params.get('offset') || 0),
        parentId: Number(params.get('parent') || id),
      }),
    );
  }
  const stories = story ? [story] : (await edition(env, params.get('date'))).stories;
  const limit = story ? 1 : Math.max(1, Math.min(3, parseInt(params.get('limit'), 10) || 3));
  return json({ body: view.discussionBlock(await highlights(stories, { limit }), stories, !!story) });
}

async function card(env, id) {
  const story =
    id === 'front'
      ? view.frontPageOrder(await edition(env))[0]
      : await call(env, 'reader-story', { id: Number(id) });
  if (!story) return missing();
  const copy = edit(story);
  const bytes = await socialCard({
    ...copy,
    publisher: story.publisher,
    kind: copy.kind || story.category,
    date: copy.published || story.time,
  });
  return resource(bytes, 'image/png', id === 'front' ? 300 : 86400);
}

function missingPage(render) {
  return render(
    'Page not found',
    view.heading('Page not found') + '<p><a href="/">Return to the front page</a></p>',
    { status: 404 },
  );
}

async function storyPage(story, current, params, render, live) {
  if (!story) return missingPage(render);
  const copy = edit(story);
  const related = current.stories
    .filter((other) => other.category === story.category && inStorySection(other, story.category) &&
      other.id !== story.id && !edit(other).thin)
    .slice(0, 3);
  let focus,
    picks = [];
  if (params.has('thread')) {
    const selected = params.get('thread');
    if (!idPattern.test(selected)) return missingPage(render);
    // Resolve this branch before the browser jumps to #comments. A missing
    // branch has an explicit unavailable state, never a different conversation.
    focus = live ? await focusedThread(story, Number(selected)) : null;
    if (focus) story = { ...story, comments: focus.total };
  } else if (live) {
    picks = await highlights([story], { limit: 1, cachedOnly: true });
  }
  return render(copy.headline, view.storyPage(story, related, picks, focus), {
    story,
    desc: copy.deck || story.title,
    canonical: '/story/' + story.id,
  });
}

/** The production Worker applies its method, CSP and HEAD policies to all reader routes. */
export async function readerRoute(request, env) {
  const url = new URL(request.url);
  const { pathname: path, searchParams: params } = url;
  // Preserve shared links produced by the original reader. Only carry
  // known sections and encoded search fields to a same-site destination.
  if (path === '/' && (params.has('section') || params.has('q'))) {
    const section = view.topics.find((name) => name.toLowerCase() === params.get('section')?.toLowerCase());
    const q = (params.get('q') || '').trim().slice(0, 180);
    const day = params.get('date');
    if (q) {
      const target = new URLSearchParams({ q });
      if (section) target.set('category', section);
      if (datePattern.test(day)) {
        target.set('from', day);
        target.set('to', day);
      }
      return redirect('/search?' + target);
    }
    if (section)
      return redirect('/section/' + section.toLowerCase() + (datePattern.test(day) ? '?date=' + day : ''));
  }
  const asset = readerAsset(request);
  if (asset) return asset;
  if (path === '/robots.txt') {
    return resource(
      'User-agent: *\nDisallow: /api/\nDisallow: /search\nDisallow: /saved\n',
      'text/plain;charset=utf-8',
      86400,
    );
  }
  if (/^\/(?:developing-news(?:\/.*)?|catch-up\/?|briefing(?:\/(?:morning|evening|sunday))?\/?)$/.test(path))
    return redirect('/');
  if (/^\/feed\/(?:morning|evening|sunday)\.xml$/.test(path)) return redirect('/feed.xml');
  if (path === '/api/counts') {
    enabled(env.LIVE_FETCH_ENABLED, 'Live comments');
    return counts(env, params);
  }
  const api = path.match(/^\/api\/(discussion|exchanges)(?:\/([1-9]\d{0,14}))?$/);
  if (api) return conversation(env, api, params);
  const image = path.match(/^\/card\/(front|[1-9]\d{0,14})\.png$/);
  if (image) return card(env, image[1]);

  const storyId = path.match(/^\/story\/([1-9]\d{0,14})$/)?.[1];
  const archiveDate = path.match(/^\/archive\/(\d{4}-\d{2}-\d{2})$/)?.[1];
  const topic = view.topics.find((name) => path === '/section/' + name.toLowerCase());
  if (!pages.has(path) && !storyId && !archiveDate && !topic) return null;

  // Render directly from the immutable published edition, including editions
  // whose stored HTML predates this layout. Nothing is republished on a read.
  const date = archiveDate || (path === '/' || topic ? params.get('date') : null);
  const current = await edition(env, date);
  if (path === '/feed.xml') return resource(rss(origin, current), 'application/rss+xml;charset=utf-8', 240);

  const render = (title, body, options = {}) => {
    const page = view.page({ url, origin, edition: current, date, title, body, ...options });
    page.headers.set('Cache-Control', 'no-store');
    return page;
  };
  const list = (title, stories, description = '', before = '', options = {}) =>
    render(title, view.heading(title, description) + before + view.listing(stories, options), { stories });
  const search = (q, options) => call(env, 'reader-search', { q, options });
  const live = env.LIVE_FETCH_ENABLED === 'true';
  if (path === '/') {
    // On a cold cache, the client loads highlights separately. The front page
    // and its health checks never wait for Hacker News or Algolia.
    const picks = live ? await highlights(current.stories, { cachedOnly: true }) : [];
    return render('', view.home(current, picks, date));
  }
  if (storyId) {
    const id = Number(storyId);
    const story = current.stories.find((item) => item.id === id) || (await call(env, 'reader-story', { id }));
    return storyPage(story, current, params, render, live);
  }
  if (topic) {
    const stories = current.stories.filter((s) => inStorySection(s, topic));
    // The Games desk combines cross-listed stories with supplemental selections.
    // Choose the ranked 16 before applying the reader's presentation order.
    if (topic === 'Games' && current.stories.some((s) => s.gamesTopicVersion === 1)) {
      stories.sort((a, b) => (b.editorialScore ?? 0) - (a.editorialScore ?? 0) || b.time - a.time || a.id - b.id);
      stories.splice(16);
    }
    return list(
      topic,
      stories.sort((a, b) => Number(edit(a).thin) - Number(edit(b).thin)),
    );
  }
  if (archiveDate) {
    return list(
      'Edition of ' + view.calendar(archiveDate),
      view.front(current),
      'Saved front page · ' + current.generatedAt.slice(11, 16) + ' UTC',
      '<p><a class="small-link" href="/archive">All dates</a></p>',
    );
  }
  if (formats.has(path)) {
    const kind = formats.get(path);
    return list(
      kind,
      await search(kind, { limit: 25 }),
      'In the words of the people who posted them.',
      view.subNav([...formats], path),
      { archive: true },
    );
  }
  switch (path) {
    case '/subscribe':
      return render('RSS', view.subscribe(origin));
    case '/about':
      return render('About the paper', view.about());
    case '/saved':
      return render('Saved stories', view.saved());
    case '/discussion': {
      const picks = live ? await highlights(current.stories, { limit: 6 }) : [];
      return render(view.talkTitle, view.discussionPage(current, picks));
    }
    case '/archive': {
      const { dates } = await call(env, 'archive', { reader: true });
      const oldest = dates.length ? await edition(env, dates.at(-1)) : current;
      const picks = view.front(oldest).slice(0, 6);
      return render('The archive', view.archiveIndex(dates, picks), { stories: picks });
    }
    case '/search': {
      const q = (params.get('q') || '').trim().slice(0, 180);
      const options = {
        category: (params.get('category') || '').slice(0, 40),
        from: (params.get('from') || '').slice(0, 10),
        to: (params.get('to') || '').slice(0, 10),
        offset: Math.max(0, Math.min(10000, parseInt(params.get('offset'), 10) || 0)),
        limit: 25,
      };
      const stories = await search(q, options);
      return render('Search', view.results(q, options, stories), { stories });
    }
    case '/weekend': {
      const recent = await search('', { limit: 240 });
      const stories = recent
        .filter(
          (s) =>
            !edit(s).thin &&
            /\b(history|why|inside|lessons|how|essay|design|research|deep dive|journey)\b/i.test(s.title),
        )
        .slice(0, 14);
      return list('Weekend reads', stories, 'Longer reads and discoveries from the archive.');
    }
  }
  return null;
}
