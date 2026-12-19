// 纯 JS RFC 8439 ChaCha20-Poly1305 + PBKDF2-HMAC-SHA256 + Base64url
// 与 src-tauri/src/crypto.rs 字节级互通，同时兼容 HTTP 与 HTTPS（不依赖 crypto.subtle）
(function (root) {
  "use strict";

  const PBKDF2_ITERS = 120000;
  const SHA_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  const rotl = (x, n) => (x << n) | (x >>> (32 - n));
  const encUtf8 = (s) => new TextEncoder().encode(s);
  const decUtf8 = (b) => new TextDecoder().decode(b);

  function sha256(data) {
    const len = data.length;
    const bitLen = len * 8;
    const total = ((len + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(total);
    buf.set(data);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(total - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const odv = new DataView(out.buffer);
    [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => odv.setUint32(i * 4, v, false));
    return out;
  }

  function hmacSha256(key, msg) {
    const kb = new Uint8Array(64);
    if (key.length > 64) kb.set(sha256(key));
    else kb.set(key);
    const ipad = new Uint8Array(64 + msg.length);
    const opad = new Uint8Array(96);
    for (let i = 0; i < 64; i++) {
      ipad[i] = kb[i] ^ 0x36;
      opad[i] = kb[i] ^ 0x5c;
    }
    ipad.set(msg, 64);
    opad.set(sha256(ipad), 64);
    return sha256(opad);
  }

  function pbkdf2(passBytes, saltBytes, iters) {
    const first = new Uint8Array(saltBytes.length + 4);
    first.set(saltBytes);
    first[saltBytes.length + 3] = 1;
    let u = hmacSha256(passBytes, first);
    const out = new Uint8Array(u);
    for (let i = 1; i < iters; i++) {
      u = hmacSha256(passBytes, u);
      for (let j = 0; j < 32; j++) out[j] ^= u[j];
    }
    return out;
  }

  function toHex(b) {
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }

  function fromHex(hex) {
    if (!hex || hex.length % 2 !== 0) return null;
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) {
      const v = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      if (Number.isNaN(v)) return null;
      out[i] = v;
    }
    return out;
  }

  function finishDeriveFromMaster(master) {
    const mailboxId = toHex(hmacSha256(master, encUtf8("lbd-mailbox-id-v2"))).slice(0, 32);
    const key = hmacSha256(master, encUtf8("lbd-aead-key-v2"));
    const sseChannel = toHex(sha256(encUtf8("lbd-sse-chan-v2:" + mailboxId))).slice(0, 32);
    return { mailboxId, key, sseChannel };
  }

  function deriveCredentials(passphrase) {
    const clean = passphrase.trim();
    const master = pbkdf2(encUtf8(clean), encUtf8("lbd-soul-master-v2"), PBKDF2_ITERS);
    return finishDeriveFromMaster(master);
  }

  async function deriveCredentialsAsync(passphrase) {
    const clean = passphrase.trim();
    if (typeof crypto !== "undefined" && crypto.subtle) {
      try {
        const baseKey = await crypto.subtle.importKey(
          "raw",
          encUtf8(clean),
          { name: "PBKDF2" },
          false,
          ["deriveBits"]
        );
        const bits = await crypto.subtle.deriveBits(
          {
            name: "PBKDF2",
            salt: encUtf8("lbd-soul-master-v2"),
            iterations: PBKDF2_ITERS,
            hash: "SHA-256",
          },
          baseKey,
          256
        );
        return finishDeriveFromMaster(new Uint8Array(bits));
      } catch {}
    }
    return deriveCredentials(clean);
  }

  function u32le(b, o) {
    return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  }

  function qr(s, a, b, c, d) {
    s[a] = (s[a] + s[b]) >>> 0; s[d] = rotl(s[d] ^ s[a], 16);
    s[c] = (s[c] + s[d]) >>> 0; s[b] = rotl(s[b] ^ s[c], 12);
    s[a] = (s[a] + s[b]) >>> 0; s[d] = rotl(s[d] ^ s[a], 8);
    s[c] = (s[c] + s[d]) >>> 0; s[b] = rotl(s[b] ^ s[c], 7);
  }

  function chachaBlock(key, counter, nonce) {
    const st = new Uint32Array(16);
    st[0] = 0x61707865; st[1] = 0x3320646e; st[2] = 0x79622d32; st[3] = 0x6b206574;
    for (let i = 0; i < 8; i++) st[4 + i] = u32le(key, i * 4);
    st[12] = counter >>> 0;
    for (let i = 0; i < 3; i++) st[13 + i] = u32le(nonce, i * 4);
    const w = new Uint32Array(st);
    for (let i = 0; i < 10; i++) {
      qr(w, 0, 4, 8, 12); qr(w, 1, 5, 9, 13); qr(w, 2, 6, 10, 14); qr(w, 3, 7, 11, 15);
      qr(w, 0, 5, 10, 15); qr(w, 1, 6, 11, 12); qr(w, 2, 7, 8, 13); qr(w, 3, 4, 9, 14);
    }
    const out = new Uint8Array(64);
    const dv = new DataView(out.buffer);
    for (let i = 0; i < 16; i++) dv.setUint32(i * 4, (w[i] + st[i]) >>> 0, true);
    return out;
  }

  function chachaXor(key, counter, nonce, input) {
    const out = new Uint8Array(input.length);
    for (let off = 0; off < input.length; off += 64) {
      const blk = chachaBlock(key, counter++, nonce);
      const take = Math.min(64, input.length - off);
      for (let i = 0; i < take; i++) out[off + i] = input[off + i] ^ blk[i];
    }
    return out;
  }

  // RFC 8439 Poly1305 使用原生 BigInt（全现代 iOS/Android 浏览器与 Node 支持，零浮点精度风险）
  function leBigInt(bytes) {
    let v = 0n;
    for (let i = bytes.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i]);
    return v;
  }

  function poly1305(otk, msg) {
    const rb = new Uint8Array(otk.subarray(0, 16));
    rb[3] &= 15; rb[7] &= 15; rb[11] &= 15; rb[15] &= 15;
    rb[4] &= 252; rb[8] &= 252; rb[12] &= 252;
    const r = leBigInt(rb);
    const s = leBigInt(otk.subarray(16, 32));
    const p = (1n << 130n) - 5n;
    let acc = 0n;
    for (let off = 0; off < msg.length; off += 16) {
      const chunk = msg.subarray(off, Math.min(msg.length, off + 16));
      const blk = new Uint8Array(chunk.length + 1);
      blk.set(chunk);
      blk[chunk.length] = 1;
      acc = ((acc + leBigInt(blk)) * r) % p;
    }
    acc += s;
    const tag = new Uint8Array(16);
    for (let i = 0; i < 16; i++) tag[i] = Number((acc >> BigInt(i * 8)) & 0xffn);
    return tag;
  }

  function buildMacData(aad, ct) {
    const padA = (16 - (aad.length % 16)) % 16;
    const padC = (16 - (ct.length % 16)) % 16;
    const buf = new Uint8Array(aad.length + padA + ct.length + padC + 16);
    buf.set(aad, 0);
    buf.set(ct, aad.length + padA);
    const dv = new DataView(buf.buffer);
    const off = aad.length + padA + ct.length + padC;
    dv.setUint32(off, aad.length >>> 0, true);
    dv.setUint32(off + 4, Math.floor(aad.length / 0x100000000), true);
    dv.setUint32(off + 8, ct.length >>> 0, true);
    dv.setUint32(off + 12, Math.floor(ct.length / 0x100000000), true);
    return buf;
  }

  function aeadEncrypt(key, nonce, aad, pt) {
    const otk = chachaBlock(key, 0, nonce).subarray(0, 32);
    const ct = chachaXor(key, 1, nonce, pt);
    const tag = poly1305(otk, buildMacData(aad, ct));
    return { ct, tag };
  }

  function aeadDecrypt(key, nonce, aad, ct, tag) {
    const otk = chachaBlock(key, 0, nonce).subarray(0, 32);
    const exp = poly1305(otk, buildMacData(aad, ct));
    let diff = 0;
    for (let i = 0; i < 16; i++) diff |= exp[i] ^ tag[i];
    if (diff !== 0) return null;
    return chachaXor(key, 1, nonce, ct);
  }

  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  function b64uEnc(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      const n = (a << 16) | (b << 8) | c;
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
      if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
      if (i + 2 < bytes.length) out += B64[n & 63];
    }
    return out;
  }
  function b64uDec(str) {
    const s = str.replace(/=+$/, "");
    const out = [];
    let buf = 0, bits = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      let v = B64.indexOf(ch);
      if (v < 0 && ch === "+") v = 62;
      if (v < 0 && ch === "/") v = 63;
      if (v < 0) continue;
      buf = (buf << 6) | v;
      bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return new Uint8Array(out);
  }

  function randBytes(n) {
    const b = new Uint8Array(n);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(b);
      return b;
    }
    throw new Error("当前浏览器环境缺少密码学安全随机数生成器 (CSPRNG)，已拒绝生成加密 Nonce");
  }

  const AAD = encUtf8("lbd-v1");
  function sealJson(key, obj) {
    const nonce = randBytes(12);
    const pt = encUtf8(JSON.stringify(obj));
    const { ct, tag } = aeadEncrypt(key, nonce, AAD, pt);
    const packed = new Uint8Array(12 + ct.length + 16);
    packed.set(nonce, 0);
    packed.set(ct, 12);
    packed.set(tag, 12 + ct.length);
    return b64uEnc(packed);
  }
  function openJson(key, token) {
    const raw = b64uDec(token.trim());
    if (raw.length < 28) return null;
    const nonce = raw.subarray(0, 12);
    const ct = raw.subarray(12, raw.length - 16);
    const tag = raw.subarray(raw.length - 16);
    const pt = aeadDecrypt(key, nonce, AAD, ct, tag);
    if (!pt) return null;
    try { return JSON.parse(decUtf8(pt)); } catch { return null; }
  }

  const api = { deriveCredentials, deriveCredentialsAsync, sealJson, openJson, aeadEncrypt, aeadDecrypt, toHex, fromHex, b64uEnc, b64uDec, sha256 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LbdCrypto = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
