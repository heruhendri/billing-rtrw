/**
 * Password hashing & verification utility using Node.js built-in crypto.scrypt.
 * Supports seamless legacy plaintext verification with transparent rehash-on-login.
 */
const crypto = require('crypto');

const SCRYPT_PREFIX = 'scrypt$';
const KEY_LEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

function isHashedPassword(stored) {
  return typeof stored === 'string' && stored.startsWith(SCRYPT_PREFIX);
}

function hashPassword(plainPassword) {
  const plain = String(plainPassword ?? '');
  if (!plain) return '';
  if (isHashedPassword(plain)) return plain;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, KEY_LEN, SCRYPT_PARAMS).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

function timingSafeTextEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ''), 'utf8');
  const bufB = Buffer.from(String(b ?? ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies a plaintext password against a scrypt hash or legacy plaintext password.
 * @returns {{ valid: boolean, needsRehash: boolean }}
 */
function verifyPassword(plainPassword, storedPassword) {
  const plain = String(plainPassword ?? '');
  const stored = String(storedPassword ?? '');
  if (!plain || !stored) return { valid: false, needsRehash: false };

  if (isHashedPassword(stored)) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, hashHex] = parts;
    if (!salt || !hashHex) return { valid: false, needsRehash: false };
    try {
      const derivedBuf = crypto.scryptSync(plain, salt, KEY_LEN, SCRYPT_PARAMS);
      const expectedBuf = Buffer.from(hashHex, 'hex');
      if (derivedBuf.length !== expectedBuf.length) {
        return { valid: false, needsRehash: false };
      }
      return { valid: crypto.timingSafeEqual(derivedBuf, expectedBuf), needsRehash: false };
    } catch (_) {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy plaintext compatibility: constant-time compare and signal transparent upgrade
  const matched = timingSafeTextEqual(plain, stored);
  return { valid: matched, needsRehash: matched };
}

function stripPasswordField(record) {
  if (!record || typeof record !== 'object') return record;
  const clone = { ...record };
  delete clone.password;
  return clone;
}

module.exports = {
  hashPassword,
  verifyPassword,
  isHashedPassword,
  timingSafeTextEqual,
  stripPasswordField
};
