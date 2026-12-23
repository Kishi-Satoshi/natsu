/*
 * hc-flow.test.js — ハラスメントチェックの流れ（src/hc/flow.js）
 * 計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 5・6。置き場は本物、時計・空き・AI・議事録は偽物。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { faultyFs } = require('./helpers/faulty-fs');
const { holdOf } = require('../src/hc/flow');
const { rig, feed, MIN, GB, T0, WAV, fakeSafe } = require('./helpers/hc');

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const only = (r) => { const all = r.store.list(); assert.strictEqual(all.length, 1); return all[0]; };

// ---- タスク 5: 録音中

test('HC-T5: 平文の印: 境目より前の区間は、間に消してよい番号が挟まっても残す番号に入る。候補の前後も入る', () => {
  const row = (n, at) => ({ n, atMs: at * MIN, ms: MIN, src: 'mic' });
  const meta = { mode: 'rolling', startedAt: 1, fullToMs: 10 * MIN, marks: [{ atMs: 40 * MIN }], table: [row(1, 8), row(2, 10), row(3, 9), row(4, 30), row(5, 41), { n: 6, atMs: null, ms: MIN }] };
  assert.deepStrictEqual(holdOf(meta, 2), { mode: 'rolling', fullTo: 1, startedAt: 1, lastAt: 2, keep: [3, 5, 6] });
  assert.deepStrictEqual(holdOf({ ...meta, mode: 'full' }, 2).keep, []);
});

test('HC-T5: 使わない人・使えない人の会議では何も始めず、置き場も作らない', async () => {
  for (const env of [{ on: false }, { allowed: false }]) {
    const r = await rig({ env, ready: false });
    assert.strictEqual(r.flow.start({ pageId: 'p' }), '');
    r.flow.segment('', { n: 1, atMs: 0, durationMs: MIN }, WAV); await r.flow.flush('');
    assert.deepStrictEqual(await r.flow.mark('', 0), { ok: false, code: 'off' });
    assert.ok(!fs.existsSync(r.root));
  }
});

test('HC-T5: 届いた区間を順に暗号で書く。録音の道には、ディスクに触る前に返す', async () => {
  const f = faultyFs([]); const r = await rig({ fsx: f });
  const before = f.syncCalls();
  const id = r.flow.start({ pageId: 'p', startedAt: T0 });
  feed(r.flow, id, 0, 3); feed(r.flow, id, 0, 3, { src: 'loopback', n0: 4 });
  assert.strictEqual(f.syncCalls(), before, 'その場でディスクに触った');
  await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), range(1, 6));
  assert.deepStrictEqual(r.store.readSeg(id, 5).seg, { n: 5, atMs: MIN, durationMs: MIN, src: 'loopback', wall: T0 + MIN });
  assert.strictEqual(r.store.readMeta(id).meta.state, 'rec');
  assert.deepStrictEqual([r.store.hold(id).mode, r.store.hold(id).startedAt], ['full', T0]);
});

test('HC-T5: 直近だけの会議は、直近 5 分だけを持ち回り、手で残した前後 5 分は残す。終わったら直近 5 分も消える', async () => {
  for (const o of [{ localOnly: true }, { env: { ai: 'codex' } }]) {
    const r = await rig(o); const id = r.flow.start({ pageId: 'p', localOnly: o.localOnly });
    feed(r.flow, id, 0, 10); await r.flow.flush(id);
    assert.deepStrictEqual(r.store.numbers(id), range(6, 10));
    assert.deepStrictEqual(await r.flow.mark(id, 10 * MIN), { ok: true });
    feed(r.flow, id, 10, 30); await r.flow.flush(id);
    assert.deepStrictEqual(r.store.numbers(id), [...range(6, 15), ...range(26, 30)]);
    await r.flow.end(id, { endMs: 30 * MIN, pauses: [] });
    assert.deepStrictEqual(r.store.numbers(id), range(6, 15));
    const { meta } = r.store.readMeta(id);
    assert.deepStrictEqual([meta.state, meta.judge, meta.why], ['done', false, o.localOnly ? 'local' : 'ai']);
    assert.strictEqual(r.store.hold(id), null, '片付いたのに平文の印が残った');
  }
});

test('HC-T5: 手で残した所の無い直近だけの会議は、終わったら跡を残さない', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p', localOnly: true });
  feed(r.flow, id, 0, 8); await r.flow.end(id, { endMs: 8 * MIN });
  assert.deepStrictEqual(r.store.list(), []);
  assert.deepStrictEqual(fs.readdirSync(r.root).filter((n) => n.includes(id)), []);
});

test('HC-T5: 途中でオフラインモードにしても、それまでの音声が残る。境目より前に始まり、後から届いた区間も残る', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 10);
  r.flow.setMode(id, { to: 'rolling', why: 'local', atMs: 10 * MIN });
  r.flow.segment(id, { n: 11, atMs: 10 * MIN, durationMs: MIN, src: 'mic', wall: 0 }, WAV);
  r.flow.segment(id, { n: 12, atMs: 9 * MIN, durationMs: 2 * MIN, src: 'loopback', wall: 0 }, WAV);
  feed(r.flow, id, 12, 30); await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), [...range(1, 10), 12, ...range(26, 30)]);
  const h = r.store.hold(id);
  assert.ok(h.mode === 'rolling' && h.fullTo === 12, JSON.stringify(h));
  await r.flow.end(id, { endMs: 30 * MIN });
  assert.deepStrictEqual(r.store.numbers(id), [...range(1, 10), 12]);
  const { meta } = r.store.readMeta(id);
  assert.deepStrictEqual([meta.state, meta.why, meta.judge], ['unread', 'local', false]);
});

test('HC-T5: この会議の音声は残さない: 前の音声も消え、後の音声も書かない。残すを選べば、手で残した所だけが残る', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 5); await r.flow.mark(id, 4 * MIN);
  await r.flow.discard(id, false); feed(r.flow, id, 5, 8);
  assert.deepStrictEqual(await r.flow.mark(id, 7 * MIN), { ok: false, code: 'off' });
  assert.deepStrictEqual(r.store.list(), []);
  await r.flow.end(id, { endMs: 8 * MIN }); await r.flow.sweep();
  assert.deepStrictEqual([r.store.list(), r.asked.length], [[], 0]);

  const k = await rig(); const b = k.flow.start({ pageId: 'p' });
  feed(k.flow, b, 0, 20); await k.flow.mark(b, 10 * MIN);
  await k.flow.discard(b, true); feed(k.flow, b, 20, 22);
  await k.flow.end(b, { endMs: 22 * MIN }); await k.flow.sweep();
  assert.deepStrictEqual(k.store.numbers(b), range(6, 15));
  assert.deepStrictEqual([k.store.readMeta(b).meta.state, k.asked.length], ['done', 0]);
});

test('HC-T5: 空きが 2GB を切ったら直近だけに替え、取った音声は消さず、判定は続ける。1回だけ知らせる', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 10); await r.flow.flush(id);
  r.e.free = 1.9 * GB;
  feed(r.flow, id, 10, 30); await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), [...range(1, 10), ...range(26, 30)]);
  r.e.free = 100 * GB; feed(r.flow, id, 30, 32); await r.flow.flush(id);
  assert.ok(!r.store.numbers(id).includes(26), '空きが戻っても、全部残す形には戻さない');
  await r.flow.end(id, { endMs: 32 * MIN });
  const { meta } = r.store.readMeta(id);
  assert.deepStrictEqual([meta.mode, meta.judge, meta.state, meta.fullToMs], ['rolling', true, 'wait', 10 * MIN]);
  assert.deepStrictEqual(r.told.map((x) => x.kind), ['space']);
});

test('HC-T5: 空きが 500MB を切ったら何も書かず、残せなかった所として覚える。手で残した所は消さない', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 5); await r.flow.mark(id, 4 * MIN); await r.flow.flush(id);
  r.e.free = 0.4 * GB; feed(r.flow, id, 5, 7); await r.flow.end(id, { endMs: 7 * MIN });
  assert.deepStrictEqual(r.store.numbers(id), range(1, 5));
  assert.deepStrictEqual(r.store.readMeta(id).meta.noAudio, [{ atMs: 5 * MIN, ms: MIN }, { atMs: 6 * MIN, ms: MIN }]);
  assert.deepStrictEqual(r.told.map((x) => x.kind), ['lost']);
});

test('HC-T5: 書けなければ同じ音声でもう一度書く。だめなら残せなかった所にして、次の区間へ進む', async () => {
  for (const [times, left, lost] of [[1, [1, 2, 3], 0], [2, [1, 3], 1]]) {
    const r = await rig({ fsx: faultyFs([{ op: 'write', match: /[/\\]2\.hc/, code: 'EIO', times }]) });
    const id = r.flow.start({ pageId: 'p' }); feed(r.flow, id, 0, 3); await r.flow.flush(id);
    assert.deepStrictEqual(r.store.numbers(id), left);
    assert.strictEqual(r.told.length, lost);
  }
});

test('HC-T5: 書く列が 60MB を超えたら、後の分は残せなかった所にする（メモリを食い尽くさない）', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  const big = Buffer.alloc(25 * 1024 * 1024);
  for (let n = 1; n <= 4; n++) r.flow.segment(id, { n, atMs: (n - 1) * MIN, durationMs: MIN, src: 'mic', wall: 0 }, big);
  await r.flow.end(id, { endMs: 4 * MIN });
  assert.deepStrictEqual(r.store.numbers(id), [1, 2]);
  assert.strictEqual(r.store.readMeta(id).meta.noAudio.length, 2);
});

test('HC-T5: 鍵がまだ使えない間の音声は残せないが、使えるようになれば、その会議の途中からでも残す', async () => {
  const seed = await rig(); const old = seed.flow.start({ pageId: 'q' }); await seed.flow.flush(old);
  const safe = fakeSafe(); safe.down = true;
  const r = await rig({ root: seed.root, safe }); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 1); await r.flow.flush(id);
  assert.deepStrictEqual(r.told.map((x) => x.kind), ['lost']);
  safe.down = false; feed(r.flow, id, 1, 3); await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), [2, 3]);
  await r.flow.end(id, { endMs: 3 * MIN });
  assert.strictEqual(r.store.readMeta(id).meta.noAudio.length, 1);
});

test('HC-T5: 手で残した印は、平文の印を先に書く（鍵を失っても、手で残した所は片付けで消えない）', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p', localOnly: true });
  feed(r.flow, id, 0, 10); await r.flow.mark(id, 10 * MIN); feed(r.flow, id, 10, 25); await r.flow.flush(id);
  const lone = await rig({ root: r.root, safe: fakeSafe({ pc: 'B' }) });
  await lone.flow.sweep();
  assert.deepStrictEqual(lone.store.numbers(id), range(6, 15));
});

test('HC-T5: 続けて2つの会議があっても混ざらない。前の会議を締める間に、次の会議が始まってよい', async () => {
  const r = await rig(); const a = r.flow.start({ pageId: 'a' }); feed(r.flow, a, 0, 3);
  const done = r.flow.end(a, { endMs: 3 * MIN });
  const b = r.flow.start({ pageId: 'b' }); feed(r.flow, b, 0, 2);
  r.flow.segment(a, { n: 9, atMs: 3 * MIN, durationMs: MIN, src: 'mic' }, WAV);
  await done; await r.flow.flush(b);
  assert.deepStrictEqual([r.store.numbers(a), r.store.numbers(b)], [[1, 2, 3], [1, 2]]);
  assert.deepStrictEqual([r.store.readMeta(a).meta.pageId, r.store.readMeta(b).meta.pageId], ['a', 'b']);
});

test('HC-T5: 途中で機能をオフにしたら、新しい音声を書かず、判定もしない。それまでの音声は残る', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' }); feed(r.flow, id, 0, 3);
  r.flow.setMode(id, { to: 'off', why: 'off', atMs: 3 * MIN }); feed(r.flow, id, 3, 6);
  await r.flow.end(id, { endMs: 6 * MIN }); await r.flow.sweep();
  assert.deepStrictEqual(r.store.numbers(id), [1, 2, 3]);
  const { meta } = r.store.readMeta(id);
  assert.deepStrictEqual([meta.state, meta.why, r.asked.length], ['unread', 'off', 0]);
});

test('HC-T5: 記録には符号と数だけ。題名・ページの印・文を書かない', async () => {
  const r = await rig({ fsx: faultyFs([{ op: 'write', match: /[/\\]1\.hc/, code: 'EIO', times: 9 }]) });
  const id = r.flow.start({ pageId: 'page-secret' }); feed(r.flow, id, 0, 2); await r.flow.end(id, { endMs: 2 * MIN });
  assert.ok(r.logs.length && !r.logs.join('\n').includes('page-secret'));
  assert.ok(!fs.readFileSync(path.join(r.root, 'hc.log'), 'utf8').includes('page-secret'));
});
