import { approvedEdits } from './approved-edits.mjs';

// Each brief is tied to the exact HN submission and publisher URL. Dates come
// from publisher metadata or the visible byline, never a URL or submission time.
// A new submission of the same URL gets fresh copy. No client requests.
const briefs = new Map([
  [
    50857431,
    {
      url: 'https://openai.com/index/introducing-gpt-6-3-astra/',
      illustration: {
        src: '/art/listening.webp',
        alt: 'A figure looks up at an engraved profile dissolving into a sound wave.',
      },
      headline: 'GPT-6.3 Astra can follow sound and motion together',
      deck: 'In an OpenAI demo, Astra watched an AI-generated tennis rally from a single angle. It used the sound of each racket hit and the movement of the ball to estimate its path in three dimensions.',
      context:
        'OpenAI says the model can replay a few seconds of a long video at a higher frame rate or listen again to a short exchange. The company is rolling out audio and video analysis in ChatGPT, Codex and its API.',
    },
  ],
  [
    50859578,
    {
      url: 'https://portablemarkdown.com',
      headline: 'Portable Markdown puts a printed page in a text file',
      deck: 'A .pmd file holds the text, fonts, styles and pictures. Its rules go down to how to round a number so the same words land on the same lines across machines.',
      context:
        'The draft format keeps form answers and annotations separate from the page layout. The browser demo lets you edit a sample invoice and watch the printed version change.',
    },
  ],
  [
    50860580,
    {
      url: 'https://github.com/jart/cosmopolitan/releases/tag/5.0.0',
      published: '2026-12-10T23:29:11Z',
      headline: 'Cosmopolitan 5 fixes a Windows file lock that SQLite needs',
      deck: 'The C library also adds C11 threads and changes how it allocates memory when several threads are running.',
      context:
        'Cosmopolitan lets developers compile a single C or C++ program that runs natively on Windows, macOS, Linux and several BSDs. The release also turns errno values into constants, so they work in ordinary switch statements.',
    },
  ],
  [
    50859662,
    {
      url: 'https://moreisdifferent.blog/p/detecting-random-number-generator',
      published: '2026-12-10T23:58:25Z',
      updated: '2026-12-11T21:00:23.201Z',
      headline: 'A search for random numbers flags 419 scientific papers',
      deck: 'Dan Elton screened about eight million papers for signs that researchers had used random number generators without saying so. His desktop GPU spent eight to nine days on the job.',
      context:
        'Elton compared tables, supplementary files and even the coordinates of dots in PDF charts with sequences from known generators. A match warrants a closer look. It cannot establish why the numbers were used.',
    },
  ],
  [
    50857365,
    {
      url: 'https://jank-lang.org/blog/2026-12-11-clojurenative/',
      published: '2026-12-11',
      headline: 'The Clojure dialect jank gets a new name, ClojureNative',
      deck: 'Developer Jeaye Wilkerson plans to switch the command to cljn and the file extension to .cljn before the beta. The old names will work during the transition.',
      context:
        'Wilkerson says Clojure creator Rich Hickey offered him the use of the Clojure name at Clojure Conj. The change also reaches the package name, GitHub organization and reader conditionals.',
    },
  ],
  [
    50859326,
    {
      url: 'https://artificialanalysis.ai/articles/gpt-6-3-astra-new-number-two-intelligence',
      published: '2026-12-11',
      headline: 'Astra trails Fable by one point at a quarter of the cost',
      deck: 'At maximum effort, GPT-6.3 Astra scored 64 on the Artificial Analysis Intelligence Index, just behind Claude Fable 5.2 at 65. Each task cost $6.13 versus $26.54.',
      context:
        'The trade-off shows up on a separate test that rewards a model for admitting when it does not know the answer. Artificial Analysis measured a 64% hallucination rate for Astra, up from 59% for GPT-6.2 Astra.',
    },
  ],
  [
    50850418,
    {
      url: 'https://openface.co/',
      headline: 'OpenFace asks volunteers to keep rare AI models online',
      deck: 'The archive uses BitTorrent and web mirrors to distribute model files and datasets. Volunteers can set a disk limit and give priority to files with the fewest copies.',
      context:
        'People who already have the weights in their Hugging Face cache can share them without storing a second copy. OpenFace checks downloads against the catalog’s SHA-256 hashes.',
    },
  ],
  [
    50854703,
    {
      url: 'https://blog.cryptographyengineering.com/2026/12/11/stop-the-stop-csam-act/',
      published: '2026-12-11T15:48:04Z',
      headline: 'Why a cryptographer opposes the STOP CSAM Act',
      deck: 'Matthew Green says lawmakers added the measure to the 2027 defense authorization bill. He argues it could pressure cloud providers to scan customers’ encrypted backups.',
      context:
        'Green’s concern is civil liability. He argues that the threat of lawsuits could make scanning routine even for photos that people store privately and never share.',
    },
  ],
  [
    50857341,
    {
      url: 'https://www.swissre.com/reinsurance/insights/waymo-safety.html',
      published: '2026-12-10T16:09:20+01:00',
      updated: '2026-12-11T12:49:57+01:00',
      headline: 'Swiss Re finds far fewer insurance claims for Waymo',
      deck: 'Across 220.7 million driverless miles, the insurer found 94% fewer property damage claims and 95% fewer injury claims than for human drivers in the same ZIP codes.',
      context:
        'The study covers Atlanta, Austin, Los Angeles, Phoenix and the San Francisco Bay Area. Its measure is how often third parties filed liability claims. Crashes without a claim fall outside that measure.',
    },
  ],
  [
    50817238,
    {
      url: 'https://www.rollingstone.com/music/music-news/vevo-ending-operations-music-videos-1235672327/',
      published: '2026-12-08T21:16:22Z',
      updated: '2026-12-10T13:13:36Z',
      headline: 'Vevo is shutting down. Its videos will stay on YouTube.',
      deck: 'The company’s board plans to wind down sales and video operations by March 30, 2027, more than 17 years after the music labels and Google launched Vevo.',
      context:
        'Rolling Stone reports that Sony and Universal will take over sales and video operations. Viewers will still be able to watch the videos Vevo distributed on YouTube.',
    },
  ],
  [
    50838363,
    {
      url: 'https://simedw.com/2026/12/10/skiva-retro-console/',
      published: '2026-12-10',
      headline: 'I built a retro game console for my kids',
      deck: 'Simon Edwardsson’s kids pick a game by dropping a tiny 3D-printed record onto the console. When playtime runs out, the game saves itself.',
      context:
        'Each child has a personal token, a daily allowance of minutes and separate saves. A Raspberry Pi 5 runs the Rust app and reads the NFC tag inside each record.',
    },
  ],
  [
    50849793,
    {
      url: 'https://www.techspot.com/news/114731-42-state-attorneys-general-move-block-characterai-sale.html',
      published: '2026-11-27T09:44:00-05:00',
      headline: '42 states object to the sale of Character.AI chat histories',
      deck: 'The proposed bankruptcy sale covers more than 21 million U.S. accounts, including 2.1 million registered to minors. TechSpot reports users have no way to delete their conversations before the transfer.',
      context:
        'The attorneys general say the plan lacks safeguards for the people whose messages would change hands. The company stores conversations that can span weeks or months.',
    },
  ],
  [
    50860362,
    {
      url: 'https://posthog.com/blog/posthog-attack-dec-2026',
      published: '2026-12-11',
      headline: 'PostHog says an intruder stole 329 AI provider keys',
      deck: 'The company says the attacker also saw names and email addresses for 321 customers. PostHog says it contacted those customers directly.',
      context:
        'PostHog dates the intrusion to December 6–8. Its security team says the affected keys had reached the service in plain text in material such as chat logs and traces.',
    },
  ],
  [
    50836021,
    {
      url: 'https://blog.cloudflare.com/1111-withdrawal-from-belgium/',
      published: '2026-12-10T10:00:00Z',
      headline: 'Cloudflare plans to pull its public DNS service from Belgium',
      deck: 'The company says a court order prompted its decision to stop serving 1.1.1.1 to users whose IP addresses place them in Belgium.',
    },
  ],
]);

