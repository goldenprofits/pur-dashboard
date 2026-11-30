const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHmac, randomUUID } = require('node:crypto');
const { arDate } = require('../lib/ledger');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pur-team-'));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = 'team-test-only';
process.env.ML_USER_ID = 'test-seller';
const ml = require('../lib/mercadolibre');
ml.get = async () => ({ id: 'test-seller', nickname: 'Test' });
ml.orders = async () => [];
ml.ads = async () => ({ available: true, cost: 0, campaigns: [] });
ml.visits = async () => ({ available: true, visits: 0 });
ml.shipping = async () => ({});
const { invite } = require('../lib/team-access');
const app = require('../ml-server');
let server, base;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(dir, { recursive: true, force: true });
});

function key(purpose) {
  return 'Bearer ' + createHmac('sha256', process.env.SESSION_SECRET).update(`pur-service-v1:${purpose}`).digest('hex');
}

function send(url, { method = 'GET', body, cookie, auth } = {}) {
  return fetch(base + url, {
    method,
    redirect: 'manual',
    headers: {
      ...(cookie && { Cookie: cookie }),
      ...(auth && { Authorization: auth }),
      ...(body && { 'Content-Type': 'application/json' })
    },
    ...(body && { body: JSON.stringify(body) })
  });
}

test('PÜR opens directly and enabled devices can record sales without a password', async () => {
  const home = await send('/');
  assert.equal(home.status, 200);
  assert.doesNotMatch(await home.text(), /id="salesLogin"|type="password"/);
  const finance = await send('/finanzas');
  assert.equal(finance.status, 200);
  assert.equal(finance.headers.get('location'), null);
  assert.equal((await send('/acceso')).status, 200);
  assert.equal((await send('/api/manual-sales/summary')).status, 200);
  assert.equal((await send('/login', { method: 'POST', body: {} })).status, 410);
  assert.equal((await send('/api/overview', { auth: key('jarvis-read') })).status, 200);
  assert.equal((await send('/api/internal/backup', { auth: key('jarvis-read') })).status, 403);
  assert.equal((await send('/api/internal/backup', { auth: key('dashboard-backup') })).status, 200);

  const ownerInvite = invite(process.env.SESSION_SECRET, 'Propietario', 'owner');
  const activate = code => send('/api/team/activate', { method: 'POST', body: { invite: code, next: '//other.example' } });
  const ownerLogin = await activate(ownerInvite);
  assert.equal(ownerLogin.status, 200);
  assert.equal((await ownerLogin.json()).next, '/');
  const owner = ownerLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await activate(ownerInvite)).status, 409);
  assert.equal((await send('/equipo', { cookie: owner })).status, 200);
  const result = await send('/api/team/invites', { method: 'POST', body: { label: 'Miembro' }, cookie: owner });
  const { path: invitePath } = await result.json();
  const memberLogin = await activate(invitePath.split('#')[1]);
  const member = memberLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await send('/finanzas', { cookie: member })).status, 200);
  assert.equal((await send('/api/team/devices', { cookie: member })).status, 403);
  assert.equal((await send('/api/crm/alertas', { cookie: member })).status, 403);
  assert.equal((await send('/api/settings', { method: 'POST', body: {}, cookie: member })).status, 403);
  const sale = { id: randomUUID(), channel: 'wholesale', date: arDate(new Date().toISOString()),
    customer: 'Cliente de prueba', items: [{ product: 'Pasta', units: 2 }], revenue: 1000 };
  assert.equal((await send('/api/manual-sales/entries', { method: 'POST', body: sale, cookie: member })).status, 201);
  const { devices } = await (await send('/api/team/devices', { cookie: owner })).json();
  const id = devices.find(device => device.label === 'Miembro').id;
  assert.equal((await send('/api/team/devices/' + id, { method: 'DELETE', cookie: owner })).status, 200);
  assert.equal((await send('/api/manual-sales/entries', { cookie: member })).status, 403);
});
