const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { PLAYER_FOCUS_SCRIPT } = require('../src/video/playerFocusScript.ts');

// Model the browser boundary (DOM, timers, playback) without fetching a real movie.
function fixture() {
  let now = 0;
  let interval = null;
  const messages = [];
  const nodes = [];
  function element(tag, options = {}) {
    const attrs = new Map(Object.entries(options.attributes || {}));
    return {
      tagName: tag, parentElement: null, isConnected: true, controls: false, readyState: 1,
      playCount: 0, scrolled: false, ...options,
      setAttribute(name, value) { attrs.set(name, value); },
      getAttribute(name) { return attrs.get(name) ?? null; },
      hasAttribute(name) { return attrs.has(name); },
      removeAttribute(name) { attrs.delete(name); },
      appendChild() {},
      getBoundingClientRect() { return { width: options.width ?? 640, height: options.height ?? 360 }; },
      closest(selector) {
        if (selector.includes('captcha')) return options.blocked ? this : null;
        return options.inPlayer ? this : null;
      },
      scrollIntoView() { this.scrolled = true; },
      play() { this.playCount += 1; return options.playRejected ? Promise.reject(new Error('gesture required')) : Promise.resolve(); },
    };
  }
  const html = element('HTML');
  const body = element('BODY');
  body.parentElement = html;
  const context = {
    document: {
      documentElement: html, head: element('HEAD'),
      createElement: element,
      querySelectorAll() { return nodes; },
      addEventListener() {},
    },
    window: {
      ReactNativeWebView: { postMessage(message) { messages.push(JSON.parse(message).status); } },
      getComputedStyle(node) { return { display: 'block', visibility: node.hidden ? 'hidden' : 'visible' }; },
      addEventListener() {},
    },
    Date: { now: () => now },
    setInterval(callback) { interval = callback; return 1; },
    clearInterval() { interval = null; },
  };
  return {
    html, messages, nodes, context,
    add(tag, options) { const node = element(tag, options); node.parentElement = body; nodes.push(node); return node; },
    run() { vm.runInNewContext(PLAYER_FOCUS_SCRIPT, context); },
    tick(ms = 1000) { now += ms; if (interval) interval(); },
  };
}

test('focuses a visible video, requests playback once and restores the page', () => {
  const f = fixture();
  const video = f.add('VIDEO');
  f.run();
  assert.equal(video.playCount, 1);
  assert.equal(video.controls, true);
  assert.equal(f.html.getAttribute('data-wp-mode'), 'player');
  assert.equal(video.scrolled, true);
  f.tick();
  assert.equal(video.playCount, 1, 'does not repeatedly force play after a user pauses');
  f.context.window.__watchPartyPlayer.setMode(false);
  assert.equal(f.html.hasAttribute('data-wp-mode'), false);
  assert.equal(video.hasAttribute('data-wp-player'), false);
  f.context.window.__watchPartyPlayer.setMode(true);
  assert.equal(f.html.getAttribute('data-wp-mode'), 'player');
});

test('finds a lazily inserted iframe without replacing its URL', () => {
  const f = fixture();
  f.run();
  assert.equal(f.html.hasAttribute('data-wp-mode'), false);
  const frame = f.add('IFRAME', { inPlayer: true, attributes: { src: 'https://player.example/embed/film' } });
  f.tick();
  assert.equal(frame.getAttribute('src'), 'https://player.example/embed/film');
  assert.equal(frame.getAttribute('loading'), 'eager');
  assert.equal(frame.hasAttribute('data-wp-player'), true);
  assert.equal(f.messages.at(-1), 'manual');
});

test('leaves challenges, advertisements, hidden players and unrelated frames visible as a page', () => {
  const f = fixture();
  f.add('IFRAME', { inPlayer: true, attributes: { src: 'https://challenges.cloudflare.com/check' } });
  f.add('IFRAME', { attributes: { src: 'https://example.org/banner' } });
  f.add('VIDEO', { hidden: true });
  f.add('VIDEO', { blocked: true });
  f.run();
  f.tick(31000);
  assert.equal(f.html.hasAttribute('data-wp-mode'), false);
  assert.equal(f.messages.at(-1), 'not-found');
});

test('handles blocked autoplay and cross-origin iframe access gracefully', async () => {
  const f = fixture();
  f.add('VIDEO', { playRejected: true });
  f.run();
  await Promise.resolve();
  assert.equal(f.messages.at(-1), 'manual');
  const g = fixture();
  const frame = g.add('IFRAME', { attributes: { allowfullscreen: '', src: 'https://player.example/embed' } });
  Object.defineProperty(frame, 'contentDocument', { get() { throw new Error('cross-origin'); } });
  assert.doesNotThrow(() => g.run());
  assert.equal(g.messages.at(-1), 'manual');
});

test('detects a replacement player and does not duplicate initialization', () => {
  const f = fixture();
  const first = f.add('VIDEO');
  f.run();
  f.run();
  assert.equal(first.playCount, 1);
  first.isConnected = false;
  f.nodes.length = 0;
  const next = f.add('VIDEO');
  f.tick();
  assert.equal(next.playCount, 1);
  assert.equal(first.hasAttribute('data-wp-player'), false);
});

test('a desktop guest waits for the host instead of forcing autoplay', () => {
  const f = fixture();
  const video = f.add('VIDEO');
  f.context.window.__watchPartyAutoplay = false;
  f.run();
  assert.equal(video.playCount, 0);
  assert.equal(video.controls, true);
});

test('ignores empty helper frames and upgrades an iframe to a video added later', () => {
  const f = fixture();
  const empty = f.add('IFRAME', { inPlayer: true, attributes: { src: 'about:blank', allowfullscreen: '' } });
  const player = f.add('IFRAME', { inPlayer: true, attributes: { src: 'https://player.example/embed' } });
  f.run();
  assert.equal(empty.hasAttribute('data-wp-player'), false);
  assert.equal(player.hasAttribute('data-wp-player'), true);
  const video = f.add('VIDEO');
  f.tick();
  assert.equal(video.hasAttribute('data-wp-player'), true);
  assert.equal(player.hasAttribute('data-wp-player'), false);
  assert.equal(video.playCount, 1);
});

test('preserves a custom player start button until video metadata is available', () => {
  const f = fixture();
  const video = f.add('VIDEO', { readyState: 0 });
  f.run();
  assert.equal(f.html.hasAttribute('data-wp-mode'), false);
  assert.equal(video.playCount, 0);
  video.readyState = 1;
  f.tick();
  assert.equal(video.hasAttribute('data-wp-player'), true);
  assert.equal(video.playCount, 1);
});
