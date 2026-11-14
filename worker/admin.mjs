export const ADMIN_ISSUER = 'https://smotrim-vmeste-cinema.aglowwood10.chatgpt.site';
const RELAY_ORIGIN = 'https://watch-party-server-g3r4.onrender.com';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'vary': 'Cookie', 'x-content-type-options': 'nosniff' } });
export function isOwner(request, env) {
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  return !!request.headers.get('oai-authenticated-user-id') && !!env.ADMIN_OWNER_EMAIL && email === env.ADMIN_OWNER_EMAIL.toLowerCase();
}
function base64url(bytes) { let text = ''; for (const byte of bytes) text += String.fromCharCode(byte); return btoa(text).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function encode(value) { return base64url(new TextEncoder().encode(JSON.stringify(value))); }
export async function createAdminToken(privatePem, claims, now = Math.floor(Date.now() / 1000)) {
  const body = privatePem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(body), char => char.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const message = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ ...claims, iss: ADMIN_ISSUER, aud: 'watch-party-admin', iat: now, exp: now + 45, jti: crypto.randomUUID() });
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(message));
  return message + '.' + base64url(new Uint8Array(signature));
}
export async function handleAdmin(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/admin/session' && request.method === 'GET') return json({ isAdmin: isOwner(request, env) });
  if (!isOwner(request, env)) return json({ error: 'Доступ разрешён только владельцу сайта.' }, request.headers.has('oai-authenticated-user-id') ? 403 : 401);
  if (!env.ADMIN_PRIVATE_KEY) return json({ error: 'Панель администратора ещё не настроена.' }, 503);
  const subject = request.headers.get('oai-authenticated-user-id');
  try {
    if (url.pathname === '/api/admin/rooms' && request.method === 'GET') {
      const token = await createAdminToken(env.ADMIN_PRIVATE_KEY, { sub: subject, scope: 'rooms:list' });
      const response = await fetcher(RELAY_ORIGIN + '/admin/rooms', { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(15000) });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return json({ error: 'Сервер комнат пока не предоставил данные. Попробуйте обновить.' }, 502);
      const snapshot = await response.json();
      if (!Array.isArray(snapshot.rooms) || !Number.isFinite(snapshot.online)) return json({ error: 'Сервер вернул неожиданный ответ.' }, 502);
      return json(snapshot);
    }
    if (url.pathname === '/api/admin/join' && request.method === 'POST') {
      // A cross-origin page must not be able to mint a moderator ticket using an owner's cookies.
      if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json') || request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Недопустимый источник запроса.' }, 403);
      if (Number(request.headers.get('content-length') || 0) > 512) return json({ error: 'Слишком большой запрос.' }, 413);
      const raw = await request.text(); if (raw.length > 512) return json({ error: 'Слишком большой запрос.' }, 413);
      let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Неверный запрос.' }, 400); }
      const room = typeof body?.room === 'string' ? body.room.toUpperCase().trim() : '';
      if (!/^[A-Z0-9]{6}$/.test(room)) return json({ error: 'Неверный код комнаты.' }, 400);
      const ticket = await createAdminToken(env.ADMIN_PRIVATE_KEY, { sub: subject, scope: 'room:join', room });
      return json({ ticket, room, expiresIn: 45 });
    }
    return json({ error: 'Не найдено.' }, 404);
  } catch { return json({ error: 'Сервер временно недоступен. Попробуйте снова через несколько секунд.' }, 502); }
}
