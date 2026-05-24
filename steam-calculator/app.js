/* ── Config ─────────────────────────────────────── */
const STORE_PREFIX = 'steam-calc-';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(STORE_PREFIX + k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(STORE_PREFIX + k, JSON.stringify(v));

// Auto-detect: localhost uses local proxy server, otherwise use external proxy
const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const defaultProxy = isLocal ? '/proxy?url=' : 'https://api.allorigins.win/raw?url=';

let config = {
  lang: load('lang', detectLanguage()),
  apiKey: load('apiKey', ''),
  proxy: load('proxy', defaultProxy),
  currency: load('currency', 'USD'),
};
window.__lang = config.lang;

/* ── DOM refs ──────────────────────────────────── */
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

/* ── Init ──────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  renderUI();
  bindEvents();
  // Restore saved inputs
  $('#steamId').value = load('lastId', '');
  $('#apiKey').value = config.apiKey;
});

/* ── i18n render ───────────────────────────────── */
function renderUI() {
  window.__lang = config.lang;
  $$('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (el.tagName === 'INPUT') el.placeholder = t(key);
    else el.textContent = t(key);
  });
  // Language selector
  const sel = $('#langSelect');
  if (sel) sel.value = config.lang;
  // Currency in settings
  const cur = $('#settingsCurrency');
  if (cur) cur.value = config.currency;
  const proxy = $('#settingsProxy');
  if (proxy) proxy.value = config.proxy;
}

/* ── Events ────────────────────────────────────── */
function bindEvents() {
  $('#langSelect').addEventListener('change', (e) => {
    config.lang = e.target.value;
    save('lang', config.lang);
    renderUI();
    // Re-render results if visible
    if (window.__lastData) renderResults(window.__lastData);
  });

  $('#calcBtn').addEventListener('click', doCalculate);
  $('#demoBtn').addEventListener('click', doDemo);
  $('#steamId').addEventListener('keydown', (e) => { if (e.key === 'Enter') doCalculate(); });

  // Settings modal
  $('#settingsBtn').addEventListener('click', () => {
    $('#settingsProxy').value = config.proxy;
    $('#settingsCurrency').value = config.currency;
    $('#settingsModal').classList.add('visible');
  });
  $('#settingsCancel').addEventListener('click', () => $('#settingsModal').classList.remove('visible'));
  $('#settingsSave').addEventListener('click', () => {
    config.proxy = $('#settingsProxy').value.trim();
    config.currency = $('#settingsCurrency').value;
    save('proxy', config.proxy);
    save('currency', config.currency);
    $('#settingsModal').classList.remove('visible');
    if (window.__lastData) renderResults(window.__lastData);
  });
  $('#settingsModal').addEventListener('click', (e) => {
    if (e.target === $('#settingsModal')) $('#settingsModal').classList.remove('visible');
  });
}

/* ── Steam ID parsing ──────────────────────────── */
function parseSteamInput(input) {
  input = input.trim();
  // Full URL: steamcommunity.com/profiles/76561198xxxxx
  let m = input.match(/steamcommunity\.com\/profiles\/(\d+)/);
  if (m) return { type: 'id', value: m[1] };
  // Full URL: steamcommunity.com/id/vanityname
  m = input.match(/steamcommunity\.com\/id\/([^/\s]+)/);
  if (m) return { type: 'vanity', value: m[1] };
  // Raw Steam64 ID
  if (/^\d{17}$/.test(input)) return { type: 'id', value: input };
  // Vanity name
  if (/^[\w-]+$/.test(input)) return { type: 'vanity', value: input };
  return null;
}

/* ── Steam ID Conversions ─────────────────────── */
const STEAM_EPOCH = 76561197960265728n;

