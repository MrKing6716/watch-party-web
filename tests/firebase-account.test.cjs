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
    ['/documents/nicknames/', () => json(404, {})],
    ['accounts:signUp', () => json(200, { localId: 'u1', email: 'anna@example.org', idToken: 'id1', refreshToken: 'r1', expiresIn: '3600' })],
    ['accounts:sendOobCode', () => json(200, { email: 'anna@example.org' })],
  ]);
  const { api, store } = make(fake);
  assert.deepEqual(await api.register('  anna@example.org ', 'secret-123', 'secret-123', 'Anna'), { status: 'verify-email', email: 'anna@example.org' });
  assert.equal(fake.calls.find(c => c.url.includes('accounts:signUp')).body.email, 'anna@example.org');
  assert.deepEqual(fake.calls.find(c => c.url.includes('accounts:sendOobCode')).body, { requestType: 'VERIFY_EMAIL', idToken: 'id1' });
  assert.equal(fake.calls.find(c => c.url.includes('accounts:sendOobCode')).headers['X-Firebase-Locale'], 'ru');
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
  await assert.rejects(api.register('a@example.org', 'secret-123', 'secret-123'), { code: 'NICKNAME_REQUIRED' });
  await assert.rejects(api.register('a@example.org', 'secret-123', 'secret-123', '   '), { code: 'NICKNAME_REQUIRED' });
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
    ['/documents/nicknames/', () => json(404, {})],
    ['accounts:signUp', () => json(200, { localId: 'u1', email: 'a@example.org', idToken: 'id1', refreshToken: 'r1' })],
    ['accounts:sendOobCode', () => json(200, {})],
  ]);
  let lang = 'en';
  const api = createFirebaseAccount({ apiKey: 'key', projectId: 'proj', endpoints, store: memoryStore(), fetch: fake.fetch, locale: () => lang });
  await api.register('a@example.org', 'secret-123', 'secret-123', 'Anna');
  assert.equal(fake.calls.find(c => c.url.includes('accounts:sendOobCode')).headers['X-Firebase-Locale'], 'en');
});

function nicknameDb(initial = {}) {
  const db = new Map(Object.entries(initial));
  const keyOf = (url) => decodeURIComponent(url.split('/documents/nicknames/')[1].split('?')[0]);
  const routes = [
    ['/documents/nicknames/', call => { const owner = db.get(keyOf(call.url)); return owner ? json(200, { fields: { uid: { stringValue: owner } } }) : json(404, { error: { status: 'NOT_FOUND' } }); }],
    ['/documents:commit', call => {
      for (const w of call.body.writes) if (w.update && w.currentDocument?.exists === false && db.has(keyOf(w.update.name))) return json(409, { error: { status: 'ALREADY_EXISTS' } });
      for (const w of call.body.writes) { if (w.update) db.set(keyOf(w.update.name), w.update.fields.uid.stringValue); if (w.delete) db.delete(keyOf(w.delete)); }
      return json(200, {});
    }],
  ];
  return { db, routes };
}

test('a free nickname can be given at sign-up; a taken or reserved one is refused before the account is created', async () => {
  const { db, routes } = nicknameDb({ busy: 'other' });
  const fake = fakeFirebase([
    ...routes,
    ['accounts:signUp', call => json(200, { localId: 'u1', email: call.body.email, displayName: call.body.displayName, idToken: 'id1', refreshToken: 'r1' })],
    ['accounts:sendOobCode', () => json(200, {})],
    ['accounts:signInWithPassword', () => json(200, { localId: 'u1', email: 'a@example.org', idToken: 'id2', refreshToken: 'r2', expiresIn: '3600' })],
    ['accounts:lookup', () => json(200, { users: [{ emailVerified: true, displayName: 'Kinoman' }] })],
  ]);
  const { api, store } = make(fake);
  await api.register('a@example.org', 'secret-123', 'secret-123', '  Kinoman  ');
  assert.equal(fake.calls.find(c => c.url.includes('accounts:signUp')).body.displayName, 'Kinoman');
  const before = fake.calls.length;
  await assert.rejects(api.register('b@example.org', 'secret-123', 'secret-123', 'BUSY'), { code: 'NICKNAME_TAKEN' });
  await assert.rejects(api.register('c@example.org', 'secret-123', 'secret-123', 'Гость'), { code: 'NICKNAME_TAKEN' });
  assert.equal(fake.calls.slice(before).some(c => c.url.includes('accounts:signUp')), false);
  assert.deepEqual(await api.login('a@example.org', 'secret-123'), { status: 'signed-in', account: { uid: 'u1', email: 'a@example.org', nickname: 'Kinoman' } });
  assert.equal(JSON.parse(store.peek()).nickname, 'Kinoman');
  assert.equal(db.get('busy'), 'other');
});

