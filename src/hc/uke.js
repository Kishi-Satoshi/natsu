/*
 * uke.js — 受け取り証（計画 docs/plans/2026-12-26-hc-receipt.md）
 *
 * 受け取り証は、受け取る人が NaTsu で作って配る小さなファイル（.natsu-uke）。中身は名前・使い道・作った日・公開鍵だけで、見られても困らない。
 * それを選んで作ったファイルは、受け取り証を作った人の NaTsu でだけ開ける。
 *
 *  - 使い道は2つ: 'desk' 相談用のファイルを受け取る・'move' PC を替える時に受け取る。開ける時も、鍵を作った時の使い道と違えば開かない。
 *  - 確かめ番号は、受け取り証の中身の全部から作る。にせの受け取り証（名前や使い道の書き換えも）を、作った人に聞いて見分けるための物。
 *  - 開ける鍵は safeStorage で包み、音声の鍵とは別の1つのファイルに置く。開けない鍵も、書き直しで消さない。
 *  - 閉じ方は公開の決まり HPKE（RFC 9180）の base。DHKEM(X25519, HKDF-SHA256)・HKDF-SHA256・AES-256-GCM。
 *  - Electron は読み込まない。
 */
'use strict';

const crypto = require('node:crypto');

const USES = Object.freeze(['desk', 'move']);
const NAME_MAX = 40;
const CARD_MAX = 4096;                 // 受け取り証のファイルの大きさ
const KEYS_MAX = 50;
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';   // 読み違えやすい 0・1・I・O を外した 32 字

const no = (code) => ({ ok: false, code });
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const raw32 = (t) => { const b = typeof t === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(t) ? Buffer.from(t, 'base64') : null; return b && b.length === 32 ? b : null; };

// ---------------------------------------------------------------- HPKE
const SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const pubOf = (raw) => crypto.createPublicKey({ key: Buffer.concat([SPKI, raw]), type: 'spki', format: 'der' });
const privOf = (raw) => crypto.createPrivateKey({ key: Buffer.concat([PKCS8, raw]), type: 'pkcs8', format: 'der' });
const rawPub = (key) => (key.type === 'public' ? key : crypto.createPublicKey(key)).export({ type: 'spki', format: 'der' }).subarray(SPKI.length);
const rawPriv = (key) => key.export({ type: 'pkcs8', format: 'der' }).subarray(PKCS8.length);

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const KEM = Buffer.concat([Buffer.from('KEM'), u16(0x20)]);
const extract = (suite, salt, label, ikm) => hmac(salt.length ? salt : Buffer.alloc(32), Buffer.concat([Buffer.from('HPKE-v1'), suite, Buffer.from(label), ikm]));
function expand(suite, prk, label, info, len) {
  const all = Buffer.concat([u16(len), Buffer.from('HPKE-v1'), suite, Buffer.from(label), info]);
  return hmac(prk, Buffer.concat([all, Buffer.from([1])])).subarray(0, len);     // 32 バイトまでなので1回で足りる
}
const NONE = Buffer.alloc(0);

/** 両方の公開鍵を混ぜた、共有の値。弱い公開鍵（共有の値が 0 になる物）は diffieHellman が投げる */
function sharedOf(priv, pub, enc, to) {
  const prk = extract(KEM, NONE, 'eae_prk', crypto.diffieHellman({ privateKey: priv, publicKey: pub }));
  return expand(KEM, prk, 'shared_secret', Buffer.concat([enc, to]), 32);
}
/** 共有の値と使い道から、鍵とナンス。aead は 2 が AES-256-GCM（1 は、決まりの見本と照らす試しだけが使う） */
function schedule(shared, info, aead = 2) {
  const suite = Buffer.concat([Buffer.from('HPKE'), u16(0x20), u16(1), u16(aead)]);
  const ctx = Buffer.concat([Buffer.from([0]), extract(suite, NONE, 'psk_id_hash', NONE), extract(suite, NONE, 'info_hash', info)]);
  const secret = extract(suite, shared, 'secret', NONE);
  return { key: expand(suite, secret, 'key', ctx, aead === 2 ? 32 : 16), nonce: expand(suite, secret, 'base_nonce', ctx, 12) };
}
const infoOf = (use) => Buffer.from(`natsu-uke 1 ${use}`);

