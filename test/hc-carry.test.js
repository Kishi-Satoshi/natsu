/*
 * hc-carry.test.js — 残した音声を持ち出す・持ち込む（src/hc/carry.js。計画 docs/plans/2026-12-26-hc-receipt.md のタスク 2）
 * 置き場・流れ・ファイルは本物、窓（保存先を選ぶ）と時計は偽物。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { rig, dir, fakeSafe, ukeRig, oldMove, MIN } = require('./helpers/hc');
const { silentWav } = require('../src/mainlib');
const { makeHcCarry } = require('../src/hc/carry');
const P = require('../src/hc/pack');
const { readCard } = require('../src/hc/uke');

const LINES = [{ id: 's1', atMs: 0, text: '始めます', src: 'mic' }, { id: 's17', atMs: 17 * MIN, text: '前の話', src: 'mic' }, { id: 's20', atMs: 20 * MIN, text: '頭が悪いのか', src: 'loopback' }];
async function setup(o = {}) {
  const r = await rig({ answer: () => ({ ok: true, text: '{"items":[{"n":3,"code":"P2"}]}' }), ...o });
  const out = dir();
  const box = ukeRig({ safe: r.safe });
  const d = { out, recording: false, save: path.join(out, 'x.natsu'), open: '', names: [], changed: 0 };
  const carry = makeHcCarry({ store: r.store, flow: r.flow, uke: box.uke, now: () => r.e.t, recording: () => d.recording, titleOf: async () => '週の打ち合わせ', kindOf: (c) => `種類${c}`,
    askSave: async ({ name }) => { d.names.push(name); return d.save; }, askOpen: async () => d.open, fs: o.fs2 || fs, changed: () => { d.changed += 1; } });
  return { ...r, d, carry, uke: box.uke, ukeFile: box.file, text: box.text };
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
const left = (r) => fs.readdirSync(r.d.out);
/** 読む側の PC を作り、使い道の受け取り証を1つ持たせる */
async function reader(use, o = {}) {
  const r = await setup({ safe: fakeSafe({ pc: 'B' }), ...o });
  return { ...r, card: await r.text(use) };
}

// ---------------------------------------------------------------- 受け取り証
test('受け取り証: 作るとファイルに書き出され、別の PC で同じ番号に読める。書き出しをやめても残り、後から書き出せる', async () => {
  const r = await setup();
  r.d.save = path.join(r.d.out, 'u.natsu-uke');
  const a = await r.carry.makeCard({ use: 'desk', name: ' 相談窓口 ' });
  assert.deepStrictEqual([a.ok, a.file, a.card.name], [true, 'u.natsu-uke', '相談窓口']);
  assert.strictEqual(r.d.changed, 1);
  const b = await setup();
  b.d.open = r.d.save;
  const got = await b.carry.pickCard('desk');
  assert.deepStrictEqual([got.ok, got.card.no, readCard(got.text).card.pub], [true, a.card.no, a.card.pub]);
  assert.match((await b.carry.pickCard('move')).error, /新しい PC で作った/);
  r.d.save = '';
  const c = await r.carry.makeCard({ use: 'desk', name: '2人目' });
  assert.deepStrictEqual([c.ok, c.file, r.uke.cards('desk').length], [true, '', 2]);
  r.d.save = path.join(r.d.out, 'v.natsu-uke');
  assert.deepStrictEqual(await r.carry.saveCard(c.card.id), { ok: true, file: 'v.natsu-uke' });
  assert.strictEqual(readCard(fs.readFileSync(r.d.save, 'utf8')).card.no, c.card.no);
  assert.match((await r.carry.saveCard('nai')).error, /ありません/);
  assert.match((await r.carry.makeCard({ use: 'desk', name: ' ' })).error, /名前/);
  assert.match((await r.carry.makeCard()).error, /名前/);
  r.d.save = path.join(r.d.out, 'nai', 'v.natsu-uke');
  assert.match((await r.carry.makeCard({ use: 'desk', name: '3人目' })).error, /作りましたが/);
});

test('受け取り証: PC を替える時の物は1つだけ作り、2度目は同じ物を書き出す', async () => {
  const r = await setup();
  const [a, b] = [await r.carry.makeCard({ use: 'move' }), await r.carry.makeCard({ use: 'move' })];
  assert.deepStrictEqual([a.ok, a.card.no === b.card.no, r.uke.cards().length], [true, true, 1]);
});

