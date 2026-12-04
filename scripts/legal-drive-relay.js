const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { FILE_LIMIT, segments } = require('../lib/legal-drive-protocol');

const virtualExtensions = ['gdoc', 'gsheet', 'gslides', 'gform', 'gdraw', 'gmap', 'gsite', 'gshortcut'];
const issue = (status, message) => Object.assign(new Error(message), { status });
const xattr = promisify(execFile);

async function driveId(filename) {
  if (process.platform !== 'darwin') return null;
  try {
    const { stdout } = await xattr('/usr/bin/xattr', ['-p', 'com.google.drivefs.item-id#S', filename], {
      timeout: 1500, maxBuffer: 1024
    });
    const id = stdout.trim();
    return /^[\w-]{10,150}$/.test(id) ? id : null;
  } catch { return null; }
}

async function existing(root, parts, folder) {
  const rootInfo = await fs.lstat(root);
  if (!rootInfo.isDirectory()) throw issue(503, 'La carpeta de Drive no está disponible en la Mac.');
  let item = root;
  for (const [index, part] of parts.entries()) {
    item = path.join(item, part);
    const details = await fs.lstat(item);
    const expectDirectory = folder || index < parts.length - 1;
    if (!(expectDirectory ? details.isDirectory() : details.isFile())) {
      throw issue(404, 'El archivo o la carpeta ya no está disponible.');
    }
  }
  return item;
}

async function listFolder(root, parts) {
  const dir = await existing(root, parts, true);
  const children = await fs.readdir(dir, { withFileTypes: true });
  const entries = [];
  for (let start = 0; start < children.length; start += 8) {
    const batch = await Promise.all(children.slice(start, start + 8).map(async child => {
      if (!segments(child.name)?.length || (!child.isDirectory() && !child.isFile())) return null;
      const filename = path.join(dir, child.name);
      const info = await fs.lstat(filename).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!info || !(info.isDirectory() || info.isFile())) return null;
      return {
        name: child.name,
        folder: info.isDirectory(),
        size: info.isFile() ? info.size : null,
        modified: info.mtime.toISOString(),
        native: info.isFile() && virtualExtensions.includes(path.extname(child.name).slice(1).toLowerCase()),
        driveId: await driveId(filename)
      };
    }));
    entries.push(...batch.filter(Boolean));
  }
  return { entries, driveId: await driveId(dir) };
}

async function upload(root, parts, data) {
  const name = parts.at(-1);
  const dir = await existing(root, parts.slice(0, -1), true);
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > FILE_LIMIT) throw issue(413, 'El archivo supera los 20 MB.');
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'pur-legales-'));
  try {
    const staged = path.join(temporary, 'archivo');
    await fs.writeFile(staged, bytes, { mode: 0o600 });
    await fs.copyFile(staged, path.join(dir, name), constants.COPYFILE_EXCL);
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
  return {};
}

async function download(root, parts) {
  const filename = await existing(root, parts, false);
  if (virtualExtensions.includes(path.extname(filename).slice(1).toLowerCase())) {
    throw issue(422, 'Abrí los documentos de Google en Drive.');
  }
  const handle = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > FILE_LIMIT) throw issue(413, 'Abrí este archivo en Drive. Supera los 20 MB.');
    const buffer = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) throw issue(409, 'El archivo cambió. Actualizá la carpeta y volvé a abrirlo.');
      offset += bytesRead;
    }
    return { data: buffer.toString('base64') };
  } finally { await handle.close(); }
}

async function runJob(root, job) {
  try {
    if (!Array.isArray(job.parts) || !segments(job.parts.join('/')) ||
        job.parts.some(part => typeof part !== 'string' || !part || part.includes('/'))) {
      throw issue(400, 'Ruta de archivo inválida.');
    }
    if (job.action === 'list') return await listFolder(root, job.parts);
    if (!job.parts.length) throw issue(400, 'Ruta de archivo inválida.');
    if (job.action === 'mkdir') {
      const dir = await existing(root, job.parts.slice(0, -1), true);
      await fs.mkdir(path.join(dir, job.parts.at(-1)));
      return {};
    }
    if (job.action === 'upload') return await upload(root, job.parts, job.data);
    if (job.action === 'download') return await download(root, job.parts);
    throw issue(400, 'Acción de Drive desconocida.');
  } catch (error) {
    if (error.status) return { status: error.status, error: error.message };
    if (error.code === 'ENOENT') return { status: 404, error: 'El archivo o la carpeta ya no está disponible.' };
    if (error.code === 'EEXIST') return { status: 409, error: 'Ya hay un archivo con ese nombre en esta carpeta.' };
    return { status: 503, error: 'No se pudo acceder a la carpeta de Drive desde la Mac.' };
  }
}

async function run(config) {
  const endpoint = new URL('/api/internal/legal-drive/', config.dashboard);
  const request = (suffix, options = {}) => fetch(new URL(suffix, endpoint), {
    ...options, redirect: 'error', signal: AbortSignal.timeout(35000),
    headers: { Authorization: 'Bearer ' + config.key, ...options.headers }
  });
  for (;;) {
    try {
      const response = await request('next');
      if (response.status === 204) continue;
      if (!response.ok) throw new Error('Consulta al dashboard: ' + response.status);
      const job = await response.json();
      if (!/^[0-9a-f-]{36}$/.test(job.id)) continue;
      const result = await runJob(config.folder, job);
      const delivered = await request('result/' + job.id, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result)
      });
      if (!delivered.ok && delivered.status !== 404) throw new Error('Respuesta al dashboard: ' + delivered.status);
    } catch (error) {
      console.error(new Date().toISOString(), error.message);
      await delay(5000);
    }
  }
}

if (require.main === module) {
  fs.readFile(process.argv[2], 'utf8').then(JSON.parse).then(run).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { runJob };
