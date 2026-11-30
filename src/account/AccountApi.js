import { createFirebaseAccount } from './firebaseAccount';
import { FIREBASE_ENDPOINTS, FIREBASE_PROJECT } from './firebaseConfig';
import { createHistoryStore, titleFromUrl } from '../history/historyModel';
import { getLang } from '../i18n';

const SESSION_KEY = 'wp-firebase-session-v1';
const listeners = new Set();

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

const sessionStore = {
  async get() { return safeStorage()?.getItem(SESSION_KEY) ?? null; },
  async set(value) { safeStorage()?.setItem(SESSION_KEY, value); listeners.forEach(listener => listener()); },
  async clear() { safeStorage()?.removeItem(SESSION_KEY); listeners.forEach(listener => listener()); },
};

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetch(url, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

export const account = createFirebaseAccount({
  ...FIREBASE_PROJECT,
  endpoints: FIREBASE_ENDPOINTS,
  store: sessionStore,
  fetch: (url, init) => fetchWithTimeout(url, init, 20000),
  locale: () => getLang() === 'en' ? 'en' : 'ru',
});

export const localHistory = createHistoryStore({
  getItem: async key => safeStorage()?.getItem(key) ?? null,
  setItem: async (key, value) => { safeStorage()?.setItem(key, value); },
});

export function onAccountChange(listener) {
  listeners.add(listener);
  const onStorage = event => { if (event.key === SESSION_KEY) listener(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

export async function recordWatch(eventId, room, url, kind, name) {
  const entry = { id: eventId, title: name?.trim().slice(0, 200) || titleFromUrl(url), room, url, kind, watched_at: Date.now() };
  if (await account.current()) await account.history.add(entry);
  else await localHistory.add(entry);
}
