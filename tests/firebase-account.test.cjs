const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFirebaseAccount, AccountError } = require('../src/account/firebaseAccount.js');

const endpoints = { auth: 'https://auth.test/v1', token: 'https://token.test/v1', firestore: 'https://fs.test/v1' };
function memoryStore() {
  let value = null;
  return { get: async () => value, set: async v => { value = v; }, clear: async () => { value = null; }, peek: () => value };
}
function json(status, body) { return { status, json: async () => body }; }
function fakeFirebase(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const body = init.body && init.headers?.['Content-Type'] === 'application/json' ? JSON.parse(init.body) : init.body;
    const call = { url, method: init.method, headers: init.headers || {}, body };
    calls.push(call);
    for (const [pattern, handler] of routes) if (url.includes(pattern)) return handler(call);
    throw new Error('Unexpected request ' + url);
  };
  return { fetch, calls };
}
const make = (fake, store = memoryStore(), now = () => 1_000_000) => ({ store, api: createFirebaseAccount({ apiKey: 'key', projectId: 'proj', endpoints, store, fetch: fake.fetch, now }) });

test('registration creates the user, sends a verification letter in the site language and does not sign in yet', async () => {
  const fake = fakeFirebase([
    ['accounts:signUp', () => json(200, { localId: 'u1', email: 'anna@example.org', idToken: 'id1', refreshToken: 'r1', expiresIn: '3600' })],
    ['accounts:sendOobCode', () => json(200, { email: 'anna@example.org' })],
  ]);
  const { api, store } = make(fake);
  assert.deepEqual(await api.register('  anna@example.org ', 'secret-123', 'secret-123'), { status: 'verify-email', email: 'anna@example.org' });
  assert.equal(fake.calls[0].body.email, 'anna@example.org');
  assert.deepEqual(fake.calls[1].body, { requestType: 'VERIFY_EMAIL', idToken: 'id1' });
  assert.equal(fake.calls[1].headers['X-Firebase-Locale'], 'ru');
  assert.equal(store.peek(), null);
  assert.equal(await api.current(), null);
  assert.equal(api.pendingEmail(), 'anna@example.org');
});

test('bad input is rejected before any request', async () => {
  const fake = fakeFirebase([]);
  const { api } = make(fake);
  await assert.rejects(api.register('not-an-email', 'secret-123', 'secret-123'), { code: 'INVALID_EMAIL' });
  await assert.rejects(api.register('a@example.org', 'short', 'short'), { code: 'WEAK_PASSWORD' });
  await assert.rejects(api.register('a@example.org', 'secret-123', 'secret-124'), { code: 'PASSWORD_MISMATCH' });
  await assert.rejects(api.login('a@example.org', ''), { code: 'MISSING_PASSWORD' });
  assert.equal(fake.calls.length, 0);
});

test('Firebase errors become stable codes that the page translates, including the not-yet-enabled project', async () => {
  for (const [raw, code] of [
    ['EMAIL_EXISTS', 'EMAIL_EXISTS'],
    ['INVALID_LOGIN_CREDENTIALS', 'INVALID_LOGIN_CREDENTIALS'],
    ['WEAK_PASSWORD : Password should be at least 6 characters', 'WEAK_PASSWORD'],
    ['TOO_MANY_ATTEMPTS_TRY_LATER : blocked', 'TOO_MANY_ATTEMPTS_TRY_LATER'],
    ['CONFIGURATION_NOT_FOUND', 'CONFIGURATION_NOT_FOUND'],
    ['SOMETHING_NEW : details', 'AUTH_FAILED'],
  ]) {
    const { api } = make(fakeFirebase([['accounts:', () => json(400, { error: { code: 400, message: raw } })]]));
    await assert.rejects(api.login('a@example.org', 'secret-123'), error => error instanceof AccountError && error.code === code);
  }
  const offline = createFirebaseAccount({ apiKey: 'k', projectId: 'p', endpoints, store: memoryStore(), fetch: async () => { throw new TypeError('Network request failed'); } });
  await assert.rejects(offline.login('a@example.org', 'secret-123'), { code: 'NETWORK' });
});

