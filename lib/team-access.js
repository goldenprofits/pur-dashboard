const { createHmac, randomUUID } = require('node:crypto');
const { equal } = require('./access-credentials');
const store = require('./store');

const FILE = 'team-access.json';
const DAY = 86400000;
const COOKIE = 'pur_team';
const LEGAL_COOKIE = 'pur_team_legal';
const PATHS = new Set(['/', '/finanzas', '/mercadolibre', '/crm', '/equipo', '/mundo', '/mundo#legales']);

function encode(secret, purpose, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(`pur-team-v1:${purpose}:${body}`).digest('base64url');
  return `${body}.${signature}`;
}

function decode(secret, purpose, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{1,768}\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [body] = token.split('.');
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!equal(token, encode(secret, purpose, payload))) return null;
    return payload.exp > Date.now() ? payload : null;
  } catch { return null; }
}

function invite(secret, label, role = 'member') {
  return encode(secret, 'invite', { id: randomUUID(), label, role, exp: Date.now() + DAY });
}

function read() {
  return store.read(FILE, { devices: {}, redeemed: {} });
}

function getDevice(req, secret, cookie = COOKIE) {
  const raw = (req.headers.cookie || '').split(/;\s*/).find(part => part.startsWith(cookie + '='))?.slice(cookie.length + 1);
  const payload = decode(secret, 'device', raw);
  if (!payload) return null;
  return read().devices[payload.id] || null;
}

function redeem(req, res, secret) {
  const grant = decode(secret, 'invite', req.body?.invite);
  if (!grant) return res.status(400).json({ error: 'El enlace ya venció o no es válido.' });
  const state = read();
  if (state.redeemed[grant.id]) return res.status(409).json({ error: 'El enlace ya se usó. Pedí otro para este navegador.' });
  const now = Date.now();
  const id = randomUUID();
  const device = { id, label: grant.label, role: grant.role, created_at: new Date(now).toISOString() };
  for (const [token, exp] of Object.entries(state.redeemed)) {
    if (exp <= now) delete state.redeemed[token];
  }
  state.redeemed[grant.id] = grant.exp;
  state.devices[id] = device;
  store.write(FILE, state);
  const cookie = grant.role === 'legal' ? LEGAL_COOKIE : COOKIE;
  res.cookie(cookie, encode(secret, 'device', { id, exp: now + 365 * DAY }), { httpOnly: true, secure: req.secure, sameSite: 'lax', maxAge: 365 * DAY });
  res.json({ next: PATHS.has(req.body?.next) ? req.body.next : '/' });
}

function mountTeamRoutes(app, { secret, accessPage, teamPage }) {
  app.get('/acceso', accessPage);
  app.post('/api/team/activate', (req, res) => redeem(req, res, secret));
  app.get('/equipo', (req, res) => {
    if (getDevice(req, secret)?.role === 'owner') return teamPage(req, res);
    return res.redirect('/');
  });
  app.get('/api/team/devices', (req, res) => {
    const current = getDevice(req, secret);
    if (current?.role !== 'owner') return res.sendStatus(403);
    res.json({ current: current.id, devices: Object.values(read().devices) });
  });
  app.post('/api/team/invites', (req, res) => {
    if (getDevice(req, secret)?.role !== 'owner') return res.sendStatus(403);
    const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
    if (!label || label.length > 80) return res.status(400).json({ error: 'Ingresá un nombre de hasta 80 caracteres.' });
    const role = ['finance', 'legal'].includes(req.body?.role) ? req.body.role : 'member';
    const next = { finance: '/mundo', legal: '/mundo#legales' }[role];
    const query = next ? '?next=' + encodeURIComponent(next) : '';
    res.json({ path: '/acceso' + query + '#' + invite(secret, label, role) });
  });
  app.delete('/api/team/devices/:id', (req, res) => {
    const current = getDevice(req, secret);
    if (current?.role !== 'owner' || req.params.id === current.id) return res.sendStatus(403);
    const state = read();
    if (!Object.hasOwn(state.devices, req.params.id)) return res.sendStatus(404);
    delete state.devices[req.params.id];
    store.write(FILE, state);
    res.json({ ok: true });
  });
}

module.exports = { getDevice, invite, mountTeamRoutes, LEGAL_COOKIE };
