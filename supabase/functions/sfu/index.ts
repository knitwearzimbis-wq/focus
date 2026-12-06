// Focus — Supabase Edge Function: a small, locked-down proxy to the Cloudflare Realtime SFU.
// The app secret stays here; browsers only send WebRTC offers/answers.
// Secrets: SFU_APP_ID and SFU_APP_SECRET (Supabase dashboard → Edge Functions → Secrets).

const ALLOWED = /^sessions\/new$|^sessions\/[A-Za-z0-9_-]{1,128}\/(tracks\/(new|close)|renegotiate)$/;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization, apikey, x-client-info',
  'access-control-max-age': '86400',
};

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/sfu\/?/, '');
  const appId = Deno.env.get('SFU_APP_ID');
  const secret = Deno.env.get('SFU_APP_SECRET');

  if (path === 'ping') return json({ ok: !!(appId && secret) });
  if (!appId || !secret) return json({ errorCode: 'not_configured', errorDescription: 'Video server is not set up yet.' }, 503);
  if (!ALLOWED.test(path) || !['POST', 'PUT'].includes(req.method)) return json({ errorCode: 'not_found' }, 404);

  const body = await req.text();
  if (body.length > 200000) return json({ errorCode: 'too_large' }, 413);

  const upstream = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${appId}/${path}`, {
    method: req.method,
    headers: { Authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: body || undefined,
  });
  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
});
