const express = require('express');
const { randomUUID } = require('node:crypto');
const { equal } = require('./access-credentials');
const { getDevice, LEGAL_COOKIE } = require('./team-access');

const { FILE_LIMIT, segments } = require('./legal-drive-protocol');
const PROTOCOL_LIMIT = Math.ceil(FILE_LIMIT * 4 / 3) + 131072;
const RELAY_PATH = '/api/internal/legal-drive';
const PUBLIC_PATH = '/api/legal';
const driveId = value => typeof value === 'string' && /^[\w-]{10,150}$/.test(value);
const folderUrl = id => driveId(id) ? 'https://drive.google.com/drive/folders/' + id : null;

function previewType(name, bytes) {
  const extension = name.split('.').at(-1).toLowerCase();
  if (extension === 'pdf' && bytes.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (extension === 'png' && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (['jpg', 'jpeg'].includes(extension) && bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (extension === 'webp' && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

function mountLegalDrive(app, { secret, relayKey, folderId, openAccess = false, archiveId }) {
  const pending = new Map();
  let relay;
  let lastPoll = 0;
  const driveUrl = folderUrl(folderId);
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

  function canEditLegal(req) {
    if (openAccess) return true;
    const mainRole = getDevice(req, secret)?.role;
    const legalRole = getDevice(req, secret, LEGAL_COOKIE)?.role;
    return ['owner', 'legal'].includes(mainRole) || legalRole === 'legal';
  }

  function authenticateLegal(req, res, next) {
    if (!canEditLegal(req)) {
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
    pending.set(id, { job: { ...job, id, ...(openAccess && { publicScope: { archiveId } }) }, respond });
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

  app.get(PUBLIC_PATH + '/status', (req, res) => res.json({ driveUrl, canEdit: canEditLegal(req) }));
  app.get(PUBLIC_PATH + '/files', authenticateLegal, (req, res) => {
    const parts = segments(req.query.folder);
    if (!parts) return res.status(400).json({ error: 'La carpeta no es válida.' });
    schedule(res, { action: 'list', parts }, result => {
      if (result.error) return fail(res, result);
      const entries = Array.isArray(result.entries) ? result.entries : [];
      res.json({ driveUrl: folderUrl(result.driveId) || driveUrl, entries: entries.map(entry => ({ ...entry,
        driveUrl: entry.folder ? folderUrl(entry.driveId) : driveId(entry.driveId)
          ? 'https://drive.google.com/open?id=' + entry.driveId : null
      })) });
    });
  });

  app.post(PUBLIC_PATH + '/folders', authenticateLegal, (req, res) => {
    const parts = segments(req.query.folder);
    const name = typeof req.query.name === 'string' ? req.query.name.trim() : null;
    if (!parts || parts.length >= 24 || segments(name)?.length !== 1) {
      return res.status(400).json({ error: 'Ingresá un nombre de carpeta válido.' });
    }
    schedule(res, { action: 'mkdir', parts: [...parts, name] }, result => {
      if (result.error) return fail(res, result);
      res.status(201).json({ name });
    });
  });

  app.post(PUBLIC_PATH + '/files', authenticateLegal, guarded(raw), (req, res) => {
    const parts = segments(req.query.folder);
    const names = segments(req.query.name);
    if (!parts || parts.length >= 24 || names?.length !== 1 || !Buffer.isBuffer(req.body)) {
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
      const bytes = Buffer.from(result.data, 'base64');
      const name = parts.at(-1);
      const type = req.query.preview === '1' && previewType(name, bytes);
      if (type) res.type(type).send(bytes);
      else res.attachment(name).type('application/octet-stream').send(bytes);
    });
  });

  app.delete(PUBLIC_PATH + '/files', authenticateLegal, (req, res) => {
    const parts = segments(req.query.path);
    const { kind, id } = req.query;
    if (!parts?.length || !['file', 'folder'].includes(kind) || (id !== undefined && !driveId(id))) {
      return res.status(400).json({ error: 'Elegí un archivo o una carpeta válida.' });
    }
    schedule(res, { action: 'trash', parts, folder: kind === 'folder', expectedId: id }, result => {
      if (result.error) return fail(res, result);
      res.sendStatus(204);
    });
  });
}

function fail(res, result) {
  const status = [400, 404, 409, 413, 422, 503].includes(result.status) ? result.status : 502;
  res.status(status).json({ error: String(result.error) });
}

module.exports = { mountLegalDrive, FILE_LIMIT, segments };
