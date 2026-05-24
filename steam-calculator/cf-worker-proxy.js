/**
 * Cloudflare Worker - Steam API CORS Proxy
 *
 * 部署步骤：
 * 1. 打开 https://workers.cloudflare.com/ 注册免费账号
 * 2. 创建一个 Worker，将此文件内容粘贴进去
 * 3. 部署后得到地址如 https://your-proxy.your-name.workers.dev/
 * 4. 在 Steam Calculator 设置中填入该地址（末尾带 /）
 *
 * 免费额度：每天 10 万次请求，足够个人使用
 */

const ALLOWED_ORIGINS = [
  'https://yourusername.github.io',
  'http://localhost',
  'http://127.0.0.1',
  'null', // local file:// opens
];

const ALLOWED_HOSTS = [
  'api.steampowered.com',
  'store.steampowered.com',
];

export default {
  async fetch(request) {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    // Target URL is passed as the path after /
    // e.g., https://your-proxy.workers.dev/https://api.steampowered.com/...
    let target = url.pathname.slice(1) + url.search;

    // Also support ?url= parameter
    if (!target || target === '/') {
      target = url.searchParams.get('url');
    }

    if (!target) {
      return new Response(JSON.stringify({ error: 'Missing target URL. Use /{url} or ?url={url}' }), {
        status: 400,
        headers: { 'content-type': 'application/json', ...corsHeaders(request) },
      });
    }

    // Validate target host
    let targetUrl;
    try {
      targetUrl = new URL(target);
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid target URL' }), {
        status: 400,
        headers: { 'content-type': 'application/json', ...corsHeaders(request) },
      });
    }

    if (!ALLOWED_HOSTS.includes(targetUrl.hostname)) {
      return new Response(JSON.stringify({ error: 'Host not allowed' }), {
        status: 403,
        headers: { 'content-type': 'application/json', ...corsHeaders(request) },
      });
    }

    // Forward request
    try {
      const resp = await fetch(target, {
        method: request.method,
        headers: { 'User-Agent': 'SteamCalcProxy/1.0' },
      });

      const body = await resp.text();
      return new Response(body, {
        status: resp.status,
        headers: {
          'content-type': resp.headers.get('content-type') || 'application/json',
          'cache-control': 'public, max-age=300',
          ...corsHeaders(request),
        },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: 'Fetch failed: ' + err.message }), {
        status: 502,
        headers: { 'content-type': 'application/json', ...corsHeaders(request) },
      });
    }
  },
};

function corsHeaders(request) {
  const origin = request.headers.get('origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}