test('受け取り証: 選ぶのをやめた・別のファイル・大きすぎる・無いファイル', async () => {
  const r = await setup();
  assert.deepStrictEqual(await r.carry.pickCard('desk'), { ok: false, error: '' });
  r.d.open = path.join(r.d.out, 'z');
  assert.match((await r.carry.pickCard('desk')).error, /読めません/);
  fs.writeFileSync(r.d.open, 'x');
  assert.match((await r.carry.pickCard('desk')).error, /受け取り証のファイルではありません/);
  fs.writeFileSync(r.d.open, `${await r.text('desk')}${' '.repeat(5000)}`);
  assert.match((await r.carry.pickCard('desk')).error, /受け取り証のファイルではありません/);
});

// ---------------------------------------------------------------- 相談用のファイル
test('相談用のファイル: 選んだ所だけが入り、縮めた範囲の外の文と音声は入らず、元の範囲が残る。窓口の PC で開いて聞ける', async () => {
  const r = await setup();
  const id = await met(r);
  const [ai, hand] = r.flow.results()[0].marks;
  const before = JSON.stringify(r.flow.results());
  const w = await reader('desk');
  const x = await r.carry.pack({ id, picks: [{ markId: ai.id, before: MIN, after: 0 }], note: '一言', cards: [w.card] });
  assert.deepStrictEqual(x, { ok: true, files: ['x.natsu'], bad: 0 });
  assert.ok(!r.d.names[0].includes('ハラスメント'), '名前から中身が分からない');
  assert.deepStrictEqual(left(r), ['x.natsu']);
  const raw = fs.readFileSync(r.d.save);
  for (const t of ['頭が悪い', '週の打ち合わせ', '一言', '相談窓口', 'RIFF']) assert.ok(!raw.includes(t), t);
  w.d.open = r.d.save;
  const v = await w.carry.caseOpen();
  assert.deepStrictEqual([v.ok, v.file, v.note, v.madeAt, v.items.length, v.terms], [true, 'x.natsu', '一言', r.e.t, 1, P.TERMS]);
  const [i] = v.items;
  assert.deepStrictEqual([i.title, i.by, i.kind, i.from, i.to, i.fullFrom, i.fullTo, i.cut, i.audio], ['週の打ち合わせ', 'ai', '種類P2', 19 * MIN, 20.5 * MIN, 15 * MIN, 25 * MIN, true, true]);
  assert.deepStrictEqual(i.lines.map((l) => l.text), ['頭が悪いのか']);
  const p = await w.carry.casePlay(0);
  assert.deepStrictEqual([p.ok, p.from, p.to, p.wav.length], [true, 19 * MIN, 20.5 * MIN, 44 + 90 * 16000 * 4]);
  assert.strictEqual(JSON.stringify(r.flow.results()), before);
  assert.deepStrictEqual(w.store.list() || [], [], '開いた中身を PC に書かない');
  await r.carry.pack({ id, picks: [{ markId: hand.id }, { markId: ai.id }], cards: [w.card] });
  assert.deepStrictEqual((await w.carry.caseOpen()).items.map((k) => [k.by, k.kind, k.cut]), [['ai', '種類P2', false], ['hand', '', false]]);
  assert.strictEqual((await w.carry.casePlay(1)).from, 25 * MIN);
});

