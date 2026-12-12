import { edit } from './editorial.mjs';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '')
    .replace(/[&<>"']/g, (c) => entities[c]);
}

/** RSS readers use the permanent story URL to recognize a story across editions. */
export function rss(origin, edition) {
  const date = new Date(edition.generatedAt);
  const items = edition.stories
    .filter(
      (s) => Number.isSafeInteger(s.id) && s.id > 0 && !['discussion', 'section-only'].includes(s.placement),
    )
    .slice(0, 40)
    .map((s) => {
      const { headline, deck } = edit(s);
      const url = escape(origin + '/story/' + s.id);
      const submitted = s.time ? new Date(s.time * 1000) : date;
      // RSS descriptions contain HTML, which must itself be escaped inside XML.
      const description = escape(escape(deck || s.publisher));
      return `<item><title>${escape(headline || s.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid><pubDate>${submitted.toUTCString()}</pubDate><category>${escape(s.category || 'News')}</category><description>${description}</description></item>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Hacker Times</title><link>${escape(origin + '/')}</link><description>A newspaper drawn from Hacker News.</description><language>en</language><lastBuildDate>${date.toUTCString()}</lastBuildDate>${items}</channel></rss>`;
}
