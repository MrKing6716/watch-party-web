const { test } = require('node:test');
const assert = require('node:assert/strict');
const { titleFromUrl, createHistoryStore, createWatchRecorder } = require('../src/history/historyModel.js');

function memoryStorage() {
  const data = new Map();
  return { getItem: async key => data.get(key) ?? null, setItem: async (key, value) => { data.set(key, value); }, raw: data };
}

test('a film title is taken from the link', () => {
  assert.equal(titleFromUrl('https://lv.kinogo.ec/28296--piraty-karibskogo-morja.html'), 'piraty karibskogo morja');
  assert.equal(titleFromUrl('https://example.org/watch?title=%D0%9F%D0%B8%D1%80%D0%B0%D1%82%D1%8B'), 'Пираты');
  assert.equal(titleFromUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ'), 'YouTube · aqz-KE-bpKQ');
  assert.equal(titleFromUrl('https://cdn.example.org/master.m3u8'), 'cdn.example.org');
  assert.equal(titleFromUrl('not a link'), '');
});

test('browser history keeps newest first, ignores duplicates and broken data, and clears', async () => {
  const storage = memoryStorage();
  const store = createHistoryStore(storage);
  const entry = (id, t, url = 'https://example.org/film.mp4') => ({ id, title: 'Film', url, kind: 'direct', room: 'ROOM01', watched_at: t });
  await Promise.all([store.add(entry('a', 1)), store.add(entry('b', 3)), store.add(entry('a', 1)), store.add(entry('c', 2, 'javascript:alert(1)'))]);
  assert.deepEqual((await store.list()).map(e => e.id), ['b', 'a']);
  await store.clear();
  assert.deepEqual(await store.list(), []);
  storage.raw.set('wp-guest-watch-history-v1', '{broken');
  assert.deepEqual(await store.list(), []);
});

test('one watch is saved once, even when playback events repeat or a save is retried', async () => {
  const saved = [];
  let fail = true;
  const record = createWatchRecorder(async (id, url) => { if (fail) { fail = false; throw new Error('offline'); } saved.push([id, url]); });
  await assert.rejects(record('https://example.org/a.mp4', 'direct'));
  await Promise.all([record('https://example.org/a.mp4', 'direct'), record('https://example.org/a.mp4', 'direct')]);
  await record('https://example.org/a.mp4', 'direct');
  await record('https://example.org/b.mp4', 'direct');
  assert.equal(saved.length, 2);
  assert.notEqual(saved[0][0], saved[1][0]);
});