test('相談用のファイル: 選んでいない・受け取り証が違う・録音中・やめた・書けない時は作らず、書きかけも残さない', async () => {
  const r = await setup();
  const id = await met(r);
  const picks = r.flow.results()[0].marks.map((m) => ({ markId: m.id }));
  const w = await reader('desk');
  const cards = [w.card];
  assert.match((await r.carry.pack({ id, picks: [], cards })).error, /入れる所を選んで/);
  assert.match((await r.carry.pack({ id, picks: [{ markId: 'zz' }], cards })).error, /入れる所を選んで/);
  assert.match((await r.carry.pack()).error, /入れる所を選んで/);
  assert.match((await r.carry.pack({ id, picks })).error, /受け取り証を選んで/);
  assert.match((await r.carry.pack({ id, picks, cards: ['x'] })).error, /受け取り証を選んで/);
  assert.match((await r.carry.pack({ id, picks, cards: [await w.text('move')] })).error, /PC を替える時の受け取り証/);
  assert.match((await r.carry.pack({ id, picks, cards: Array(6).fill(w.card) })).error, /5 つまで/);
  const weak = JSON.stringify({ ...JSON.parse(w.card), pub: Buffer.alloc(32).toString('base64') });
  assert.strictEqual((await r.carry.pack({ id, picks, cards: [w.card, weak] })).ok, false);
  r.d.recording = true;
  assert.match((await r.carry.pack({ id, picks, cards })).error, /録音中/);
  Object.assign(r.d, { recording: false, save: '' });
  assert.deepStrictEqual(await r.carry.pack({ id, picks, cards }), { ok: false, error: '' });
  r.d.save = path.join(r.d.out, 'nai', 'x');
  assert.match((await r.carry.pack({ id, picks, cards })).error, /書けません/);
  assert.deepStrictEqual(left(r), []);
});

test('相談用のファイル: 途切れた音声の数を、作った人にも、開く人にも伝える', async () => {
  const r = await setup();
  const id = await met(r);
  const w = await reader('desk');
  const { readSeg } = r.store;
  r.store.readSeg = (i, n) => (n === 20 ? { ok: false, code: 'EBUSY' } : readSeg(i, n));
  assert.strictEqual((await r.carry.pack({ id, picks: [{ markId: r.flow.results()[0].marks[0].id }], cards: [w.card] })).bad, 1);
  w.d.open = r.d.save;
  assert.strictEqual((await w.carry.caseOpen()).items[0].bad, 1);
});

test('窓口の人: 宛先でない・切れた・移すファイル・別のファイルは、訳を言って開かない。閉じた後・録音中・やめた受け取り証では聞けない', async () => {
  const r = await setup();
  const id = await met(r);
  const w = await reader('desk');
  await r.carry.pack({ id, picks: [{ markId: r.flow.results()[0].marks[0].id }], cards: [w.card] });
  const other = await reader('desk');
  other.d.open = r.d.save;
  assert.match((await other.carry.caseOpen()).error, /この PC の受け取り証で作ったファイルではありません/);
  assert.deepStrictEqual(await w.carry.caseOpen(), { ok: false, error: '' });
  w.d.open = r.d.save;
  assert.strictEqual((await w.carry.caseOpen()).ok, true);
  w.d.recording = true;
  assert.match((await w.carry.casePlay(0)).error, /録音中/);
  assert.match((await w.carry.caseOpen()).error, /録音中/);
  w.d.recording = false;
  for (const n of [1, -1, 'x', undefined]) assert.strictEqual((await w.carry.casePlay(n)).ok, false);
  assert.strictEqual((await w.carry.casePlay(0)).ok, true);
  w.carry.caseClose();
  assert.strictEqual((await w.carry.casePlay(0)).ok, false);
  await w.carry.caseOpen();
  await w.carry.dropCard(w.uke.cards('desk')[0].id);
  assert.strictEqual((await w.carry.casePlay(0)).ok, false);
  assert.match((await w.carry.caseOpen()).error, /この PC の受け取り証で作ったファイルではありません/);
  const cut = path.join(w.d.out, 'cut');
  fs.writeFileSync(cut, fs.readFileSync(r.d.save).subarray(0, -40));
  const w2 = await reader('desk');
  await r.carry.pack({ id, picks: [{ markId: r.flow.results()[0].marks[0].id }], cards: [w2.card] });
  fs.writeFileSync(cut, fs.readFileSync(r.d.save).subarray(0, -40));
  w2.d.open = cut;
  assert.match((await w2.carry.caseOpen()).error, /途中で切れ/);
  assert.strictEqual((await w2.carry.casePlay(0)).ok, false);
  fs.writeFileSync(cut, await oldMove([]));
  assert.match((await w2.carry.caseOpen()).error, /PC を替える時のファイル/);
  fs.writeFileSync(cut, 'こんにちは');
  assert.match((await w2.carry.caseOpen()).error, /相談用のファイルではありません/);
  w2.d.open = path.join(w2.d.out, 'nai');
  assert.match((await w2.carry.caseOpen()).error, /読めません/);
});

