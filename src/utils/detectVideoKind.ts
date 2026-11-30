import type { VideoKind } from '../types';

function linkError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

function parseWebUrl(value: string): URL {
  const trimmed = value.trim();
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : /^[\w.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(trimmed) ? 'https://' + trimmed : trimmed);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw linkError('link.https', 'Вставьте ссылку на фильм, начинающуюся с https://.');
  }
  return url;
}

function isGoogleSearchHost(host: string): boolean {
  return /^(?:(?:www|m)\.)?google\.(?:com|ru|kg|kz|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host);
}

/** Unwrap copied search-result links before choosing a player or sharing the URL. */
export function normalizeVideoUrl(input: string): string {
  let url: URL;
  try {
    url = parseWebUrl(input);
  } catch {
    throw linkError('link.invalid', 'Вставьте корректную ссылку на страницу фильма или видео.');
  }
  for (let depth = 0; depth < 5; depth += 1) {
    if (!isGoogleSearchHost(url.hostname)) break;
    const target = url.pathname === '/url'
      ? url.searchParams.get('url') || url.searchParams.get('q')
      : url.pathname === '/search' ? url.searchParams.get('vidurl') : null;
    if (!target) break;
    try {
      url = parseWebUrl(target);
    } catch {
      throw linkError('link.googleUnreadable', 'Не удалось прочитать ссылку Google. Скопируйте адрес страницы самого фильма.');
    }
  }
  if (isGoogleSearchHost(url.hostname) && ['/', '/search', '/url', '/webhp'].includes(url.pathname)) {
    throw linkError('link.googleSearch', 'Это страница поиска Google. Откройте нужный фильм и скопируйте адрес его страницы.');
  }
  return url.href;
}

export function extractYoutubeId(input: string): string | null {
  try {
    const url = new URL(normalizeVideoUrl(input));
    const host = url.hostname.replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    let id: string | null = null;
    if (host === 'youtu.be') id = parts[0] || null;
    if (['youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(host)) {
      if (parts[0] === 'watch') id = url.searchParams.get('v');
      else if (['embed', 'shorts', 'live'].includes(parts[0])) id = parts[1] || null;
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function detectVideoKind(input: string): VideoKind {
  if (extractYoutubeId(input)) return 'youtube';
  try {
    const url = new URL(normalizeVideoUrl(input));
    if (/\.(mp4|webm|mov|m3u8|mkv|m4v)$/i.test(url.pathname)) return 'direct';
  } catch {
    // A partially typed URL is not an error until the user presses Load.
  }
  return 'other';
}
