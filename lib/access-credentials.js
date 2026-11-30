const crypto = require('node:crypto');

function serviceKey(secret, purpose) {
  return crypto.createHmac('sha256', secret).update(`pur-service-v1:${purpose}`).digest('hex');
}

function equal(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function serviceAuthorized(req, secret, purpose) {
  const header = req.get('Authorization') || '';
  return equal(header, `Bearer ${serviceKey(secret, purpose)}`);
}

module.exports = { equal, serviceAuthorized };
