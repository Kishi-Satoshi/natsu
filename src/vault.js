/*
 * vault.js — パスワードの列の鍵と暗号（計画 docs/plans/2026-12-26-password.md の決めたこと 1〜6・22・23）
 *
 *   <root>/key.json   鍵。{ schema, cur, keys: { <鍵の印 8字>: <safeStorage で包んだ鍵の base64> } }
 *   値                'NV1.<鍵の印>.<base64url>'（その回だけの値 12・暗号の中身・改ざんの印 16。AES-256-GCM）。形の照らしは dbModel.isSecret
 *
 * 決まり:
 *  - 鍵を読めない・壊れている時、黙って新しい鍵を作らない。足すのは newKey（本人が［新しい鍵で始める］を押した時）だけで、古い鍵の字も残す。
 *  - 鍵が無い時に作るのは、閉じる時（seal）だけ。開くだけでは作らない。
 *  - 暗号にできない PC では断る。平文で代わりに置かない。
 *  - 鍵の控えに入るのは鍵だけ（値は入らない）。合い言葉は1回だけ返し、覚えない。
 *  - 平文・鍵・合い言葉は、記録（log）にも例外にも出さない。符号だけを書く。
 *  - どの行の値かは、改ざんの照らしに入れない（行の複製と Ctrl+Z がそのまま効くようにするため。ファイルを直に書き換えて行どうしの値を入れ替えても気づけない）。
 *  - Electron は読み込まない。safeStorage と J（src/jsonfile.js）を呼ぶ側からもらう。
 */
'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { isSecret } = require('./dbModel');
const { flatPass, oldKey: passKey, seal: gcm, unseal: ungcm } = require('./hc/pack');

const TEXT_MAX = 500;
const BLOCK = 64;                      // 値の長さが字の数から分からないよう、この大きさにそろえる
const SALT = 16;
const KID_RE = /^[0-9a-f]{8}$/;
const CTRL_RE = /[\p{Cc}\u2028\u2029]/u;
const PASS_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';   // 見間違える字（0・O・1・I・L）を使わない
const BACKUP_AAD = Buffer.from('natsu vault-key 1');
const BACKUP_MAX = 256 * 1024;

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const isKeys = (v) => isObj(v) && v.schema === 1 && isObj(v.keys) && KID_RE.test(v.cur) && Object.hasOwn(v.keys, v.cur)
  && Object.entries(v.keys).every(([k, x]) => KID_RE.test(k) && typeof x === 'string');
const codeOf = (e) => (e && typeof e.code === 'string' ? e.code : 'UNKNOWN');
const no = (code) => ({ ok: false, code });
const textOk = (t) => typeof t === 'string' && t.length >= 1 && t.length <= TEXT_MAX && !CTRL_RE.test(t);

function pad(text) {
  const b = Buffer.from(text, 'utf8');
  const out = Buffer.alloc(Math.ceil((b.length + 2) / BLOCK) * BLOCK);
  out.writeUInt16LE(b.length);
  b.copy(out, 2);
  return out;
}
const unpad = (b) => b.toString('utf8', 2, 2 + b.readUInt16LE(0));
const aadOf = (kid) => Buffer.from(`NV1.${kid}`);

function makePass() {
  const one = () => PASS_CHARS[crypto.randomInt(PASS_CHARS.length)];
  return Array.from({ length: 5 }, () => Array.from({ length: 5 }, one).join('')).join('-');
}

