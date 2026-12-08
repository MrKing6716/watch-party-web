export class AccountError extends Error {
  code;
  constructor(code) { super(code); this.code = code; }
}

const HISTORY_LIMIT = 200;
const MIN_PASSWORD = 8;
const KNOWN_AUTH_CODES = new Set(['INVALID_IDP_RESPONSE', 'FEDERATED_USER_ID_ALREADY_LINKED', 'EMAIL_EXISTS', 'INVALID_EMAIL', 'MISSING_EMAIL', 'MISSING_PASSWORD', 'WEAK_PASSWORD', 'PASSWORD_DOES_NOT_MEET_REQUIREMENTS', 'INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND', 'USER_DISABLED', 'USER_NOT_FOUND', 'TOO_MANY_ATTEMPTS_TRY_LATER', 'OPERATION_NOT_ALLOWED', 'CONFIGURATION_NOT_FOUND', 'TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'INVALID_ID_TOKEN', 'CREDENTIAL_TOO_OLD_LOGIN_AGAIN']);
const SESSION_GONE = new Set(['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_ID_TOKEN']);

export function normalizeEmail(raw) {
  const email = String(raw || '').trim();
  if (!email) throw new AccountError('MISSING_EMAIL');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AccountError('INVALID_EMAIL');
  return email;
}

export function validateNewPassword(password, repeat) {
  if (password.length < MIN_PASSWORD) throw new AccountError('WEAK_PASSWORD');
  if (password.length > 128) throw new AccountError('PASSWORD_TOO_LONG');
  if (repeat !== undefined && repeat !== password) throw new AccountError('PASSWORD_MISMATCH');
}

export function normalizeNickname(raw, optional = false) {
  const nickname = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!nickname && optional) return '';
  const length = [...nickname].length;
  if (length < 2 || length > 24 || /[\u0000-\u001f\u007f<>/]/.test(nickname) || /^\.+$/.test(nickname) || /^__.*__$/.test(nickname)) throw new AccountError('NICKNAME_INVALID', 'Ник должен быть от 2 до 24 символов, без < > и /.');
  if (RESERVED_NICKNAMES.has(nicknameKey(nickname))) throw new AccountError('NICKNAME_TAKEN', 'Этот ник уже занят. Выберите другой.');
  return nickname;
}

const RESERVED_NICKNAMES = new Set(['гость', 'хост', 'guest', 'host', 'конок', 'алып баруучу', 'администратор', 'admin', 'administrator', 'модератор', 'moderator']);

export function nicknameKey(nickname) {
  return String(nickname).replace(/\s+/g, ' ').trim().toLowerCase();
}

function parseSession(raw) {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value.uid === 'string' && typeof value.email === 'string' && typeof value.refreshToken === 'string' && value.refreshToken ? value : null;
  } catch { return null; }
}

function toFields(entry) {
  return { fields: {
    title: { stringValue: entry.title.slice(0, 200) }, url: { stringValue: entry.url }, kind: { stringValue: entry.kind.slice(0, 20) },
    room: { stringValue: entry.room.slice(0, 40) }, watched_at: { integerValue: String(Math.round(entry.watched_at)) },
  } };
}

function fromDocument(doc) {
  const f = doc.fields || {}, id = doc.name?.split('/').pop();
  const watched_at = Number(f.watched_at?.integerValue);
  if (!id || typeof f.url?.stringValue !== 'string' || !Number.isFinite(watched_at) || watched_at <= 0) return null;
  return { id, title: f.title?.stringValue || '', url: f.url.stringValue, kind: f.kind?.stringValue || 'other', room: f.room?.stringValue || '', watched_at };
}

