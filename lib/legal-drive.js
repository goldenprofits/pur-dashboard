const express = require('express');
const { randomUUID } = require('node:crypto');
const { equal } = require('./access-credentials');
const { getDevice, LEGAL_COOKIE } = require('./team-access');

const { FILE_LIMIT, segments } = require('./legal-drive-protocol');
const PROTOCOL_LIMIT = Math.ceil(FILE_LIMIT * 4 / 3) + 131072;
const RELAY_PATH = '/api/internal/legal-drive';
const PUBLIC_PATH = '/api/legal';

function mountLegalDrive(app, { secret, relayKey, folderId }) {
  const pending = new Map();
  let relay;
  let lastPoll = 0;
  const driveUrl = /^[\w-]{10,}$/.test(folderId || '') ? 'https://drive.google.com/drive/folders/' + folderId : null;
  const online = () => Date.now() - lastPoll < 35000;
  const offline = 'Drive no está conectado al dashboard en este momento. Podés abrir la carpeta en Google Drive.';
  const json = express.json({ limit: PROTOCOL_LIMIT });
  const raw = express.raw({ type: 'application/octet-stream', limit: FILE_LIMIT });

  function guarded(parser) {
    return (req, res, next) => parser(req, res, error => {
      if (!error) return next();
      res.status(error.status === 413 ? 413 : 400).json({ error: error.status === 413
        ? 'El archivo supera los 20 MB.' : 'No se pudo leer el archivo.' });
    });
  }

  function authenticateRelay(req, res, next) {
    if (!relayKey || !equal(req.get('authorization') || '', 'Bearer ' + relayKey)) return res.sendStatus(403);
    next();
  }

  function authenticateLegal(req, res, next) {
    const mainRole = getDevice(req, secret)?.role;
    const legalRole = getDevice(req, secret, LEGAL_COOKIE)?.role;
    if (!['owner', 'legal'].includes(mainRole) && legalRole !== 'legal') {
      return res.status(403).json({ error: 'Necesitás un navegador autorizado para Legales. El propietario puede crear una invitación desde Equipo.' });
    }
    next();
  }

  function dispatch() {
    if (!relay) return;
    const next = [...pending.values()].find(task => !task.dispatched);
    if (!next) return;
    next.dispatched = true;
    relay.json(next.job);
    relay = null;
  }

  function schedule(res, job, respond) {
    if (!online()) return res.status(503).json({ error: offline });
    if (pending.size >= 6) return res.status(429).json({ error: 'Hay varias operaciones en curso. Probá en unos segundos.' });
    const id = randomUUID();
    const end = () => {
      clearTimeout(timer);
      pending.delete(id);
    };
    const timer = setTimeout(() => {
      res.status(504).json({ error: 'Drive tardó en responder. Actualizá la carpeta antes de reintentar.' });
    }, 50000);
    res.once('close', end);
    pending.set(id, { job: { ...job, id }, respond });
    dispatch();
  }

  app.get(RELAY_PATH + '/next', authenticateRelay, (req, res) => {
    if (relay) return res.sendStatus(409);
    lastPoll = Date.now();
    relay = res;
    const timer = setTimeout(() => res.sendStatus(204), 18000);
    res.once('close', () => {
      clearTimeout(timer);
      if (relay === res) relay = null;
    });
    dispatch();
  });

  app.post(RELAY_PATH + '/result/:id', authenticateRelay, guarded(json), (req, res) => {
    const { id } = req.params;
    const task = pending.get(id);
    if (!task?.dispatched) return res.sendStatus(404);
    lastPoll = Date.now();
    pending.delete(id);
    task.respond(req.body || {});
    res.sendStatus(204);
  });

  app.get(PUBLIC_PATH + '/status', authenticateLegal, (req, res) => res.json({ driveUrl }));
  app.get(PUBLIC_PATH + '/files', authenticateLegal, (req, res) => {
    const parts = segments(req.query.folder);
    if (!parts) return res.status(400).json({ error: 'La carpeta no es válida.' });
    schedule(res, { action: 'list', parts }, result => {
      if (result.error) return fail(res, result);
      res.json({ entries: Array.isArray(result.entries) ? result.entries : [] });
    });
  });

  app.post(PUBLIC_PATH + '/files', authenticateLegal, guarded(raw), (req, res) => {
    const parts = segments(req.query.folder);
    const names = segments(req.query.name);
    if (!parts || names?.length !== 1 || !Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: 'Elegí un archivo con un nombre válido.' });
    }
    schedule(res, { action: 'upload', parts: [...parts, names[0]], data: req.body.toString('base64') }, result => {
      if (result.error) return fail(res, result);
      res.status(201).json({ name: names[0] });
    });
  });

  app.get(PUBLIC_PATH + '/file', authenticateLegal, (req, res) => {
    const parts = segments(req.query.path);
    if (!parts?.length) return res.status(400).json({ error: 'El archivo no es válido.' });
    schedule(res, { action: 'download', parts }, result => {
      if (result.error) return fail(res, result);
      if (typeof result.data !== 'string') return res.sendStatus(502);
      res.attachment(parts.at(-1)).type('application/octet-stream').send(Buffer.from(result.data, 'base64'));
    });
  });
}

function fail(res, result) {
  const status = [400, 404, 409, 413, 422, 503].includes(result.status) ? result.status : 502;
  res.status(status).json({ error: String(result.error) });
}

module.exports = { mountLegalDrive, FILE_LIMIT, segments };
