/**
 * CloudWatch Dashboard BFF - Servico TOTP (RFC 6238) + Base32 (RFC 4648)
 * Implementacao pura usando exclusivamente o modulo nativo `crypto` do Node.js.
 * Compativel com Google Authenticator, Authy e Microsoft Authenticator.
 */

const crypto = require('crypto');

let QRCodeLib = null;
try {
  QRCodeLib = require('qrcode');
} catch (_err) {
  QRCodeLib = null;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Codifica Buffer em Base32 (RFC 4648, sem padding =)
 */
function encodeBase32(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decodifica string Base32 (RFC 4648) para Buffer
 */
function decodeBase32(input) {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Caractere invalido no segredo Base32.');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Gera 20 bytes aleatorios (160 bits) em Base32 conforme recomendacao RFC 6238 / SHA1
 */
function generateTotpSecret() {
  return encodeBase32(crypto.randomBytes(20));
}

/**
 * Monta URI padrao otpauth:// compativel com apps autenticadores
 */
function buildOtpAuthUri(username, secret, issuer = 'CloudWatch') {
  const safeIssuer = encodeURIComponent(issuer);
  const safeUser = encodeURIComponent(String(username || 'user'));
  const cleanSecret = String(secret || '').trim().toUpperCase();
  return `otpauth://totp/${safeIssuer}:${safeUser}?secret=${cleanSecret}&issuer=${safeIssuer}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Calcula o codigo TOTP de 6 digitos para um contador de passo (counter = floor(unixSec / 30))
 */
function generateTotpAtCounter(secretBase32, counter, digits = 6) {
  const key = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaryCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binaryCode % Math.pow(10, digits);
  return String(otp).padStart(digits, '0');
}

/**
 * Gera o codigo TOTP atual (util para testes e verificacao)
 */
function generateCurrentTotpCode(secretBase32, timestampMs = Date.now(), period = 30) {
  const counter = Math.floor(timestampMs / 1000 / period);
  return generateTotpAtCounter(secretBase32, counter, 6);
}

/**
 * Valida codigo TOTP de 6 digitos com janela [-window, ..., +window] e crypto.timingSafeEqual
 */
function verifyTotpCode(secretBase32, code, window = 1, timestampMs = Date.now(), period = 30) {
  const cleanCode = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode) || !secretBase32) {
    return false;
  }

  const baseCounter = Math.floor(timestampMs / 1000 / period);
  const incomingBuf = Buffer.from(cleanCode, 'utf8');

  for (let delta = -window; delta <= window; delta++) {
    const expected = generateTotpAtCounter(secretBase32, baseCounter + delta, 6);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === incomingBuf.length &&
      crypto.timingSafeEqual(expectedBuf, incomingBuf)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Hash SHA-256 normalizado para backup codes (remove hifens/espacos e converte para maiusculas)
 */
function hashBackupCode(rawCode) {
  const normalized = String(rawCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

/**
 * Gera codigos de recuperacao de uso unico no formato XXXX-XXXX
 */
function generateBackupCodes(count = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const plainCodes = [];
  const hashedCodes = [];

  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(8);
    let chars = '';
    for (let j = 0; j < 8; j++) {
      chars += alphabet[bytes[j] % alphabet.length];
    }
    const formatted = `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
    plainCodes.push(formatted);
    hashedCodes.push(hashBackupCode(formatted));
  }

  return { plainCodes, hashedCodes };
}

/**
 * Verifica e consome um backup code (retorna { matched, remainingHashes })
 */
function verifyAndConsumeBackupCode(hashedList, candidateCode) {
  if (!Array.isArray(hashedList) || hashedList.length === 0) {
    return { matched: false, remainingHashes: [] };
  }

  const normalized = String(candidateCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 6) {
    return { matched: false, remainingHashes: hashedList };
  }

  const candidateHashBuf = Buffer.from(hashBackupCode(normalized), 'utf8');
  let matchedIndex = -1;

  for (let i = 0; i < hashedList.length; i++) {
    const storedHash = String(hashedList[i] || '');
    const storedBuf = Buffer.from(storedHash, 'utf8');
    if (
      storedBuf.length === candidateHashBuf.length &&
      crypto.timingSafeEqual(storedBuf, candidateHashBuf)
    ) {
      matchedIndex = i;
      break;
    }
  }

  if (matchedIndex === -1) {
    return { matched: false, remainingHashes: hashedList };
  }

  const remainingHashes = hashedList.filter((_h, idx) => idx !== matchedIndex);
  return { matched: true, remainingHashes };
}

/**
 * Gera Data URL PNG do QR Code via `qrcode` (se disponivel); caso contrario retorna null
 */
async function generateQrCodeDataUrl(otpauthUrl) {
  if (!QRCodeLib || typeof QRCodeLib.toDataURL !== 'function') {
    return null;
  }
  try {
    return await QRCodeLib.toDataURL(otpauthUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    });
  } catch (_err) {
    return null;
  }
}

module.exports = {
  encodeBase32,
  decodeBase32,
  generateTotpSecret,
  buildOtpAuthUri,
  generateTotpAtCounter,
  generateCurrentTotpCode,
  verifyTotpCode,
  hashBackupCode,
  generateBackupCodes,
  verifyAndConsumeBackupCode,
  generateQrCodeDataUrl,
};
