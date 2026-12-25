import { edit } from './editorial.mjs';
import { threadPath } from './thread-path.mjs';

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => escapes[c]);
const encode = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
const validId = (value) => Number.isSafeInteger(value) && value > 0;
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);

const paths = {
  menu: 'M3 6h18M3 12h18M3 18h18',
  search: 'M21 21l-5.4-5.4M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  save: 'M5 4q0-1 1-1h12q1 0 1 1v17l-7-5-7 5Z',
  comment: 'M20.5 10.5a8.5 8.5 0 0 1-8.5 8.5 10 10 0 0 1-4.2-1L3 20l1.5-5A8.5 8.5 0 1 1 20.5 10.5Z',
  moon: 'M20.8 13.5A9 9 0 0 1 10.5 3.2 9 9 0 1 0 20.8 13.5Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2M12 21v2M3 3l2 2M19 19l2 2M1 12h2M21 12h2M3 21l2-2M19 5l2-2M12 21v2',
  paper: 'M3 4h18v16H3zM3 10h18M12 10v10',
  share: 'M12 3v12M8 7l4-4 4 4M5 11H3v10h18V11h-2',
  close: 'M5 5l14 14M5 19 19 5',
  chevron: 'M6 9l6 6 6-6',
};

function ico(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
function tool(name, title, id, other = '') {
  return `<button type="button" id="${id}" class="tool" title="${title}" aria-label="${title}">${ico(name, 20)}${other}</button>`;
}

const toronto = 'America/Toronto';
const dayFmt = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: toronto,
});
const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: toronto });
const shortFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: toronto,
});
const dateFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

// Publisher dates retain the calendar day given by the source. HN timestamps
// and the edition clock are instants and are shown in Toronto time.
export function calendar(value) {
  const day = typeof value === 'string' ? value.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) return '';
  const date = new Date(day);
  return date.toISOString().slice(0, 10) === day ? dateFmt.format(date) : '';
}
function age(time) {
  const minutes = Math.max(0, (Date.now() / 1000 - time) / 60);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return Math.floor(minutes) + 'm ago';
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago';
  if (minutes < 10080) return Math.floor(minutes / 1440) + 'd ago';
  return shortFmt.format(time * 1000);
}
function ext(url, text, cls = '') {
  try {
    const target = new URL(url);
    if (['http:', 'https:'].includes(target.protocol) && !target.username && !target.password) {
      return `<a class="${cls}" href="${h(target.href)}" target="_blank" rel="noopener noreferrer">${h(text)}</a>`;
    }
  } catch {
    /* A malformed historical URL should not break the paper. */
  }
  return h(text);
}
const hn = (id) => 'https://news.ycombinator.com/item?id=' + Number(id);
export const topics = ['Technology', 'AI', 'Software', 'Science', 'Culture', 'Business', 'Games'];
const desks = topics.map((name) => ['/section/' + name.toLowerCase(), name]);
const menuLinks = [
  ['/', 'Front page'],
  ['/discussion', 'Discussions'],
  ['/show', 'Show HN'],
  ['/ask', 'Ask HN'],
  ['/launch', 'Launch HN'],
  ['/weekend', 'Weekend reads'],
  ['/archive', 'Archive'],
  ...desks,
  ['/saved', 'Saved stories'],
  ['/subscribe', 'RSS'],
  ['/about', 'About the paper'],
];
const mainLinks = [['/', 'Front Page'], ...desks, ['/show', 'Show HN'], ['/ask', 'Ask HN']];
const footerLinks = [
  ['/archive', 'Archive'],
  ['/subscribe', 'RSS'],
  ['/about', 'About'],
];
function deskHref(url, date) {
  return date && url.startsWith('/section/') ? url + '?date=' + date : url;
}
function linkList(links, path, date) {
  return links
    .map(([url, text]) => `<a href="${h(deskHref(url, date))}"${path === url ? ' aria-current="page"' : ''}>${h(text)}</a>`)
    .join('');
}
export const subNav = (links, path) =>
  `<nav class="subnav" aria-label="Browse this section">${linkList(links, path)}</nav>`;
const brand = '<a class="brand" href="/" aria-label="Hacker Times home">Hacker Times</a>';

