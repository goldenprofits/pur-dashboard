const store = require('./store');
const { REGISTER_FILE, readRegister } = require('./finance-register');

const TYPES = {
  'application/pdf': { extension: 'pdf', matches: bytes => bytes.subarray(0,5).toString() === '%PDF-' },
  'image/jpeg': { extension: 'jpg', matches: bytes => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  'image/png': { extension: 'png', matches: bytes => bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
  'image/webp': { extension: 'webp', matches: bytes => bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP' }
};
const slots = ['attachment','signature'];
const fileName = (id, slot) => 'finance-receipt-' + id + '-' + slot + '.json';
const receipts = register => (register.stock?.actions || []).filter(row => row.kind === 'receipt');

function findReceipt(register, id, slot) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) || !slots.includes(slot)) return null;
  return receipts(register).find(row => row.id === id);
}

function saveReceiptFile(id, slot, type, bytes) {
  const register = readRegister();
  const receipt = findReceipt(register,id,slot);
  if (!receipt) return null;
  if (!Buffer.isBuffer(bytes) || !Object.hasOwn(TYPES,type) || !TYPES[type].matches(bytes)) {
    throw new Error('Elegí un PDF o una imagen JPG, PNG o WebP válidos.');
  }
  const name = (slot === 'signature' ? 'comprobante' : 'adjunto') + '-' + id.slice(0,8) + '.' + TYPES[type].extension;
  store.write(fileName(id,slot),{ type, name, data: bytes.toString('base64') });
  receipt.files = { ...receipt.files, [slot]: name };
  store.write(REGISTER_FILE,register);
  return { name };
}

function readReceiptFile(id, slot) {
  const receipt = findReceipt(readRegister(),id,slot);
  return receipt ? store.read(fileName(id,slot),null) : null;
}

function listReceiptFiles() {
  return Object.fromEntries(receipts(readRegister()).flatMap(receipt =>
    slots.filter(slot => receipt.files?.[slot]).map(slot => {
      const name = fileName(receipt.id,slot);
      return [name,store.read(name,null)];
    })));
}

module.exports = { TYPES, saveReceiptFile, readReceiptFile, listReceiptFiles };
