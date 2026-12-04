const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { test } = require('node:test');

function relayAction(server, base, relayKey, run) {
  const relay = '/api/internal/legal-drive';
  const headers = { Authorization: 'Bearer ' + relayKey };
  return async (suffix, options, action) => {
    const relayRequest = once(server, 'request');
    const polled = fetch(base + relay + '/next', { headers });
    const [received] = await relayRequest;
    assert.equal(received.url, relay + '/next');
    const result = polled.then(async response => {
      const job = await response.json();
      assert.equal(job.action, action);
      const report = await run(job);
      const sent = await fetch(base + relay + '/result/' + job.id, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(report)
      });
      assert.equal(sent.status, 204);
    });
    const [response] = await Promise.all([fetch(base + '/api/legal' + suffix, options), result]);
    return response;
  };
}

test('Legales isolates access and reads and writes the same Drive folder', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pur-legal-test-'));
  process.env.DATA_DIR = path.join(root, 'data');
  process.env.SESSION_SECRET = 'legal-test-secret';
  process.env.PUR_LEGAL_RELAY_KEY = 'legal-test-relay';
  process.env.PUR_LEGAL_DRIVE_ID = 'example-folder';
  const { invite } = require('../lib/team-access');
  const { runJob } = require('../scripts/legal-drive-relay');
  const app = require('../ml-server');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(root, { force: true, recursive: true });
  });

  const base = 'http://127.0.0.1:' + server.address().port;
  const publicPath = '/api/legal';
  const internal = '/api/internal/legal-drive';
  const driveFolder = path.join(root, 'Legales');
  const contracts = path.join(driveFolder, 'Contratos');
  await fs.mkdir(contracts, { recursive: true });
  await fs.writeFile(path.join(root, 'ajeno.txt'), 'Fuera de Legales');
  await fs.symlink(path.join(root, 'ajeno.txt'), path.join(contracts, 'enlace.txt'));
  await fs.writeFile(path.join(contracts, 'Desde Drive.txt'), 'Cargado en Drive');

  async function headers(role) {
    const grant = invite(process.env.SESSION_SECRET, role, role);
    const response = await fetch(base + '/api/team/activate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invite: grant })
    });
    assert.equal(response.status, 200);
    return { Cookie: response.headers.get('set-cookie').split(';')[0] };
  }

  const owner = await headers('owner');
  const legal = await headers('legal');
  const finance = await headers('finance');
  assert.match(legal.Cookie, /^pur_team_legal=/);
  const combined = { Cookie: finance.Cookie + '; ' + legal.Cookie };
  for (const allowed of [owner, combined]) {
    const status = await fetch(base + publicPath + '/status', { headers: allowed });
    assert.equal((await status.json()).canEdit, true);
  }
  assert.deepEqual(await (await fetch(base + publicPath + '/status')).json(), {
    driveUrl: 'https://drive.google.com/drive/folders/example-folder', canEdit: false
  });
  for (const denied of [undefined, finance]) {
    assert.equal((await fetch(base + publicPath + '/files', { headers: denied })).status, 403);
    assert.equal((await fetch(base + publicPath + '/files?name=a.pdf', {
      method: 'POST', headers: denied, body: 'privado'
    })).status, 403);
    assert.equal((await fetch(base + publicPath + '/folders?name=Privada', { method: 'POST', headers: denied })).status, 403);
  }
  const invitation = await fetch(base + '/api/team/invites', {
    method: 'POST', headers: { ...owner, 'Content-Type': 'application/json' },
    body: JSON.stringify({ label: 'Socio', role: 'legal' })
  });
  assert.match((await invitation.json()).path, /^\/acceso\?next=%2Fmundo%23legales#/);
  assert.equal((await fetch(base + internal + '/next')).status, 403);
  assert.equal((await fetch(base + publicPath + '/files', { headers: legal })).status, 503);

  const perform = relayAction(server, base, process.env.PUR_LEGAL_RELAY_KEY, job => runJob(driveFolder, job));

  const listing = await perform('/files?folder=Contratos', { headers: legal }, 'list');
  assert.deepEqual((await listing.json()).entries.map(entry => entry.name), ['Desde Drive.txt']);
  const upload = {
    method: 'POST', headers: { ...legal, 'Content-Type': 'application/octet-stream' },
    body: 'Cargado en Mundo PÜR'
  };
  const url = '/files?folder=Contratos&name=Desde+Mundo.txt';
  assert.equal((await perform(url, upload, 'upload')).status, 201);
  assert.equal(await fs.readFile(path.join(contracts, 'Desde Mundo.txt'), 'utf8'), upload.body);
  assert.equal((await perform(url, upload, 'upload')).status, 409);
  const downloaded = await perform('/file?path=Contratos%2FDesde+Mundo.txt', { headers: owner }, 'download');
  assert.match(downloaded.headers.get('content-disposition'), /^attachment/);
  assert.equal(await downloaded.text(), upload.body);
  const createFolder = { method: 'POST', headers: legal };
  const folderRoute = '/folders?folder=Contratos&name=Actas';
  assert.equal((await perform(folderRoute, createFolder, 'mkdir')).status, 201);
  assert.equal((await fs.stat(path.join(contracts, 'Actas'))).isDirectory(), true);
  assert.equal((await perform(folderRoute, createFolder, 'mkdir')).status, 409);
  assert.equal((await fetch(base + publicPath + '/folders?name=..%2FPrivada', createFolder)).status, 400);
  await fs.writeFile(path.join(contracts, 'Contrato.pdf'), '%PDF-1.7\n%%EOF');
  await fs.writeFile(path.join(contracts, 'Falso.pdf'), '<html>');
  const preview = await perform('/file?path=Contratos%2FContrato.pdf&preview=1', { headers: legal }, 'download');
  assert.equal(preview.headers.get('content-type'), 'application/pdf');
  assert.equal(preview.headers.get('content-disposition'), null);
  assert.match(await preview.text(), /^%PDF-/);
  const unsafe = await perform('/file?path=Contratos%2FFalso.pdf&preview=1', { headers: legal }, 'download');
  assert.match(unsafe.headers.get('content-disposition'), /^attachment/);
  assert.equal((await perform('/file?path=Contratos%2Fenlace.txt', { headers: legal }, 'download')).status, 404);
  assert.equal((await fetch(base + publicPath + '/file?path=..%2Fajeno.txt', { headers: legal })).status, 400);
});

