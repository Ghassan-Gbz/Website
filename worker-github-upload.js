// Cloudflare Worker — CORS proxy for uploading release assets to GitHub from the GBZ Admin browser.
// Deploy: Cloudflare Dashboard -> Workers & Pages -> Create -> paste this file -> Deploy.
// Then paste the worker URL (https://<name>.<you>.workers.dev) into GBZ Admin -> Settings -> "Cloudflare Worker proxy URL".
// The worker stores NO secrets: it just forwards the Authorization header your browser sends.
const ALLOWED_ORIGINS = ['https://ghassan-gbz.github.io', 'http://localhost:5173', 'http://localhost:8080'];
const ALLOWED_PATH = /^\/repos\/Ghassan-Gbz\/[A-Za-z0-9._-]+\/releases\/\d+\/assets$/;

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    if (!ALLOWED_ORIGINS.includes(origin)) return new Response('Origin not allowed', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(request.url);
    if (request.method !== 'POST' || !ALLOWED_PATH.test(url.pathname)) {
      return new Response('Only POST /repos/Ghassan-Gbz/<repo>/releases/<id>/assets is allowed', { status: 400, headers: cors(origin) });
    }
    if (!request.headers.get('Authorization')) return new Response('Missing Authorization header', { status: 401, headers: cors(origin) });

    const upstream = new Request('https://uploads.github.com' + url.pathname + url.search, request);
    upstream.headers.delete('Origin');
    upstream.headers.set('User-Agent', 'gbz-store-upload-proxy');
    const res = await fetch(upstream);
    const headers = new Headers(res.headers);
    Object.entries(cors(origin)).forEach(([k, v]) => headers.set(k, v));
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
};