function computeSteamIds(steamId64Str) {
  const id64 = BigInt(steamId64Str);
  const accountId = Number(id64 - STEAM_EPOCH);

  // Steam2 ID: STEAM_1:Y:Z
  const y = accountId & 1;
  const z = Math.floor(accountId / 2);
  const steam2 = `STEAM_1:${y}:${z}`;

  // Steam3 ID: [U:1:AccountID]
  const steam3 = `[U:1:${accountId}]`;

  // Steam3 Hex: steam:1100001 + hex(accountId)
  const steam3Hex = `steam:1100001${(accountId >>> 0).toString(16).padStart(8, '0')}`;

  // Short URL: https://s.team/p/XXXX-XXXX
  const SHORT_CHARS = 'bcdfghjkmnpqrtvw';
  let shortCode = '';
  for (let i = 28; i >= 0; i -= 4) {
    shortCode += SHORT_CHARS[(accountId >>> i) & 0xF];
  }
  shortCode = shortCode.slice(0, 4) + '-' + shortCode.slice(4);
  shortCode = shortCode.replace(/b+$/, '').replace(/-$/, '');
  const shortUrl = `https://s.team/p/${shortCode}`;

  // CS2 Friend Code
  const cs2Code = computeCS2FriendCode(accountId);

  return { steamId64: steamId64Str, accountId, steam2, steam3, steam3Hex, shortUrl, cs2Code };
}

function computeCS2FriendCode(accountId) {
  const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  // Step 1: MD5 hash of (accountId | 0x4353474F00000000) as LE bytes
  const val = BigInt(accountId >>> 0) | 0x4353474F00000000n;
  const hashIn = new Uint8Array(8);
  let v = val;
  for (let i = 0; i < 8; i++) { hashIn[i] = Number(v & 0xFFn); v >>= 8n; }
  const digest = md5bytes(hashIn);
  const h = BigInt(digest[0]) | (BigInt(digest[1]) << 8n) | (BigInt(digest[2]) << 16n) | (BigInt(digest[3]) << 24n);

  // Step 2: Interleave accountId nibbles with hash bits
  let sid = BigInt(accountId >>> 0);
  let r = 0n;
  for (let i = 0; i < 8; i++) {
    const idNib = sid & 0xFn;
    sid >>= 4n;
    const hBit = (h >> BigInt(i)) & 1n;
    const a = (r << 4n) | idNib;
    r = ((r >> 28n) << 32n) | (a & 0xFFFFFFFFn);
    r = ((r >> 31n) << 32n) | (((a << 1n) | hBit) & 0xFFFFFFFFn);
  }

  // Step 3: Byte-swap (reverse 8 LE bytes, re-read as LE)
  const leBytes = [];
  let tmp = r;
  for (let i = 0; i < 8; i++) { leBytes.push(Number(tmp & 0xFFn)); tmp >>= 8n; }
  const reversed = leBytes.slice().reverse();
  let swapped = 0n, base = 1n;
  for (const b of reversed) { swapped += BigInt(b) * base; base *= 256n; }

  // Step 4: Base32 encode (13 chars with dashes)
  let code = '';
  for (let i = 0; i < 13; i++) {
    if (i === 4 || i === 9) code += '-';
    code += CHARSET[Number(swapped & 0x1Fn)];
    swapped >>= 5n;
  }
  if (code.startsWith('AAAA-')) code = code.slice(5);
  return code;
}

/* ── MD5 (browser-compatible) ────────────────── */
function md5bytes(input) {
  const K = new Uint32Array([
    0xd76aa478,0xe8c7b756,0x242070db,0xc1bdceee,0xf57c0faf,0x4787c62a,0xa8304613,0xfd469501,
    0x698098d8,0x8b44f7af,0xffff5bb1,0x895cd7be,0x6b901122,0xfd987193,0xa679438e,0x49b40821,
    0xf61e2562,0xc040b340,0x265e5a51,0xe9b6c7aa,0xd62f105d,0x02441453,0xd8a1e681,0xe7d3fbc8,
    0x21e1cde6,0xc33707d6,0xf4d50d87,0x455a14ed,0xa9e3e905,0xfcefa3f8,0x676f02d9,0x8d2a4c8a,
    0xfffa3942,0x8771f681,0x6d9d6122,0xfde5380c,0xa4beea44,0x4bdecfa9,0xf6bb4b60,0xbebfbc70,
    0x289b7ec6,0xeaa127fa,0xd4ef3085,0x04881d05,0xd9d4d039,0xe6db99e5,0x1fa27cf8,0xc4ac5665,
    0xf4292244,0x432aff97,0xab9423a7,0xfc93a039,0x655b59c3,0x8f0ccc92,0xffeff47d,0x85845dd1,
    0x6fa87e4f,0xfe2ce6e0,0xa3014314,0x4e0811a1,0xf7537e82,0xbd3af235,0x2ad7d2bb,0xeb86d391]);
  const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
    5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
    4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
    6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const len = input.length;
  const padLen = ((56 - (len + 1) % 64) + 64) % 64;
  const msg = new Uint8Array(len + 1 + padLen + 8);
  msg.set(input); msg[len] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(msg.length - 8, len * 8, true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < msg.length; off += 64) {
    const M = [];
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
    let [A, B, C, D] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16), odv = new DataView(out.buffer);
  odv.setUint32(0, a0, true); odv.setUint32(4, b0, true);
  odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
  return out;
}

