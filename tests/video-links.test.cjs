const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeVideoUrl, detectVideoKind, extractYoutubeId } = require('../src/utils/detectVideoKind.js');

test('keeps a film page from the user as a website player', () => {
  const url = 'https://lv.kinogo.ec/28296--piraty-karibskogo-morja-na-kraju-sveta.html';
  assert.equal(normalizeVideoUrl(url), url);
  assert.equal(detectVideoKind(url), 'other');
});

test('unwraps Google redirects before detecting direct video or YouTube', () => {
  const movie = 'https://example.org/film.mp4?token=abc%2F123';
  assert.equal(normalizeVideoUrl('https://www.google.com/url?q=' + encodeURIComponent(movie)), movie);
  assert.equal(detectVideoKind('https://www.google.ru/url?url=' + encodeURIComponent(movie)), 'direct');
  const youtube = 'https://www.youtube.com/watch?si=share&v=aqz-KE-bpKQ';
  const wrapper = 'https://www.google.com/url?url=' + encodeURIComponent(youtube);
  assert.equal(detectVideoKind(wrapper), 'youtube');
  assert.equal(extractYoutubeId(wrapper), 'aqz-KE-bpKQ');
});

test('accepts copied links without a protocol and trims whitespace', () => {
  assert.equal(normalizeVideoUrl('  lv.kinogo.ec/film.html  '), 'https://lv.kinogo.ec/film.html');
});

test('does not mistake a query parameter or a lookalike domain for a video', () => {
  assert.equal(detectVideoKind('https://example.org/page?file=movie.mp4'), 'other');
  assert.equal(detectVideoKind('https://youtube.com.example.org/watch?v=aqz-KE-bpKQ'), 'other');
  assert.equal(detectVideoKind('https://example.org/?next=https://youtu.be/aqz-KE-bpKQ'), 'other');
});

test('supports YouTube sharing, embed, shorts and reordered query parameters', () => {
  for (const url of [
    'https://youtu.be/aqz-KE-bpKQ?si=share',
    'https://m.youtube.com/watch?feature=share&v=aqz-KE-bpKQ',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',
    'https://youtube.com/shorts/aqz-KE-bpKQ',
  ]) assert.equal(extractYoutubeId(url), 'aqz-KE-bpKQ');
});

test('shows a useful error for Google searches without a selected film', () => {
  assert.throws(() => normalizeVideoUrl('https://www.google.com/search?q=pirates'), /страница поиска/);
});

test('rejects non-web schemes and broken links without crashing detection while typing', () => {
  for (const input of ['', 'not a link', 'javascript:alert(1)', 'file:///movie.mp4', 'data:text/html,test']) {
    assert.throws(() => normalizeVideoUrl(input));
    assert.equal(detectVideoKind(input), 'other');
  }
});

test('detects streams and preserves authorization query strings', () => {
  const url = 'https://cdn.example.org/film.M3U8?signature=a%2Bb%3D#start';
  assert.equal(normalizeVideoUrl(url), url);
  assert.equal(detectVideoKind(url), 'direct');
});