test('an unverified login waits for the letter; confirmation uses a fresh token and then signs in', async () => {
  let verified = false;
  const fake = fakeFirebase([
    ['accounts:signInWithPassword', () => json(200, { localId: 'u1', email: 'a@example.org', idToken: 'old', refreshToken: 'r1', expiresIn: '3600' })],
    ['accounts:lookup', call => json(200, { users: [{ emailVerified: call.body.idToken === 'fresh' && verified }] })],
    ['/token', () => json(200, { id_token: 'fresh', refresh_token: 'r2', user_id: 'u1', expires_in: '3600' })],
  ]);
  const { api, store } = make(fake);
  assert.deepEqual(await api.login('a@example.org', 'secret-123'), { status: 'verify-email', email: 'a@example.org' });
  await assert.rejects(api.confirmVerification(), { code: 'EMAIL_NOT_VERIFIED' });
  assert.equal(store.peek(), null);
  verified = true;
  assert.deepEqual(await api.confirmVerification(), { uid: 'u1', email: 'a@example.org', nickname: '' });
  assert.deepEqual(JSON.parse(store.peek()), { uid: 'u1', email: 'a@example.org', nickname: '', refreshToken: 'r2' });
  assert.equal(api.pendingEmail(), null);
});

test('the saved sign-in survives restarts, refreshes the token once for parallel requests, and logout forgets it', async () => {
  let refreshes = 0;
  const fake = fakeFirebase([
    ['/token', async () => { refreshes++; await new Promise(r => setTimeout(r, 5)); return json(200, { id_token: 'tok' + refreshes, refresh_token: 'r1', user_id: 'u1', expires_in: '3600' }); }],
    ['/history?pageSize=200', () => json(200, { documents: [] })],
  ]);
  const store = memoryStore();
  await store.set(JSON.stringify({ uid: 'u1', email: 'a@example.org', refreshToken: 'r1' }));
  const { api } = make(fake, store);
  assert.deepEqual(await api.current(), { uid: 'u1', email: 'a@example.org', nickname: '' });
  await Promise.all([api.history.list(), api.history.list(), api.history.list()]);
  assert.equal(refreshes, 1);
  const reads = fake.calls.filter(c => c.url.includes('/history'));
  assert.ok(reads.every(c => c.headers.Authorization === 'Bearer tok1'));
  await api.logout();
  assert.equal(await api.current(), null);
  await assert.rejects(api.history.list(), { code: 'SIGNED_OUT' });
});

test('an expired or revoked sign-in is removed so the app shows the login form again', async () => {
  const fake = fakeFirebase([['/token', () => json(400, { error: { message: 'TOKEN_EXPIRED' } })]]);
  const store = memoryStore();
  await store.set(JSON.stringify({ uid: 'u1', email: 'a@example.org', refreshToken: 'r1' }));
  const { api } = make(fake, store);
  await assert.rejects(api.history.list(), { code: 'TOKEN_EXPIRED' });
  assert.equal(await api.current(), null);
});

test('history is written with the watch ID as document ID, read newest first, and duplicates are harmless', async () => {
  const docs = new Map();
  const fake = fakeFirebase([
    ['/token', () => json(200, { id_token: 'tok', refresh_token: 'r1', user_id: 'u1', expires_in: '3600' })],
    ['/history?documentId=', call => {
      const id = decodeURIComponent(call.url.split('documentId=')[1]);
      if (docs.has(id)) return json(409, { error: { status: 'ALREADY_EXISTS' } });
      docs.set(id, { name: 'projects/proj/databases/(default)/documents/users/u1/history/' + id, ...call.body }); return json(200, docs.get(id));
    }],
    ['/history?pageSize=200', call => { assert.match(call.url, /orderBy=watched_at%20desc/); return json(200, { documents: [...docs.values()] }); }],
  ]);
  const store = memoryStore();
  await store.set(JSON.stringify({ uid: 'u1', email: 'a@example.org', refreshToken: 'r1' }));
  const { api } = make(fake, store);
  const entry = (id, t) => ({ id, title: 'Пираты Карибского моря', url: 'https://example.org/film.mp4', kind: 'direct', room: 'ROOM01', watched_at: t });
  await api.history.add(entry('w1', 1000));
  await api.history.add(entry('w2', 2000));
  await api.history.add(entry('w1', 1000));
  assert.equal(docs.size, 2);
  assert.deepEqual(docs.get('w1').fields.watched_at, { integerValue: '1000' });
  assert.deepEqual((await api.history.list()).map(e => [e.id, e.title, e.watched_at]), [['w2', 'Пираты Карибского моря', 2000], ['w1', 'Пираты Карибского моря', 1000]]);
  await assert.rejects(api.history.add(entry('bad/id', 1)), { code: 'INVALID_ENTRY' });
  await assert.rejects(api.history.add({ ...entry('w3', 1), url: 'javascript:alert(1)' }), { code: 'INVALID_ENTRY' });
});