export function front(edition) {
  // Editions from before explicit placements are already in reading order.
  return edition.stories.filter((s) => !s.placement || ['lead', 'top', 'section'].includes(s.placement));
}
export function mini(story) {
  const { id, comments, publisher, category, time } = story;
  return { id, headline: edit(story).headline, comments: count(comments), publisher, category, time };
}
export const mainStory = (s) => '/story/' + Number(s.id);

function masthead(path, stamp, date) {
  return `<header class="mast">
    <div class="utility">
      <div>${tool('menu', 'All sections', 'menu-toggle')}<a href="/search" aria-label="Search" title="Search" class="tool" id="search-toggle">${ico('search', 20)}</a></div>
      <div class="date">${dayFmt.format(stamp)}</div>
      <div>${tool('moon', 'Switch theme', 'theme', ico('sun', 20))}<a href="/saved" class="tool" aria-label="Saved stories" title="Saved stories">${ico('save', 20)}</a></div>
    </div>
    <div class="nameplate">${brand}<div class="time">Updated ${timeFmt.format(stamp)} ET</div></div>
    <div id="menu-panel" hidden><nav aria-label="All sections">${linkList(menuLinks, path, date)}</nav></div>
    <form id="quick-search" action="/search" hidden>
      <label for="query">Search all editions</label>
      <input type="search" id="query" name="q" placeholder="Stories, original HN titles and publishers" maxlength="180">
      <button class="solid">Search</button>
    </form>
    <nav class="navigation" aria-label="Main">${linkList(mainLinks, path, date)}</nav>
  </header>`;
}

