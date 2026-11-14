import assets from './assets.generated.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const key = url.pathname === '/' ? '/index.html' : url.pathname;
    const asset = assets[key];
    if (!asset) return new Response('Not found', { status: 404 });
    const data = Uint8Array.from(atob(asset.body), char => char.charCodeAt(0));
    return new Response(request.method === 'HEAD' ? null : data, { headers: { 'content-type': asset.type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'cache-control': key === '/index.html' ? 'no-store' : 'public, max-age=31536000, immutable' } });
  },
};
