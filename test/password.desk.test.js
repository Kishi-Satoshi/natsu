/*
 * password.desk.test.js — パスワードの列の、見る・コピーする・控えのファイル（計画 docs/plans/2026-12-26-password.md のタスク 4・7）
 * 値はどれも作り物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const J = require('../src/jsonfile');
const lib = require('../src/mainlib');
const { makeVault } = require('../src/vault');
const { makeVaultDesk, SHOW_MS } = require('../src/vaultDesk');
const { dir, fakeSafe } = require('./helpers/hc');

const AT = { db: 'd1', row: 'r1', col: 'c3' };
async function desk(over = {}) {
  const root = dir();
  const vault = makeVault({ root: path.join(root, 'vault'), safeStorage: fakeSafe(), J, platform: 'win32' });
  const m = { log: [], timers: new Map(), clip: '前の字', n: 0, root, cell: (await vault.seal('mihon-7')).value };
  m.d = makeVaultDesk({
    vault,
    cellOf: async (o) => { assert.deepStrictEqual(o, AT); return m.cell; },
    copy: async (t) => { m.clip = t; return true; },
    clear: async (t) => { if (m.clip === t) m.clip = ''; },
    shield: (on) => { m.log.push(on ? '印を付けた' : '印を外した'); return true; },
    hide: () => m.log.push('伏せて'),
    askSave: async () => path.join(root, '控え.natsu-kagi'),
    askOpen: async () => path.join(root, '控え.natsu-kagi'),
    sleep: async () => {},
    later: (fn, ms) => { m.n += 1; m.timers.set(m.n, { fn, ms }); return m.n; },
    cancel: (id) => m.timers.delete(id),
    ...(typeof over === 'function' ? over(m) : over),
  });
  m.fire = async () => { for (const [k, t] of [...m.timers]) { m.timers.delete(k); assert.strictEqual(t.ms, SHOW_MS); await t.fn(); } };
  return m;
}

test('PW-4 見る: 共有に写らない印を付けてから平文を渡す。30 秒で伏せるよう頼み、印は画面が伏せてから外す', async () => {
  const m = await desk();
  assert.deepStrictEqual(await m.d.reveal(AT), { ok: true, text: 'mihon-7' });
  assert.deepStrictEqual(m.log, ['印を付けた']);
  await m.fire();
  assert.deepStrictEqual(m.log, ['印を付けた', '伏せて']);
  m.d.hide();
  assert.deepStrictEqual(m.log, ['印を付けた', '伏せて', '印を外した']);
});

test('PW-4 見る: 印が付かない・値が無い・この PC の鍵で開けない・待つ間に伏せた時は、平文を渡さない', async () => {
  const off = await desk({ shield: () => false });
  assert.deepStrictEqual(await off.d.reveal(AT), { ok: false, code: 'shield' });
  const none = await desk();
  none.cell = null;
  assert.deepStrictEqual(await none.d.reveal(AT), { ok: false, code: 'gone' });
  assert.deepStrictEqual([none.log, none.timers.size], [['印を付けた', '印を外した'], 0]);
  const other = await desk();
  other.cell = (await desk()).cell;
  assert.deepStrictEqual(await other.d.reveal(AT), { ok: false, code: 'other-key' });
  let go;
  const slow = await desk((m) => ({ cellOf: () => new Promise((r) => { go = () => r(m.cell); }) }));
  const p = slow.d.reveal(AT);
  await new Promise((r) => { setTimeout(r, 5); });
  slow.d.hide();
  go();
  assert.deepStrictEqual(await p, { ok: false, code: 'stale' });
  assert.deepStrictEqual([slow.log.at(-1), slow.timers.size], ['印を外した', 0]);
});

test('PW-4 コピー: 平文を画面に返さない。30 秒で消すが、後から別の物をコピーしていたら触らない', async () => {
  const m = await desk();
  assert.deepStrictEqual(await m.d.copy(AT), { ok: true });
  assert.strictEqual(m.clip, 'mihon-7');
  await m.fire();
  assert.strictEqual(m.clip, '');
  await m.d.copy(AT);
  m.clip = '後でコピーした字';
  await m.fire();
  assert.strictEqual(m.clip, '後でコピーした字');
});

test('PW-4 コピー: 続けてコピーしたら時計は1つ。履歴に残らない形で置けなければ断る。遅れて置かれた分も消す', async () => {
  const m = await desk();
  await m.d.copy(AT);
  await m.d.copy(AT);
  assert.strictEqual(m.timers.size, 1);
  const late = await desk({ copy: async () => false });
  assert.deepStrictEqual(await late.d.copy(AT), { ok: false, code: 'copy' });
  late.clip = 'mihon-7';
  await late.fire();
  assert.strictEqual(late.clip, '');
});

test('PW-4 ロックとスリープ: 出ている平文を伏せるよう頼み、30 秒を待たずにクリップボードの値を消す', async () => {
  const m = await desk();
  await m.d.copy(AT);
  await m.d.reveal(AT);
  await m.d.cut();
  assert.deepStrictEqual([m.log.at(-1), m.clip], ['伏せて', '']);
});

test('PW-4 mainlib: パスワードは履歴に残る書き方に替えない。消すのは中身が同じ時だけ', async () => {
  const clip = (v) => ({ v, wrote: 0, readText: async function readText() { return this.v; }, writeText: async function writeText() { this.wrote += 1; }, clear() { this.v = ''; } });
  const deps = (c, port) => ({ clip: c, paster: () => port, sleep: async () => {} });
  const a = clip('');
  let tries = 0;
  const slow = { writable: () => true, write: (l) => { a.late = Buffer.from(l.slice(5).trim(), 'base64').toString(); } };
  assert.strictEqual(await lib.copySecret('mihon-7', { ...deps(a, slow), sleep: async () => { tries += 1; if (tries === 5) a.v = a.late; } }), true);
  for (const port of [null, { writable: () => false }, { writable: () => true, write: () => {} }, { writable: () => true, write: () => { throw new Error('x'); } }]) {
    const c = clip('前');
    assert.deepStrictEqual([await lib.copySecret('mihon-7', deps(c, port)), c.v, c.wrote], [false, '前', 0]);
  }
  const b = clip('mihon-7');
  assert.deepStrictEqual([await lib.clearSecret('mihon-7', deps(b)), b.v], [true, '']);
  const c = clip('別の物');
  assert.deepStrictEqual([await lib.clearSecret('mihon-7', deps(c)), c.v], [false, '別の物']);
});

test('PW-7 控えのファイル: 作って、別の PC の鍵に足すと、前の値が開ける。合い言葉はファイルに無い。違う合い言葉・関係の無いファイルは断る', async () => {
  const a = await desk();
  const made = await a.d.backup();
  assert.deepStrictEqual([made.ok, made.name], [true, '控え.natsu-kagi']);
  const file = path.join(a.root, '控え.natsu-kagi');
  assert.ok(!fs.readFileSync(file, 'utf8').includes(made.pass));
  const b = await desk({ askOpen: async () => file });
  b.cell = a.cell;
  assert.strictEqual((await b.d.reveal(AT)).code, 'other-key');
  assert.strictEqual((await b.d.restore('AAAAA-AAAAA-AAAAA-AAAAA-AAAAA')).code, 'pass');
  assert.strictEqual((await b.d.restore('')).code, 'pass');
  assert.deepStrictEqual(await b.d.restore(made.pass.toLowerCase()), { ok: true, added: 1 });
  assert.deepStrictEqual(await b.d.reveal(AT), { ok: true, text: 'mihon-7' });
  fs.writeFileSync(file, 'x');
  assert.strictEqual((await b.d.restore(made.pass)).code, 'not-ours');
  assert.strictEqual((await (await desk({ askSave: async () => '' })).d.backup()).code, 'cancel');
});
