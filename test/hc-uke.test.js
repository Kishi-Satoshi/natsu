/*
 * hc-uke.test.js — 受け取り証（src/hc/uke.js。計画 docs/plans/2026-12-26-hc-receipt.md）
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const J = require('../src/jsonfile');
const { dir, fakeSafe, T0 } = require('./helpers/hc');
const U = require('../src/hc/uke');

const FILE_KEY = Buffer.alloc(32, 9);
function rig(o = {}) {
  const file = o.file || path.join(dir(), 'hc-uke.json');
  const safe = o.safe || fakeSafe();
  let t = T0;
  return { file, safe, uke: U.makeUke({ file, safeStorage: safe, J, fs: o.fs || fs, platform: 'win32', now: () => { t += 1; return t; } }) };
}
const desk = async (r, name = '相談窓口') => (await r.uke.make({ use: 'desk', name })).card;

test('閉じ方は HPKE（RFC 9180 A.1.1）の見本と同じ', () => {
  const h = (t) => Buffer.from(t, 'hex');
  const enc = h('37fda3567bdbd628e88668c3c8d7e97d1d1253b6d4ea6d44c150f741f1bf4431');
  const to = h('3948cfe0ad1ddb695d780e59077195da6c56506b027329794ab02bca80815c4d');
  const shared = U.sharedOf(U.privOf(h('4612c550263fc8ad58375df3f557aac531d26850903e55a9f23f21d8534e8ac8')), U.pubOf(enc), enc, to);
  assert.strictEqual(shared.toString('hex'), 'fe0e18c9f024ce43799ae393c7e8fe8fce9d218875e8227b0187c04e7d2ea1fc');
  const { key, nonce } = U.schedule(shared, h('4f6465206f6e2061204772656369616e2055726e'), 1);
  assert.deepStrictEqual([key.toString('hex'), nonce.toString('hex')], ['4531685d41d65f03dc48f6b8302c05b0', '56d890e5accaaf011cff4b7d']);
});

test('受け取り証で閉じた鍵は、作った PC でだけ開く。使い道が違えば開かない', async () => {
  const a = rig(); const b = rig();
  const card = await desk(a); await desk(b);
  const slot = U.wrapFor(card, FILE_KEY);
  assert.ok((await a.uke.open('desk', [slot])).key.equals(FILE_KEY));
  assert.strictEqual((await b.uke.open('desk', [slot])).code, 'not-mine');
  assert.strictEqual((await a.uke.open('move', [slot])).code, 'not-mine');
  // 使い道を書き換えた受け取り証は、番号が変わり、閉じた物はどちらの使い道でも開かない
  const forged = { ...card, use: 'move' };
  assert.notStrictEqual(U.numberOf(forged), card.no);
  const bad = U.wrapFor(forged, FILE_KEY);
  for (const use of ['desk', 'move']) assert.strictEqual((await a.uke.open(use, [bad])).ok, false, use);
  assert.strictEqual((await a.uke.open('desk', [{ enc: slot.enc, box: 'AA==' }, { enc: 'x', box: slot.box }])).ok, false);
});

test('確かめ番号は 16 字で、名前・使い道・日・鍵のどれが変わっても変わる。ファイルを読み直しても同じ', async () => {
  const card = await desk(rig());
  assert.match(card.no, /^([2-9A-HJ-NP-Z]{4}-){3}[2-9A-HJ-NP-Z]{4}$/);
  assert.strictEqual(U.readCard(U.cardText(card)).card.no, card.no);
  for (const o of [{ name: '相談の窓口' }, { use: 'move' }, { madeAt: card.madeAt + 1 }, { pub: crypto.randomBytes(32).toString('base64') }]) assert.notStrictEqual(U.numberOf({ ...card, ...o }), card.no, JSON.stringify(o));
});

test('受け取り証のファイルに、開ける鍵は入らない。形の違う・大きい・名前のおかしいファイルを断る', async () => {
  const r = rig();
  const card = await desk(r);
  const text = U.cardText(card);
  assert.deepStrictEqual(Object.keys(JSON.parse(text)).sort(), ['madeAt', 'name', 'natsu', 'pub', 'use', 'v']);
  const v = JSON.parse(text);
  const bad = (o) => U.readCard(JSON.stringify({ ...v, ...o })).ok;
  assert.strictEqual(bad({}), true);
  for (const o of [{ natsu: 'x' }, { v: 2 }, { use: 'all' }, { name: '' }, { name: 'あ'.repeat(41) }, { name: '窓口\u202Eabc' }, { name: 'a\nb' }, { pub: 'AA==' }, { pub: 5 }, { madeAt: 'x' }, { madeAt: 1e300 }]) assert.strictEqual(bad(o), false, JSON.stringify(o));
  for (const t of ['', 'null', '[]', '{', `${text}${' '.repeat(5000)}`, null]) assert.strictEqual(U.readCard(t).ok, false);
  // 弱い公開鍵（全部 0）では閉じない
  assert.strictEqual(U.wrapFor({ ...card, pub: Buffer.alloc(32).toString('base64') }, FILE_KEY), null);
});

test('開ける鍵は包んで置き、平文では残らない。名前の無い・使い道の違う物は作らない', async () => {
  const r = rig();
  assert.deepStrictEqual([r.uke.has(), r.uke.cards()], [false, []]);
  for (const o of [undefined, { use: 'desk', name: '  \n ' }, { use: 'all', name: 'a' }]) assert.strictEqual((await r.uke.make(o)).code, 'name');
  assert.strictEqual(r.uke.has(), false);
  await desk(r);
  const { keys } = await r.uke.takeOut();
  const text = fs.readFileSync(r.file, 'utf8');
  assert.ok(!text.includes(keys[0].priv) && r.uke.has());
  const n = rig({ safe: fakeSafe({ avail: false }) });
  assert.deepStrictEqual([(await n.uke.make({ use: 'desk', name: 'a' })).code, n.uke.has()], ['unavailable', false]);
});

test('作り直しても、前の鍵で閉じたファイルが開く。一時的に開けない鍵・読めないファイルを、上書きで失わない', async () => {
  const r = rig();
  const old = U.wrapFor(await desk(r), FILE_KEY);
  await desk(r, '新しい窓口');
  assert.deepStrictEqual(r.uke.cards('desk').map((c) => c.name), ['新しい窓口', '相談窓口']);
  assert.ok((await r.uke.open('desk', [old])).ok);
  r.safe.down = true;
  assert.strictEqual((await r.uke.open('desk', [old])).code, 'locked');
  await r.uke.make({ use: 'move', name: '新しい PC' });
  r.safe.down = false;
  assert.ok((await r.uke.open('desk', [old])).ok);
  const good = fs.readFileSync(r.file);
  fs.writeFileSync(r.file, '{こわれた');
  assert.deepStrictEqual([(await r.uke.make({ use: 'desk', name: 'a' })).code, (await r.uke.drop(() => true)).code, (await r.uke.open('desk', [old])).code], ['unreadable', 'unreadable', 'locked']);
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), '{こわれた');
  fs.writeFileSync(r.file, good);
  assert.ok((await r.uke.open('desk', [old])).ok);
});

test('やめた受け取り証だけが消え、それで閉じたファイルは開かなくなる', async () => {
  const r = rig();
  const a = await desk(r); const b = await desk(r, '別の窓口');
  assert.deepStrictEqual(await r.uke.drop((k) => k.id === a.id), { ok: true });
  assert.strictEqual((await r.uke.open('desk', [U.wrapFor(a, FILE_KEY)])).ok, false);
  assert.ok((await r.uke.open('desk', [U.wrapFor(b, FILE_KEY)])).ok);
});

test('同時に2つ作っても、どちらの鍵も残る', async () => {
  const r = rig();
  await Promise.all([desk(r, 'a'), desk(r, 'b'), r.uke.make({ use: 'move', name: 'c' })]);
  assert.deepStrictEqual(r.uke.cards().map((c) => c.name).sort(), ['a', 'b', 'c']);
});

test('窓口の鍵は別の PC へ移せる。移し替え用の鍵は持ち出さず、もうある物は足さず、合わない鍵は断る', async () => {
  const a = rig(); const b = rig({ safe: fakeSafe({ pc: 'B' }) });
  const slot = U.wrapFor(await desk(a), FILE_KEY);
  await a.uke.make({ use: 'move', name: '新しい PC' });
  const out = await a.uke.takeOut();
  assert.deepStrictEqual([out.keys.length, out.left], [1, 0]);
  assert.ok(out.keys.every(b.uke.isMoved));
  assert.ok(!b.uke.isMoved({ ...out.keys[0], priv: crypto.randomBytes(32).toString('base64') }) && !b.uke.isMoved({ ...out.keys[0], use: 'move' }) && !b.uke.isMoved(null));
  // 0.22.7（計画 docs/plans/2026-12-27-0.22.7.md の決めたこと 4）で意図して変えた: 足した受け取り証を返す。1つのファイルに同じ鍵が2回あっても、足すのは1つ
  assert.deepStrictEqual(await b.uke.putIn([...out.keys, ...out.keys]), { ok: true, added: a.uke.cards('desk') });
  assert.deepStrictEqual(b.uke.cards('desk'), a.uke.cards('desk'));
  assert.deepStrictEqual(await b.uke.putIn(out.keys), { ok: true, added: [] });
  assert.ok((await b.uke.open('desk', [slot])).ok);
  a.safe.down = true;
  assert.deepStrictEqual(await a.uke.takeOut(), { keys: [], left: 1 });
});

test('長い名前を切った端が、すき間や 𠮷 の途中になっても、作った受け取り証を読み直せる', async () => {
  const { ukeRig } = require('./helpers/hc');
  for (const name of [`${'あ'.repeat(39)} い`, `${'あ'.repeat(39)}𠮷野`]) {
    const r = ukeRig();
    const card = await r.card('desk', name);
    assert.ok(card, name);
    assert.deepStrictEqual(r.uke.cards().map((c) => c.no), [card.no]);
  }
});
