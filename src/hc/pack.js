/*
 * pack.js — 残した音声を持ち出すファイルの形（計画 docs/plans/2026-12-26-hc-receipt.md）
 *
 * 相談用のファイル（.natsu-soudan）と、PC を替える時のファイル（.natsu-hc）の2つ。形は同じで、受け取り証（uke.js）の持ち主だけが開ける。
 *   'NHM2' 4・頭の長さ 4・頭（JSON）・（長さ 4・閉じた1件）の並び
 *  - 頭は { v, use, slots }。slots は、ファイルの鍵を受け取り証ごとに閉じた物。宛先の名前と番号は書かない（拾った人に見せない）。
 *  - 1件ごとに「頭の全体と何番目か」を改ざんの照らしに入れ、頭の書き換え・並べ替え・抜きを見破る。最後の1件は end。無ければ、途中で切れたファイル。
 *  - 平文は、ファイルにも、途中のファイルにも書かない。
 *  - 前の版の移すファイル（'NHM1'。合い言葉）は、読むだけを残す（readOld）。
 *  - Electron は読み込まない。
 */
'use strict';

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { wrapFor } = require('./uke');

const pbkdf2 = promisify(crypto.pbkdf2);

const ROUNDS = 600000;
const SALT = 16;
const NONCE = 12;
const TAG = 16;
const RECORD_MAX = 64 * 1024 * 1024;
const HEAD_MAX = 16 * 1024;
const SLOTS_MAX = 5;
const MAGIC = Buffer.from('NHM2');
const MOVE = Buffer.from('NHM1');

const TERMS = [
  'AI が挙げたか、本人が手で選んだ候補です。ハラスメントと認定したものではありません。',
  '文字は誤ることがあります。音声が正しい記録です。',
  '声の主は、人が確かめてください。「マイク」は録音した人の側、「PC の音」は相手の側で、誰の声かまでは分かりません。',
  'AI が挙げた候補を処分の材料にする時は、分かる人が音声を聞いて確かめ、相手にも AI を使ったと伝えてください。',
  '作った本人は、このファイルの中身を変えられます。原本は本人の PC にあります。',
  'だれが作ったかは、ファイルからは確かめられません。渡した本人に確かめてください。',
];

function seal(key, plain, aad) {
  const nonce = crypto.randomBytes(NONCE);
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(aad);
  const body = c.update(plain);
  c.final();
  return Buffer.concat([nonce, body, c.getAuthTag()]);
}
function unseal(key, raw, aad) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, NONCE), { authTagLength: TAG });
  d.setAAD(aad);
  d.setAuthTag(raw.subarray(raw.length - TAG));
  return Buffer.concat([d.update(raw.subarray(NONCE, raw.length - TAG)), d.final()]);
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const placeOf = (front, n) => Buffer.concat([crypto.createHash('sha256').update(front).digest(), u32(n)]);

/** 書く側。cards は受け取り証（同じ物は1つに数える）。write(buf) は1つずつ待つ。返す put(head, wav) で1件足し、close() で終わりの印を書く。閉じられない受け取り証があれば null */
async function writer({ cards, use, write }) {
  const to = [...new Map(cards.map((c) => [c.pub, c])).values()];
  const key = crypto.randomBytes(32);
  const slots = to.map((c) => (c.use === use ? wrapFor(c, key) : null));
  if (!slots.length || slots.length > SLOTS_MAX || slots.includes(null)) return null;
  const head = Buffer.from(JSON.stringify({ v: 1, use, slots }));
  const front = Buffer.concat([MAGIC, u32(head.length), head]);
  let n = 0;
  await write(front);
  const put = async (info, wav = Buffer.alloc(0)) => {
    const h = Buffer.from(JSON.stringify(info));
    const row = seal(key, Buffer.concat([u32(h.length), h, wav]), placeOf(front, n));
    n += 1;
    await write(Buffer.concat([u32(row.length), row]));
  };
  return { put, close: () => put({ t: 'end', n }) };
}