test('missing Firestore setup is reported as "not configured", not as a crash', async () => {
  const fake = fakeFirebase([
    ['/token', () => json(200, { id_token: 'tok', refresh_token: 'r1', user_id: 'u1', expires_in: '3600' })],
    ['/history', () => json(404, { error: { code: 404, message: 'The database (default) does not exist for project proj', status: 'NOT_FOUND' } })],
  ]);
  const store = memoryStore();
  await store.set(JSON.stringify({ uid: 'u1', email: 'a@example.org', refreshToken: 'r1' }));
  await assert.rejects(make(fake, store).api.history.list(), { code: 'HISTORY_UNAVAILABLE' });
});

test('the verification letter language follows the site language', async () => {
  const fake = fakeFirebase([
    ['accounts:signUp', () => json(200, { localId: 'u1', email: 'a@example.org', idToken: 'id1', refreshToken: 'r1' })],
    ['accounts:sendOobCode', () => json(200, {})],
  ]);
  let lang = 'en';
  const api = createFirebaseAccount({ apiKey: 'key', projectId: 'proj', endpoints, store: memoryStore(), fetch: fake.fetch, locale: () => lang });
  await api.register('a@example.org', 'secret-123', 'secret-123');
  assert.equal(fake.calls[1].headers['X-Firebase-Locale'], 'en');
});

test('a nickname is optional at sign-up, saved in the Firebase profile, and comes back on sign-in', async () => {
  const fake = fakeFirebase([
    ['accounts:signUp', call => json(200, { localId: 'u1', email: call.body.email, displayName: call.body.displayName, idToken: 'id1', refreshToken: 'r1' })],
    ['accounts:sendOobCode', () => json(200, {})],
    ['accounts:signInWithPassword', () => json(200, { localId: 'u1', email: 'a@example.org', idToken: 'id2', refreshToken: 'r2', expiresIn: '3600' })],
    ['accounts:lookup', () => json(200, { users: [{ emailVerified: true, displayName: 'Kinoman' }] })],
  ]);
  const { api, store } = make(fake);
  await api.register('a@example.org', 'secret-123', 'secret-123', '  Kinoman  ');
  assert.equal(fake.calls[0].body.displayName, 'Kinoman');
  await api.register('b@example.org', 'secret-123', 'secret-123', '');
  assert.equal('displayName' in fake.calls[2].body, false);
  assert.deepEqual(await api.login('a@example.org', 'secret-123'), { status: 'signed-in', account: { uid: 'u1', email: 'a@example.org', nickname: 'Kinoman' } });
  assert.equal(JSON.parse(store.peek()).nickname, 'Kinoman');
  assert.equal((await api.current()).nickname, 'Kinoman');
});

test('a nickname can be changed, cleared and refreshed from another device; bad nicknames are refused', async () => {
  let remote = 'Old name';
  const fake = fakeFirebase([
    ['/token', () => json(200, { id_token: 'tok', refresh_token: 'r1', user_id: 'u1', expires_in: '3600' })],
    ['accounts:update', call => { remote = call.body.deleteAttribute ? '' : call.body.displayName; return json(200, { localId: 'u1' }); }],
    ['accounts:lookup', () => json(200, { users: [{ emailVerified: true, displayName: remote || undefined }] })],
  ]);
  const store = memoryStore();
  await store.set(JSON.stringify({ uid: 'u1', email: 'a@example.org', refreshToken: 'r1' }));
  const { api } = make(fake, store);
  assert.equal((await api.current()).nickname, '');
  assert.equal(await api.setNickname(' Айбек   007 '), 'Айбек 007');
  assert.equal(remote, 'Айбек 007');
  assert.equal((await api.current()).nickname, 'Айбек 007');
  remote = 'Changed elsewhere';
  assert.deepEqual(await api.refreshProfile(), { uid: 'u1', email: 'a@example.org', nickname: 'Changed elsewhere' });
  assert.equal((await api.current()).nickname, 'Changed elsewhere');
  assert.equal(await api.setNickname(''), '');
  assert.deepEqual(fake.calls.at(-1).body.deleteAttribute, ['DISPLAY_NAME']);
  for (const bad of ['A', 'x'.repeat(25), '<b>hi</b>', 'bell\u0007x']) await assert.rejects(api.setNickname(bad), { code: 'NICKNAME_INVALID' });
  await assert.rejects(api.register('c@example.org', 'secret-123', 'secret-123', 'Z'), { code: 'NICKNAME_INVALID' });
});
