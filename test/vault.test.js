/*
 * vault.test.js — パスワードの列の鍵と暗号（src/vault.js）
 * 計画 docs/plans/2026-12-26-password.md のタスク 1・7。safeStorage は偽物（test/helpers/hc.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const J = require('../src/jsonfile');
const { makeVault } = require('../src/vault');
const DM = require('../src/dbModel');
const { dir, fakeSafe } = require('./helpers/hc');

const PW = 'mihon-合言葉-42';
const make = (root, safeStorage = fakeSafe(), o = {}) => {
  const logs = [];
  return Object.assign(makeVault({ root, safeStorage, J, log: (l) => logs.push(l), platform: 'win32', ...o }), { logs });
};
const keyFile = (root) => path.join(root, 'key.json');
const okv = (r) => { assert.strictEqual(r.ok, true, JSON.stringify(r)); return r; };

test('PW-1: 閉じて開くと同じ。起動し直しても開ける。同じ字でも、閉じるたびに違う。平文はファイルにも記録にも無い', async () => {
  const root = path.join(dir(), 'vault');
  const v = make(root);
  const a = okv(await v.seal(PW)).value;
  const b = okv(await v.seal(PW)).value;
  assert.notStrictEqual(a, b);
  assert.ok(DM.isSecret(a), a);
  assert.deepStrictEqual(await v.open(a), { ok: true, text: PW });
  const w = make(root);
  assert.deepStrictEqual(await w.open(b), { ok: true, text: PW });
  for (const f of fs.readdirSync(root)) assert.ok(!fs.readFileSync(path.join(root, f), 'utf8').includes(PW));
  assert.ok(!v.logs.concat(w.logs).join('\n').includes(PW));
});

test('PW-1: 値の長さを 64 バイトごとにそろえる（1 字と 40 字で、暗号の字の長さが同じ）', async () => {
  const v = make(dir());
  const len = async (s) => okv(await v.seal(s)).value.length;
  assert.strictEqual(await len('a'), await len('a'.repeat(40)));
  assert.ok(await len('a'.repeat(100)) > await len('a'));
  const long = '𠮷'.repeat(250);   // 500 字（UTF-16）・1000 バイト
  assert.strictEqual((await v.open(okv(await v.seal(long)).value)).text, long);
});

test('PW-1: 値は 1〜500 字。改行と制御の文字・文字でない物は断る', async () => {
  const v = make(dir());
  for (const x of ['', 'a'.repeat(501), 'a\nb', 'a\u0000', 'a\u007f', null, 3]) assert.deepStrictEqual(await v.seal(x), { ok: false, code: 'bad-text' }, String(x));
  okv(await v.seal(' 前後に空白 '));
});

test('PW-1: 書き換えた値・別の鍵の値・形の違う値は開かない（投げない）', async () => {
  const v = make(dir());
  const a = okv(await v.seal(PW)).value;
  const flip = a.slice(0, -5) + (a.at(-5) === 'A' ? 'B' : 'A') + a.slice(-4);
  assert.deepStrictEqual(await v.open(flip), { ok: false, code: 'broken' });
  const other = okv(await make(dir()).seal(PW)).value;
  assert.deepStrictEqual(await v.open(other), { ok: false, code: 'other-key' });
  for (const x of ['', PW, 'NV1.zz', null]) assert.deepStrictEqual(await v.open(x), { ok: false, code: 'broken' });
});

test('PW-1: 開くだけでは鍵を作らない', async () => {
  const root = path.join(dir(), 'vault');
  const a = okv(await make(dir()).seal(PW)).value;
  assert.deepStrictEqual(await make(root).open(a), { ok: false, code: 'other-key' });
  assert.ok(!fs.existsSync(keyFile(root)));
});

test('PW-1: 暗号にできない PC では断る（Linux の平文の置き場も）。平文で代わりに置かない', async () => {
  for (const [safe, o] of [[fakeSafe({ avail: false }), {}], [fakeSafe({ backend: 'basic_text' }), { platform: 'linux' }]]) {
    const root = path.join(dir(), 'vault');
    assert.deepStrictEqual(await make(root, safe, o).seal(PW), { ok: false, code: 'unavailable' });
    assert.ok(!fs.existsSync(keyFile(root)));
  }
});

test('PW-1: 開けない鍵・壊れた鍵のファイルでは、黙って作り直さない。newKey で始めても、前の鍵の字は残る', async () => {
  const root = path.join(dir(), 'vault');
  const a = okv(await make(root).seal(PW)).value;
  const before = fs.readFileSync(keyFile(root), 'utf8');
  const v = make(root, fakeSafe({ pc: 'B' }));
  assert.deepStrictEqual(await v.seal('x'), { ok: false, code: 'key-unreadable' });
  assert.strictEqual(fs.readFileSync(keyFile(root), 'utf8'), before);
  okv(await v.newKey());
  const b = okv(await v.seal('x')).value;
  assert.strictEqual((await v.open(b)).text, 'x');
  assert.deepStrictEqual(await v.open(a), { ok: false, code: 'other-key' });
  const old = JSON.parse(before);
  assert.strictEqual(JSON.parse(fs.readFileSync(keyFile(root), 'utf8')).keys[old.cur], old.keys[old.cur]);
  // 元の PC の鍵で開け直せる
  assert.strictEqual((await make(root).open(a)).text, PW);

  const r2 = path.join(dir(), 'vault');
  await make(r2).seal(PW);
  fs.writeFileSync(keyFile(r2), '{こわれた');
  const w = make(r2);
  assert.deepStrictEqual(await w.seal('x'), { ok: false, code: 'key-broken' });
  okv(await w.newKey());
  okv(await w.seal('x'));
  assert.ok(fs.readdirSync(r2).length > 1, '壊れたファイルを残していない');
});

test('PW-1: 一時的に鍵を開けなかった後は、次に呼んだ時に試し直す', async () => {
  const root = path.join(dir(), 'vault');
  const a = okv(await make(root).seal(PW)).value;
  const safe = fakeSafe();
  safe.down = true;
  const v = make(root, safe);
  assert.strictEqual((await v.open(a)).ok, false);
  safe.down = false;
  assert.deepStrictEqual(await v.open(a), { ok: true, text: PW });
});

test('PW-1: 続けて2つ書いても、鍵は1つ', async () => {
  const root = path.join(dir(), 'vault');
  const v = make(root);
  const [a, b] = await Promise.all([v.seal('a'), v.seal('b')]);
  assert.strictEqual(a.value.split('.')[1], b.value.split('.')[1]);
  assert.strictEqual(Object.keys(JSON.parse(fs.readFileSync(keyFile(root), 'utf8')).keys).length, 1);
});

test('PW-7: 鍵の控えを、別の PC で読み込むと開ける。値も平文の鍵も、合い言葉も、控えには無い', { timeout: 60000 }, async () => {
  const v = make(path.join(dir(), 'vault'));
  assert.deepStrictEqual(await v.backup(), { ok: false, code: 'no-key' }, '鍵が無い時は作らない');
  const a = okv(await v.seal(PW)).value;
  const b = okv(await v.backup());
  assert.match(b.pass, /^(?:[0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
  assert.ok(!b.data.includes(b.pass) && !b.data.includes(PW));
  const root = path.join(dir(), 'vault');
  const w = make(root, fakeSafe({ pc: 'B' }));
  assert.deepStrictEqual(await w.restore('AAAAA-AAAAA-AAAAA-AAAAA-AAAAA', b.data), { ok: false, code: 'pass' });
  assert.ok(!fs.existsSync(keyFile(root)));
  assert.deepStrictEqual(await w.restore(b.pass.toLowerCase().replace(/-/g, ' '), b.data), { ok: true, added: 1 });
  assert.deepStrictEqual(await w.open(a), { ok: true, text: PW });
  assert.strictEqual((await make(root, fakeSafe({ pc: 'B' })).open(a)).text, PW, '起動し直した後');
});

test('PW-7: 控えから戻しても、今の鍵を消さず、書くのに使う鍵も替えない。同じ控えの2回目は 0', { timeout: 60000 }, async () => {
  const v = make(dir());
  const a = okv(await v.seal('a')).value;
  const b = okv(await v.backup());
  const w = make(dir());
  const c = okv(await w.seal('c')).value;
  assert.deepStrictEqual(await w.restore(b.pass, b.data), { ok: true, added: 1 });
  assert.strictEqual((await w.open(a)).text, 'a');
  assert.strictEqual((await w.open(c)).text, 'c');
  assert.strictEqual(okv(await w.seal('d')).value.split('.')[1], c.split('.')[1]);
  assert.deepStrictEqual(await w.restore(b.pass, b.data), { ok: true, added: 0 });
});

test('PW-7: Windows の入れ直しの後（鍵のファイルはあるが開けない）も、控えから戻すと開けて書ける', { timeout: 60000 }, async () => {
  const root = path.join(dir(), 'vault');
  const v = make(root);
  const a = okv(await v.seal(PW)).value;
  const b = okv(await v.backup());
  const w = make(root, fakeSafe({ pc: 'B' }));
  assert.deepStrictEqual(await w.restore(b.pass, b.data), { ok: true, added: 1 });
  assert.strictEqual((await w.open(a)).text, PW);
  okv(await w.seal('次'));
});

test('PW-7: 控えでないファイル・壊れた控えは断る', async () => {
  const v = make(dir());
  for (const x of ['', '{}', 'NHM2', '{"natsu":"vault-key","v":1}', null]) assert.deepStrictEqual(await v.restore('x', x), { ok: false, code: 'not-ours' });
  assert.deepStrictEqual(await v.restore('x', '{"natsu":"vault-key","v":2,"salt":"","box":""}'), { ok: false, code: 'newer' });
});