test('confirming the email reserves the nickname; if someone took it meanwhile the account simply has no nickname', async () => {
  for (const [initial, expected] of [[{}, 'Kinoman'], [{ kinoman: 'other' }, '']]) {
    const { db, routes } = nicknameDb(initial);
    let profileName = 'Kinoman';
    const fake = fakeFirebase([
      ['/documents/nicknames/', call => routes[0][1](call)],
      ...routes.slice(1),
      ['accounts:signUp', () => json(200, { localId: 'u1', email: 'a@example.org', idToken: 'id1', refreshToken: 'r1' })],
      ['accounts:sendOobCode', () => json(200, {})],
      ['/token', () => json(200, { id_token: 'fresh', refresh_token: 'r2', user_id: 'u1', expires_in: '3600' })],
      ['accounts:lookup', () => json(200, { users: [{ emailVerified: true, displayName: profileName }] })],
      ['accounts:update', call => { if (call.body.deleteAttribute) profileName = ''; return json(200, {}); }],
    ]);
    const { api } = make(fake);
    if (initial.kinoman) db.delete('kinoman');
    await api.register('a@example.org', 'secret-123', 'secret-123', 'Kinoman');
    if (initial.kinoman) db.set('kinoman', 'other');
    assert.equal((await api.confirmVerification()).nickname, expected);
    assert.equal(db.get('kinoman'), expected ? 'u1' : 'other');
  }
});

test('changing the nickname reserves the new one and frees the old one; taken names and other people are protected', async () => {
  let remote = 'Old name';
  const { db, routes } = nicknameDb({ 'old name': 'u1', busy: 'other' });
  const fake = fakeFirebase([
    ...routes,
    ['/token', () => json(200, { id_token: 'tok', refresh_token: 'r1', user_id: 'u1', expires_in: '3600' })],
    ['accounts:update', call => { remote = call.body.deleteAttribute ? '' : call.body.displayName; return json(200, { localId: 'u1' }); }],
    ['accounts:lookup', () => json(200, { users: [{ emailVerified: true, displayName: remote || undefined }] })],
  ]);
  const store = memoryStore();
  await store.set(JSON.stringify({ uid: 'u1', email: 'a@example.org', nickname: 'Old name', refreshToken: 'r1' }));
  const { api } = make(fake, store);
  assert.equal(await api.setNickname(' Айбек   007 '), 'Айбек 007');
  assert.equal(db.get('айбек 007'), 'u1');
  assert.equal(db.has('old name'), false);
  assert.equal(remote, 'Айбек 007');
  const commits = fake.calls.filter(c => c.url.includes(':commit')).length;
  assert.equal(await api.setNickname('АЙБЕК 007'), 'АЙБЕК 007');
  assert.equal(fake.calls.filter(c => c.url.includes(':commit')).length, commits);
  await assert.rejects(api.setNickname('BUSY'), { code: 'NICKNAME_TAKEN' });
  assert.equal(db.get('busy'), 'other');
  assert.equal(remote, 'АЙБЕК 007');
  assert.equal(await api.isNameTaken('busy'), true);
  assert.equal(await api.isNameTaken('айбек 007'), false);
  assert.equal(await api.isNameTaken('Свободное имя'), false);
  assert.equal(await api.isNameTaken('Гость'), false);
  assert.equal(await api.isNameTaken('x'.repeat(40)), false);
  assert.equal(await api.setNickname(''), '');
  assert.equal(db.has('айбек 007'), false);
  assert.deepEqual(fake.calls.filter(c => c.url.includes('accounts:update')).at(-1).body.deleteAttribute, ['DISPLAY_NAME']);
  for (const bad of ['A', 'x'.repeat(25), '<b>hi</b>', 'a/b', '..', '__x__', 'bell\u0007x']) await assert.rejects(api.setNickname(bad), { code: 'NICKNAME_INVALID' });
});

