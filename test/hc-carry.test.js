/*
 * hc-carry.test.js — 残した音声を持ち出す・持ち込む（src/hc/carry.js。計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 13・14）
 * 置き場・流れ・ファイルは本物、窓（保存先を選ぶ）と時計は偽物。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { rig, dir, fakeSafe, MIN } = require('./helpers/hc');
const { silentWav } = require('../src/mainlib');
const { makeHcCarry } = require('../src/hc/carry');
const P = require('../src/hc/pack');

const LINES = [{ id: 's1', atMs: 0, text: '始めます', src: 'mic' }, { id: 's17', atMs: 17 * MIN, text: '前の話', src: 'mic' }, { id: 's20', atMs: 20 * MIN, text: '頭が悪いのか', src: 'loopback' }];
async function setup(o = {}) {
  const r = await rig({ answer: () => ({ ok: true, text: '{"items":[{"n":3,"code":"P2"}]}' }), ...o });
  const out = dir();
  const d = { out, recording: false, save: path.join(out, 'x.html'), open: '', names: [], changed: 0 };
  const carry = makeHcCarry({ store: r.store, flow: r.flow, now: () => r.e.t, recording: () => d.recording, titleOf: async () => '週の打ち合わせ', kindOf: (c) => `種類${c}`,
    askSave: async ({ name }) => { d.names.push(name); return d.save; }, askOpen: async () => d.open, fs: o.fs2 || fs, changed: () => { d.changed += 1; } });
  return { ...r, d, carry };
}
async function met(r) {
  r.e.lines = LINES;
  const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t });
  for (let m = 0; m < 35; m += 1) r.flow.segment(id, { n: m + 1, atMs: m * MIN, durationMs: MIN, src: 'mic', wall: r.e.t + m * MIN }, silentWav(1));
  await r.flow.mark(id, 30 * MIN);
  await r.flow.end(id, { endMs: 35 * MIN });
  await r.flow.sweep();
  return id;
}
// 作ったファイルの中身を、合い言葉で開く
async function peek(file, pass) {
  const crypto = require('node:crypto');
  const raw = Buffer.concat([...fs.readFileSync(file, 'utf8').matchAll(/class="d">([^<]*)</g)].map((m) => Buffer.from(m[1], 'base64')));
  const c = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync(P.flatPass(pass), raw.subarray(0, 16), 600000, 32, 'sha256'), raw.subarray(16, 28));
  c.setAuthTag(raw.subarray(raw.length - 16));
  const b = Buffer.concat([c.update(raw.subarray(28, raw.length - 16)), c.final()]);
  return JSON.parse(b.toString('utf8', 4, 4 + b.readUInt32LE(0)));
}

test('相談用のファイル: 選んだ所だけが入り、縮めた範囲の外の文と音声は入らず、元の範囲が残る。置き場は変わらない', async () => {
  const r = await setup();
  const id = await met(r);
  const [ai, hand] = r.flow.results()[0].marks;
  const before = JSON.stringify(r.flow.results());
  const x = await r.carry.pack({ id, picks: [{ markId: ai.id, before: MIN, after: 0 }], note: '一言' });
  assert.strictEqual(x.ok, true, x.error);
  assert.deepStrictEqual(x.files, ['x.html']);
  assert.ok(!r.d.names[0].includes('ハラスメント'), '名前から中身が分からない');
  const v = await peek(r.d.save, x.pass);
  assert.strictEqual(v.items.length, 1);
  const [i] = v.items;
  assert.deepStrictEqual([i.title, i.by, i.kind, i.from, i.to, i.fullFrom, i.fullTo, i.cut, v.note], ['週の打ち合わせ', 'ai', '種類P2', 19 * MIN, 20.5 * MIN, 15 * MIN, 25 * MIN, true, '一言']);
  assert.deepStrictEqual(i.lines.map((l) => l.text), ['頭が悪いのか']);
  assert.strictEqual(i.bytes, 44 + 90 * 16000 * 4);
  assert.strictEqual(JSON.stringify(r.flow.results()), before);
  const both = await r.carry.pack({ id, picks: [{ markId: hand.id }, { markId: ai.id }] });
  const w = await peek(r.d.save, both.pass);
  assert.deepStrictEqual(w.items.map((k) => [k.by, k.kind, k.cut]), [['ai', '種類P2', false], ['hand', '', false]]);
  assert.notStrictEqual(both.pass, x.pass);
});

test('相談用のファイル: 選んでいない・録音中・やめた・書けない時は作らず、書きかけも残さない。大きければ分ける', async () => {
  const r = await setup();
  const id = await met(r);
  const picks = r.flow.results()[0].marks.map((m) => ({ markId: m.id }));
  assert.match((await r.carry.pack({ id, picks: [] })).error, /選んで/);
  assert.match((await r.carry.pack({ id, picks: [{ markId: 'zz' }] })).error, /選んで/);
  assert.match((await r.carry.pack()).error, /選んで/);
  r.d.recording = true;
  assert.match((await r.carry.pack({ id, picks })).error, /録音中/);
  Object.assign(r.d, { recording: false, save: '' });
  assert.deepStrictEqual(await r.carry.pack({ id, picks }), { ok: false, error: '' });
  r.d.save = path.join(r.d.out, 'nai', 'x.html');
  assert.match((await r.carry.pack({ id, picks })).error, /書けません/);
  assert.deepStrictEqual(fs.readdirSync(r.d.out), []);
  // 3 か所なら 10 分ずつで 80MB を超える
  r.d.save = path.join(r.d.out, 'x.html');
  r.e.lines = LINES;
  const id2 = r.flow.start({ pageId: 'p2', startedAt: r.e.t });
  for (let m = 0; m < 60; m += 1) r.flow.segment(id2, { n: m + 1, atMs: m * MIN, durationMs: MIN, src: 'mic', wall: r.e.t }, silentWav(1));
  for (const m of [10, 25, 40]) await r.flow.mark(id2, m * MIN);
  await r.flow.end(id2, { endMs: 60 * MIN });
  const all = r.flow.results().find((x) => x.id === id2).marks.map((m) => ({ markId: m.id }));
  const x = await r.carry.pack({ id: id2, picks: all });
  assert.deepStrictEqual(x.files, ['x.html', 'x (2).html']);
  const v = await peek(path.join(r.d.out, x.files[1]), x.pass);
  assert.deepStrictEqual([v.no, v.of, v.items.length], [2, 2, 1]);
  assert.match((await r.carry.pack({ id: id2, picks: all })).error, /同じ名前/);
});

test('PC を替える: 別の鍵の PC で、候補・文・音声が同じに読める。もう一度読み込んでも増えず、元の物は変わらない', async () => {
  const a = await setup();
  const id = await met(a);
  a.d.save = path.join(a.d.out, 'm.natsu-hc');
  const x = await a.carry.moveOut();
  assert.deepStrictEqual([x.ok, x.files, x.left], [true, ['m.natsu-hc'], 0]);
  assert.deepStrictEqual(fs.readdirSync(a.d.out), ['m.natsu-hc']);
  assert.ok(!fs.readFileSync(a.d.save).includes(Buffer.from('頭が悪い')));
  const b = await setup({ safe: fakeSafe({ pc: 'B' }) });
  b.d.open = a.d.save;
  assert.deepStrictEqual(await b.carry.moveIn(x.pass.toLowerCase()), { ok: true, added: 1, same: 0 });
  assert.strictEqual(b.d.changed, 1);
  const pick = (r) => r.flow.results().map(({ marks, startedAt, endMs, state }) => ({ marks, startedAt, endMs, state }));
  assert.deepStrictEqual(pick(b), pick(a));
  const n = a.store.numbers(id);
  assert.ok(n.length > 0);
  assert.deepStrictEqual(b.store.numbers(id), n);
  assert.ok(b.store.readSeg(id, n[0]).wav.equals(a.store.readSeg(id, n[0]).wav));
  await b.flow.drop(id, b.flow.results()[0].marks[0].id);
  const kept = JSON.stringify(b.flow.results());
  assert.deepStrictEqual(await b.carry.moveIn(x.pass), { ok: true, added: 0, same: 1 });
  assert.strictEqual(JSON.stringify(b.flow.results()), kept);
});

test('PC を替える: 違う合い言葉・切れたファイルでは何も足さない。書き込みの途中で止まったら、もう一度読み込めば続きが入る', async () => {
  const a = await setup();
  const id = await met(a);
  a.d.save = path.join(a.d.out, 'm.natsu-hc');
  const x = await a.carry.moveOut();
  const b = await setup({ safe: fakeSafe({ pc: 'B' }) });
  b.d.open = a.d.save;
  assert.match((await b.carry.moveIn('ABC')).error, /16 字/);
  assert.match((await b.carry.moveIn('2222-2222-2222-2222')).error, /合い言葉/);
  const cut = path.join(a.d.out, 'cut.natsu-hc');
  fs.writeFileSync(cut, fs.readFileSync(a.d.save).subarray(0, -40));
  b.d.open = cut;
  assert.match((await b.carry.moveIn(x.pass)).error, /途中で切れ/);
  assert.deepStrictEqual(b.store.list(), []);
  b.d.open = a.d.save;
  const put = b.store.putSeg;
  let n = 0;
  b.store.putSeg = async (...q) => { n += 1; return n > 3 ? { ok: false, code: 'ENOSPC' } : put(...q); };
  assert.match((await b.carry.moveIn(x.pass)).error, /もう一度読み込んで/);
  assert.strictEqual(b.store.readMeta(id).ok, false, 'そろっていない会議を、そろった物と見せない');
  b.store.putSeg = put;
  assert.deepStrictEqual(await b.carry.moveIn(x.pass), { ok: true, added: 1, same: 0 });
  assert.deepStrictEqual(b.store.numbers(id), a.store.numbers(id));
});

test('PC を替える: 残した物が無い・やめた・書けない時', async () => {
  const r = await setup();
  assert.match((await r.carry.moveOut()).error, /ありません/);
  await met(r);
  r.d.save = '';
  assert.deepStrictEqual(await r.carry.moveOut(), { ok: false, error: '' });
  r.d.save = path.join(r.d.out, 'nai', 'm.natsu-hc');
  assert.match((await r.carry.moveOut()).error, /書けません/);
  assert.deepStrictEqual(await r.carry.moveIn('2222-2222-2222-2222'), { ok: false, error: '' });
});

// ---- 点検の直し（2026-12-25）
test('PC を替える: 読めない音声は数えて知らせる。一覧を取れない会議は、そろった物として入れない', async () => {
  const a = await setup();
  const id = await met(a);
  a.d.save = path.join(a.d.out, 'm.natsu-hc');
  const { readSeg, numbers } = a.store;
  a.store.readSeg = (i, n) => (n === numbers(id)[0] ? { ok: false, code: 'EBUSY' } : readSeg(i, n));
  const x = await a.carry.moveOut();
  assert.deepStrictEqual([x.ok, x.left, x.bad], [true, 0, 1]);
  Object.assign(a.store, { readSeg, numbers: () => null });
  const y = await a.carry.moveOut();
  assert.deepStrictEqual([y.ok, y.left, y.bad], [true, 1, 0]);
  const b = await setup({ safe: fakeSafe({ pc: 'B' }) });
  b.d.open = a.d.save;
  assert.deepStrictEqual(await b.carry.moveIn(y.pass), { ok: true, added: 0, same: 0 });
});

test('PC を替える: 確かめた後にファイルが切れても、そろっていない会議を足したことにしない。次に読み込めば続きが入る', async () => {
  const a = await setup();
  const id = await met(a);
  a.d.save = path.join(a.d.out, 'm.natsu-hc');
  const x = await a.carry.moveOut();
  const b = await setup({ safe: fakeSafe({ pc: 'B' }) });
  b.d.open = a.d.save;
  const put = b.store.putSeg;
  const all = fs.readFileSync(a.d.save);
  let n = 0;
  b.store.putSeg = async (...q) => { n += 1; if (n === 2) fs.truncateSync(a.d.save, 200000); return put(...q); };
  const r = await b.carry.moveIn(x.pass);
  assert.deepStrictEqual([r.ok, b.store.readMeta(id).ok], [false, false]);
  assert.match(r.error, /途中で止まりました/);
  b.store.putSeg = put;
  fs.writeFileSync(a.d.save, all);
  assert.deepStrictEqual(await b.carry.moveIn(x.pass), { ok: true, added: 1, same: 0 });
  assert.deepStrictEqual(b.store.numbers(id), a.store.numbers(id));
});

test('PC を替える: 形のおかしい会議は入れず、一覧も壊さない', async () => {
  const a = await setup();
  const pass = P.makePass();
  const parts = [];
  const w = await P.moveWriter({ pass, write: async (b) => { parts.push(Buffer.from(b)); } });
  await w.put({ t: 'meta', id: 'abcdefghijklmnop', meta: { pageId: 'p1', state: 'done' } });
  await w.close();
  a.d.open = path.join(a.d.out, 'odd.natsu-hc');
  fs.writeFileSync(a.d.open, Buffer.concat(parts));
  assert.match((await a.carry.moveIn(pass)).error, /壊れている/);
  assert.deepStrictEqual([a.store.list() || [], a.flow.results()], [[], []]);
});

test('相談用のファイル: 途切れた音声の数を、作った人にも返す', async () => {
  const r = await setup();
  const id = await met(r);
  const picks = [{ markId: r.flow.results()[0].marks[0].id }];
  assert.strictEqual((await r.carry.pack({ id, picks })).bad, 0);
  const { readSeg } = r.store;
  r.store.readSeg = (i, n) => (n === 20 ? { ok: false, code: 'EBUSY' } : readSeg(i, n));
  assert.strictEqual((await r.carry.pack({ id, picks })).bad, 1);
});
