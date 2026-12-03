const FILE_LIMIT = 20 * 1024 * 1024;
function segments(value) {
  if (value === undefined || value === '') return [];
  if (typeof value !== 'string') return null;
  const parts = value.split('/');
  return parts.length <= 24 && parts.every(part => part && !part.startsWith('.') &&
    !/[\\\u0000-\u001f\u007f]/.test(part) && Buffer.byteLength(part) <= 255) ? parts : null;
}

module.exports = { FILE_LIMIT, segments };
