const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webUrl, playerId, clampBounds, mediaState } = require('../desktop/policy.cjs');

test('desktop accepts arbitrary web providers without a domain allowlist', () => {
  for (const url of ['https://lv.kinogo.ec/film.html', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'http://localhost:8097/movie']) {
    assert.equal(webUrl(url), url);
  }
});
test('remote pages cannot load files, scripts, credentials or custom schemes', () => {
  for (const url of ['file:///C:/Windows/win.ini', 'javascript:alert(1)', 'data:text/html,hello', 'ms-settings:privacy', 'https://name:password@example.org', '', null]) {
    assert.throws(() => webUrl(url));
  }
});
test('view geometry is clipped to the cinema window', () => {
  assert.deepEqual(clampBounds({x:0,y:105,width:960,height:600},[1280,850]), {x:0,y:105,width:960,height:600});
  assert.deepEqual(clampBounds({x:-50,y:800,width:1600,height:200},[1280,850]), {x:0,y:800,width:1280,height:50});
  assert.throws(() => clampBounds({x:NaN,y:0,width:100,height:100},[1280,850]));
});
test('player sessions and sync payloads reject malformed messages', () => {
  assert.equal(playerId('player-123-abc'), 'player-123-abc');
  assert.throws(() => playerId('../other'));
  assert.deepEqual(mediaState({time:25.5,playing:false,extra:'ignored'}),{time:25.5,playing:false});
  for (const state of [{time:Infinity,playing:true},{time:-1,playing:true},{time:2,playing:'true'},null]) assert.throws(() => mediaState(state));
});
