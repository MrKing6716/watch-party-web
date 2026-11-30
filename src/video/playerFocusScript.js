export const PLAYER_FOCUS_SCRIPT = String.raw`
(function () {
  if (window.__watchPartyPlayer) return;
  var active = true;
  var selected = null;
  var ancestors = [];
  var timer = null;
  var deadline = 0;
  var lastStatus = '';
  var style = document.createElement('style');
  style.textContent =
    'html[data-wp-mode="player"],html[data-wp-mode="player"] body{overflow:hidden!important;background:#000!important;}' +
    'html[data-wp-mode="player"] body *{visibility:hidden!important;}' +
    'html[data-wp-mode="player"] [data-wp-player],html[data-wp-mode="player"] [data-wp-player] *{visibility:visible!important;}' +
    'html[data-wp-mode="player"] [data-wp-parent]{transform:none!important;filter:none!important;perspective:none!important;contain:none!important;overflow:visible!important;position:static!important;z-index:auto!important;}' +
    'html[data-wp-mode="player"] [data-wp-player]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important;z-index:2147483647!important;background:#000!important;}';
  (document.head || document.documentElement).appendChild(style);

  function report(status) {
    if (status === lastStatus) return;
    lastStatus = status;
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'watch-party-player', status: status }));
    }
  }

  function clearSelection() {
    document.documentElement.removeAttribute('data-wp-mode');
    if (selected) selected.removeAttribute('data-wp-player');
    ancestors.forEach(function (node) { node.removeAttribute('data-wp-parent'); });
    ancestors = [];
    selected = null;
  }

  function findPlayer() {
    var candidates = Array.prototype.slice.call(document.querySelectorAll('video, iframe'));
    return candidates.map(function (node) {
      var rect = node.getBoundingClientRect();
      var css = window.getComputedStyle(node);
      if (rect.width < 180 || rect.height < 90 || css.display === 'none' || css.visibility === 'hidden') return null;
      if (node.tagName === 'VIDEO' && node.readyState === 0) return null;
      if (node.closest('[hidden], [aria-hidden="true"], [id*="captcha" i], [class*="captcha" i], [id*="advert" i], [class*="advert" i]')) return null;
      var inPlayer = node.closest('[id*="player" i], [class*="player" i], [class*="video" i], [id*="video" i]');
      if (node.tagName === 'IFRAME') {
        var src = node.getAttribute('src') || node.getAttribute('data-src') || '';
        if (/challenges\.cloudflare|recaptcha|hcaptcha|doubleclick|googlesyndication/i.test(src)) return null;
        if (!src || /^(about:blank|javascript:)/i.test(src)) {
          try {
            if (!node.contentDocument || !node.contentDocument.querySelector('video')) return null;
          } catch (_) { return null; }
        }
        if (!inPlayer && !node.hasAttribute('allowfullscreen') && !/fullscreen/i.test(node.getAttribute('allow') || '')) return null;
      }
      return { node: node, score: rect.width * rect.height + (inPlayer ? 1000000 : 0) + (node.tagName === 'VIDEO' ? 10000000 : 0) };
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score; })[0];
  }

  function playVideo(video) {
    video.controls = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    if (window.__watchPartyAutoplay === false) return;
    try {
      var promise = video.play();
      if (promise && promise.catch) promise.catch(function () { if (active) report('manual'); });
    } catch (_) {
      report('manual');
    }
  }

  function select(node) {
    clearSelection();
    selected = node;
    node.scrollIntoView({ block: 'center' });
    node.setAttribute('data-wp-player', '');
    var parent = node.parentElement;
    while (parent) {
      parent.setAttribute('data-wp-parent', '');
      ancestors.push(parent);
      parent = parent.parentElement;
    }
    document.documentElement.setAttribute('data-wp-mode', 'player');
    report('player');
    if (node.tagName === 'VIDEO') playVideo(node);
    else {
      node.setAttribute('loading', 'eager');
      try {
        var video = node.contentDocument && node.contentDocument.querySelector('video');
        if (video) playVideo(video);
        else report('manual');
      } catch (_) {
        report('manual');
      }
    }
  }

  function scan() {
    if (!active) return;
    if (selected && selected.isConnected) {
      if (selected.tagName === 'VIDEO') return;
      document.documentElement.removeAttribute('data-wp-mode');
      var replacement = findPlayer();
      if (replacement && replacement.node !== selected) select(replacement.node);
      else document.documentElement.setAttribute('data-wp-mode', 'player');
      return;
    }
    clearSelection();
    var candidate = findPlayer();
    if (candidate) {
      select(candidate.node);
    } else if (Date.now() > deadline) {
      clearInterval(timer);
      timer = null;
      report('not-found');
    }
  }

  function start() {
    clearInterval(timer);
    deadline = Date.now() + 30000;
    report('searching');
    clearSelection();
    scan();
    timer = setInterval(scan, 1000);
  }

  window.__watchPartyPlayer = {
    setMode: function (enabled) {
      active = enabled;
      if (active) start();
      else {
        clearInterval(timer);
        timer = null;
        clearSelection();
        report('page');
      }
    }
  };
  window.addEventListener('pagehide', function () { clearInterval(timer); });
  document.addEventListener('loadedmetadata', scan, true);
  start();
})();
true;
`;
