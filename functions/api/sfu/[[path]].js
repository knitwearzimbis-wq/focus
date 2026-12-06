// Cloudflare Pages Function: a small, locked-down proxy to the Cloudflare Realtime SFU.
// The app secret stays here on the server; browsers only send WebRTC offers/answers.
// Set SFU_APP_ID and SFU_APP_SECRET in the Pages project's settings (Variables and Secrets).

const ALLOWED = /^sessions\/new$|^sessions\/[A-Za-z0-9_-]{1,128}\/(tracks\/(new|close)|renegotiate)$/;

export async function onRequest({ request, env, params }) {
  const path = [].concat(params.path || []).join('/');
  const json = (obj, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

  if (path === 'ping') return json({ ok: !!(env.SFU_APP_ID && env.SFU_APP_SECRET) });
  if (!env.SFU_APP_ID || !env.SFU_APP_SECRET) return json({ errorCode: 'not_configured', errorDescription: 'Video server is not set up yet.' }, 503);
  if (!ALLOWED.test(path) || !['POST', 'PUT'].includes(request.method)) return json({ errorCode: 'not_found' }, 404);

  const body = await request.text();
  if (body.length > 200000) return json({ errorCode: 'too_large' }, 413);

  const upstream = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${env.SFU_APP_ID}/${path}`, {
    method: request.method,
    headers: { Authorization: `Bearer ${env.SFU_APP_SECRET}`, 'content-type': 'application/json' },
    body: body || undefined,
  });
  return new Response(upstream.body, { status: upstream.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
