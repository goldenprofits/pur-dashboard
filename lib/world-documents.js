const { createHash } = require('node:crypto');
const store = require('./store');
const { TYPES: receiptTypes } = require('./finance-receipts');
const { isSaleId } = require('./manual-sales');
const { readRegister } = require('./finance-register');
const { accessRecord, changeRecord } = require('./world-office');

const heic = bytes => bytes.subarray(4, 8).toString() === 'ftyp' &&
  /heic|heix|hevc|hevx|mif1|msf1/.test(bytes.subarray(8, 48).toString('latin1'));
const excel = bytes => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4 &&
  bytes.includes('[Content_Types].xml') && bytes.includes('xl/workbook.xml');
const TYPES = { ...receiptTypes, 'image/heic': { extension: 'heic', matches: heic },
  'image/heif': { extension: 'heif', matches: heic },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { extension: 'xlsx', matches: excel },
  'application/vnd.ms-excel': { extension: 'xls', matches: bytes =>
    bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) } };
const categories = {
  imports: ['invoice', 'packing_list', 'shipping', 'customs', 'payment', 'photo', 'other'],
  quotes: ['quote', 'photo', 'other']
};
const fileKey = (record, id) => 'world-document-' + record + '-' + id + '.json';
const problem = (message, status = 422) => Object.assign(new Error(message), { status });

function findDocument(row, id) {
  const document = row.documents?.find(item => item.id === id);
  if (!document) throw problem('No encontramos ese archivo.', 404);
  return document;
}

function saveDocument(kind, record, id, { type, bytes, category, payment, filename }) {
  if (!isSaleId(id)) throw problem('Identificador de archivo inválido.');
  if (!categories[kind]?.includes(category)) throw problem('Elegí el tipo de documento.');
  if (!Buffer.isBuffer(bytes) || !Object.hasOwn(TYPES, type) || !TYPES[type].matches(bytes)) {
    throw problem('Elegí un PDF, un Excel o una foto JPG, PNG, WebP o HEIC válida.');
  }
  let original;
  try { original = decodeURIComponent(filename || ''); }
  catch { throw problem('Revisá el nombre del archivo.'); }
  const base = original.normalize('NFC').replace(/[\\/\u0000-\u001f\u007f]/g, '_')
    .replace(/\.[a-z0-9]{1,8}$/i, '').trim().slice(0, 110) || 'documento';
  const name = base + '.' + TYPES[type].extension;
  const hash = createHash('sha256').update(bytes).digest('hex');
  return changeRecord(kind, record, row => {
    if (payment && (category !== 'payment' || !row.payments?.some(item => item.id === payment && !item.removed_at))) {
      throw problem('Elegí un pago registrado en este pedido.');
    }
    const documents = row.documents || [];
    const previous = documents.find(document => document.id === id);
    if (previous) {
      if (previous.hash === hash && previous.name === name && previous.category === category && previous.payment === payment) return previous;
      throw problem('Ya existe un archivo con ese identificador.', 409);
    }
    if (documents.length >= 20) throw problem('Este registro admite hasta 20 archivos.');
    const document = { id, name, type, category, payment, hash, size: bytes.length, uploaded_at: new Date().toISOString() };
    store.write(fileKey(record, id), { data: bytes.toString('base64') });
    row.documents = [...documents, document];
    return document;
  });
}

function readDocument(kind, record, id) {
  return accessRecord(kind, record, row => {
    const document = findDocument(row, id);
    const file = store.read(fileKey(record, document.id), null);
    if (!file) throw problem('El archivo ya no está disponible.', 404);
    return { ...document, bytes: Buffer.from(file.data, 'base64') };
  });
}

function removeDocument(kind, record, id) {
  changeRecord(kind, record, row => {
    const document = findDocument(row, id);
    row.documents = row.documents.filter(item => item !== document);
  });
  store.remove(fileKey(record, id));
}

function listDocuments() {
  const world = readRegister().world;
  return Object.fromEntries([...(world?.imports || []), ...(world?.quotes || [])].flatMap(row =>
    (row.documents || []).map(document => {
      const key = fileKey(row.id, document.id);
      return [key, store.read(key, null)];
    })));
}

module.exports = { TYPES, saveDocument, readDocument, removeDocument, listDocuments };
