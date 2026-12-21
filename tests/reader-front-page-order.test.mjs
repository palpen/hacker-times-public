import test from 'node:test';
import assert from 'node:assert/strict';
import { frontPageOrder, home } from '../lib/reader/views.mjs';

const at = Date.parse('2026-12-21T18:30:00.000Z') / 1000;
const story = (id, placement, hours, thin = false) => ({
  id, placement, time: at - hours * 3600, category: 'Culture',
  title: 'Example story ' + id, headline: 'Example story ' + id,
  summarySource: thin ? 'unavailable' : 'article',
  summary: thin ? '' : 'This article describes an example.',
  shortSummary: thin ? '' : 'This article describes an example.',
  url: 'https://example.org/' + id, publisher: 'Example Press', comments: 2,
});

test('a well-sourced four-day-old section story cannot displace recent features with limited copy', () => {
  const lead = story(1, 'lead', 3, true);
  const first = story(2, 'top', 1, true);
  const second = story(3, 'top', 2);
  const section = story(4, 'section', 96);
  const sectionOnly = story(5, 'section-only', 6);
  const edition = { stories: [section, lead, first, second, sectionOnly] };
  assert.deepEqual(frontPageOrder(edition).map(s => s.id), [1, 2, 3, 4]);
  const html = home(edition, []);
  const [opening, desks] = html.split('<div class="desks">');
  assert.match(opening, /<h1><a class="headline" href="\/story\/1">/);
  assert.ok(opening.indexOf('href="/story/2"') < opening.indexOf('href="/story/3"'));
  assert.doesNotMatch(opening, /href="\/story\/4"/);
  assert.match(desks, /href="\/story\/4"/);
  assert.doesNotMatch(html, /href="\/story\/5"/);
});

test('front page without qualifying top stories does not backfill the opening from desks', () => {
  const html = home({ stories: [story(1, 'lead', 2), story(4, 'section', 96)] }, []);
  assert.doesNotMatch(html.split('<div class="desks">')[0], /href="\/story\/4"/);
  assert.match(html, /<div class="desks">[\s\S]+href="\/story\/4"/);
});

test('legacy editions without placements retain their previous reading order', () => {
  const older = story(4, undefined, 96);
  const limited = story(1, undefined, 3, true);
  assert.deepEqual(frontPageOrder({ stories: [limited, older] }), [older, limited]);
});