test('窓口の人: だれでも作れるファイルなので、形・件数・音声の大きさがおかしければ開かない', async () => {
  const w = await reader('desk');
  const good = { t: 'item', title: '題', startedAt: 1, by: 'hand', kind: '', atMs: 0, from: 0, to: 1000, fullFrom: 0, fullTo: 1000, cut: false, bad: 0, lines: [{ atMs: 0, src: 'mic', text: 'あ' }] };   // 利用者が付け直した題名（D77）
  const head = { t: 'head', madeAt: 1, note: '', items: 1 };
  w.d.open = path.join(w.d.out, 'f');
  const tryOpen = async (rows) => {
    const parts = [];
    const p = await P.writer({ cards: [readCard(w.card).card], use: 'desk', write: async (b) => { parts.push(b); } });
    for (const [h, b] of rows) await p.put(h, b);
    await p.close();
    fs.writeFileSync(w.d.open, Buffer.concat(parts));
    return w.carry.caseOpen();
  };
  const ok = await tryOpen([[head], [{ ...good, extra: 'x' }]]);
  assert.deepStrictEqual([ok.ok, ok.items[0].audio, 'extra' in ok.items[0]], [true, false, false]);
  assert.match((await w.carry.casePlay(0)).error, /再生できません/);
  const bads = [[], [[head]], [[good]], [[good], [head]], [[head], [head], [good]], [[{ ...head, items: 2 }], [good]], [[{ ...head, note: 3 }], [good]], [[{ ...head, madeAt: 'x' }], [good]], [[head], [good, Buffer.from('RIFF')]], [[head], [good], [{ t: 'zz' }]]];
  for (const o of [{ title: 1 }, { startedAt: 'x' }, { by: 'x' }, { kind: null }, { atMs: -1 }, { to: 0 }, { to: 3600 * 1000 }, { bad: -1 }, { lines: 'x' }, { lines: [null] }, { lines: [{ atMs: 0, src: 'mic', text: 5 }] }, { lines: [{ atMs: 'x', src: '', text: '' }] }]) bads.push([[head], [{ ...good, ...o }]]);
  for (const rows of bads) assert.match((await tryOpen(rows)).error || '', /途中で切れ/, JSON.stringify(rows));
});

// ---------------------------------------------------------------- PC を替える時
const moved = async (o) => {
  const a = await setup(o);
  const id = await met(a);
  a.d.save = path.join(a.d.out, 'm.natsu-hc');
  const b = await reader('move');
  b.d.open = a.d.save;
  return { a, b, id };
};

test('PC を替える: 別の鍵の PC で、候補・文・音声が同じに読める。読み込めたら、移し替えの受け取り証は消える', async () => {
  const { a, b, id } = await moved();
  const x = await a.carry.moveOut(b.card);
  assert.deepStrictEqual([x.ok, x.files, x.left, x.keys], [true, ['m.natsu-hc'], 0, 0]);
  assert.deepStrictEqual(left(a), ['m.natsu-hc']);
  assert.ok(!fs.readFileSync(a.d.save).includes(Buffer.from('頭が悪い')));
  assert.deepStrictEqual(await b.carry.moveIn(), { ok: true, added: 1, same: 0, keys: [] });
  assert.strictEqual(b.d.changed, 1);
  const pick = (r) => r.flow.results().map(({ marks, startedAt, endMs, state }) => ({ marks, startedAt, endMs, state }));
  assert.deepStrictEqual(pick(b), pick(a));
  const n = a.store.numbers(id);
  assert.ok(n.length > 0);
  assert.deepStrictEqual(b.store.numbers(id), n);
  assert.ok(b.store.readSeg(id, n[0]).wav.equals(a.store.readSeg(id, n[0]).wav));
  assert.strictEqual(b.uke.has(), false);
  assert.match((await b.carry.moveIn()).error, /読み込みが済んだ受け取り証/);
  // もうある会議には触らない
  await b.flow.drop(id, b.flow.results()[0].marks[0].id);
  const kept = JSON.stringify(b.flow.results());
  await a.carry.moveOut(await b.text('move'));
  assert.deepStrictEqual(await b.carry.moveIn(), { ok: true, added: 0, same: 1, keys: [] });
  assert.strictEqual(JSON.stringify(b.flow.results()), kept);
});

