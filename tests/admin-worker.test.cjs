const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const origin = 'https://smotrim-vmeste-cinema.aglowwood10.chatgpt.site';
const env = { ADMIN_OWNER_EMAIL: 'owner@example.test', ADMIN_PRIVATE_KEY: keys.privateKey };
const identity = { 'oai-authenticated-user-id': 'owner-site-id', 'oai-authenticated-user-email': 'owner@example.test' };

test('API rejects anonymous and another signed-in account before contacting the relay', async () => {
  const { handleAdmin } = await import('../worker/admin.mjs'); let forwarded = 0;
  for (const headers of [{}, { ...identity, 'oai-authenticated-user-email': 'other@example.test' }, { 'oai-authenticated-user-email': env.ADMIN_OWNER_EMAIL }]) {
    const response = await handleAdmin(new Request(origin + '/api/admin/rooms', { headers }), env, async () => { forwarded++; });
    assert.ok([401, 403].includes(response.status));
  }
  assert.equal(forwarded, 0);
  assert.deepEqual(await (await handleAdmin(new Request(origin + '/api/admin/session'), env)).json(), { isAdmin: false });
});
test('owner list proxy emits a verifiable short-lived token without exposing the private key', async () => {
  const { handleAdmin } = await import('../worker/admin.mjs');
  const response = await handleAdmin(new Request(origin + '/api/admin/rooms', { headers: identity }), env, async (url, options) => {
    assert.equal(url, 'https://watch-party-server-g3r4.onrender.com/admin/rooms');
    const token = options.headers.Authorization.slice(7), [head, body, signature] = token.split('.');
    assert.ok(crypto.verify('RSA-SHA256', Buffer.from(head + '.' + body), keys.publicKey, Buffer.from(signature, 'base64url')));
    const claims = JSON.parse(Buffer.from(body, 'base64url')); assert.equal(claims.scope, 'rooms:list'); assert.equal(claims.sub, 'owner-site-id'); assert.equal(claims.exp - claims.iat, 45);
    return Response.json({ online: 2, rooms: [] });
  });
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store'); assert.deepEqual(await response.json(), { online: 2, rooms: [] });
});
test('join tickets reject CSRF, invalid room codes, and missing owner authorization', async () => {
  const { handleAdmin } = await import('../worker/admin.mjs');
  const request = (room, extra = {}) => new Request(origin + '/api/admin/join', { method: 'POST', headers: { ...identity, origin, 'content-type': 'application/json', ...extra }, body: JSON.stringify({ room }) });
  assert.equal((await handleAdmin(request('ABC234', { origin: 'https://attacker.example' }), env)).status, 403);
  assert.equal((await handleAdmin(request('../admin'), env)).status, 400);
  assert.equal((await handleAdmin(request('ABC234', { 'oai-authenticated-user-email': 'other@example.test' }), env)).status, 403);
  const result = await (await handleAdmin(request('abc234'), env)).json();
  const claims = JSON.parse(Buffer.from(result.ticket.split('.')[1], 'base64url'));
  assert.equal(claims.scope, 'room:join'); assert.equal(claims.room, 'ABC234'); assert.equal(result.expiresIn, 45);
  assert.equal((await handleAdmin(request('ABC234'), { ADMIN_OWNER_EMAIL: env.ADMIN_OWNER_EMAIL })).status, 503);
});
test('relay errors are errors, never a misleading empty online count', async () => {
  const { handleAdmin } = await import('../worker/admin.mjs');
  const request = new Request(origin + '/api/admin/rooms', { headers: identity });
  for (const fetcher of [async () => new Response('old relay'), async () => { throw new Error('secret internal failure'); }]) {
    const response = await handleAdmin(request, env, fetcher); assert.equal(response.status, 502); assert.equal((await response.text()).includes('secret internal'), false);
  }
});