test('a nickname set before uniqueness existed is reserved on the next profile refresh', async () => {
  const { db, routes } = nicknameDb({});
  const fake = fakeFirebase([
    ...routes,
    ['/token', () => json(200, { id_token: 'tok', refresh_token: 'r1', user_id: 'u1', expires_in: '3600' })],
    ['accounts:lookup', () => json(200, { users: [{ emailVerified: true, displayName: 'Legacy Name' }] })],
  ]);
  const store = memoryStore();
  await store.set(JSON.stringify({ uid: 'u1', email: 'a@example.org', refreshToken: 'r1' }));
  const { api } = make(fake, store);
  assert.equal((await api.refreshProfile()).nickname, 'Legacy Name');
  assert.equal(db.get('legacy name'), 'u1');
  assert.equal(await createFirebaseAccount({ apiKey: 'k', projectId: 'p', endpoints, store: memoryStore(), fetch: fake.fetch }).isNameTaken('LEGACY name'), true);
});

test('Google sign-in: a new account starts without a nickname, a returning one keeps its reserved nickname', async () => {
  const { db, routes } = nicknameDb({ kinoman: 'g1' });
  let newUser = true;
  const updates = [];
  const fake = fakeFirebase([
    ...routes,
    ['accounts:signInWithIdp', call => { assert.match(call.body.postBody, /^id_token=google-token&providerId=google\.com$/); return json(200, { localId: 'g1', email: 'g@gmail.com', displayName: newUser ? 'Real Name' : 'Kinoman', idToken: 'gid', refreshToken: 'gr', expiresIn: '3600', isNewUser: newUser }); }],
    ['accounts:update', call => { updates.push(call.body); return json(200, {}); }],
    ['accounts:lookup', () => json(200, { users: [{ emailVerified: true, displayName: newUser ? undefined : 'Kinoman' }] })],
  ]);
  const { api, store } = make(fake);
  assert.deepEqual(await api.signInWithGoogle('google-token'), { status: 'signed-in', account: { uid: 'g1', email: 'g@gmail.com', nickname: '' } });
  assert.deepEqual(updates[0].deleteAttribute, ['DISPLAY_NAME']);
  assert.equal(JSON.parse(store.peek()).refreshToken, 'gr');
  assert.equal(await api.getIdToken(), 'gid');
  newUser = false;
  assert.equal((await api.signInWithGoogle('google-token')).account.nickname, 'Kinoman');
  assert.equal(updates.length, 1);
  assert.equal(db.get('kinoman'), 'g1');
});

test('Google sign-in refuses an email that already has a password account, and empty tokens', async () => {
  const fake = fakeFirebase([['accounts:signInWithIdp', () => json(200, { needConfirmation: true, email: 'a@example.org' })]]);
  const { api, store } = make(fake);
  await assert.rejects(api.signInWithGoogle('google-token'), { code: 'GOOGLE_EMAIL_EXISTS' });
  await assert.rejects(api.signInWithGoogle(''), { code: 'GOOGLE_FAILED' });
  assert.equal(store.peek(), null);
});