function makeVault({ root, safeStorage, J, fs = require('node:fs'), platform = process.platform, log = () => {} }) {
  const file = path.join(root, 'key.json');
  const keys = new Map();              // 鍵の印 → 鍵（開けた物だけ）
  let cur = '';                        // 今書くのに使う鍵の印。'' は、まだ使えない
  let line = Promise.resolve();        // 鍵を読む・変える処理は1つずつ（重なると、使った鍵を古い一覧で上書きする）
  const say = (t) => { try { log(`パスワードの鍵: ${t}`); } catch (_) { /* 記録の失敗では止めない */ } };
  const inLine = (job) => { const p = line.then(job); line = p.catch(() => {}); return p; };

  async function available() {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
      return platform !== 'linux' || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend());
    } catch (_) { return false; }
  }
  const wrap = async (key) => Buffer.from(await safeStorage.encryptStringAsync(key.toString('base64'))).toString('base64');
  const read = () => J.readJsonFile(file, { shape: isKeys, maxBytes: J.SMALL_MAX, fs });
  function write(value) {
    try { J.writeJsonFile(file, value, { fs }); return true; } catch (e) { say(`書けません（${codeOf(e)}）`); return false; }
  }

  // 書けてから使う
  async function addKey(old) {
    const key = crypto.randomBytes(32);
    const kid = crypto.randomBytes(4).toString('hex');
    let wrapped;
    try { wrapped = await wrap(key); } catch (_) { return no('unavailable'); }
    if (!write({ schema: 1, cur: kid, keys: { ...old, [kid]: wrapped } })) return no('write-failed');
    keys.set(kid, key);
    cur = kid;
    return { ok: true };
  }
  // 鍵のファイルを読んで、開ける鍵を全部開く。→ { ok } か { ok: false, code: 'unavailable' | 'no-key' | 'key-broken' | 'key-unreadable' }
  async function load() {
    if (!(await available())) return no('unavailable');
    const r = read();
    if (r.state === 'missing') return no('no-key');
    if (r.state !== 'ok') { say(`読めません（${r.reason || r.code}）`); return no(r.state === 'broken' ? 'key-broken' : 'key-unreadable'); }
    const next = { ...r.value.keys };
    let again = false;
    for (const [kid, wrapped] of Object.entries(r.value.keys)) {
      if (keys.has(kid)) continue;
      try {
        const out = await safeStorage.decryptStringAsync(Buffer.from(wrapped, 'base64'));
        const key = Buffer.from(out.result, 'base64');
        if (key.length !== 32) throw new Error('key');
        keys.set(kid, key);
        if (out.shouldReEncrypt) { next[kid] = await wrap(key); again = true; }
      } catch (_) { /* 開けない鍵は無いのと同じ。今使う鍵なら下で断る */ }
    }
    if (again) write({ ...r.value, keys: next });
    if (!keys.has(r.value.cur)) return no('key-unreadable');
    cur = r.value.cur;
    return { ok: true };
  }

  /** 平文 → 暗号の字。初めてなら鍵を作る */
  const seal = (text) => inLine(async () => {
    if (!textOk(text)) return no('bad-text');
    if (!cur) {
      let r = await load();
      if (r.code === 'no-key') r = await addKey({});
      if (!r.ok) return r;
    }
    return { ok: true, value: `NV1.${cur}.${gcm(keys.get(cur), pad(text), aadOf(cur)).toString('base64url')}` };
  });

  /** 暗号の字 → 平文。'other-key' は、この PC の鍵では開けない値 */
  const open = (value) => inLine(async () => {
    if (!isSecret(value)) return no('broken');
    const [, kid, body] = value.split('.');
    if (!keys.has(kid)) await load();
    if (!keys.has(kid)) return no('other-key');
    try { return { ok: true, text: unpad(ungcm(keys.get(kid), Buffer.from(body, 'base64url'), aadOf(kid))) }; } catch (_) { return no('broken'); }
  });

  /** 本人が［新しい鍵で始める］を押した時だけ呼ぶ。古い鍵の字は残し、壊れたファイルは名前を変えて残す */
  const newKey = () => inLine(async () => {
    if (!(await available())) return no('unavailable');
    const r = J.loadJsonFile(file, { shape: isKeys, maxBytes: J.SMALL_MAX, fs });
    if (r.state === 'unreadable') return no('key-unreadable');
    return addKey(r.state === 'ok' ? r.value.keys : {});
  });

  /** 鍵の控え → { ok, pass, data }。data はファイルに書く字 */
  const backup = () => inLine(async () => {
    const r = await load();
    if (!r.ok) return r;
    const pass = makePass();
    const salt = crypto.randomBytes(SALT);
    const plain = JSON.stringify({ cur, keys: Object.fromEntries([...keys].map(([k, v]) => [k, v.toString('base64')])) });
    const box = gcm(await passKey(pass, salt), Buffer.from(plain), BACKUP_AAD);
    return { ok: true, pass, data: JSON.stringify({ natsu: 'vault-key', v: 1, salt: salt.toString('base64'), box: box.toString('base64') }) };
  });

  function readBackup(data) {
    let v = null;
    try { v = typeof data === 'string' && data.length <= BACKUP_MAX ? JSON.parse(data) : null; } catch (_) { v = null; }
    if (!isObj(v) || v.natsu !== 'vault-key') return no('not-ours');
    if (v.v !== 1) return no('newer');
    if (typeof v.salt !== 'string' || typeof v.box !== 'string') return no('not-ours');
    return { ok: true, salt: Buffer.from(v.salt, 'base64'), box: Buffer.from(v.box, 'base64') };
  }
  /** 控えの鍵を足す（今の鍵は消さない。書くのに使う鍵も、使えるなら替えない）→ { ok, added } */
  const restore = (pass, data) => inLine(async () => {
    const b = readBackup(data);
    if (!b.ok) return b;
    if (!(await available())) return no('unavailable');
    let got;
    try {
      got = JSON.parse(ungcm(await passKey(flatPass(pass), b.salt), b.box, BACKUP_AAD).toString('utf8'));
      if (!isKeys({ ...got, schema: 1 })) throw new Error('shape');
    } catch (_) { return no('pass'); }
    const now = await load();
    if (!now.ok && !['no-key', 'key-broken', 'key-unreadable'].includes(now.code)) return now;
    const r = J.loadJsonFile(file, { shape: isKeys, maxBytes: J.SMALL_MAX, fs });   // 壊れていれば名前を変えて残す
    if (r.state === 'unreadable') return no('key-unreadable');
    const have = r.state === 'ok' ? r.value.keys : {};
    const fresh = Object.entries(got.keys).map(([k, v]) => [k, Buffer.from(v, 'base64')]).filter(([k, v]) => !keys.has(k) && v.length === 32);
    const add = {};
    try { for (const [k, v] of fresh) add[k] = await wrap(v); } catch (_) { return no('unavailable'); }
    const nextCur = cur || got.cur;
    if (fresh.length || !now.ok) {
      if (!write({ schema: 1, cur: nextCur, keys: { ...have, ...add } })) return no('write-failed');
    }
    for (const [k, v] of fresh) keys.set(k, v);
    cur = nextCur;
    return { ok: true, added: fresh.length };
  });

  /** まだ1つもパスワードを書いていない（鍵のファイルが無い） */
  const first = () => ({ ok: true, first: !fs.existsSync(file) });

  return { seal, open, newKey, backup, restore, first };
}

module.exports = { makeVault, makePass, TEXT_MAX };