const clean = (value) =>
  typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
const iso = (value) => {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(
      value,
    )
  )
    return null;
  const day = value.slice(0, 10);
  return Number.isFinite(Date.parse(value)) && new Date(day).toISOString().slice(0, 10) === day
    ? value
    : null;
};
const published = (value) => {
  const date = iso(value);
  return date && Date.parse(date) <= Date.now() ? date : null;
};
const briefFor = (s) => {
  const b = briefs.get(s.id);
  return b && b.url === s.url && s.summarySource !== 'unavailable' ? b : null;
};

const labels = new Map([
  ['article', 'Article'],
  ['archived_summary', 'Earlier summary'],
  ['publisher_feed', 'Publisher feed'],
  ['page_description', 'Page description'],
  ['hn_post', 'HN post'],
  ['unavailable', 'Original title'],
]);
const incomplete =
  /(?:…|\.{3}|\b(?:supplied|provided) (?:text|source|excerpt|description)|\b(?:description|excerpt|text) (?:cuts off|ends abruptly|is truncated)|\bsummary unavailable\b|\bprovides no further details\b)/i;
const allowedFields = new Set([
  'storyId',
  'sourceUrl',
  'inputSummary',
  'approved',
  'articlePublishedAt',
  'articleUpdatedAt',
  'longSummary',
  'correction',
]);
const validCopy = (text, limit) =>
  typeof text === 'string' &&
  text.length <= limit &&
  !!text.trim() &&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text);