export function page({
  url,
  origin,
  edition,
  date,
  body,
  title,
  desc,
  story,
  stories = [],
  status = 200,
  canonical,
}) {
  const stamp = new Date(edition.generatedAt);
  const heading = title ? title + ' — Hacker Times' : 'Hacker Times';
  const overview = desc || 'Read the latest Hacker News stories and explore trending comments.';
  const permalink = origin + (canonical || url.pathname + url.search);
  const items = new Map([...edition.stories, ...stories].map((s) => [s.id, s]));
  if (story) items.set(story.id, story);
  const model = {
    front: front(edition).map((s) => s.id),
    timestamp: edition.generatedAt,
    stories: Array.from(items.values(), mini),
  };
  const savedFront = url.pathname === '/' && !!url.searchParams.get('date');
  const stale = !url.pathname.startsWith('/archive/') && Date.now() - stamp.getTime() > 12 * 3600_000;
  const notice =
    savedFront || stale
      ? `<p class="notice">Reading a saved edition from ${dayFmt.format(stamp)}, ${timeFmt.format(stamp)} ET. <a href="/">Check for updates</a></p>`
      : '';
  const html = `<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${h(heading)}</title>
  ${edition.publicationVersion ? `<meta name="edition-version" content="${h(edition.publicationVersion)}">` : ''}
  <meta name="description" content="${h(overview)}">
  <link rel="canonical" href="${h(permalink)}">
  <link rel="alternate" type="application/rss+xml" title="Hacker Times" href="/feed.xml">
  <meta property="og:title" content="${h(title || 'Hacker Times')}">
  <meta property="og:description" content="${h(overview)}">
  <meta property="og:type" content="${story ? 'article' : 'website'}">
  <meta property="og:url" content="${h(permalink)}">
  <meta property="og:image" content="${h(origin)}/card/${story ? Number(story.id) : 'front'}.png">
  <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.svg">
  <link rel="preload" href="/masthead.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/paper.css?v=14">
  <script src="/theme.js?v=12"></script>
  <script type="application/json" id="issue">${encode(model)}</script>
  <script src="/reader.js?v=16" defer></script>
</head><body>
  <a class="skip" href="#content">Skip to stories</a>
  <div class="shell">
    ${masthead(url.pathname, stamp, date)}
    ${notice}
    <main id="content">${body}</main>
    <footer id="footer">${brand}<nav aria-label="Footer">${linkList(footerLinks, url.pathname)}</nav></footer>
  </div>
  <div id="bookmark-status" role="status"></div>
  <div id="toast" role="status" hidden></div>
</body></html>`;
  const headers = new Headers({ 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-cache' });
  if (edition.publicationVersion) headers.set('x-edition-version', edition.publicationVersion);
  return new Response(html, { status, headers });
}

export const label = (text) => `<div class="kicker">${h(text)}</div>`;
const save = (s) =>
  `<button class="bookmark" data-save="${Number(s.id)}" aria-label="Save story" aria-pressed="false" title="Save story">${ico('save', 17)}</button>`;

export function meta(s) {
  const comments = count(s.comments).toLocaleString('en-US');
  return `<div class="meta">
    ${ext(s.url, s.publisher, 'publisher')}
    <span title="Submitted to Hacker News ${new Date(s.time * 1000).toUTCString()}">${age(s.time)} on HN</span>
    <a class="comment-link" href="${mainStory(s)}#comments" data-count="${Number(s.id)}" aria-label="${comments} comments">${ico('comment', 15)}<span>${comments}</span></a>
    ${save(s)}
  </div>`;
}

function image(s, hero = false) {
  // Preserve the source image and any explicit editorial assignment. The
  // listening engraving can fill an empty hero on AI stories about sound or vision.
  let art;
  if (hero && !s.image) {
    art = edit(s).illustration;
    if (
      !art &&
      s.category === 'AI' &&
      /\b(audio|voice|speech|hear|sound|video|vision)\b/i.test(s.title + ' ' + s.summary)
    ) {
      art = {
        src: '/art/listening.webp',
        alt: 'A figure looks up at an engraved profile dissolving into a sound wave.',
      };
    }
  }
  // Resolve historical absolute URLs to the production Worker's own asset route.
  const match =
    typeof s.image === 'string' && /^(?:https:\/\/hackertimes\.ca)?(\/images\/[0-9a-f]{64})$/.exec(s.image);
  const illustration = art || s.imageKind === 'illustration';
  if ((!match && !art) || (illustration && !hero)) return '';
  const credit = illustration ? 'AI illustration' : s.imageCredit || s.publisher;
  const loading = hero ? 'fetchpriority="high"' : 'loading="lazy"';
  return `<figure class="${illustration ? 'engraving' : 'photo'}">
    <a href="${mainStory(s)}"><img src="${art ? art.src : match[1]}" ${loading} decoding="async" alt="${h(art?.alt || s.imageAlt || s.headline || s.title)}"></a>
    <figcaption>${h(credit)}</figcaption>
  </figure>`;
}

const editionLink = (day) => `<a href="/archive/${day}">${calendar(day)}</a>`;
const validDay = (day) => typeof day === 'string' && day.length === 10 && !!calendar(day);

export function item(s, variant = '', opts = {}) {
  const b = edit(s);
  const lead = variant === 'lead';
  const tag = lead ? 'h1' : 'h2';
  const kicker = opts.label || b.kind || (lead && s.category);
  const picture = lead || opts.picture ? image(s, lead) : '';
  const dates = opts.archive && Array.isArray(s.dates) ? s.dates.filter(validDay) : [];
  const history = dates.length
    ? `<p class="dates">In ${dates.length} edition${dates.length === 1 ? '' : 's'} · ${dates.slice(0, 3).map(editionLink).join(' · ')}</p>`
    : '';
  return `<article class="story ${h(variant)}${b.thin ? ' thin' : ''}" data-story="${Number(s.id)}">
    ${kicker ? label(kicker) : ''}
    <${tag}><a class="headline" href="${mainStory(s)}">${h(b.headline)}</a></${tag}>
    ${variant !== 'slim' && b.deck && !b.thin ? `<p class="deck">${h(b.deck)}</p>` : ''}
    ${meta(s)}${picture}${history}
  </article>`;
}

const section = (title, href = '') =>
  `<h2 class="section-heading">${href ? `<a href="${h(href)}">${h(title)}</a>` : h(title)}</h2>`;
export function listing(stories, opts = {}) {
  return stories.length
    ? `<div class="listing">${stories.map((s) => item(s, 'row', opts)).join('')}</div>`
    : '<p class="empty">No stories matched. <a href="/search">Search all editions</a></p>';
}

export const talkTitle = 'Trending Comments on Hacker News';
export function discussionBlock(picks, stories, single = false) {
  return picks
    .map((pick) => {
      const story = stories.find((s) => s.id === pick.storyId);
      if (!story || !validId(story.id) || !validId(pick.id)) return '';
      const thread = threadPath(story.id, pick.id);
      const replies = count(pick.replies);
      const size = replies + (replies === 1 ? ' reply' : ' replies');
      return `<article class="pick">
      ${single ? '' : `<h3><a href="${mainStory(story)}">${h(edit(story).headline)}</a></h3>`}
      <blockquote cite="${thread}"><p>“${h(pick.text)}”</p><cite><a href="${thread}">${h(pick.author)}</a></cite></blockquote>
      <a class="thread-size" href="${thread}" aria-label="${size} to ${h(pick.author)}">${ico('comment', 16)} <strong>${size}</strong></a>
    </article>`;
    })
    .join('');
}

export function discussionSection(picks, stories, mode = 'front') {
  // A null value asks the client to fetch comments. An empty array means
  // collection completed without suitable comments.
  const single = mode === 'story';
  const desk = mode === 'desk';
  if (picks?.length === 0) {
    return desk
      ? '<p class="empty">No featured comments right now. Explore the full discussions below.</p>'
      : '';
  }
  const title = single ? 'A comment that got readers talking' : `<a href="/discussion">${h(talkTitle)}</a>`;
  const head = desk ? '' : `<div class="talk-head"><h2>${title}</h2></div>`;
  const lazy = picks === null ? ` data-load-picks="${single ? Number(stories[0].id) : ''}"` : '';
  return `<section class="talk"${lazy ? ' hidden' : ''}>${head}
    <div class="picks"${lazy}>${discussionBlock(picks || [], stories, single)}</div>
  </section>`;
}

export function discussionPage(d, picks) {
  const mostDiscussed = [...d.stories].sort((a, b) => b.comments - a.comments).slice(0, 10);
  return (
    heading(talkTitle) +
    discussionSection(picks, d.stories, 'desk') +
    section('Stories with the most comments') +
    listing(mostDiscussed)
  );
}

function frontPagePlacements(edition) {
  const stories = front(edition);
  if (edition.stories.some((s) => s.placement !== undefined)) {
    // A summary's evidence level affects its display, not its published slot.
    // Leave open slots empty rather than promoting older desk previews.
    return {
      lead: stories.find((s) => s.placement === 'lead'),
      features: stories.filter((s) => s.placement === 'top'),
      desk: stories.filter((s) => s.placement === 'section'),
    };
  }
  // Preserve the old rendering for editions without explicit placements.
  const regular = [], limited = [];
  for (const s of stories) (edit(s).thin ? limited : regular).push(s);
  const [lead, ...rest] = regular.concat(limited);
  return { lead, features: rest.slice(0, 7), desk: rest.slice(7) };
}

export function frontPageOrder(edition) {
  const { lead, features, desk } = frontPagePlacements(edition);
  return lead ? [lead, ...features, ...desk] : [];
}

export function home(d, picks, date) {
  const { lead, features, desk } = frontPagePlacements(d);
  if (!lead) return '<p class="empty">The next edition is being prepared.</p>';
  const top = features.slice(0, 3);
  const below = features.slice(3, 7);
  const sections = desks.map(([href, category]) => {
    const selected = desk.filter((s) => s.category === category);
    if (!selected.length) return '';
    const rows = selected.map((s, i) => item(s, i ? 'slim' : 'brief', { picture: !i && !edit(s).thin }));
    return `<section>${section(category, deskHref(href, date))}${rows.join('')}</section>`;
  });
  return `<div id="front">
    <div class="opening">
      <section>${item(lead, 'lead')}</section>
      <aside>${top.map((s) => item(s, 'secondary', { label: edit(s).kind || s.category })).join('')}</aside>
    </div>
    <div class="columns four">${below.map((s) => item(s, 'brief')).join('')}</div>
    ${discussionSection(picks, d.stories)}
    <div class="desks">${sections.join('')}</div>
  </div>`;
}

export function heading(title, sub = '') {
  return `<header class="heading"><h1>${h(title)}</h1>${sub ? `<p>${h(sub)}</p>` : ''}</header>`;
}

function threadComment(c, depth = 0) {
  const children = c.replies || [];
  const count = children.length;
  const below = children.map((child) => threadComment(child, depth + 1)).join('');
  const byline = `<div class="by">${h(c.author)} · <time datetime="${new Date(c.time * 1000).toISOString()}">${shortFmt.format(c.time * 1000)}</time></div>`;
  const body = `${byline}<p>${h(c.text)}</p>`;
  if (!depth) return `<article class="thread-root" id="comment-${Number(c.id)}">${body}</article>` + below;
  // Stop indenting deep conversations, but keep their replies available.
  const branch = count
    ? `<details><summary>${count} ${count === 1 ? 'reply' : 'replies'}</summary><div class="${depth < 4 ? 'children' : ''}">${below}</div></details>`
    : '';
  return `<article id="comment-${Number(c.id)}" class="comment">${body}${branch}</article>`;
}

function selectedDiscussion(s, focus) {
  const replies = count(focus?.replyCount);
  const title = focus
    ? replies.toLocaleString('en-US') +
      (replies === 1 ? ' reply to ' : ' replies to ') +
      focus.comment.author
    : 'Comment thread';
  const unavailable =
    '<p class="notice">This thread is unavailable. Try refreshing or open all comments.</p>';
  return `<section id="comments" class="focused-thread" data-id="${Number(s.id)}" data-focused>
    <h2 class="section-heading">${h(title)}</h2>
    <div class="actions">
      <a href="${mainStory(s)}#comments">All ${count(s.comments).toLocaleString('en-US')} comments</a>
      <a href="#article">Back to article</a>
      <button data-refresh>Refresh</button>
    </div>
    <div id="discussion">${focus ? threadComment(focus.comment) : unavailable}</div>
  </section>`;
}

function fullDiscussion(s, picks) {
  return `${discussionSection(picks, [s], 'story')}
    <section id="comments" data-id="${Number(s.id)}">
      <h2 class="section-heading"><span id="count">${count(s.comments).toLocaleString('en-US')}</span> comments</h2>
      <div class="actions">
        <button data-order="ranked" aria-pressed="true">HN order</button>
        <button data-order="newest" aria-pressed="false">Newest</button>
        <button data-refresh>Refresh</button>
        ${ext(hn(s.id), 'Open on HN', 'small-link')}
      </div>
      <div id="discussion" aria-live="polite"><p>Loading discussion…</p></div>
    </section>`;
}

function evidence(s, b) {
  const basis = b.manual
    ? ' · AI-edited from the linked source'
    : b.deck
      ? ' · AI-edited by Hacker Times'
      : '';
  return `<details class="evidence">
    <summary>Sources &amp; editorial notes</summary>
    <dl>
      <dt>HN title</dt><dd>${ext(hn(s.id), s.title)}</dd>
      <dt>Publisher</dt><dd>${ext(s.url, s.publisher)}</dd>
      <dt>Published</dt><dd>${calendar(b.published) || 'Date unavailable'}${b.updated ? ' · Updated ' + calendar(b.updated) : ''}</dd>
      <dt>On Hacker News</dt><dd>${dayFmt.format(s.time * 1000)} · ${timeFmt.format(s.time * 1000)} ET</dd>
      <dt>Basis</dt><dd>${h(b.sourceLabel)}${basis}</dd>
      <dt>Corrections</dt><dd>${h(b.correction || 'None recorded')}</dd>
    </dl>
    <form id="correction" method="post" action="/api/report">
      <input type="hidden" name="id" value="${Number(s.id)}">
      <label for="reason">Report an error</label>
      <textarea maxlength="900" id="reason" name="reason" placeholder="Which detail should we check? Please omit personal information." required minlength="8"></textarea>
      <button class="solid">Submit report</button>
      <output role="status"></output>
    </form>
  </details>`;
}

export function storyPage(s, related, picks, focus = undefined) {
  const b = edit(s);
  const caveat = b.deck
    ? 'This brief relies on limited evidence from the ' + h(b.sourceLabel.toLowerCase()) + '.'
    : 'Only the original headline is available.';
  return `<article id="article" class="reading" data-story="${Number(s.id)}">
    ${label(b.kind || s.category)}
    <h1>${h(b.headline)}</h1>
    ${b.deck ? `<p class="standfirst">${h(b.deck)}</p>` : ''}
    ${meta(s)}
    <div class="actions">
      ${ext(s.url, 'Read original', 'solid')}
      <button class="share">${ico('share', 16)} Copy link</button>
      <a href="${mainStory(s)}#comments" class="small-link">Discussion</a>
    </div>
    ${image(s, true)}
    ${b.context ? `<p class="context">${h(b.context)}</p>` : ''}
    ${b.thin ? `<p class="notice">${caveat} Read the source for details.</p>` : ''}
    ${b.correction ? `<p class="notice"><b>Correction</b> ${h(b.correction)}</p>` : ''}
    ${evidence(s, b)}
    ${focus !== undefined ? selectedDiscussion(s, focus) : fullDiscussion(s, picks)}
    ${related?.length ? section('More from ' + s.category) + listing(related) : ''}
  </article>`;
}

export const saved = () =>
  heading('Saved stories', 'Your bookmarks are saved in this browser.') +
  `<div id="personal"><noscript>Enable JavaScript to see your bookmarks.</noscript></div>
   <div class="actions"><a href="/">Front page</a></div>`;

export const subscribe = (origin) => `<div class="reading">
  ${heading('Follow Hacker Times with RSS')}
  <p>To get the latest stories, paste this feed address into your RSS reader.</p>
  <p><a href="/feed.xml">${h(origin)}/feed.xml</a></p>
</div>`;

export function results(q, o, stories) {
  const next = new URLSearchParams({ ...o, q, offset: String(o.offset + 24) });
  const prev = new URLSearchParams({ ...o, q, offset: String(Math.max(0, o.offset - 24)) });
  const choices = topics.map((t) => `<option${t === o.category ? ' selected' : ''}>${t}</option>`).join('');
  return (
    heading('Search the paper') +
    `<form class="find" action="/search">
    <input type="search" name="q" aria-label="Search all editions" maxlength="180" value="${h(q)}" placeholder="Search original titles, publishers and articles">
    <select name="category" aria-label="Section"><option value="">All sections</option>${choices}</select>
    <label>From <input type="date" name="from" value="${h(o.from)}"></label>
    <label>To <input type="date" name="to" value="${h(o.to)}"></label>
    <button class="solid">Search</button>
  </form>
  ${section(q ? 'Results for “' + q + '”' : 'Recent stories')}
  ${listing(stories.slice(0, 24), { archive: true })}
  <div class="actions">
    ${o.offset ? `<a href="/search?${h(prev)}">Previous results</a>` : ''}
    ${stories.length > 24 ? `<a href="/search?${h(next)}">More results</a>` : ''}
  </div>`
  );
}

export function archiveIndex(days, picks) {
  return (
    heading('The archive', 'The last available edition from each UTC date.') +
    `<section class="calendar">${days.filter(validDay).map(editionLink).join('')}</section>` +
    section('From the archives') +
    listing(picks, { archive: true })
  );
}

export const about = () => `<article class="reading">
  ${heading('About Hacker Times')}
  <p>Hacker Times is an independent newspaper built from public Hacker News submissions. We link to the original reporting and to the discussions on Hacker News. We have no affiliation with Hacker News or The New York Times.</p>
  <h2>How we edit</h2>
  <p>AI-assisted headlines and summaries draw on linked sources. We keep community titles in their authors’ words and label limited evidence. You can read Hacker News comments and replies alongside the story. The comments reflect individual views. We label AI illustrations. Publisher images belong to their sources.</p>
  <h2>Reporting an error</h2>
  <p>Use “Sources &amp; editorial notes” on any story to send a correction for private review. Please leave out personal information. Approved corrections appear alongside the story.</p>
  <h2>Reading privately</h2>
  <p>Your bookmarks and reading progress stay in this browser. Removing this site’s local data clears them. Reading an article marks that story as opened. To check for new comments, the reader requests the current counts for up to ten recent story IDs. When you reach the bottom of the front page, this browser remembers which stories were on it so it can highlight new ones next time.</p>
  <h2>Credits</h2>
  <p>View the <a href="https://github.com/palpen/hacker-times-public">Hacker Times source code</a>. Discussions via Hacker News and Algolia. The masthead uses Manufacturing Consent under the <a href="/font-license">SIL Open Font License</a>.</p>
</article>`;