export function createFirebaseAccount(options) {
  const { apiKey, projectId, endpoints, store } = options;
  const now = options.now || Date.now;
  const locale = options.locale || (() => 'ru');
  const databasePath = 'projects/' + projectId + '/databases/(default)';
  let cachedToken = null;
  let pending = null;
  let refreshing = null;

  async function send(url, init) {
    let response;
    try { response = await options.fetch(url, init); }
    catch { throw new AccountError('NETWORK'); }
    let data = {};
    try { data = await response.json(); } catch { data = {}; }
    return { status: response.status, data };
  }

  function authError(data) {
    const code = String(data?.error?.message || 'UNKNOWN').split(/[ :]/)[0];
    return new AccountError(KNOWN_AUTH_CODES.has(code) ? code : 'AUTH_FAILED');
  }

  async function auth(method, body) {
    const { status, data } = await send(endpoints.auth + '/accounts:' + method + '?key=' + encodeURIComponent(apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Firebase-Locale': locale() }, body: JSON.stringify(body),
    });
    if (status < 200 || status >= 300) throw authError(data);
    return data;
  }

  async function refresh(refreshToken) {
    const { status, data } = await send(endpoints.token + '/token?key=' + encodeURIComponent(apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refreshToken),
    });
    if (status < 200 || status >= 300) throw authError(data);
    return { idToken: String(data.id_token), refreshToken: String(data.refresh_token || refreshToken), uid: String(data.user_id), expiresIn: Number(data.expires_in) || 3600 };
  }

  async function lookupProfile(idToken) {
    const user = (await auth('lookup', { idToken })).users?.[0] || {};
    return { verified: user.emailVerified === true, nickname: typeof user.displayName === 'string' ? user.displayName : '' };
  }

  async function saveSession(session, idToken, expiresIn) {
    await store.set(JSON.stringify(session));
    cachedToken = { uid: session.uid, idToken, expiresAt: now() + Math.max(60, expiresIn - 120) * 1000 };
    pending = null;
  }

  async function current() {
    const session = parseSession(await store.get());
    return session && { uid: session.uid, email: session.email, nickname: typeof session.nickname === 'string' ? session.nickname : '' };
  }

  async function signOutLocally() { cachedToken = null; refreshing = null; await store.clear(); }

  async function idToken(force = false) {
    const session = parseSession(await store.get());
    if (!session) throw new AccountError('SIGNED_OUT');
    if (!force && cachedToken && cachedToken.uid === session.uid && cachedToken.expiresAt > now()) return cachedToken;
    if (!refreshing) refreshing = (async () => {
      try {
        const fresh = await refresh(session.refreshToken);
        if (fresh.uid !== session.uid) throw new AccountError('USER_NOT_FOUND');
        await saveSession({ ...session, refreshToken: fresh.refreshToken }, fresh.idToken, fresh.expiresIn);
        return fresh.idToken;
      } catch (problem) {
        if (problem instanceof AccountError && SESSION_GONE.has(problem.code)) await signOutLocally();
        throw problem;
      } finally { refreshing = null; }
    })();
    return { uid: session.uid, idToken: await refreshing };
  }

  async function firestore(path, init, token) {
    let user = token || await idToken();
    for (let attempt = 0; ; attempt++) {
      const { status, data } = await send(endpoints.firestore + '/' + path, {
        ...init, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + user.idToken },
      });
      if (status >= 200 && status < 300) return { status, data };
      if (status === 409) return { status, data };
      if (status === 401 && attempt === 0 && !token) { user = await idToken(true); continue; }
      const message = String(data?.error?.message || '');
      if (status === 404 || /has not been used|is disabled|does not exist/i.test(message)) throw new AccountError('HISTORY_UNAVAILABLE');
      if (status === 403) throw new AccountError('HISTORY_DENIED');
      if (status === 429) throw new AccountError('TOO_MANY_ATTEMPTS_TRY_LATER');
      throw new AccountError('HISTORY_ERROR');
    }
  }

  const nicknameName = (key) => databasePath + '/documents/nicknames/' + key;

  async function nicknameOwner(key) {
    const { status, data } = await send(endpoints.firestore + '/' + databasePath + '/documents/nicknames/' + encodeURIComponent(key), { method: 'GET' });
    if (status === 404) return null;
    if (status >= 200 && status < 300) return String(data.fields?.uid?.stringValue || '') || null;
    throw new AccountError('NICKNAME_CHECK_FAILED', 'Не удалось проверить ник. Попробуйте ещё раз.');
  }

  async function writeNicknames(user, writes) {
    if (!writes.length) return;
    const { status, data } = await send(endpoints.firestore + '/' + databasePath + '/documents:commit', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + user.idToken }, body: JSON.stringify({ writes }),
    });
    if (status >= 200 && status < 300) return;
    const message = String(data?.error?.status || '') + ' ' + String(data?.error?.message || '');
    if (status === 409 || /ALREADY_EXISTS|FAILED_PRECONDITION/i.test(message)) throw new AccountError('NICKNAME_TAKEN', 'Этот ник уже занят. Выберите другой.');
    if (status === 403) throw new AccountError('NICKNAME_DENIED', 'Сервер не разрешил сохранить ник. Если вы недавно подтвердили почту, выйдите и войдите снова.');
    throw new AccountError('NICKNAME_CHECK_FAILED', 'Не удалось проверить ник. Попробуйте ещё раз.');
  }

  const reserveWrite = (uid, nickname) => ({ update: { name: nicknameName(nicknameKey(nickname)), fields: { uid: { stringValue: uid }, nickname: { stringValue: nickname } } }, currentDocument: { exists: false } });
  const releaseWrite = (nickname) => ({ delete: nicknameName(nicknameKey(nickname)) });

  async function ownNickname(user, nickname) {
    if (!nickname) return '';
    try {
      const owner = await nicknameOwner(nicknameKey(nickname));
      if (owner === user.uid) return nickname;
      if (owner) return '';
      await writeNicknames(user, [reserveWrite(user.uid, nickname)]);
      return nickname;
    } catch (problem) {
      if (problem instanceof AccountError && problem.code === 'NICKNAME_TAKEN') return '';
      return nickname;
    }
  }

  async function claimNickname(user, nickname, previous) {
    const sameKey = previous && nicknameKey(previous) === nicknameKey(nickname);
    const writes = [];
    if (nickname && !sameKey) {
      const owner = await nicknameOwner(nicknameKey(nickname));
      if (owner && owner !== user.uid) throw new AccountError('NICKNAME_TAKEN', 'Этот ник уже занят. Выберите другой.');
      if (!owner) writes.push(reserveWrite(user.uid, nickname));
    }
    if (previous && !sameKey && (await nicknameOwner(nicknameKey(previous))) === user.uid) writes.push(releaseWrite(previous));
    await writeNicknames(user, writes);
  }

  const historyPath = (uid) => databasePath + '/documents/users/' + encodeURIComponent(uid) + '/history';

  async function clearHistory(token) {
    const user = token || await idToken();
    for (let round = 0; round < 100; round++) {
      const { data } = await firestore(historyPath(user.uid) + '?pageSize=300&mask.fieldPaths=watched_at', { method: 'GET' }, user);
      const names = (data.documents || []).map(doc => doc.name).filter(Boolean);
      if (names.length === 0) return;
      await firestore(databasePath + '/documents:commit', { method: 'POST', body: JSON.stringify({ writes: names.map(name => ({ delete: name })) }) }, user);
    }
  }

  return {
    current,

    async register(rawEmail, password, repeat, rawNickname) {
      const email = normalizeEmail(rawEmail);
      validateNewPassword(password, repeat);
      if (!String(rawNickname || '').trim()) throw new AccountError('NICKNAME_REQUIRED', 'Придумайте ник.');
      const nickname = normalizeNickname(rawNickname);
      if (nickname && await nicknameOwner(nicknameKey(nickname))) throw new AccountError('NICKNAME_TAKEN', 'Этот ник уже занят. Выберите другой.');
      const data = await auth('signUp', nickname ? { email, password, displayName: nickname, returnSecureToken: true } : { email, password, returnSecureToken: true });
      pending = { uid: String(data.localId), email: String(data.email || email), nickname, idToken: String(data.idToken), refreshToken: String(data.refreshToken) };
      await auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: pending.idToken });
      return { status: 'verify-email', email: pending.email };
    },

    async login(rawEmail, password) {
      const email = normalizeEmail(rawEmail);
      if (!password) throw new AccountError('MISSING_PASSWORD');
      const data = await auth('signInWithPassword', { email, password, returnSecureToken: true });
      const profile = await lookupProfile(String(data.idToken));
      const account = { uid: String(data.localId), email: String(data.email || email), nickname: profile.verified ? await ownNickname({ uid: String(data.localId), idToken: String(data.idToken) }, profile.nickname) : profile.nickname };
      if (!profile.verified) {
        pending = { ...account, idToken: String(data.idToken), refreshToken: String(data.refreshToken) };
        return { status: 'verify-email', email: account.email };
      }
      await saveSession({ ...account, refreshToken: String(data.refreshToken) }, String(data.idToken), Number(data.expiresIn) || 3600);
      return { status: 'signed-in', account };
    },

    async signInWithGoogle(googleIdToken) {
      if (typeof googleIdToken !== 'string' || !googleIdToken || googleIdToken.length > 8192) throw new AccountError('GOOGLE_FAILED', 'Не удалось войти через Google.');
      const data = await auth('signInWithIdp', { postBody: 'id_token=' + encodeURIComponent(googleIdToken) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: true });
      if (data.needConfirmation) throw new AccountError('GOOGLE_EMAIL_EXISTS', 'Эта почта уже зарегистрирована с паролем. Войдите по почте.');
      if (!data.localId || !data.idToken || !data.refreshToken) throw new AccountError('GOOGLE_FAILED', 'Не удалось войти через Google.');
      const user = { uid: String(data.localId), idToken: String(data.idToken) };
      if (data.isNewUser && data.displayName) await auth('update', { idToken: user.idToken, deleteAttribute: ['DISPLAY_NAME'], returnSecureToken: false });
      const nickname = data.isNewUser ? '' : await ownNickname(user, (await lookupProfile(user.idToken)).nickname);
      const account = { uid: user.uid, email: String(data.email || ''), nickname };
      await saveSession({ ...account, refreshToken: String(data.refreshToken) }, user.idToken, Number(data.expiresIn) || 3600);
      return { status: 'signed-in', account };
    },

    async getIdToken() {
      return (await idToken()).idToken;
    },

    pendingEmail: () => pending?.email || null,
    cancelVerification() { pending = null; },

    async resendVerification() {
      if (!pending) throw new AccountError('SIGNED_OUT');
      await auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: pending.idToken });
    },

    async confirmVerification() {
      if (!pending) throw new AccountError('SIGNED_OUT');
      const fresh = await refresh(pending.refreshToken);
      const profile = await lookupProfile(fresh.idToken);
      if (!profile.verified) throw new AccountError('EMAIL_NOT_VERIFIED');
      let nickname = profile.nickname;
      if (nickname) {
        try { await claimNickname({ uid: pending.uid, idToken: fresh.idToken }, nickname, ''); }
        catch (problem) {
          if (!(problem instanceof AccountError) || problem.code !== 'NICKNAME_TAKEN') throw problem;
          await auth('update', { idToken: fresh.idToken, deleteAttribute: ['DISPLAY_NAME'], returnSecureToken: false });
          nickname = '';
        }
      }
      const account = { uid: pending.uid, email: pending.email, nickname };
      await saveSession({ ...account, refreshToken: fresh.refreshToken }, fresh.idToken, fresh.expiresIn);
      return account;
    },

    async resetPassword(rawEmail) {
      await auth('sendOobCode', { requestType: 'PASSWORD_RESET', email: normalizeEmail(rawEmail) });
    },

    async setNickname(raw) {
      const nickname = normalizeNickname(raw, true);
      const user = await idToken();
      const before = parseSession(await store.get());
      await claimNickname(user, nickname, before?.nickname || '');
      await auth('update', nickname ? { idToken: user.idToken, displayName: nickname, returnSecureToken: false } : { idToken: user.idToken, deleteAttribute: ['DISPLAY_NAME'], returnSecureToken: false });
      const session = parseSession(await store.get());
      if (session) await store.set(JSON.stringify({ ...session, nickname }));
      return nickname;
    },

    async refreshProfile() {
      const user = await idToken();
      const profile = await lookupProfile(user.idToken);
      const session = parseSession(await store.get());
      if (!session) return null;
      profile.nickname = await ownNickname(user, profile.nickname);
      if (session.nickname !== profile.nickname) await store.set(JSON.stringify({ ...session, nickname: profile.nickname }));
      return { uid: session.uid, email: session.email, nickname: profile.nickname };
    },

    async isNameTaken(rawName) {
      let nickname;
      try { nickname = normalizeNickname(rawName, true); }
      catch { return false; }
      if (!nickname) return false;
      const owner = await nicknameOwner(nicknameKey(nickname));
      if (!owner) return false;
      const session = parseSession(await store.get());
      return owner !== session?.uid;
    },

    logout: signOutLocally,

    async deleteAccount(password) {
      const session = parseSession(await store.get());
      if (!session) throw new AccountError('SIGNED_OUT');
      if (!password) throw new AccountError('MISSING_PASSWORD');
      const data = await auth('signInWithPassword', { email: session.email, password, returnSecureToken: true });
      const token = { uid: String(data.localId), idToken: String(data.idToken) };
      if (session.nickname) {
        try { if ((await nicknameOwner(nicknameKey(session.nickname))) === token.uid) await writeNicknames(token, [releaseWrite(session.nickname)]); }
        catch (problem) { if (!(problem instanceof AccountError) || !['NICKNAME_DENIED', 'NICKNAME_CHECK_FAILED'].includes(problem.code)) throw problem; }
      }
      try { await clearHistory(token); }
      catch (problem) { if (!(problem instanceof AccountError) || !['HISTORY_UNAVAILABLE', 'HISTORY_DENIED'].includes(problem.code)) throw problem; }
      await auth('delete', { idToken: token.idToken });
      await signOutLocally();
    },

    history: {
      async list() {
        const user = await idToken();
        const { data } = await firestore(historyPath(user.uid) + '?pageSize=' + HISTORY_LIMIT + '&orderBy=' + encodeURIComponent('watched_at desc'), { method: 'GET' });
        return (data.documents || []).map(fromDocument).filter(Boolean).sort((a, b) => b.watched_at - a.watched_at);
      },
      async add(entry) {
        if (!/^[A-Za-z0-9_-]{1,100}$/.test(entry.id)) throw new AccountError('INVALID_ENTRY');
        if (!/^https?:\/\//i.test(entry.url) || entry.url.length > 4000) throw new AccountError('INVALID_ENTRY');
        const user = await idToken();
        await firestore(historyPath(user.uid) + '?documentId=' + encodeURIComponent(entry.id), { method: 'POST', body: JSON.stringify(toFields(entry)) });
      },
      clear: () => clearHistory(),
    },
  };
}
