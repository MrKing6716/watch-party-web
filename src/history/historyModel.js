const KEY = 'wp-guest-watch-history-v1';
const LIMIT = 200;

export function titleFromUrl(raw) {
  try {
    const url = new URL(raw);
    const explicit = url.searchParams.get('title') || url.searchParams.get('name');
    if (explicit?.trim()) return explicit.trim().slice(0, 200);
    const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '')
      .replace(/\.(html?|mp4|m3u8|mkv|webm|mov)$/i, '').replace(/^\d+[-_]+/, '').replace(/[-_]+/g, ' ').trim();
    if (/^(www\.|m\.)?(youtube\.com|youtu\.be)$/.test(url.hostname)) {
      return 'YouTube · ' + (url.searchParams.get('v') || last || url.hostname);
    }
    return (last && !/^(index|master|videoplayback)(\b|\.)/i.test(last) ? last : url.hostname).slice(0, 200);
  } catch { return ''; }
}

export function createHistoryStore(storage) {
  let queue = Promise.resolve();
  async function read() {
    const raw = await storage.getItem(KEY);
    if (!raw) return [];
    let entries;
    try { entries = JSON.parse(raw); } catch { return []; }
    if (!Array.isArray(entries)) return [];
    return entries.filter(item => !!item && typeof item.id === 'string' &&
      typeof item.title === 'string' && typeof item.url === 'string' && /^https?:\/\//i.test(item.url) &&
      Number.isFinite(item.watched_at) && item.watched_at > 0)
      .sort((a, b) => b.watched_at - a.watched_at).slice(0, LIMIT);
  }
  function mutate(fn) {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  }
  return {
    async list() { await queue; return read(); },
    add(entry) {
      return mutate(async () => {
        const entries = await read();
        if (entries.some(item => item.id === entry.id)) return;
        const next = [entry, ...entries].sort((a, b) => b.watched_at - a.watched_at).slice(0, LIMIT);
        await storage.setItem(KEY, JSON.stringify(next));
      });
    },
    clear() { return mutate(async () => { await storage.setItem(KEY, '[]'); }); },
  };
}

export function createWatchRecorder(save) {
  const entries = new Map();
  return (url, kind, title) => {
    let entry = entries.get(url);
    if (!entry) {
      entry = { id: Date.now() + '-' + Math.random().toString(36).slice(2), saved: false };
      entries.set(url, entry);
    }
    if (entry.saved) return Promise.resolve();
    if (entry.pending) return entry.pending;
    const current = entry;
    current.pending = Promise.resolve().then(() => save(current.id, url, kind, title))
      .then(() => { current.saved = true; }).finally(() => { current.pending = undefined; });
    return current.pending;
  };
}
