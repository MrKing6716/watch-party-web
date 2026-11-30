function linkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function parseWebUrl(value) {
  const trimmed = value.trim();
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : /^[\w.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(trimmed) ? 'https://' + trimmed : trimmed);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw linkError('link.https', 'Вставьте ссылку на фильм, начинающуюся с https://.');
  }
  return url;
}

function isGoogleSearchHost(host) {
  return /^(?:(?:www|m)\.)?google\.(?:com|ru|kg|kz|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host);
}

export function normalizeVideoUrl(input) {
  let url;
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

export function extractYoutubeId(input) {
  try {
    const url = new URL(normalizeVideoUrl(input));
    const host = url.hostname.replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    let id = null;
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

export function detectVideoKind(input) {
  if (extractYoutubeId(input)) return 'youtube';
  try {
    const url = new URL(normalizeVideoUrl(input));
    if (/\.(mp4|webm|mov|m3u8|mkv|m4v)$/i.test(url.pathname)) return 'direct';
  } catch {
  }
  return 'other';
}
