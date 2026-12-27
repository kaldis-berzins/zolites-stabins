// Zolītes stabiņa serveris: izsniedz lapu, glabā spēles JSON failos un sūta izmaiņas visām ierīcēm (SSE).
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA = process.env.DATA_DIR || '/data';
const PASSWORD = process.env.PASSWORD || '';
const MAX_BODY = 256 * 1024;
const MAX_GAMES = 5000;
const ID = /^[a-z0-9]{1,64}$/;

const PUBLIC = path.join(__dirname, 'public');
const pages = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/db.js': ['db.js', 'text/javascript; charset=utf-8'],
};
for (const p of Object.values(pages)) p.push(fs.readFileSync(path.join(PUBLIC, p[0])));

// --- glabātuve: viena spēle = viens fails ---
fs.mkdirSync(DATA, { recursive: true });
fs.accessSync(DATA, fs.constants.W_OK);
const games = new Map();
for (const f of fs.readdirSync(DATA)) {
  const id = f.replace(/\.json$/, '');
  if (!f.endsWith('.json') || !ID.test(id)) continue;
  try {
    games.set(id, JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')));
  } catch (e) {
    console.error(`Nevar nolasīt ${f}: ${e.message}`);
  }
}
function save(id, game) {
  const file = path.join(DATA, `${id}.json`);
  const fd = fs.openSync(`${file}.tmp`, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(game));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(`${file}.tmp`, file);
  games.set(id, game);
}

// --- īsa rakstīšanas atslēga, lai divas ierīces nepārraksta viena otru ---
const leases = new Map();
const busy = (id, holder) => {
  const l = leases.get(id);
  return Boolean(l && l.holder !== holder && l.until > Date.now());
};

// --- tiešraide ---
const clients = new Set();
const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
setInterval(() => clients.forEach((c) => c.write(': ping\n\n')), 25000).unref();

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
function allowed(req) {
  if (!PASSWORD) return true;
  const raw = Buffer.from((req.headers.authorization || '').replace(/^Basic /i, ''), 'base64').toString();
  const hash = (s) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(hash(raw.slice(raw.indexOf(':') + 1)), hash(PASSWORD));
}
async function body(req) {
  // JSON tipa prasība neļauj svešām lapām sūtīt datus lietotāja vārdā
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw Object.assign(new Error('type'), { status: 415 });
  const parts = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('size'), { status: 413 });
    parts.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw Object.assign(new Error('json'), { status: 400 });
  }
}

async function handle(req, res) {
  const url = req.url.split('?')[0];
  res.setHeader('x-content-type-options', 'nosniff');
  if (url === '/health') return send(res, 200, { ok: true });
  if (!allowed(req)) {
    res.writeHead(401, { 'www-authenticate': 'Basic realm="Zolite", charset="UTF-8"' });
    return res.end();
  }
  if (req.method === 'GET' && pages[url]) {
    res.writeHead(200, { 'content-type': pages[url][1], 'cache-control': 'no-cache' });
    return res.end(pages[url][2]);
  }
  if (req.method === 'GET' && url === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.write(`retry: 2000\n\n${event('all', Object.fromEntries(games))}`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  const m = url.match(/^\/api\/games\/([^/]+)(\/lease)?$/);
  if (!m || !ID.test(m[1])) return send(res, 404, { error: 'not_found' });
  const id = m[1];
  if (req.method === 'GET' && !m[2]) return send(res, 200, { data: games.get(id) ?? null });
  if (req.method === 'POST' && m[2]) {
    const { holder, ttlMs } = (await body(req)) || {};
    if (typeof holder !== 'string' || !holder) return send(res, 400, { error: 'holder' });
    if (busy(id, holder)) return send(res, 200, { acquired: false });
    leases.set(id, { holder, until: Date.now() + Math.min(10000, Math.max(1000, Number(ttlMs) || 3000)) });
    return send(res, 200, { acquired: true });
  }
  if (req.method === 'PUT' && !m[2]) {
    const { holder, data } = (await body(req)) || {};
    if (!data || !Array.isArray(data.log) || !Array.isArray(data.names)) return send(res, 400, { error: 'data' });
    if (leases.get(id)?.holder !== holder) return send(res, 409, { error: 'lease' });
    if (!games.has(id) && games.size >= MAX_GAMES) return send(res, 507, { error: 'full' });
    save(id, data);
    leases.delete(id);
    const e = event('game', { id, data });
    clients.forEach((c) => c.write(e));
    return send(res, 200, { ok: true });
  }
  return send(res, 405, { error: 'method' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!e.status) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.message });
    else res.end();
  });
});
server.listen(PORT, () => console.log(`Zolītes stabiņš: ports ${PORT}, dati ${DATA}, spēles ${games.size}, parole ${PASSWORD ? 'ir' : 'nav'}`));

for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => {
  clients.forEach((c) => c.end());
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});
