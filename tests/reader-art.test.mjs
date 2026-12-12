import test from 'node:test';
import assert from 'node:assert/strict';
import { item, storyPage } from '../lib/reader/views.mjs';

const story = {
  id: 50841026,
  url: 'https://example.org/transcribe',
  title: 'Gemini Transcribe 1',
  headline: 'New transcription model',
  summary: 'The model can transcribe audio from a recording.',
  category: 'AI',
  publisher: 'Example',
  time: 1797073200,
  comments: 1,
};

function checkListening(html) {
  assert.match(html, /<figure class="engraving">/);
  assert.match(html, /<img src="\/art\/listening\.webp" fetchpriority="high"/);
  assert.match(html, /alt="A figure looks up at an engraved profile dissolving into a sound wave\."/);
  assert.match(html, /<figcaption>AI illustration<\/figcaption>/);
}

test('AI hero art follows whole words in the original title or summary', () => {
  checkListening(storyPage(story, [], []));
  checkListening(item(story, 'lead'));
  for (const term of ['Audio', 'voice', 'SPEECH', 'hear', 'sound', 'video', 'vision-language']) {
    checkListening(storyPage({ ...story, title: 'New ' + term + ' model', summary: '' }, [], []));
  }
  const other = { ...story, title: 'Hearing soundtracks', summary: 'Revisions to the audiobook' };
  assert.doesNotMatch(storyPage(other, [], []), /<img /);
  assert.doesNotMatch(item({ ...story, category: 'Software' }, 'lead'), /<img /);
  assert.doesNotMatch(item(story, 'brief', { picture: true }), /<img /);
});

test('an assigned publisher photo wins and invalid media cannot trigger the fallback', () => {
  const path = '/images/' + 'e'.repeat(64);
  const photo = {
    ...story,
    image: 'https://hackertimes.ca' + path,
    imageAlt: 'Green & blue',
    imageCredit: 'A & B',
  };
  const html = storyPage(photo, [], []);
  assert.ok(html.includes('src="' + path + '"'));
  assert.match(html, /alt="Green &amp; blue"/);
  assert.match(html, /<figcaption>A &amp; B<\/figcaption>/);
  assert.doesNotMatch(html, /listening\.webp|AI illustration/);
  for (const image of ['https://example.org' + path, path + '?foo', '/art/listening.webp']) {
    assert.doesNotMatch(storyPage({ ...story, image }, [], []), /<img /);
  }
});