function getVanityName(profileUrl) {
  if (!profileUrl) return null;
  const m = profileUrl.match(/\/id\/([^/]+)/);
  return m ? m[1] : null;
}

function renderSteamIdInfo(steamId64, player) {
  const ids = computeSteamIds(steamId64);
  const vanity = getVanityName(player.profileurl);
  const profileBase = player.profileurl || `https://steamcommunity.com/profiles/${steamId64}`;
  const sec = (v) => `<span class="id-secondary">${v}</span>`;

  $('#steamIdInfo').innerHTML = `
    <table class="id-table">
      <tbody>
        <tr><td class="id-label">SteamID</td><td class="id-value"><span class="id-mono">${ids.steamId64}</span></td></tr>
        <tr><td class="id-label">Vanity URL</td><td class="id-value">${vanity ? `<span class="id-mono">${escHtml(vanity)}</span>` : sec('Not set')}</td></tr>
        <tr><td class="id-label">AccountID</td><td class="id-value"><span class="id-mono">${ids.accountId}</span></td></tr>
        <tr><td class="id-label">Steam2 ID</td><td class="id-value"><span class="id-mono">${ids.steam2}</span></td></tr>
        <tr><td class="id-label">Steam3 ID</td><td class="id-value"><span class="id-mono">${ids.steam3}</span></td></tr>
        <tr><td class="id-label">Short URL</td><td class="id-value"><a href="${ids.shortUrl}" target="_blank" class="id-link">${ids.shortUrl}</a></td></tr>
        <tr><td class="id-label">CS2 Friend</td><td class="id-value"><span class="id-mono">${ids.cs2Code}</span></td></tr>
        <tr><td class="id-label">Steam3 Hex</td><td class="id-value"><span class="id-mono">${ids.steam3Hex}</span></td></tr>
      </tbody>
    </table>
    <div class="id-links-bar">
      <span class="id-links-label">STEAM LINKS:</span>
      <a href="${profileBase}" target="_blank">${t('profile') || 'Profile'}</a>
      <span class="id-sep">|</span>
      <a href="${profileBase}/inventory/" target="_blank">Inventory</a>
      <span class="id-sep">|</span>
      <a href="${profileBase}/friends/" target="_blank">Friends</a>
      <span class="id-sep">|</span>
      <a href="https://store.steampowered.com/wishlist/profiles/${steamId64}/" target="_blank">Wishlist</a>
      <span class="id-sep">|</span>
      <a href="${profileBase}/games/?tab=all" target="_blank">Games</a>
    </div>`;
  $('#steamIdInfo').style.display = 'block';
}

/* ── API calls ─────────────────────────────────── */
function apiUrl(path) {
  const base = 'https://api.steampowered.com' + path;
  if (config.proxy) return config.proxy + encodeURIComponent(base);
  return base;
}

function storeUrl(path) {
  const base = 'https://store.steampowered.com' + path;
  if (config.proxy) return config.proxy + encodeURIComponent(base);
  return base;
}

async function resolveVanity(vanity) {
  const url = apiUrl(`/ISteamUser/ResolveVanityURL/v1/?key=${config.apiKey}&vanityurl=${vanity}`);
  const res = await fetch(url);
  const data = await res.json();
  if (data.response?.success === 1) return data.response.steamid;
  throw new Error('notFound');
}

async function getPlayerSummary(steamId) {
  const url = apiUrl(`/ISteamUser/GetPlayerSummaries/v2/?key=${config.apiKey}&steamids=${steamId}`);
  const res = await fetch(url);
  const data = await res.json();
  const players = data.response?.players;
  if (!players || players.length === 0) throw new Error('notFound');
  return players[0];
}