test('Legales can open without cookies, send files to trash, and keep the private backup separate', async t => {
  const express = require('express');
  const { mountLegalDrive } = require('../lib/legal-drive');
  const { runJob } = require('../scripts/legal-drive-relay');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pur-legal-open-'));
  const drive = path.join(root, 'Legales');
  const trash = path.join(root, 'Papelera');
  const archive = path.join(drive, 'Archivo legal privado');
  await fs.mkdir(archive, { recursive: true });
  await fs.mkdir(trash);
  await fs.writeFile(path.join(archive, 'Privado.txt'), 'Respaldo');
  const app = express();
  const relayKey = 'relay-open-test';
  mountLegalDrive(app, { openAccess: true, relayKey, folderId: 'example-folder' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const perform = relayAction(server, base, relayKey, job => runJob(drive, job, {
    trashItem: filename => fs.rename(filename, path.join(trash, path.basename(filename)))
  }));
  const query = (route, args) => route + '?' + new URLSearchParams(args);
  assert.equal((await (await fetch(base + '/api/legal/status')).json()).canEdit, true);
  const result = await perform('/files', {}, 'list');
  assert.deepEqual((await result.json()).entries, []);
  const deleted = { method: 'DELETE' };
  assert.equal((await perform(query('/file', { path: 'Archivo legal privado/Privado.txt' }), {}, 'download')).status, 404);
  assert.equal((await perform(query('/files', { path: 'Archivo legal privado', kind: 'folder' }), deleted, 'trash')).status, 404);
  assert.equal((await fetch(base + '/api/legal/files?kind=folder', deleted)).status, 400);
  assert.equal((await fetch(base + '/api/legal/files?path=..%2FPapelera&kind=folder', deleted)).status, 400);
  assert.equal((await perform('/folders?name=Contratos', { method: 'POST' }, 'mkdir')).status, 201);
  const upload = { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: 'Contenido de prueba' };
  assert.equal((await perform('/files?folder=Contratos&name=Nota.txt', upload, 'upload')).status, 201);
  const file = { path: 'Contratos/Nota.txt', kind: 'file' };
  assert.equal((await perform(query('/files', { ...file, id: 'different-item' }), deleted, 'trash')).status, 409);
  assert.equal((await perform(query('/files', file), deleted, 'trash')).status, 204);
  await assert.rejects(fs.access(path.join(drive, file.path)), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(trash, 'Nota.txt'), 'utf8'), upload.body);
  await fs.rename(archive, path.join(drive, 'Contratos', 'Archivo legal privado'));
  const folder = query('/files', { path: 'Contratos', kind: 'folder' });
  assert.equal((await perform(folder, deleted, 'trash')).status, 409);
  await fs.rename(path.join(drive, 'Contratos', 'Archivo legal privado'), archive);
  assert.equal((await perform(folder, deleted, 'trash')).status, 204);
  assert.equal((await fs.stat(path.join(trash, 'Contratos'))).isDirectory(), true);
});
