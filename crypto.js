/* 가족 비밀번호 암호화: PBKDF2-SHA256(600,000회) → AES-GCM-256
 * 서버에는 암호문만 올라가며, 비밀번호 없이는 금액을 볼 수 없습니다. */
(function (root) {
  'use strict';
  const ITER = 600000;
  const subtle = (root.crypto || globalThis.crypto).subtle;
  const enc = new TextEncoder(), dec = new TextDecoder();

  const b64 = {
    to(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
    from(str) { const s = atob(str); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
  };

  async function deriveKey(password, salt, iter) {
    const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function encryptJSON(obj, password) {
    const g = (root.crypto || globalThis.crypto);
    const salt = g.getRandomValues(new Uint8Array(16));
    const iv = g.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, ITER);
    const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
    return { v: 1, alg: 'PBKDF2-SHA256/AES-GCM', iter: ITER, salt: b64.to(salt), iv: b64.to(iv), ct: b64.to(ct) };
  }

  async function decryptJSON(env, password) {
    const key = await deriveKey(password, b64.from(env.salt), env.iter || ITER);
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64.from(env.iv) }, key, b64.from(env.ct));
    return JSON.parse(dec.decode(pt));
  }

  const api = { encryptJSON, decryptJSON };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettleCrypto = api;
})(typeof self !== 'undefined' ? self : globalThis);
