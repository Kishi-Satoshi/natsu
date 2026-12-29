/*
 * hc-pack.test.js — 持ち出すファイルの形（src/hc/pack.js。計画 docs/plans/2026-12-26-hc-receipt.md のタスク 2）
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const P = require('../src/hc/pack');
const U = require('../src/hc/uke');
const { ukeRig, oldMove } = require('./helpers/hc');

const WAV = Buffer.concat([Buffer.from('RIFF'), crypto.randomBytes(1000)]);
const ROWS = [[{ t: 'meta', id: 'a', secret: 'ひみつ' }, Buffer.alloc(0)], [{ t: 'seg', n: 1 }, WAV], [{ t: 'seg', n: 2 }, WAV]];
const readOf = (buf) => async (at, len) => buf.subarray(at, at + len);
async function made(cards, use = 'desk') {
  const out = [];
  const w = await P.writer({ cards, use, write: async (b) => { out.push(Buffer.from(b)); } });
  if (!w) return null;
  for (const [h, b] of ROWS) await w.put(h, b);
  await w.close();
  return out;
}
async function back(buf, uke, use = 'desk') {
  const f = await P.readFront(readOf(buf));
  if (!f.ok) return f.code;
  const k = await uke.open(use, f.slots);
  if (!k.ok) return k.code;
  const got = [];
  return (await P.readAll({ key: k.key, front: f.front, read: readOf(buf), each: async (h, b, p) => { got.push([h, Buffer.from(b), p]); } })) ? got : 'broken';
}

test('受け取り証の持ち主だけが、同じ中身を読める。平文も宛先も、ファイルに出ない', async () => {
  const a = ukeRig(); const b = ukeRig();
  const card = await a.card('desk', '相談窓口');
  const buf = Buffer.concat(await made([card, card]));
  for (const t of ['ひみつ', 'RIFF', 'meta', '相談窓口', card.no, card.pub]) assert.ok(!buf.includes(t), t);
  const got = await back(buf, a.uke);
  assert.deepStrictEqual(got.map((x) => x.slice(0, 2)), ROWS);
  await b.card('desk', '別の人');
  assert.strictEqual(await back(buf, b.uke), 'not-mine');
  const f = await P.readFront(readOf(buf));
  assert.strictEqual(f.slots.length, 1, '同じ受け取り証を2回選んでも1つ');
  // 1件だけを、場所から直に読める
  const { key } = await a.uke.open('desk', f.slots);
  const row = await P.readRow({ key, front: f.front, read: readOf(buf), ...got[2][2] });
  assert.deepStrictEqual([row.info, Buffer.from(row.wav)], ROWS[2]);
});

test('受け取り証は 5 つまで。どれでも開ける。使い道の違う物・弱い鍵・0 個では作らない', async () => {
  const pcs = Array.from({ length: 6 }, () => ukeRig());
  const cards = [];
  for (const p of pcs) cards.push(await p.card('desk'));
  const buf = Buffer.concat(await made(cards.slice(0, 5)));
  for (const p of pcs.slice(0, 5)) assert.strictEqual((await back(buf, p.uke)).length, 3);
  assert.strictEqual(await made(cards), null);
  assert.strictEqual(await made([]), null);
  assert.strictEqual(await made([cards[0]], 'move'), null);
  assert.strictEqual(await made([cards[0], { ...cards[1], pub: Buffer.alloc(32).toString('base64') }]), null);
});

test('頭か中身が1字でも変わった・抜いた・並べ替えた・切れたファイルを開かない', async () => {
  const a = ukeRig(); const b = ukeRig();
  const p = await made([await a.card('desk'), await b.card('desk')]);
  const buf = Buffer.concat(p);
  const flip = (at) => { const c = Buffer.from(buf); c[at] ^= 1; return c; };
  // 自分の分でない方の鍵を書き換えても、頭が変わったと分かる
  const text = p[0].toString('latin1');
  const other = text.indexOf('"box":"', text.indexOf('"box":"') + 1) + 9;
  assert.strictEqual(await back(flip(other), a.uke), 'broken');
  assert.strictEqual(await back(flip(p[0].length + 30), a.uke), 'broken');
  assert.strictEqual(await back(flip(buf.length - 1), a.uke), 'broken');
  for (const cut of [buf.length - 1, buf.length - p[4].length, buf.length - p[4].length + 2]) assert.strictEqual(await back(buf.subarray(0, cut), a.uke), 'broken', String(cut));
  assert.strictEqual(await back(Buffer.concat([p[0], p[1], p[3], p[4]]), a.uke), 'broken');
  assert.strictEqual(await back(Buffer.concat([p[0], p[1], p[3], p[2], p[4]]), a.uke), 'broken');
});

test('別のファイル・新しい版・前の版・大きすぎる頭を見分ける', async () => {
  const code = async (b) => (await P.readFront(readOf(b))).code;
  const front = (head, size) => { const h = Buffer.from(typeof head === 'string' ? head : JSON.stringify(head)); const n = Buffer.alloc(4); n.writeUInt32LE(size || h.length); return Buffer.concat([Buffer.from('NHM2'), n, h]); };
  assert.strictEqual(await code(Buffer.from('PK こんにちは')), 'not-ours');
  assert.strictEqual(await code(Buffer.alloc(0)), 'not-ours');
  assert.strictEqual(await code(front({ v: 2 })), 'newer');
  for (const bad of ['x', 'null', { v: 1 }, { v: 1, slots: [{}] }, { v: 1, slots: Array(6).fill({ enc: '', box: '' }) }]) assert.strictEqual(await code(front(bad)), 'broken');
  assert.strictEqual(await code(front({ v: 1, use: 'desk', slots: [] }, 1 << 30)), 'broken');
  assert.strictEqual(await code(await oldMove(ROWS)), 'old');
});

test('前の版の移すファイルを、合い言葉で読める。違う合い言葉・切れた・抜いたファイルは断る', async () => {
  const back1 = async (buf, pass = ' ａｂｃｄ efgh-JKLM‐npqr ') => {
    const got = [];
    const r = await P.readOld({ pass, read: readOf(buf), each: async (h, b) => { got.push([h, Buffer.from(b)]); } });
    return r.ok ? got : r.code;
  };
  // 0.22.5 の NaTsu が本当に書いたファイル
  const real = Buffer.from('TkhNMbqY7aGj7Gp6ODLN17qkKzBKAAAA2N21zjy1gOgETCKZWp6dCWWEgp1D93v9liuafzv8fOkDbRfhPC2lzhyzM9zxOJ4dO1XKmLtuXfLYLW3MgZZHCZ6iIg12pJpYIvY2AAAAEWyXbzTa0DDHhFXhjEbJNkHKMm8AEfiAarzfP/oY3hYIDYWRuI5lwrv3BAnmzlT7dF3kLgU9MQAAAFpcGmTHq2Oy7v5PRzd94u6n4yVjQfxxkHEAcQJBLVZD+oFyCiXD3qzwuVwbuLDiFbY=', 'base64');
  assert.deepStrictEqual(await back1(real), [[ROWS[0][0], Buffer.alloc(0)], [{ t: 'seg', n: 1 }, Buffer.from('RIFF1')]]);
  const buf = await oldMove(ROWS);
  assert.deepStrictEqual(await back1(buf), ROWS);
  assert.strictEqual(await back1(buf, 'ABCDEFGHJKLMNPQS'), 'pass');
  assert.strictEqual(await back1(buf.subarray(0, buf.length - 1)), 'broken');
  assert.strictEqual(await back1(await oldMove(ROWS, { end: false })), 'broken');
});

test('断り書きは、認定ではないこと・人が確かめること・作った人を確かめられないことを言う', () => {
  const all = P.TERMS.join('');
  for (const w of ['認定したものではありません', '音声が正しい', '人が確かめて', '相手にも AI を使ったと伝えて', '中身を変えられます', '原本は本人の PC', 'だれが作ったかは、ファイルからは確かめられません']) assert.ok(all.includes(w), w);
  assert.ok(U.KEYS_MAX > P.SLOTS_MAX);
});