// Every field is validated together. Never apply part of a malformed correction.
export function validApprovedEdit(row) {
  if (!row || row.approved !== true || Object.keys(row).some((key) => !allowedFields.has(key)))
    return false;
  if (
    !Number.isSafeInteger(row.storyId) ||
    row.storyId <= 0 ||
    !validCopy(row.sourceUrl, 2500) ||
    typeof row.inputSummary !== 'string' ||
    row.inputSummary.length > 900
  )
    return false;
  try {
    const url = new URL(row.sourceUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
  } catch {
    return false;
  }
  const { articlePublishedAt: first, articleUpdatedAt: last, longSummary, correction } = row;
  if (first !== undefined && !published(first)) return false;
  if (last !== undefined && !published(last)) return false;
  if (first && last) {
    // Day-only metadata cannot establish which event happened first within a day.
    const bothTimed = first.includes('T') && last.includes('T');
    if (bothTimed ? Date.parse(first) > Date.parse(last) : first.slice(0, 10) > last.slice(0, 10))
      return false;
  }
  if (correction !== undefined && !validCopy(correction, 600)) return false;
  if (longSummary !== undefined && (!validCopy(longSummary, 1800) || incomplete.test(longSummary)))
    return false;
  return !!(first || last || longSummary || correction);
}

// Compare original strings before cleaning or substituting a curated brief.
// A duplicate revision is ambiguous, so neither entry should be rendered.
function approvedFor(s) {
  let match;
  for (const row of approvedEdits) {
    if (row?.storyId !== s.id || row?.sourceUrl !== s.url || row?.inputSummary !== s.summary) continue;
    if (match || !validApprovedEdit(row)) return null;
    match = row;
  }
  return match;
}

const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
function repeats(copy, existing) {
  if (!copy) return true;
  const tokens = words(copy);
  const prior = new Set(words(existing));
  if (!tokens.length || words(existing).join(' ').includes(tokens.join(' '))) return true;
  // Avoid repeating an entire headline with only articles or punctuation added.
  return (
    tokens.length >= 5 &&
    tokens.filter((w) => !prior.has(w)).length <= 1 &&
    tokens.every((w) => prior.has(w) || /^(?:the|a|an|is|are|has|have|to|and)$/.test(w))
  );
}
function distinct(text, existing) {
  if (!text || incomplete.test(text) || repeats(text, existing)) return '';
  if (text.startsWith(existing) && /^[.!?]?\s/.test(text.slice(existing.length))) {
    const rest = text.slice(existing.length).replace(/^[.!?]?\s+/, '');
    if (rest && /[.!?]$/.test(rest) && /^[\p{Lu}\d]/u.test(rest)) return rest;
  }
  return text;
}

/** Plain copy. The renderer must escape fields as text. kind is displayed separately. */
export function edit(story) {
  const s = story ?? {};
  const approved = approvedFor(s);
  const original = clean(s.title);
  const b = briefFor(s);
  const tag = original.match(/^(show|ask|launch)\s+hn\s*:\s*(?=\S)/i);
  const kind = tag ? tag[1][0].toUpperCase() + tag[1].slice(1).toLowerCase() + ' HN' : '';
  const prose = clean(s.summary);
  const shorter = clean(s.shortSummary);
  const broken = s.summarySource === 'unavailable' || incomplete.test(prose || shorter);
  const selfPost = s.summarySource === 'hn_post';
  const keepTitle = !!tag || selfPost || broken || incomplete.test(clean(s.headline));
  let headline =
    b?.headline ||
    (keepTitle && original ? original.slice(tag?.[0].length ?? 0) : clean(s.headline)) ||
    original;
  // Retain known vintage without inventing a day from an HN year suffix.
  const year = original.match(/[(\[]((?:1\d{3}|20\d\d))[)\]](?:\s*\[pdf\])?$/i)?.[1];
  if (year && !headline.includes(year)) headline += ' (' + year + ')';
  const deck = b?.deck || (broken ? '' : distinct(shorter, headline) || distinct(prose, headline));
  const context =
    distinct(clean(approved?.longSummary), deck || headline) ||
    b?.context ||
    (broken ? '' : distinct(prose, deck || headline));
  return {
    headline,
    deck,
    context: repeats(context, headline) ? '' : context,
    kind,
    sourceLabel: b ? 'Article' : broken ? 'Original title' : labels.get(s.summarySource) || 'Source',
    sourceUrl: b?.url || clean(s.url),
    published:
      approved?.articlePublishedAt ||
      published(s.articlePublishedAt) ||
      published(s.publishedAt) ||
      b?.published ||
      null,
    updated:
      approved?.articleUpdatedAt ||
      published(s.articleUpdatedAt) ||
      published(s.articleModifiedAt) ||
      b?.updated ||
      null,
    correction: clean(approved?.correction),
    manual: !!b,
    illustration: b?.illustration,
    thin: !b && (broken || !deck || !['article', 'hn_post'].includes(s.summarySource)),
  };
}