test('PC を替える: 窓口の人の鍵も移り、届いていた相談用のファイルを新しい PC で開ける。音声が無くても鍵だけ移せ、音声の置き場は作らない', async () => {
  const r = await setup();
  const id = await met(r);
  const old = await reader('desk');
  await r.carry.pack({ id, picks: [{ markId: r.flow.results()[0].marks[0].id }], cards: [old.card] });
  const next = await setup({ safe: fakeSafe({ pc: 'C' }), ready: false });
  old.d.save = path.join(old.d.out, 'm.natsu-hc');
  assert.strictEqual((await old.carry.moveOut(await next.text('move'))).keys, 1);
  next.d.open = old.d.save;
  const got = await next.carry.moveIn();
  // 0.22.7（計画 docs/plans/2026-12-27-0.22.7.md の決めたこと 4）で意図して変えた: 数でなく、入った受け取り証を返す（番号を前の PC と見比べる）
  assert.deepStrictEqual([got.ok, got.added, got.same, got.keys.map((c) => c.no)], [true, 0, 0, old.uke.cards().map((c) => c.no)]);
  assert.ok(!JSON.stringify(got).includes('priv'), '開ける鍵を画面へ渡さない');
  assert.strictEqual(fs.existsSync(next.root), false);
  next.d.open = r.d.save;
  assert.strictEqual((await next.carry.caseOpen()).ok, true);
  assert.deepStrictEqual(next.uke.cards().map((c) => c.no), old.uke.cards().map((c) => c.no));
});

test('PC を替える: 受け取り証が無い・窓口の物・この PC の物・残した物が無い・やめた・書けない時は作らない', async () => {
  const r = await setup();
  const w = await reader('move');
  assert.match((await r.carry.moveOut(w.card)).error, /ありません/);
  await met(r);
  assert.match((await r.carry.moveOut()).error, /選んで/);
  assert.match((await r.carry.moveOut(await w.text('desk'))).error, /相談を受ける人の受け取り証/);
  assert.match((await r.carry.moveOut(await r.text('move'))).error, /この PC で作った/);
  r.d.save = '';
  assert.deepStrictEqual(await r.carry.moveOut(w.card), { ok: false, error: '' });
  r.d.save = path.join(r.d.out, 'nai', 'm.natsu-hc');
  assert.match((await r.carry.moveOut(w.card)).error, /書けません/);
  r.d.save = path.join(r.d.out, 'm.natsu-hc');
  const { readSeg } = r.store;
  r.store.readSeg = () => { throw new Error('ENOSPC'); };
  assert.match((await r.carry.moveOut(w.card)).error, /書けません/);
  assert.deepStrictEqual(left(r), [], '途中でだめなら、書きかけを残さない');
  r.store.readSeg = readSeg;
  assert.deepStrictEqual(await r.carry.moveIn(), { ok: false, error: '' });
});

test('PC を替える: 切れたファイルでは何も足さない。書き込みの途中で止まったら、受け取り証は残り、もう一度読み込めば続きが入る', async () => {
  const { a, b, id } = await moved();
  await a.carry.moveOut(b.card);
  const cut = path.join(a.d.out, 'cut.natsu-hc');
  fs.writeFileSync(cut, fs.readFileSync(a.d.save).subarray(0, -40));
  b.d.open = cut;
  assert.match((await b.carry.moveIn()).error, /途中で切れ/);
  assert.deepStrictEqual(b.store.list(), []);
  b.d.open = a.d.save;
  const put = b.store.putSeg;
  let n = 0;
  b.store.putSeg = async (...q) => { n += 1; return n > 3 ? { ok: false, code: 'ENOSPC' } : put(...q); };
  assert.match((await b.carry.moveIn()).error, /もう一度読み込んで/);
  assert.strictEqual(b.store.readMeta(id).ok, false, 'そろっていない会議を、そろった物と見せない');
  b.store.putSeg = put;
  assert.deepStrictEqual(await b.carry.moveIn(), { ok: true, added: 1, same: 0, keys: [] });
  assert.deepStrictEqual(b.store.numbers(id), a.store.numbers(id));
});

