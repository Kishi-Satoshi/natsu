/*
 * hc-desk.test.js — ハラスメントチェックの画面の裏側（src/hc/desk.js・audio.js。計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 9〜12）
 * 置き場と流れは本物、時計・AI・議事録は偽物（helpers/hc.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { rig, fakeSafe, ukeRig, MIN, T0 } = require('./helpers/hc');
const { silentWav } = require('../src/mainlib');
const { stitch, RATE } = require('../src/hc/audio');
const { makeHcDesk, KINDS, DAY } = require('../src/hc/desk');
const { CODES } = require('../src/hc/judge');

const tone = (sec, v) => { const b = silentWav(sec); for (let i = 44; i < b.length; i += 2) b.writeInt16LE(v, i); return b; };
const at = (wav, ms) => { const o = 44 + Math.floor((ms * RATE) / 1000) * 4; return [wav.readInt16LE(o), wav.readInt16LE(o + 2)]; };

// ---------------------------------------------------------------- 音をつなぐ
test('左にマイク、右に PC の音。途切れた所は無音、範囲の外は切り、流れの分からない音は両方に入れる', () => {
  const wav = stitch({
    from: 1000, to: 7000,
    segs: [
      { atMs: 0, src: 'mic', wav: tone(2, 100) }, { atMs: 1500, src: 'loopback', wav: tone(1, 200) },
      { atMs: 4000, src: '', wav: tone(1, 300) }, { atMs: 6500, src: 'mic', wav: tone(2, 400) }, { atMs: 9000, src: 'mic', wav: tone(1, 500) },
    ],
  });
  assert.strictEqual(wav.length, 44 + 6 * RATE * 4);
  assert.deepStrictEqual([wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt32LE(40)], [2, RATE, 6 * RATE * 4]);
  assert.deepStrictEqual([100, 700, 1100, 2000, 3500, 4100, 5400, 5990].map((ms) => at(wav, ms)),
    [[100, 0], [100, 200], [0, 200], [0, 0], [300, 300], [0, 0], [0, 0], [400, 0]]);
});
test('別の速さの音は 16kHz に直し、読めない音は飛ばす', () => {
  const half = tone(2, 50); half.writeUInt32LE(8000, 24);     // 8kHz なら 4 秒
  const wav = stitch({ from: 0, to: 5000, segs: [{ atMs: 0, src: 'mic', wav: half }, { atMs: 0, src: 'loopback', wav: Buffer.from('x') }] });
  assert.deepStrictEqual([at(wav, 3900), at(wav, 4100)], [[50, 0], [0, 0]]);
});

// ---------------------------------------------------------------- 画面の裏側
const LINES = [{ id: 's1', atMs: 0, text: '始めます', src: 'mic' }, { id: 's20', atMs: 20 * MIN, text: '頭が悪いのか', src: 'loopback' }, { id: 's30', atMs: 30 * MIN, text: '終わります', src: 'mic' }];
async function desk(o = {}) {
  const r = await rig(o);
  const d = { saved: [], on: false, ai: 'claude', claude: '', recording: false, asks: [], answer: 0, notices: [], changed: 0 };
  const box = ukeRig({ safe: r.safe });
  const view = makeHcDesk({
    store: r.store, flow: r.flow, uke: box.uke, used: () => fs.existsSync(r.root), now: () => r.e.t,
    allowed: () => r.e.allowed, stopped: () => r.e.stopped === true, isOn: () => d.on, saveOn: (v) => { if (d.stuck) return false; d.on = v; r.e.on = v; d.saved.push(v); return true; },
    ai: () => d.ai, checkClaude: async () => d.claude, recording: () => d.recording,
    titleOf: async () => '週の打ち合わせ', notify: (t) => d.notices.push(t), changed: () => { d.changed += 1; },
  });
  return { ...r, d, view, uke: box.uke };
}
// 35 分の会議。20 分の所に候補が1つ
async function met(r, { reply = '{"items":[{"n":2,"code":"P2"}]}', to = 35, wav = tone(1, 9) } = {}) {
  r.e.lines = LINES;
  const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t });
  for (let m = 0; m < to; m += 1) r.flow.segment(id, { n: m + 1, atMs: m * MIN, durationMs: MIN, src: 'mic', wall: r.e.t + m * MIN }, wav);
  await r.flow.end(id, { endMs: to * MIN });
  r.reply = reply;
  await r.flow.sweep();
  return id;
}
const says = (text) => () => ({ ok: true, text });
const FOUND = says('{"items":[{"n":2,"code":"P2"}]}');

test('使えない版で何も残っていなければ、画面に何も出さず、置き場も作らない。残っていれば、使えなくなった後も結果は見られる', async () => {
  const r = await desk({ ready: false, env: { allowed: false } });
  assert.deepStrictEqual(r.view.status(), { show: false, allowed: false, on: false, full: false, aiNote: '', pages: [] });
  assert.strictEqual(fs.existsSync(r.root), false);
  assert.strictEqual((await r.view.setOn(true)).ok, false);
  const s = await desk({ answer: FOUND });
  await met(s);
  s.e.allowed = false;
  assert.deepStrictEqual(s.view.status(), { show: true, allowed: false, on: false, full: false, aiNote: '', pages: ['p1'] });
  assert.strictEqual((await s.view.list()).rows.length, 1);
});

test('オンにする: 暗号が使えなければオンにならない。AI が使えなければ、オンにした上で知らせる', async () => {
  const none = await desk({ safe: fakeSafe({ avail: false }), ready: false });
  const x = await none.view.setOn(true);
  assert.deepStrictEqual([x.ok, none.d.saved, /暗号/.test(x.error), x.newKey], [false, [false], true, false]);
  const ok = await desk();
  assert.deepStrictEqual(await ok.view.setOn(true), { ok: true, warn: '' });
  ok.d.claude = 'Claude Code にログインしていません。';
  assert.match((await ok.view.setOn(true)).warn, /ログインしていません。.*録音.*残/);
  Object.assign(ok.d, { claude: '', ai: 'codex' });
  assert.match((await ok.view.setOn(true)).warn, /Claude/);
  assert.strictEqual((await ok.view.setOn(false)).ok, true);
  assert.deepStrictEqual(ok.d.saved, [true, true, true, false]);
  ok.d.stuck = true;
  assert.strictEqual((await ok.view.setOn(true)).ok, false);
});

test('鍵を開けない時は、オンにならず［新しく始める］を出せる。押しても古い音声は消えない', async () => {
  const r = await desk({ answer: FOUND });
  await met(r);
  const s = await desk({ root: r.root, safe: fakeSafe({ pc: 'B' }), ready: false });
  const x = await s.view.setOn(true);
  assert.deepStrictEqual([x.ok, x.newKey, s.d.saved], [false, true, []]);
  assert.deepStrictEqual(await s.view.newKey(), { ok: true });
  assert.strictEqual((await s.view.setOn(true)).ok, true);
  await s.flow.sweep();
  const { rows } = await s.view.list();
  assert.deepStrictEqual([rows.length, rows[0].state, /開けません/.test(rows[0].line)], [1, 'locked', true]);
  assert.deepStrictEqual(await s.view.drop(rows[0].id), { ok: true });
  assert.deepStrictEqual((await s.view.list()).rows, []);
});

test('一覧: 題名・種類の言い方・前後の文・残している量が出て、認定の言い方と点数は無い', async () => {
  const r = await desk({ answer: FOUND });
  const id = await met(r);
  const l = await r.view.list();
  const row = l.rows[0];
  assert.deepStrictEqual([row.id, row.title, row.state, row.unseen], [id, '週の打ち合わせ', 'done', true]);
  assert.strictEqual(row.line, '気になる所 1 か所・まだ見ていません');
  assert.deepStrictEqual([l.spots, l.meetings, l.oldest, l.big, l.review], [1, 1, T0, false, false]);
  assert.ok(l.bytes > 0);
  const m = row.marks[0];
  assert.deepStrictEqual([m.atMs, m.kind, m.audio, m.src], [20 * MIN, KINDS.P2, true, 'loopback']);
  assert.ok(m.lines.some((x) => x.text === '頭が悪いのか'));
  r.view.seen(id);
  assert.strictEqual((await r.view.list()).rows[0].line, '気になる所 1 か所');
  assert.deepStrictEqual(Object.keys(KINDS).sort(), [...CODES].sort());
  for (const t of Object.values(KINDS)) assert.match(t, /かもしれません$/);
});

test('一覧の字: 無い時・読めない時・一部だけ・手で残した所だけ・理由ごと', async () => {
  const none = await desk(); await met(none);
  assert.strictEqual((await none.view.list()).rows[0].line, '見つけられませんでした。無かったという意味ではありません');
  const off = await desk(); off.d.on = true;
  const id = off.flow.start({ pageId: 'p1', startedAt: T0 });
  off.flow.segment(id, { n: 1, atMs: 0, durationMs: MIN, src: 'mic', wall: T0 }, tone(1, 1));
  off.flow.setMode(id, { to: 'rolling', why: 'local', atMs: 5 * MIN });
  await off.flow.end(id, { endMs: 60 * MIN });
  assert.match((await off.view.list()).rows[0].line, /オフラインモード.*調べていません.*録音は残っています（1 時間）/);
  const hand = await desk({ env: { ai: 'codex' } });
  const h = hand.flow.start({ pageId: 'p1', startedAt: T0 });
  hand.flow.segment(h, { n: 1, atMs: 0, durationMs: MIN, src: 'mic', wall: T0 }, tone(1, 1));
  await hand.flow.mark(h, 30000);
  await hand.flow.end(h, { endMs: MIN });
  assert.strictEqual((await hand.view.list()).rows[0].line, '手で残した所だけを残しています（1 か所）');
  const part = await desk({ answer: FOUND, env: { pending: { auto: 0, held: 1 } } }); await met(part);
  const p = (await part.view.list()).rows[0];
  assert.deepStrictEqual([p.notes, p.canRetry, p.rest], [['調べられなかった所があります。'], true, true]);
});

test('再生: 候補の前後 5 分と、丸ごと残った録音の 10 分ずつ。平文のファイルはできず、録音中は断る', async () => {
  const r = await desk({ answer: FOUND, env: { pending: { auto: 0, held: 1 } } });
  const id = await met(r, { wav: tone(60, 9) });
  const p = await r.view.play({ id, from: 15 * MIN, to: 25 * MIN });
  assert.deepStrictEqual([p.ok, p.from, p.to, p.wav.length], [true, 15 * MIN, 25 * MIN, 44 + 600 * RATE * 4]);
  assert.deepStrictEqual(at(Buffer.from(p.wav), 1000), [9, 0]);
  assert.strictEqual((await r.view.play({ id, from: 30 * MIN, to: 99 * MIN })).to, 35 * MIN);
  assert.strictEqual((await r.view.play({ id, from: 0, to: 35 * MIN })).to, 10 * MIN);          // 1回は 10 分まで
  assert.strictEqual((await r.view.play({ id, from: 'x', to: 1 })).ok, false);
  assert.strictEqual((await r.view.play({ id: '../..', from: 0, to: 1 })).ok, false);
  const names = fs.readdirSync(path.join(r.root, id));
  assert.ok(names.every((n) => /\.hc$|^hold\.json$/.test(n)), names.join());
  r.d.recording = true;
  const no = await r.view.play({ id, from: 0, to: MIN });
  assert.deepStrictEqual([no.ok, /録音中/.test(no.error)], [false, true]);
});

test('聞きながら残す・残りを消す・1つ消す・会議ごと・全部', async () => {
  const r = await desk({ answer: FOUND, env: { pending: { auto: 0, held: 1 } } });
  const id = await met(r);
  assert.deepStrictEqual(await r.view.markAt({ id, atMs: 2 * MIN }), { ok: true });
  assert.strictEqual((await r.view.list()).spots, 2);
  const before = r.store.numbers(id).length;
  assert.deepStrictEqual(await r.view.shrink(id), { ok: true });
  assert.ok(r.store.numbers(id).length < before);
  const [first] = (await r.view.list()).rows[0].marks;
  assert.deepStrictEqual(await r.view.dropMark({ id, markId: first.id }), { ok: true });
  assert.strictEqual((await r.view.list()).spots, 1);
  await met(r);
  const live = r.flow.start({ pageId: 'p3', startedAt: T0 });
  await r.flow.flush(live);
  assert.deepStrictEqual(await r.view.drop(live), { ok: false, error: '消せませんでした。録音が終わってから、もう一度押してください。' });
  assert.deepStrictEqual(await r.view.dropAll(), { ok: true });
  assert.deepStrictEqual([(await r.view.list()).rows, r.store.list()], [[], [live]]);                // 録音中の会議は消さない
});

test('もう一度調べる: すぐ返り、終わったら画面へ合図する。オフの時は訳を返す', async () => {
  const r = await desk({ answer: () => ({ ok: false, code: 'bad-reply' }) });
  const id = await met(r);
  for (let i = 0; i < 3; i += 1) { r.e.t += 16 * MIN; await r.flow.sweep(); }
  assert.strictEqual((await r.view.list()).rows[0].canRetry, true);
  r.d.on = true;
  assert.deepStrictEqual(await r.view.retry(id), { ok: true });
  assert.match((await r.view.list()).rows[0].line, /調べています/);
  await new Promise((ok) => { setTimeout(ok, 50); });
  assert.ok(r.d.changed > 0);
  for (let i = 0; i < 3; i += 1) { r.e.t += 16 * MIN; await r.flow.sweep(); }
  r.d.on = false;
  assert.match((await r.view.retry(id)).error, /オンにしてから/);
});

test('知らせ: 機能の名前も件数も無い。録音中は出さず、終わってから1回だけ出す', async () => {
  const r = await desk();
  r.d.recording = true;
  r.view.tell('found'); r.view.tell('unread');
  await r.view.afterSweep();
  assert.deepStrictEqual(r.d.notices, []);
  r.d.recording = false;
  await r.view.afterSweep(); await r.view.afterSweep();
  assert.deepStrictEqual(r.d.notices, ['確かめていない項目があります。']);
});

test('会議の結果が変わった時だけ、画面へ合図する', async () => {
  const r = await desk();
  await r.view.afterSweep(); const none = r.d.changed;
  await met(r); await r.view.afterSweep(); await r.view.afterSweep();
  assert.deepStrictEqual([none, r.d.changed], [0, 1]);
});

test('字は、残っている音声に合わせる。全部消した・候補を全部消した・消しても録音が残る', async () => {
  const r = await desk({ answer: () => ({ ok: false, code: 'bad-reply' }) }); const id = await met(r);
  for (let i = 0; i < 4; i += 1) { r.e.t += 16 * MIN; await r.flow.sweep(); }
  assert.match((await r.view.list()).rows[0].line, /録音は残っています（35 分）/);
  await r.view.markAt({ id, atMs: 2 * MIN });
  await r.view.shrink(id);
  assert.match((await r.view.list()).rows[0].line, /調べられませんでした。残した所の音声だけがあります/);
  await r.view.dropMark({ id, markId: (await r.view.list()).rows[0].marks[0].id });
  assert.strictEqual((await r.view.list()).rows[0].line, '調べられませんでした。音声は残っていません');
  const s = await desk({ answer: FOUND }); const b = await met(s);
  const [row] = (await s.view.list()).rows; assert.strictEqual(row.holds, false);
  await s.view.dropMark({ id: b, markId: row.marks[0].id });
  assert.strictEqual((await s.view.list()).rows[0].line, '挙がった所は、すべて消しました');
  const part = await desk({ answer: FOUND, env: { pending: { auto: 0, held: 1 } } }); await met(part);
  assert.strictEqual((await part.view.list()).rows[0].holds, true);
});

test('90 日より古い物: 知らせは 90 日に1回。画面で「このまま残す」を押すと、次の 90 日は聞かない。何も消えない', async () => {
  const r = await desk({ answer: FOUND });
  const id = await met(r);
  r.view.seen(id);
  r.e.t = T0 + 89 * DAY;
  await r.view.afterSweep();
  assert.deepStrictEqual([(await r.view.list()).review, r.d.notices], [false, []]);
  r.e.t = T0 + 91 * DAY;
  await r.view.afterSweep(); await r.view.afterSweep();
  assert.deepStrictEqual([(await r.view.list()).review, r.d.notices.length], [true, 1]);
  assert.ok(!/ハラス|チェック|\d/.test(r.d.notices[0]), r.d.notices[0]);
  r.view.reviewed();
  assert.strictEqual((await r.view.list()).review, false);
  r.e.t = T0 + 182 * DAY;
  await r.view.afterSweep();
  assert.deepStrictEqual([(await r.view.list()).review, r.d.notices.length, r.store.list()], [true, 2, [id]]);
});

test('会議の半分を超えて残る時は、選んで消すよう出す', async () => {
  const many = { ok: true, text: JSON.stringify({ items: [{ n: 1, code: 'P2' }, { n: 2, code: 'P1' }, { n: 3, code: 'P5' }] }) };
  const r = await desk({ answer: () => many }); await met(r);
  assert.ok((await r.view.list()).rows[0].notes.some((t) => /多く残っています/.test(t)));
});

// ---------------------------------------------------------------- オンにする時（計画 docs/plans/2026-12-24-hc-default-on.md・2026-12-25-hc-notice.md）
test('暗号にできない PC では、訳を返してオフのままにする。鍵を失った時はオフにしない', async () => {
  const a = await desk({ safe: fakeSafe({ avail: false }), ready: false });
  const r = await a.view.setOn(true);
  assert.deepStrictEqual([r.ok, r.newKey, a.d.saved], [false, false, [false]]);
  assert.match(r.error, /暗号/);
  const b = await desk({ ready: false }); b.store.ready = async () => ({ ok: false, code: 'lost' });
  const lost = await b.view.setOn(true);
  assert.deepStrictEqual([lost.ok, lost.newKey, b.d.saved], [false, true, []]);
});
test('鍵を待つ間にオフにしたら、後からオンに戻さない', async () => {
  const r = await desk(); let go;
  r.store.ready = () => new Promise((ok) => { go = ok; });
  const on = r.view.setOn(true); await r.view.setOn(false); go({ ok: true });
  assert.deepStrictEqual([(await on).ok, r.d.saved, r.d.on], [false, [false], false]);
});
test('容量を読めない時は、知らせの覚えを変えない（直った後に、もう一度知らせない）', async () => {
  const r = await desk(); await met(r);
  let size = 3 * 1024 ** 3; r.store.usage = () => size;
  await r.view.afterSweep(); size = null; await r.view.afterSweep(); size = 3 * 1024 ** 3; await r.view.afterSweep();
  assert.strictEqual(r.d.notices.filter((t) => /増えています/.test(t)).length, 1);
});
test('注意事項を出す時は、要約の AI が Claude でない人に、その場で言う。全部残すかは、AI でも変わる', async () => {
  const r = await desk();
  assert.deepStrictEqual([r.view.status().aiNote, r.view.status().full], ['', false]);
  r.d.ai = 'codex';
  assert.match(r.view.status().aiNote, /Claude を選んでいる会議だけ/);
  r.d.on = true; assert.strictEqual(r.view.status().full, false);
  r.d.ai = 'claude'; assert.strictEqual(r.view.status().full, true);
  r.e.allowed = false; assert.deepStrictEqual([r.view.status().aiNote, r.view.status().full], ['', false]);
});
test('残した音声が 2GB を超えたら1回だけ知らせ、減ってからまた超えたらもう1回。録音中は出さず、機能の名前も言わない', async () => {
  const r = await desk(); await met(r);
  let size = 1; const real = r.store.usage; r.store.usage = () => size;
  const count = () => r.d.notices.filter((t) => /増えています/.test(t)).length;
  await r.view.afterSweep(); assert.strictEqual(count(), 0);
  size = 3 * 1024 ** 3; r.d.recording = true; await r.view.afterSweep(); assert.strictEqual(count(), 0);
  r.d.recording = false; await r.view.afterSweep(); await r.view.afterSweep(); assert.strictEqual(count(), 1);
  size = 1; await r.view.afterSweep(); size = 3 * 1024 ** 3; await r.view.afterSweep(); assert.strictEqual(count(), 2);
  assert.ok(!r.d.notices.some((t) => /ハラスメント/.test(t)));
  r.store.usage = real;
});

test('手で残した所は、AI が挙げた「気になる所」に数えない', async () => {
  const line = async (reply) => {
    const r = await desk({ answer: says(reply) }); r.e.lines = LINES;
    const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t });
    for (let m = 0; m < 35; m += 1) r.flow.segment(id, { n: m + 1, atMs: m * MIN, durationMs: MIN, src: 'mic', wall: r.e.t + m * MIN }, tone(1, 9));
    await r.flow.mark(id, 5 * MIN);
    await r.flow.end(id, { endMs: 35 * MIN }); await r.flow.sweep(); await r.flow.sweep();
    return (await r.view.list()).rows[0].line;
  };
  assert.strictEqual(await line('{"items":[{"n":2,"code":"P2"}]}'), '気になる所 1 か所・手で残した所 1 か所・まだ見ていません');
  assert.strictEqual(await line('{"items":[]}'), '見つけられませんでした。無かったという意味ではありません。手で残した所 1 か所');
});

test('中継が止めた時: 待っている会議も調べず、AI を呼ばない。調べ直しも断り、録音は残る。戻れば調べ直せる', async () => {
  const r = await desk({ answer: FOUND }); r.d.on = true; r.e.stopped = true;
  const id = await met(r);
  assert.strictEqual(r.asked.length, 0);
  r.e.allowed = false;
  const [row] = (await r.view.list()).rows;
  assert.deepStrictEqual([row.state, row.canRetry, /いまは止めているので、調べていません。.*録音は残っています/.test(row.line)], ['unread', true, true]);
  assert.deepStrictEqual(await r.view.retry(id), { ok: false, error: 'この機能は、いま止めています。' });
  assert.strictEqual((await r.view.setOn(true)).error, 'この機能は、いま止めています。');
  r.e.stopped = false;
  assert.match((await r.view.retry(id)).error, /ログインして/);
  r.e.allowed = true;
  assert.deepStrictEqual(await r.view.retry(id), { ok: true });
});

test('受け取り証を持つ人には、止めた後・ログアウトの間も項目を出す。すべて削除しても受け取り証は残り、やめると項目ごと消える', async () => {
  const r = await desk();
  Object.assign(r.e, { allowed: false, on: false });
  assert.strictEqual(r.view.status().show, false);
  assert.deepStrictEqual([(await r.view.list()).cards, (await r.view.list()).moveCards], [[], []]);
  await r.uke.make({ use: 'desk', name: '相談窓口' });
  assert.strictEqual(r.view.status().show, true);
  assert.strictEqual((await r.view.dropAll()).ok, true);
  const [card] = (await r.view.list()).cards;
  assert.deepStrictEqual([card.name, 'priv' in card], ['相談窓口', false]);
  await r.view.dropCard(card.id);
  assert.strictEqual(r.view.status().show, false);
});