/** 頭を読む → { ok, use, slots, front } か { ok: false, code: 'not-ours' | 'old' | 'newer' } */
async function readFront(read) {
  const b = await read(0, 8);
  if (b.length >= 4 && b.subarray(0, 4).equals(MOVE)) return { ok: false, code: 'old' };
  if (b.length < 8 || !b.subarray(0, 4).equals(MAGIC)) return { ok: false, code: 'not-ours' };
  const size = b.readUInt32LE(4);
  if (size > HEAD_MAX) return { ok: false, code: 'broken' };
  const raw = await read(8, size);
  try {
    const v = JSON.parse(raw.toString('utf8'));
    if (v.v !== 1) return { ok: false, code: 'newer' };
    if (raw.length < size || !Array.isArray(v.slots) || v.slots.length > SLOTS_MAX || !v.slots.every((s) => s && typeof s.enc === 'string' && typeof s.box === 'string')) throw new Error('head');
    return { ok: true, use: v.use, slots: v.slots, front: Buffer.concat([b, raw]) };
  } catch (_) { return { ok: false, code: 'broken' }; }
}

/** at から始まる n 番目の1件 → { info, wav, next } か null（壊れている・切れている） */
async function readRow({ key, front, read, at, n }) {
  const size = await read(at, 4);
  const len = size.length === 4 ? size.readUInt32LE(0) : 0;
  if (len <= NONCE + TAG || len > RECORD_MAX) return null;
  const raw = await read(at + 4, len);
  if (raw.length < len) return null;
  try {
    const row = unseal(key, raw, placeOf(front, n));
    const h = row.readUInt32LE(0);
    return { info: JSON.parse(row.toString('utf8', 4, 4 + h)), wav: row.subarray(4 + h), next: at + 4 + len };
  } catch (_) { return null; }
}

/** 終わりの印まで順に読む。1件ごとに each(info, wav, { at, n })。→ 全部そろっていたか */
async function readAll({ key, front, read, each }) {
  let at = front.length;
  for (let n = 0; ; n += 1) {
    const row = await readRow({ key, front, read, at, n });
    if (!row || !row.info || typeof row.info !== 'object') return false;
    if (row.info.t === 'end') return row.info.n === n;
    await each(row.info, row.wav, { at, n });
    at = row.next;
  }
}

// ---------------------------------------------------------------- 前の版の移すファイル
// 形: 'NHM1' 4・塩 16・（長さ 4・閉じた1件）の並び。照らしには「塩と何番目か」を入れる
/** 合い言葉の打ち方の違い（小文字・全角・すき間・つなぎの線）をそろえる */
const flatPass = (t) => String(t || '').normalize('NFKC').toUpperCase().replace(/[^0-9A-Z]/g, '');
const oldKey = (pass, salt) => pbkdf2(flatPass(pass), salt, ROUNDS, 32, 'sha256');
const oldPlace = (salt, n) => Buffer.concat([MOVE, salt, u32(n)]);

/** 前の版の移すファイル（合い言葉）を読む。read(at, len) → Buffer（足りなければ短い）。1件ごとに each(head, wav)。→ { ok } か { ok: false, code: 'not-ours' | 'pass' | 'broken' } */
async function readOld({ pass, read, each }) {
  const head = await read(0, 4 + SALT);
  if (head.length < 4 + SALT || !head.subarray(0, 4).equals(MOVE)) return { ok: false, code: 'not-ours' };
  const salt = head.subarray(4);
  const key = await oldKey(pass, salt);
  let at = 4 + SALT;
  for (let n = 0; ; n += 1) {
    const size = await read(at, 4);
    const len = size.length === 4 ? size.readUInt32LE(0) : 0;
    if (len <= NONCE + TAG || len > RECORD_MAX) return { ok: false, code: 'broken' };
    const raw = await read(at + 4, len);
    if (raw.length < len) return { ok: false, code: 'broken' };
    let row;
    let info;
    try {
      row = unseal(key, raw, oldPlace(salt, n));
      info = JSON.parse(row.toString('utf8', 4, 4 + row.readUInt32LE(0)));
    } catch (_) { return { ok: false, code: n ? 'broken' : 'pass' }; }
    if (info.t === 'end') return { ok: info.n === n, code: info.n === n ? '' : 'broken' };
    await each(info, row.subarray(4 + row.readUInt32LE(0)));
    at += 4 + len;
  }
}

module.exports = { writer, readFront, readRow, readAll, readOld, flatPass, seal, unseal, oldKey, oldPlace, TERMS, SLOTS_MAX };
