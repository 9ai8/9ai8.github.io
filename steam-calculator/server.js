/**
 * 本地开发服务器 - 静态文件 + Steam API 代理
 * 用法: node server.js
 * 打开: http://localhost:3000
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const DIR = __dirname;

// Auto-detect HTTP proxy from environment
const PROXY_URL = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

/**
 * Fetch a URL via HTTP CONNECT proxy (for HTTPS targets)
 */
function fetchViaProxy(targetUrl, proxyUrl, callback) {
  const proxy = new URL(proxyUrl);
  const target = new URL(targetUrl);

  const connectReq = http.request({
    host: proxy.hostname,
    port: proxy.port,
    method: 'CONNECT',
    path: `${target.hostname}:443`,
  });

  connectReq.on('connect', (connectRes, socket) => {
    if (connectRes.statusCode !== 200) {
      callback(new Error(`Proxy CONNECT failed: ${connectRes.statusCode}`));
      socket.destroy();
      return;
    }

    const tlsOptions = {
      host: target.hostname,
      socket: socket,
      servername: target.hostname,
    };

    const tlsSocket = require('tls').connect(tlsOptions, () => {
      const reqPath = target.pathname + target.search;
      const raw = `GET ${reqPath} HTTP/1.1\r\nHost: ${target.hostname}\r\nUser-Agent: SteamCalc/1.0\r\nAccept: */*\r\nConnection: close\r\n\r\n`;
      tlsSocket.write(raw);

      let data = Buffer.alloc(0);
      tlsSocket.on('data', (chunk) => { data = Buffer.concat([data, chunk]); });
      tlsSocket.on('end', () => {
        const str = data.toString();
        const headerEnd = str.indexOf('\r\n\r\n');
        if (headerEnd === -1) {
          callback(new Error('Invalid response'));
          return;
        }
        const headerPart = str.substring(0, headerEnd);
        const body = str.substring(headerEnd + 4);
        const statusMatch = headerPart.match(/^HTTP\/[\d.]+ (\d+)/);
        const statusCode = statusMatch ? parseInt(statusMatch[1]) : 200;
        const ctMatch = headerPart.match(/Content-Type:\s*(.+)/i);
        const contentType = ctMatch ? ctMatch[1].trim() : 'application/json';

        callback(null, { statusCode, contentType, body });
      });
    });

    tlsSocket.on('error', (e) => callback(e));
  });

  connectReq.on('error', (e) => callback(e));
  connectReq.setTimeout(15000, () => { connectReq.destroy(); callback(new Error('Proxy connect timeout')); });
  connectReq.end();
}

/**
 * Fetch a URL directly (no proxy)
 */
function fetchDirect(targetUrl, callback) {
  https.get(targetUrl, { headers: { 'User-Agent': 'SteamCalc/1.0' }, timeout: 15000 }, (upstream) => {
    let data = '';
    upstream.on('data', (chunk) => { data += chunk; });
    upstream.on('end', () => {
      callback(null, {
        statusCode: upstream.statusCode,
        contentType: upstream.headers['content-type'] || 'application/json',
        body: data,
      });
    });
  }).on('error', (e) => callback(e))
    .on('timeout', function () { this.destroy(); callback(new Error('Request timeout')); });
}

http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  // Proxy: /proxy?url=https://api.steampowered.com/...
  if (url.pathname === '/proxy') {
    const target = url.searchParams.get('url');
    if (!target) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end('{"error":"missing url param"}');
    }

    let targetUrl;
    try { targetUrl = new URL(target); } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end('{"error":"invalid url"}');
    }

    const allowed = ['api.steampowered.com', 'store.steampowered.com'];
    if (!allowed.includes(targetUrl.hostname)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end('{"error":"host not allowed"}');
    }

    const handler = (err, result) => {
      if (err) {
        console.error(`[proxy] ${target} -> ERROR: ${err.message}`);
        res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: err.message }));
        return;
      }
      console.log(`[proxy] ${targetUrl.pathname} -> ${result.statusCode}`);
      res.writeHead(result.statusCode, {
        'Content-Type': result.contentType,
        'Access-Control-Allow-Origin': '*',
      });
      res.end(result.body);
    };

    if (PROXY_URL) {
      fetchViaProxy(target, PROXY_URL, handler);
    } else {
      fetchDirect(target, handler);
    }
    return;
  }

  // Static files
  let filePath = path.join(DIR, url.pathname === '/' ? 'index.html' : url.pathname);
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}).listen(PORT, () => {
  console.log(`\n  Steam Calculator running at:\n`);
  console.log(`  > http://localhost:${PORT}\n`);
  console.log(`  Proxy: ${PROXY_URL || '(direct)'}\n`);
});
