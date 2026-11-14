import { handleAdmin, isOwner } from './admin.mjs';
import assets from './assets.generated.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/admin/')) return handleAdmin(request, env);
    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      if (!request.headers.has('oai-authenticated-user-id')) return new Response(null, { status: 302, headers: { location: '/signin-with-chatgpt?return_to=%2Fadmin', 'cache-control': 'no-store' } });
      if (!isOwner(request, env)) return new Response('<!doctype html><html lang="ru"><meta charset="utf-8"><title>Нет доступа</title><body style="font-family:system-ui;padding:40px;background:#0f1115;color:#eef"><h1>Только для владельца</h1><p>Эта панель доступна только администратору «Смотрим вместе».</p><a href="/" style="color:#8af">Перейти в кинотеатр</a></body></html>', { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const key = url.pathname === '/' || url.pathname === '/admin' || url.pathname === '/admin/' ? '/index.html' : url.pathname;
    const asset = assets[key];
    if (!asset) return new Response('Not found', { status: 404 });
    const data = Uint8Array.from(atob(asset.body), char => char.charCodeAt(0));
    return new Response(request.method === 'HEAD' ? null : data, { headers: { 'content-type': asset.type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'cache-control': key === '/index.html' ? 'no-store' : 'public, max-age=31536000, immutable' } });
  },
};