async function getOwnedGames(steamId) {
  const url = apiUrl(`/IPlayerService/GetOwnedGames/v1/?key=${config.apiKey}&steamid=${steamId}&include_appinfo=1&include_played_free_games=1`);
  const res = await fetch(url);
  const data = await res.json();
  if (!data.response || data.response.game_count === undefined) throw new Error('private');
  return data.response.games || [];
}

async function getAppPrices(appIds) {
  const cc = CURRENCIES[config.currency]?.code || 'us';
  const url = storeUrl(`/api/appdetails?appids=${appIds.join(',')}&cc=${cc}&filters=price_overview`);
  try {
    const res = await fetch(url);
    return await res.json();
  } catch {
    return {};
  }
}

/* ── Price fetching with cache & batching ──────── */
async function fetchPricesForGames(games, onProgress) {
  const cc = CURRENCIES[config.currency]?.code || 'us';
  const cacheKey = 'prices-' + cc;
  const cache = load(cacheKey, {});
  const results = {};
  const toFetch = [];

  for (const g of games) {
    if (cache[g.appid] !== undefined) {
      results[g.appid] = cache[g.appid];
    } else {
      toFetch.push(g.appid);
    }
  }

  const batchSize = 30;
  for (let i = 0; i < toFetch.length; i += batchSize) {
    const batch = toFetch.slice(i, i + batchSize);
    onProgress(i, toFetch.length);
    try {
      const data = await getAppPrices(batch);
      for (const id of batch) {
        const info = data?.[id];
        if (info?.success && info.data?.price_overview) {
          const p = info.data.price_overview;
          results[id] = { initial: p.initial / 100, final: p.final / 100, discount: p.discount_percent };
          cache[id] = results[id];
        } else if (info?.success && !info.data?.price_overview) {
          results[id] = { initial: 0, final: 0, discount: 0, free: true };
          cache[id] = results[id];
        } else {
          results[id] = null;
          cache[id] = null;
        }
      }
    } catch {
      // Batch failed, mark as unknown
      for (const id of batch) { results[id] = null; cache[id] = null; }
    }
    // Small delay to avoid rate limit
    if (i + batchSize < toFetch.length) await sleep(300);
  }
  onProgress(toFetch.length, toFetch.length);
  save(cacheKey, cache);
  return results;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* ── Calculate ─────────────────────────────────── */
async function doCalculate() {
  const input = $('#steamId').value.trim();
  const apiKey = $('#apiKey').value.trim();

  if (!apiKey) return showStatus('error', t('errorApiKey'));
  if (!input) return showStatus('error', t('errorInvalidId'));

  const parsed = parseSteamInput(input);
  if (!parsed) return showStatus('error', t('errorInvalidId'));

  // Save
  config.apiKey = apiKey;
  save('apiKey', apiKey);
  save('lastId', input);

  showStatus('loading', t('loading'));
  setLoading(true);

  try {
    let steamId = parsed.value;
    if (parsed.type === 'vanity') {
      steamId = await resolveVanity(parsed.value);
    }

    showStatus('loading', t('fetchingGames'));
    let player;
    try {
      player = await getPlayerSummary(steamId);
    } catch (e) {
      throw new Error('notFound');
    }

    let games;
    try {
      games = await getOwnedGames(steamId);
    } catch (e) {
      if (e.message === 'private') {
        // Show profile info even for private profiles
        renderPrivateProfile(player, steamId);
        return;
      }
      throw e;
    }

    // Fetch prices
    showStatus('loading', t('fetchingPrices', { current: 0, total: games.length }));
    showProgress(true, 0);
    const prices = await fetchPricesForGames(games, (cur, total) => {
      showStatus('loading', t('fetchingPrices', { current: cur, total }));
      showProgress(true, total > 0 ? (cur / total) * 100 : 0);
    });
    showProgress(true, 100);

    const data = { player, games, prices, steamId };
    window.__lastData = data;
    renderResults(data);
    hideStatus();
    showProgress(false);
  } catch (err) {
    showProgress(false);
    if (err.message === 'notFound') showStatus('error', t('errorNotFound'));
    else showStatus('error', t('errorNetwork'));
  } finally {
    setLoading(false);
  }
}

/* ── Demo Mode ─────────────────────────────────── */
function doDemo() {
  const demoGames = [
    { appid: 730, name: 'Counter-Strike 2', playtime_forever: 12453, img_icon_url: '' },
    { appid: 570, name: 'Dota 2', playtime_forever: 8921, img_icon_url: '' },
    { appid: 440, name: 'Team Fortress 2', playtime_forever: 3200, img_icon_url: '' },
    { appid: 1091500, name: 'Cyberpunk 2077', playtime_forever: 1850, img_icon_url: '' },
    { appid: 1245620, name: 'ELDEN RING', playtime_forever: 2100, img_icon_url: '' },
    { appid: 292030, name: 'The Witcher 3: Wild Hunt', playtime_forever: 1530, img_icon_url: '' },
    { appid: 1174180, name: 'Red Dead Redemption 2', playtime_forever: 980, img_icon_url: '' },
    { appid: 413150, name: 'Stardew Valley', playtime_forever: 620, img_icon_url: '' },
    { appid: 105600, name: 'Terraria', playtime_forever: 540, img_icon_url: '' },
    { appid: 814380, name: 'Sekiro', playtime_forever: 480, img_icon_url: '' },
    { appid: 1086940, name: 'Baldur\'s Gate 3', playtime_forever: 1340, img_icon_url: '' },
    { appid: 367520, name: 'Hollow Knight', playtime_forever: 280, img_icon_url: '' },
    { appid: 1151640, name: 'Horizon Zero Dawn', playtime_forever: 420, img_icon_url: '' },
    { appid: 1238810, name: 'Battlefield V', playtime_forever: 0, img_icon_url: '' },
    { appid: 1938090, name: 'Call of Duty: MW III', playtime_forever: 0, img_icon_url: '' },
    { appid: 620, name: 'Portal 2', playtime_forever: 180, img_icon_url: '' },
    { appid: 218620, name: 'PAYDAY 2', playtime_forever: 0, img_icon_url: '' },
    { appid: 250900, name: 'The Binding of Isaac: Rebirth', playtime_forever: 860, img_icon_url: '' },
    { appid: 1145360, name: 'Hades', playtime_forever: 320, img_icon_url: '' },
    { appid: 252490, name: 'Rust', playtime_forever: 2800, img_icon_url: '' },
    { appid: 578080, name: 'PUBG: BATTLEGROUNDS', playtime_forever: 4600, img_icon_url: '' },
    { appid: 271590, name: 'Grand Theft Auto V', playtime_forever: 1200, img_icon_url: '' },
    { appid: 1817070, name: 'Marvel\'s Spider-Man Remastered', playtime_forever: 350, img_icon_url: '' },
    { appid: 892970, name: 'Valheim', playtime_forever: 0, img_icon_url: '' },
    { appid: 1366540, name: 'Dyson Sphere Program', playtime_forever: 0, img_icon_url: '' },
  ];

  const demoPrices = {};
  const priceMap = {
    730: 0, 570: 0, 440: 0, 578080: 0, 218620: 0,
    1091500: 59.99, 1245620: 59.99, 292030: 39.99, 1174180: 59.99,
    413150: 14.99, 105600: 9.99, 814380: 59.99, 1086940: 59.99,
    367520: 14.99, 1151640: 49.99, 1238810: 39.99, 1938090: 69.99,
    620: 9.99, 250900: 14.99, 1145360: 24.99, 252490: 39.99,
    271590: 29.99, 1817070: 59.99, 892970: 19.99, 1366540: 19.99,
  };
  for (const g of demoGames) {
    const p = priceMap[g.appid] ?? 19.99;
    demoPrices[g.appid] = p === 0
      ? { initial: 0, final: 0, discount: 0, free: true }
      : { initial: p * 100 / 100, final: p * 0.8, discount: 20 };
  }

  const data = {
    player: {
      steamid: '76561198012345678',
      personaname: 'DemoPlayer',
      avatarfull: '',
      profileurl: 'https://steamcommunity.com/profiles/76561198012345678',
      timecreated: 1262304000, // 2010-01-01
      loccountrycode: 'CN',
    },
    games: demoGames,
    prices: demoPrices,
    steamId: '76561198012345678',
    isDemo: true,
  };

  window.__lastData = data;
  renderResults(data);
  hideStatus();
}

/* ── Private Profile ──────────────────────────── */
function renderPrivateProfile(player, steamId) {
  // Show avatar and name
  const avatarEl = $('#profileAvatar');
  if (player.avatarfull) {
    avatarEl.src = player.avatarfull;
    avatarEl.style.display = '';
  } else {
    avatarEl.style.display = 'none';
  }
  $('#profileName').innerHTML = `<a href="${player.profileurl}" target="_blank">${escHtml(player.personaname)}</a>`;

  const memberDate = player.timecreated ? new Date(player.timecreated * 1000) : null;
  let metaHtml = `<span>Steam ID: ${steamId}</span>`;
  if (memberDate) {
    const years = ((Date.now() - memberDate.getTime()) / (365.25 * 24 * 3600 * 1000)).toFixed(1);
    metaHtml += `<span>${t('memberSince')} ${memberDate.toLocaleDateString()}</span>`;
    metaHtml += `<span class="badge">${t('accountAge', { years })}</span>`;
  }
  if (player.loccountrycode) {
    metaHtml += `<span>${player.loccountrycode}</span>`;
  }
  $('#profileMeta').innerHTML = metaHtml;

  // Show Steam ID info
  renderSteamIdInfo(steamId, player);

  // Show private notice in stats panel
  $('#statsPanel').innerHTML = `
    <div class="private-notice">
      <div class="private-icon">🔒</div>
      <h3>${t('errorPrivate')}</h3>
      <p>${t('privateHint')}</p>
      <div class="private-steps">
        <p>${t('privateStep1')}</p>
        <p>${t('privateStep2')}</p>
        <p>${t('privateStep3')}</p>
      </div>
      <a href="https://steamcommunity.com/my/edit/settings" target="_blank" class="btn btn-secondary" style="margin-top:12px">${t('privateOpenSettings')}</a>
    </div>`;

  // Hide game table
  $('.table-section').style.display = 'none';

  // Show results area
  $('.results').classList.add('visible');
  hideStatus();
  showProgress(false);
}

/* ── Render results ────────────────────────────── */
function renderResults(data) {
  const { player, games, prices } = data;
  const cur = CURRENCIES[config.currency] || CURRENCIES.USD;

  // Profile
  const avatarEl = $('#profileAvatar');
  if (player.avatarfull) {
    avatarEl.src = player.avatarfull;
    avatarEl.style.display = '';
  } else {
    avatarEl.style.display = 'none';
  }
  $('#profileName').textContent = player.personaname;
  if (!data.isDemo) {
    $('#profileName').innerHTML = `<a href="${player.profileurl}" target="_blank">${escHtml(player.personaname)}</a>`;
  }

  const memberDate = player.timecreated ? new Date(player.timecreated * 1000) : null;
  let metaHtml = '';
  if (memberDate) {
    const years = ((Date.now() - memberDate.getTime()) / (365.25 * 24 * 3600 * 1000)).toFixed(1);
    metaHtml += `<span>${t('memberSince')} ${memberDate.toLocaleDateString()}</span>`;
    metaHtml += `<span class="badge">${t('accountAge', { years })}</span>`;
  }
  if (player.loccountrycode) {
    metaHtml += `<span>${player.loccountrycode}</span>`;
  }
  $('#profileMeta').innerHTML = metaHtml;

  // Steam ID info
  renderSteamIdInfo(data.steamId, player);

  // Calculate stats
  const totalGames = games.length;
  const playedGames = games.filter((g) => g.playtime_forever > 0);
  const notPlayed = totalGames - playedGames.length;
  const totalMinutes = games.reduce((s, g) => s + (g.playtime_forever || 0), 0);
  const totalHours = totalMinutes / 60;

  let totalValue = 0;
  let totalValueSale = 0;
  let pricedCount = 0;
  for (const g of games) {
    const p = prices[g.appid];
    if (p && !p.free && p.initial > 0) {
      totalValue += p.initial;
      totalValueSale += p.final;
      pricedCount++;
    }
  }

  const mostPlayed = [...games].sort((a, b) => b.playtime_forever - a.playtime_forever)[0];
  const avgPrice = pricedCount > 0 ? totalValue / pricedCount : 0;
  const pricePerHour = totalHours > 0 ? totalValueSale / totalHours : 0;
  const playedPercent = totalGames > 0 ? (playedGames.length / totalGames) * 100 : 0;

  const fmt = (n) => cur.symbol + n.toFixed(2);
  const avgPlaytime = playedGames.length > 0 ? totalHours / playedGames.length : 0;

  // Stats Panel - SteamDB Style
  $('#statsPanel').innerHTML = `
    <div class="stats-worth">
      <div class="stats-worth-item">
        <div class="stats-worth-label">${t('accountWorth')}</div>
        <div class="stats-worth-value">${fmt(totalValue)}</div>
      </div>
      <div class="stats-worth-item">
        <div class="stats-worth-label">${t('accountWorthWithSales')}</div>
        <div class="stats-worth-value sale">${fmt(totalValueSale)}</div>
      </div>
    </div>
    <div class="stats-details">
      <div class="stats-detail-item">
        <div class="stats-detail-label">${t('gamesOwned')}</div>
        <div class="stats-detail-value">${totalGames}</div>
        <div class="stats-detail-sub"><span class="played">${playedGames.length} ${t('gamesPlayed')}</span> · <span class="not-played">${notPlayed} ${t('gamesNotPlayed')}</span></div>
      </div>
      <div class="stats-detail-item">
        <div class="stats-detail-label">${t('gamesNotPlayed')}</div>
        <div class="stats-detail-value">${notPlayed} <span style="font-size:14px;color:var(--text-secondary)">(${playedPercent > 0 ? (100 - playedPercent).toFixed(0) : 0}%)</span></div>
        <div class="play-bar"><div class="play-bar-fill" style="width:${playedPercent}%"></div></div>
      </div>
      <div class="stats-detail-item">
        <div class="stats-detail-label">${t('totalPlaytime')}</div>
        <div class="stats-detail-value">${t('hours', { n: Math.round(totalHours).toLocaleString() })}</div>
        <div class="stats-detail-sub">${(totalHours / 24).toFixed(1)} days</div>
      </div>
    </div>
    <div class="stats-details">
      <div class="stats-detail-item">
        <div class="stats-detail-label">${t('avgPrice')}</div>
        <div class="stats-detail-value">${fmt(avgPrice)}</div>
      </div>
      <div class="stats-detail-item">
        <div class="stats-detail-label">${t('pricePerHour')}</div>
        <div class="stats-detail-value green">${fmt(pricePerHour)}</div>
      </div>
      <div class="stats-detail-item">
        <div class="stats-detail-label">${t('mostPlayed')}</div>
        <div class="stats-detail-value small">${mostPlayed ? escHtml(mostPlayed.name) : '-'}</div>
        <div class="stats-detail-sub">${mostPlayed ? t('playtimeHours', { n: Math.round(mostPlayed.playtime_forever / 60).toLocaleString() }) : ''}</div>
      </div>
    </div>`;

  // Game table
  $('.table-section').style.display = '';
  renderGameTable(games, prices, cur);

  // Show results
  $('.results').classList.add('visible');
}

/* ── Game Table ────────────────────────────────── */
let tableState = { sort: 'playtime', dir: 'desc', filter: 'all', search: '' };

function renderGameTable(games, prices, cur) {
  const tableHead = $('#tableHead');
  const tableBody = $('#tableBody');
  const maxPlaytime = Math.max(...games.map((g) => g.playtime_forever), 1);

  // Setup controls
  setupTableControls(games, prices, cur);

  // Header
  tableHead.innerHTML = `
    <tr>
      <th class="col-num">#</th>
      <th data-sort="name" class="${tableState.sort === 'name' ? 'sorted' : ''}">${t('gameName')} ${tableState.sort === 'name' ? arrow(tableState.dir) : ''}</th>
      <th data-sort="playtime" class="${tableState.sort === 'playtime' ? 'sorted' : ''}">${t('playtime')} ${tableState.sort === 'playtime' ? arrow(tableState.dir) : ''}</th>
      <th data-sort="price" class="${tableState.sort === 'price' ? 'sorted' : ''}">${t('price')} ${tableState.sort === 'price' ? arrow(tableState.dir) : ''}</th>
    </tr>`;

  // Sort & filter
  let filtered = [...games];
  if (tableState.filter === 'played') filtered = filtered.filter((g) => g.playtime_forever > 0);
  if (tableState.filter === 'notplayed') filtered = filtered.filter((g) => !g.playtime_forever);
  if (tableState.search) {
    const q = tableState.search.toLowerCase();
    filtered = filtered.filter((g) => g.name.toLowerCase().includes(q));
  }

  filtered.sort((a, b) => {
    let va, vb;
    if (tableState.sort === 'name') { va = a.name.toLowerCase(); vb = b.name.toLowerCase(); return tableState.dir === 'asc' ? (va < vb ? -1 : 1) : (va > vb ? -1 : 1); }
    if (tableState.sort === 'playtime') { va = a.playtime_forever; vb = b.playtime_forever; }
    if (tableState.sort === 'price') { va = prices[a.appid]?.initial ?? -1; vb = prices[b.appid]?.initial ?? -1; }
    return tableState.dir === 'asc' ? va - vb : vb - va;
  });

  if (filtered.length === 0) {
    tableBody.innerHTML = `<tr><td colspan="4" class="table-empty">${t('noGames')}</td></tr>`;
    return;
  }

  tableBody.innerHTML = filtered.map((g, idx) => {
    const hrs = (g.playtime_forever / 60).toFixed(1);
    const barW = (g.playtime_forever / maxPlaytime) * 100;
    const p = prices[g.appid];
    let priceStr;
    if (!p) priceStr = `<span style="color:var(--text-secondary)">${t('unknown')}</span>`;
    else if (p.free) priceStr = `<span style="color:var(--green)">${t('free')}</span>`;
    else priceStr = `${cur.symbol}${p.initial.toFixed(2)}`;

    const capsuleUrl = `https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/capsule_sm_120.jpg`;

    return `<tr>
      <td class="col-num">${idx + 1}</td>
      <td><div class="game-name"><img class="game-capsule" src="${capsuleUrl}" alt="" loading="lazy" onerror="this.style.display='none'"><a href="https://store.steampowered.com/app/${g.appid}" target="_blank">${escHtml(g.name)}</a></div></td>
      <td><div class="playtime-bar-cell"><span>${hrs}h</span><div class="mini-bar"><div class="mini-bar-fill" style="width:${barW}%"></div></div></div></td>
      <td>${priceStr}</td>
    </tr>`;
  }).join('');

  // Header sort click
  tableHead.querySelectorAll('th[data-sort]').forEach((th) => {
    th.onclick = () => {
      const col = th.dataset.sort;
      if (tableState.sort === col) tableState.dir = tableState.dir === 'asc' ? 'desc' : 'asc';
      else { tableState.sort = col; tableState.dir = col === 'name' ? 'asc' : 'desc'; }
      renderGameTable(games, prices, cur);
    };
  });

  $('#tableFooter').textContent = `${filtered.length} / ${games.length}`;
}

function setupTableControls(games, prices, cur) {
  // Filter buttons
  $$('.filter-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === tableState.filter);
    btn.onclick = () => {
      tableState.filter = btn.dataset.filter;
      renderGameTable(games, prices, cur);
    };
  });

  // Search
  const searchEl = $('#tableSearch');
  searchEl.placeholder = t('search');
  searchEl.value = tableState.search;
  searchEl.oninput = () => {
    tableState.search = searchEl.value;
    renderGameTable(games, prices, cur);
  };
}

function arrow(dir) { return `<span class="sort-arrow">${dir === 'asc' ? '▲' : '▼'}</span>`; }

/* ── UI helpers ────────────────────────────────── */
function showStatus(type, msg) {
  const el = $('#statusBar');
  el.className = `status-bar visible ${type}`;
  el.innerHTML = type === 'loading' ? `<div class="spinner"></div><span>${msg}</span>` : `<span>${msg}</span>`;
}

function hideStatus() {
  $('#statusBar').className = 'status-bar';
}

function showProgress(show, pct) {
  const bar = $('#progressBar');
  bar.classList.toggle('visible', show);
  $('#progressFill').style.width = pct + '%';
}

function setLoading(on) {
  $('#calcBtn').disabled = on;
  $('#demoBtn').disabled = on;
}

function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}