/** ファイルの鍵を、受け取り証の持ち主だけが開けるように閉じる → { enc, box }。弱い公開鍵なら null */
function wrapFor(card, fileKey) {
  try {
    const to = raw32(card.pub);
    const e = crypto.generateKeyPairSync('x25519');
    const enc = rawPub(e.publicKey);
    const { key, nonce } = schedule(sharedOf(e.privateKey, pubOf(to), enc, to), infoOf(card.use));
    const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
    return { enc: enc.toString('base64'), box: Buffer.concat([c.update(fileKey), c.final(), c.getAuthTag()]).toString('base64') };
  } catch (_) { return null; }
}
/** 開ける鍵で開く → ファイルの鍵か null */
function unwrap(privRaw, use, slot) {
  try {
    const enc = raw32(slot.enc);
    const box = Buffer.from(slot.box, 'base64');
    if (!enc || box.length !== 48) return null;
    const priv = privOf(privRaw);
    const { key, nonce } = schedule(sharedOf(priv, pubOf(enc), enc, rawPub(priv)), infoOf(use));
    const d = crypto.createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
    d.setAuthTag(box.subarray(32));
    return Buffer.concat([d.update(box.subarray(0, 32)), d.final()]);
  } catch (_) { return null; }
}

// ---------------------------------------------------------------- 受け取り証
/** 名前の形をそろえる。画面の並びを変える字（制御文字・向きを変える字）は外す。2度かけても同じ（切った後の端のすき間も外す。残すと、書いた物を読み直せない） */
const cleanName = (t) => Array.from(String(t || '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('').trim();
const isCard = (v) => isObj(v) && v.v === 1 && USES.includes(v.use) && typeof v.name === 'string' && v.name.length > 0 && v.name === cleanName(v.name)
  && Number.isSafeInteger(v.madeAt) && v.madeAt > 0 && v.madeAt < 8.64e15 && raw32(v.pub) !== null;
const plain = ({ use, name, madeAt, pub }) => ({ v: 1, use, name, madeAt, pub });
/** 確かめ番号。16 字（80 ビット）。短いと、同じ番号のにせ物を作れる */
function numberOf(card) {
  const h = crypto.createHash('sha256').update(JSON.stringify(['natsu-uke', 1, card.use, card.name, card.madeAt, card.pub])).digest();
  return Array.from(h.subarray(0, 16), (b) => LETTERS[b % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
}
const cardText = (card) => `${JSON.stringify({ natsu: 'uke', ...plain(card) }, null, 1)}\n`;
/** ファイルの字 → { ok, card } か { ok: false }。card には確かめ番号 no が付く */
function readCard(text) {
  try {
    if (typeof text !== 'string' || text.length > CARD_MAX) return no('not-ours');
    const v = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!isObj(v) || v.natsu !== 'uke' || !isCard(v)) return no('not-ours');
    return { ok: true, card: { ...plain(v), no: numberOf(v) } };
  } catch (_) { return no('not-ours'); }
}

// ---------------------------------------------------------------- 開ける鍵の置き場
const isKey = (k) => isObj(k) && /^[0-9a-f]{16}$/.test(k.id) && typeof k.priv === 'string' && k.priv.length > 0 && isCard({ ...k, v: 1 });
const isFile = (v) => isObj(v) && v.schema === 1 && Array.isArray(v.keys) && v.keys.every(isKey);

/** file は音声の置き場（data/hc）の外。中に置くと、使っていない PC でも見回りが動く */
function makeUke({ file, safeStorage, J, fs = require('node:fs'), platform = process.platform, now = Date.now }) {
  let line = Promise.resolve();         // 書き直しは1つずつ
  const inLine = (job) => { const p = line.then(job); line = p.catch(() => {}); return p; };

  // 毎回ディスクから読む。読めない時は null（空と取り違えて上書きしない）
  function read() {
    const r = J.readJsonFile(file, { shape: isFile, maxBytes: J.SMALL_MAX, fs });
    if (r.state === 'missing') return [];
    return r.state === 'ok' ? r.value.keys : null;
  }
  // 1つも無くなったら、ファイルごと消す（has を「持っている」と同じにする）
  const write = (keys) => { try { if (!keys.length) fs.rmSync(file, { force: true }); else J.writeJsonFile(file, { schema: 1, keys }, { fs }); return true; } catch (_) { return false; } };
  async function available() {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
      return platform !== 'linux' || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend());
    } catch (_) { return false; }
  }
  const wrap = async (raw) => Buffer.from(await safeStorage.encryptStringAsync(raw.toString('base64'))).toString('base64');
  async function privKey(k) {
    try {
      const raw = Buffer.from((await safeStorage.decryptStringAsync(Buffer.from(k.priv, 'base64'))).result, 'base64');
      return raw.length === 32 && rawPub(privOf(raw)).toString('base64') === k.pub ? raw : null;
    } catch (_) { return null; }
  }
  const shown = (k) => ({ id: k.id, ...plain(k), no: numberOf(k) });

  /** この PC で受け取り証を作ったことがあるか。ファイルの有無だけを見る */
  const has = () => fs.existsSync(file);
  /** 作った受け取り証。新しい物から */
  const cards = (use) => (has() ? read() || [] : []).filter((k) => !use || k.use === use).map(shown).sort((a, b) => b.madeAt - a.madeAt);
  /** 受け取り証を作る。開ける鍵を書けてから返す → { ok, card } */
  const make = ({ use, name } = {}) => inLine(async () => {
    const label = cleanName(name);
    if (!USES.includes(use) || !label) return no('name');
    if (!(await available())) return no('unavailable');
    const keys = read();
    if (!keys) return no('unreadable');
    if (keys.length >= KEYS_MAX) return no('many');
    const pair = crypto.generateKeyPairSync('x25519');
    const key = { id: crypto.randomBytes(8).toString('hex'), ...plain({ use, name: label, madeAt: now(), pub: rawPub(pair.publicKey).toString('base64') }) };
    try { key.priv = await wrap(rawPriv(pair.privateKey)); } catch (_) { return no('unavailable'); }
    return write([...keys, key]) ? { ok: true, card: shown(key) } : no('write-failed');
  });
  /** 受け取り証をやめる。開ける鍵が消え、それで閉じたファイルは開けなくなる */
  const drop = (test) => inLine(async () => {
    const keys = read();
    if (!keys) return no('unreadable');
    const rest = keys.filter((k) => !test(k));
    return rest.length === keys.length || write(rest) ? { ok: true } : no('write-failed');
  });
  /** 頭の並びから、開けるファイルの鍵を探す → { ok, key, id }。'locked' は、この PC の鍵を今は開けない */
  async function open(use, slots) {
    let shut = has() && read() === null;
    for (const k of cardsRaw(use)) {
      const raw = await privKey(k);
      if (!raw) { shut = true; continue; }
      for (const s of slots) { const key = unwrap(raw, use, s); if (key) return { ok: true, key, id: k.id }; }
    }
    return no(shut ? 'locked' : 'not-mine');
  }
  const cardsRaw = (use) => (has() ? read() || [] : []).filter((k) => k.use === use);
  /** PC を替える時に持ち出す、窓口の人の鍵 → { keys, left }。left は、今は開けない数 */
  async function takeOut() {
    const keys = [];
    let left = 0;
    for (const k of cardsRaw('desk')) { const raw = await privKey(k); if (raw) keys.push({ id: k.id, ...plain(k), priv: raw.toString('base64') }); else left += 1; }
    return { keys, left };
  }
  /** 別の PC から来た鍵の形か */
  const isMoved = (k) => isKey(k) && k.use === 'desk' && raw32(k.priv) !== null && rawPub(privOf(raw32(k.priv))).toString('base64') === k.pub;
  /** 別の PC の鍵を足す。もうある物には触らない → { ok, added }。added は足した受け取り証（番号を前の PC と見比べるため） */
  const putIn = (list) => inLine(async () => {
    const keys = read();
    if (!keys) return no('unreadable');
    const fresh = list.filter((k, i) => ![...keys, ...list.slice(0, i)].some((x) => x.pub === k.pub || x.id === k.id));
    if (!fresh.length) return { ok: true, added: [] };
    if (keys.length + fresh.length > KEYS_MAX || !(await available())) return no('unavailable');
    try {
      const wrapped = [];
      for (const k of fresh) wrapped.push({ id: k.id, ...plain(k), priv: await wrap(raw32(k.priv)) });
      return write([...keys, ...wrapped]) ? { ok: true, added: fresh.map(shown) } : no('write-failed');
    } catch (_) { return no('unavailable'); }
  });

  return { has, cards, make, drop, open, takeOut, isMoved, putIn };
}

module.exports = { makeUke, readCard, cardText, numberOf, cleanName, wrapFor, unwrap, schedule, sharedOf, privOf, pubOf, CARD_MAX, KEYS_MAX };
