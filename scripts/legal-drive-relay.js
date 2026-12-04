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
const runCommand = promisify(execFile);

async function driveId(filename) {
  if (process.platform !== 'darwin') return null;
  try {
    const { stdout } = await runCommand('/usr/bin/xattr', ['-p', 'com.google.drivefs.item-id#S', filename], {
      timeout: 1500, maxBuffer: 1024
    });
    const id = stdout.trim();
    return /^[\w-]{10,150}$/.test(id) ? id : null;
  } catch { return null; }
}

const isArchive = (scope, name, id) => Boolean(scope && (
  name.normalize('NFC').toLowerCase() === 'archivo legal privado' || (scope.archiveId && id === scope.archiveId)
));

async function existing(root, parts, folder, scope) {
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
    if (scope && expectDirectory && isArchive(scope, part, await driveId(item))) {
      throw issue(404, 'La carpeta no está disponible en Legales.');
    }
  }
  return item;
}

async function listFolder(root, parts, scope) {
  const dir = await existing(root, parts, true, scope);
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
      const id = await driveId(filename);
      if (info.isDirectory() && isArchive(scope, child.name, id)) return null;
      return {
        name: child.name,
        folder: info.isDirectory(),
        size: info.isFile() ? info.size : null,
        modified: info.mtime.toISOString(),
        native: info.isFile() && virtualExtensions.includes(path.extname(child.name).slice(1).toLowerCase()),
        driveId: id
      };
    }));
    entries.push(...batch.filter(Boolean));
  }
  return { entries, driveId: await driveId(dir) };
}

async function upload(root, parts, data, scope) {
  const name = parts.at(-1);
  const dir = await existing(root, parts.slice(0, -1), true, scope);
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

async function download(root, parts, scope) {
  const filename = await existing(root, parts, false, scope);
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

async function hasArchive(directory, scope) {
  if (!scope) return false;
  const directories = [directory];
  while (directories.length) {
    const parent = directories.pop();
    const children = await fs.readdir(parent, { withFileTypes: true });
    for (const child of children) {
      if (!child.isDirectory()) continue;
      const filename = path.join(parent, child.name);
      if (isArchive(scope, child.name, await driveId(filename))) return true;
      directories.push(filename);
    }
  }
  return false;
}

async function sendToTrash(filename) {
  await runCommand('/usr/bin/trash', ['-s', filename], { timeout: 15000, maxBuffer: 4096 });
}

async function runJob(root, job, { trashItem = sendToTrash } = {}) {
  try {
    if (!Array.isArray(job.parts) || !segments(job.parts.join('/')) ||
        job.parts.some(part => typeof part !== 'string' || !part || part.includes('/'))) {
      throw issue(400, 'Ruta de archivo inválida.');
    }
    const scope = job.publicScope;
    if (job.action === 'list') return await listFolder(root, job.parts, scope);
    if (!job.parts.length) throw issue(400, 'Ruta de archivo inválida.');
    if (job.action === 'mkdir') {
      const dir = await existing(root, job.parts.slice(0, -1), true, scope);
      const name = job.parts.at(-1);
      if (isArchive(scope, name)) throw issue(409, 'Elegí otro nombre para la carpeta.');
      await fs.mkdir(path.join(dir, name));
      return {};
    }
    if (job.action === 'upload') return await upload(root, job.parts, job.data, scope);
    if (job.action === 'download') return await download(root, job.parts, scope);
    if (job.action === 'trash') {
      const filename = await existing(root, job.parts, job.folder === true, scope);
      if (job.expectedId && await driveId(filename) !== job.expectedId) {
        throw issue(409, 'El documento cambió. Actualizá la carpeta antes de enviarlo a la papelera.');
      }
      if (job.folder && await hasArchive(filename, scope)) {
        throw issue(409, 'La carpeta contiene un archivo privado de respaldo.');
      }
      await trashItem(filename);
      return {};
    }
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
