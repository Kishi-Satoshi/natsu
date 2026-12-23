'use strict';
// hc.js — ハラスメントチェックの試しで使う偽物（test/hc-*.test.js）
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-hc-日本語𠮷-'));
// pc が違えば復号できない（別の PC・Windows の初期化の代わり）。down の間は一時的に使えない
const fakeSafe = ({ avail = true, backend = 'dpapi', pc = 'A' } = {}) => ({
  down: false, reEncrypt: false, encs: 0, salt: 0, wait: () => null,
  isAsyncEncryptionAvailable: async () => avail,
  getSelectedStorageBackend: () => backend,
  encryptStringAsync: async function (s) { this.encs += 1; await this.wait(this.encs); return Buffer.from(`ENC-${pc}:${Buffer.from(s, 'utf8').toString('hex')}${'  '.slice(0, this.salt)}`); },
  decryptStringAsync: async function (b) {
    const t = String(b);
    if (this.down || !t.startsWith(`ENC-${pc}:`)) throw new Error('decrypt');
    return { result: Buffer.from(t.slice(6).trim(), 'hex').toString('utf8'), shouldReEncrypt: this.reEncrypt };
  },
});

module.exports = { dir, fakeSafe };
