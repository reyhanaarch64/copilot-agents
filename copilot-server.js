'use strict';

const express = require('express');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createCopilotApi } = require('./copilot');
const { loadCopilotConfig } = require('./server/copilot-config');
const { HttpError, describeErr, wrap } = require('./server/lib/errors');
const { createFilesystem } = require('./server/lib/filesystem');
const { createAuth } = require('./server/middleware/auth');
const { prepareCopilotHome } = require('./server/copilot/home');

const ROOT = __dirname;
const config = loadCopilotConfig();
const scope = config.scope === 'full' ? '/' : fs.realpathSync('/root');
const block = fs.realpathSync(ROOT);
const dataDir = path.join(os.homedir(), '.copilot-agents');
const { tokenPath } = prepareCopilotHome({
  homeDir: dataDir,
  legacyDataDir: path.join(os.homedir(), '.vpsacc-copilot-standalone'),
  legacyTokenPath: path.join(ROOT, 'token.txt')
});

if (!fs.existsSync(tokenPath)) {
  console.error('token.txt belum ada di ~/.copilot-agents; buat token minimal 8 karakter sebelum menjalankan Copilot mandiri');
  process.exit(1);
}
const token = fs.readFileSync(tokenPath, 'utf8').trim();
if (token.length < 8) {
  console.error('token.txt kosong atau kurang dari 8 karakter');
  process.exit(1);
}

const filesystem = createFilesystem({
  scope, block, fs, path, crypto, HttpError, describeErr
});
const dataDirReal = fs.realpathSync(dataDir);
const guard = async (input, options) => {
  const real = await filesystem.guard(input, options);
  if (real === dataDirReal || real.startsWith(dataDirReal + path.sep)) {
    throw new HttpError(403, 'penyimpanan internal Copilot dilindungi');
  }
  return real;
};
const auth = createAuth(token, { crypto, maxFail: 5, banMs: 15 * 60 * 1000 });
const tickets = new Map();
const TICKET_MS = 5 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [id, ticket] of tickets) if (ticket.exp < now) tickets.delete(id);
}, 10 * 60 * 1000).unref();

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  });
  next();
});

const publicDir = path.join(ROOT, 'public');
app.get(['/', '/index.html'], wrap(async (req, res) => {
  const html = await fsp.readFile(path.join(publicDir, 'index.html'), 'utf8');
  res.type('html').set('Cache-Control', 'no-cache').send(html);
}));
app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json').set('Cache-Control', 'no-cache').send(JSON.stringify({
    id: '/', name: 'Copilot', short_name: 'Copilot', description: 'Copilot pribadi',
    start_url: '/', scope: '/', display: 'standalone', orientation: 'any', lang: 'id',
    background_color: '#090b14', theme_color: '#101426', categories: ['productivity'],
    icons: [
      { src: '/icons/copilot-robot.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }
    ]
  }));
});

app.use('/api', auth);
app.use('/api', express.json({ limit: '25mb' }));
app.use(express.static(publicDir, { index: false, dotfiles: 'ignore', maxAge: 0 }));

app.get('/api/ping', wrap(async (req, res) => {
  res.json({
    ok: true, hostname: 'Copilot', scope, home: scope, full: scope === '/',
    uptime: os.uptime(), node: process.version, platform: os.platform() + ' ' + os.release()
  });
}));

app.get('/api/list', wrap(async (req, res) => {
  const dir = await guard(req.query.path || scope);
  if (!(await fsp.stat(dir)).isDirectory()) throw new HttpError(400, 'bukan folder');
  const items = [];
  for (const name of await fsp.readdir(dir)) {
    const itemPath = path.join(dir, name);
    if (filesystem.inBlock(itemPath) ||
        itemPath === dataDirReal || itemPath.startsWith(dataDirReal + path.sep)) continue;
    const item = await filesystem.describe(dir, name);
    if (item) items.push(item);
  }
  res.json({
    path: dir,
    parent: dir === scope || dir === '/' ? null : path.dirname(dir),
    scope,
    items
  });
}));

app.get('/api/read', wrap(async (req, res) => {
  const real = await guard(req.query.path);
  const stat = await fsp.stat(real);
  if (!stat.isFile()) throw new HttpError(400, 'bukan file');
  if (stat.size > 5 * 1024 * 1024) throw new HttpError(413, 'file terlalu besar (maks 5 MB)');
  const content = await fsp.readFile(real);
  if (content.subarray(0, 8000).includes(0)) throw new HttpError(415, 'bukan file teks');
  res.json({
    path: real, name: path.basename(real), size: stat.size,
    mtime: stat.mtimeMs, mode: (stat.mode & 0o7777).toString(8), content: content.toString('utf8')
  });
}));

app.put('/api/write', wrap(async (req, res) => {
  const body = req.body || {};
  if (typeof body.content !== 'string') throw new HttpError(400, 'content harus string');
  if (Buffer.byteLength(body.content) > 5 * 1024 * 1024) throw new HttpError(413, 'file terlalu besar (maks 5 MB)');
  const real = await guard(body.path);
  const current = await filesystem.lstatOrNull(real);
  if (current && !current.isFile()) throw new HttpError(400, 'target bukan file');
  const mode = current ? current.mode & 0o7777 : 0o644;
  const temporary = path.join(path.dirname(real), '.vpsacc-' + crypto.randomBytes(6).toString('hex') + '.tmp');
  try {
    await fsp.writeFile(temporary, body.content, { mode });
    await fsp.chmod(temporary, mode);
    await fsp.rename(temporary, real);
  } catch (error) {
    await fsp.rm(temporary, { force: true });
    throw error;
  }
  res.json({ ok: true, path: real, size: Buffer.byteLength(body.content) });
}));

app.get('/dl/:id', (req, res) => {
  const ticket = tickets.get(req.params.id);
  if (!ticket || ticket.exp < Date.now()) {
    tickets.delete(req.params.id);
    return res.status(404).send('tiket kedaluwarsa');
  }
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  const callback = error => { if (error && !res.headersSent) res.status(404).end(); };
  if (ticket.inline) res.sendFile(ticket.real, { dotfiles: 'allow' }, callback);
  else res.download(ticket.real, path.basename(ticket.real), { dotfiles: 'allow' }, callback);
});

const copilotApi = createCopilotApi(app, {
  wrap, HttpError, guard, scope, block,
  validName: filesystem.validName, dropPublicUnder: () => {},
  tickets, TICKET_MS, dataDir
});

app.use('/api', (req, res) => res.status(404).json({ error: 'endpoint tidak ada' }));
app.use((error, req, res, next) => {
  const detail = describeErr(error);
  if (detail.status >= 500) console.error('[copilot error]', req.method, req.url, error);
  if (res.headersSent) return next(error);
  res.status(detail.status).json({ error: detail.msg });
});

const server = app.listen(config.port, config.host, () => {
  console.log('Copilot mandiri jalan di http://' + config.host + ':' + config.port +
    ' | scope: ' + scope + ' | data: ' + dataDir);
});
server.requestTimeout = 0;
server.headersTimeout = 60000;
server.on('error', error => {
  console.error('[copilot server]', error);
  process.exitCode = 1;
});

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log('menutup Copilot mandiri (' + signal + ')');
  server.close();
  try { await copilotApi.stop(); }
  catch (error) { console.error('[copilot] gagal berhenti dengan bersih', error); }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