test('PC を替える: 読めない音声は数えて知らせる。一覧を取れない会議は、そろった物として入れない', async () => {
  const { a, b } = await moved();
  const { readSeg, numbers } = a.store;
  a.store.readSeg = (i, n) => (n === numbers(i)[0] ? { ok: false, code: 'EBUSY' } : readSeg(i, n));
  const x = await a.carry.moveOut(b.card);
  assert.deepStrictEqual([x.ok, x.left, x.bad], [true, 0, 1]);
  Object.assign(a.store, { readSeg, numbers: () => null });
  const y = await a.carry.moveOut(b.card);
  assert.deepStrictEqual([y.ok, y.left, y.bad], [true, 1, 0]);
  assert.deepStrictEqual(await b.carry.moveIn(), { ok: true, added: 0, same: 0, keys: [] });
});

test('PC を替える: 確かめた後にファイルが切れても、そろっていない会議を足したことにしない。次に読み込めば続きが入る', async () => {
  const { a, b, id } = await moved();
  await a.carry.moveOut(b.card);
  const put = b.store.putSeg;
  const all = fs.readFileSync(a.d.save);
  let n = 0;
  b.store.putSeg = async (...q) => { n += 1; if (n === 2) fs.truncateSync(a.d.save, 200000); return put(...q); };
  const r = await b.carry.moveIn();
  assert.deepStrictEqual([r.ok, b.store.readMeta(id).ok], [false, false]);
  assert.match(r.error, /途中で止まりました/);
  b.store.putSeg = put;
  fs.writeFileSync(a.d.save, all);
  assert.deepStrictEqual(await b.carry.moveIn(), { ok: true, added: 1, same: 0, keys: [] });
  assert.deepStrictEqual(b.store.numbers(id), a.store.numbers(id));
});

test('PC を替える: 形のおかしい会議・鍵と、相談用のファイルは入れず、一覧も壊さない', async () => {
  const b = await reader('move');
  b.d.open = path.join(b.d.out, 'odd');
  for (const row of [{ t: 'meta', id: 'abcdefghijklmnop', meta: { pageId: 'p1', state: 'done' } }, { t: 'uke', key: { use: 'desk' } }]) {
    const parts = [];
    const w = await P.writer({ cards: [readCard(b.card).card], use: 'move', write: async (x) => { parts.push(x); } });
    await w.put(row);
    await w.close();
    fs.writeFileSync(b.d.open, Buffer.concat(parts));
    assert.match((await b.carry.moveIn()).error, /壊れている/);
  }
  assert.deepStrictEqual([b.store.list() || [], b.flow.results(), b.uke.cards('desk')], [[], [], []]);
  const w = await reader('desk');
  const r = await setup();
  await r.carry.pack({ id: await met(r), picks: r.flow.results()[0].marks.map((m) => ({ markId: m.id })), cards: [w.card] });
  b.d.open = r.d.save;
  assert.match((await b.carry.moveIn()).error, /移すためのファイルではありません/);
});

test('前の版の移すファイル: 選んだ後に合い言葉を聞き、同じファイルを読む。違う合い言葉なら、もう一度打てる', async () => {
  const a = await setup();
  const id = await met(a);
  const rows = [[{ t: 'meta', id, meta: a.store.readMeta(id).meta }, Buffer.alloc(0)], ...a.store.numbers(id).map((n) => { const s = a.store.readSeg(id, n); return [{ t: 'seg', id, seg: s.seg }, s.wav]; })];
  const b = await setup({ safe: fakeSafe({ pc: 'B' }) });
  assert.deepStrictEqual(await b.carry.moveIn('ABCD-EFGH-JKLM-NPQR'), { ok: false, error: '' }, '選ぶ前の合い言葉は使わない');
  b.d.open = path.join(b.d.out, 'old.natsu-hc');
  fs.writeFileSync(b.d.open, await oldMove(rows));
  assert.deepStrictEqual(await b.carry.moveIn(), { ok: false, error: '', needPass: true });
  b.d.open = '';
  assert.match((await b.carry.moveIn('ABC')).error, /16 字/);
  const wrong = await b.carry.moveIn('2222-2222-2222-2222');
  assert.deepStrictEqual([/合い言葉/.test(wrong.error), wrong.needPass], [true, true]);
  assert.deepStrictEqual(await b.carry.moveIn('abcd-efgh-jklm-npqr'), { ok: true, added: 1, same: 0, keys: [] });
  assert.deepStrictEqual(b.store.numbers(id), a.store.numbers(id));
});
